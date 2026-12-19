import type { AsyncEvent } from '@forge/events';
import { CsvImportBatchPayloadSchema, type CsvImportSummary } from '../../services/registry';
import { AppError, ERROR_CODES } from '../lib/errors';
import { createLogger } from '../lib/logger';
import { runCsvImportBatch } from './csvImport';

export interface AsyncCsvImportQueueEvent {
  body: unknown;
  context?: {
    correlationId?: string;
  };
}

/**
 * Forge async queue consumer for the FEAT-009 background CSV import. Each
 * invocation processes one batch, persists progress, and re-enqueues until the
 * import completes; polling reads the same progress through `getCsvImportStatus`.
 */
export async function processCsvImportBatch(
  event: AsyncCsvImportQueueEvent,
): Promise<CsvImportSummary> {
  const parsed = CsvImportBatchPayloadSchema.parse(event.body);
  const logger = createLogger({
    correlationId: parsed.correlationId,
    resolver: 'processCsvImportBatch',
  });

  try {
    const summary = await runCsvImportBatch(parsed);
    logger.info('CSV import batch processed', {
      jobId: parsed.jobId,
      stage: summary.stage,
      processedRows: summary.processedRows,
      totalRows: summary.totalRows,
    });
    return summary;
  } catch (err) {
    logger.warn('CSV import batch failed', {
      jobId: parsed.jobId,
      error: err instanceof Error ? err.message : String(err),
    });
    throw new AppError(
      ERROR_CODES.INTERNAL_ERROR,
      err instanceof Error ? err.message : 'CSV import batch failed.',
    );
  }
}

/**
 * Forge async consumer entry referenced by `registry-import-consumer` in manifest.yml.
 * Accepts the @forge/events v2 `AsyncEvent` and delegates its body to the processor.
 */
export async function handler(event: AsyncEvent, context?: unknown): Promise<CsvImportSummary> {
  void context;
  return await processCsvImportBatch(event);
}
