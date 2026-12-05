import { getProductionServices } from '../bootstrap';

/**
 * Scheduled product-event retention job. Aggregates and anonymizes events older
 * than 25 months, leaving counts by event name only (architecture.md Product
 * Events, NFR-033).
 */
export async function handler(): Promise<unknown> {
  const result = await getProductionServices().analyticsService.runRetention();
  if (!result.ok) {
    throw new Error(`Product-event retention failed: ${result.error.code}`);
  }
  return result.value;
}
