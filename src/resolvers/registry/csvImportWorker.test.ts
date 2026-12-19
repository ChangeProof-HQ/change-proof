// @vitest-environment node
/**
 * Forge async consumer v2 entry tests for the CSV import worker.
 * Specs: FEAT-009, architecture.md, issue #250.
 */
import type { AsyncEvent } from '@forge/events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runCsvImportBatch: vi.fn(),
}));

vi.mock('./csvImport', () => ({
  runCsvImportBatch: mocks.runCsvImportBatch,
}));

import { handler } from './csvImportWorker';

const BODY = {
  cloudId: 'cloud-1',
  accountId: 'acc-elena',
  correlationId: 'corr-250',
  jobId: 'import-250',
  cursor: 0,
};

const SUMMARY = {
  jobId: 'import-250',
  entityType: 'part' as const,
  background: true,
  stage: 'running' as const,
  totalRows: 10,
  processedRows: 5,
  created: 2,
  updated: 1,
  linked: 0,
  rejected: 0,
  errors: [],
};

function v2Event(body: Record<string, unknown>): AsyncEvent {
  return {
    body,
    queueName: 'registry-import-queue',
    jobId: 'job-250',
    eventId: 'event-250',
  };
}

describe('csv import worker v2 consumer handler', () => {
  beforeEach(() => {
    mocks.runCsvImportBatch.mockReset();
    mocks.runCsvImportBatch.mockResolvedValue(SUMMARY);
  });

  it('passes event.body to the CSV import batch processor', async () => {
    const result = await handler(v2Event({ ...BODY }), {});

    expect(mocks.runCsvImportBatch).toHaveBeenCalledTimes(1);
    expect(mocks.runCsvImportBatch).toHaveBeenCalledWith(BODY);
    expect(result).toEqual(SUMMARY);
  });
});
