/**
 * Public exports and Forge production handler for ChangeProof MCP impact tools (`C-001`, `FEAT-007`).
 */

import { randomUUID } from 'node:crypto';
import {
  createIntegrationAdapter,
  extractConfluencePageId,
  INTEGRATION_ERROR_CODES,
  IntegrationError,
} from '../../integrations';
import {
  createProductionForgeApiProvider,
  createProductionRateLimitStore,
  createProductionSqlDatabase,
  getProductionServices,
} from '../../resolvers/bootstrap';
import {
  createChangeImpactRepository,
  type ChangeRecord,
  type ImpactArtifact,
} from '../../services/change-impact';
import { createCoveragePacketRepository } from '../../services/coverage-packet';
import { createMcpServer, type McpServer } from './registration';
import type { ChangeAccessVerdict, McpAccessPort, McpCallerContext, McpReadPort } from './types';

export * from './types';
export * from './errors';
export * from './redaction';
export * from './pagination';
export * from './registration';
export { handleGetChangeImpact } from './handlers/getChangeImpact';
export { handleGetCoverage } from './handlers/getCoverage';

function isJiraBackedArtifact(artifactType: ImpactArtifact['artifactType']): boolean {
  return artifactType === 'jira_work_item';
}

function isAccessDeniedOrMissing(err: unknown): 'not_found' | 'forbidden' | null {
  if (!(err instanceof IntegrationError)) {
    return null;
  }
  if (err.code === INTEGRATION_ERROR_CODES.NOT_FOUND) {
    return 'not_found';
  }
  if (
    err.code === INTEGRATION_ERROR_CODES.UNAUTHORIZED ||
    err.code === INTEGRATION_ERROR_CODES.FORBIDDEN
  ) {
    return 'forbidden';
  }
  return null;
}

export function createProductionMcpServer(): McpServer {
  const services = getProductionServices();
  const db = createProductionSqlDatabase();
  const changeRepo = createChangeImpactRepository(db);
  const coverageRepo = createCoveragePacketRepository(db);
  const apiProvider = createProductionForgeApiProvider();
  const integration = createIntegrationAdapter({ api: apiProvider });
  const rateLimiter = createProductionRateLimitStore();

  const readPort: McpReadPort = {
    async getConfig(ctx: McpCallerContext) {
      const result = await services.configService.getConfig({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
      });
      if (!result.ok || !result.value) {
        return null;
      }
      return {
        mcpEnabled: result.value.mcpEnabled,
        coverageThreshold: result.value.coverageThreshold,
      };
    },

    async findChangeByIssueKey(ctx: McpCallerContext, jiraIssueKey: string) {
      return changeRepo.findChangeByIssueKey(ctx.cloudId, jiraIssueKey);
    },

    async listAllArtifacts(ctx: McpCallerContext, changeId: string) {
      const all: ImpactArtifact[] = [];
      let offset = 0;
      let total = 0;
      const batchSize = 200;

      do {
        const page = await changeRepo.listImpactArtifacts(ctx.cloudId, changeId, {
          limit: batchSize,
          offset,
        });
        all.push(...page.items);
        total = page.total;
        offset += page.items.length;
        if (page.items.length === 0) {
          break;
        }
      } while (offset < total);

      return all;
    },

    async getLatestCoverageRun(ctx: McpCallerContext, changeId: string) {
      return changeRepo.findLatestCoverageRun(ctx.cloudId, changeId);
    },

    async listAllOpenGaps(ctx: McpCallerContext, changeId: string) {
      return coverageRepo.listGapsForChange(ctx.cloudId, changeId, { status: 'open' });
    },

    async getPartialReasons(ctx: McpCallerContext, changeId: string, runId: string) {
      const status = await services.changeImpactService.getScanStatus({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId,
        runId,
      });
      if (!status.ok) {
        return [];
      }
      return status.value.progress?.partialReasons ?? [];
    },
  };

  const accessPort: McpAccessPort = {
    async checkChangeAccess(
      ctx: McpCallerContext,
      change: ChangeRecord,
    ): Promise<ChangeAccessVerdict> {
      try {
        await integration.jira.getIssue(
          { correlationId: ctx.correlationId, authContext: 'user' },
          change.jiraIssueKey,
        );
        return 'readable';
      } catch (err) {
        const mapped = isAccessDeniedOrMissing(err);
        if (mapped) {
          return mapped;
        }
        throw err;
      }
    },

    async canReadArtifact(ctx: McpCallerContext, artifact: ImpactArtifact): Promise<boolean> {
      if (artifact.accessStatus !== 'available') {
        return false;
      }
      try {
        if (isJiraBackedArtifact(artifact.artifactType)) {
          await integration.jira.getIssue(
            { correlationId: ctx.correlationId, authContext: 'user' },
            artifact.artifactRef,
          );
          return true;
        }
        if (artifact.artifactType === 'confluence_page') {
          const pageId = extractConfluencePageId(artifact.artifactRef);
          await integration.confluence.getPage(
            { correlationId: ctx.correlationId, authContext: 'user' },
            pageId,
          );
          return true;
        }
        return true;
      } catch (err) {
        if (isAccessDeniedOrMissing(err)) {
          return false;
        }
        return false;
      }
    },
  };

  return createMcpServer({
    readPort,
    accessPort,
    rateLimiter,
    analytics: services.analyticsService,
  });
}

let cachedServer: McpServer | null = null;

function getMcpServer(): McpServer {
  if (!cachedServer) {
    cachedServer = createProductionMcpServer();
  }
  return cachedServer;
}

export interface ForgeMcpEvent {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
  action?: string;
  actionKey?: string;
  payload?: Record<string, unknown>;
  arguments?: Record<string, unknown>;
  changeKey?: string;
  title?: string;
  pageToken?: string;
  context?: {
    cloudId?: string;
    accountId?: string;
    correlationId?: string;
    installContext?: string;
    actionKey?: string;
    site?: { cloudId?: string };
    principal?: { accountId?: string };
    extension?: { issue?: { key?: string } };
  };
}

export interface ForgeMcpInvocationContext {
  cloudId?: string;
  accountId?: string;
  correlationId?: string;
  installContext?: string;
  actionKey?: string;
  site?: { cloudId?: string };
  principal?: { accountId?: string };
  extension?: { issue?: { key?: string } };
}

function extractCloudIdFromInstallContext(installContext: string | undefined): string | undefined {
  if (!installContext) {
    return undefined;
  }
  const parts = installContext.split('/');
  const candidate = parts[parts.length - 1];
  return candidate && candidate.length > 0 ? candidate : undefined;
}

function resolveMcpCaller(event: ForgeMcpEvent, context?: ForgeMcpInvocationContext) {
  return {
    cloudId:
      context?.cloudId ??
      context?.site?.cloudId ??
      event?.context?.cloudId ??
      event?.context?.site?.cloudId ??
      extractCloudIdFromInstallContext(context?.installContext) ??
      extractCloudIdFromInstallContext(event?.context?.installContext),
    accountId:
      context?.accountId ??
      context?.principal?.accountId ??
      event?.context?.accountId ??
      event?.context?.principal?.accountId,
    correlationId: context?.correlationId ?? event?.context?.correlationId ?? randomUUID(),
  };
}

function extractToolArguments(
  event: ForgeMcpEvent,
  context?: ForgeMcpInvocationContext,
): Record<string, unknown> {
  if (event?.payload && typeof event.payload === 'object') {
    return event.payload;
  }
  if (event?.arguments && typeof event.arguments === 'object') {
    return event.arguments;
  }
  const rawChangeKey =
    (typeof event?.changeKey === 'string' && event.changeKey) ||
    (typeof event?.title === 'string' && event.title) ||
    context?.extension?.issue?.key ||
    event?.context?.extension?.issue?.key;
  return {
    ...(rawChangeKey ? { changeKey: rawChangeKey } : {}),
    ...(typeof event?.pageToken === 'string' ? { pageToken: event.pageToken } : {}),
  };
}

async function invokeMcpToolAction(
  toolName: string,
  event: ForgeMcpEvent,
  context?: ForgeMcpInvocationContext,
): Promise<unknown> {
  const caller = resolveMcpCaller(event, context);
  const server = getMcpServer();
  const rpcResponse = await server.handleJsonRpc(
    {
      jsonrpc: '2.0',
      id: caller.correlationId,
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: extractToolArguments(event, context),
      },
    },
    caller,
  );
  if (rpcResponse && 'result' in rpcResponse) {
    const res = rpcResponse.result as { structuredContent?: unknown } | undefined;
    return res?.structuredContent ?? rpcResponse.result;
  }
  return rpcResponse;
}

export async function getChangeImpactAction(
  event: ForgeMcpEvent,
  context?: ForgeMcpInvocationContext,
): Promise<unknown> {
  return invokeMcpToolAction('get_change_impact', event, context);
}

export async function getCoverageAction(
  event: ForgeMcpEvent,
  context?: ForgeMcpInvocationContext,
): Promise<unknown> {
  return invokeMcpToolAction('get_coverage', event, context);
}

export async function handler(
  event: ForgeMcpEvent,
  context?: ForgeMcpInvocationContext,
): Promise<unknown> {
  const caller = resolveMcpCaller(event, context);
  const server = getMcpServer();

  // Direct JSON-RPC 2.0 envelope
  if (event && typeof event === 'object' && 'jsonrpc' in event) {
    return server.handleJsonRpc(event, caller);
  }

  // Forge rovo:mcp or Rovo agent action invocation
  const resolvedAction =
    (event && typeof event === 'object' && typeof event.action === 'string' && event.action) ||
    (event &&
      typeof event === 'object' &&
      typeof event.actionKey === 'string' &&
      event.actionKey) ||
    context?.actionKey ||
    event?.context?.actionKey;

  if (resolvedAction) {
    return invokeMcpToolAction(resolvedAction, event, context);
  }

  return server.handleJsonRpc(event, caller);
}
