import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError, ERROR_CODES } from './errors.ts';

export const IdempotencyKeySchema = z
  .string()
  .trim()
  .min(1, 'Idempotency key must not be empty.')
  .max(128, 'Idempotency key must be at most 128 characters.')
  .regex(/^[a-zA-Z0-9._:-]+$/, 'Idempotency key contains invalid characters.');

export interface IdempotencyRecord<T = unknown> {
  payloadHash: string;
  result: T;
  createdAt: string;
}

export interface IdempotencyStore {
  get<T = unknown>(scopedKey: string): Promise<IdempotencyRecord<T> | null>;
  set<T = unknown>(
    scopedKey: string,
    record: IdempotencyRecord<T>,
    ttlSeconds?: number,
  ): Promise<void>;
}

/**
 * Validates and normalizes an idempotency key.
 */
export function normalizeIdempotencyKey(rawKey: string): string {
  return IdempotencyKeySchema.parse(rawKey);
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const prop = (value as Record<string, unknown>)[key];
    if (prop !== undefined) {
      sorted[key] = canonicalize(prop);
    }
  }
  return sorted;
}

/**
 * Computes a deterministic SHA-256 hash of a payload for idempotency conflict detection.
 */
export function hashIdempotencyPayload(payload: unknown): string {
  const serialized = JSON.stringify(canonicalize(payload)) ?? 'null';
  return createHash('sha256').update(serialized).digest('hex');
}

/**
 * In-memory IdempotencyStore for unit tests and local verification.
 */
export function createInMemoryIdempotencyStore(): IdempotencyStore {
  const map = new Map<string, IdempotencyRecord<unknown>>();
  return {
    async get<T = unknown>(scopedKey: string): Promise<IdempotencyRecord<T> | null> {
      return (map.get(scopedKey) as IdempotencyRecord<T> | undefined) ?? null;
    },
    async set<T = unknown>(scopedKey: string, record: IdempotencyRecord<T>): Promise<void> {
      map.set(scopedKey, record);
    },
  };
}

export interface ExecuteIdempotentOptions<T> {
  store: IdempotencyStore;
  scope: string;
  key: string;
  payload: unknown;
  ttlSeconds?: number;
  fn: () => Promise<T>;
}

export interface ExecuteIdempotentResult<T> {
  replayed: boolean;
  result: T;
}

/**
 * Executes a mutation idempotently: replays the stored result for matching payloads,
 * or throws CONFLICT if the same key is reused with a different payload.
 */
export async function executeIdempotent<T>(
  options: ExecuteIdempotentOptions<T>,
): Promise<ExecuteIdempotentResult<T>> {
  const normalizedKey = normalizeIdempotencyKey(options.key);
  const scopedKey = `${options.scope}:${normalizedKey}`;
  const payloadHash = hashIdempotencyPayload(options.payload);

  const existing = await options.store.get<T>(scopedKey);
  if (existing) {
    if (existing.payloadHash !== payloadHash) {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        'Idempotency key has already been used with a different payload.',
      );
    }
    return { replayed: true, result: existing.result };
  }

  const result = await options.fn();
  await options.store.set<T>(
    scopedKey,
    {
      payloadHash,
      result,
      createdAt: new Date().toISOString(),
    },
    options.ttlSeconds,
  );

  return { replayed: false, result };
}
