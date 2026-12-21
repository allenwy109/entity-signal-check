import type { CheckRequest, ExtractedSignals, RuleResult } from './types.js';

const labels = [
  'Company name in page title', 'Canonical company name', 'Organization URL matches website',
  'Organization structured data', 'Organization social profiles', 'About page identity',
  'Description keyword alignment', 'llms.txt identity', 'AI crawler access'
];

const lower = (value: string) => value.trim().toLowerCase();
const hostname = (value: string) => {
  try { return new URL(value).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
};

const stopWords = new Set(['and', 'are', 'but', 'for', 'from', 'has', 'have', 'into', 'not', 'our', 'that', 'the', 'their', 'this', 'with', 'you', 'your']);
function tokens(value: string): string[] {
  return [...new Set((value.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => word.length >= 3 && !stopWords.has(word)))];
}

export function evaluateRules(input: CheckRequest, signals: ExtractedSignals): RuleResult[] {
  const company = lower(input.companyName);
  const organizations = signals.homepage.organizations;
  const names = [signals.homepage.ogSiteName, ...organizations.map((item) => item.name ?? '')].filter(Boolean);
  const exactName = names.find((name) => lower(name) === company);
  const partialName = names.find((name) => lower(name).includes(company) || company.includes(lower(name)));
  const c1 = lower(signals.homepage.title).includes(company);
  const orgUrls = organizations.map((item) => item.url).filter((url): url is string => Boolean(url));
  const expectedHost = hostname(input.websiteUrl);
  const urlMatches = orgUrls.map((url) => ({ url, matches: hostname(url) === expectedHost }));
  const sameAs = organizations.flatMap((item) => item.sameAs);
  const aboutText = signals.about.signals ? `${signals.about.signals.title} ${signals.about.signals.firstH1} ${signals.about.signals.plainText}` : '';
  const sourceText = `${signals.homepage.metaDescription} ${signals.llms.signals?.text ?? ''}`;
  const wanted = tokens(input.description ?? '');
  const sourceTokens = new Set(tokens(sourceText));
  const matched = wanted.filter((word) => sourceTokens.has(word));
  const llmsText = signals.llms.signals?.text ?? '';
  const domain = expectedHost;
  const llmsMentions = lower(llmsText).includes(company) || lower(llmsText).includes(domain);

  const results: RuleResult[] = [
    { id: 'C1', label: labels[0]!, status: c1 ? 'pass' : 'fail', summary: c1 ? 'The homepage title contains the company name.' : 'The homepage title does not contain the company name.', evidence: [`Title: ${signals.homepage.title || '(missing)'}`] },
    { id: 'C2', label: labels[1]!, status: exactName ? 'pass' : partialName ? 'warn' : 'fail', summary: exactName ? 'A canonical name exactly matches the company name.' : partialName ? 'A canonical name only partially matches the company name.' : names.length ? 'Canonical names do not match the company name.' : 'No og:site_name or Organization name was found.', evidence: names.length ? names.map((name) => `Name: ${name}`) : ['No canonical name found'] },
    { id: 'C3', label: labels[2]!, status: orgUrls.length > 0 && urlMatches.every((item) => item.matches) ? 'pass' : 'fail', summary: orgUrls.length === 0 ? 'Organization JSON-LD has no URL.' : urlMatches.every((item) => item.matches) ? 'Every Organization URL hostname matches the input website.' : 'At least one Organization URL hostname does not match the input website.', evidence: orgUrls.length ? urlMatches.map((item) => `${item.url} -> ${item.matches ? 'matches' : 'mismatch'}`) : ['Organization URL: (missing)'] },
    { id: 'C4', label: labels[3]!, status: organizations.length ? 'pass' : 'fail', summary: organizations.length ? `${organizations.length} Organization schema item(s) found.` : 'No Organization, Corporation, or LocalBusiness schema was found.', evidence: organizations.length ? organizations.map((item) => `@type: ${item.type}`) : ['Organization schema: (missing)'] },
    { id: 'C5', label: labels[4]!, status: sameAs.length ? 'pass' : organizations.length ? 'warn' : 'fail', summary: sameAs.length ? `${sameAs.length} sameAs URL(s) found.` : organizations.length ? 'Organization schema exists but has no sameAs URLs.' : 'No Organization schema exists, so sameAs cannot be checked.', evidence: sameAs.length ? sameAs : ['sameAs: (missing)'] },
    { id: 'C6', label: labels[5]!, status: signals.about.status === 'found' && lower(aboutText).includes(company) ? 'pass' : 'fail', summary: signals.about.status !== 'found' ? `About page was not available (${signals.about.status}).` : lower(aboutText).includes(company) ? 'The About page contains the company name.' : 'The About page does not contain the company name.', evidence: [`About URL: ${signals.about.url ?? '(not found)'}`, `About title: ${signals.about.signals?.title ?? '(missing)'}`, `About H1: ${signals.about.signals?.firstH1 ?? '(missing)'}`] },
    { id: 'C7', label: labels[6]!, status: input.description === undefined ? 'pass' : matched.length ? 'pass' : 'warn', summary: input.description === undefined ? 'Optional one-line description was not provided; check skipped.' : matched.length ? `Description keywords found: ${matched.join(', ')}.` : 'No meaningful description keywords were found in the meta description or llms.txt.', evidence: input.description === undefined ? ['Description: (not provided)'] : [`Description: ${input.description}`, `Matched words: ${matched.join(', ') || '(none)'}`] },
    { id: 'C8', label: labels[7]!, status: signals.llms.status === 'found' && llmsMentions ? 'pass' : 'fail', summary: signals.llms.status !== 'found' ? `llms.txt was not available (${signals.llms.status}).` : llmsMentions ? 'llms.txt mentions the company name or input domain.' : 'llms.txt does not mention the company name or input domain.', evidence: [`llms.txt status: ${signals.llms.status}`, `First heading: ${signals.llms.signals?.firstHeadingLine ?? '(missing)'}`] },
    { id: 'C9', label: labels[8]!, status: signals.robots.aiCrawlers.every((bot) => bot.allowed) ? 'pass' : signals.robots.aiCrawlers.some((bot) => bot.allowed) ? 'warn' : 'fail', summary: `${signals.robots.aiCrawlers.filter((bot) => bot.allowed).length} of ${signals.robots.aiCrawlers.length} checked AI crawlers are allowed at /.`, evidence: signals.robots.aiCrawlers.map((bot) => `${bot.name}: ${bot.allowed ? 'allowed' : 'disallowed'} (${bot.matchedRule})`) }
  ];
  return results;
}

export function summarizeRules(rules: RuleResult[]): { pass: number; warn: number; fail: number } {
  return rules.reduce((counts, rule) => ({ ...counts, [rule.status]: counts[rule.status] + 1 }), { pass: 0, warn: 0, fail: 0 });
}
