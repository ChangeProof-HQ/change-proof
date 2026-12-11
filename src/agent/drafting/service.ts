import type { IntegrationAdapter } from '../../integrations';
import { emitSafely, type ProductEventEmitter } from '../../services/analytics';
import type { ChangeImpactService } from '../../services/change-impact';
import type { ConfigService } from '../../services/config';
import type { CoveragePacketService } from '../../services/coverage-packet';
import { MODEL_CONFIG, type PinnedModelConfig } from '../config/model';
import { buildAgentPrompt, type AgentCapability, type ConversationTurn } from '../skill/skill';
import { assembleAgentContext } from './context';
import type { DraftAssessmentOutput, FallbackReason } from './schema';
import { buildFallbackOutput, validateAndRedactModelResponse } from './validate';

/**
 * Read-only Rovo Impact Agent service.
 * Specs: FEAT-006, architecture.md, NFR-008, NFR-025..NFR-027, NFR-034.
 *
 * Never mutates the impact register, artifact dispositions, coverage, or gaps.
 */

export interface ForgeLlmInvokeParams {
  modelId: PinnedModelConfig['modelId'];
  temperature: PinnedModelConfig['temperature'];
  topP: PinnedModelConfig['topP'];
  maxTokens: PinnedModelConfig['maxTokens'];
  timeoutMs: PinnedModelConfig['timeoutMs'];
  systemPrompt: string;
  userPrompt: string;
  correlationId: string;
}

export type ForgeLlmInvokeResult =
  | { ok: true; text: string }
  | {
      ok: false;
      reason: Extract<
        FallbackReason,
        'refusal' | 'timeout' | 'rate_limited' | 'provider_unavailable'
      >;
      message?: string;
    };

export interface ForgeLlmPort {
  invoke(params: ForgeLlmInvokeParams): Promise<ForgeLlmInvokeResult>;
}

export interface AgentConfigPort {
  isAgentEnabled(params: { cloudId: string; correlationId: string }): Promise<boolean>;
}

export interface ImpactAgentServiceDeps {
  changeImpactService: Pick<ChangeImpactService, 'getChange' | 'listImpactArtifacts'>;
  coveragePacketService: Pick<CoveragePacketService, 'getCoverageSummary'>;
  configPort: AgentConfigPort;
  llmPort: ForgeLlmPort;
  integration?: Pick<IntegrationAdapter, 'confluence'>;
  analytics?: ProductEventEmitter;
}

export interface AgentRequestParams {
  cloudId: string;
  correlationId: string;
  changeId: string;
  accountId?: string;
  question?: string;
  gapId?: string;
  history?: readonly ConversationTurn[];
}

export interface ImpactAgentService {
  draftAssessment(
    params: Omit<AgentRequestParams, 'question' | 'gapId' | 'history'>,
  ): Promise<DraftAssessmentOutput>;
  askQuestion(params: AgentRequestParams & { question: string }): Promise<DraftAssessmentOutput>;
  explainGap(
    params: Omit<AgentRequestParams, 'question' | 'history'> & { gapId?: string },
  ): Promise<DraftAssessmentOutput>;
}

export function createConfigServiceAgentPort(
  configService: Pick<ConfigService, 'getConfig'>,
): AgentConfigPort {
  return {
    async isAgentEnabled(params) {
      const res = await configService.getConfig({
        cloudId: params.cloudId,
        correlationId: params.correlationId,
      });
      if (!res.ok || !res.value) {
        return true;
      }
      return res.value.agentEnabled;
    },
  };
}

export function createImpactAgentService(deps: ImpactAgentServiceDeps): ImpactAgentService {
  async function runCapability(
    capability: AgentCapability,
    params: AgentRequestParams,
    userRequest: string,
  ): Promise<DraftAssessmentOutput> {
    const enabled = await deps.configPort.isAgentEnabled({
      cloudId: params.cloudId,
      correlationId: params.correlationId,
    });
    if (!enabled) {
      return buildFallbackOutput({
        reason: 'disabled',
        promptVersion: `${capability.replace(/_/g, '-')}-v1`,
      });
    }

    const assembled = await assembleAgentContext(
      {
        changeImpactService: deps.changeImpactService,
        coveragePacketService: deps.coveragePacketService,
        integration: deps.integration,
      },
      {
        cloudId: params.cloudId,
        correlationId: params.correlationId,
        changeId: params.changeId,
      },
    );

    const contextPayload = {
      change: assembled.change,
      totalArtifactCount: assembled.totalArtifactCount,
      truncated: assembled.truncated,
      artifacts: assembled.artifacts,
      coverageGaps: params.gapId
        ? assembled.coverageGaps.filter((g) => g.id === params.gapId)
        : assembled.coverageGaps,
    };

    const prompt = buildAgentPrompt({
      capability,
      contextJson: JSON.stringify(contextPayload),
      userRequest,
      ...(params.history?.length ? { history: params.history } : {}),
    });

    let llmResult: ForgeLlmInvokeResult;
    try {
      llmResult = await deps.llmPort.invoke({
        modelId: MODEL_CONFIG.modelId,
        temperature: MODEL_CONFIG.temperature,
        topP: MODEL_CONFIG.topP,
        maxTokens: MODEL_CONFIG.maxTokens,
        timeoutMs: MODEL_CONFIG.timeoutMs,
        systemPrompt: prompt.systemPrompt,
        userPrompt: prompt.userPrompt,
        correlationId: params.correlationId,
      });
    } catch {
      return buildFallbackOutput({
        reason: 'provider_unavailable',
        promptVersion: prompt.promptVersion,
        truncated: assembled.truncated,
        totalArtifactCount: assembled.totalArtifactCount,
      });
    }

    if (!llmResult.ok) {
      return buildFallbackOutput({
        reason: llmResult.reason,
        promptVersion: prompt.promptVersion,
        truncated: assembled.truncated,
        totalArtifactCount: assembled.totalArtifactCount,
      });
    }

    const validated = validateAndRedactModelResponse({
      rawOutput: llmResult.text,
      promptVersion: prompt.promptVersion,
      artifacts: assembled.rawArtifacts,
      truncated: assembled.truncated,
      totalArtifactCount: assembled.totalArtifactCount,
    });

    if (capability === 'assessment_drafting' && validated.status === 'ok') {
      const artifactById = new Map(assembled.rawArtifacts.map((a) => [a.id, a]));
      const artifactByRef = new Map(assembled.rawArtifacts.map((a) => [a.artifactRef, a]));
      return {
        ...validated,
        findings: validated.findings.filter((finding) => {
          const artifact =
            artifactById.get(finding.artifactId) ?? artifactByRef.get(finding.artifactRef);
          if (!artifact) {
            return true;
          }
          return artifact.disposition === 'unknown' || artifact.disposition === 'deferred';
        }),
      };
    }

    return validated;
  }

  return {
    async draftAssessment(params) {
      const startedMs = Date.now();
      const result = await runCapability(
        'assessment_drafting',
        params,
        'Draft a complete impact assessment for this change with findings, citations, open questions, and recommended actions.',
      );
      await emitSafely(deps.analytics, {
        cloudId: params.cloudId,
        correlationId: params.correlationId,
        actorId: params.accountId,
        eventId: `agent-draft:${params.correlationId}`,
        event: {
          name: 'agent_draft_requested',
          payload: {
            change_id: params.changeId,
            outcome:
              result.status === 'ok'
                ? 'returned'
                : result.fallbackReason === 'invalid_output'
                  ? 'invalid_output'
                  : 'fallback',
            citation_count: result.findings.filter((finding) => finding.citation).length,
            latency_ms: Math.max(0, Date.now() - startedMs),
            model_id: result.modelId,
          },
        },
      });
      return result;
    },

    async askQuestion(params) {
      return runCapability('agent_qa', params, params.question);
    },

    async explainGap(params) {
      const request = params.gapId
        ? `Explain coverage gap '${params.gapId}' and recommend how to resolve it.`
        : 'Explain the open coverage gaps for this change and recommend how to resolve them.';
      return runCapability('gap_explanation', params, request);
    },
  };
}
