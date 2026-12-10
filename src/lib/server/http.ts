import "server-only";

import { getCoingeckoApiKey } from "./env";

const MAX_CACHE_ENTRIES = 200;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRIES = 1;
const RETRY_BACKOFF_MS = 500;

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

export class UpstreamError extends Error {
  readonly status: number;
  readonly upstream: string;

  constructor(status: number, upstream: string, message?: string) {
    super(sanitizeErrorMessage(message ?? `${upstream} request failed (${status})`));
    this.name = "UpstreamError";
    this.status = status;
    this.upstream = upstream;
  }
}

export interface FetchJsonOptions {
  timeoutMs?: number;
  retries?: number;
  ttlMs?: number;
  upstream?: string;
}

export function sanitizeErrorMessage(message: string): string {
  const key = getCoingeckoApiKey();
  if (!key) {
    return message;
  }
  return message.split(key).join("[redacted]");
}

function inferUpstream(url: string, explicit?: string): string {
  if (explicit) {
    return explicit;
  }
  try {
    return new URL(url).hostname;
  } catch {
    return "upstream";
  }
}

function buildCacheKey(url: string, init: RequestInit): string {
  const method = (init.method ?? "GET").toUpperCase();
  const bodyStr = typeof init.body === "string" ? init.body : "";
  return `${method}:${url}:${bodyStr}`;
}

function evictCacheIfNeeded(now: number): void {
  if (cache.size < MAX_CACHE_ENTRIES) {
    return;
  }
  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) {
      cache.delete(key);
    }
  }
  while (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    cache.delete(oldestKey);
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function clearHttpCache(): void {
  cache.clear();
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  options: FetchJsonOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retries = options.retries ?? DEFAULT_RETRIES;
  const ttlMs = options.ttlMs ?? 0;
  const upstream = inferUpstream(url, options.upstream);

  const cacheKey = ttlMs > 0 ? buildCacheKey(url, init) : null;
  if (cacheKey !== null) {
    const now = Date.now();
    const hit = cache.get(cacheKey);
    if (hit && hit.expiresAt > now) {
      return hit.value as T;
    }
    if (hit) {
      cache.delete(cacheKey);
    }
  }

  let lastError: UpstreamError | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });

      if (!response.ok) {
        const err = new UpstreamError(
          response.status,
          upstream,
          `${upstream} responded with HTTP ${response.status}`,
        );
        if (attempt < retries && isRetryableStatus(response.status)) {
          lastError = err;
          await sleep(RETRY_BACKOFF_MS);
          continue;
        }
        throw err;
      }

      const data = (await response.json()) as T;

      if (cacheKey !== null && ttlMs > 0) {
        const now = Date.now();
        evictCacheIfNeeded(now);
        cache.set(cacheKey, {
          value: data,
          expiresAt: now + ttlMs,
        });
      }

      return data;
    } catch (error) {
      if (error instanceof UpstreamError) {
        throw error;
      }

      const isAbort =
        error instanceof Error &&
        (error.name === "AbortError" || error.name === "TimeoutError");
      const errMessage = isAbort
        ? `${upstream} request timed out after ${timeoutMs}ms`
        : `${upstream} network request failed`;
      const wrapped = new UpstreamError(isAbort ? 504 : 502, upstream, errMessage);

      if (attempt < retries) {
        lastError = wrapped;
        await sleep(RETRY_BACKOFF_MS);
        continue;
      }
      throw wrapped;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new UpstreamError(502, upstream, `${upstream} request failed`);
}
