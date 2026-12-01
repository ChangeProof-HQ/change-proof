import { z } from 'zod';
import {
  ApprovalDecisionSchema,
  ApprovalRecordSchema,
  ApprovalRoleSchema,
  AuditActionSchema,
  AuditEventSchema,
  AuditTargetTypeSchema,
} from '../../services/approval-audit';
import { IdempotencyKeySchema } from '../lib/idempotency';

/**
 * Zod input and output schemas for `src/resolvers/audit/`.
 * Every input schema is `.strict()` to reject unknown or spoofed identity fields (NFR-017, NFR-020).
 */

export const ApprovalRecordViewOutputSchema = ApprovalRecordSchema.extend({
  isFormerApprover: z.boolean(),
});

export const RecordApprovalRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    packetId: z.string().trim().min(1).optional(),
    packetVersion: z.number().int().min(1).optional(),
    role: ApprovalRoleSchema,
    decision: ApprovalDecisionSchema,
    comment: z.string().trim().max(2000).optional(),
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict();

export const RecordApprovalOutputSchema = z.object({
  approval: ApprovalRecordSchema,
  deduplicated: z.boolean(),
  changeStatusUpdated: z.boolean(),
  auditEventId: z.string().min(1).nullable(),
});

export const ListApprovalsRequestSchema = z
  .object({
    changeId: z.string().trim().min(1),
    packetId: z.string().trim().min(1).optional(),
    packetVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const ListApprovalsOutputSchema = z.object({
  items: z.array(ApprovalRecordViewOutputSchema),
  total: z.number().int().min(0),
});

export const MutateApprovalAttemptRequestSchema = z
  .object({
    approvalId: z.string().trim().min(1),
    reason: z.string().trim().max(2000).optional(),
  })
  .strict();

export const AuditEventViewOutputSchema = AuditEventSchema.extend({
  redacted: z.boolean(),
});

export const ListAuditEventsRequestSchema = z
  .object({
    changeId: z.string().trim().min(1).optional(),
    actorId: z.string().trim().min(1).optional(),
    action: AuditActionSchema.optional(),
    targetType: AuditTargetTypeSchema.optional(),
    targetId: z.string().trim().min(1).optional(),
    fromOccurredAt: z.string().datetime({ offset: true }).optional(),
    toOccurredAt: z.string().datetime({ offset: true }).optional(),
    search: z.string().trim().max(200).optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict();

export const ListAuditEventsOutputSchema = z.object({
  items: z.array(AuditEventViewOutputSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const ExportAuditCsvRequestSchema = z
  .object({
    changeId: z.string().trim().min(1).optional(),
    actorFilter: z.string().trim().min(1).optional(),
    action: AuditActionSchema.optional(),
    targetType: AuditTargetTypeSchema.optional(),
    targetId: z.string().trim().min(1).optional(),
    fromOccurredAt: z.string().datetime({ offset: true }).optional(),
    toOccurredAt: z.string().datetime({ offset: true }).optional(),
    search: z.string().trim().max(200).optional(),
  })
  .strict();

export const ExportAuditCsvOutputSchema = z.object({
  csv: z.string(),
  filename: z.string().min(1),
  rowCount: z.number().int().min(0),
  auditEventId: z.string().min(1),
});

export type RecordApprovalOutput = z.infer<typeof RecordApprovalOutputSchema>;
export type ListApprovalsOutput = z.infer<typeof ListApprovalsOutputSchema>;
export type ListAuditEventsOutput = z.infer<typeof ListAuditEventsOutputSchema>;
export type ExportAuditCsvOutput = z.infer<typeof ExportAuditCsvOutputSchema>;
