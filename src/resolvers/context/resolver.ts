import { extractRequestContext } from '../lib/context.ts';
import { createLogger } from '../lib/logger.ts';
import type { ResolverRequest } from '../health/resolver.ts';
import { ContextInputSchema, ContextOutputSchema, type ContextOutput } from './schema.ts';

/**
 * Returns the caller's authenticated site, account, and Jira project or Confluence space context.
 * Specs: NFR-016, NFR-017, NFR-024.
 */
export async function contextResolver(req: ResolverRequest): Promise<ContextOutput> {
  ContextInputSchema.parse(req.payload ?? {});

  const ctx = extractRequestContext(req.context);
  const logger = createLogger({ correlationId: ctx.correlationId, resolver: 'context' });
  logger.info('Context resolved', { product: ctx.product });

  return ContextOutputSchema.parse({
    correlationId: ctx.correlationId,
    site: {
      cloudId: ctx.cloudId,
      ...(ctx.siteUrl ? { siteUrl: ctx.siteUrl } : {}),
    },
    account: {
      accountId: ctx.accountId,
    },
    product: ctx.product,
    ...(ctx.project ? { project: ctx.project } : {}),
    ...(ctx.space ? { space: ctx.space } : {}),
  });
}
