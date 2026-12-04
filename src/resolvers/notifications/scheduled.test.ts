// @vitest-environment node
/**
 * Unit tests for the scheduled notification trigger.
 * Specs: FEAT-011, FEAT-012, architecture.md (Scheduled data flow), NFR-011.
 */
import { describe, expect, it } from 'vitest';
import type { NotificationService } from '../../services/notification';
import { createNotificationSchedulerHandler } from './scheduled';

function service(overrides: Partial<NotificationService> = {}): NotificationService {
  return {
    async getPreference() {
      throw new Error('not used');
    },
    async savePreference() {
      throw new Error('not used');
    },
    async listNotifications() {
      throw new Error('not used');
    },
    async markRead() {
      throw new Error('not used');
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

describe('Notification scheduled trigger (FEAT-011, FEAT-012, NFR-011)', () => {
  it('does nothing when the invocation has no cloud context', async () => {
    let called = false;
    const handler = createNotificationSchedulerHandler({
      notificationService: service({
        async runScheduledChecks() {
          called = true;
          return {
            ok: true,
            value: {
              notificationsCreated: 0,
              suppressed: 0,
              retriesAttempted: 0,
              retriesFailed: 0,
            },
          };
        },
      }),
      driftSweep: {
        async run() {
          return [];
        },
      },
    });
    const result = await handler({ context: {} });
    expect(result.statusCode).toBe(204);
    expect(called).toBe(false);
  });

  it('runs the reminder sweep on the five-minute trigger without a drift pass', async () => {
    let driftCalled = false;
    const handler = createNotificationSchedulerHandler({
      notificationService: service(),
      driftSweep: {
        async run() {
          driftCalled = true;
          return [];
        },
      },
    });
    const result = await handler({
      context: { cloudId: 'cloud-1', moduleKey: 'changeproof-notification-sweep' },
    });
    expect(result.statusCode).toBe(204);
    expect(driftCalled).toBe(false);
  });

  it('notifies the change owner once per drifted artifact and never when nothing changed', async () => {
    const events: unknown[] = [];
    let findings = [{ changeId: 'chg-1', recipientId: 'owner-1', artifactIds: ['art-1', 'art-2'] }];
    const handler = createNotificationSchedulerHandler({
      notificationService: service({
        async notifyEvent(input) {
          events.push(input);
          return { ok: true, value: { created: [], suppressed: 0, escalatedRecipients: [] } };
        },
      }),
      driftSweep: {
        async run() {
          return findings;
        },
      },
    });

    await handler({ context: { cloudId: 'cloud-1', moduleKey: 'changeproof-drift-sweep' } });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      notificationType: 'drift_detected',
      recipientIds: ['owner-1'],
      changeId: 'chg-1',
      artifactId: 'art-1',
    });

    events.length = 0;
    findings = [];
    await handler({ context: { cloudId: 'cloud-1', moduleKey: 'changeproof-drift-sweep' } });
    expect(events).toHaveLength(0);
  });

  it('reports a failed sweep to the platform', async () => {
    const handler = createNotificationSchedulerHandler({
      notificationService: service({
        async runScheduledChecks() {
          return { ok: false, error: { code: 'INTERNAL_ERROR', message: 'failed' } };
        },
      }),
      driftSweep: {
        async run() {
          return [];
        },
      },
    });
    const result = await handler({
      context: { cloudId: 'cloud-1', moduleKey: 'changeproof-notification-sweep' },
    });
    expect(result.statusCode).toBe(500);
  });
});
