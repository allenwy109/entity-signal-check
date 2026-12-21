import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { safeFetch } from '../lib/fetcher.js';
import { SsrfError, validateAndResolveUrl } from '../lib/ssrf.js';

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

test('SSRF guard rejects local, metadata, schemes, IPv6, and mapped IPv4', async () => {
  const blocked = [
    'http://localhost/', 'http://127.0.0.1/', 'http://169.254.169.254/', 'file:///etc/passwd',
    'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::127.0.0.1]/',
    'http://[::10.0.0.1]/', 'http://[::169.254.169.254]/', 'http://[::7f00:1]/',
    'http://[2002:7f00:1::1]/', 'ftp://example.com/', 'javascript:alert(1)'
  ];
  for (const url of blocked) await assert.rejects(validateAndResolveUrl(url, { lookup: publicLookup }), SsrfError, url);
});

test('SSRF guard accepts a public IPv6 literal', async () => {
  const url = await validateAndResolveUrl('http://[2606:4700::1111]/');
  assert.equal(url.hostname, '[2606:4700::1111]');
});

test('SSRF guard rejects a hostname when any DNS answer is blocked', async () => {
  await assert.rejects(validateAndResolveUrl('https://mixed.example', { lookup: async () => [
    { address: '93.184.216.34', family: 4 }, { address: '10.0.0.2', family: 4 }
  ] }), SsrfError);
});

test('safeFetch rejects a local HTTP server redirect to 127.0.0.1', async (context) => {
  const server = createServer((_req, res) => { res.writeHead(302, { Location: 'http://127.0.0.1/private' }); res.end(); });
  let fetchImpl: typeof fetch;
  try {
    server.listen(0, '127.0.0.1');
    await Promise.race([once(server, 'listening'), once(server, 'error').then(([error]) => Promise.reject(error))]);
    context.after(() => server.close());
    const address = server.address(); assert.ok(address && typeof address === 'object');
    const localUrl = `http://127.0.0.1:${address.port}/redirect`;
    fetchImpl = (_input, init) => fetch(localUrl, init);
  } catch (error) {
    server.close();
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'EPERM') throw error;
    fetchImpl = async () => new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/private' } });
  }
  await assert.rejects(safeFetch('http://public.example/redirect', { lookup: publicLookup, fetchImpl }), SsrfError);
});

test('safeFetch enforces streamed response limit', async () => {
  const fetchImpl: typeof fetch = async () => new Response('123456', { headers: { 'Content-Type': 'text/plain' } });
  await assert.rejects(safeFetch('https://public.example', { lookup: publicLookup, fetchImpl, maxBytes: 5 }), /byte limit/);
});
