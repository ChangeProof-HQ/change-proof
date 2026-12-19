import type { AsyncEvent } from '@forge/events';
import {
  ScanBatchEventPayloadSchema,
  type ChangeImpactService,
  type CoverageRun,
} from '../../services/change-impact';
import { AppError, ERROR_CODES } from '../lib/errors';
import { createLogger } from '../lib/logger';

export interface AsyncQueueEvent {
  body: unknown;
  context?: {
    correlationId?: string;
  };
}

export interface ScanWorkerDependencies {
  changeImpactService: Pick<ChangeImpactService, 'processScanBatch'>;
}

/**
 * Creates the Forge async queue consumer handler (`processScanBatch`) referenced by `manifest.yml`.
 * Validates the event payload and delegates chunked batch execution to `ChangeImpactService`.
 * Specs: FEAT-002, architecture.md, NFR-003, NFR-034.
 */
export function createScanWorkerHandler(deps: ScanWorkerDependencies) {
  return async function processScanBatch(event: AsyncQueueEvent): Promise<CoverageRun> {
    const parsed = ScanBatchEventPayloadSchema.parse(event.body);
    const logger = createLogger({
      correlationId: parsed.correlationId,
      resolver: 'processScanBatch',
    });

    const result = await deps.changeImpactService.processScanBatch(parsed);
    if (!result.ok) {
      logger.warn('Scan worker batch failed', {
        code: result.error.code,
        runId: parsed.runId,
      });
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, result.error.message);
    }

    logger.info('Scan worker batch completed', {
      runId: result.value.id,
      status: result.value.status,
      artifactCount: result.value.artifactCount,
    });

    return result.value;
  };
}

let globalScanWorkerHandler: ((event: AsyncQueueEvent) => Promise<CoverageRun>) | null = null;

export function registerScanWorkerHandler(fn: (event: AsyncQueueEvent) => Promise<CoverageRun>) {
  globalScanWorkerHandler = fn;
}

export async function processScanBatch(event: AsyncQueueEvent): Promise<CoverageRun> {
  if (!globalScanWorkerHandler) {
    try {
      const { initializeProductionResolvers } = await import('../bootstrap');
      initializeProductionResolvers();
    } catch (err) {
      console.warn('[ScanWorker] Failed to auto-initialize production resolvers:', err);
    }
  }
  if (globalScanWorkerHandler) {
    return await globalScanWorkerHandler(event);
  }
  const parsed = ScanBatchEventPayloadSchema.parse(event.body);
  throw new AppError(
    ERROR_CODES.INTERNAL_ERROR,
    `Scan worker handler is not configured for run ${parsed.runId}`,
  );
}

/**
 * Forge async consumer entry referenced by `impact-scan-consumer` in manifest.yml.
 * Accepts the @forge/events v2 `AsyncEvent` and delegates its body to the processor.
 */
export async function handler(event: AsyncEvent, context?: unknown): Promise<CoverageRun> {
  void context;
  return await processScanBatch(event);
}
