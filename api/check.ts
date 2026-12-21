import type { IncomingMessage, ServerResponse } from 'node:http';
import { ClientReadableError, runEntityCheck, ValidationError, type CheckerDeps } from '../lib/checker.js';
import { FetchNetworkError, FetchSizeError, FetchTimeoutError } from '../lib/fetcher.js';
import { SlidingWindowRateLimiter } from '../lib/rate-limit.js';
import { SsrfError } from '../lib/ssrf.js';
import type { CheckRequest } from '../lib/types.js';

type ApiRequest = IncomingMessage & { query?: Record<string, string | string[] | undefined>; body?: unknown };
const limiter = new SlidingWindowRateLimiter();

function send(res: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(value));
}

export function clientIp(req: IncomingMessage): string {
  const header = (name: string) => {
    const value = req.headers[name];
    return (Array.isArray(value) ? value[0] : value)?.trim();
  };
  const forwarded = req.headers['x-forwarded-for'];
  const fallback = (Array.isArray(forwarded) ? forwarded.at(-1) : forwarded)?.split(',').at(-1)?.trim();
  return header('x-vercel-forwarded-for') || header('x-real-ip') || fallback || req.socket.remoteAddress || 'unknown';
}

async function readBody(req: ApiRequest): Promise<unknown> {
  if (req.body !== undefined) return req.body;
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.length;
    if (length > 16_384) throw new ValidationError('Request body is too large.');
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new ValidationError('Request body must be valid JSON.'); }
}

function queryInput(req: ApiRequest): CheckRequest {
  const url = new URL(req.url ?? '/api/check', 'http://localhost');
  const value = (name: string) => {
    const direct = req.query?.[name];
    return Array.isArray(direct) ? direct[0] ?? '' : direct ?? url.searchParams.get(name) ?? '';
  };
  const description = value('description');
  return description ? { companyName: value('companyName'), websiteUrl: value('websiteUrl'), description } : { companyName: value('companyName'), websiteUrl: value('websiteUrl') };
}

export function createCheckHandler(deps: CheckerDeps = {}, rateLimiter: SlidingWindowRateLimiter = limiter) {
  return async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'POST') {
      send(res, 405, { error: 'Method not allowed. Use GET or POST.' }, { Allow: 'GET, POST' });
      return;
    }
    const rate = rateLimiter.check(clientIp(req));
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
      send(res, 429, { error: 'Rate limit exceeded. Try again shortly.' }, { 'Retry-After': String(rate.retryAfterSeconds) });
      return;
    }
    try {
      const raw = req.method === 'GET' ? queryInput(req) : await readBody(req);
      if (!raw || typeof raw !== 'object') throw new ValidationError('Request body must be a JSON object.');
      const input = raw as CheckRequest;
      const result = await runEntityCheck(input, deps);
      send(res, 200, result);
    } catch (error) {
      if (error instanceof ValidationError || error instanceof SsrfError) send(res, 400, { error: error.message });
      else if (error instanceof ClientReadableError || error instanceof FetchTimeoutError || error instanceof FetchNetworkError || error instanceof FetchSizeError) send(res, 422, { error: error.message });
      else send(res, 422, { error: 'The check could not be completed for this target.' });
    }
  };
}

export default createCheckHandler();
