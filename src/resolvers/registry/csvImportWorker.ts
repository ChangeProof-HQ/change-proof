import Resolver from '@forge/resolver';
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

const csvImportWorkerResolver = new Resolver();
csvImportWorkerResolver.define('processCsvImportBatch', async (req) => {
  return await processCsvImportBatch(req as unknown as AsyncCsvImportQueueEvent);
});

export const handler = csvImportWorkerResolver.getDefinitions();
