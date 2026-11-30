import { randomUUID } from 'node:crypto';
import Resolver from '@forge/resolver';
import { contextResolver } from './context/resolver.ts';
import { healthResolver, type ResolverRequest } from './health/resolver.ts';
import { toErrorEnvelope, type ErrorEnvelope } from './lib/errors.ts';
import { createLogger } from './lib/logger.ts';

type ResolverFn<T> = (req: ResolverRequest) => Promise<T>;

function withErrorBoundary<T>(
  name: string,
  fn: ResolverFn<T>,
): (req: ResolverRequest) => Promise<T | ErrorEnvelope> {
  return async (req: ResolverRequest): Promise<T | ErrorEnvelope> => {
    const rawCtx = req.context as { correlationId?: string } | undefined;
    const correlationId =
      typeof rawCtx?.correlationId === 'string' && rawCtx.correlationId.length > 0
        ? rawCtx.correlationId
        : randomUUID();

    try {
      return await fn({
        payload: req.payload,
        context:
          req.context && typeof req.context === 'object'
            ? { ...(req.context as Record<string, unknown>), correlationId }
            : req.context,
      });
    } catch (err) {
      const envelope = toErrorEnvelope(err, correlationId);
      const logger = createLogger({ correlationId, resolver: name });
      logger.warn('Resolver invocation failed', {
        code: envelope.error.code,
        retryable: envelope.error.retryable,
      });
      return envelope;
    }
  };
}

const resolver = new Resolver();

resolver.define('health', withErrorBoundary('health', healthResolver));
resolver.define('context', withErrorBoundary('context', contextResolver));

export const handler = resolver.getDefinitions();
