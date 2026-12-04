import { z } from 'zod';
import {
  AccessStatusSchema,
  ArtifactDispositionSchema,
  ArtifactRelationshipSchema,
  ArtifactTypeSchema,
  ChangeDispositionSchema,
  ChangeStatusSchema,
  ChangeTypeSchema,
  CoverageStatusSchema,
  RiskLevelSchema,
} from '../../services/change-impact';
import {
  CoverageGapSeveritySchema,
  CoverageGapStatusSchema,
  CoverageGapTypeSchema,
  GapResolutionActionSchema,
  PacketSchema,
  PacketStatusSchema,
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

export const PacketOutputSchema = PacketSchema;

export const PacketPartSummaryOutputSchema = z.object({
  id: z.string().min(1),
  partNumber: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(['present', 'missing', 'not_applicable']),
});

export const PacketArtifactItemOutputSchema = z.object({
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
});

export const PacketEvidenceLinkOutputSchema = z.object({
  artifactId: z.string().min(1),
  artifactRef: z.string().min(1),
  url: z.string().min(1),
  label: z.string().min(1),
});

export const PacketUnreadableArtifactOutputSchema = z.object({
  id: z.string().min(1),
  artifactType: ArtifactTypeSchema,
  artifactRef: z.string().min(1),
  accessStatus: AccessStatusSchema,
  reason: z.string().min(1),
});

export const PacketCoverageStatementOutputSchema = z.object({
  headline: z.string().min(1),
  checkedSummary: z.string().min(1),
  notCheckedSummary: z.string().min(1),
  unreadableSummary: z.string().min(1),
  unreadableArtifacts: z.array(PacketUnreadableArtifactOutputSchema),
  gaps: z.array(CoverageGapOutputSchema),
  lines: z.array(z.string()),
});

export const PacketDocumentOutputSchema = z.object({
  packet: PacketOutputSchema,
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
  part: PacketPartSummaryOutputSchema,
  coverageSummary: CoverageSummaryOutputSchema,
  coverageStatement: PacketCoverageStatementOutputSchema,
  isConditional: z.boolean(),
  conditionalReasons: z.array(z.string()),
  isRetrospective: z.boolean(),
  retrospectiveWarning: z.string().optional(),
  isSuperseded: z.boolean(),
  supersededReasons: z.array(z.string()),
  isStale: z.boolean(),
  staleReasons: z.array(z.string()),
  artifactSummary: z.array(PacketArtifactItemOutputSchema),
  totalArtifactCount: z.number().int().min(0),
  registerTruncated: z.boolean(),
  registerCsv: z.string().optional(),
  evidenceLinks: z.array(PacketEvidenceLinkOutputSchema),
  confluenceStatus: z.enum(['not_configured', 'published', 'queued']),
});

export const GeneratePacketRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();

export const GetPacketRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    packetId: z.string().trim().min(1).optional(),
    version: z.number().int().min(1).optional(),
  })
  .strict();

export const ListPacketsRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
  })
  .strict();

export const ListPacketsOutputSchema = z.object({
  items: z.array(PacketOutputSchema),
});

export const IssuePacketRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    packetId: z.string().trim().min(1).optional(),
    requiredRoles: z
      .array(
        z.object({
          role: z.string().trim().min(1),
          required: z.boolean(),
          assigneeId: z.string().trim().min(1).optional(),
        }),
      )
      .optional(),
    approvalDueAt: z.string().datetime().optional(),
    staleOverrideReason: z.string().trim().min(10).max(2000).optional(),
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();

export const ExportPacketPdfRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    packetId: z.string().trim().min(1).optional(),
    version: z.number().int().min(1).optional(),
  })
  .strict();

export const ExportPacketPdfOutputSchema = z.object({
  packetId: z.string().min(1),
  version: z.number().int().min(1),
  fileName: z.string().min(1),
  mimeType: z.literal('application/pdf'),
  contentBase64: z.string().min(1),
  byteLength: z.number().int().positive(),
  linkCount: z.number().int().min(0),
  registerCsv: z.string().optional(),
});

export type CoverageGapOutput = z.infer<typeof CoverageGapOutputSchema>;
export type CoverageSummaryOutput = z.infer<typeof CoverageSummaryOutputSchema>;
export type CalculateCoverageOutput = z.infer<typeof CalculateCoverageOutputSchema>;
export type ListCoverageGapsOutput = z.infer<typeof ListCoverageGapsOutputSchema>;
export type ResolveCoverageGapOutput = z.infer<typeof ResolveCoverageGapOutputSchema>;
export type PacketDocumentOutput = z.infer<typeof PacketDocumentOutputSchema>;
export type ListPacketsOutput = z.infer<typeof ListPacketsOutputSchema>;
export type ExportPacketPdfOutput = z.infer<typeof ExportPacketPdfOutputSchema>;
export { PacketStatusSchema };
