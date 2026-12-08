import type {
  RawGraphError,
  RawTeamworkGraphEdge,
  RawTeamworkGraphResponse,
  RawTwgAtlassianGoalNode,
  RawTwgConfluencePageNode,
  RawTwgDevArtifactNode,
  RawTwgJiraWorkItemNode,
  RawTwgUser,
} from './schemas';

/**
 * Domain models mapped from validated Teamwork Graph responses (`/graphql/twg`).
 */

export interface GraphRelationship {
  sourceAri: string;
  targetAri: string;
  targetType: string;
  relationshipType: string;
  targetTitle?: string;
}

export interface GraphCoverageGap {
  missingScope: string;
  affectedObjectTypes: string[];
  reason: string;
}

export interface TeamworkGraphResult {
  status: 'complete' | 'partial';
  relationships: GraphRelationship[];
  coverageGaps: GraphCoverageGap[];
}

export type JiraHierarchyKind = 'PARENT' | 'CHILD' | 'BLOCKS' | 'BLOCKED_BY' | 'LINKED';

export interface TwgJiraIssueDiscovery {
  ari: string;
  issueId?: string;
  key?: string;
  summary?: string;
  webUrl?: string;
  kind: JiraHierarchyKind;
  assigneeAccountId?: string;
}

export interface TwgGoalDiscovery {
  ari: string;
  key?: string;
  name?: string;
  url?: string;
  ownerAccountId?: string;
}

export interface TwgDevArtifactDiscovery {
  ari: string;
  typename: string;
  title: string;
  url?: string;
  ownerAccountId?: string;
}

export interface TwgIssueContextResult {
  status: 'complete' | 'partial';
  jiraIssues: TwgJiraIssueDiscovery[];
  goals: TwgGoalDiscovery[];
  devArtifacts: TwgDevArtifactDiscovery[];
  coverageGaps: GraphCoverageGap[];
}

export interface TwgConfluencePageDiscovery {
  ari: string;
  pageId: string;
  title?: string;
  webUrl?: string;
  ownerAccountId?: string;
  authorAccountId?: string;
}

export interface TwgUserDiscovery {
  ari: string;
  accountId: string;
  name?: string;
}

export interface TwgConfluenceContextResult {
  status: 'complete' | 'partial';
  linkedPages: TwgConfluencePageDiscovery[];
  owners: TwgUserDiscovery[];
  coverageGaps: GraphCoverageGap[];
}

const IDENTITY_ARI_PREFIX = 'ari:cloud:identity::user/';

export function extractAccountIdFromUser(user: RawTwgUser | null | undefined): string | undefined {
  if (!user) {
    return undefined;
  }
  if (user.accountId && user.accountId.trim().length > 0) {
    return user.accountId.trim();
  }
  if (user.id.startsWith(IDENTITY_ARI_PREFIX)) {
    const candidate = user.id.slice(IDENTITY_ARI_PREFIX.length).trim();
    return candidate.length > 0 ? candidate : undefined;
  }
  return undefined;
}

function extractTailId(ari: string): string {
  const idx = ari.lastIndexOf('/');
  return idx >= 0 ? ari.slice(idx + 1) : ari;
}

export function mapTwgJiraWorkItem(
  node: RawTwgJiraWorkItemNode,
  kind: JiraHierarchyKind,
): TwgJiraIssueDiscovery {
  const assigneeAccountId = extractAccountIdFromUser(node.assignee);
  return {
    ari: node.id,
    ...(node.issueId ? { issueId: node.issueId } : {}),
    ...(node.key ? { key: node.key } : {}),
    ...(node.summary ? { summary: node.summary } : {}),
    ...(node.webUrl ? { webUrl: node.webUrl } : {}),
    kind,
    ...(assigneeAccountId ? { assigneeAccountId } : {}),
  };
}

export function mapTwgGoal(node: RawTwgAtlassianGoalNode): TwgGoalDiscovery {
  const ownerAccountId = extractAccountIdFromUser(node.owner);
  return {
    ari: node.id,
    ...(node.key ? { key: node.key } : {}),
    ...(node.name ? { name: node.name } : {}),
    ...(node.url ? { url: node.url } : {}),
    ...(ownerAccountId ? { ownerAccountId } : {}),
  };
}

export function mapTwgDevArtifact(node: RawTwgDevArtifactNode): TwgDevArtifactDiscovery {
  const rawLabel =
    node.title ??
    node.displayName ??
    node.name ??
    node.label ??
    node.message?.split('\n')[0] ??
    node.displayId ??
    extractTailId(node.id);

  const prefix =
    node.__typename === 'ExternalPullRequest'
      ? 'PR'
      : node.__typename === 'ExternalDesign'
        ? 'Design'
        : node.__typename === 'ExternalDeployment'
          ? 'Deployment'
          : node.__typename === 'ExternalBuild'
            ? 'Build'
            : node.__typename === 'ExternalBranch'
              ? 'Branch'
              : node.__typename === 'ExternalCommit'
                ? 'Commit'
                : node.__typename === 'ExternalRepository'
                  ? 'Repository'
                  : node.__typename;

  const ownerAccountId =
    extractAccountIdFromUser(node.author) ??
    extractAccountIdFromUser(node.createdBy) ??
    extractAccountIdFromUser(node.owners?.find((o) => Boolean(o)) ?? undefined);

  return {
    ari: node.id,
    typename: node.__typename,
    title: `${prefix}: ${rawLabel}`,
    ...(node.url ? { url: node.url } : {}),
    ...(ownerAccountId ? { ownerAccountId } : {}),
  };
}

export function mapTwgConfluencePage(node: RawTwgConfluencePageNode): TwgConfluencePageDiscovery {
  const ownerAccountId = extractAccountIdFromUser(node.owner);
  const authorAccountId = extractAccountIdFromUser(node.author);
  const pageId = (node.pageId && node.pageId.trim()) || extractTailId(node.id);

  return {
    ari: node.id,
    pageId,
    ...(node.title ? { title: node.title } : {}),
    ...(node.webUrl ? { webUrl: node.webUrl } : {}),
    ...(ownerAccountId ? { ownerAccountId } : {}),
    ...(authorAccountId ? { authorAccountId } : {}),
  };
}

export function mapTwgUser(user: RawTwgUser): TwgUserDiscovery | null {
  const accountId = extractAccountIdFromUser(user);
  if (!accountId) {
    return null;
  }
  return {
    ari: user.id,
    accountId,
    ...(user.name ? { name: user.name } : {}),
  };
}

export function isScopeGraphError(err: RawGraphError): boolean {
  const ext = err.extensions;
  return Boolean(
    ext?.code === 'MISSING_SCOPE' ||
    ext?.code === 'INSUFFICIENT_SCOPES' ||
    ext?.code === 'FORBIDDEN' ||
    ext?.missingScope ||
    ext?.missingScopes?.length ||
    /missing.+scope|insufficient.+scope/i.test(err.message),
  );
}

const PATH_TO_OBJECT_TYPE: Record<string, string> = {
  parentItems: 'jira:issue',
  childItems: 'jira:issue',
  blocksItems: 'jira:issue',
  blockedByItems: 'jira:issue',
  linkedItems: 'jira:issue',
  goals: 'atlassian:goal',
  devArtifacts: 'external:development',
  linkedPages: 'confluence:page',
  owners: 'atlassian:user',
};

export function extractScopeGapsFromGraphErrors(
  errors: readonly RawGraphError[] | null | undefined,
  fallbackObjectTypes: string[],
): GraphCoverageGap[] {
  const gaps: GraphCoverageGap[] = [];
  for (const err of errors ?? []) {
    if (!isScopeGraphError(err)) {
      continue;
    }
    const ext = err.extensions;
    const scopes = [
      ...(ext?.missingScope ? [ext.missingScope] : []),
      ...(ext?.missingScopes ?? []),
    ];
    const resolvedScopes = scopes.length > 0 ? scopes : ['unknown_graph_scope'];
    const pathRoot = typeof err.path?.[0] === 'string' ? err.path[0] : undefined;
    const inferredType = pathRoot ? PATH_TO_OBJECT_TYPE[pathRoot] : undefined;
    const affected =
      ext?.affectedObjectTypes && ext.affectedObjectTypes.length > 0
        ? ext.affectedObjectTypes
        : inferredType
          ? [inferredType]
          : fallbackObjectTypes;

    for (const scope of resolvedScopes) {
      gaps.push({
        missingScope: scope,
        affectedObjectTypes: affected,
        reason: err.message,
      });
    }
  }
  return gaps;
}

export function mapGraphEdge(sourceAri: string, edge: RawTeamworkGraphEdge): GraphRelationship {
  return {
    sourceAri,
    targetAri: edge.node.ari,
    targetType: edge.node.objectType,
    relationshipType: edge.relationshipType,
    ...(edge.node.title ? { targetTitle: edge.node.title } : {}),
  };
}

export function extractGraphCoverageGaps(
  raw: RawTeamworkGraphResponse,
  requestedObjectTypes: string[],
): GraphCoverageGap[] {
  const gaps: GraphCoverageGap[] = [];

  for (const item of raw.data?.relationships?.missingScopes ?? []) {
    gaps.push({
      missingScope: item.scope,
      affectedObjectTypes:
        item.affectedObjectTypes.length > 0 ? item.affectedObjectTypes : requestedObjectTypes,
      reason: item.reason ?? `Missing Teamwork Graph scope: ${item.scope}`,
    });
  }

  gaps.push(...extractScopeGapsFromGraphErrors(raw.errors, requestedObjectTypes));
  return gaps;
}
