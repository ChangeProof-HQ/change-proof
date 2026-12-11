/**
 * Zod request and response boundary schemas for every resolver endpoint the Custom UI calls
 * (FEAT-001..FEAT-008, NFR-034). This is the single shared schema layer: screens and API
 * clients import from here, and every response crossing the platform door is parsed with one
 * of these schemas before use. Types are inferred with `z.infer` so props and bridge payloads
 * stay aligned.
 */
import { z } from 'zod';

import {
  ApprovalDecisionSchema,
  ApprovalRoleSchema,
  type ApprovalRole,
} from '../components/dialogs/approval-form-model';

/**
 * Zod boundary schemas for Impact Workspace (FEAT-001, FEAT-003, NFR-034).
 */
export const ChangeTypeSchema = z.enum([
  'design',
  'material',
  'process',
  'supplier',
  'software',
  'documentation',
  'other',
]);

export const ChangeDispositionSchema = z.enum(['pending', 'approved', 'rejected', 'on_hold']);

export const ChangeStatusSchema = z.enum([
  'draft',
  'scanning',
  'assessing',
  'in_review',
  'approved',
  'implementing',
  'closed',
  'orphaned',
]);

export const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);

export const CoverageStatusSchema = z.enum(['not_started', 'incomplete', 'complete', 'stale']);

export const JiraIssueKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]*-[0-9]+$/, 'Enter a valid Jira issue key (for example, ENG-101).')
  .max(50);

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date in YYYY-MM-DD format.');

export const PART_REQUIRED_CHANGE_TYPES: readonly ChangeType[] = ['design', 'material', 'supplier'];

export function isPartRequiredForChangeType(changeType: ChangeType): boolean {
  return PART_REQUIRED_CHANGE_TYPES.includes(changeType);
}

export const ChangeRecordSchema = z.object({
  id: z.string().min(1),
  jiraIssueKey: JiraIssueKeySchema,
  projectId: z.string().min(1),
  title: z.string(),
  description: z.string(),
  changeType: ChangeTypeSchema,
  partId: z.string().min(1).optional(),
  reason: z.string(),
  disposition: ChangeDispositionSchema,
  status: ChangeStatusSchema,
  ownerId: z.string().min(1),
  createdBy: z.string().min(1),
  implementationDate: IsoDateSchema.optional(),
  riskLevel: RiskLevelSchema,
  coveragePercent: z.number().min(0).max(100).optional(),
  coverageStatus: CoverageStatusSchema,
  lastScanAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ChangeRecord = z.infer<typeof ChangeRecordSchema>;
export type ChangeType = z.infer<typeof ChangeTypeSchema>;
export type ChangeStatus = z.infer<typeof ChangeStatusSchema>;
export type RiskLevel = z.infer<typeof RiskLevelSchema>;
export type CoverageStatus = z.infer<typeof CoverageStatusSchema>;

export const ListChangesParamsSchema = z.object({
  status: ChangeStatusSchema.optional(),
  riskLevel: RiskLevelSchema.optional(),
  partId: z.string().min(1).optional(),
  ownerId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
});

export type ListChangesParams = z.infer<typeof ListChangesParamsSchema>;

export const ListChangesResponseSchema = z.object({
  items: z.array(ChangeRecordSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export type ListChangesResponse = z.infer<typeof ListChangesResponseSchema>;

export const CreateChangeInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    jiraIssueKey: JiraIssueKeySchema,
    projectId: z.string().trim().min(1, 'Select or enter a project ID.').max(100),
    issueTypeId: z.string().trim().min(1, 'Issue type ID is required.').max(100),
    title: z.string().trim().min(1, 'Title is required.').max(200),
    description: z.string().max(10000),
    changeType: ChangeTypeSchema,
    partId: z.string().trim().max(100).nullable().optional(),
    reason: z.string().trim().min(1, 'Reason for change is required.').max(2000),
    ownerId: z.string().trim().min(1, 'Owner is required.'),
    implementationDate: IsoDateSchema.optional(),
    riskLevel: RiskLevelSchema,
  })
  .superRefine((data, ctx) => {
    if (
      isPartRequiredForChangeType(data.changeType) &&
      (!data.partId || data.partId.length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['partId'],
        message: 'A linked part is required for design, material, and supplier changes.',
      });
    }
  });

export type CreateChangeInput = z.infer<typeof CreateChangeInputSchema>;

export interface ChangeIntakeDraft {
  jiraIssueKey: string;
  projectId: string;
  issueTypeId: string;
  title: string;
  description: string;
  changeType: ChangeType;
  partId: string;
  reason: string;
  ownerId: string;
  implementationDate: string;
  riskLevel: RiskLevel;
}

export const DEFAULT_CHANGE_INTAKE_DRAFT: ChangeIntakeDraft = {
  jiraIssueKey: '',
  projectId: 'proj-1',
  issueTypeId: 'it-change',
  title: '',
  description: '',
  changeType: 'design',
  partId: '',
  reason: '',
  ownerId: '',
  implementationDate: '',
  riskLevel: 'medium',
};

/**
 * Validates change intake form fields and returns field-keyed error messages (FEAT-001).
 */
export function validateChangeIntakeDraft(draft: ChangeIntakeDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const payload = {
    ...draft,
    partId: draft.partId.trim() || undefined,
    implementationDate: draft.implementationDate.trim() || undefined,
  };
  const parsed = CreateChangeInputSchema.safeParse(payload);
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

export function isPastIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const today = new Date().toISOString().slice(0, 10);
  return dateStr < today;
}

export const LookupJiraIssueResponseSchema = z.object({
  id: z.string(),
  key: z.string(),
  title: z.string(),
  description: z.string(),
  assigneeAccountId: z.string().optional(),
});
export type LookupJiraIssueResponse = z.infer<typeof LookupJiraIssueResponseSchema>;

export function mapCoverageStatusToBadge(
  status: CoverageStatus,
): 'complete' | 'incomplete' | 'stale' | 'unknown' {
  switch (status) {
    case 'complete':
      return 'complete';
    case 'incomplete':
      return 'incomplete';
    case 'stale':
      return 'stale';
    case 'not_started':
    default:
      return 'unknown';
  }
}

/**
 * Change Workspace boundary schemas (FEAT-001, FEAT-002, FEAT-003, NFR-034).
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
  'incorrect_certificate',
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

export const ScanStepProgressSchema = z.object({
  key: z.enum(['direct', 'graph', 'registry', 'probing']),
  label: z.string(),
  status: z.enum(['pending', 'running', 'completed', 'warning', 'skipped']),
  detail: z.string().optional(),
  count: z.number().int().min(0).optional(),
});

export type ScanStepProgress = z.infer<typeof ScanStepProgressSchema>;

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
      steps: z.array(ScanStepProgressSchema).optional(),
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

/**
 * CCB Packet boundary schemas (FEAT-004, FEAT-005, 03-ccb-packet.md, NFR-034).
 */
export const PacketStatusSchema = z.enum(['draft', 'issued', 'superseded']);

export const PacketRequiredRoleSchema = z.object({
  role: z.string().min(1),
  required: z.boolean(),
  assigneeId: z.string().min(1).optional(),
});
export type PacketRequiredRole = z.infer<typeof PacketRequiredRoleSchema>;

export const PacketSchema = z.object({
  id: z.string().min(1),
  changeId: z.string().min(1),
  version: z.number().int().min(1),
  confluencePageId: z.string().max(100).optional(),
  coverageRunId: z.string().min(1),
  status: PacketStatusSchema,
  generatedBy: z.string().min(1),
  generatedAt: z.string(),
  summary: z.string().min(1).max(5000),
  requiredRoles: z.array(PacketRequiredRoleSchema).optional(),
  approvalDueAt: z.string().optional(),
  createdAt: z.string(),
});

export const PacketPartSummarySchema = z.object({
  id: z.string().min(1),
  partNumber: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(['present', 'missing', 'not_applicable']),
});

export const PacketArtifactItemSchema = z
  .object({
    id: z.string().min(1),
    artifactType: ArtifactTypeSchema,
    artifactRef: z.string().min(1),
    title: z.string().optional(),
    relationships: z.array(ArtifactRelationshipSchema),
    accessStatus: AccessStatusSchema,
    disposition: ArtifactDispositionSchema,
    severity: RiskLevelSchema,
    ownerId: z.string().optional(),
    requiredAction: z.string().optional(),
    evidenceUrl: z.string().optional(),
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

export const PacketEvidenceLinkSchema = z.object({
  artifactId: z.string().min(1),
  artifactRef: z.string().min(1),
  url: z.string().min(1),
  label: z.string().min(1),
});

export const PacketUnreadableArtifactSchema = z.object({
  id: z.string().min(1),
  artifactType: ArtifactTypeSchema,
  artifactRef: z.string().min(1),
  accessStatus: AccessStatusSchema,
  reason: z.string().min(1),
});

export const PacketCoverageStatementSchema = z.object({
  headline: z.string().min(1),
  checkedSummary: z.string().min(1),
  notCheckedSummary: z.string().min(1),
  unreadableSummary: z.string().min(1),
  unreadableArtifacts: z.array(PacketUnreadableArtifactSchema),
  gaps: z.array(CoverageGapSchema),
  lines: z.array(z.string()),
});

export const PacketDocumentSchema = z.object({
  packet: PacketSchema,
  change: z.object({
    id: z.string().min(1),
    jiraIssueKey: z.string().min(1),
    title: z.string().min(1),
    changeType: ChangeTypeSchema,
    riskLevel: RiskLevelSchema,
    disposition: ChangeDispositionSchema,
    status: ChangeStatusSchema,
    ownerId: z.string().min(1),
    implementationDate: z.string(),
  }),
  part: PacketPartSummarySchema,
  coverageSummary: CoverageSummarySchema,
  coverageStatement: PacketCoverageStatementSchema,
  isConditional: z.boolean(),
  conditionalReasons: z.array(z.string()),
  isRetrospective: z.boolean(),
  retrospectiveWarning: z.string().optional(),
  isSuperseded: z.boolean(),
  supersededReasons: z.array(z.string()),
  artifactSummary: z.array(PacketArtifactItemSchema),
  totalArtifactCount: z.number().int().min(0),
  registerTruncated: z.boolean(),
  registerCsv: z.string().optional(),
  evidenceLinks: z.array(PacketEvidenceLinkSchema),
  confluenceStatus: z.enum(['not_configured', 'published', 'queued']),
});

export const ListPacketsResponseSchema = z.object({
  items: z.array(PacketSchema),
});

export const ExportPacketPdfResponseSchema = z.object({
  packetId: z.string().min(1),
  version: z.number().int().min(1),
  fileName: z.string().min(1),
  mimeType: z.literal('application/pdf'),
  contentBase64: z.string().min(1),
  byteLength: z.number().int().positive(),
  linkCount: z.number().int().min(0),
  registerCsv: z.string().optional(),
});

export const ApprovalRecordSchema = z.object({
  id: z.string().min(1),
  changeId: z.string().min(1),
  packetId: z.string().min(1).optional(),
  approverId: z.string().min(1),
  role: ApprovalRoleSchema,
  decision: ApprovalDecisionSchema,
  comment: z.string().max(2000).optional(),
  decidedAt: z.string(),
  packetVersion: z.number().int().min(1),
  createdAt: z.string(),
});

export const ApprovalRecordViewSchema = ApprovalRecordSchema.extend({
  isFormerApprover: z.boolean(),
});

export const ListApprovalsResponseSchema = z.object({
  items: z.array(ApprovalRecordViewSchema),
  total: z.number().int().min(0),
});

export const RecordApprovalInputSchema = z.object({
  changeId: z.string().trim().min(1),
  packetId: z.string().trim().min(1).optional(),
  packetVersion: z.number().int().min(1).optional(),
  role: ApprovalRoleSchema,
  decision: ApprovalDecisionSchema,
  comment: z.string().trim().max(2000).optional(),
  idempotencyKey: z.string().min(1),
});

export const RecordApprovalResponseSchema = z.object({
  approval: ApprovalRecordSchema,
  deduplicated: z.boolean(),
  changeStatusUpdated: z.boolean(),
  auditEventId: z.string().min(1).nullable(),
});

export type PacketStatus = z.infer<typeof PacketStatusSchema>;
export type Packet = z.infer<typeof PacketSchema>;
export type PacketDocument = z.infer<typeof PacketDocumentSchema>;
export type PacketArtifactItem = z.infer<typeof PacketArtifactItemSchema>;
export type ExportPacketPdfResponse = z.infer<typeof ExportPacketPdfResponseSchema>;
export type ApprovalRecordView = z.infer<typeof ApprovalRecordViewSchema>;
export type ListApprovalsResponse = z.infer<typeof ListApprovalsResponseSchema>;
export type RecordApprovalInput = z.infer<typeof RecordApprovalInputSchema>;
export type RecordApprovalResponse = z.infer<typeof RecordApprovalResponseSchema>;

/**
 * Audit Trail boundary schemas (FEAT-005, NFR-033, NFR-034).
 */

export const AuditActionSchema = z.enum([
  'change_created',
  'change_updated',
  'scan_started',
  'scan_completed',
  'scan_failed',
  'disposition_set',
  'gap_resolved',
  'gap_accepted',
  'packet_generated',
  'packet_issued',
  'approval_recorded',
  'config_changed',
  'export_generated',
  'permission_denied',
  'model_fallback',
  'evaluation_run',
  'evaluation_scores_ingested',
  'access_status_changed',
]);

export const AuditTargetTypeSchema = z.enum([
  'change',
  'artifact',
  'gap',
  'packet',
  'config',
  'certification',
  'evaluation',
]);

export const AuditEventViewSchema = z
  .object({
    id: z.string().min(1),
    changeId: z.string().min(1).optional(),
    actorId: z.string().min(1),
    action: AuditActionSchema,
    targetType: AuditTargetTypeSchema,
    targetId: z.string().min(1),
    beforeValue: z.string().max(5000).optional(),
    afterValue: z.string().max(5000).optional(),
    reason: z.string().max(2000).optional(),
    correlationId: z.string().min(1).max(100),
    occurredAt: z.string(),
    redacted: z.boolean(),
  })
  .transform((evt) => {
    // NFR-034: strip before/after/reason from redacted events at the UI boundary.
    if (evt.redacted) {
      const sanitized = { ...evt };
      delete sanitized.beforeValue;
      delete sanitized.afterValue;
      delete sanitized.reason;
      return sanitized;
    }
    return evt;
  });

export const ListAuditEventsResponseSchema = z.object({
  items: z.array(AuditEventViewSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const ExportAuditCsvResponseSchema = z.object({
  csv: z.string(),
  filename: z.string().min(1),
  rowCount: z.number().int().min(0),
  auditEventId: z.string().min(1),
});

export type AuditAction = z.infer<typeof AuditActionSchema>;
export type AuditTargetType = z.infer<typeof AuditTargetTypeSchema>;
export type AuditEventView = z.infer<typeof AuditEventViewSchema>;
export type ListAuditEventsResponse = z.infer<typeof ListAuditEventsResponseSchema>;
export type ExportAuditCsvResponse = z.infer<typeof ExportAuditCsvResponseSchema>;

/**
 * Settings boundary schemas matching docs/ChangeProof/schema.md (FEAT-008).
 */
export const ApprovalPolicySchema = z.object({
  rules: z.record(z.string().min(1), z.array(ApprovalRoleSchema)),
  defaultVotingDays: z.number().int().min(1).max(90),
  roleAssignees: z.record(z.string().min(1), z.array(z.string().min(1))).optional(),
});
export type ApprovalPolicy = z.infer<typeof ApprovalPolicySchema>;

export const DEFAULT_APPROVAL_POLICY: ApprovalPolicy = {
  rules: {
    'software:low': ['engineering'],
    'software:medium': ['engineering', 'quality'],
    'software:high': ['engineering', 'quality', 'document_control'],
    'software:critical': ['engineering', 'quality', 'document_control'],
    'process:low': ['engineering'],
    'process:medium': ['engineering', 'quality'],
    'process:high': ['engineering', 'quality', 'document_control'],
    'process:critical': ['engineering', 'quality', 'document_control'],
    'documentation:low': ['engineering'],
    'documentation:medium': ['engineering', 'quality'],
    'documentation:high': ['engineering', 'quality', 'document_control'],
    'documentation:critical': ['engineering', 'quality', 'document_control'],
    'other:low': ['engineering'],
    'other:medium': ['engineering', 'quality'],
    'other:high': ['engineering', 'quality', 'document_control'],
    'other:critical': ['engineering', 'quality', 'document_control'],
    'design:low': ['engineering', 'quality'],
    'design:medium': ['engineering', 'quality', 'manufacturing'],
    'design:high': ['engineering', 'quality', 'manufacturing', 'document_control'],
    'design:critical': ['engineering', 'quality', 'manufacturing', 'document_control'],
    'material:low': ['engineering', 'quality'],
    'material:medium': ['engineering', 'quality', 'manufacturing'],
    'material:high': ['engineering', 'quality', 'manufacturing', 'document_control'],
    'material:critical': ['engineering', 'quality', 'manufacturing', 'document_control'],
    'supplier:low': ['engineering', 'quality'],
    'supplier:medium': ['engineering', 'quality', 'manufacturing'],
    'supplier:high': [
      'engineering',
      'quality',
      'manufacturing',
      'document_control',
      'supplier_quality',
    ],
    'supplier:critical': [
      'engineering',
      'quality',
      'manufacturing',
      'document_control',
      'supplier_quality',
    ],
  },
  defaultVotingDays: 3,
};

export function resolveRequiredRolesFromPolicy(
  policy: ApprovalPolicy | undefined,
  changeType: string,
  riskLevel: string,
): ApprovalRole[] {
  const key = `${changeType}:${riskLevel}`;
  const configured = policy?.rules?.[key];
  if (configured && configured.length > 0) {
    return Array.from(new Set(configured));
  }
  return DEFAULT_APPROVAL_POLICY.rules[key] ?? ['engineering', 'quality'];
}

export const AppConfigSchema = z.object({
  id: z.string().min(1),
  projectIds: z.array(z.string().min(1)).min(1, 'Select at least one Jira project.'),
  changeIssueTypeId: z.string().min(1, 'Select a Change issue type.'),
  partIssueTypeId: z.string().min(1, 'Select a Part issue type.'),
  supplierIssueTypeId: z.string().min(1, 'Select a Supplier issue type.'),
  certificationIssueTypeId: z.string().min(1, 'Select a Certification issue type.'),
  coverageThreshold: z
    .number()
    .min(0, 'Coverage threshold must be between 0 and 100.')
    .max(100, 'Coverage threshold must be between 0 and 100.'),
  staleDocumentDays: z
    .number()
    .int('Stale-document window must be a whole number of days.')
    .min(1, 'Stale-document window must be between 1 and 365 days.')
    .max(365, 'Stale-document window must be between 1 and 365 days.'),
  notificationRecipients: z.array(z.string().min(1)),
  agentEnabled: z.boolean(),
  mcpEnabled: z.boolean(),
  analyticsEnabled: z.boolean(),
  dataRetentionDays: z.number().int().min(365).max(3650),
  approvalPolicy: ApprovalPolicySchema.optional(),
  updatedBy: z.string().min(1),
  updatedAt: z.string().min(1),
  createdAt: z.string().min(1),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export const AppConfigInputSchema = AppConfigSchema.omit({
  id: true,
  updatedBy: true,
  updatedAt: true,
  createdAt: true,
});

export type AppConfigInput = z.infer<typeof AppConfigInputSchema>;

export const ProjectOptionSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  name: z.string().min(1),
});

export const IssueTypeOptionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

export const RecipientOptionSchema = z.object({
  accountId: z.string().min(1),
  displayName: z.string().min(1),
});

export const IntegrationsAvailabilitySchema = z.object({
  agentAvailable: z.boolean(),
  agentUnavailableReason: z.string().optional(),
  mcpAvailable: z.boolean(),
  mcpUnavailableReason: z.string().optional(),
});

export const SettingsMetadataSchema = z.object({
  isAdmin: z.boolean(),
  requestedScopes: z.array(z.string()),
  availableProjects: z.array(ProjectOptionSchema),
  availableIssueTypes: z.array(IssueTypeOptionSchema),
  availableRecipients: z.array(RecipientOptionSchema),
  integrationsAvailability: IntegrationsAvailabilitySchema,
});

export type SettingsMetadata = z.infer<typeof SettingsMetadataSchema>;

export const SettingsLoadResultSchema = z.object({
  config: AppConfigSchema.nullable(),
  metadata: SettingsMetadataSchema,
});

export type SettingsLoadResult = z.infer<typeof SettingsLoadResultSchema>;

export interface SettingsDraft {
  projectIds: string[];
  changeIssueTypeId: string;
  partIssueTypeId: string;
  supplierIssueTypeId: string;
  certificationIssueTypeId: string;
  coverageThreshold: number;
  staleDocumentDays: number;
  notificationRecipients: string[];
  agentEnabled: boolean;
  mcpEnabled: boolean;
  analyticsEnabled: boolean;
  dataRetentionDays: number;
  approvalPolicy?: ApprovalPolicy;
}

export const DEFAULT_SETTINGS_DRAFT: SettingsDraft = {
  projectIds: [],
  changeIssueTypeId: '',
  partIssueTypeId: '',
  supplierIssueTypeId: '',
  certificationIssueTypeId: '',
  coverageThreshold: 80,
  staleDocumentDays: 90,
  notificationRecipients: [],
  agentEnabled: true,
  mcpEnabled: true,
  analyticsEnabled: true,
  dataRetentionDays: 2555,
};

export type IssueTypeMappingField =
  'changeIssueTypeId' | 'partIssueTypeId' | 'supplierIssueTypeId' | 'certificationIssueTypeId';

export const ISSUE_TYPE_MAPPING_FIELDS: ReadonlyArray<{
  field: IssueTypeMappingField;
  label: string;
}> = [
  { field: 'changeIssueTypeId', label: 'Change issue type' },
  { field: 'partIssueTypeId', label: 'Part issue type' },
  { field: 'supplierIssueTypeId', label: 'Supplier issue type' },
  { field: 'certificationIssueTypeId', label: 'Certification issue type' },
];

/**
 * Returns issue-type mapping fields whose configured ID no longer exists in Jira.
 */
export function getBrokenIssueTypeFields(
  draft: Pick<SettingsDraft, IssueTypeMappingField>,
  availableIssueTypes: ReadonlyArray<{ id: string }>,
): IssueTypeMappingField[] {
  const validIds = new Set(availableIssueTypes.map((item) => item.id));
  return ISSUE_TYPE_MAPPING_FIELDS.map((item) => item.field).filter((field) => {
    const value = draft[field];
    return value.length > 0 && !validIds.has(value);
  });
}

/**
 * Validates settings fields and returns field-keyed error messages.
 */
export function validateSettingsDraft(
  draft: SettingsDraft,
  availableIssueTypes: ReadonlyArray<{ id: string }>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const parsed = AppConfigInputSchema.safeParse(draft);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!errors[key]) {
        errors[key] = issue.message;
      }
    }
  }

  for (const brokenField of getBrokenIssueTypeFields(draft, availableIssueTypes)) {
    if (!errors[brokenField]) {
      errors[brokenField] = 'Configured issue type no longer exists. Repair this mapping.';
    }
  }

  return errors;
}

/**
 * Registry boundary schemas for parts, suppliers, supplier links, certifications, and CSV
 * import (FEAT-009, FEAT-010, 04-registry.md, NFR-034).
 */
export const PartLifecycleStatusSchema = z.enum(['active', 'phase_out', 'obsolete', 'prototype']);

export const SupplierStatusSchema = z.enum([
  'approved',
  'conditional',
  'suspended',
  'disqualified',
]);

export const SupplierRiskTierSchema = z.enum(['low', 'medium', 'high']);

export const PartSupplierRoleSchema = z.enum(['primary', 'secondary', 'alternate']);

export const PartSupplierLinkStatusSchema = z.enum(['active', 'inactive']);

export const CertificationTypeSchema = z.enum([
  'iso_9001',
  'iatf_16949',
  'as9100',
  'iso_13485',
  'ul',
  'ce',
  'rohs',
  'reach',
  'insurance',
  'cybersecurity',
  'other',
]);

export const CertificationScopeSchema = z.enum(['part', 'supplier', 'process']);

export const CertificationStatusSchema = z.enum([
  'valid',
  'expiring',
  'expired',
  'revoked',
  'unverified',
  'superseded',
]);

export const RegistryEntityTypeSchema = z.enum(['part', 'supplier', 'certification']);

export const DuplicateStrategySchema = z.enum(['merge', 'link', 'reject']);

export const LinkedSupplierSummarySchema = z.object({
  id: z.string().min(1),
  supplierId: z.string().min(1),
  supplierCode: z.string().min(1),
  supplierName: z.string().min(1),
  role: z.enum(['primary', 'secondary', 'alternate']),
  status: z.enum(['active', 'inactive']),
});

export const LinkedPartSummarySchema = z.object({
  id: z.string().min(1),
  partId: z.string().min(1),
  partNumber: z.string().min(1),
  partName: z.string().min(1),
  role: z.enum(['primary', 'secondary', 'alternate']),
  status: z.enum(['active', 'inactive']),
});

export const PartRecordSchema = z.object({
  id: z.string().min(1),
  partNumber: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  lifecycleStatus: PartLifecycleStatusSchema,
  ownerId: z.string().min(1),
  jiraIssueKey: z.string().optional(),
  confluencePageId: z.string().optional(),
  linkedSuppliers: z.array(LinkedSupplierSummarySchema).optional(),
  linkedSupplierCount: z.number().int().min(0).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const SupplierRecordSchema = z.object({
  id: z.string().min(1),
  supplierCode: z.string().min(1),
  name: z.string().min(1),
  status: SupplierStatusSchema,
  riskTier: SupplierRiskTierSchema,
  ownerId: z.string().min(1),
  jiraIssueKey: z.string().optional(),
  confluencePageId: z.string().optional(),
  contactName: z.string().optional(),
  contactEmail: z.string().optional(),
  linkedParts: z.array(LinkedPartSummarySchema).optional(),
  linkedPartCount: z.number().int().min(0).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** Whether the viewer can reach a record's optional backing item (FEAT-009). */
export const BackingReachabilitySchema = z.enum(['available', 'missing', 'restricted', 'unknown']);

export const BackingReferenceSchema = z.object({
  target: z.enum(['jira', 'confluence']),
  reference: z.string().min(1),
  reachability: BackingReachabilitySchema,
});

export const BackingSchema = z.object({
  references: z.array(BackingReferenceSchema),
});

export const PartSupplierLinkSchema = z.object({
  id: z.string().min(1),
  partId: z.string().min(1),
  supplierId: z.string().min(1),
  role: PartSupplierRoleSchema,
  status: PartSupplierLinkStatusSchema,
  approvedAt: z.string().optional(),
  createdAt: z.string(),
});

export const LinkedSupplierSchema = PartSupplierLinkSchema.extend({
  supplierCode: z.string(),
  supplierName: z.string(),
  supplierStatus: SupplierStatusSchema,
  riskTier: SupplierRiskTierSchema,
});

export const LinkedPartSchema = PartSupplierLinkSchema.extend({
  partNumber: z.string(),
  partName: z.string(),
  lifecycleStatus: PartLifecycleStatusSchema,
});

export const RegistryOpenChangeSchema = z.object({
  id: z.string().min(1),
  jiraIssueKey: z.string().min(1),
  title: z.string().min(1),
  status: z.string(),
});

export const CertificationRecordSchema = z.object({
  id: z.string().min(1),
  certificationType: CertificationTypeSchema,
  certificateNumber: z.string().min(1),
  scope: CertificationScopeSchema,
  partId: z.string().optional(),
  supplierId: z.string().optional(),
  issuedAt: z.string(),
  expiresAt: z.string(),
  status: CertificationStatusSchema,
  documentStatus: z.enum(['accepted', 'incorrect']),
  documentIssue: z
    .enum([
      'wrong_supplier',
      'wrong_part',
      'wrong_facility',
      'wrong_certification_type',
      'unreadable_evidence',
      'other',
    ])
    .optional(),
  documentIssueNote: z.string().optional(),
  documentFlaggedBy: z.string().optional(),
  documentFlaggedAt: z.string().optional(),
  evidenceUrl: z.string().optional(),
  verifiedBy: z.string().optional(),
  verifiedAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  effectiveStatus: CertificationStatusSchema,
  canClearGap: z.boolean(),
  supplierName: z.string().optional(),
  partNumber: z.string().optional(),
});

export const PartDetailSchema = z.object({
  part: PartRecordSchema,
  suppliers: z.array(LinkedSupplierSchema),
  openChanges: z.array(RegistryOpenChangeSchema),
  certifications: z.array(CertificationRecordSchema),
  missingSupplier: z.boolean(),
  backing: BackingSchema,
});

export const SupplierDetailSchema = z.object({
  supplier: SupplierRecordSchema,
  parts: z.array(LinkedPartSchema),
  certifications: z.array(CertificationRecordSchema),
  atRisk: z.boolean(),
  backing: BackingSchema,
});

export const CertificationDetailSchema = z.object({
  certification: CertificationRecordSchema,
  supplier: SupplierRecordSchema.optional(),
  part: PartRecordSchema.optional(),
  linkedChanges: z.array(RegistryOpenChangeSchema),
});

export const WatchlistItemSchema = z.object({
  status: CertificationStatusSchema.or(z.literal('missing')),
  effectiveStatus: CertificationStatusSchema.nullable(),
  documentStatus: z.enum(['accepted', 'incorrect']),
  certification: CertificationRecordSchema.optional(),
  supplierId: z.string(),
  supplierCode: z.string().optional(),
  supplierName: z.string().optional(),
  partId: z.string().optional(),
  partNumber: z.string().optional(),
  expiresAt: z.string().optional(),
  daysUntilExpiry: z.number().int().optional(),
});

export const WatchlistSchema = z.object({
  items: z.array(WatchlistItemSchema),
  total: z.number().int().min(0),
});

export const CsvImportSummarySchema = z.object({
  jobId: z.string().min(1),
  entityType: RegistryEntityTypeSchema,
  background: z.boolean(),
  stage: z.enum(['queued', 'running', 'completed', 'failed']),
  totalRows: z.number().int().min(0),
  processedRows: z.number().int().min(0),
  created: z.number().int().min(0),
  updated: z.number().int().min(0),
  linked: z.number().int().min(0),
  rejected: z.number().int().min(0),
  errors: z.array(z.object({ row: z.number().int().min(0), message: z.string() })),
});

export const ListPartsParamsSchema = z.object({
  search: z.string().trim().max(200).optional(),
  lifecycleStatus: PartLifecycleStatusSchema.optional(),
  ownerId: z.string().trim().max(128).optional(),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
});

export const ListPartsResponseSchema = z.object({
  items: z.array(PartRecordSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const ListSuppliersParamsSchema = z.object({
  search: z.string().trim().max(200).optional(),
  status: SupplierStatusSchema.optional(),
  riskTier: SupplierRiskTierSchema.optional(),
  ownerId: z.string().trim().max(128).optional(),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
});

export const ListSuppliersResponseSchema = z.object({
  items: z.array(SupplierRecordSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const GetWatchlistParamsSchema = z.object({
  status: CertificationStatusSchema.or(z.literal('missing')).optional(),
  documentStatus: z.enum(['accepted', 'incorrect']).optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

export const DocumentIssueSchema = z.enum([
  'wrong_supplier',
  'wrong_part',
  'wrong_facility',
  'wrong_certification_type',
  'unreadable_evidence',
  'other',
]);

export const CreatePartInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    partNumber: z.string().trim().min(1, 'Part number is required.').max(100),
    name: z.string().trim().min(1, 'Name is required.').max(200),
    description: z.string().max(5000).optional(),
    lifecycleStatus: PartLifecycleStatusSchema.default('active'),
    ownerId: z.string().trim().min(1, 'Owner is required.').max(128),
    jiraIssueKey: z.string().trim().max(50).optional(),
    confluencePageId: z.string().trim().max(100).optional(),
  })
  .strict();

export const UpdatePartInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    partId: z.string().min(1).max(64),
    partNumber: z.string().trim().min(1, 'Part number is required.').max(100).optional(),
    name: z.string().trim().min(1, 'Name is required.').max(200).optional(),
    description: z.string().max(5000).nullable().optional(),
    lifecycleStatus: PartLifecycleStatusSchema.optional(),
    ownerId: z.string().trim().min(1, 'Owner is required.').max(128).optional(),
  })
  .strict();

export const CreateSupplierInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    supplierCode: z.string().trim().min(1, 'Supplier code is required.').max(50),
    name: z.string().trim().min(1, 'Name is required.').max(200),
    status: SupplierStatusSchema.default('approved'),
    riskTier: SupplierRiskTierSchema.default('medium'),
    ownerId: z.string().trim().min(1, 'Owner is required.').max(128),
    jiraIssueKey: JiraIssueKeySchema.optional(),
    confluencePageId: z.string().trim().max(100).optional(),
    contactName: z.string().trim().max(200).optional(),
    contactEmail: z.string().trim().email('Enter a valid email address.').max(254).optional(),
  })
  .strict();

export const UpdateSupplierInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    supplierId: z.string().min(1).max(64),
    supplierCode: z.string().trim().min(1, 'Supplier code is required.').max(50).optional(),
    name: z.string().trim().min(1, 'Name is required.').max(200).optional(),
    status: SupplierStatusSchema.optional(),
    riskTier: SupplierRiskTierSchema.optional(),
    ownerId: z.string().trim().min(1, 'Owner is required.').max(128).optional(),
    contactName: z.string().trim().max(200).nullable().optional(),
    contactEmail: z
      .string()
      .trim()
      .email('Enter a valid email address.')
      .max(254)
      .nullable()
      .optional(),
  })
  .strict();

/** Attaches or replaces a supplier's optional Jira/Confluence backing record (FEAT-009). */
export const AttachSupplierBackingInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    supplierId: z.string().min(1).max(64),
    jiraIssueKey: JiraIssueKeySchema.nullable().optional(),
    confluencePageId: z
      .string()
      .trim()
      .max(100, 'Use 100 characters or fewer.')
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.jiraIssueKey && !value.confluencePageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jiraIssueKey'],
        message: 'Enter a Jira issue key, a Confluence page identifier, or both.',
      });
    }
  });

/** Attaches or replaces a part's optional Jira/Confluence backing record (FEAT-009). */
export const AttachPartBackingInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    partId: z.string().min(1).max(64),
    jiraIssueKey: JiraIssueKeySchema.nullable().optional(),
    confluencePageId: z
      .string()
      .trim()
      .max(100, 'Use 100 characters or fewer.')
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.jiraIssueKey && !value.confluencePageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jiraIssueKey'],
        message: 'Enter a Jira issue key, a Confluence page identifier, or both.',
      });
    }
  });

export const LinkSupplierInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    partId: z.string().min(1),
    supplierId: z.string().min(1, 'Select a supplier to link.').max(64),
    role: PartSupplierRoleSchema.default('secondary'),
    status: PartSupplierLinkStatusSchema.default('active'),
    approvedAt: IsoDateSchema.optional(),
  })
  .strict();

export const UnlinkSupplierInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    linkId: z.string().min(1).max(64),
  })
  .strict();

export const CreateCertificationInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    certificationType: CertificationTypeSchema,
    certificateNumber: z.string().trim().min(1, 'Certificate number is required.').max(100),
    scope: CertificationScopeSchema,
    partId: z.string().min(1).max(64).optional(),
    supplierId: z.string().min(1).max(64).optional(),
    issuedAt: IsoDateSchema,
    expiresAt: IsoDateSchema,
    evidenceUrl: z.string().trim().url('Enter a valid evidence URL.').max(2048).optional(),
    status: CertificationStatusSchema.exclude(['superseded']).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.scope === 'part' && !value.partId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['partId'],
        message: 'Select the part this certificate covers.',
      });
    }
    if (value.scope === 'supplier' && !value.supplierId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['supplierId'],
        message: 'Select the supplier this certificate covers.',
      });
    }
    if (value.issuedAt > value.expiresAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry date must be on or after the issue date.',
      });
    }
  });

export const RenewCertificationInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    certificationId: z.string().min(1),
    certificationType: CertificationTypeSchema.optional(),
    certificateNumber: z.string().trim().min(1, 'Certificate number is required.').max(100),
    scope: CertificationScopeSchema.optional(),
    partId: z.string().min(1).max(64).optional(),
    supplierId: z.string().min(1).max(64).optional(),
    issuedAt: IsoDateSchema,
    expiresAt: IsoDateSchema,
    evidenceUrl: z.string().trim().url('Enter a valid evidence URL.').max(2048),
    verifiedBy: z.string().trim().min(1).max(128).optional(),
    verifiedAt: z.string().datetime().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.issuedAt > value.expiresAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry date must be on or after the issue date.',
      });
    }
  });

export const UpdateCertificationInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    certificationId: z.string().min(1).max(64),
    certificationType: CertificationTypeSchema.optional(),
    certificateNumber: z
      .string()
      .trim()
      .min(1, 'Certificate number is required.')
      .max(100)
      .optional(),
    scope: CertificationScopeSchema.optional(),
    partId: z.string().min(1).max(64).nullable().optional(),
    supplierId: z.string().min(1).max(64).nullable().optional(),
    issuedAt: IsoDateSchema.optional(),
    expiresAt: IsoDateSchema.optional(),
    status: CertificationStatusSchema.exclude(['superseded']).optional(),
    evidenceUrl: z
      .string()
      .trim()
      .url('Enter a valid evidence URL.')
      .max(2048)
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.issuedAt && value.expiresAt && value.issuedAt > value.expiresAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry date must be on or after the issue date.',
      });
    }
  });

export const FlagCertificationDocumentInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    certificationId: z.string().min(1),
    documentIssue: DocumentIssueSchema,
    documentIssueNote: z.string().trim().max(1000).optional(),
  })
  .strict();

export const ClearCertificationDocumentInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    certificationId: z.string().min(1),
    evidenceUrl: z.string().trim().url('Enter a valid replacement evidence URL.').max(2048),
  })
  .strict();

export const VerifyCertificationInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    certificationId: z.string().min(1),
    evidenceUrl: z.string().trim().url('Enter a valid evidence URL.').max(2048).optional(),
  })
  .strict();

export const StartCsvImportInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    entityType: RegistryEntityTypeSchema,
    csvText: z.string().min(1, 'Choose a CSV file or paste CSV rows.').max(5_000_000),
    columnMapping: z.record(z.string().min(1), z.string().min(1)).optional(),
    duplicateStrategy: DuplicateStrategySchema.default('reject'),
  })
  .strict();

export type PartLifecycleStatus = z.infer<typeof PartLifecycleStatusSchema>;
export type SupplierStatus = z.infer<typeof SupplierStatusSchema>;
export type SupplierRiskTier = z.infer<typeof SupplierRiskTierSchema>;
export type PartSupplierRole = z.infer<typeof PartSupplierRoleSchema>;
export type CertificationType = z.infer<typeof CertificationTypeSchema>;
export type CertificationScope = z.infer<typeof CertificationScopeSchema>;
export type CertificationStatus = z.infer<typeof CertificationStatusSchema>;
export type RegistryEntityType = z.infer<typeof RegistryEntityTypeSchema>;
export type DuplicateStrategy = z.infer<typeof DuplicateStrategySchema>;
export type PartRecord = z.infer<typeof PartRecordSchema>;
export type SupplierRecord = z.infer<typeof SupplierRecordSchema>;
export type BackingReachability = z.infer<typeof BackingReachabilitySchema>;
export type BackingReference = z.infer<typeof BackingReferenceSchema>;
export type Backing = z.infer<typeof BackingSchema>;
export type PartSupplierLink = z.infer<typeof PartSupplierLinkSchema>;
export type LinkedSupplier = z.infer<typeof LinkedSupplierSchema>;
export type LinkedPart = z.infer<typeof LinkedPartSchema>;
export type RegistryOpenChange = z.infer<typeof RegistryOpenChangeSchema>;
export type CertificationRecord = z.infer<typeof CertificationRecordSchema>;
export type PartDetail = z.infer<typeof PartDetailSchema>;
export type SupplierDetail = z.infer<typeof SupplierDetailSchema>;
export type CertificationDetail = z.infer<typeof CertificationDetailSchema>;
export type WatchlistItem = z.infer<typeof WatchlistItemSchema>;
export type Watchlist = z.infer<typeof WatchlistSchema>;
export type CsvImportSummary = z.infer<typeof CsvImportSummarySchema>;
export type ListPartsParams = z.infer<typeof ListPartsParamsSchema>;
export type ListPartsResponse = z.infer<typeof ListPartsResponseSchema>;
export type ListSuppliersParams = z.infer<typeof ListSuppliersParamsSchema>;
export type ListSuppliersResponse = z.infer<typeof ListSuppliersResponseSchema>;
export type CreatePartInput = z.infer<typeof CreatePartInputSchema>;
export type UpdatePartInput = z.infer<typeof UpdatePartInputSchema>;
export type CreateSupplierInput = z.infer<typeof CreateSupplierInputSchema>;
export type UpdateSupplierInput = z.infer<typeof UpdateSupplierInputSchema>;
export type AttachSupplierBackingInput = z.infer<typeof AttachSupplierBackingInputSchema>;
export type AttachPartBackingInput = z.infer<typeof AttachPartBackingInputSchema>;
export type LinkSupplierInput = z.infer<typeof LinkSupplierInputSchema>;
export type UnlinkSupplierInput = z.infer<typeof UnlinkSupplierInputSchema>;
export type CreateCertificationInput = z.infer<typeof CreateCertificationInputSchema>;
export type UpdateCertificationInput = z.infer<typeof UpdateCertificationInputSchema>;
export type RenewCertificationInput = z.infer<typeof RenewCertificationInputSchema>;
export type DocumentIssue = z.infer<typeof DocumentIssueSchema>;
export type FlagCertificationDocumentInput = z.infer<typeof FlagCertificationDocumentInputSchema>;
export type ClearCertificationDocumentInput = z.infer<typeof ClearCertificationDocumentInputSchema>;
export type VerifyCertificationInput = z.infer<typeof VerifyCertificationInputSchema>;
export type StartCsvImportInput = z.infer<typeof StartCsvImportInputSchema>;

/**
 * Produces a secret-free JSON string for exporting saved configuration (FEAT-008).
 */
export function serializeConfigForExport(config: AppConfig): string {
  const exportPayload = {
    id: config.id,
    projectIds: config.projectIds,
    changeIssueTypeId: config.changeIssueTypeId,
    partIssueTypeId: config.partIssueTypeId,
    supplierIssueTypeId: config.supplierIssueTypeId,
    certificationIssueTypeId: config.certificationIssueTypeId,
    coverageThreshold: config.coverageThreshold,
    staleDocumentDays: config.staleDocumentDays,
    notificationRecipients: config.notificationRecipients,
    agentEnabled: config.agentEnabled,
    mcpEnabled: config.mcpEnabled,
    analyticsEnabled: config.analyticsEnabled,
    dataRetentionDays: config.dataRetentionDays,
    updatedAt: config.updatedAt,
    createdAt: config.createdAt,
  };
  return JSON.stringify(exportPayload, null, 2);
}
