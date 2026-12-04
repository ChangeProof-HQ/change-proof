// @vitest-environment node
/**
 * Unit tests for Notification resolvers.
 * Specs: FEAT-012, NFR-016, NFR-017, NFR-024.
 */
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import type { NotificationService } from '../../services/notification';
import { createInMemoryIdempotencyStore } from '../lib/idempotency';
import { createNotificationResolvers } from './resolver';

const CONTEXT = {
  accountId: 'user-1',
  cloudId: 'cloud-1',
  correlationId: 'corr-1',
  extension: { type: 'jira:globalPage' },
};

function createService(overrides: Partial<NotificationService> = {}): NotificationService {
  return {
    async getPreference() {
      return {
        ok: true,
        value: {
          id: 'pref-1',
          userId: 'user-1',
          channel: 'in_app',
          createdAt: '2026-12-04T09:00:00.000Z',
          updatedAt: '2026-12-04T09:00:00.000Z',
        },
      };
    },
    async savePreference(input) {
      const value = input as { channel: 'email' | 'in_app' | 'both' };
      return {
        ok: true,
        value: {
          id: 'pref-1',
          userId: 'user-1',
          channel: value.channel,
          createdAt: '2026-12-04T09:00:00.000Z',
          updatedAt: '2026-12-04T09:00:00.000Z',
        },
      };
    },
    async listNotifications() {
      return {
        ok: true,
        value: { items: [], total: 0, unreadCount: 0, limit: 25, offset: 0 },
      };
    },
    async markRead() {
      return { ok: true, value: { updated: 1 } };
    },
    async notifyEvent() {
      return { ok: true, value: { created: [], suppressed: 0, escalatedRecipients: [] } };
    },
    async runScheduledChecks() {
      return {
        ok: true,
        value: { notificationsCreated: 0, suppressed: 0, retriesAttempted: 0, retriesFailed: 0 },
      };
    },
    ...overrides,
  };
}

function createResolvers(service: NotificationService = createService()) {
  return createNotificationResolvers({
    notificationService: service,
    auth: {
      async canUseNotifications() {
        return true;
      },
    },
    idempotencyStore: createInMemoryIdempotencyStore(),
  });
}

describe('Notification resolvers (FEAT-012, NFR-016, NFR-017)', () => {
  it('loads the preference for the authenticated context user', async () => {
    const resolvers = createResolvers();
    const result = await resolvers.getNotificationPreference({
      context: CONTEXT,
      payload: {},
    });
    expect(result.userId).toBe('user-1');
    expect(result.channel).toBe('in_app');
  });

  it('rejects a client-supplied account identity', async () => {
    const resolvers = createResolvers();
    await expect(
      resolvers.getNotificationPreference({
        context: CONTEXT,
        payload: { accountId: 'attacker' },
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('saves the context user preference and replays an idempotent request', async () => {
    const calls: unknown[] = [];
    const service = createService({
      async savePreference(input) {
        calls.push(input);
        return {
          ok: true,
          value: {
            id: 'pref-1',
            userId: 'user-1',
            channel: 'email',
            createdAt: '2026-12-04T09:00:00.000Z',
            updatedAt: '2026-12-04T09:00:00.000Z',
          },
        };
      },
    });
    const resolvers = createResolvers(service);
    const payload = { channel: 'email', idempotencyKey: 'pref-key-1' };
    const first = await resolvers.saveNotificationPreference({ context: CONTEXT, payload });
    const second = await resolvers.saveNotificationPreference({ context: CONTEXT, payload });
    expect(first).toEqual(second);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ cloudId: 'cloud-1', userId: 'user-1', channel: 'email' });
  });

  it('lists only the context user feed with the parsed pagination', async () => {
    let received: unknown;
    const service = createService({
      async listNotifications(input) {
        received = input;
        return {
          ok: true,
          value: { items: [], total: 0, unreadCount: 0, limit: 10, offset: 20 },
        };
      },
    });
    const resolvers = createResolvers(service);
    await resolvers.listNotifications({
      context: CONTEXT,
      payload: { unreadOnly: true, limit: 10, offset: 20 },
    });
    expect(received).toMatchObject({
      cloudId: 'cloud-1',
      recipientId: 'user-1',
      unreadOnly: true,
      limit: 10,
      offset: 20,
    });
  });

  it('acknowledges only the context user’s notifications', async () => {
    let received: unknown;
    const service = createService({
      async markRead(input) {
        received = input;
        return { ok: true, value: { updated: 1 } };
      },
    });
    const resolvers = createResolvers(service);
    const result = await resolvers.markNotificationsRead({
      context: CONTEXT,
      payload: { notificationIds: ['ntf-1'], idempotencyKey: 'read-1' },
    });
    expect(result.updated).toBe(1);
    expect(received).toMatchObject({ cloudId: 'cloud-1', recipientId: 'user-1' });
  });

  it('denies the capability when authorization fails', async () => {
    const resolvers = createNotificationResolvers({
      notificationService: createService(),
      auth: {
        async canUseNotifications() {
          return false;
        },
      },
    });
    await expect(
      resolvers.getNotificationPreference({ context: CONTEXT, payload: {} }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
