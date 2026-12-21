import type { AboutSignals, HomepageSignals, LlmsSignals, OrganizationSignal } from './types.js';

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (full, entity: string) => {
    if (entity[0] === '#') {
      const hex = entity[1]?.toLowerCase() === 'x';
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return entities[entity.toLowerCase()] ?? full;
  });
}

function cleanText(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function firstTag(html: string, tag: string): string {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(html);
  return match ? cleanText(match[1]!) : '';
}

function attr(tag: string, name: string): string {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return decodeHtmlEntities(match?.[1] ?? match?.[2] ?? match?.[3] ?? '');
}

function metaValue(html: string, key: string, expected: string): string {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (attr(match[0], key).toLowerCase() === expected.toLowerCase()) return attr(match[0], 'content').trim();
  }
  return '';
}

function plainText(html: string): string {
  return cleanText(html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' '));
}

function collectOrganizations(value: unknown, output: OrganizationSignal[]): void {
  if (Array.isArray(value)) { for (const item of value) collectOrganizations(item, output); return; }
  if (!value || typeof value !== 'object') return;
  const item = value as Record<string, unknown>;
  const types = Array.isArray(item['@type']) ? item['@type'] : [item['@type']];
  const accepted = types.find((type) => typeof type === 'string' && ['organization', 'corporation', 'localbusiness'].includes(type.toLowerCase()));
  if (typeof accepted === 'string') {
    const rawSameAs = Array.isArray(item.sameAs) ? item.sameAs : typeof item.sameAs === 'string' ? [item.sameAs] : [];
    const organization: OrganizationSignal = { type: accepted, sameAs: rawSameAs.filter((url): url is string => typeof url === 'string') };
    if (typeof item.name === 'string') organization.name = item.name.trim();
    if (typeof item.url === 'string') organization.url = item.url.trim();
    output.push(organization);
  }
  if (item['@graph']) collectOrganizations(item['@graph'], output);
}

function findAboutUrl(html: string, baseUrl: string): string | undefined {
  const base = new URL(baseUrl);
  const candidates: Array<{ url: string; score: number; order: number }> = [];
  let order = 0;
  for (const match of html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const tag = match[0];
    const href = attr(tag, 'href');
    const text = cleanText(tag).toLowerCase();
    if (!href) continue;
    try {
      const url = new URL(href, base);
      const normalizedPath = url.pathname.replace(/\/$/, '') || '/';
      const basePath = base.pathname.replace(/\/$/, '') || '/';
      if (url.origin !== base.origin || normalizedPath === basePath || /\.(?:pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?)$/i.test(url.pathname)) continue;
      const haystack = `${url.pathname.toLowerCase()} ${text}`;
      if (!/(?:about(?:-us)?|company)/.test(haystack)) continue;
      const score = /^\/about(?:-us)?\/?$/i.test(url.pathname) ? 0 : /about/i.test(url.pathname) ? 1 : 2;
      url.hash = '';
      candidates.push({ url: url.href, score, order: order++ });
    } catch { /* Ignore malformed links. */ }
  }
  candidates.sort((a, b) => a.score - b.score || a.order - b.order);
  return candidates[0]?.url;
}

export function extractHomepageSignals(html: string, baseUrl: string): HomepageSignals {
  const organizations: OrganizationSignal[] = [];
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { collectOrganizations(JSON.parse(decodeHtmlEntities(match[1]!).trim()), organizations); } catch { /* Invalid JSON-LD is ignored. */ }
  }
  const result: HomepageSignals = {
    title: firstTag(html, 'title'),
    metaDescription: metaValue(html, 'name', 'description'),
    ogSiteName: metaValue(html, 'property', 'og:site_name'),
    firstH1: firstTag(html, 'h1'), organizations, plainText: plainText(html)
  };
  const aboutUrl = findAboutUrl(html, baseUrl);
  if (aboutUrl) result.aboutUrl = aboutUrl;
  return result;
}

export function extractAboutSignals(html: string): AboutSignals {
  return { title: firstTag(html, 'title'), firstH1: firstTag(html, 'h1'), plainText: plainText(html) };
}

export function extractLlmsSignals(text: string): LlmsSignals {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return { firstHeadingLine: lines.find((line) => /^#\s+/.test(line)) ?? lines[0] ?? '', text };
}
