import type { ImpactArtifact } from '../../services/change-impact';
import { MODEL_CONFIG } from '../config/model';
import { filterFinding } from '../redaction/filter';
import {
  AGENT_DISABLED_MESSAGE,
  DraftAssessmentOutputSchema,
  FALLBACK_MESSAGE,
  ModelDraftResponseSchema,
  type DraftAssessmentOutput,
  type FallbackReason,
} from './schema';

/**
 * Output validation, redaction enforcement, and fallback mapping for model responses.
 * Specs: FEAT-006, NFR-034, src/agent/AGENTS.md.
 *
 * Never coerces, repairs, or trims malformed output to a parseable prefix.
 * Every failure maps deterministically to the documented fallback result.
 */

export function buildFallbackOutput(params: {
  reason: FallbackReason;
  promptVersion: string;
  truncated?: boolean;
  totalArtifactCount?: number;
}): DraftAssessmentOutput {
  return DraftAssessmentOutputSchema.parse({
    status: 'fallback',
    fallbackReason: params.reason,
    summary: params.reason === 'disabled' ? AGENT_DISABLED_MESSAGE : FALLBACK_MESSAGE,
    findings: [],
    openQuestions: [],
    recommendedActions: [],
    ...(params.truncated !== undefined ? { truncated: params.truncated } : {}),
    ...(params.totalArtifactCount !== undefined
      ? { totalArtifactCount: params.totalArtifactCount }
      : {}),
    modelId: MODEL_CONFIG.modelId,
    promptVersion: params.promptVersion,
  });
}

export interface ValidateModelResponseParams {
  rawOutput: string | null | undefined;
  promptVersion: string;
  artifacts: readonly ImpactArtifact[];
  truncated?: boolean;
  totalArtifactCount?: number;
}

/**
 * Unwraps a standalone markdown code fence (` ```json ... ``` ` or ` ``` ... ``` `) when the entire
 * trimmed output is a fenced JSON block; leaves surrounding prose untouched so malformed replies fail closed.
 */
function unwrapWholeJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  return match?.[1] ? match[1].trim() : trimmed;
}

/**
 * Parses and validates raw model output against `ModelDraftResponseSchema`,
 * applies NFR-034 redaction to every finding, and maps any failure to `FALLBACK_MESSAGE`.
 */
export function validateAndRedactModelResponse(
  params: ValidateModelResponseParams,
): DraftAssessmentOutput {
  if (!params.rawOutput || typeof params.rawOutput !== 'string') {
    return buildFallbackOutput({
      reason: 'invalid_output',
      promptVersion: params.promptVersion,
      truncated: params.truncated,
      totalArtifactCount: params.totalArtifactCount,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(unwrapWholeJsonFence(params.rawOutput));
  } catch {
    return buildFallbackOutput({
      reason: 'invalid_output',
      promptVersion: params.promptVersion,
      truncated: params.truncated,
      totalArtifactCount: params.totalArtifactCount,
    });
  }

  const parsed = ModelDraftResponseSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return buildFallbackOutput({
      reason: 'invalid_output',
      promptVersion: params.promptVersion,
      truncated: params.truncated,
      totalArtifactCount: params.totalArtifactCount,
    });
  }

  const artifactsByRef = new Map<string, ImpactArtifact>();
  const artifactsById = new Map<string, ImpactArtifact>();
  for (const artifact of params.artifacts) {
    artifactsByRef.set(artifact.artifactRef, artifact);
    artifactsById.set(artifact.id, artifact);
  }

  const redactedFindings = parsed.data.findings.map((finding) =>
    filterFinding(finding, artifactsByRef, artifactsById),
  );

  return DraftAssessmentOutputSchema.parse({
    status: 'ok',
    summary: parsed.data.summary,
    findings: redactedFindings,
    openQuestions: parsed.data.openQuestions,
    recommendedActions: parsed.data.recommendedActions,
    ...(parsed.data.conflicts ? { conflicts: parsed.data.conflicts } : {}),
    ...(params.truncated !== undefined ? { truncated: params.truncated } : {}),
    ...(params.totalArtifactCount !== undefined
      ? { totalArtifactCount: params.totalArtifactCount }
      : {}),
    modelId: MODEL_CONFIG.modelId,
    promptVersion: params.promptVersion,
  });
}
