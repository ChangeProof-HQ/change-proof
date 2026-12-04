import { z } from 'zod';
import {
  ListNotificationsInputSchema,
  MarkReadInputSchema,
  NotificationPreferenceSchema,
  NotificationSchema,
  SavePreferenceInputSchema,
} from '../../services/notification';
import { IdempotencyKeySchema } from '../lib/idempotency';

/**
 * Zod request and response schemas for the Notifications capability.
 * Requests never accept cloudId or accountId: identity and tenant come from the
 * Forge invocation context (NFR-016, NFR-017, NFR-024).
 * Specs: FEAT-012.
 */

const ContextFields = {
  cloudId: true,
  recipientId: true,
  correlationId: true,
} as const;

const Idempotency = { idempotencyKey: IdempotencyKeySchema.optional() } as const;

export const GetNotificationPreferenceRequestSchema = z.object({}).strict();

export const SaveNotificationPreferenceRequestSchema = SavePreferenceInputSchema.omit({
  cloudId: true,
  userId: true,
  correlationId: true,
})
  .extend(Idempotency)
  .strict();

export const ListNotificationsRequestSchema = ListNotificationsInputSchema.omit(ContextFields)
  .extend({
    unreadOnly: z.boolean().optional(),
  })
  .strict();

export const MarkNotificationsReadRequestSchema = MarkReadInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();

export const NotificationPreferenceOutputSchema = NotificationPreferenceSchema;

export const NotificationOutputSchema = NotificationSchema;

export const ListNotificationsOutputSchema = z
  .object({
    items: z.array(NotificationOutputSchema),
    total: z.number().int().min(0),
    unreadCount: z.number().int().min(0),
    limit: z.number().int().min(1),
    offset: z.number().int().min(0),
  })
  .strict();

export const MarkNotificationsReadOutputSchema = z
  .object({
    updated: z.number().int().min(0),
  })
  .strict();

export type NotificationOutput = z.infer<typeof NotificationOutputSchema>;
