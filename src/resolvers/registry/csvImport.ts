import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import type {
  AsyncCsvImportDispatcherPort,
  CsvImportBatchPayload,
  CsvImportJobState,
  CsvImportJobStorePort,
  CsvImportSummary,
} from '../../services/registry';

/**
 * Production adapters for the FEAT-009 background CSV import.
 *
 * The job store is Forge KVS keyed by installation and job id; the dispatcher
 * pushes the next batch onto the registry import queue declared in manifest.yml.
 * A queue that cannot be reached falls back to processing the batch inline so an
 * import never stalls silently.
 */

const IMPORT_QUEUE_KEY = 'registry-import-queue';
const DEFAULT_TTL_SECONDS = 60 * 60;

function jobStorageKey(key: string): string {
  return `registry:import:${key}`;
}

export function createProductionCsvImportJobStore(): CsvImportJobStorePort {
  return {
    async get(key: string): Promise<CsvImportJobState | null> {
      try {
        const value = await kvs.get<CsvImportJobState>(jobStorageKey(key));
        return value ?? null;
      } catch {
        return null;
      }
    },
    async set(
      key: string,
      value: CsvImportJobState,
      ttlSeconds: number = DEFAULT_TTL_SECONDS,
    ): Promise<void> {
      await kvs.set(jobStorageKey(key), value, {
        ttl: { value: Math.max(1, ttlSeconds), unit: 'SECONDS' },
      });
    },
    async delete(key: string): Promise<void> {
      await kvs.delete(jobStorageKey(key));
    },
  };
}

/**
 * Processes one import batch by building the production registry service. Kept
 * here so the queue dispatcher fallback and the worker entry share one path.
 */
export async function runCsvImportBatch(payload: CsvImportBatchPayload): Promise<CsvImportSummary> {
  const { getProductionServices } = await import('../bootstrap');
  const services = getProductionServices();
  const result = await services.registryService.processCsvImportBatch(payload);
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

export function createProductionCsvImportDispatcher(): AsyncCsvImportDispatcherPort {
  let queue: Queue | null = null;
  try {
    queue = new Queue({ key: IMPORT_QUEUE_KEY });
  } catch {
    queue = null;
  }

  return {
    async enqueueCsvImportBatch(payload: CsvImportBatchPayload): Promise<void> {
      if (queue) {
        try {
          await queue.push({ body: payload as unknown as Record<string, unknown> });
          return;
        } catch {
          // Fall through to an inline batch so progress never stalls.
        }
      }
      await runCsvImportBatch(payload);
    },
  };
}
