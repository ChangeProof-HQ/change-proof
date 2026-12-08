import {
  DEFAULT_MAX_PAGES,
  INTEGRATION_ERROR_CODES,
  IntegrationError,
  type RequestContext,
  type TransportClient,
} from '../transport';
import {
  extractGraphCoverageGaps,
  extractScopeGapsFromGraphErrors,
  isScopeGraphError,
  mapGraphEdge,
  mapTwgConfluencePage,
  mapTwgDevArtifact,
  mapTwgGoal,
  mapTwgJiraWorkItem,
  mapTwgUser,
  type GraphCoverageGap,
  type GraphRelationship,
  type JiraHierarchyKind,
  type TeamworkGraphResult,
  type TwgConfluenceContextResult,
  type TwgConfluencePageDiscovery,
  type TwgDevArtifactDiscovery,
  type TwgGoalDiscovery,
  type TwgIssueContextResult,
  type TwgJiraIssueDiscovery,
  type TwgUserDiscovery,
} from './mappers';
import {
  TeamworkGraphQueryResponseSchema,
  TwgConfluenceContextResponseSchema,
  TwgIssueContextResponseSchema,
  type RawTeamworkGraphResponse,
  type RawTwgConfluenceContextResponse,
  type RawTwgIssueContextResponse,
} from './schemas';

const TWG_ISSUE_CONTEXT_OPERATION_NAME = 'changeproof_discoverIssueContext';
const TWG_CONFLUENCE_CONTEXT_OPERATION_NAME = 'changeproof_discoverConfluenceContext';

const TWG_ISSUE_CONTEXT_QUERY = `
  fragment TwgUserFields on User {
    id
    name
    ... on AtlassianUser {
      accountId
    }
  }

  fragment TwgJiraItemFields on JiraWorkItem {
    __typename
    id
    issueId
    key
    summary
    webUrl
    assignee {
      ...TwgUserFields
    }
  }

  query ${TWG_ISSUE_CONTEXT_OPERATION_NAME}(
    $issueAri: ID!
    $parentAfter: String
    $childAfter: String
    $blocksAfter: String
    $blockedByAfter: String
    $linkedAfter: String
    $goalsAfter: String
    $devAfter: String
    $designsAfter: String
  ) {
    parentItems: jiraWorkItemHierarchy(id: $issueAri, kinds: [PARENT], first: 25, after: $parentAfter) {
      edges {
        node {
          ...TwgJiraItemFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    childItems: jiraWorkItemHierarchy(id: $issueAri, kinds: [CHILD], first: 25, after: $childAfter) {
      edges {
        node {
          ...TwgJiraItemFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    blocksItems: jiraWorkItemHierarchy(id: $issueAri, kinds: [BLOCKS], first: 25, after: $blocksAfter) {
      edges {
        node {
          ...TwgJiraItemFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    blockedByItems: jiraWorkItemHierarchy(id: $issueAri, kinds: [BLOCKED_BY], first: 25, after: $blockedByAfter) {
      edges {
        node {
          ...TwgJiraItemFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    linkedItems: jiraWorkItemHierarchy(id: $issueAri, kinds: [LINKED], first: 25, after: $linkedAfter) {
      edges {
        node {
          ...TwgJiraItemFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    goals: jiraWorkItemGoals(id: $issueAri, first: 25, after: $goalsAfter) {
      edges {
        node {
          __typename
          ... on AtlassianGoal {
            id
            key
            name
            url
            owner {
              ...TwgUserFields
            }
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    devArtifacts: jiraWorkItemDevelopmentArtifacts(id: $issueAri, first: 25, after: $devAfter) {
      edges {
        node {
          __typename
          ... on ExternalPullRequest {
            id
            title
            displayName
            displayId
            url
            author {
              ...TwgUserFields
            }
          }
          ... on ExternalDesign {
            id
            displayName
            url
            createdBy {
              ...TwgUserFields
            }
          }
          ... on ExternalDeployment {
            id
            label
            url
            deploymentState: state
            owners {
              ...TwgUserFields
            }
          }
          ... on ExternalBuild {
            id
            displayName
            url
            buildState: state
          }
          ... on ExternalBranch {
            id
            displayName
            name
            url
            createdBy {
              ...TwgUserFields
            }
          }
          ... on ExternalCommit {
            id
            displayName
            message
            url
            author {
              ...TwgUserFields
            }
          }
          ... on ExternalRepository {
            id
            displayName
            name
            url
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    linkedDesigns: jiraWorkItemLinkedExternalDesigns(id: $issueAri, first: 25, after: $designsAfter) {
      edges {
        node {
          __typename
          ... on ExternalDesign {
            id
            displayName
            url
            createdBy {
              ...TwgUserFields
            }
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`.trim();

const TWG_CONFLUENCE_CONTEXT_QUERY = `
  fragment TwgUserFields on User {
    id
    name
    ... on AtlassianUser {
      accountId
    }
  }

  query ${TWG_CONFLUENCE_CONTEXT_OPERATION_NAME}(
    $pageAri: ID!
    $pagesAfter: String
    $ownersAfter: String
  ) {
    linkedPages: confluencePageLinkedConfluencePages(id: $pageAri, first: 25, after: $pagesAfter) {
      edges {
        node {
          __typename
          ... on ConfluencePage {
            id
            pageId
            title
            webUrl
            owner {
              ...TwgUserFields
            }
            author {
              ...TwgUserFields
            }
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
    owners: confluencePageOwners(id: $pageAri, first: 10, after: $ownersAfter) {
      edges {
        node {
          __typename
          ... on AtlassianUser {
            id
            accountId
            name
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`.trim();

const TEAMWORK_GRAPH_RELATIONSHIPS_QUERY = `
  query changeproof_relationships($rootAri: ID!, $objectTypes: [String!]!, $after: String) {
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

export interface DiscoverIssueContextParams {
  issueAri: string;
  maxPages?: number;
}

export interface DiscoverConfluenceContextParams {
  pageAri: string;
  maxPages?: number;
}

export interface TeamworkGraphClient {
  discoverIssueContext(
    ctx: RequestContext,
    params: DiscoverIssueContextParams,
  ): Promise<TwgIssueContextResult>;
  discoverConfluencePageContext(
    ctx: RequestContext,
    params: DiscoverConfluenceContextParams,
  ): Promise<TwgConfluenceContextResult>;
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

function dedupeCoverageGaps(gaps: GraphCoverageGap[]): GraphCoverageGap[] {
  const seen = new Set<string>();
  const unique: GraphCoverageGap[] = [];
  for (const gap of gaps) {
    const key = `${gap.missingScope}\0${gap.affectedObjectTypes.join(',')}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(gap);
    }
  }
  return unique;
}

/**
 * Teamwork Graph read-only query adapter (`/graphql/twg`).
 * Uses live curated TWG operations (`jiraWorkItemHierarchy`, `jiraWorkItemGoals`,
 * `jiraWorkItemDevelopmentArtifacts`, `confluencePageLinkedConfluencePages`, `confluencePageOwners`)
 * and surfaces missing-scope / 403 signals as explicit partial coverage gaps.
 * Specs: FEAT-002, architecture.md, NFR-017.
 */
export function createTeamworkGraphClient(transport: TransportClient): TeamworkGraphClient {
  assertReadOnlyQuery(TWG_ISSUE_CONTEXT_QUERY);
  assertReadOnlyQuery(TWG_CONFLUENCE_CONTEXT_QUERY);
  assertReadOnlyQuery(TEAMWORK_GRAPH_RELATIONSHIPS_QUERY);

  return {
    async discoverIssueContext(ctx, params): Promise<TwgIssueContextResult> {
      const maxPages = params.maxPages ?? DEFAULT_MAX_PAGES;
      const jiraByKey = new Map<string, TwgJiraIssueDiscovery>();
      const goalsByAri = new Map<string, TwgGoalDiscovery>();
      const devByAri = new Map<string, TwgDevArtifactDiscovery>();
      const coverageGaps: GraphCoverageGap[] = [];

      const cursors: Record<string, string | null> = {
        parentAfter: null,
        childAfter: null,
        blocksAfter: null,
        blockedByAfter: null,
        linkedAfter: null,
        goalsAfter: null,
        devAfter: null,
        designsAfter: null,
      };
      let hasNextPage = true;

      for (let pageIndex = 0; pageIndex < maxPages && hasNextPage; pageIndex++) {
        try {
          const raw: RawTwgIssueContextResponse = await transport.request({
            product: 'teamwork-graph',
            authContext: ctx.authContext ?? 'user',
            operation: 'teamworkGraph.discoverIssueContext',
            method: 'POST',
            path: '/graphql/twg',
            body: {
              query: TWG_ISSUE_CONTEXT_QUERY,
              operationName: TWG_ISSUE_CONTEXT_OPERATION_NAME,
              variables: {
                issueAri: params.issueAri,
                ...(cursors.parentAfter ? { parentAfter: cursors.parentAfter } : {}),
                ...(cursors.childAfter ? { childAfter: cursors.childAfter } : {}),
                ...(cursors.blocksAfter ? { blocksAfter: cursors.blocksAfter } : {}),
                ...(cursors.blockedByAfter ? { blockedByAfter: cursors.blockedByAfter } : {}),
                ...(cursors.linkedAfter ? { linkedAfter: cursors.linkedAfter } : {}),
                ...(cursors.goalsAfter ? { goalsAfter: cursors.goalsAfter } : {}),
                ...(cursors.devAfter ? { devAfter: cursors.devAfter } : {}),
                ...(cursors.designsAfter ? { designsAfter: cursors.designsAfter } : {}),
              },
            },
            correlationId: ctx.correlationId,
            schema: TwgIssueContextResponseSchema,
          });

          const pageGaps = extractScopeGapsFromGraphErrors(raw.errors, [
            'jira:issue',
            'atlassian:goal',
            'external:development',
          ]);
          coverageGaps.push(...pageGaps);

          const nonScopeErrors = (raw.errors ?? []).filter((err) => !isScopeGraphError(err));
          if (nonScopeErrors.length > 0 && !raw.data) {
            throw new IntegrationError(
              INTEGRATION_ERROR_CODES.UPSTREAM_ERROR,
              `Teamwork Graph issue discovery failed: ${nonScopeErrors[0]?.message ?? 'unknown error'}`,
              {
                retryable: false,
                correlationId: ctx.correlationId,
                operation: 'teamworkGraph.discoverIssueContext',
                attempt: 1,
              },
            );
          }

          const data = raw.data;
          if (!data) {
            hasNextPage = false;
            break;
          }

          const hierarchyBuckets: Array<{
            conn: typeof data.parentItems;
            kind: JiraHierarchyKind;
            cursorKey: keyof typeof cursors;
          }> = [
            { conn: data.parentItems, kind: 'PARENT', cursorKey: 'parentAfter' },
            { conn: data.childItems, kind: 'CHILD', cursorKey: 'childAfter' },
            { conn: data.blocksItems, kind: 'BLOCKS', cursorKey: 'blocksAfter' },
            { conn: data.blockedByItems, kind: 'BLOCKED_BY', cursorKey: 'blockedByAfter' },
            { conn: data.linkedItems, kind: 'LINKED', cursorKey: 'linkedAfter' },
          ];

          let anyNext = false;

          for (const bucket of hierarchyBuckets) {
            for (const edge of bucket.conn?.edges ?? []) {
              if (!edge?.node) continue;
              const mapped = mapTwgJiraWorkItem(edge.node, bucket.kind);
              jiraByKey.set(`${bucket.kind}\0${mapped.ari}`, mapped);
            }
            if (bucket.conn?.pageInfo?.hasNextPage && bucket.conn.pageInfo.endCursor) {
              cursors[bucket.cursorKey] = bucket.conn.pageInfo.endCursor;
              anyNext = true;
            } else {
              cursors[bucket.cursorKey] = null;
            }
          }

          for (const edge of data.goals?.edges ?? []) {
            if (!edge?.node) continue;
            const mapped = mapTwgGoal(edge.node);
            goalsByAri.set(mapped.ari, mapped);
          }
          if (data.goals?.pageInfo?.hasNextPage && data.goals.pageInfo.endCursor) {
            cursors.goalsAfter = data.goals.pageInfo.endCursor;
            anyNext = true;
          } else {
            cursors.goalsAfter = null;
          }

          for (const edge of data.devArtifacts?.edges ?? []) {
            if (!edge?.node) continue;
            const mapped = mapTwgDevArtifact(edge.node);
            devByAri.set(mapped.ari, mapped);
          }
          if (data.devArtifacts?.pageInfo?.hasNextPage && data.devArtifacts.pageInfo.endCursor) {
            cursors.devAfter = data.devArtifacts.pageInfo.endCursor;
            anyNext = true;
          } else {
            cursors.devAfter = null;
          }

          for (const edge of data.linkedDesigns?.edges ?? []) {
            if (!edge?.node) continue;
            const mapped = mapTwgDevArtifact(edge.node);
            devByAri.set(mapped.ari, mapped);
          }
          if (data.linkedDesigns?.pageInfo?.hasNextPage && data.linkedDesigns.pageInfo.endCursor) {
            cursors.designsAfter = data.linkedDesigns.pageInfo.endCursor;
            anyNext = true;
          } else {
            cursors.designsAfter = null;
          }

          hasNextPage = anyNext;
        } catch (err) {
          if (
            err instanceof IntegrationError &&
            (err.code === INTEGRATION_ERROR_CODES.FORBIDDEN ||
              err.code === INTEGRATION_ERROR_CODES.UNAUTHORIZED)
          ) {
            coverageGaps.push({
              missingScope: 'read:graph:issue:jira',
              affectedObjectTypes: ['jira:issue', 'atlassian:goal', 'external:development'],
              reason: 'Installation or user lacks Teamwork Graph scope (HTTP 401/403).',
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
            operation: 'teamworkGraph.discoverIssueContext',
            attempt: 1,
          },
        );
      }

      const uniqueGaps = dedupeCoverageGaps(coverageGaps);
      return {
        status: uniqueGaps.length > 0 ? 'partial' : 'complete',
        jiraIssues: Array.from(jiraByKey.values()),
        goals: Array.from(goalsByAri.values()),
        devArtifacts: Array.from(devByAri.values()),
        coverageGaps: uniqueGaps,
      };
    },

    async discoverConfluencePageContext(ctx, params): Promise<TwgConfluenceContextResult> {
      const maxPages = params.maxPages ?? DEFAULT_MAX_PAGES;
      const pagesByAri = new Map<string, TwgConfluencePageDiscovery>();
      const ownersByAccount = new Map<string, TwgUserDiscovery>();
      const coverageGaps: GraphCoverageGap[] = [];

      let pagesAfter: string | null = null;
      let ownersAfter: string | null = null;
      let hasNextPage = true;

      for (let pageIndex = 0; pageIndex < maxPages && hasNextPage; pageIndex++) {
        try {
          const raw: RawTwgConfluenceContextResponse = await transport.request({
            product: 'teamwork-graph',
            authContext: ctx.authContext ?? 'user',
            operation: 'teamworkGraph.discoverConfluencePageContext',
            method: 'POST',
            path: '/graphql/twg',
            body: {
              query: TWG_CONFLUENCE_CONTEXT_QUERY,
              operationName: TWG_CONFLUENCE_CONTEXT_OPERATION_NAME,
              variables: {
                pageAri: params.pageAri,
                ...(pagesAfter ? { pagesAfter } : {}),
                ...(ownersAfter ? { ownersAfter } : {}),
              },
            },
            correlationId: ctx.correlationId,
            schema: TwgConfluenceContextResponseSchema,
          });

          const pageGaps = extractScopeGapsFromGraphErrors(raw.errors, [
            'confluence:page',
            'atlassian:user',
          ]);
          coverageGaps.push(...pageGaps);

          const nonScopeErrors = (raw.errors ?? []).filter((err) => !isScopeGraphError(err));
          if (nonScopeErrors.length > 0 && !raw.data) {
            throw new IntegrationError(
              INTEGRATION_ERROR_CODES.UPSTREAM_ERROR,
              `Teamwork Graph Confluence discovery failed: ${nonScopeErrors[0]?.message ?? 'unknown error'}`,
              {
                retryable: false,
                correlationId: ctx.correlationId,
                operation: 'teamworkGraph.discoverConfluencePageContext',
                attempt: 1,
              },
            );
          }

          const data = raw.data;
          if (!data) {
            hasNextPage = false;
            break;
          }

          let anyNext = false;

          for (const edge of data.linkedPages?.edges ?? []) {
            if (!edge?.node) continue;
            const mapped = mapTwgConfluencePage(edge.node);
            pagesByAri.set(mapped.ari, mapped);
          }
          if (data.linkedPages?.pageInfo?.hasNextPage && data.linkedPages.pageInfo.endCursor) {
            pagesAfter = data.linkedPages.pageInfo.endCursor;
            anyNext = true;
          } else {
            pagesAfter = null;
          }

          for (const edge of data.owners?.edges ?? []) {
            if (!edge?.node) continue;
            const mapped = mapTwgUser(edge.node);
            if (mapped) {
              ownersByAccount.set(mapped.accountId, mapped);
            }
          }
          if (data.owners?.pageInfo?.hasNextPage && data.owners.pageInfo.endCursor) {
            ownersAfter = data.owners.pageInfo.endCursor;
            anyNext = true;
          } else {
            ownersAfter = null;
          }

          hasNextPage = anyNext;
        } catch (err) {
          if (
            err instanceof IntegrationError &&
            (err.code === INTEGRATION_ERROR_CODES.FORBIDDEN ||
              err.code === INTEGRATION_ERROR_CODES.UNAUTHORIZED)
          ) {
            coverageGaps.push({
              missingScope: 'read:graph:page:confluence',
              affectedObjectTypes: ['confluence:page', 'atlassian:user'],
              reason: 'Installation or user lacks Teamwork Graph Confluence scope (HTTP 401/403).',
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
            operation: 'teamworkGraph.discoverConfluencePageContext',
            attempt: 1,
          },
        );
      }

      const uniqueGaps = dedupeCoverageGaps(coverageGaps);
      return {
        status: uniqueGaps.length > 0 ? 'partial' : 'complete',
        linkedPages: Array.from(pagesByAri.values()),
        owners: Array.from(ownersByAccount.values()),
        coverageGaps: uniqueGaps,
      };
    },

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
            path: '/graphql/twg',
            body: {
              query: TEAMWORK_GRAPH_RELATIONSHIPS_QUERY,
              operationName: 'changeproof_relationships',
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
              missingScope: 'read:graph:issue:jira',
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
