import { z } from 'zod';

/**
 * Zod boundary schemas for Audit Trail (FEAT-005, 05-audit-trail.md, NFR-033, NFR-034).
 */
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
  'access_status_changed',
]);

export const AuditTargetTypeSchema = z.enum([
  'change',
  'artifact',
  'gap',
  'packet',
  'config',
  'certification',
]);

export const AuditEventViewSchema = z
  .object({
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
    occurredAt: z.string(),
    redacted: z.boolean(),
  })
  .transform((evt) => {
    // NFR-034: strip before/after/reason from redacted events at the UI boundary.
    if (evt.redacted) {
      const sanitized = { ...evt };
      delete sanitized.beforeValue;
      delete sanitized.afterValue;
      delete sanitized.reason;
      return sanitized;
    }
    return evt;
  });

export const ListAuditEventsResponseSchema = z.object({
  items: z.array(AuditEventViewSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const ExportAuditCsvResponseSchema = z.object({
  csv: z.string(),
  filename: z.string().min(1),
  rowCount: z.number().int().min(0),
  auditEventId: z.string().min(1),
});

export type AuditAction = z.infer<typeof AuditActionSchema>;
export type AuditTargetType = z.infer<typeof AuditTargetTypeSchema>;
export type AuditEventView = z.infer<typeof AuditEventViewSchema>;
export type ListAuditEventsResponse = z.infer<typeof ListAuditEventsResponseSchema>;
export type ExportAuditCsvResponse = z.infer<typeof ExportAuditCsvResponseSchema>;
