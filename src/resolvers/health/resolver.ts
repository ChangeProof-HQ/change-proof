import { randomUUID } from 'node:crypto';
import { createLogger } from '../lib/logger.ts';
import { HealthInputSchema, HealthOutputSchema, type HealthOutput } from './schema.ts';

export const APP_VERSION = '0.1.0';

export interface ResolverRequest {
  payload?: unknown;
  context?: unknown;
}

/**
 * Returns a typed liveness status, app version, and ISO timestamp.
 */
export async function healthResolver(req: ResolverRequest): Promise<HealthOutput> {
  HealthInputSchema.parse(req.payload ?? {});

  const rawCtx = req.context as { correlationId?: string } | undefined;
  const correlationId =
    typeof rawCtx?.correlationId === 'string' && rawCtx.correlationId.length > 0
      ? rawCtx.correlationId
      : randomUUID();

  const logger = createLogger({ correlationId, resolver: 'health' });
  logger.info('Health check invoked');

  return HealthOutputSchema.parse({
    status: 'ok',
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
  });
}
