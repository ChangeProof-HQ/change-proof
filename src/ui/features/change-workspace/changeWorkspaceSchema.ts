import { z } from 'zod';
import { ChangeRecordSchema, RiskLevelSchema } from '../impact-workspace/impactWorkspaceSchema';

export { ChangeRecordSchema, RiskLevelSchema };

/**
 * Zod boundary schemas for Change Workspace (FEAT-001, FEAT-002, FEAT-003, NFR-034).
 */
export const ArtifactTypeSchema = z.enum([
  'jira_work_item',
  'confluence_page',
  'part_record',
  'supplier_record',
  'certification_record',
  'external_link',
]);

export const ArtifactRelationshipSchema = z.enum([
  'implements',
  'tests',
  'documents',
  'specifies',
  'supplies',
  'certifies',
  'references',
  'unknown',
]);

export const AccessStatusSchema = z.enum([
  'available',
  'restricted',
  'missing',
  'unavailable',
  'unverified',
  'unknown',
]);

export const AccessStatusSourceSchema = z.enum(['scan', 'drift_check', 'manual']);
export const AccessStatusContextSchema = z.enum(['user', 'app']);

export const ArtifactDispositionSchema = z.enum([
  'affected',
  'not_affected',
  'unknown',
  'deferred',
]);

export const ArtifactSourceSchema = z.enum(['manual', 'graph_scan', 'link_scan', 'imported']);

export const CoverageRunStatusSchema = z.enum([
  'queued',
  'running',
  'complete',
  'partial',
  'failed',
]);

export const CoverageGapTypeSchema = z.enum([
  'unlinked_artifact',
  'missing_owner',
  'missing_evidence',
  'expiring_certification',
  'stale_document',
  'orphan_page',
  'ambiguous_link',
  'missing_disposition',
  'missing_part',
  'missing_supplier',
  'unreadable_artifact',
]);

export const CoverageGapSeveritySchema = z.enum(['low', 'medium', 'high', 'critical']);
export const CoverageGapStatusSchema = z.enum(['open', 'resolved', 'accepted']);
export const GapResolutionActionSchema = z.enum(['resolve', 'accept']);

export const ImpactArtifactSchema = z
  .object({
    id: z.string().min(1),
    changeId: z.string().min(1),
    artifactType: ArtifactTypeSchema,
    artifactRef: z.string().min(1),
    title: z.string().optional(),
    relationships: z.array(ArtifactRelationshipSchema).min(1),
    accessStatus: AccessStatusSchema,
    accessStatusCheckedAt: z.string(),
    accessStatusSource: AccessStatusSourceSchema,
    accessStatusContext: AccessStatusContextSchema,
    disposition: ArtifactDispositionSchema,
    severity: RiskLevelSchema,
    ownerId: z.string().optional(),
    requiredAction: z.string().optional(),
    evidenceUrl: z.string().optional(),
    rationale: z.string().optional(),
    decidedBy: z.string().optional(),
    decidedAt: z.string().optional(),
    lastVerifiedAt: z.string().optional(),
    source: ArtifactSourceSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .transform((artifact) => {
    // NFR-034: strip title and evidenceUrl from non-available artifacts at the UI boundary.
    if (artifact.accessStatus !== 'available') {
      const sanitized = { ...artifact };
      delete sanitized.title;
      delete sanitized.evidenceUrl;
      return sanitized;
    }
    return artifact;
  });

export type ImpactArtifact = z.infer<typeof ImpactArtifactSchema>;
export type ArtifactType = z.infer<typeof ArtifactTypeSchema>;
export type ArtifactRelationship = z.infer<typeof ArtifactRelationshipSchema>;
export type AccessStatus = z.infer<typeof AccessStatusSchema>;
export type ArtifactDisposition = z.infer<typeof ArtifactDispositionSchema>;

export const ListImpactArtifactsResponseSchema = z.object({
  items: z.array(ImpactArtifactSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export type ListImpactArtifactsResponse = z.infer<typeof ListImpactArtifactsResponseSchema>;

export const CoverageRunSchema = z.object({
  id: z.string().min(1),
  changeId: z.string().min(1),
  status: CoverageRunStatusSchema,
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
  scannerVersion: z.string(),
  artifactCount: z.number().int().min(0),
  decidedCount: z.number().int().min(0),
  gapCount: z.number().int().min(0),
  coveragePercent: z.number().min(0).max(100),
  summary: z.string().optional(),
  errorCode: z.string().optional(),
  errorMessage: z.string().optional(),
  triggeredBy: z.string().min(1),
  createdAt: z.string(),
});

export type CoverageRun = z.infer<typeof CoverageRunSchema>;

export const StartScanResponseSchema = z.object({
  run: CoverageRunSchema,
  replayed: z.boolean(),
});

export type StartScanResponse = z.infer<typeof StartScanResponseSchema>;

export const GetScanStatusResponseSchema = z.object({
  run: CoverageRunSchema,
  progress: z
    .object({
      cursor: z.number().int().min(0),
      totalCandidates: z.number().int().min(0),
      discoveredCount: z.number().int().min(0),
      partialReasons: z.array(z.string()),
      stage: z.enum(['discovering', 'probing', 'computing']).optional(),
      etaSeconds: z.number().nonnegative().nullable().optional(),
    })
    .optional(),
});

export type GetScanStatusResponse = z.infer<typeof GetScanStatusResponseSchema>;

export const CoverageGapSchema = z.object({
  id: z.string().min(1),
  runId: z.string().min(1),
  changeId: z.string().min(1),
  gapType: CoverageGapTypeSchema,
  artifactRef: z.string().max(2048).optional(),
  description: z.string().min(1).max(2000),
  severity: CoverageGapSeveritySchema,
  status: CoverageGapStatusSchema,
  resolvedBy: z.string().min(1).optional(),
  resolvedAt: z.string().optional(),
  resolutionNote: z.string().max(2000).optional(),
  createdAt: z.string(),
});

export type CoverageGap = z.infer<typeof CoverageGapSchema>;
export type GapResolutionAction = z.infer<typeof GapResolutionActionSchema>;

export const CoverageSummarySchema = z.object({
  changeId: z.string().min(1),
  artifactCount: z.number().int().min(0),
  readableCount: z.number().int().min(0),
  coveredCount: z.number().int().min(0),
  undispositionedCount: z.number().int().min(0),
  unreadableCount: z.number().int().min(0),
  affectedCount: z.number().int().min(0),
  notAffectedCount: z.number().int().min(0),
  coveragePercent: z.number().min(0).max(100),
  coverageThreshold: z.number().min(0).max(100),
  meetsThreshold: z.boolean(),
  openGapCount: z.number().int().min(0),
  totalGapCount: z.number().int().min(0),
  isComplete: z.boolean(),
  coverageStatus: z.enum(['not_started', 'incomplete', 'complete', 'stale']),
  packetBlocked: z.boolean(),
  allNotAffectedWarning: z.boolean(),
  certificateExpiryEvaluation: z.enum(['evaluated', 'not_evaluated']),
  isPartialCoverage: z.boolean(),
  gaps: z.array(CoverageGapSchema),
  statementLines: z.array(z.string()),
});

export type CoverageSummary = z.infer<typeof CoverageSummarySchema>;

export const CalculateCoverageResponseSchema = z.object({
  runId: z.string().min(1),
  summary: CoverageSummarySchema,
});

export type CalculateCoverageResponse = z.infer<typeof CalculateCoverageResponseSchema>;

export const ResolveCoverageGapResponseSchema = z.object({
  gap: CoverageGapSchema,
  summary: CoverageSummarySchema,
});

export type ResolveCoverageGapResponse = z.infer<typeof ResolveCoverageGapResponseSchema>;

export const AddManualArtifactInputSchema = z.object({
  idempotencyKey: z.string().min(1).optional(),
  changeId: z.string().min(1),
  artifactType: ArtifactTypeSchema,
  artifactRef: z.string().trim().min(1, 'Artifact reference is required.').max(2048),
  relationships: z.array(ArtifactRelationshipSchema).min(1, 'Select at least one relationship.'),
  severity: RiskLevelSchema.default('medium'),
  ownerId: z.string().trim().min(1).optional(),
  requiredAction: z.string().trim().max(2000).optional(),
  evidenceUrl: z.string().url('Enter a valid URL.').max(2048).optional(),
  rationale: z.string().trim().max(2000).optional(),
});

export type AddManualArtifactInput = z.infer<typeof AddManualArtifactInputSchema>;

export const UpdateChangeInputSchema = z.object({
  changeId: z.string().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(10000).optional(),
  changeType: z
    .enum(['design', 'material', 'process', 'supplier', 'software', 'documentation', 'other'])
    .optional(),
  partId: z.string().trim().max(100).nullable().optional(),
  reason: z.string().trim().min(1).max(2000).optional(),
  ownerId: z.string().trim().min(1).optional(),
  implementationDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format.')
    .nullable()
    .optional(),
  riskLevel: RiskLevelSchema.optional(),
});

export type UpdateChangeInput = z.infer<typeof UpdateChangeInputSchema>;

export const UpdateArtifactDispositionInputSchema = z.object({
  idempotencyKey: z.string().min(1).optional(),
  changeId: z.string().min(1),
  artifactId: z.string().min(1),
  disposition: ArtifactDispositionSchema,
  severity: RiskLevelSchema.optional(),
  ownerId: z.string().trim().min(1).optional(),
  requiredAction: z.string().trim().max(2000).optional(),
  evidenceUrl: z.string().url().max(2048).optional(),
  rationale: z.string().trim().max(2000).optional(),
});

export type UpdateArtifactDispositionInput = z.infer<typeof UpdateArtifactDispositionInputSchema>;

export const ResolveCoverageGapInputSchema = z.object({
  changeId: z.string().trim().min(1),
  gapId: z.string().trim().min(1),
  action: GapResolutionActionSchema,
  resolutionNote: z.string().trim().min(1, 'A resolution note is required.').max(2000),
  idempotencyKey: z.string().min(1),
});

export type ResolveCoverageGapInput = z.infer<typeof ResolveCoverageGapInputSchema>;

export interface ManualArtifactDraft {
  artifactType: ArtifactType;
  artifactRef: string;
  relationships: ArtifactRelationship[];
  severity: z.infer<typeof RiskLevelSchema>;
  ownerId: string;
  requiredAction: string;
  evidenceUrl: string;
  rationale: string;
}

export const DEFAULT_MANUAL_ARTIFACT_DRAFT: ManualArtifactDraft = {
  artifactType: 'confluence_page',
  artifactRef: '',
  relationships: ['documents'],
  severity: 'medium',
  ownerId: '',
  requiredAction: '',
  evidenceUrl: '',
  rationale: '',
};

export function validateManualArtifactDraft(
  changeId: string,
  draft: ManualArtifactDraft,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const parsed = AddManualArtifactInputSchema.safeParse({
    changeId,
    artifactType: draft.artifactType,
    artifactRef: draft.artifactRef,
    relationships: draft.relationships,
    severity: draft.severity,
    ownerId: draft.ownerId.trim() || undefined,
    requiredAction: draft.requiredAction.trim() || undefined,
    evidenceUrl: draft.evidenceUrl.trim() || undefined,
    rationale: draft.rationale.trim() || undefined,
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!errors[key]) {
        errors[key] = issue.message;
      }
    }
  }
  return errors;
}

export function mapDispositionToBadge(
  disposition: ArtifactDisposition,
): 'affected' | 'not-affected' | 'unknown' | 'deferred' {
  switch (disposition) {
    case 'affected':
      return 'affected';
    case 'not_affected':
      return 'not-affected';
    case 'deferred':
      return 'deferred';
    case 'unknown':
    default:
      return 'unknown';
  }
}

export function mapAccessStatusToBadge(
  status: AccessStatus,
): 'restricted' | 'missing' | 'unavailable' | 'unverified' | 'access-unknown' | 'complete' {
  switch (status) {
    case 'available':
      return 'complete';
    case 'restricted':
      return 'restricted';
    case 'missing':
      return 'missing';
    case 'unavailable':
      return 'unavailable';
    case 'unverified':
      return 'unverified';
    case 'unknown':
    default:
      return 'access-unknown';
  }
}

export const AgentFindingSchema = z
  .object({
    id: z.string().min(1),
    artifactId: z.string().min(1),
    artifactRef: z.string().min(1),
    artifactType: ArtifactTypeSchema,
    citation: z.string().min(1),
    proposedDisposition: ArtifactDispositionSchema,
    severity: RiskLevelSchema,
    rationale: z.string().min(1),
    accessStatus: AccessStatusSchema,
    accessBlocked: z.boolean(),
    redactionNotice: z.string().optional(),
  })
  .transform((finding) => {
    // NFR-034: never expose content citations for access-blocked findings in the UI.
    if (finding.accessBlocked || finding.accessStatus !== 'available') {
      return {
        ...finding,
        accessBlocked: true,
        citation: finding.redactionNotice ?? 'Access blocked — content redacted.',
      };
    }
    return finding;
  });

export const AgentOpenQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  relatedArtifactRefs: z.array(z.string().min(1)),
  blocking: z.boolean(),
});

export const AgentRecommendedActionSchema = z.object({
  id: z.string().min(1),
  action: z.string().min(1),
  targetArtifactRef: z.string().min(1).optional(),
  priority: z.enum(['low', 'medium', 'high']),
});

export const AgentConflictSchema = z.object({
  artifactRefs: z.array(z.string().min(1)).min(2),
  description: z.string().min(1),
});

export const AgentResponseSchema = z.object({
  status: z.enum(['ok', 'fallback']),
  fallbackReason: z
    .enum([
      'refusal',
      'timeout',
      'rate_limited',
      'invalid_output',
      'provider_unavailable',
      'disabled',
    ])
    .optional(),
  summary: z.string().min(1),
  findings: z.array(AgentFindingSchema),
  openQuestions: z.array(AgentOpenQuestionSchema),
  recommendedActions: z.array(AgentRecommendedActionSchema),
  conflicts: z.array(AgentConflictSchema).optional(),
  truncated: z.boolean().optional(),
  totalArtifactCount: z.number().int().nonnegative().optional(),
  modelId: z.string().min(1),
  promptVersion: z.string().min(1),
});

export type AgentFinding = z.infer<typeof AgentFindingSchema>;
export type AgentResponse = z.infer<typeof AgentResponseSchema>;
