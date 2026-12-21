import test from 'node:test';
import assert from 'node:assert/strict';
import { extractAboutSignals, extractHomepageSignals, extractLlmsSignals } from '../lib/parser.js';
import { evaluateAiCrawlers } from '../lib/robots.js';
import { evaluateRules, summarizeRules } from '../lib/rules.js';
import type { CheckRequest, ExtractedSignals } from '../lib/types.js';

const input: CheckRequest = { companyName: 'Acme Labs', websiteUrl: 'https://www.acme.test/', description: 'Secure cloud analytics platform' };

function buildSignals(homeHtml: string, robots = 'User-agent: *\nAllow: /'): ExtractedSignals {
  return {
    homepage: extractHomepageSignals(homeHtml, input.websiteUrl),
    about: { url: 'https://www.acme.test/about', status: 'found', signals: extractAboutSignals('<title>About Acme Labs</title><h1>Acme Labs</h1><p>Our company story.</p>') },
    llms: { url: 'https://www.acme.test/llms.txt', status: 'found', signals: extractLlmsSignals('# Acme Labs\nSecure cloud analytics platform at acme.test') },
    robots: { url: 'https://www.acme.test/robots.txt', status: 'found', aiCrawlers: evaluateAiCrawlers(robots) }
  };
}

const richHtml = `<!doctype html><html><head>
  <title>Acme Labs | Secure Analytics</title>
  <meta name="description" content="A secure cloud analytics platform">
  <meta property="og:site_name" content="Acme Labs">
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Acme Labs","url":"https://acme.test/","sameAs":["https://social.test/acme"]}]}</script>
  </head><body><h1>Analytics &amp; insight</h1><a href="/company">Company</a><a href="/about">About us</a></body></html>`;

test('C1 through C9 pass on a rich consistent fixture', () => {
  const rules = evaluateRules(input, buildSignals(richHtml));
  assert.deepEqual(rules.map((rule) => rule.id), ['C1','C2','C3','C4','C5','C6','C7','C8','C9']);
  for (const rule of rules) assert.equal(rule.status, 'pass', `${rule.id}: ${rule.summary}`);
  assert.deepEqual(summarizeRules(rules), { pass: 9, warn: 0, fail: 0 });
  assert.equal(buildSignals(richHtml).homepage.firstH1, 'Analytics & insight');
  assert.equal(buildSignals(richHtml).homepage.aboutUrl, 'https://www.acme.test/about');
});

test('C4 fails when Organization schema is missing', () => {
  const signals = buildSignals('<title>Acme Labs</title><meta property="og:site_name" content="Acme Labs"><h1>Acme</h1>');
  assert.equal(evaluateRules(input, signals).find((rule) => rule.id === 'C4')?.status, 'fail');
});

test('C5 warns when Organization schema has no sameAs', () => {
  const html = '<title>Acme Labs</title><script type="application/ld+json">{"@type":"Corporation","name":"Acme Labs","url":"https://acme.test"}</script>';
  assert.equal(evaluateRules(input, buildSignals(html)).find((rule) => rule.id === 'C5')?.status, 'warn');
});

test('C3 fails when a JSON-LD URL hostname is mismatched', () => {
  const html = '<title>Acme Labs</title><script type="application/ld+json">[{"@type":"Organization","name":"Acme Labs","url":"https://other.test","sameAs":[]}]</script>';
  const rule = evaluateRules(input, buildSignals(html)).find((item) => item.id === 'C3');
  assert.equal(rule?.status, 'fail');
  assert.match(rule?.evidence.join(' ') ?? '', /mismatch/);
});

test('C7 skips with the required message when description is omitted', () => {
  const rules = evaluateRules({ companyName: input.companyName, websiteUrl: input.websiteUrl }, buildSignals(richHtml));
  const c7 = rules.find((rule) => rule.id === 'C7');
  assert.equal(c7?.status, 'pass');
  assert.equal(c7?.summary, 'Optional one-line description was not provided; check skipped.');
});

test('C9 lists GPTBot as disallowed when robots.txt blocks it', () => {
  const robots = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /';
  const c9 = evaluateRules(input, buildSignals(richHtml, robots)).find((rule) => rule.id === 'C9');
  assert.equal(c9?.status, 'warn');
  assert.ok(c9?.evidence.includes('GPTBot: disallowed (Disallow: /)'));
});
