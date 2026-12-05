import { z } from 'zod';
import {
  AccessStatusContextSchema,
  AccessStatusSchema,
  AccessStatusSourceSchema,
} from '../change-impact';

/**
 * Zod boundary schemas for `src/services/approval-audit/`.
 * Specs: FEAT-005, schema.md (ApprovalRecord, AuditEvent), NFR-020, NFR-021, NFR-024, NFR-034.
 */

export const ApprovalRoleSchema = z.enum([
  'change_owner',
  'quality',
  'manufacturing',
  'engineering',
  'manufacturing_engineering',
  'supplier_quality',
  'document_control',
  'plant_operations',
  'compliance',
]);

export const ApprovalDecisionSchema = z.enum(['approved', 'rejected', 'abstained']);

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

export const ApprovalRecordSchema = z.object({
  id: z.string().min(1),
  changeId: z.string().min(1),
  packetId: z.string().min(1).optional(),
  approverId: z.string().min(1),
  role: ApprovalRoleSchema,
  decision: ApprovalDecisionSchema,
  comment: z.string().max(2000).optional(),
  decidedAt: z.string().datetime({ offset: true }),
  packetVersion: z.number().int().min(1),
  createdAt: z.string().datetime({ offset: true }),
});

export const AuditEventSchema = z.object({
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
  occurredAt: z.string().datetime({ offset: true }),
});

export const RecordApprovalInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    actorId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).max(100),
    changeId: z.string().trim().min(1),
    packetId: z.string().trim().min(1).optional(),
    packetVersion: z.number().int().min(1).optional(),
    role: ApprovalRoleSchema,
    decision: ApprovalDecisionSchema,
    comment: z.string().trim().max(2000).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.decision === 'rejected' && (!val.comment || val.comment.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['comment'],
        message: 'A rejection reason is required.',
      });
    }
  });

export const ListApprovalsInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).max(100),
    changeId: z.string().trim().min(1),
    packetId: z.string().trim().min(1).optional(),
    packetVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const MutateApprovalAttemptInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    actorId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).max(100),
    approvalId: z.string().trim().min(1),
    reason: z.string().trim().max(2000).optional(),
  })
  .strict();

export const AppendAuditEventInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    actorId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).max(100),
    changeId: z.string().trim().min(1).optional(),
    action: AuditActionSchema,
    targetType: AuditTargetTypeSchema,
    targetId: z.string().trim().min(1),
    beforeValue: z.string().max(5000).optional(),
    afterValue: z.string().max(5000).optional(),
    reason: z.string().trim().max(2000).optional(),
    occurredAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const RecordAccessStatusTransitionInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    actorId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).max(100),
    changeId: z.string().trim().min(1),
    artifactId: z.string().trim().min(1),
    artifactRef: z.string().trim().min(1).max(2048),
    previousAccessStatus: AccessStatusSchema,
    newAccessStatus: AccessStatusSchema,
    source: AccessStatusSourceSchema,
    context: AccessStatusContextSchema,
  })
  .strict();

export const ListAuditEventsInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).max(100),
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

export const ExportAuditCsvInputSchema = z
  .object({
    cloudId: z.string().trim().min(1),
    actorId: z.string().trim().min(1),
    correlationId: z.string().trim().min(1).max(100),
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

export const ServiceLogFieldsSchema = z
  .object({
    correlationId: z.string().min(1),
    cloudId: z.string().min(1),
    service: z.literal('approval-audit'),
    operation: z.enum([
      'recordApproval',
      'listApprovals',
      'attemptEditApproval',
      'attemptDeleteApproval',
      'appendAuditEvent',
      'recordAccessStatusTransition',
      'listAuditEvents',
      'exportAuditCsv',
    ]),
    outcome: z.enum(['success', 'error']),
    errorCode: z
      .enum([
        'VALIDATION_ERROR',
        'FORBIDDEN',
        'NOT_FOUND',
        'CONFLICT',
        'AUDIT_UNAVAILABLE',
        'DEPENDENCY_UNAVAILABLE',
        'INTERNAL_ERROR',
      ])
      .optional(),
    count: z.number().int().min(0).optional(),
    durationMs: z.number().min(0).optional(),
  })
  .strict();
