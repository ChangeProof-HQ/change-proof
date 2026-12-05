import { z } from 'zod';
import {
  EvaluationCapabilitySchema,
  EvaluationReviewerRoleSchema,
  ProductEventSchema,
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

export const HumanScoreInputSchema = z
  .object({
    caseId: z.string().trim().min(1).max(128),
    reviewerRole: EvaluationReviewerRoleSchema,
    score: z.number().min(0).max(1),
    notes: z.string().trim().max(1000).optional(),
    reviewedAt: z.string().datetime({ offset: true }).optional(),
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
    datasetVersion: z.string().trim().min(1).max(50),
    rubricRevision: z.string().trim().min(1).max(100),
    modelId: z.string().trim().min(1).max(100).optional(),
    notes: z.string().trim().max(2000).optional(),
    scores: z.array(HumanScoreInputSchema).min(1).max(1000),
  })
  .strict();

export const IngestEvaluationScoresOutputSchema = z
  .object({
    evaluationRunId: z.string().min(1),
    capability: EvaluationCapabilitySchema,
    datasetVersion: z.string().min(1),
    caseCount: z.number().int().nonnegative(),
    passCount: z.number().int().nonnegative(),
    metricName: z.string().min(1),
    metricValue: z.number(),
    threshold: z.number(),
    status: z.enum(['pass', 'fail']),
  })
  .strict();

export type TrackEventRequest = z.infer<typeof TrackEventRequestSchema>;
export type TrackEventOutput = z.infer<typeof TrackEventOutputSchema>;
export type EraseSubjectRequest = z.infer<typeof EraseSubjectRequestSchema>;
export type EraseSubjectOutput = z.infer<typeof EraseSubjectOutputSchema>;
export type RunEvaluationRequest = z.infer<typeof RunEvaluationRequestSchema>;
export type RunEvaluationOutput = z.infer<typeof RunEvaluationOutputSchema>;
export type IngestEvaluationScoresRequest = z.infer<typeof IngestEvaluationScoresRequestSchema>;
export type IngestEvaluationScoresOutput = z.infer<typeof IngestEvaluationScoresOutputSchema>;
