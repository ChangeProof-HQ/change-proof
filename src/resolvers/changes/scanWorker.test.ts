// @vitest-environment node
/**
 * Forge async consumer v2 entry tests for the scan worker.
 * Specs: FEAT-002, architecture.md, NFR-003, NFR-034, issue #250.
 */
import type { AsyncEvent } from '@forge/events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createScanWorkerHandler, handler, registerScanWorkerHandler } from './scanWorker';

const BODY = {
  cloudId: 'cloud-1',
  accountId: 'acc-maya',
  correlationId: 'corr-250',
  changeId: 'chg-1',
  runId: 'run-1',
  cursor: 0,
  scannerVersion: '1.0.0',
};

function v2Event(body: Record<string, unknown>): AsyncEvent {
  return {
    body,
    queueName: 'impact-scan-queue',
    jobId: 'job-250',
    eventId: 'event-250',
  };
}

describe('scan worker v2 consumer handler', () => {
  const processScanBatch = vi.fn(async () => ({
    ok: true as const,
    value: {
      id: 'run-1',
      changeId: 'chg-1',
      status: 'complete' as const,
      scannerVersion: '1.0.0',
      artifactCount: 1,
      decidedCount: 0,
      gapCount: 0,
      coveragePercent: 0,
      triggeredBy: 'acc-maya',
      createdAt: '2026-12-19T00:00:00.000Z',
    },
  }));

  beforeEach(() => {
    processScanBatch.mockClear();
    registerScanWorkerHandler(
      createScanWorkerHandler({ changeImpactService: { processScanBatch } }),
    );
  });

  it('passes event.body to the scan batch processor', async () => {
    const run = await handler(v2Event({ ...BODY }), {});

    expect(processScanBatch).toHaveBeenCalledTimes(1);
    expect(processScanBatch).toHaveBeenCalledWith(BODY);
    expect(run.status).toBe('complete');
  });
});
