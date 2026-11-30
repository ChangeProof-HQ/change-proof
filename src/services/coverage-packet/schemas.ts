/**
 * Zod boundary schemas for the Coverage and Packet Service (`FEAT-003`, `schema.md`).
 */

import { z } from 'zod';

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
  resolvedAt: z.string().datetime().optional(),
  resolutionNote: z.string().max(2000).optional(),
  createdAt: z.string().datetime(),
});

export const CalculateCoverageInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    accountId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).optional(),
    changeId: z.string().trim().min(1),
    runId: z.string().trim().min(1).optional(),
  })
  .strict();

export const GetCoverageSummaryInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).optional(),
    changeId: z.string().trim().min(1),
  })
  .strict();

export const ListCoverageGapsInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).optional(),
    changeId: z.string().trim().min(1),
    status: CoverageGapStatusSchema.optional(),
    gapType: CoverageGapTypeSchema.optional(),
    severity: CoverageGapSeveritySchema.optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict();

export const ResolveCoverageGapInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    accountId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).optional(),
    changeId: z.string().trim().min(1),
    gapId: z.string().trim().min(1),
    action: GapResolutionActionSchema,
    resolutionNote: z.string().trim().min(1, 'A resolution note is required.').max(2000),
  })
  .strict();

export const ServiceLogFieldsSchema = z
  .object({
    correlationId: z.string().min(1),
    cloudId: z.string().min(1),
    service: z.literal('coverage-packet'),
    operation: z.enum([
      'calculateCoverageForChange',
      'getCoverageSummary',
      'listCoverageGaps',
      'resolveCoverageGap',
    ]),
    outcome: z.enum(['success', 'error']),
    errorCode: z
      .enum([
        'VALIDATION_ERROR',
        'FORBIDDEN',
        'NOT_FOUND',
        'CONFLICT',
        'RATE_LIMITED',
        'DEPENDENCY_UNAVAILABLE',
        'INTERNAL_ERROR',
      ])
      .optional(),
    count: z.number().int().nonnegative().optional(),
    durationMs: z.number().nonnegative().optional(),
  })
  .strict();
