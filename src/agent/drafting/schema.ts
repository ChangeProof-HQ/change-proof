import { z } from 'zod';

/**
 * Structured output contract and fallback constants for the Rovo Impact Agent.
 * Specs: FEAT-006, architecture.md, NFR-034.
 */

export const FALLBACK_MESSAGE = 'Draft unavailable. Continue manually.' as const;

export const AGENT_DISABLED_MESSAGE =
  'The ChangeProof Impact Agent is disabled by your site administrator. Enable it in Settings to use AI-assisted drafting.' as const;

export const ArtifactTypeSchema = z.enum([
  'jira_work_item',
  'confluence_page',
  'part_record',
  'supplier_record',
  'certification_record',
  'external_link',
]);

export const AccessStatusSchema = z.enum([
  'available',
  'restricted',
  'missing',
  'unavailable',
  'unverified',
  'unknown',
]);

export const ArtifactDispositionSchema = z.enum([
  'affected',
  'not_affected',
  'unknown',
  'deferred',
]);

export const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);

export const DraftFindingSchema = z.object({
  id: z.string().min(1).max(100),
  artifactId: z.string().min(1).max(128),
  artifactRef: z.string().min(1).max(512),
  artifactType: ArtifactTypeSchema,
  citation: z.string().min(1).max(512),
  proposedDisposition: ArtifactDispositionSchema,
  severity: RiskLevelSchema,
  rationale: z.string().min(1).max(2000),
  accessStatus: AccessStatusSchema,
  accessBlocked: z.boolean(),
  redactionNotice: z.string().max(512).optional(),
});

export type DraftFinding = z.infer<typeof DraftFindingSchema>;

export const OpenQuestionSchema = z.object({
  id: z.string().min(1).max(100),
  question: z.string().min(1).max(1000),
  relatedArtifactRefs: z.array(z.string().min(1).max(512)).max(50),
  blocking: z.boolean(),
});

export type OpenQuestion = z.infer<typeof OpenQuestionSchema>;

export const RecommendedActionSchema = z.object({
  id: z.string().min(1).max(100),
  action: z.string().min(1).max(1000),
  targetArtifactRef: z.string().min(1).max(512).optional(),
  priority: z.enum(['low', 'medium', 'high']),
});

export type RecommendedAction = z.infer<typeof RecommendedActionSchema>;

export const ConflictEntrySchema = z.object({
  artifactRefs: z.array(z.string().min(1).max(512)).min(2).max(20),
  description: z.string().min(1).max(1000),
});

export type ConflictEntry = z.infer<typeof ConflictEntrySchema>;

/**
 * Strict schema that raw model JSON output must satisfy before leaving `src/agent`.
 */
export const ModelDraftResponseSchema = z
  .object({
    summary: z.string().min(1).max(4000),
    findings: z.array(DraftFindingSchema).max(250),
    openQuestions: z.array(OpenQuestionSchema).max(100),
    recommendedActions: z.array(RecommendedActionSchema).max(100),
    conflicts: z.array(ConflictEntrySchema).max(50).optional(),
  })
  .strict();

export type ModelDraftResponse = z.infer<typeof ModelDraftResponseSchema>;

export const FallbackReasonSchema = z.enum([
  'refusal',
  'timeout',
  'rate_limited',
  'invalid_output',
  'provider_unavailable',
  'disabled',
]);

export type FallbackReason = z.infer<typeof FallbackReasonSchema>;

export const DraftAssessmentOutputSchema = z.object({
  status: z.enum(['ok', 'fallback']),
  fallbackReason: FallbackReasonSchema.optional(),
  summary: z.string().min(1),
  findings: z.array(DraftFindingSchema),
  openQuestions: z.array(OpenQuestionSchema),
  recommendedActions: z.array(RecommendedActionSchema),
  conflicts: z.array(ConflictEntrySchema).optional(),
  truncated: z.boolean().optional(),
  totalArtifactCount: z.number().int().nonnegative().optional(),
  modelId: z.string().min(1),
  promptVersion: z.string().min(1),
});

export type DraftAssessmentOutput = z.infer<typeof DraftAssessmentOutputSchema>;
