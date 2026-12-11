import type { ChangeImpactService, ServiceError } from '../../services/change-impact';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { createLogger } from '../lib/logger';
import {
  AgentResponseOutputSchema,
  AskAgentRequestSchema,
  DraftAssessmentRequestSchema,
  ExplainGapRequestSchema,
  type AgentResponseOutput,
  type ChatHistoryTurn,
} from './schema';

export interface AgentAuthorizationPort {
  canAccessProject(ctx: RequestContext, projectId: string): Promise<boolean>;
}

export interface AgentServicePort {
  draftAssessment(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
  }): Promise<AgentResponseOutput>;
  askQuestion(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
    question: string;
    history?: ChatHistoryTurn[];
  }): Promise<AgentResponseOutput>;
  explainGap(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
    gapId?: string;
  }): Promise<AgentResponseOutput>;
}

export interface AgentResolverDependencies {
  agentService: AgentServicePort;
  changeImpactService: Pick<ChangeImpactService, 'getChange'>;
  auth: AgentAuthorizationPort;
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
 * Resolvers for Rovo Impact Agent drafting, Q&A, and gap explanation (`FEAT-006`).
 * Enforces strict Zod validation, context-derived identity, project authorization,
 * and read-only guarantees (NFR-016, NFR-017, NFR-024, NFR-034).
 */
export function createAgentResolvers(deps: AgentResolverDependencies) {
  async function authorizeChangeAccess(ctx: RequestContext, changeId: string): Promise<void> {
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
  }

  return {
    async draftAssessment(req: ResolverRequest): Promise<AgentResponseOutput> {
      const parsed = DraftAssessmentRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'draftAssessment',
      });

      await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.agentService.draftAssessment({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
      });

      const validated = AgentResponseOutputSchema.parse(result);
      logger.info('Agent draft assessment completed', {
        changeId: parsed.changeId,
        status: validated.status,
        findingCount: validated.findings.length,
        modelId: validated.modelId,
      });
      return validated;
    },

    async askAgent(req: ResolverRequest): Promise<AgentResponseOutput> {
      const parsed = AskAgentRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'askAgent',
      });

      await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.agentService.askQuestion({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
        question: parsed.question,
        ...(parsed.history?.length ? { history: parsed.history } : {}),
      });

      const validated = AgentResponseOutputSchema.parse(result);
      logger.info('Agent question answered', {
        changeId: parsed.changeId,
        status: validated.status,
        findingCount: validated.findings.length,
        modelId: validated.modelId,
      });
      return validated;
    },

    async explainGap(req: ResolverRequest): Promise<AgentResponseOutput> {
      const parsed = ExplainGapRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'explainGap',
      });

      await authorizeChangeAccess(ctx, parsed.changeId);

      const result = await deps.agentService.explainGap({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        changeId: parsed.changeId,
        ...(parsed.gapId ? { gapId: parsed.gapId } : {}),
      });

      const validated = AgentResponseOutputSchema.parse(result);
      logger.info('Agent gap explanation completed', {
        changeId: parsed.changeId,
        status: validated.status,
        findingCount: validated.findings.length,
        modelId: validated.modelId,
      });
      return validated;
    },
  };
}
