import { z } from 'zod';
import {
  EvaluationCapabilitySchema,
  EvaluationScoreSheetSchema,
  ProductEventSchema,
  RunEvaluationInputSchema,
} from '../../services/analytics';
import { IdempotencyKeySchema } from '../lib/idempotency';

/**
 * Telemetry resolver boundary schemas.
 * Specs: architecture.md (Product Events: consent gate, catalog validation),
 *        NFR-033, NFR-024.
 */

export const TrackEventRequestSchema = z
  .object({
    eventId: z.string().trim().min(1).max(160).optional(),
    event: ProductEventSchema,
  })
  .strict();

export const TrackEventOutputSchema = z
  .object({
    accepted: z.boolean(),
    reason: z.enum(['consent_disabled', 'consent_unavailable']).optional(),
  })
  .strict();

export const EraseSubjectRequestSchema = z
  .object({
    subjectAccountId: z.string().trim().min(1).max(256),
  })
  .strict();

export const EraseSubjectOutputSchema = z
  .object({
    strippedRows: z.number().int().nonnegative(),
  })
  .strict();

export const RunEvaluationRequestSchema = z
  .object({
    idempotencyKey: IdempotencyKeySchema,
    capability: EvaluationCapabilitySchema,
    datasetVersion: z.string().trim().min(1).max(50).optional(),
    modelId: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const RunEvaluationOutputSchema = z
  .object({
    runId: z.string().min(1),
    capability: EvaluationCapabilitySchema,
    datasetId: z.string().min(1),
    datasetVersion: z.string().min(1),
    modelId: z.string().min(1),
    caseCount: z.number().int().nonnegative(),
    completedAt: z.string().min(1),
  })
  .strict();

export const IngestEvaluationScoresRequestSchema = z
  .object({
    idempotencyKey: IdempotencyKeySchema,
    capability: EvaluationCapabilitySchema,
    modelId: z.string().trim().min(1).max(100).optional(),
    notes: z.string().trim().max(2000).optional(),
    sheets: z.array(EvaluationScoreSheetSchema).min(1).max(2),
  })
  .strict();

export const EvaluationMetricRunOutputSchema = z
  .object({
    evaluationRunId: z.string().min(1),
    evaluationGroupId: z.string().min(1),
    capability: EvaluationCapabilitySchema,
    datasetVersion: z.string().min(1),
    metricName: z.string().min(1),
    caseCount: z.number().int().nonnegative(),
    passCount: z.number().int().nonnegative(),
    metricValue: z.number(),
    threshold: z.number(),
    status: z.enum(['pass', 'fail']),
    failingCaseIds: z.array(z.string().min(1)),
  })
  .strict();

export const IngestEvaluationScoresOutputSchema = z
  .object({
    evaluationGroupId: z.string().min(1),
    capability: EvaluationCapabilitySchema,
    status: z.enum(['pass', 'fail']),
    runs: z.array(EvaluationMetricRunOutputSchema).min(1),
    duplicate: z.boolean(),
  })
  .strict();

/**
 * Async evaluation job state stored in KVS under `evaluation:job:<jobId>`.
 * Specs: architecture.md (long work is dispatched through an async queue),
 *        NFR-025..NFR-027, issue #246.
 */
export const EvaluationJobStatusSchema = z.enum(['queued', 'running', 'complete', 'error']);

export const EvaluationJobResultSchema = z
  .object({
    runId: z.string().min(1),
    capability: EvaluationCapabilitySchema,
    datasetId: z.string().min(1),
    datasetVersion: z.string().min(1),
    modelId: z.string().min(1),
    caseCount: z.number().int().nonnegative(),
    completedAt: z.string().min(1),
    duplicate: z.boolean(),
  })
  .strict();

export const EvaluationJobErrorSchema = z
  .object({
    code: z.enum([
      'VALIDATION_ERROR',
      'FORBIDDEN',
      'NOT_FOUND',
      'CONFLICT',
      'RATE_LIMITED',
      'AUDIT_UNAVAILABLE',
      'DEPENDENCY_UNAVAILABLE',
      'INTERNAL_ERROR',
    ]),
    message: z.string().min(1),
    details: z
      .array(z.object({ path: z.string(), message: z.string() }).strict())
      .optional(),
  })
  .strict();

export const EvaluationJobStateSchema = z
  .object({
    jobId: z.string().min(1),
    status: EvaluationJobStatusSchema,
    createdAt: z.string().min(1).optional(),
    startedAt: z.string().min(1).optional(),
    updatedAt: z.string().min(1),
    runId: z.string().min(1).optional(),
    result: EvaluationJobResultSchema.optional(),
    error: EvaluationJobErrorSchema.optional(),
  })
  .strict();

export const EvaluationJobEventSchema = z
  .object({
    jobId: z.string().trim().min(1).max(160),
    input: RunEvaluationInputSchema,
  })
  .strict();

export const ArtifactRequestSchema = z.union([
  z
    .object({
      runId: z.string().trim().min(1).max(160),
    })
    .strict(),
  z
    .object({
      jobId: z.string().trim().min(1).max(160),
    })
    .strict(),
]);

export function evaluationJobStorageKey(jobId: string): string {
  return `evaluation:job:${jobId}`;
}

export type EvaluationJobStatus = z.infer<typeof EvaluationJobStatusSchema>;
export type EvaluationJobResult = z.infer<typeof EvaluationJobResultSchema>;
export type EvaluationJobError = z.infer<typeof EvaluationJobErrorSchema>;
export type EvaluationJobState = z.infer<typeof EvaluationJobStateSchema>;
export type EvaluationJobEvent = z.infer<typeof EvaluationJobEventSchema>;
export type ArtifactRequest = z.infer<typeof ArtifactRequestSchema>;

export type TrackEventRequest = z.infer<typeof TrackEventRequestSchema>;
export type TrackEventOutput = z.infer<typeof TrackEventOutputSchema>;
export type EraseSubjectRequest = z.infer<typeof EraseSubjectRequestSchema>;
export type EraseSubjectOutput = z.infer<typeof EraseSubjectOutputSchema>;
export type RunEvaluationRequest = z.infer<typeof RunEvaluationRequestSchema>;
export type RunEvaluationOutput = z.infer<typeof RunEvaluationOutputSchema>;
export type IngestEvaluationScoresRequest = z.infer<typeof IngestEvaluationScoresRequestSchema>;
export type IngestEvaluationScoresOutput = z.infer<typeof IngestEvaluationScoresOutputSchema>;
