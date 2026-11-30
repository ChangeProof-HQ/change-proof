import {
  DEFAULT_MAX_PAGES,
  INTEGRATION_ERROR_CODES,
  IntegrationError,
  type RequestContext,
  type TransportClient,
} from '../transport';
import {
  extractGraphCoverageGaps,
  mapGraphEdge,
  type GraphCoverageGap,
  type GraphRelationship,
  type TeamworkGraphResult,
} from './mappers';
import {
  TeamworkGraphQueryResponseSchema,
  type RawTeamworkGraphResponse,
} from './schemas';

const TEAMWORK_GRAPH_RELATIONSHIPS_QUERY = `
  query ChangeProofRelationships($rootAri: ID!, $objectTypes: [String!]!, $after: String) {
    relationships(rootAri: $rootAri, objectTypes: $objectTypes, after: $after) {
      edges {
        cursor
        relationshipType
        node {
          ari
          objectType
          title
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
      missingScopes {
        scope
        affectedObjectTypes
        reason
      }
    }
  }
`.trim();

export interface QueryRelationshipsParams {
  rootAri: string;
  objectTypes: string[];
  maxPages?: number;
}

export interface TeamworkGraphClient {
  queryRelationships(
    ctx: RequestContext,
    params: QueryRelationshipsParams,
  ): Promise<TeamworkGraphResult>;
}

function assertReadOnlyQuery(document: string): void {
  const normalized = document.replace(/^\s*#.*$/gm, '').trimStart();
  if (/^mutation\b/i.test(normalized) || /^subscription\b/i.test(normalized)) {
    throw new IntegrationError(
      INTEGRATION_ERROR_CODES.UNSUPPORTED_OPERATION,
      'Teamwork Graph adapter is strictly read-only; mutations are not permitted.',
      {
        retryable: false,
        correlationId: 'graph-guard',
        operation: 'teamworkGraph.assertReadOnlyQuery',
        attempt: 1,
      },
    );
  }
}

/**
 * Teamwork Graph read-only query adapter.
 * Traverses cross-product relationships and surfaces missing-scope / partial signals
 * instead of silently dropping object types or returning an empty success.
 * Specs: FEAT-002, architecture.md, NFR-017.
 */
export function createTeamworkGraphClient(transport: TransportClient): TeamworkGraphClient {
  assertReadOnlyQuery(TEAMWORK_GRAPH_RELATIONSHIPS_QUERY);

  return {
    async queryRelationships(ctx, params) {
      const maxPages = params.maxPages ?? DEFAULT_MAX_PAGES;
      const relationships: GraphRelationship[] = [];
      const coverageGaps: GraphCoverageGap[] = [];

      let afterCursor: string | null = null;
      let hasNextPage = true;

      for (let pageIndex = 0; pageIndex < maxPages && hasNextPage; pageIndex++) {
        try {
          const raw: RawTeamworkGraphResponse = await transport.request({
            product: 'teamwork-graph',
            authContext: ctx.authContext ?? 'user',
            operation: 'teamworkGraph.queryRelationships',
            method: 'POST',
            path: '/gateway/api/graphql',
            body: {
              query: TEAMWORK_GRAPH_RELATIONSHIPS_QUERY,
              variables: {
                rootAri: params.rootAri,
                objectTypes: params.objectTypes,
                ...(afterCursor ? { after: afterCursor } : {}),
              },
            },
            correlationId: ctx.correlationId,
            schema: TeamworkGraphQueryResponseSchema,
          });

          const pageGaps = extractGraphCoverageGaps(raw, params.objectTypes);
          coverageGaps.push(...pageGaps);

          const nonScopeErrors = (raw.errors ?? []).filter((err) => {
            const ext = err.extensions;
            return !(
              ext?.code === 'MISSING_SCOPE' ||
              ext?.code === 'INSUFFICIENT_SCOPES' ||
              ext?.code === 'FORBIDDEN' ||
              Boolean(ext?.missingScope) ||
              Boolean(ext?.missingScopes?.length)
            );
          });

          if (nonScopeErrors.length > 0 && !raw.data?.relationships) {
            throw new IntegrationError(
              INTEGRATION_ERROR_CODES.UPSTREAM_ERROR,
              `Teamwork Graph query failed: ${nonScopeErrors[0]?.message ?? 'unknown error'}`,
              {
                retryable: false,
                correlationId: ctx.correlationId,
                operation: 'teamworkGraph.queryRelationships',
                attempt: 1,
              },
            );
          }

          const relConn = raw.data?.relationships;
          if (!relConn) {
            hasNextPage = false;
            break;
          }

          for (const edge of relConn.edges) {
            relationships.push(mapGraphEdge(params.rootAri, edge));
          }

          if (relConn.pageInfo?.hasNextPage && relConn.pageInfo.endCursor) {
            afterCursor = relConn.pageInfo.endCursor;
            hasNextPage = true;
          } else {
            hasNextPage = false;
          }
        } catch (err) {
          if (err instanceof IntegrationError && err.code === INTEGRATION_ERROR_CODES.FORBIDDEN) {
            coverageGaps.push({
              missingScope: 'read:graph:jira-confluence',
              affectedObjectTypes: params.objectTypes,
              reason: 'Installation or user lacks Teamwork Graph scope (HTTP 403).',
            });
            hasNextPage = false;
            break;
          }
          throw err;
        }
      }

      if (hasNextPage) {
        throw new IntegrationError(
          INTEGRATION_ERROR_CODES.TRUNCATED_RESULT,
          `Teamwork Graph pagination exceeded ceiling of ${maxPages} pages.`,
          {
            retryable: false,
            correlationId: ctx.correlationId,
            operation: 'teamworkGraph.queryRelationships',
            attempt: 1,
          },
        );
      }

      return {
        status: coverageGaps.length > 0 ? 'partial' : 'complete',
        relationships,
        coverageGaps,
      };
    },
  };
}
