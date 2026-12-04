import { z } from 'zod';

/**
 * Zod boundary schemas for the Notification Service.
 * Specs: FEAT-011, FEAT-012, schema.md (Notification, NotificationPreference), NFR-020.
 */

export const NotificationTypeSchema = z.enum([
  'disposition_reminder',
  'disposition_overdue',
  'certification_expiring',
  'certification_renewed',
  'approval_request',
  'approval_decision',
  'drift_detected',
  'scan_complete',
]);

export const NotificationChannelSchema = z.enum(['in_app', 'email']);

export const PreferenceChannelSchema = z.enum(['email', 'in_app', 'both']);

export const DeliveryStatusSchema = z.enum(['queued', 'delivered', 'failed']);

export const NotificationReferenceFields = {
  changeId: z.string().trim().min(1).max(100).optional(),
  artifactId: z.string().trim().min(1).max(100).optional(),
  certificationId: z.string().trim().min(1).max(100).optional(),
  packetId: z.string().trim().min(1).max(100).optional(),
  approvalId: z.string().trim().min(1).max(100).optional(),
} as const;

export const GetPreferenceInputSchema = z
  .object({
    cloudId: z.string().min(1),
    userId: z.string().min(1),
    correlationId: z.string().min(1),
  })
  .strict();

export const SavePreferenceInputSchema = z
  .object({
    cloudId: z.string().min(1),
    userId: z.string().min(1),
    correlationId: z.string().min(1),
    channel: PreferenceChannelSchema,
  })
  .strict();

export const ListNotificationsInputSchema = z
  .object({
    cloudId: z.string().min(1),
    recipientId: z.string().min(1),
    correlationId: z.string().min(1),
    unreadOnly: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

export const MarkReadInputSchema = z
  .object({
    cloudId: z.string().min(1),
    recipientId: z.string().min(1),
    correlationId: z.string().min(1),
    notificationIds: z.array(z.string().trim().min(1).max(100)).min(1).max(100),
  })
  .strict();

export const NotifyEventInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1),
    notificationType: NotificationTypeSchema,
    recipientIds: z.array(z.string().trim().min(1).max(128)).min(1).max(100),
    ...NotificationReferenceFields,
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasReference = Boolean(
      value.changeId ||
      value.artifactId ||
      value.certificationId ||
      value.packetId ||
      value.approvalId,
    );
    if (!hasReference) {
      ctx.addIssue({
        code: 'custom',
        path: ['changeId'],
        message:
          'A notification must reference a change, artifact, certification, packet, or approval.',
      });
    }
  });

export const RunScheduledChecksInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1),
  })
  .strict();

export const NotificationSchema = z
  .object({
    id: z.string(),
    recipientId: z.string(),
    notificationType: NotificationTypeSchema,
    channel: NotificationChannelSchema,
    changeId: z.string().optional(),
    artifactId: z.string().optional(),
    certificationId: z.string().optional(),
    packetId: z.string().optional(),
    approvalId: z.string().optional(),
    deduplicationKey: z.string(),
    deliveryStatus: DeliveryStatusSchema,
    attemptCount: z.number().int().min(0),
    lastAttemptAt: z.string().optional(),
    nextRetryAt: z.string().optional(),
    failureReason: z.string().optional(),
    readAt: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();

export const NotificationPreferenceSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    channel: PreferenceChannelSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();

export const ServiceLogFieldsSchema = z
  .object({
    correlationId: z.string().min(1),
    cloudId: z.string().min(1),
    service: z.literal('notification'),
    operation: z.enum([
      'getPreference',
      'savePreference',
      'listNotifications',
      'markRead',
      'notifyEvent',
      'runScheduledChecks',
      'retryEmail',
    ]),
    outcome: z.enum(['success', 'error']),
    errorCode: z
      .enum([
        'VALIDATION_ERROR',
        'FORBIDDEN',
        'NOT_FOUND',
        'CONFLICT',
        'DEPENDENCY_UNAVAILABLE',
        'INTERNAL_ERROR',
      ])
      .optional(),
    count: z.number().int().min(0).optional(),
    durationMs: z.number().int().min(0).optional(),
  })
  .strict();
