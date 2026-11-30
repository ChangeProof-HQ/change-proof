import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createMockForgeApi } from '../test-helpers/mock-forge-api';
import {
  createTransportClient,
  INTEGRATION_ERROR_CODES,
  IntegrationError,
  type TransportLogEntry,
} from './index';

describe('transport client (NFR-017, NFR-020)', () => {
  it('routes requests strictly to asUser() or asApp() without silent fallback', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 200,
      body: { ok: true },
    }));

    const transport = createTransportClient({ api });
    const schema = z.object({ ok: z.boolean() });

    await transport.request({
      product: 'jira',
      authContext: 'user',
      operation: 'test.userRead',
      path: '/rest/api/3/myself',
      correlationId: 'corr-1',
      schema,
    });

    await transport.request({
      product: 'confluence',
      authContext: 'app',
      operation: 'test.appProbe',
      path: '/wiki/api/v2/pages/123',
      correlationId: 'corr-2',
      schema,
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.authContext).toBe('user');
    expect(calls[0]?.product).toBe('jira');
    expect(calls[1]?.authContext).toBe('app');
    expect(calls[1]?.product).toBe('confluence');
  });

  it('retries 429 with Retry-After and 5xx with exponential backoff + jitter', async () => {
    let attempt = 0;
    const sleepDurations: number[] = [];
    const { api } = createMockForgeApi(() => {
      attempt += 1;
      if (attempt === 1) {
        return { status: 429, headers: { 'Retry-After': '1' }, body: { message: 'rate limited' } };
      }
      if (attempt === 2) {
        return { status: 503, body: { message: 'unavailable' } };
      }
      return { status: 200, body: { value: 'ok' } };
    });

    const transport = createTransportClient({
      api,
      retryPolicy: {
        maxAttempts: 4,
        baseDelayMs: 100,
        maxDelayMs: 5000,
        jitterFactor: 0.25,
        random: () => 0.5,
        sleep: async (ms) => {
          sleepDurations.push(ms);
        },
      },
    });

    const result = await transport.request({
      product: 'jira',
      authContext: 'user',
      operation: 'test.retry',
      path: '/rest/api/3/issue/CHG-1',
      correlationId: 'corr-retry',
      schema: z.object({ value: z.string() }),
    });

    expect(result).toEqual({ value: 'ok' });
    expect(attempt).toBe(3);
    expect(sleepDurations[0]).toBe(1000); // Honors Retry-After: 1s
    expect(sleepDurations[1]).toBe(225); // 100 * 2^1 + 25% * 0.5
  });

  it('fails immediately without retry on non-429 4xx statuses (400, 401, 403, 404)', async () => {
    for (const status of [400, 401, 403, 404]) {
      const sleep = vi.fn(async () => {});
      const { api, calls } = createMockForgeApi(() => ({
        status,
        body: { secretBody: 'should-not-leak' },
      }));

      const transport = createTransportClient({
        api,
        retryPolicy: { maxAttempts: 4, sleep },
      });

      await expect(
        transport.request({
          product: 'jira',
          authContext: 'user',
          operation: `test.status_${status}`,
          path: '/rest/api/3/issue/CHG-404',
          correlationId: 'corr-no-retry',
          schema: z.object({ id: z.string() }),
        }),
      ).rejects.toMatchObject({
        name: 'IntegrationError',
        status,
        retryable: false,
      });

      expect(calls).toHaveLength(1);
      expect(sleep).not.toHaveBeenCalled();
    }
  });

  it('attaches Idempotency-Key header on write requests', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 201,
      body: { id: '100' },
    }));

    const transport = createTransportClient({ api });

    await transport.request({
      product: 'jira',
      authContext: 'user',
      operation: 'test.write',
      method: 'POST',
      path: '/rest/api/3/issue',
      body: { fields: { summary: 'test' } },
      idempotencyKey: 'idem-key-123',
      correlationId: 'corr-write',
      schema: z.object({ id: z.string() }),
    });

    expect(calls[0]?.init?.headers?.['Idempotency-Key']).toBe('idem-key-123');
  });

  it('throws TRUNCATED_RESULT when pagination exceeds maxPages ceiling', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: { items: ['a'], next: '/next' },
    }));

    const transport = createTransportClient({ api });

    await expect(
      transport.paginate({
        product: 'confluence',
        authContext: 'user',
        operation: 'test.paginateCeiling',
        initialPath: '/wiki/api/v2/pages/1/children',
        correlationId: 'corr-page',
        schema: z.object({ items: z.array(z.string()), next: z.string().optional() }),
        maxPages: 2,
        extractItems: (p) => p.items,
        getNextPage: (p) => (p.next ? { path: p.next } : null),
      }),
    ).rejects.toMatchObject({
      code: INTEGRATION_ERROR_CODES.TRUNCATED_RESULT,
      retryable: false,
    });
  });

  it('throws SCHEMA_VALIDATION_ERROR and logs only safe metadata without raw bodies', async () => {
    const logs: TransportLogEntry[] = [];
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: { unexpected: 'raw-secret-title' },
    }));

    const transport = createTransportClient({
      api,
      logger: (entry) => logs.push(entry),
    });

    let caught: unknown;
    try {
      await transport.request({
        product: 'jira',
        authContext: 'user',
        operation: 'test.badSchema',
        path: '/rest/api/3/issue/CHG-1',
        correlationId: 'corr-schema',
        schema: z.object({ id: z.string() }),
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(IntegrationError);
    expect((caught as IntegrationError).code).toBe(INTEGRATION_ERROR_CODES.SCHEMA_VALIDATION_ERROR);
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0])).not.toContain('raw-secret-title');
    expect(logs[0]?.correlationId).toBe('corr-schema');
    expect(logs[0]?.operation).toBe('test.badSchema');
  });
});
