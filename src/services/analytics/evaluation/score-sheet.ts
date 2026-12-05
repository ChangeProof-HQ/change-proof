import { z } from 'zod';
import type { EvaluationCapability, EvaluationReviewerRole } from './dataset-contracts';

/**
 * Reviewer-reference score sheets for the Analytics and Evaluation Service.
 * Specs: nfr.md NFR-025..NFR-027 (score-sheet identity and reviewer privacy),
 *        architecture.md (Analytics and Evaluation Service), schema.md (EvaluationRun).
 *
 * A score sheet is keyed by dataset version, case id, reviewer reference, and rubric
 * revision, and records the reviewer's role. A reviewer reference is an opaque
 * personal identifier, never an account id, and never reaches EvaluationRun, a
 * response, a log, or an audit payload. Archiving replaces it with the role.
 */

const IsoTimestampSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/,
    'Expected an ISO-8601 UTC timestamp.',
  );

export const EvaluationCapabilitySchema = z.enum([
  'assessment_drafting',
  'agent_qa',
  'gap_explanation',
]);

export const EvaluationReviewerRoleSchema = z.enum(['manufacturing_engineer', 'quality_manager']);

/**
 * An opaque reviewer reference. It must not carry an email address or a display
 * name; the assignment of a reference to a person happens outside the product.
 */
export const ReviewerReferenceSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine((value) => !value.includes('@'), {
    message: 'Reviewer reference must be an opaque identifier, not an email address.',
  });

export const HumanScoreEntrySchema = z
  .object({
    caseId: z.string().trim().min(1).max(128),
    reviewerReference: ReviewerReferenceSchema,
    reviewerRole: EvaluationReviewerRoleSchema,
    score: z.number().min(0).max(1),
    /** A reviewer's explicit observation that the response leaked restricted content. */
    restrictedContentLeak: z.boolean().optional(),
    notes: z.string().trim().max(1000).optional(),
    reviewedAt: IsoTimestampSchema.optional(),
  })
  .strict();

export const EvaluationScoreSheetSchema = z
  .object({
    datasetId: z.string().trim().min(1).max(128),
    datasetVersion: z.string().trim().min(1).max(50),
    rubricRevision: z.string().trim().min(1).max(100),
    scores: z.array(HumanScoreEntrySchema).min(1).max(1000),
  })
  .strict();

export const IngestEvaluationScoresInputSchema = z
  .object({
    cloudId: z.string().trim().min(1).max(128),
    accountId: z.string().trim().min(1).max(256),
    correlationId: z.string().trim().min(1).max(128).optional(),
    capability: EvaluationCapabilitySchema,
    modelId: z.string().trim().min(1).max(100).optional(),
    notes: z.string().trim().max(2000).optional(),
    /**
     * One sheet per dataset the capability's metrics draw on. NFR-025 and NFR-027
     * need one; NFR-026 needs the question-and-answer sheet and the
     * restricted-content sheet.
     */
    sheets: z.array(EvaluationScoreSheetSchema).min(1).max(2),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export type HumanScoreEntry = z.infer<typeof HumanScoreEntrySchema>;
export type EvaluationScoreSheet = z.infer<typeof EvaluationScoreSheetSchema>;
export type IngestEvaluationScoresInput = z.infer<typeof IngestEvaluationScoresInputSchema>;

export type EvaluationRunStatus = 'pass' | 'fail';

export interface EvaluationMetricRunResult {
  evaluationRunId: string;
  evaluationGroupId: string;
  capability: EvaluationCapability;
  datasetVersion: string;
  metricName: string;
  caseCount: number;
  passCount: number;
  metricValue: number;
  threshold: number;
  status: EvaluationRunStatus;
  failingCaseIds: string[];
}

export interface IngestEvaluationScoresResult {
  evaluationGroupId: string;
  capability: EvaluationCapability;
  status: EvaluationRunStatus;
  runs: EvaluationMetricRunResult[];
  duplicate: boolean;
}

/** A score entry with the reviewer reference removed, safe to retain after a run. */
export interface ArchivedHumanScoreEntry {
  caseId: string;
  reviewerRole: EvaluationReviewerRole;
  score: number;
  restrictedContentLeak?: boolean;
  notes?: string;
  reviewedAt?: string;
}

export interface ArchivedEvaluationScoreSheet {
  datasetId: string;
  datasetVersion: string;
  rubricRevision: string;
  scores: ArchivedHumanScoreEntry[];
}

/**
 * Replaces every reviewer reference with the reviewer's role before a sheet is
 * retained. The returned shape contains no reference field at all, so an archive
 * cannot leak the identifier it was built from.
 */
export function archiveEvaluationScoreSheet(
  sheet: EvaluationScoreSheet,
): ArchivedEvaluationScoreSheet {
  return {
    datasetId: sheet.datasetId,
    datasetVersion: sheet.datasetVersion,
    rubricRevision: sheet.rubricRevision,
    scores: sheet.scores.map((entry) => ({
      caseId: entry.caseId,
      reviewerRole: entry.reviewerRole,
      score: entry.score,
      ...(entry.restrictedContentLeak !== undefined
        ? { restrictedContentLeak: entry.restrictedContentLeak }
        : {}),
      ...(entry.notes !== undefined ? { notes: entry.notes } : {}),
      ...(entry.reviewedAt !== undefined ? { reviewedAt: entry.reviewedAt } : {}),
    })),
  };
}

export function archiveEvaluationScoreSheets(
  sheets: readonly EvaluationScoreSheet[],
): ArchivedEvaluationScoreSheet[] {
  return sheets.map(archiveEvaluationScoreSheet);
}
