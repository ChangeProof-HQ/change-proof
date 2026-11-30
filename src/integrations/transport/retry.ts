import type { TransportHeaders } from './types';

/**
 * Retry and backoff policy for Atlassian API calls.
 * Specs: architecture.md (Integration Adapter).
 */
export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterFactor: number;
  random: () => number;
  sleep: (ms: number) => Promise<void>;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 4,
  baseDelayMs: 200,
  maxDelayMs: 10_000,
  jitterFactor: 0.25,
  random: () => Math.random(),
  sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Only 429 (rate limited) and 5xx (server errors) are retried.
 * All other 4xx statuses fail immediately without retry.
 */
export function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

/**
 * Parses a standard HTTP Retry-After header (delta-seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(
  headers: TransportHeaders,
  nowMs = Date.now(),
): number | undefined {
  const raw = headers.get('retry-after') ?? headers.get('Retry-After');
  if (!raw) {
    return undefined;
  }

  const trimmed = raw.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : undefined;
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, parsedDate - nowMs);
  }

  return undefined;
}

/**
 * Computes exponential backoff with full/proportional jitter, honoring Retry-After when present.
 */
export function computeBackoffMs(
  attempt: number,
  policy: RetryPolicy,
  retryAfterMs?: number,
): number {
  const exponent = Math.max(0, attempt - 1);
  const exponential = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** exponent);
  const jitter = Math.round(exponential * policy.jitterFactor * policy.random());
  const withJitter = Math.min(policy.maxDelayMs, exponential + jitter);

  if (retryAfterMs !== undefined && retryAfterMs > 0) {
    return Math.min(policy.maxDelayMs, Math.max(withJitter, retryAfterMs));
  }

  return withJitter;
}
