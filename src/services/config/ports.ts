import type { JiraClient } from '../../integrations';
import type {
  ConfigValidationPort,
  IssueTypeValidationSummary,
  ProjectValidationSummary,
} from './types';

/**
 * Adapts `IntegrationAdapter.jira` (from `src/integrations`) to `ConfigValidationPort`.
 * Matches projects by ID (or key) and issue types by ID (or case-insensitive name).
 * Specs: FEAT-008, architecture.md, NFR-017.
 */
export function createJiraConfigValidationPort(
  jira: Pick<JiraClient, 'listProjects' | 'listIssueTypesForProject'>,
): ConfigValidationPort {
  return {
    async validateProjects(ctx, projectIds): Promise<ProjectValidationSummary> {
      const projects = await jira.listProjects({
        correlationId: ctx.correlationId,
        authContext: 'user',
      });

      const byId = new Map(projects.map((p) => [p.id, p]));
      const byKey = new Map(projects.map((p) => [p.key.toUpperCase(), p]));

      const validIds: string[] = [];
      const missingIds: string[] = [];
      const matched: Array<{ id: string; key: string; name: string }> = [];

      for (const rawId of projectIds) {
        const trimmed = rawId.trim();
        const found = byId.get(trimmed) ?? byKey.get(trimmed.toUpperCase());
        if (found) {
          validIds.push(found.id);
          matched.push({ id: found.id, key: found.key, name: found.name });
        } else {
          missingIds.push(rawId);
        }
      }

      return { validIds, missingIds, projects: matched };
    },

    async validateIssueTypes(ctx, issueTypeIds): Promise<IssueTypeValidationSummary> {
      const available = await jira.listIssueTypesForProject({
        correlationId: ctx.correlationId,
        authContext: 'user',
      });

      const byId = new Map(available.map((t) => [t.id, t]));
      const byName = new Map(available.map((t) => [t.name.toLowerCase(), t]));

      const validIds: string[] = [];
      const missingIds: string[] = [];
      const matched: Array<{ id: string; name: string }> = [];

      for (const rawType of issueTypeIds) {
        const trimmed = rawType.trim();
        const found = byId.get(trimmed) ?? byName.get(trimmed.toLowerCase());
        if (found) {
          validIds.push(found.id);
          matched.push({ id: found.id, name: found.name });
        } else {
          missingIds.push(rawType);
        }
      }

      return { validIds, missingIds, issueTypes: matched };
    },
  };
}
