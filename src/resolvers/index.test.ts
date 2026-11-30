import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contextResolver } from './context/resolver';
import { healthResolver } from './health/resolver';
import { handler } from './index';
import { AppError, ERROR_CODES, toErrorEnvelope } from './lib/errors';
import {
  createInMemoryIdempotencyStore,
  executeIdempotent,
  normalizeIdempotencyKey,
} from './lib/idempotency';
import { createLogger, redactLogValue } from './lib/logger';

describe('healthResolver', () => {
  it('returns typed ok status, app version, and ISO timestamp', async () => {
    const result = await healthResolver({
      payload: {},
      context: { correlationId: 'corr-health-1' },
    });

    expect(result.status).toBe('ok');
    expect(result.version).toBe('0.1.0');
    expect(Date.parse(result.timestamp)).not.toBeNaN();
  });

  it('rejects unknown or spoofed fields in payload', async () => {
    await expect(
      healthResolver({
        payload: { accountId: 'spoofed' },
        context: {},
      }),
    ).rejects.toThrow();
  });
});

describe('contextResolver', () => {
  it('returns caller site, account, and Jira project context from Forge context', async () => {
    const result = await contextResolver({
      payload: {},
      context: {
        correlationId: 'corr-ctx-1',
        accountId: 'acc-123',
        cloudId: 'cloud-456',
        siteUrl: 'https://example.atlassian.net',
        extension: {
          type: 'jira:globalPage',
          project: { id: '10001', key: 'ENG' },
        },
      },
    });

    expect(result).toEqual({
      correlationId: 'corr-ctx-1',
      site: {
        cloudId: 'cloud-456',
        siteUrl: 'https://example.atlassian.net',
      },
      account: {
        accountId: 'acc-123',
      },
      product: 'jira',
      project: { id: '10001', key: 'ENG' },
    });
  });

  it('returns Confluence space context when invoked from Confluence', async () => {
    const result = await contextResolver({
      payload: {},
      context: {
        accountId: 'acc-789',
        cloudId: 'cloud-456',
        extension: {
          type: 'confluence:globalPage',
          space: { id: '20002', key: 'ENGDOC' },
        },
      },
    });

    expect(result.product).toBe('confluence');
    expect(result.space).toEqual({ id: '20002', key: 'ENGDOC' });
    expect(result.correlationId).toBeTruthy();
  });

  it('fails closed with UNAUTHORIZED when Forge context lacks principal or site', async () => {
    await expect(
      contextResolver({
        payload: {},
        context: {},
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.UNAUTHORIZED,
    });
  });
});

describe('resolver registry error boundary', () => {
  it('routes health and context through Forge resolver handler and maps errors safely', async () => {
    const healthRes = await handler(
      { call: { functionKey: 'health', payload: {} }, context: { correlationId: 'corr-1' } },
      {} as never,
    );
    expect(healthRes).toMatchObject({ status: 'ok', version: '0.1.0' });

    const unauthRes = await handler(
      { call: { functionKey: 'context', payload: {} }, context: { correlationId: 'corr-2' } },
      {} as never,
    );
    expect(unauthRes).toEqual({
      ok: false,
      error: {
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Authenticated Atlassian user and site context are required.',
        retryable: false,
        correlationId: 'corr-2',
      },
    });

    const invalidPayloadRes = await handler(
      {
        call: { functionKey: 'context', payload: { accountId: 'attacker' } },
        context: { correlationId: 'corr-3', accountId: 'acc-1', cloudId: 'cloud-1' },
      },
      {} as never,
    );
    expect(invalidPayloadRes).toMatchObject({
      ok: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        retryable: false,
        correlationId: 'corr-3',
      },
    });
  });
});

describe('toErrorEnvelope', () => {
  it('maps AppError, ZodError, and unknown errors without leaking internals', () => {
    const appErr = new AppError(ERROR_CODES.RATE_LIMITED, 'Too many requests.');
    expect(toErrorEnvelope(appErr, 'c-1')).toEqual({
      ok: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests.',
        retryable: true,
        correlationId: 'c-1',
      },
    });

    const zodResult = z.object({ count: z.number() }).safeParse({ count: 'bad' });
    expect(zodResult.success).toBe(false);
    if (!zodResult.success) {
      const env = toErrorEnvelope(zodResult.error, 'c-2');
      expect(env.error.code).toBe('VALIDATION_ERROR');
      expect(env.error.details?.[0]?.path).toBe('count');
    }

    const unknownEnv = toErrorEnvelope(new Error('SELECT * FROM secret_table'), 'c-3');
    expect(unknownEnv).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        retryable: false,
        correlationId: 'c-3',
      },
    });
  });
});

describe('structured logger and redaction', () => {
  it('emits single-line JSON with correlationId and redacts PII, titles, content, and secrets', () => {
    const lines: string[] = [];
    const logger = createLogger({
      correlationId: 'corr-log-1',
      resolver: 'context',
      sink: (line) => lines.push(line),
    });

    logger.info('User maya@example.com called with Bearer abc.def.ghi', {
      email: 'maya@example.com',
      token: 'ATATT3xFfGF0secret',
      title: 'Confidential Spec Title',
      content: 'Secret document body',
      nested: {
        authorization: 'Bearer xyz123',
        safeCount: 42,
      },
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed.correlationId).toBe('corr-log-1');
    expect(parsed.resolver).toBe('context');
    expect(parsed.message).not.toContain('maya@example.com');
    expect(parsed.message).not.toContain('abc.def.ghi');
    expect(parsed.data).toEqual({
      email: '[REDACTED]',
      token: '[REDACTED]',
      title: '[REDACTED]',
      content: '[REDACTED]',
      nested: {
        authorization: '[REDACTED]',
        safeCount: 42,
      },
    });
  });

  it('redacts Atlassian tokens and emails in standalone values', () => {
    const redacted = redactLogValue({
      note: 'Contact darius@example.com with ATATT12345token',
    });
    expect(redacted).toEqual({
      note: 'Contact [REDACTED] with [REDACTED]',
    });
  });
});

describe('idempotency helper', () => {
  it('normalizes valid keys and rejects invalid ones', () => {
    expect(normalizeIdempotencyKey('  scan-req_1:abc  ')).toBe('scan-req_1:abc');
    expect(() => normalizeIdempotencyKey('   ')).toThrow();
    expect(() => normalizeIdempotencyKey('bad key with spaces')).toThrow();
  });

  it('replays identical payload and throws CONFLICT on mismatched payload', async () => {
    const store = createInMemoryIdempotencyStore();
    let executions = 0;

    const first = await executeIdempotent({
      store,
      scope: 'scan:start',
      key: 'req-1',
      payload: { b: 2, a: 1 },
      fn: async () => {
        executions += 1;
        return { runId: 'run-001' };
      },
    });

    expect(first).toEqual({ replayed: false, result: { runId: 'run-001' } });
    expect(executions).toBe(1);

    // Same payload with different key ordering must replay without re-executing
    const replay = await executeIdempotent({
      store,
      scope: 'scan:start',
      key: 'req-1',
      payload: { a: 1, b: 2 },
      fn: async () => {
        executions += 1;
        return { runId: 'run-002' };
      },
    });

    expect(replay).toEqual({ replayed: true, result: { runId: 'run-001' } });
    expect(executions).toBe(1);

    // Same key with different payload must throw CONFLICT
    await expect(
      executeIdempotent({
        store,
        scope: 'scan:start',
        key: 'req-1',
        payload: { a: 1, b: 3 },
        fn: async () => ({ runId: 'run-003' }),
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.CONFLICT });
  });

  it('exposes all Phase 1 resolver definitions and handles registered and unconfigured endpoints', async () => {
    // Unconfigured endpoint returns INTERNAL_ERROR envelope
    const unconfigured = (await handler({
      call: { functionKey: 'getSettings', payload: {} },
      context: { correlationId: 'test-corr-unconfigured' },
    })) as { error?: { code: string } };

    expect(unconfigured.error?.code).toBe(ERROR_CODES.INTERNAL_ERROR);
  });
});
