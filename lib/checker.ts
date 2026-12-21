import { safeFetch, FetchNetworkError, FetchSizeError, FetchTimeoutError, type SafeFetchOptions } from './fetcher.js';
import { extractAboutSignals, extractHomepageSignals, extractLlmsSignals } from './parser.js';
import { evaluateAiCrawlers, isPathAllowed } from './robots.js';
import { evaluateRules, summarizeRules } from './rules.js';
import { validateAndResolveUrl, type ResolveDeps, SsrfError } from './ssrf.js';
import type { CheckRequest, CheckResponse, ExtractedSignals, FetchResult } from './types.js';

export const DISCLAIMER = 'This checks signals on your own site only. It does not query ChatGPT, Claude or any AI engine, and does not show why an AI answer links elsewhere.';

export class ValidationError extends Error { readonly statusCode = 400; }
export class ClientReadableError extends Error {
  readonly statusCode = 422;
  constructor(message: string) { super(message); this.name = 'ClientReadableError'; }
}

export interface CheckerDeps extends ResolveDeps {
  fetcher?: (url: string, options?: SafeFetchOptions) => Promise<FetchResult>;
  fetchOptions?: SafeFetchOptions;
}

function validateInput(raw: CheckRequest): CheckRequest {
  const companyName = typeof raw.companyName === 'string' ? raw.companyName.trim() : '';
  if (!companyName || companyName.length > 100) throw new ValidationError('Company name is required and must be 1 to 100 characters.');
  let websiteUrl = typeof raw.websiteUrl === 'string' ? raw.websiteUrl.trim() : '';
  if (!websiteUrl) throw new ValidationError('Website URL is required.');
  if (!websiteUrl.includes('://')) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(websiteUrl)) throw new ValidationError('Only http and https website URLs are allowed.');
    websiteUrl = `https://${websiteUrl}`;
  }
  let parsed: URL;
  try { parsed = new URL(websiteUrl); } catch { throw new ValidationError('Website URL is not valid.'); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new ValidationError('Only http and https website URLs are allowed.');
  const description = typeof raw.description === 'string' ? raw.description.trim() : undefined;
  if (description && description.length > 280) throw new ValidationError('Description must be 280 characters or fewer.');
  return description ? { companyName, websiteUrl: parsed.href, description } : { companyName, websiteUrl: parsed.href };
}

function htmlType(headers: Headers): boolean {
  const type = (headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  return type === 'text/html' || type === 'application/xhtml+xml';
}

function targetError(error: unknown): ClientReadableError {
  if (error instanceof FetchTimeoutError) return new ClientReadableError('The target website timed out. Please try again later.');
  if (error instanceof FetchSizeError) return new ClientReadableError('The target response is larger than the 2 MB safety limit.');
  if (error instanceof FetchNetworkError) return new ClientReadableError(`The target website could not be reached. ${error.message}`);
  if (error instanceof SsrfError) throw error;
  return new ClientReadableError('The target website could not be read.');
}

export async function runEntityCheck(rawInput: CheckRequest, deps: CheckerDeps = {}): Promise<CheckResponse> {
  const input = validateInput(rawInput);
  const validated = await validateAndResolveUrl(input.websiteUrl, deps);
  input.websiteUrl = validated.href;
  const fetcher = deps.fetcher ?? safeFetch;
  const options: SafeFetchOptions = { ...deps.fetchOptions };
  if (deps.lookup) options.lookup = deps.lookup;
  const origin = validated.origin;
  const robotsUrl = new URL('/robots.txt', origin).href;
  let robotsTxt = '';
  let robotsFound = false;
  try {
    const robotsResponse = await fetcher(robotsUrl, options);
    if (robotsResponse.status >= 200 && robotsResponse.status < 300) { robotsTxt = robotsResponse.body; robotsFound = true; }
  } catch { /* Missing robots.txt must not stop a check. */ }
  const homepagePath = `${validated.pathname}${validated.search}` || '/';
  if (robotsFound && !isPathAllowed(robotsTxt, '*', homepagePath)) throw new ClientReadableError('The target robots.txt disallows access to the homepage for User-agent: *.');

  let homepageResponse: FetchResult;
  try { homepageResponse = await fetcher(validated.href, options); } catch (error) { throw targetError(error); }
  if (homepageResponse.status < 200 || homepageResponse.status >= 300) throw new ClientReadableError(`The target homepage returned HTTP ${homepageResponse.status}.`);
  if (!htmlType(homepageResponse.headers)) throw new ClientReadableError(`The target homepage is not HTML (Content-Type: ${homepageResponse.headers.get('content-type') ?? 'missing'}).`);
  const homepage = extractHomepageSignals(homepageResponse.body, homepageResponse.url);

  const about: ExtractedSignals['about'] = homepage.aboutUrl ? { url: homepage.aboutUrl, status: 'fetch-failed' } : { status: 'not-found' };
  if (homepage.aboutUrl) {
    const aboutPath = new URL(homepage.aboutUrl).pathname;
    if (robotsFound && !isPathAllowed(robotsTxt, '*', aboutPath)) about.status = 'blocked';
    else {
      try {
        const response = await fetcher(homepage.aboutUrl, options);
        if (response.status === 200 && htmlType(response.headers)) { about.status = 'found'; about.signals = extractAboutSignals(response.body); }
      } catch { /* About failures are represented in signals. */ }
    }
  }

  const llmsUrl = new URL('/llms.txt', new URL(homepageResponse.url).origin).href;
  const llms: ExtractedSignals['llms'] = { url: llmsUrl, status: 'not-found' };
  try {
    const response = await fetcher(llmsUrl, options);
    if (response.status === 200) {
      if (htmlType(response.headers)) llms.status = 'invalid';
      else { llms.status = 'found'; llms.signals = extractLlmsSignals(response.body); }
    }
  } catch { /* Missing llms.txt must not stop a check. */ }

  const signals: ExtractedSignals = {
    homepage, about, llms,
    robots: { url: robotsUrl, status: robotsFound ? 'found' : 'missing', aiCrawlers: evaluateAiCrawlers(robotsTxt) }
  };
  const rules = evaluateRules(input, signals);
  return { input, checkedUrl: homepageResponse.url, signals, rules, summary: summarizeRules(rules), disclaimer: DISCLAIMER };
}
