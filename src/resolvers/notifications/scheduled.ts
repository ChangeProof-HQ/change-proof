import type { NotificationService } from '../../services/notification';

/**
 * Forge scheduled-trigger entry for the Notification Service.
 * Specs: FEAT-011, FEAT-012, architecture.md (Scheduled data flow), NFR-011.
 */

export interface DriftSweepResult {
  changeId: string;
  recipientId: string;
  artifactIds: string[];
}

export interface DriftSweepPort {
  run(params: { cloudId: string; correlationId: string }): Promise<DriftSweepResult[]>;
}

export interface NotificationSchedulerDependencies {
  notificationService: NotificationService;
  driftSweep: DriftSweepPort;
}

export interface ScheduledTriggerEvent {
  context?: {
    cloudId?: string;
    moduleKey?: string;
  };
}

function isDriftSweep(moduleKey: string | undefined): boolean {
  return typeof moduleKey === 'string' && moduleKey.includes('drift');
}

/**
 * Runs the scheduled notification work for one installation. The five-minute
 * trigger only drains the email retry queue; the hourly trigger also evaluates
 * due dispositions, watchlist certifications, pending approvals, and drift.
 */
export function createNotificationSchedulerHandler(
  deps: NotificationSchedulerDependencies,
): (event: ScheduledTriggerEvent) => Promise<{ statusCode: number; body: string }> {
  return async (event: ScheduledTriggerEvent) => {
    const cloudId = event.context?.cloudId;
    if (!cloudId) {
      return { statusCode: 204, body: '' };
    }

    const correlationId = `scheduled:${event.context?.moduleKey ?? 'notifications'}:${Date.now()}`;
    const run = await deps.notificationService.runScheduledChecks({ cloudId, correlationId });

    if (isDriftSweep(event.context?.moduleKey)) {
      try {
        const findings = await deps.driftSweep.run({ cloudId, correlationId });
        for (const finding of findings) {
          for (const artifactId of finding.artifactIds) {
            await deps.notificationService.notifyEvent({
              cloudId,
              correlationId,
              notificationType: 'drift_detected',
              recipientIds: [finding.recipientId],
              changeId: finding.changeId,
              artifactId,
            });
          }
        }
      } catch {
        // A drift failure leaves coverage intact and retries on the next schedule (FEAT-011).
      }
    }

    return { statusCode: run.ok ? 204 : 500, body: '' };
  };
}

/**
 * Production entry referenced by manifest.yml. Builds the notification service
 * from the same Forge SQL and API plumbing the resolver bootstrap uses.
 */
export async function handler(
  event: ScheduledTriggerEvent,
): Promise<{ statusCode: number; body: string }> {
  const cloudId = event.context?.cloudId;
  if (!cloudId) {
    return { statusCode: 204, body: '' };
  }

  const { createProductionForgeApiProvider, createProductionSqlDatabase, getProductionServices } =
    await import('../bootstrap');
  const { createAtlassianNotificationClient } = await import('../../integrations/notification');
  const { createNotificationService, createNotificationRepository } =
    await import('../../services/notification');

  const db = createProductionSqlDatabase();
  const services = getProductionServices();
  const client = createAtlassianNotificationClient({ api: createProductionForgeApiProvider() });
  const repository = createNotificationRepository(db);

  const notificationService = createNotificationService({
    db,
    assignments: {
      listDueDispositions: (params) =>
        repository.listDueDispositions(params.cloudId, params.fromIso, params.toIso),
      listOverdueDispositions: (params) =>
        repository.listOverdueDispositions(params.cloudId, params.beforeIso),
      listExpiringCertifications: (params) =>
        repository.listExpiringCertifications(params.cloudId, params.fromDate, params.toDate),
      listIssuedPackets: (params) => repository.listIssuedPackets(params.cloudId),
      getChangeContext: (params) => repository.getChangeContext(params.cloudId, params.changeId),
      getDeliveryIssueKey: (params) =>
        repository.getDeliveryIssueKey(params.cloudId, {
          ...params.reference,
        }),
    },
    configPort: {
      async getNotificationConfig({ cloudId: configCloudId, correlationId }) {
        const config = await services.configService.getConfig({
          cloudId: configCloudId,
          correlationId,
        });
        if (!config.ok) return config;
        if (!config.value) return { ok: true, value: null };
        return {
          ok: true,
          value: {
            notificationRecipients: config.value.notificationRecipients,
            approvalRoleAssignees: config.value.approvalPolicy?.roleAssignees ?? {},
          },
        };
      },
    },
    deliveryPort: {
      async isUserActive({ correlationId, accountId }) {
        return (await client.getUserActive({ correlationId, accountId })) ? 'active' : 'inactive';
      },
      canAccessChange(params) {
        return client.canAccessChange(params);
      },
      sendEmail(message) {
        return client.sendEmail(message);
      },
    },
  });

  const driftSweep: DriftSweepPort = {
    async run({ cloudId: sweepCloudId, correlationId }) {
      const service = services.changeImpactService;
      const findings: DriftSweepResult[] = [];
      let offset = 0;
      const limit = 100;
      for (let page = 0; page < 5; page += 1) {
        const listed = await service.listChanges({
          cloudId: sweepCloudId,
          correlationId,
          limit,
          offset,
        });
        if (!listed.ok) break;
        for (const change of listed.value.items) {
          const drift = await service.checkChangeDrift({
            cloudId: sweepCloudId,
            accountId: 'changeproof-scheduled-check',
            correlationId,
            changeId: change.id,
          });
          if (drift.ok && drift.value.changedCount > 0) {
            findings.push({
              changeId: change.id,
              recipientId: change.ownerId,
              artifactIds: Array.from(new Set(drift.value.findings.map((item) => item.artifactId))),
            });
          }
        }
        offset += listed.value.items.length;
        if (listed.value.items.length < limit || offset >= listed.value.total) break;
      }
      return findings;
    },
  };

  return createNotificationSchedulerHandler({ notificationService, driftSweep })(event);
}
