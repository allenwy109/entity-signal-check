import test from 'node:test';
import assert from 'node:assert/strict';
import { getPathDecision, isPathAllowed } from '../lib/robots.js';

test('robots parser uses exact agent before wildcard and supports comments', () => {
  const text = 'User-agent: *\nDisallow: /private # hidden\n\nUser-agent: GPTBot\nAllow: /private';
  assert.equal(isPathAllowed(text, 'GPTBot', '/private/doc'), true);
  assert.equal(isPathAllowed(text, 'OtherBot', '/private/doc'), false);
});

test('robots parser supports wildcards, end anchors, longest match, and Allow ties', () => {
  const text = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /files/\nAllow: /files/public\nDisallow: /tie\nAllow: /tie';
  assert.equal(isPathAllowed(text, 'Bot', '/guide.pdf'), false);
  assert.equal(isPathAllowed(text, 'Bot', '/guide.pdf?download=1'), true);
  assert.equal(isPathAllowed(text, 'Bot', '/files/public/item'), true);
  assert.equal(getPathDecision(text, 'Bot', '/tie').allowed, true);
  assert.equal(isPathAllowed('', 'Bot', '/anything'), true);
});
