import type { RequestContext, TransportClient } from '../transport';
import {
  mapConfluenceChildPage,
  mapConfluenceLabel,
  mapConfluenceMetadataProbe,
  mapConfluencePage,
  type ConfluenceChildPage,
  type ConfluenceLabel,
  type ConfluenceMetadataProbe,
  type ConfluencePage,
} from './mappers';
import {
  ConfluenceCurrentUserOperationsSchema,
  ConfluenceMetadataProbeSchema,
  ConfluencePagedChildPagesSchema,
  ConfluencePagedLabelsSchema,
  ConfluencePageSchema,
} from './schemas';

export interface ConfluenceClient {
  getPage(
    ctx: RequestContext,
    pageId: string,
    options?: { includeBody?: boolean },
  ): Promise<ConfluencePage>;
  getPageMetadataProbe(
    ctx: Pick<RequestContext, 'correlationId'>,
    pageId: string,
  ): Promise<ConfluenceMetadataProbe>;
  listChildPages(
    ctx: RequestContext,
    pageId: string,
    options?: { maxPages?: number },
  ): Promise<ConfluenceChildPage[]>;
  listPageLabels(
    ctx: RequestContext,
    pageId: string,
    options?: { maxPages?: number },
  ): Promise<ConfluenceLabel[]>;
  /**
   * Asks Confluence whether the acting user holds the site-wide administrator
   * operation (`administer` on `application`). Anything else is a denial
   * (NFR-017, NFR-024).
   */
  hasAdministratorPermission(ctx: RequestContext): Promise<boolean>;
}

/**
 * Confluence Cloud REST v2 adapter.
 * Specs: FEAT-002, architecture.md, NFR-017, NFR-034.
 */
export function createConfluenceClient(transport: TransportClient): ConfluenceClient {
  return {
    async getPage(ctx, pageId, options) {
      const raw = await transport.request({
        product: 'confluence',
        authContext: ctx.authContext ?? 'user',
        operation: 'confluence.getPage',
        method: 'GET',
        path: `/wiki/api/v2/pages/${encodeURIComponent(pageId)}`,
        query: options?.includeBody ? { 'body-format': 'storage' } : undefined,
        correlationId: ctx.correlationId,
        schema: ConfluencePageSchema,
      });

      return mapConfluencePage(raw);
    },

    async getPageMetadataProbe(ctx, pageId) {
      // NFR-017, NFR-034: App probe is strictly metadata-only (no body, title dropped by schema).
      const raw = await transport.request({
        product: 'confluence',
        authContext: 'app',
        operation: 'confluence.getPageMetadataProbe',
        method: 'GET',
        path: `/wiki/api/v2/pages/${encodeURIComponent(pageId)}`,
        correlationId: ctx.correlationId,
        schema: ConfluenceMetadataProbeSchema,
      });

      return mapConfluenceMetadataProbe(raw);
    },

    async listChildPages(ctx, pageId, options) {
      const rawChildren = await transport.paginate({
        product: 'confluence',
        authContext: ctx.authContext ?? 'user',
        operation: 'confluence.listChildPages',
        initialPath: `/wiki/api/v2/pages/${encodeURIComponent(pageId)}/children`,
        initialQuery: { limit: 50 },
        correlationId: ctx.correlationId,
        schema: ConfluencePagedChildPagesSchema,
        maxPages: options?.maxPages,
        extractItems: (page) => page.results,
        getNextPage: (page) => {
          const next = page._links?.next;
          return next ? { path: next } : null;
        },
      });

      return rawChildren.map(mapConfluenceChildPage);
    },

    async listPageLabels(ctx, pageId, options) {
      const rawLabels = await transport.paginate({
        product: 'confluence',
        authContext: ctx.authContext ?? 'user',
        operation: 'confluence.listPageLabels',
        initialPath: `/wiki/api/v2/pages/${encodeURIComponent(pageId)}/labels`,
        initialQuery: { limit: 50 },
        correlationId: ctx.correlationId,
        schema: ConfluencePagedLabelsSchema,
        maxPages: options?.maxPages,
        extractItems: (page) => page.results,
        getNextPage: (page) => {
          const next = page._links?.next;
          return next ? { path: next } : null;
        },
      });

      return rawLabels.map(mapConfluenceLabel);
    },

    async hasAdministratorPermission(ctx) {
      // NFR-017, NFR-024: the acting user's own site permission, never the app's.
      const raw = await transport.request({
        product: 'confluence',
        authContext: ctx.authContext ?? 'user',
        operation: 'confluence.currentUserOperations',
        method: 'GET',
        path: '/wiki/rest/api/user/current',
        query: { expand: 'operations' },
        correlationId: ctx.correlationId,
        schema: ConfluenceCurrentUserOperationsSchema,
      });

      return (raw.operations ?? []).some(
        (entry) => entry.operation === 'administer' && entry.targetType === 'application',
      );
    },
  };
}
