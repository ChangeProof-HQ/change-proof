import type { ChangeImpactService, ServiceError } from '../../services/change-impact';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { executeIdempotent, type IdempotencyStore } from '../lib/idempotency';
import { createLogger } from '../lib/logger';
import {
  AddManualArtifactRequestSchema,
  ChangeRecordOutputSchema,
  CheckChangeDriftOutputSchema,
  CheckChangeDriftRequestSchema,
  CreateChangeRequestSchema,
  DeleteChangeOutputSchema,
  DeleteChangeRequestSchema,
  GetChangeRequestSchema,
  GetScanStatusOutputSchema,
  GetScanStatusRequestSchema,
  ImpactArtifactOutputSchema,
  ListChangesOutputSchema,
  ListChangesRequestSchema,
  ListImpactArtifactsOutputSchema,
  ListImpactArtifactsRequestSchema,
  RecheckArtifactReadabilityRequestSchema,
  RemoveArtifactOutputSchema,
  RemoveArtifactRequestSchema,
  ResolveUsersOutputSchema,
  ResolveUsersRequestSchema,
  SearchJiraIssuesOutputSchema,
  SearchJiraIssuesRequestSchema,
  SearchUsersOutputSchema,
  SearchUsersRequestSchema,
  LookupJiraIssueRequestSchema,
  StartScanOutputSchema,
  StartScanRequestSchema,
  UpdateArtifactDispositionRequestSchema,
  UpdateChangeRequestSchema,
  type ChangeRecordOutput,
  type CheckChangeDriftOutput,
  type GetScanStatusOutput,
  type ImpactArtifactOutput,
  type ListChangesOutput,
  type ListImpactArtifactsOutput,
  type LookupJiraIssueOutput,
  type StartScanOutput,
} from './schema';

export interface ChangeAuthorizationPort {
  canAccessProject(ctx: RequestContext, projectId: string): Promise<boolean>;
}

export interface ChangeResolverDependencies {
  changeImpactService: ChangeImpactService;
  auth: ChangeAuthorizationPort;
  idempotencyStore?: IdempotencyStore;
  jira?: {
    listProjects(ctx: {
      correlationId: string;
      authContext?: 'user' | 'app';
    }): Promise<Array<{ id: string; key: string }>>;
    getIssue?(
      ctx: { correlationId: string; authContext?: 'user' | 'app' },
      issueIdOrKey: string,
    ): Promise<{
      id: string;
      key: string;
      title: string;
      description?: string;
      assigneeAccountId?: string;
    }>;
    getUsersBulk?(
      ctx: { correlationId: string; authContext?: 'user' | 'app' },
      accountIds: string[],
    ): Promise<Array<{ accountId: string; displayName: string }>>;
    searchUsers?(
      ctx: { correlationId: string; authContext?: 'user' | 'app' },
      query: string,
    ): Promise<Array<{ accountId: string; displayName: string }>>;
    searchIssues?(
      ctx: { correlationId: string; authContext?: 'user' | 'app' },
      query: string,
    ): Promise<Array<{ id: string; key: string; summary: string }>>;
  };
}

function mapServiceErrorToAppError(error: ServiceError): AppError {
  switch (error.code) {
    case 'VALIDATION_ERROR':
      return new AppError(ERROR_CODES.VALIDATION_ERROR, error.message, {
        details: error.details,
      });
    case 'FORBIDDEN':
      return new AppError(ERROR_CODES.FORBIDDEN, error.message);
    case 'NOT_FOUND':
      return new AppError(ERROR_CODES.NOT_FOUND, error.message);
    case 'CONFLICT':
      return new AppError(ERROR_CODES.CONFLICT, error.message);
    case 'RATE_LIMITED':
      return new AppError(ERROR_CODES.RATE_LIMITED, error.message, { retryable: true });
    case 'DEPENDENCY_UNAVAILABLE':
      return new AppError(ERROR_CODES.DEPENDENCY_UNAVAILABLE, error.message);
    case 'INTERNAL_ERROR':
    default:
      return new AppError(ERROR_CODES.INTERNAL_ERROR, error.message);
  }
}

/**
 * Resolvers for Change intake, workspace listing, impact scan orchestration,
 * register listing, manual artifact linking, disposition updates, and readability re-checks.
 * Specs: FEAT-001, FEAT-002, NFR-002, NFR-017, NFR-020, NFR-023, NFR-024, NFR-034.
 */
export function createChangeResolvers(deps: ChangeResolverDependencies) {
  async function loadAuthorizedChange(ctx: RequestContext, changeId: string) {
    const changeResult = await deps.changeImpactService.getChange({
      cloudId: ctx.cloudId,
      correlationId: ctx.correlationId,
      changeId,
    });
    if (!changeResult.ok) {
      throw mapServiceErrorToAppError(changeResult.error);
    }

    const allowed = await deps.auth.canAccessProject(ctx, changeResult.value.projectId);
    if (!allowed) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'You do not have permission to access this change project.',
      );
    }

    return changeResult.value;
  }

  return {
    async createChange(req: ResolverRequest): Promise<ChangeRecordOutput> {
      const parsed = CreateChangeRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({ correlationId: ctx.correlationId, resolver: 'createChange' });

      const keyPrefix = parsed.jiraIssueKey.split('-')[0]?.toUpperCase() ?? '';
      let targetProjectId = parsed.projectId;

      if (
        deps.jira &&
        (parsed.projectId === 'proj-1' || parsed.projectId.toUpperCase() === keyPrefix)
      ) {
        try {
          const projects = await deps.jira.listProjects({
            correlationId: ctx.correlationId,
            authContext: 'user',
          });
          const matched = projects.find((p) => p.key.toUpperCase() === keyPrefix);
          if (matched) {
            targetProjectId = matched.id;
          }
        } catch {
          // ignore lookup failure
        }
      }

      const allowed = await deps.auth.canAccessProject(ctx, targetProjectId);
      if (!allowed) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'You do not have permission to create changes in this Jira project.',
        );
      }

      const { idempotencyKey, ...changeInput } = parsed;

      const executeCreate = async (): Promise<ChangeRecordOutput> => {
        const result = await deps.changeImpactService.createChange({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...changeInput,
          projectId: targetProjectId,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return ChangeRecordOutputSchema.parse(result.value);
      };

      if (idempotencyKey && deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:createChange`,
          key: idempotencyKey,
          payload: changeInput,
          fn: executeCreate,
        });
        logger.info('Change intake processed', { replayed, changeId: result.id });
        return result;
      }

      const result = await executeCreate();
      logger.info('Change intake processed', { replayed: false, changeId: result.id });
      return result;
    },

    async listChanges(req: ResolverRequest): Promise<ListChangesOutput> {
      const parsed = ListChangesRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      if (parsed.projectId) {
        const allowed = await deps.auth.canAccessProject(ctx, parsed.projectId);
        if (!allowed) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'You do not have permission to view changes in this Jira project.',
          );
        }
      }

      const result = await deps.changeImpactService.listChanges({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        ...parsed,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      // Filter workspace results by project permission (NFR-017: deny by default).
      const permissionCache = new Map<string, boolean>();
      const visibleItems = [];
      for (const item of result.value.items) {
        let allowed = permissionCache.get(item.projectId);
        if (allowed === undefined) {
          allowed = await deps.auth.canAccessProject(ctx, item.projectId);
          permissionCache.set(item.projectId, allowed);
        }
        if (allowed) {
          visibleItems.push(item);
        }
      }

      return ListChangesOutputSchema.parse({
        items: visibleItems,
        total: visibleItems.length,
        limit: result.value.limit,
        offset: result.value.offset,
      });
    },

    async getChange(req: ResolverRequest): Promise<ChangeRecordOutput> {
      const parsed = GetChangeRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const change = await loadAuthorizedChange(ctx, parsed.changeId);
      return ChangeRecordOutputSchema.parse(change);
    },

    async updateChange(req: ResolverRequest): Promise<ChangeRecordOutput> {
      const parsed = UpdateChangeRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({ correlationId: ctx.correlationId, resolver: 'updateChange' });

      await loadAuthorizedChange(ctx, parsed.changeId);
      const result = await deps.changeImpactService.updateChange({
        cloudId: ctx.cloudId,
        accountId: ctx.accountId,
        correlationId: ctx.correlationId,
        ...parsed,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }
      logger.info('Change record updated', { changeId: result.value.id });
      return ChangeRecordOutputSchema.parse(result.value);
    },

    async startScan(req: ResolverRequest): Promise<StartScanOutput> {
      const parsed = StartScanRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({ correlationId: ctx.correlationId, resolver: 'startScan' });

      await loadAuthorizedChange(ctx, parsed.changeId);
      const { idempotencyKey, ...scanInput } = parsed;

      const executeStart = async (): Promise<StartScanOutput> => {
        const result = await deps.changeImpactService.startScan({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          changeId: scanInput.changeId,
          ...(scanInput.mode ? { mode: scanInput.mode } : {}),
          ...(idempotencyKey ? { idempotencyKey } : {}),
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return StartScanOutputSchema.parse(result.value);
      };

      if (idempotencyKey && deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:startScan`,
          key: idempotencyKey,
          payload: scanInput,
          fn: executeStart,
        });
        logger.info('Impact scan started', { replayed, runId: result.run.id });
        return result;
      }

      const result = await executeStart();
      logger.info('Impact scan started', { replayed: result.replayed, runId: result.run.id });
      return result;
    },

    async getScanStatus(req: ResolverRequest): Promise<GetScanStatusOutput> {
      const parsed = GetScanStatusRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      await loadAuthorizedChange(ctx, parsed.changeId);

      const result = await deps.changeImpactService.getScanStatus({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
        ...(parsed.runId ? { runId: parsed.runId } : {}),
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return GetScanStatusOutputSchema.parse(result.value);
    },

    async checkChangeDrift(req: ResolverRequest): Promise<CheckChangeDriftOutput> {
      const parsed = CheckChangeDriftRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'checkChangeDrift',
      });

      const change = await loadAuthorizedChange(ctx, parsed.changeId);

      const result = await deps.changeImpactService.checkChangeDrift({
        cloudId: ctx.cloudId,
        accountId: ctx.accountId,
        correlationId: ctx.correlationId,
        changeId: change.id,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      const output = CheckChangeDriftOutputSchema.parse(result.value);
      logger.info('Drift check completed', {
        changeId: change.id,
        changedCount: output.changedCount,
        stale: output.stale,
      });
      return output;
    },

    async listImpactArtifacts(req: ResolverRequest): Promise<ListImpactArtifactsOutput> {
      const parsed = ListImpactArtifactsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      await loadAuthorizedChange(ctx, parsed.changeId);

      const result = await deps.changeImpactService.listImpactArtifacts({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        ...parsed,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return ListImpactArtifactsOutputSchema.parse(result.value);
    },

    async addManualArtifact(req: ResolverRequest): Promise<ImpactArtifactOutput> {
      const parsed = AddManualArtifactRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'addManualArtifact',
      });

      await loadAuthorizedChange(ctx, parsed.changeId);
      const { idempotencyKey, ...artifactInput } = parsed;

      const executeAdd = async (): Promise<ImpactArtifactOutput> => {
        const result = await deps.changeImpactService.addManualArtifact({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...artifactInput,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return ImpactArtifactOutputSchema.parse(result.value);
      };

      if (idempotencyKey && deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:addManualArtifact`,
          key: idempotencyKey,
          payload: artifactInput,
          fn: executeAdd,
        });
        logger.info('Manual artifact linked', { replayed, artifactId: result.id });
        return result;
      }

      const result = await executeAdd();
      logger.info('Manual artifact linked', { replayed: false, artifactId: result.id });
      return result;
    },

    async updateArtifactDisposition(req: ResolverRequest): Promise<ImpactArtifactOutput> {
      const parsed = UpdateArtifactDispositionRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'updateArtifactDisposition',
      });

      await loadAuthorizedChange(ctx, parsed.changeId);
      const { idempotencyKey, ...dispositionInput } = parsed;

      const executeUpdate = async (): Promise<ImpactArtifactOutput> => {
        const result = await deps.changeImpactService.updateArtifactDisposition({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...dispositionInput,
        });
        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }
        return ImpactArtifactOutputSchema.parse(result.value);
      };

      if (idempotencyKey && deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:updateArtifactDisposition`,
          key: idempotencyKey,
          payload: dispositionInput,
          fn: executeUpdate,
        });
        logger.info('Artifact disposition updated', { replayed, artifactId: result.id });
        return result;
      }

      const result = await executeUpdate();
      logger.info('Artifact disposition updated', { replayed: false, artifactId: result.id });
      return result;
    },

    async recheckArtifactReadability(req: ResolverRequest): Promise<ImpactArtifactOutput> {
      const parsed = RecheckArtifactReadabilityRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      await loadAuthorizedChange(ctx, parsed.changeId);

      const result = await deps.changeImpactService.recheckArtifactReadability({
        cloudId: ctx.cloudId,
        accountId: ctx.accountId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
        artifactId: parsed.artifactId,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return ImpactArtifactOutputSchema.parse(result.value);
    },

    async removeArtifact(req: ResolverRequest) {
      const parsed = RemoveArtifactRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      await loadAuthorizedChange(ctx, parsed.changeId);

      const result = await deps.changeImpactService.removeArtifact({
        cloudId: ctx.cloudId,
        accountId: ctx.accountId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
        artifactId: parsed.artifactId,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return RemoveArtifactOutputSchema.parse(result.value);
    },

    async lookupJiraIssue(req: ResolverRequest): Promise<LookupJiraIssueOutput> {
      const parsed = LookupJiraIssueRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'lookupJiraIssue',
      });

      if (!deps.jira?.getIssue) {
        throw new AppError(
          ERROR_CODES.DEPENDENCY_UNAVAILABLE,
          'Jira integration is not available.',
        );
      }

      try {
        const issue = await deps.jira.getIssue(
          { correlationId: ctx.correlationId, authContext: 'user' },
          parsed.jiraIssueKey,
        );
        logger.info('Looked up Jira issue for autofill', { key: issue.key });
        return {
          id: issue.id,
          key: issue.key,
          title: issue.title,
          description: issue.description ?? '',
          ...(issue.assigneeAccountId ? { assigneeAccountId: issue.assigneeAccountId } : {}),
        };
      } catch (err) {
        logger.warn('Failed to lookup Jira issue for autofill', {
          key: parsed.jiraIssueKey,
          error: err instanceof Error ? err.message : String(err),
        });
        throw new AppError(
          ERROR_CODES.NOT_FOUND,
          `Jira issue ${parsed.jiraIssueKey} not found or inaccessible.`,
        );
      }
    },

    async resolveUsers(req: ResolverRequest) {
      const parsed = ResolveUsersRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      if (!deps.jira?.getUsersBulk || parsed.accountIds.length === 0) {
        return ResolveUsersOutputSchema.parse({ users: {} });
      }

      try {
        const usersList = await deps.jira.getUsersBulk(
          { correlationId: ctx.correlationId, authContext: 'user' },
          parsed.accountIds,
        );
        const users: Record<string, string> = {};
        for (const u of usersList) {
          users[u.accountId] = u.displayName;
        }
        return ResolveUsersOutputSchema.parse({ users });
      } catch {
        return ResolveUsersOutputSchema.parse({ users: {} });
      }
    },

    async searchUsers(req: ResolverRequest) {
      const parsed = SearchUsersRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      if (!deps.jira?.searchUsers) {
        return SearchUsersOutputSchema.parse({ users: [] });
      }

      try {
        const users = await deps.jira.searchUsers(
          { correlationId: ctx.correlationId, authContext: 'user' },
          parsed.query,
        );
        return SearchUsersOutputSchema.parse({ users });
      } catch {
        return SearchUsersOutputSchema.parse({ users: [] });
      }
    },

    async searchJiraIssues(req: ResolverRequest) {
      const parsed = SearchJiraIssuesRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      if (!deps.jira?.searchIssues) {
        return SearchJiraIssuesOutputSchema.parse({ issues: [] });
      }

      try {
        const issues = await deps.jira.searchIssues(
          { correlationId: ctx.correlationId, authContext: 'user' },
          parsed.query,
        );
        return SearchJiraIssuesOutputSchema.parse({ issues });
      } catch {
        return SearchJiraIssuesOutputSchema.parse({ issues: [] });
      }
    },

    async deleteChange(req: ResolverRequest) {
      const parsed = DeleteChangeRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      const existing = await deps.changeImpactService.getChange({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
      });
      if (!existing.ok) {
        throw mapServiceErrorToAppError(existing.error);
      }

      const allowed = await deps.auth.canAccessProject(ctx, existing.value.projectId);
      if (!allowed) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'You do not have permission to delete this change.',
        );
      }

      const result = await deps.changeImpactService.deleteChange({
        cloudId: ctx.cloudId,
        accountId: ctx.accountId,
        correlationId: ctx.correlationId,
        changeId: existing.value.id,
      });
      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      return DeleteChangeOutputSchema.parse(result.value);
    },
  };
}
