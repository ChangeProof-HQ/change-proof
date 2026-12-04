import { z } from 'zod';

/**
 * Boundary schemas for the notification feed and channel preference (FEAT-012).
 *
 * Request payloads never carry an account or tenant: the resolver derives the recipient from
 * the Forge invocation context (NFR-016, NFR-017). Responses are parsed here before a screen
 * can render them, mirroring the resolver's own Zod outputs.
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

export const PreferenceChannelSchema = z.enum(['in_app', 'email', 'both']);

export const DeliveryStatusSchema = z.enum(['queued', 'delivered', 'failed']);

export const NotificationItemSchema = z.object({
  id: z.string().min(1),
  recipientId: z.string().min(1),
  notificationType: NotificationTypeSchema,
  channel: NotificationChannelSchema,
  changeId: z.string().min(1).optional(),
  artifactId: z.string().min(1).optional(),
  certificationId: z.string().min(1).optional(),
  packetId: z.string().min(1).optional(),
  approvalId: z.string().min(1).optional(),
  deduplicationKey: z.string().min(1),
  deliveryStatus: DeliveryStatusSchema,
  attemptCount: z.number().int().min(0),
  lastAttemptAt: z.string().optional(),
  nextRetryAt: z.string().optional(),
  failureReason: z.string().optional(),
  readAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type NotificationItem = z.infer<typeof NotificationItemSchema>;
export type NotificationType = z.infer<typeof NotificationTypeSchema>;
export type NotificationChannel = z.infer<typeof NotificationChannelSchema>;
export type PreferenceChannel = z.infer<typeof PreferenceChannelSchema>;

export const ListNotificationsResponseSchema = z.object({
  items: z.array(NotificationItemSchema),
  total: z.number().int().min(0),
  unreadCount: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export type ListNotificationsResponse = z.infer<typeof ListNotificationsResponseSchema>;

export const MarkNotificationsReadResponseSchema = z.object({
  updated: z.number().int().min(0),
});

export type MarkNotificationsReadResponse = z.infer<typeof MarkNotificationsReadResponseSchema>;

export const NotificationPreferenceSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  channel: PreferenceChannelSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type NotificationPreference = z.infer<typeof NotificationPreferenceSchema>;

export const ListNotificationsParamsSchema = z
  .object({
    unreadOnly: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict();

export const MarkNotificationsReadInputSchema = z
  .object({
    notificationIds: z.array(z.string().min(1)).min(1).max(100),
    idempotencyKey: z.string().min(1).max(200).optional(),
  })
  .strict();

export const SaveNotificationPreferenceInputSchema = z
  .object({
    channel: PreferenceChannelSchema,
    idempotencyKey: z.string().min(1).max(200).optional(),
  })
  .strict();
