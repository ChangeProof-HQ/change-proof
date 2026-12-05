import type { RequestContext, TransportClient } from '../transport';
import {
  mapJiraIssue,
  mapJiraIssueType,
  mapJiraMetadataProbe,
  mapJiraProject,
  mapJiraRemoteLink,
  type JiraIssue,
  type JiraIssueType,
  type JiraMetadataProbe,
  type JiraProject,
  type JiraRemoteLink,
} from './mappers';
import {
  JiraBulkUsersSchema,
  JiraIssueSchema,
  JiraIssueTypesArraySchema,
  JiraMetadataProbeSchema,
  JiraIssuePickerSchema,
  JiraMyPermissionsSchema,
  JiraPagedProjectsSchema,
  JiraRemoteLinksArraySchema,
  JiraSearchJqlSchema,
  JiraSearchUsersSchema,
} from './schemas';

export interface ProjectValidationResult {
  validKeys: string[];
  missingKeys: string[];
  projects: JiraProject[];
}

export interface IssueTypeValidationResult {
  validTypes: JiraIssueType[];
  missingTypes: string[];
}

export interface JiraClient {
  listProjects(
    ctx: RequestContext,
    options?: { query?: string; maxPages?: number },
  ): Promise<JiraProject[]>;
  validateProjects(ctx: RequestContext, projectKeys: string[]): Promise<ProjectValidationResult>;
  listIssueTypesForProject(ctx: RequestContext, projectId?: string): Promise<JiraIssueType[]>;
  validateIssueTypes(
    ctx: RequestContext,
    projectId: string | undefined,
    expectedTypes: string[],
  ): Promise<IssueTypeValidationResult>;
  getIssue(ctx: RequestContext, issueIdOrKey: string): Promise<JiraIssue>;
  getIssueMetadataProbe(
    ctx: Pick<RequestContext, 'correlationId'>,
    issueIdOrKey: string,
  ): Promise<JiraMetadataProbe>;
  getRemoteLinks(ctx: RequestContext, issueIdOrKey: string): Promise<JiraRemoteLink[]>;
  getUsersBulk?(
    ctx: RequestContext,
    accountIds: string[],
  ): Promise<Array<{ accountId: string; displayName: string }>>;
  searchUsers?(
    ctx: RequestContext,
    query: string,
  ): Promise<Array<{ accountId: string; displayName: string }>>;
  searchIssues?(
    ctx: RequestContext,
    query: string,
  ): Promise<Array<{ id: string; key: string; summary: string }>>;
  /**
   * Asks Jira whether the acting user holds the global `ADMINISTER` permission.
   * An absent or unreadable permission entry is a denial (NFR-017, NFR-024).
   */
  hasAdministratorPermission(ctx: RequestContext): Promise<boolean>;
}

/**
 * Jira Cloud REST v3 adapter.
 * Specs: FEAT-002, FEAT-008, architecture.md, NFR-017.
 */
export function createJiraClient(transport: TransportClient): JiraClient {
  return {
    async listProjects(ctx, options) {
      const rawProjects = await transport.paginate({
        product: 'jira',
        authContext: ctx.authContext ?? 'user',
        operation: 'jira.listProjects',
        initialPath: '/rest/api/3/project/search',
        initialQuery: {
          startAt: 0,
          maxResults: 50,
          ...(options?.query ? { query: options.query } : {}),
        },
        correlationId: ctx.correlationId,
        schema: JiraPagedProjectsSchema,
        maxPages: options?.maxPages,
        extractItems: (page) => page.values,
        getNextPage: (page) => {
          if (page.isLast) {
            return null;
          }
          const nextStartAt = page.startAt + page.values.length;
          if (nextStartAt >= page.total || page.values.length === 0) {
            return null;
          }
          return {
            path: '/rest/api/3/project/search',
            query: {
              startAt: nextStartAt,
              maxResults: page.maxResults,
              ...(options?.query ? { query: options.query } : {}),
            },
          };
        },
      });

      return rawProjects.map(mapJiraProject);
    },

    async validateProjects(ctx, projectKeys) {
      const projects = await this.listProjects(ctx);
      const byKey = new Map(projects.map((p) => [p.key.toUpperCase(), p]));
      const validKeys: string[] = [];
      const missingKeys: string[] = [];
      const matchedProjects: JiraProject[] = [];

      for (const rawKey of projectKeys) {
        const normalized = rawKey.trim().toUpperCase();
        const found = byKey.get(normalized);
        if (found) {
          validKeys.push(found.key);
          matchedProjects.push(found);
        } else {
          missingKeys.push(rawKey);
        }
      }

      return {
        validKeys,
        missingKeys,
        projects: matchedProjects,
      };
    },

    async listIssueTypesForProject(ctx, projectId) {
      const rawTypes = await transport.request({
        product: 'jira',
        authContext: ctx.authContext ?? 'user',
        operation: 'jira.listIssueTypes',
        method: 'GET',
        path: projectId ? '/rest/api/3/issuetype/project' : '/rest/api/3/issuetype',
        query: projectId ? { projectId } : undefined,
        correlationId: ctx.correlationId,
        schema: JiraIssueTypesArraySchema,
      });

      return rawTypes.map(mapJiraIssueType);
    },

    async validateIssueTypes(ctx, projectId, expectedTypes) {
      const available = await this.listIssueTypesForProject(ctx, projectId);
      const byId = new Map(available.map((t) => [t.id, t]));
      const byName = new Map(available.map((t) => [t.name.toLowerCase(), t]));

      const validTypes: JiraIssueType[] = [];
      const missingTypes: string[] = [];

      for (const expected of expectedTypes) {
        const match = byId.get(expected) ?? byName.get(expected.trim().toLowerCase());
        if (match) {
          validTypes.push(match);
        } else {
          missingTypes.push(expected);
        }
      }

      return {
        validTypes,
        missingTypes,
      };
    },

    async getIssue(ctx, issueIdOrKey) {
      const raw = await transport.request({
        product: 'jira',
        authContext: ctx.authContext ?? 'user',
        operation: 'jira.getIssue',
        method: 'GET',
        path: `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}`,
        query: {
          fields: 'summary,description,issuetype,project,status,assignee,updated,issuelinks',
        },
        correlationId: ctx.correlationId,
        schema: JiraIssueSchema,
      });

      return mapJiraIssue(raw);
    },

    async getIssueMetadataProbe(ctx, issueIdOrKey) {
      // NFR-017, NFR-034: App probe is strictly metadata-only (id, key).
      const raw = await transport.request({
        product: 'jira',
        authContext: 'app',
        operation: 'jira.getIssueMetadataProbe',
        method: 'GET',
        path: `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}`,
        query: {
          fields: 'id,key',
        },
        correlationId: ctx.correlationId,
        schema: JiraMetadataProbeSchema,
      });

      return mapJiraMetadataProbe(raw);
    },

    async getRemoteLinks(ctx, issueIdOrKey) {
      const raw = await transport.request({
        product: 'jira',
        authContext: ctx.authContext ?? 'user',
        operation: 'jira.getRemoteLinks',
        method: 'GET',
        path: `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}/remotelink`,
        correlationId: ctx.correlationId,
        schema: JiraRemoteLinksArraySchema,
      });

      return raw.map(mapJiraRemoteLink);
    },

    async getUsersBulk(ctx, accountIds) {
      const uniqueIds = Array.from(
        new Set(accountIds.map((id) => id.trim()).filter(Boolean)),
      ).slice(0, 50);
      if (uniqueIds.length === 0) {
        return [];
      }

      const fetchBatch = async (ids: string[]) => {
        const qs = ids.map((id) => `accountId=${encodeURIComponent(id)}`).join('&');
        const raw = await transport.request({
          product: 'jira',
          authContext: ctx.authContext ?? 'user',
          operation: 'jira.getUsersBulk',
          method: 'GET',
          path: `/rest/api/3/user/bulk?${qs}`,
          correlationId: ctx.correlationId,
          schema: JiraBulkUsersSchema,
        });
        return raw.values
          .filter((u) => Boolean(u.accountId && u.displayName))
          .map((u) => ({ accountId: u.accountId, displayName: u.displayName as string }));
      };

      try {
        return await fetchBatch(uniqueIds);
      } catch {
        // A single invalid/manual accountId (e.g. "larry_mosh") causes Jira bulk lookup to 400;
        // fall back per ID so valid Atlassian accountIds still resolve to display names.
        const settled = await Promise.allSettled(uniqueIds.map((id) => fetchBatch([id])));
        const results: Array<{ accountId: string; displayName: string }> = [];
        for (const item of settled) {
          if (item.status === 'fulfilled') {
            results.push(...item.value);
          }
        }
        return results;
      }
    },

    async searchUsers(ctx, query) {
      const q = query.trim();
      const raw = await transport.request({
        product: 'jira',
        authContext: ctx.authContext ?? 'user',
        operation: 'jira.searchUsers',
        method: 'GET',
        path: `/rest/api/3/user/search?query=${encodeURIComponent(q)}&maxResults=15`,
        correlationId: ctx.correlationId,
        schema: JiraSearchUsersSchema,
      });
      return raw
        .filter(
          (u) =>
            u.active !== false && u.accountType !== 'app' && Boolean(u.accountId && u.displayName),
        )
        .map((u) => ({ accountId: u.accountId, displayName: u.displayName as string }));
    },

    async searchIssues(ctx, query) {
      const q = query.trim();

      // Primary: Jira issue picker matches partial keys (e.g. "ENG") and summaries.
      try {
        const pickerRaw = await transport.request({
          product: 'jira',
          authContext: ctx.authContext ?? 'user',
          operation: 'jira.issuePicker',
          method: 'GET',
          path: '/rest/api/3/issue/picker',
          query: {
            query: q,
            currentJQL: 'updated >= -365d ORDER BY updated DESC',
            showSubTasks: 'true',
          },
          correlationId: ctx.correlationId,
          schema: JiraIssuePickerSchema,
        });

        const seen = new Set<string>();
        const picked: Array<{ id: string; key: string; summary: string }> = [];
        for (const section of pickerRaw.sections ?? []) {
          for (const issue of section.issues ?? []) {
            if (seen.has(issue.key)) continue;
            seen.add(issue.key);
            picked.push({
              id: issue.id,
              key: issue.key,
              summary: issue.summaryText ?? issue.summary ?? '',
            });
          }
        }
        if (picked.length > 0) {
          return picked.slice(0, 20);
        }
      } catch {
        // Fall back to bounded JQL search below.
      }

      const escaped = q.replace(/["\\]/g, ' ').trim();
      const isExactKey = /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(q);
      const jql = !escaped
        ? 'updated >= -365d ORDER BY updated DESC'
        : isExactKey
          ? `key = "${q.toUpperCase()}" OR summary ~ "${escaped}" ORDER BY updated DESC`
          : `summary ~ "${escaped}" ORDER BY updated DESC`;

      const raw = await transport.request({
        product: 'jira',
        authContext: ctx.authContext ?? 'user',
        operation: 'jira.searchIssues',
        method: 'GET',
        path: '/rest/api/3/search/jql',
        query: {
          jql,
          fields: 'summary',
          maxResults: '20',
        },
        correlationId: ctx.correlationId,
        schema: JiraSearchJqlSchema,
      });

      return raw.issues.map((issue) => ({
        id: issue.id,
        key: issue.key,
        summary: issue.fields?.summary ?? '',
      }));
    },

    async hasAdministratorPermission(ctx) {
      // NFR-017, NFR-024: the acting user's own global permission, never the app's.
      const raw = await transport.request({
        product: 'jira',
        authContext: ctx.authContext ?? 'user',
        operation: 'jira.myPermissions',
        method: 'GET',
        path: '/rest/api/3/mypermissions',
        query: { permissions: 'ADMINISTER' },
        correlationId: ctx.correlationId,
        schema: JiraMyPermissionsSchema,
      });

      return raw.permissions.ADMINISTER?.havePermission === true;
    },
  };
}
