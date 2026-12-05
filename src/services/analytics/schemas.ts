import { z } from 'zod';
import { ProductEventSchema } from './catalog';

/**
 * Boundary schemas for the Analytics and Evaluation Service.
 * Specs: architecture.md (Product Events), NFR-033.
 */

const IsoTimestampSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/,
    'Expected an ISO-8601 UTC timestamp.',
  );

export const ProductEventPlatformSchema = z.enum(['jira', 'confluence']);

export const EvaluationCapabilitySchema = z.enum([
  'assessment_drafting',
  'agent_qa',
  'gap_explanation',
]);

export const EvaluationReviewerRoleSchema = z.enum(['manufacturing_engineer', 'quality_manager']);

export const HumanScoreEntrySchema = z
  .object({
    caseId: z.string().trim().min(1).max(128),
    reviewerRole: EvaluationReviewerRoleSchema,
    score: z.number().min(0).max(1),
    notes: z.string().trim().max(1000).optional(),
    reviewedAt: IsoTimestampSchema.optional(),
  })
  .strict();

export const RunEvaluationInputSchema = z
  .object({
    cloudId: z.string().trim().min(1).max(128),
    accountId: z.string().trim().min(1).max(256),
    correlationId: z.string().trim().min(1).max(128).optional(),
    capability: EvaluationCapabilitySchema,
    datasetVersion: z.string().trim().min(1).max(50).optional(),
    modelId: z.string().trim().min(1).max(100).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const IngestEvaluationScoresInputSchema = z
  .object({
    cloudId: z.string().trim().min(1).max(128),
    accountId: z.string().trim().min(1).max(256),
    correlationId: z.string().trim().min(1).max(128).optional(),
    capability: EvaluationCapabilitySchema,
    datasetVersion: z.string().trim().min(1).max(50),
    rubricRevision: z.string().trim().min(1).max(100),
    modelId: z.string().trim().min(1).max(100).optional(),
    notes: z.string().trim().max(2000).optional(),
    scores: z.array(HumanScoreEntrySchema).min(1).max(1000),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const EmitProductEventInputSchema = z
  .object({
    cloudId: z.string().trim().min(1).max(128),
    correlationId: z.string().trim().min(1).max(128).optional(),
    /** Atlassian account id. Absent or `system` for scheduled and service actions. */
    actorId: z.string().trim().min(1).max(256).nullable().optional(),
    eventId: z.string().trim().min(1).max(160).optional(),
    occurredAt: IsoTimestampSchema.optional(),
    platform: ProductEventPlatformSchema.optional(),
    appVersion: z.string().trim().min(1).max(64).optional(),
    locale: z.string().trim().min(1).max(32).optional(),
    event: ProductEventSchema,
  })
  .strict();

export const RunRetentionInputSchema = z
  .object({
    cloudId: z.string().trim().min(1).max(128).optional(),
  })
  .strict()
  .optional();

export const EraseSubjectInputSchema = z
  .object({
    cloudId: z.string().trim().min(1).max(128),
    accountId: z.string().trim().min(1).max(256),
    correlationId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const ServiceLogFieldsSchema = z
  .object({
    correlationId: z.string().min(1).max(128).optional(),
    cloudId: z.string().min(1).max(128).optional(),
    service: z.literal('analytics'),
    operation: z.enum([
      'emit',
      'runRetention',
      'eraseSubject',
      'runEvaluation',
      'ingestEvaluationScores',
    ]),
    outcome: z.enum(['success', 'error', 'dropped']),
    errorCode: z
      .enum([
        'VALIDATION_ERROR',
        'FORBIDDEN',
        'NOT_FOUND',
        'CONFLICT',
        'RATE_LIMITED',
        'AUDIT_UNAVAILABLE',
        'DEPENDENCY_UNAVAILABLE',
        'INTERNAL_ERROR',
      ])
      .optional(),
    count: z.number().int().nonnegative().optional(),
    durationMs: z.number().int().nonnegative().optional(),
  })
  .strict();

export type EmitProductEventInput = z.infer<typeof EmitProductEventInputSchema>;
export type ServiceLogFields = z.infer<typeof ServiceLogFieldsSchema>;
export type RunEvaluationInput = z.infer<typeof RunEvaluationInputSchema>;
export type IngestEvaluationScoresInput = z.infer<typeof IngestEvaluationScoresInputSchema>;
export type HumanScoreEntryInput = z.infer<typeof HumanScoreEntrySchema>;
