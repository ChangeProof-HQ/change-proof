import { z } from 'zod';
import {
  ApprovalDecisionSchema,
  ApprovalRoleSchema,
} from '../../components/dialogs/approval-form-model';
import {
  AccessStatusSchema,
  ArtifactDispositionSchema,
  ArtifactRelationshipSchema,
  ArtifactTypeSchema,
  CoverageGapSchema,
  CoverageSummarySchema,
  RiskLevelSchema,
} from '../change-workspace/changeWorkspaceSchema';
import {
  ChangeDispositionSchema,
  ChangeStatusSchema,
  ChangeTypeSchema,
} from '../impact-workspace/impactWorkspaceSchema';

/**
 * Zod boundary schemas for CCB Packet (FEAT-004, FEAT-005, 03-ccb-packet.md, NFR-034).
 */
export const PacketStatusSchema = z.enum(['draft', 'issued', 'superseded']);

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
