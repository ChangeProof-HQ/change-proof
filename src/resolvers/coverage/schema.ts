import { z } from 'zod';
import { CoverageStatusSchema } from '../../services/change-impact';
import {
  CoverageGapSeveritySchema,
  CoverageGapStatusSchema,
  CoverageGapTypeSchema,
  GapResolutionActionSchema,
} from '../../services/coverage-packet';
import { IdempotencyKeySchema } from '../lib/idempotency';

/**
 * Zod input and output schemas for `src/resolvers/coverage/`.
 * Every input schema is `.strict()` to reject unknown or spoofed identity fields (NFR-017, NFR-020).
 */

export const CoverageGapOutputSchema = z.object({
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

export const CoverageSummaryOutputSchema = z.object({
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
  coverageStatus: CoverageStatusSchema,
  packetBlocked: z.boolean(),
  allNotAffectedWarning: z.boolean(),
  certificateExpiryEvaluation: z.enum(['evaluated', 'not_evaluated']),
  isPartialCoverage: z.boolean(),
  gaps: z.array(CoverageGapOutputSchema),
  statementLines: z.array(z.string()),
});

export const GetCoverageSummaryRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
  })
  .strict();

export const CalculateCoverageRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    runId: z.string().trim().min(1).optional(),
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();

export const CalculateCoverageOutputSchema = z.object({
  runId: z.string().min(1),
  summary: CoverageSummaryOutputSchema,
});

export const ListCoverageGapsRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    status: CoverageGapStatusSchema.optional(),
    gapType: CoverageGapTypeSchema.optional(),
    severity: CoverageGapSeveritySchema.optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict();

export const ListCoverageGapsOutputSchema = z.object({
  items: z.array(CoverageGapOutputSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const ResolveCoverageGapRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    gapId: z.string().trim().min(1),
    action: GapResolutionActionSchema,
    resolutionNote: z.string().trim().min(1, 'A resolution note is required.').max(2000),
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();

export const ResolveCoverageGapOutputSchema = z.object({
  gap: CoverageGapOutputSchema,
  summary: CoverageSummaryOutputSchema,
});

export type CoverageGapOutput = z.infer<typeof CoverageGapOutputSchema>;
export type CoverageSummaryOutput = z.infer<typeof CoverageSummaryOutputSchema>;
export type CalculateCoverageOutput = z.infer<typeof CalculateCoverageOutputSchema>;
export type ListCoverageGapsOutput = z.infer<typeof ListCoverageGapsOutputSchema>;
export type ResolveCoverageGapOutput = z.infer<typeof ResolveCoverageGapOutputSchema>;
