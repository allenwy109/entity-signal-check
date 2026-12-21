import { validateAndResolveUrl, type ResolveDeps } from './ssrf.js';
import type { FetchResult } from './types.js';

export class FetchTimeoutError extends Error { readonly statusCode = 422; }
export class FetchSizeError extends Error { readonly statusCode = 422; }
export class FetchNetworkError extends Error { readonly statusCode = 422; }

export interface SafeFetchOptions extends ResolveDeps {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
}

const USER_AGENT = 'EntitySignalCheck/1.0 (+https://aiotfy.com/contact)';

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<FetchResult> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 3;
  const fetchImpl = opts.fetchImpl ?? fetch;
  let current = await validateAndResolveUrl(rawUrl, opts);

  for (let redirects = 0; ; redirects += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(current, {
        method: 'GET', redirect: 'manual', signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*' }
      });
    } catch (error) {
      clearTimeout(timer);
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) throw new FetchTimeoutError(`Target request timed out after ${timeoutMs} ms.`);
      throw new FetchNetworkError(`Target request failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      clearTimeout(timer);
      if (redirects >= maxRedirects) throw new FetchNetworkError(`Target exceeded the ${maxRedirects} redirect limit.`);
      current = await validateAndResolveUrl(new URL(response.headers.get('location')!, current).href, opts);
      continue;
    }
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > maxBytes) {
      clearTimeout(timer);
      controller.abort();
      throw new FetchSizeError(`Target response exceeds the ${maxBytes} byte limit.`);
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      if (response.body) {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            controller.abort();
            throw new FetchSizeError(`Target response exceeds the ${maxBytes} byte limit.`);
          }
          chunks.push(value);
        }
      }
    } catch (error) {
      clearTimeout(timer);
      if (error instanceof FetchSizeError) throw error;
      if (controller.signal.aborted) throw new FetchTimeoutError(`Target request timed out after ${timeoutMs} ms.`);
      throw new FetchNetworkError('Target response could not be read.');
    }
    clearTimeout(timer);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { url: current.href, status: response.status, headers: response.headers, body: new TextDecoder().decode(bytes) };
  }
}
