import test from 'node:test';
import assert from 'node:assert/strict';
import { ClientReadableError, runEntityCheck, ValidationError } from '../lib/checker.js';
import { FetchTimeoutError } from '../lib/fetcher.js';
import type { FetchResult } from '../lib/types.js';

const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
const response = (url: string, status: number, type: string, body: string): FetchResult => ({ url, status, headers: new Headers({ 'Content-Type': type }), body });

test('checker integrates robots, homepage, About, llms.txt, and rules', async () => {
  const fetcher = async (url: string) => {
    if (url.endsWith('/robots.txt')) return response(url, 200, 'text/plain', 'User-agent: *\nAllow: /');
    if (url.endsWith('/about')) return response(url, 200, 'text/html', '<title>About Acme</title><h1>Acme</h1>');
    if (url.endsWith('/llms.txt')) return response(url, 200, 'text/plain', '# Acme\nacme.example');
    return response(url, 200, 'text/html', '<title>Acme</title><meta property="og:site_name" content="Acme"><script type="application/ld+json">{"@type":"Organization","name":"Acme","url":"https://acme.example","sameAs":["https://social.example/acme"]}</script><a href="/about">About</a>');
  };
  const result = await runEntityCheck({ companyName: 'Acme', websiteUrl: 'acme.example' }, { lookup, fetcher });
  assert.equal(result.signals.about.status, 'found');
  assert.equal(result.signals.llms.status, 'found');
  assert.equal(result.rules.length, 9);
  assert.equal(result.summary.pass, 9);
});

test('checker rejects company names longer than 100 characters with validation error', async () => {
  await assert.rejects(runEntityCheck({ companyName: 'x'.repeat(101), websiteUrl: 'https://example.com' }, { lookup }), ValidationError);
});

test('checker returns readable target timeout error', async () => {
  const fetcher = async (url: string) => {
    if (url.endsWith('/robots.txt')) return response(url, 404, 'text/plain', '');
    throw new FetchTimeoutError('timed out');
  };
  await assert.rejects(runEntityCheck({ companyName: 'Acme', websiteUrl: 'https://acme.example' }, { lookup, fetcher }), (error) => error instanceof ClientReadableError && error.statusCode === 422 && /timed out/i.test(error.message));
});

test('checker rejects a non-HTML homepage with readable 422 error', async () => {
  const fetcher = async (url: string) => url.endsWith('/robots.txt') ? response(url, 404, 'text/plain', '') : response(url, 200, 'application/json', '{}');
  await assert.rejects(runEntityCheck({ companyName: 'Acme', websiteUrl: 'https://acme.example' }, { lookup, fetcher }), (error) => error instanceof ClientReadableError && error.statusCode === 422 && /not HTML/.test(error.message));
});

test('checker returns readable robots disallowed error', async () => {
  const fetcher = async (url: string) => response(url, 200, 'text/plain', 'User-agent: *\nDisallow: /');
  await assert.rejects(runEntityCheck({ companyName: 'Acme', websiteUrl: 'https://acme.example' }, { lookup, fetcher }), (error) => error instanceof ClientReadableError && /robots.txt disallows/.test(error.message));
});
