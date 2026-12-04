import { invokeBridge } from '../../api/bridge';
import {
  ListNotificationsParamsSchema,
  ListNotificationsResponseSchema,
  MarkNotificationsReadInputSchema,
  MarkNotificationsReadResponseSchema,
  NotificationPreferenceSchema,
  SaveNotificationPreferenceInputSchema,
  type ListNotificationsResponse,
  type MarkNotificationsReadResponse,
  type NotificationPreference,
  type PreferenceChannel,
} from './notification-schemas';

/**
 * Typed resolver endpoints for the in-app notification feed and the recipient's channel
 * preference (FEAT-012). Calls go through `api/bridge.ts`, the single door to the Forge
 * platform, and every response is parsed with its Zod schema before use (Discipline 5).
 *
 * The recipient is never part of the payload; the resolver sources it from the Forge context.
 */
export interface NotificationApiClient {
  listNotifications: (params?: {
    unreadOnly?: boolean;
    limit?: number;
    offset?: number;
  }) => Promise<ListNotificationsResponse>;
  markNotificationsRead: (input: {
    notificationIds: string[];
    idempotencyKey?: string;
  }) => Promise<MarkNotificationsReadResponse>;
  getNotificationPreference: () => Promise<NotificationPreference>;
  saveNotificationPreference: (input: {
    channel: PreferenceChannel;
    idempotencyKey?: string;
  }) => Promise<NotificationPreference>;
}

/** Default Forge bridge implementation; every response is validated before it reaches a screen. */
export function createBridgeNotificationClient(): NotificationApiClient {
  return {
    async listNotifications(params = {}): Promise<ListNotificationsResponse> {
      const validated = ListNotificationsParamsSchema.parse(params);
      const raw = await invokeBridge<unknown>('listNotifications', validated);
      return ListNotificationsResponseSchema.parse(raw);
    },
    async markNotificationsRead(input): Promise<MarkNotificationsReadResponse> {
      const validated = MarkNotificationsReadInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('markNotificationsRead', validated);
      return MarkNotificationsReadResponseSchema.parse(raw);
    },
    async getNotificationPreference(): Promise<NotificationPreference> {
      const raw = await invokeBridge<unknown>('getNotificationPreference', {});
      return NotificationPreferenceSchema.parse(raw);
    },
    async saveNotificationPreference(input): Promise<NotificationPreference> {
      const validated = SaveNotificationPreferenceInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('saveNotificationPreference', validated);
      return NotificationPreferenceSchema.parse(raw);
    },
  };
}
