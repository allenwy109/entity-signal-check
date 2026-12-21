import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createCheckHandler } from '../api/check.js';
import { FetchTimeoutError } from '../lib/fetcher.js';
import { SlidingWindowRateLimiter } from '../lib/rate-limit.js';
import type { FetchResult } from '../lib/types.js';

const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
const response = (url: string, status: number, type: string, body: string): FetchResult => ({ url, status, headers: new Headers({ 'Content-Type': type }), body });

async function invoke(handler: ReturnType<typeof createCheckHandler>, options: { method?: string; url?: string; body?: unknown; ip?: string }) {
  const payload = options.body === undefined ? [] : [Buffer.from(JSON.stringify(options.body))];
  const request = Readable.from(payload) as IncomingMessage;
  Object.assign(request, {
    method: options.method ?? 'GET', url: options.url ?? '/api/check',
    headers: { 'x-forwarded-for': options.ip ?? '198.51.100.10' }, socket: { remoteAddress: options.ip ?? '198.51.100.10' }
  });
  let status = 0;
  let text = '';
  const headers = new Map<string, string>();
  const responseObject = {
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), String(value)); },
    writeHead(code: number, values: Record<string, string>) { status = code; for (const [name, value] of Object.entries(values)) headers.set(name.toLowerCase(), value); return this; },
    end(value?: string) { text = value ?? ''; }
  };
  await handler(request, responseObject as unknown as ServerResponse);
  return { status, headers, json: JSON.parse(text) as Record<string, unknown> };
}

test('API returns 400 for companyName over 100 characters', async () => {
  const handler = createCheckHandler({ lookup, fetcher: async (url) => response(url, 404, 'text/plain', '') }, new SlidingWindowRateLimiter());
  const result = await invoke(handler, { method: 'POST', body: { companyName: 'x'.repeat(101), websiteUrl: 'https://example.com' } });
  assert.equal(result.status, 400);
});

test('API rate limits request 11 from the same IP with 429', async () => {
  const handler = createCheckHandler({ lookup, fetcher: async (url) => response(url, 404, 'text/plain', '') }, new SlidingWindowRateLimiter());
  const statuses: number[] = [];
  for (let index = 0; index < 11; index += 1) statuses.push((await invoke(handler, { url: '/api/check?companyName=&websiteUrl=', ip: '203.0.113.8' })).status);
  assert.equal(statuses[10], 429);
});

test('API maps target timeout to readable 422 and never 500', async () => {
  const handler = createCheckHandler({ lookup, fetcher: async (url) => {
    if (url.endsWith('/robots.txt')) return response(url, 404, 'text/plain', '');
    throw new FetchTimeoutError('timed out');
  } }, new SlidingWindowRateLimiter());
  const result = await invoke(handler, { url: '/api/check?companyName=Acme&websiteUrl=https%3A%2F%2Facme.example' });
  assert.equal(result.status, 422);
  assert.match(String(result.json.error), /timed out/i);
});

test('API maps non-HTML target to readable 422 and never 500', async () => {
  const handler = createCheckHandler({ lookup, fetcher: async (url) => url.endsWith('/robots.txt') ? response(url, 404, 'text/plain', '') : response(url, 200, 'application/json', '{}') }, new SlidingWindowRateLimiter());
  const result = await invoke(handler, { url: '/api/check?companyName=Acme&websiteUrl=https%3A%2F%2Facme.example' });
  assert.equal(result.status, 422);
  assert.match(String(result.json.error), /not HTML/);
});
