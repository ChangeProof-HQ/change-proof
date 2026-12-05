import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { emitSafely } from '../analytics';
import {
  GetPreferenceInputSchema,
  ListNotificationsInputSchema,
  MarkReadInputSchema,
  NotificationSchema,
  NotifyEventInputSchema,
  RunScheduledChecksInputSchema,
  SavePreferenceInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
import { createNotificationRepository, type NotificationRepository } from './repository';
import type {
  Notification,
  NotificationChannel,
  NotificationConfig,
  NotificationPreference,
  NotificationReference,
  NotificationService,
  NotificationServiceDependencies,
  NotificationType,
  PreferenceChannel,
  Result,
  ScheduledNotificationRunResult,
  ServiceError,
  ServiceLogger,
} from './types';

export type {
  DeliveryStatus,
  DueDisposition,
  ExpiringCertification,
  IssuedPacket,
  ListNotificationsResult,
  Notification,
  NotificationAssignmentPort,
  NotificationChannel,
  NotificationConfig,
  NotificationConfigPort,
  NotificationDeliveryPort,
  NotificationPreference,
  NotificationReference,
  NotificationService,
  NotificationServiceDependencies,
  NotificationType,
  NotifyEventResult,
  PreferenceChannel,
  Result,
  ScheduledNotificationRunResult,
  ServiceError,
  ServiceErrorCode,
  ServiceErrorDetail,
  ServiceLogFields,
  ServiceLogger,
  SqlDatabase,
  SqlExecutor,
  SqlParameter,
  SqlQueryResult,
} from './types';

export {
  DeliveryStatusSchema,
  GetPreferenceInputSchema,
  ListNotificationsInputSchema,
  MarkReadInputSchema,
  NotificationChannelSchema,
  NotificationPreferenceSchema,
  NotificationSchema,
  NotificationTypeSchema,
  NotifyEventInputSchema,
  PreferenceChannelSchema,
  RunScheduledChecksInputSchema,
  SavePreferenceInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';

export { createNotificationRepository } from './repository';

const MS_PER_DAY = 86_400_000;
const DEDUPLICATION_WINDOW_MS = MS_PER_DAY;
const REMINDER_WINDOW_MS = 2 * MS_PER_DAY;
const OVERDUE_GRACE_MS = 3 * MS_PER_DAY;
const CERTIFICATION_WARNING_WINDOW_DAYS = 30;
const EMAIL_RETRY_BASE_MS = 15 * 60 * 1000;
const EMAIL_MAX_ATTEMPTS = 5;
const RETRY_BATCH_LIMIT = 100;

export const NOTIFICATION_DEFAULTS = {
  deduplicationWindowMs: DEDUPLICATION_WINDOW_MS,
  reminderWindowMs: REMINDER_WINDOW_MS,
  overdueGraceMs: OVERDUE_GRACE_MS,
  certificationWarningWindowDays: CERTIFICATION_WARNING_WINDOW_DAYS,
  emailRetryBaseMs: EMAIL_RETRY_BASE_MS,
  emailMaxAttempts: EMAIL_MAX_ATTEMPTS,
} as const;

function toValidationError(err: ZodError): ServiceError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'Notification input failed validation.',
    details: err.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '$',
      message: issue.message,
    })),
  };
}

function logSafely(
  logger: ServiceLogger | undefined,
  level: 'info' | 'warn' | 'error',
  message: string,
  fields: unknown,
): void {
  if (!logger) return;
  const parsed = ServiceLogFieldsSchema.safeParse(fields);
  if (parsed.success) {
    logger[level](message, parsed.data);
  }
}

function addMs(iso: string, ms: number): string {
  return new Date(new Date(iso).valueOf() + ms).toISOString();
}

function dateOnly(iso: string): string {
  return iso.slice(0, 10);
}

function addDaysDateOnly(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00.000Z`).valueOf() + days * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

/** Groups the item a notification concerns; identical keys inside 24 hours dedupe. */
export function buildDeduplicationKey(reference: NotificationReference): string {
  const parts = [
    reference.changeId,
    reference.artifactId,
    reference.certificationId,
    reference.packetId,
    reference.approvalId,
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);
  return parts.join(':').slice(0, 500);
}

function channelsFor(channel: PreferenceChannel): NotificationChannel[] {
  if (channel === 'both') return ['in_app', 'email'];
  return [channel];
}

function uniqueIds(ids: Array<string | undefined>): string[] {
  return Array.from(
    new Set(ids.filter((value): value is string => typeof value === 'string' && value.length > 0)),
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function describeNotification(
  notificationType: NotificationType,
  changeKey: string | undefined,
  reference: NotificationReference,
): { subject: string; textBody: string; htmlBody: string } {
  const target = changeKey ? `change ${changeKey}` : 'a ChangeProof record';
  const subjectByType: Record<NotificationType, string> = {
    disposition_reminder: 'ChangeProof reminder: a disposition is due soon',
    disposition_overdue: 'ChangeProof escalation: a disposition is overdue',
    certification_expiring: 'ChangeProof watchlist: a certification is expiring',
    certification_renewed: 'ChangeProof watchlist: a certification was renewed',
    approval_request: 'ChangeProof approval requested',
    approval_decision: 'ChangeProof approval decision recorded',
    drift_detected: 'ChangeProof: a linked artifact changed',
    scan_complete: 'ChangeProof: an impact scan completed',
  };
  const bodyByType: Record<NotificationType, string> = {
    disposition_reminder: `A required action on ${target} reaches its disposition due date within two days. Open ChangeProof to review it.`,
    disposition_overdue: `A required action on ${target} is more than three days overdue. Open ChangeProof to review the disposition.`,
    certification_expiring: `A watchlist certification is inside its expiry warning window. Open the ChangeProof watchlist to renew it${
      reference.certificationId ? ` (certification ${reference.certificationId})` : ''
    }.`,
    certification_renewed: `A watchlist certification was renewed. Open the ChangeProof watchlist to review the record.`,
    approval_request: `An issued coverage packet for ${target} is waiting for your approval. Open ChangeProof to review the packet.`,
    approval_decision: `An approval decision was recorded for ${target}. Open ChangeProof to review the packet.`,
    drift_detected: `A linked artifact on ${target} changed after the assessment, so coverage is stale. Open ChangeProof to re-scan or review the change.`,
    scan_complete: `An impact scan for ${target} completed. Open ChangeProof to review the register and coverage.`,
  };
  const subject = subjectByType[notificationType];
  const textBody = bodyByType[notificationType];
  return {
    subject,
    textBody,
    htmlBody: `<p>${escapeHtml(textBody)}</p>`,
  };
}

/**
 * Notification Service: per-user channel preference, 24-hour deduplication,
 * in-app persistence, queued email retry, inactive-user escalation, access-loss
 * suppression, and the scheduled reminder/escalation sweep.
 * Specs: FEAT-011, FEAT-012, architecture.md (Notification Service), NFR-011, NFR-017, NFR-024.
 */
export function createNotificationService(
  deps: NotificationServiceDependencies,
): NotificationService {
  const repo: NotificationRepository = createNotificationRepository(deps.db);
  const now = deps.now ?? (() => new Date().toISOString());
  const generateId = deps.generateId ?? (() => randomUUID());

  async function preferenceFor(cloudId: string, userId: string): Promise<NotificationPreference> {
    const stored = await repo.findPreference(cloudId, userId);
    if (stored) return stored;
    return {
      id: `default:${userId}`,
      userId,
      channel: 'in_app',
      createdAt: now(),
      updatedAt: now(),
    };
  }

  async function configFor(cloudId: string, correlationId: string): Promise<NotificationConfig> {
    const result = await deps.configPort.getNotificationConfig({ cloudId, correlationId });
    if (!result.ok) {
      return { notificationRecipients: [], approvalRoleAssignees: {} };
    }
    return result.value ?? { notificationRecipients: [], approvalRoleAssignees: {} };
  }

  async function changeKeyFor(
    cloudId: string,
    changeId: string | undefined,
  ): Promise<string | undefined> {
    if (!changeId) return undefined;
    const context = await deps.assignments.getChangeContext({ cloudId, changeId });
    return context?.jiraIssueKey;
  }

  async function attemptEmail(
    cloudId: string,
    notification: Notification,
    correlationId: string,
  ): Promise<Notification> {
    const startedMs = Date.now();
    const changeKey = await deps.assignments.getDeliveryIssueKey({
      cloudId,
      reference: notification,
    });
    const copy = describeNotification(notification.notificationType, changeKey, notification);
    const attemptCount = notification.attemptCount + 1;
    const attemptedAt = now();
    try {
      await deps.deliveryPort.sendEmail({
        correlationId,
        recipientId: notification.recipientId,
        notificationType: notification.notificationType,
        ...(changeKey ? { changeKey } : {}),
        subject: copy.subject,
        textBody: copy.textBody,
        htmlBody: copy.htmlBody,
      });
      await repo.updateDelivery({
        cloudId,
        id: notification.id,
        deliveryStatus: 'delivered',
        attemptCount,
        lastAttemptAt: attemptedAt,
        nowIso: now(),
      });
      await emitSafely(deps.analytics, {
        cloudId,
        correlationId,
        eventId: `notification-delivered:${notification.id}`,
        event: {
          name: 'notification_delivered',
          payload: {
            notification_id: notification.id,
            notification_type: notification.notificationType,
            channel: 'email',
            attempt_count: attemptCount,
            latency_ms: Math.max(0, Date.now() - startedMs),
          },
        },
      });
      return {
        ...notification,
        deliveryStatus: 'delivered',
        attemptCount,
        lastAttemptAt: attemptedAt,
        updatedAt: now(),
      };
    } catch {
      const exhausted = attemptCount >= EMAIL_MAX_ATTEMPTS;
      const nextRetryAt = exhausted
        ? undefined
        : addMs(attemptedAt, EMAIL_RETRY_BASE_MS * 2 ** (attemptCount - 1));
      await repo.updateDelivery({
        cloudId,
        id: notification.id,
        deliveryStatus: 'failed',
        attemptCount,
        lastAttemptAt: attemptedAt,
        ...(nextRetryAt ? { nextRetryAt } : {}),
        failureReason: 'Email delivery failed.',
        nowIso: now(),
      });
      return {
        ...notification,
        deliveryStatus: 'failed',
        attemptCount,
        lastAttemptAt: attemptedAt,
        ...(nextRetryAt ? { nextRetryAt } : {}),
        failureReason: 'Email delivery failed.',
        updatedAt: now(),
      };
    }
  }

  async function createForRecipient(params: {
    cloudId: string;
    correlationId: string;
    recipientId: string;
    notificationType: NotificationType;
    reference: NotificationReference;
  }): Promise<{ created: Notification[]; suppressed: number }> {
    const { cloudId, correlationId, recipientId, notificationType, reference } = params;
    const channels = channelsFor((await preferenceFor(cloudId, recipientId)).channel);
    const deduplicationKey = buildDeduplicationKey(reference);
    const nowIso = now();
    const windowStartIso = addMs(nowIso, -DEDUPLICATION_WINDOW_MS);

    const created: Notification[] = [];
    let suppressed = 0;

    for (const channel of channels) {
      const inserted = await repo.createIfNotDuplicate({
        cloudId,
        id: generateId(),
        recipientId,
        notificationType,
        channel,
        ...reference,
        deduplicationKey,
        deliveryStatus: channel === 'in_app' ? 'delivered' : 'queued',
        attemptCount: 0,
        nowIso,
        windowStartIso,
        ...(channel === 'email' ? { nextRetryAt: nowIso } : {}),
      });

      if (!inserted) {
        suppressed += 1;
        continue;
      }
      const delivered =
        channel === 'email' ? await attemptEmail(cloudId, inserted, correlationId) : inserted;
      created.push(delivered);

      if (channel === 'in_app' && delivered.deliveryStatus === 'delivered') {
        await emitSafely(deps.analytics, {
          cloudId,
          correlationId,
          eventId: `notification-delivered:${delivered.id}`,
          event: {
            name: 'notification_delivered',
            payload: {
              notification_id: delivered.id,
              notification_type: delivered.notificationType,
              channel: 'in_app',
              attempt_count: delivered.attemptCount,
              latency_ms: 0,
            },
          },
        });
      }
    }

    return { created, suppressed };
  }

  /**
   * Resolves the recipients for one event. A recipient whose Jira account is
   * inactive escalates to AppConfig.notificationRecipients (FEAT-012).
   */
  async function dispatch(params: {
    cloudId: string;
    correlationId: string;
    notificationType: NotificationType;
    recipientIds: string[];
    reference: NotificationReference;
    config: NotificationConfig;
  }): Promise<{
    created: Notification[];
    suppressed: number;
    escalatedRecipients: string[];
  }> {
    const created: Notification[] = [];
    let suppressed = 0;
    const escalatedRecipients: string[] = [];
    const planned = new Set<string>();

    for (const recipientId of uniqueIds(params.recipientIds)) {
      let deliverTo = recipientId;
      const active = await deps.deliveryPort.isUserActive({
        correlationId: params.correlationId,
        accountId: recipientId,
      });
      if (active === 'inactive') {
        escalatedRecipients.push(recipientId);
        const escalation = uniqueIds(params.config.notificationRecipients);
        const escalationRecipient = escalation[0];
        if (!escalationRecipient) {
          suppressed += 1;
          continue;
        }
        deliverTo = escalationRecipient;
      }

      if (planned.has(deliverTo)) continue;
      planned.add(deliverTo);

      if (params.reference.changeId) {
        const changeKey = await changeKeyFor(params.cloudId, params.reference.changeId);
        if (!changeKey) {
          suppressed += 1;
          continue;
        }
        const canAccess = await deps.deliveryPort.canAccessChange({
          correlationId: params.correlationId,
          accountId: deliverTo,
          changeKey,
        });
        if (!canAccess) {
          suppressed += 1;
          continue;
        }
      }

      const result = await createForRecipient({
        cloudId: params.cloudId,
        correlationId: params.correlationId,
        recipientId: deliverTo,
        notificationType: params.notificationType,
        reference: params.reference,
      });
      created.push(...result.created);
      suppressed += result.suppressed;
    }

    return { created, suppressed, escalatedRecipients };
  }

  async function notifyEvent(input: unknown): ReturnType<NotificationService['notifyEvent']> {
    const startedAt = Date.now();
    const parsed = NotifyEventInputSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: toValidationError(parsed.error) };
    }
    const { cloudId, correlationId, notificationType, recipientIds, ...reference } = parsed.data;
    try {
      const config = await configFor(cloudId, correlationId);
      const result = await dispatch({
        cloudId,
        correlationId,
        notificationType,
        recipientIds,
        reference,
        config,
      });
      const value = {
        created: result.created.map((item) => NotificationSchema.parse(item)),
        suppressed: result.suppressed,
        escalatedRecipients: result.escalatedRecipients,
      };
      logSafely(deps.logger, 'info', 'Notification event dispatched.', {
        correlationId,
        cloudId,
        service: 'notification',
        operation: 'notifyEvent',
        outcome: 'success',
        count: value.created.length,
        durationMs: Date.now() - startedAt,
      });
      return { ok: true, value };
    } catch {
      logSafely(deps.logger, 'error', 'Notification dispatch failed.', {
        correlationId,
        cloudId,
        service: 'notification',
        operation: 'notifyEvent',
        outcome: 'error',
        errorCode: 'INTERNAL_ERROR',
        durationMs: Date.now() - startedAt,
      });
      return {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Unable to create the notification.' },
      };
    }
  }

  async function processEmailRetries(
    cloudId: string,
    correlationId: string,
  ): Promise<{ attempted: number; failed: number }> {
    const due = await repo.listDueEmailRetries(cloudId, now(), RETRY_BATCH_LIMIT);
    let failed = 0;
    for (const notification of due) {
      const updated = await attemptEmail(cloudId, notification, correlationId);
      if (updated.deliveryStatus === 'failed') failed += 1;
    }
    return { attempted: due.length, failed };
  }

  return {
    async getPreference(input: unknown): Promise<Result<NotificationPreference>> {
      const parsed = GetPreferenceInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, userId } = parsed.data;
      try {
        return { ok: true, value: await preferenceFor(cloudId, userId) };
      } catch {
        return {
          ok: false,
          error: { code: 'INTERNAL_ERROR', message: 'Unable to load notification preference.' },
        };
      }
    },

    async savePreference(input: unknown): Promise<Result<NotificationPreference>> {
      const parsed = SavePreferenceInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, userId, channel } = parsed.data;
      try {
        const saved = await repo.savePreference({
          cloudId,
          userId,
          channel,
          nowIso: now(),
          generateId,
        });
        return { ok: true, value: saved };
      } catch {
        return {
          ok: false,
          error: { code: 'INTERNAL_ERROR', message: 'Unable to save notification preference.' },
        };
      }
    },

    async listNotifications(input: unknown) {
      const parsed = ListNotificationsInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, recipientId, unreadOnly, limit, offset } = parsed.data;
      try {
        const result = await repo.listNotifications({
          cloudId,
          recipientId,
          unreadOnly: unreadOnly === true,
          limit,
          offset,
        });
        return {
          ok: true,
          value: {
            ...result,
            items: result.items.map((item) => NotificationSchema.parse(item)),
            limit,
            offset,
          },
        };
      } catch {
        return {
          ok: false,
          error: { code: 'INTERNAL_ERROR', message: 'Unable to load notifications.' },
        };
      }
    },

    async markRead(input: unknown): Promise<Result<{ updated: number }>> {
      const parsed = MarkReadInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, recipientId, notificationIds } = parsed.data;
      try {
        const updated = await repo.markRead({
          cloudId,
          recipientId,
          notificationIds: uniqueIds(notificationIds),
          nowIso: now(),
        });
        return { ok: true, value: { updated } };
      } catch {
        return {
          ok: false,
          error: { code: 'INTERNAL_ERROR', message: 'Unable to update notifications.' },
        };
      }
    },

    notifyEvent,

    async runScheduledChecks(input: unknown): Promise<Result<ScheduledNotificationRunResult>> {
      const startedAt = Date.now();
      const parsed = RunScheduledChecksInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, correlationId } = parsed.data;

      try {
        const nowIso = now();
        const today = dateOnly(nowIso);
        const config = await configFor(cloudId, correlationId);
        const qualityManagers = uniqueIds(
          config.approvalRoleAssignees.quality ?? config.notificationRecipients,
        );
        const watchlistRecipients = uniqueIds(config.notificationRecipients);

        let notificationsCreated = 0;
        let suppressed = 0;

        const record = (result: { created: Notification[]; suppressed: number }): void => {
          notificationsCreated += result.created.length;
          suppressed += result.suppressed;
        };

        const due = await repo.listDueDispositions(
          cloudId,
          nowIso,
          addMs(nowIso, REMINDER_WINDOW_MS),
        );
        for (const item of due) {
          record(
            await dispatch({
              cloudId,
              correlationId,
              notificationType: 'disposition_reminder',
              recipientIds: uniqueIds([item.artifactOwnerId, item.changeOwnerId]),
              reference: { changeId: item.changeId, artifactId: item.artifactId },
              config,
            }),
          );
        }

        const overdue = await repo.listOverdueDispositions(
          cloudId,
          addMs(nowIso, -OVERDUE_GRACE_MS),
        );
        for (const item of overdue) {
          record(
            await dispatch({
              cloudId,
              correlationId,
              notificationType: 'disposition_overdue',
              recipientIds: uniqueIds([item.changeOwnerId, ...qualityManagers]),
              reference: { changeId: item.changeId, artifactId: item.artifactId },
              config,
            }),
          );
        }

        const expiring = await repo.listExpiringCertifications(
          cloudId,
          today,
          addDaysDateOnly(today, CERTIFICATION_WARNING_WINDOW_DAYS),
        );
        for (const certification of expiring) {
          record(
            await dispatch({
              cloudId,
              correlationId,
              notificationType: 'certification_expiring',
              recipientIds: watchlistRecipients,
              reference: { certificationId: certification.certificationId },
              config,
            }),
          );
        }

        const packets = await repo.listIssuedPackets(cloudId);
        for (const packet of packets) {
          const roleRecipients = uniqueIds(
            packet.requiredRoles.flatMap((role) => config.approvalRoleAssignees[role] ?? []),
          );
          record(
            await dispatch({
              cloudId,
              correlationId,
              notificationType: 'approval_request',
              recipientIds:
                roleRecipients.length > 0 ? roleRecipients : config.notificationRecipients,
              reference: { changeId: packet.changeId, packetId: packet.packetId },
              config,
            }),
          );
        }

        const retries = await processEmailRetries(cloudId, correlationId);
        const value: ScheduledNotificationRunResult = {
          notificationsCreated,
          suppressed,
          retriesAttempted: retries.attempted,
          retriesFailed: retries.failed,
        };

        logSafely(deps.logger, 'info', 'Scheduled notification sweep completed.', {
          correlationId,
          cloudId,
          service: 'notification',
          operation: 'runScheduledChecks',
          outcome: 'success',
          count: notificationsCreated,
          durationMs: Date.now() - startedAt,
        });
        return { ok: true, value };
      } catch {
        logSafely(deps.logger, 'error', 'Scheduled notification sweep failed.', {
          correlationId,
          cloudId,
          service: 'notification',
          operation: 'runScheduledChecks',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedAt,
        });
        return {
          ok: false,
          error: { code: 'INTERNAL_ERROR', message: 'Unable to run scheduled notifications.' },
        };
      }
    },
  };
}
