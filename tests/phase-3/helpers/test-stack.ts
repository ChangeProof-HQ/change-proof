import {
  createApprovalAuditService,
  type AuditArtifactVisibilityPort,
} from '../../../src/services/approval-audit';
import {
  createChangeImpactRepository,
  createChangeImpactService,
  createRegistryDiscoveryPort,
  createSqlConfigRulePort,
  type AsyncScanDispatcherPort,
  type ChangeDiscoveryPort,
  type DiscoveredCandidate,
  type DriftProbeOutput,
  type RateLimitStorePort,
  type ReadabilityProbeOutput,
  type ReadabilityProbePort,
  type ScanBatchEventPayload,
  type ScanProgressState,
  type ScanProgressStorePort,
} from '../../../src/services/change-impact';
import {
  createConfigService,
  type ConfigCacheStore,
  type ConfigValidationPort,
} from '../../../src/services/config';
import {
  createCoveragePacketRepository,
  createCoveragePacketService,
  createRegistryCertificationExpiryPort,
  createRegistryCoveragePort,
} from '../../../src/services/coverage-packet';
import {
  createNotificationRepository,
  createNotificationService,
  type NotificationConfig,
  type NotificationService,
} from '../../../src/services/notification';
import {
  createRegistryService,
  type AsyncCsvImportDispatcherPort,
  type BackingLinkPort,
  type BackingReachability,
  type CsvImportBatchPayload,
  type CsvImportJobState,
  type CsvImportJobStorePort,
  type RegistryService,
} from '../../../src/services/registry';
import { createChangeResolvers } from '../../../src/resolvers/changes/resolver';
import { createScanWorkerHandler } from '../../../src/resolvers/changes/scanWorker';
import {
  createConfigResolvers,
  type SettingsMetadataPort,
} from '../../../src/resolvers/config/resolver';
import { createCoverageResolvers } from '../../../src/resolvers/coverage/resolver';
import { createInMemoryIdempotencyStore } from '../../../src/resolvers/lib/idempotency';
import { createNotificationResolvers } from '../../../src/resolvers/notifications/resolver';
import { createRegistryResolvers } from '../../../src/resolvers/registry/resolver';
import { createPhase3TestDb } from './sqlite-test-db';

export interface Phase3TestStackOptions {
  discoveredCandidates?: DiscoveredCandidate[];
  readabilityByRef?: Record<string, ReadabilityProbeOutput>;
  backingReachability?: Record<string, BackingReachability>;
  notificationConfig?: NotificationConfig;
  now?: string;
}

export interface SentEmail {
  recipientId: string;
  notificationType: string;
  changeKey?: string;
  subject: string;
}

export function createPhase3TestStack(options: Phase3TestStackOptions = {}) {
  const { db, raw } = createPhase3TestDb();
  const cacheMap = new Map<string, unknown>();
  const progressMap = new Map<string, ScanProgressState>();
  const queuedBatches: ScanBatchEventPayload[] = [];
  const rateCounts = new Map<string, number>();
  const importJobs = new Map<string, CsvImportJobState>();
  const queuedImports: CsvImportBatchPayload[] = [];
  const renewalNotifications: string[] = [];

  let clock = options.now ?? '2026-12-04T09:00:00.000Z';
  let driftState: Record<string, DriftProbeOutput> = {};

  const cache: ConfigCacheStore = {
    async get<T>(key: string) {
      return (cacheMap.get(key) as T | undefined) ?? null;
    },
    async set<T>(key: string, value: T) {
      cacheMap.set(key, value);
    },
    async del(key: string) {
      cacheMap.delete(key);
    },
  };

  const validator: ConfigValidationPort = {
    async validateProjects(_ctx, projectIds) {
      return {
        validIds: [...projectIds],
        missingIds: [],
        projects: projectIds.map((id) => ({ id, key: `PRJ-${id}`, name: `Project ${id}` })),
      };
    },
    async validateIssueTypes(_ctx, issueTypeIds) {
      return {
        validIds: [...issueTypeIds],
        missingIds: [],
        issueTypes: issueTypeIds.map((id) => ({ id, name: `Type ${id}` })),
      };
    },
  };

  const configService = createConfigService({ db, cache, validator });

  const defaultCandidates: DiscoveredCandidate[] = options.discoveredCandidates ?? [];
  const discovery: ChangeDiscoveryPort = {
    async discoverDirectLinks() {
      return defaultCandidates;
    },
    async discoverGraphLinks() {
      return { candidates: [], partial: false, missingScopes: [] };
    },
  };

  const readability: ReadabilityProbePort = {
    async probe(input) {
      const configured = options.readabilityByRef?.[input.artifactRef];
      if (configured) {
        return configured;
      }
      return {
        accessStatus: 'available',
        title: `Artifact ${input.artifactRef}`,
        accessStatusCheckedAt: clock,
        accessStatusSource: input.source,
        accessStatusContext: 'user',
      };
    },
  };

  const scanProgress: ScanProgressStorePort = {
    async get(key) {
      return progressMap.get(key) ?? null;
    },
    async set(key, value) {
      progressMap.set(key, value);
    },
    async delete(key) {
      progressMap.delete(key);
    },
  };

  const rateLimiter: RateLimitStorePort = {
    async consume(key, limit, windowSeconds) {
      const next = (rateCounts.get(key) ?? 0) + 1;
      rateCounts.set(key, next);
      return { allowed: next <= limit, retryAfterSeconds: next <= limit ? 0 : windowSeconds };
    },
  };

  const asyncDispatcher: AsyncScanDispatcherPort = {
    async enqueueScanBatch(payload) {
      queuedBatches.push(payload);
    },
  };

  const backingLinks: BackingLinkPort = {
    async createBackingLink({ target, recordId }) {
      return target === 'jira'
        ? { jiraIssueKey: `SUP-${recordId}` }
        : { confluencePageId: `page-${recordId}` };
    },
    async resolveBackingReference({ target, reference }) {
      const key = `${target}:${reference}`;
      const configured = options.backingReachability?.[key];
      if (configured) {
        return { reachability: configured };
      }
      const normalized = reference.toUpperCase();
      if (normalized.includes('MISSING')) {
        return { reachability: 'missing' };
      }
      if (normalized.includes('RESTRICTED')) {
        return { reachability: 'restricted' };
      }
      return { reachability: 'available' };
    },
  };

  const importJobStore: CsvImportJobStorePort = {
    async get(key) {
      return importJobs.get(key) ?? null;
    },
    async set(key, value) {
      importJobs.set(key, value);
    },
    async delete(key) {
      importJobs.delete(key);
    },
  };

  const importDispatcher: AsyncCsvImportDispatcherPort = {
    async enqueueCsvImportBatch(payload) {
      queuedImports.push(payload);
    },
  };

  const registryService: RegistryService = createRegistryService({
    db,
    now: () => clock,
    backingLinks,
    importJobs: importJobStore,
    asyncDispatcher: importDispatcher,
    certificationAccess: {
      async canEditCertification() {
        return true;
      },
    },
    notifications: {
      async certificationRenewed({ certificationId }) {
        renewalNotifications.push(certificationId);
      },
    },
  });

  const registryDiscovery = createRegistryDiscoveryPort(registryService);

  const changeImpactService = createChangeImpactService({
    db,
    configRules: createSqlConfigRulePort(db),
    discovery,
    readability,
    scanProgress,
    rateLimiter,
    asyncDispatcher,
    registryDiscovery,
    driftProbe: {
      async probe(input) {
        const key = `${input.artifactType}:${input.artifactRef}`;
        return driftState[key] ?? { exists: true };
      },
    },
  });

  const notificationConfig: NotificationConfig = options.notificationConfig ?? {
    notificationRecipients: ['acc-quality'],
    approvalRoleAssignees: { quality: ['acc-quality'] },
  };
  const sentEmails: SentEmail[] = [];
  const activeUsers = new Map<string, boolean>();
  const accessAllowed = new Map<string, boolean>();

  const notificationRepository = createNotificationRepository(db);
  const notificationService: NotificationService = createNotificationService({
    db,
    now: () => clock,
    assignments: {
      listDueDispositions: (params) =>
        notificationRepository.listDueDispositions(params.cloudId, params.fromIso, params.toIso),
      listOverdueDispositions: (params) =>
        notificationRepository.listOverdueDispositions(params.cloudId, params.beforeIso),
      listExpiringCertifications: (params) =>
        notificationRepository.listExpiringCertifications(
          params.cloudId,
          params.fromDate,
          params.toDate,
        ),
      listIssuedPackets: (params) => notificationRepository.listIssuedPackets(params.cloudId),
      getChangeContext: (params) =>
        notificationRepository.getChangeContext(params.cloudId, params.changeId),
      getDeliveryIssueKey: (params) =>
        notificationRepository.getDeliveryIssueKey(params.cloudId, params.reference),
    },
    configPort: {
      async getNotificationConfig() {
        return { ok: true, value: notificationConfig };
      },
    },
    deliveryPort: {
      async isUserActive({ accountId }) {
        return activeUsers.get(accountId) === false ? 'inactive' : 'active';
      },
      async canAccessChange({ accountId, changeKey }) {
        return accessAllowed.get(`${accountId}:${changeKey}`) ?? true;
      },
      async sendEmail(message) {
        sentEmails.push({
          recipientId: message.recipientId,
          notificationType: message.notificationType,
          subject: message.subject,
          ...(message.changeKey ? { changeKey: message.changeKey } : {}),
        });
      },
    },
  });

  const artifactVisibilityPort: AuditArtifactVisibilityPort = {
    async getUnreadableArtifactIds() {
      return new Set<string>();
    },
  };

  const approvalAuditService = createApprovalAuditService({
    db,
    artifactVisibilityPort,
    changePacketPort: {
      async getChange(params) {
        return changeImpactService.getChange(params);
      },
      async getPacket(params) {
        const pktRow = await db.query<{ change_id: string }>(
          'SELECT change_id FROM packet WHERE cloud_id = ? AND id = ?',
          [params.cloudId, params.packetId],
        );
        const changeId = pktRow.rows[0]?.change_id;
        if (!changeId) {
          return { ok: false, error: { code: 'NOT_FOUND', message: 'Packet not found.' } };
        }
        const res = await coveragePacketService.getPacket({
          cloudId: params.cloudId,
          correlationId: params.correlationId,
          changeId,
          packetId: params.packetId,
        });
        if (!res.ok) return res;
        return { ok: true, value: res.value.packet };
      },
      async listPackets(params) {
        return coveragePacketService.listPackets({
          cloudId: params.cloudId,
          correlationId: params.correlationId,
          changeId: params.changeId,
        });
      },
      async returnChangeToInReview(tx, params) {
        await tx.execute(
          `UPDATE change_record SET status = 'in_review', updated_at = ? WHERE cloud_id = ? AND id = ?`,
          [params.updatedAt, params.cloudId, params.changeId],
        );
      },
    },
  });

  const coveragePacketService = createCoveragePacketService({
    db,
    changeReadPort: {
      async getChange(params) {
        return changeImpactService.getChange(params);
      },
      async listAllArtifacts(params) {
        const all = [];
        let offset = 0;
        let total = 0;
        do {
          const res = await changeImpactService.listImpactArtifacts({
            ...params,
            limit: 100,
            offset,
          });
          if (!res.ok) return res;
          all.push(...res.value.items);
          total = res.value.total;
          offset += res.value.items.length;
          if (res.value.items.length === 0) break;
        } while (offset < total);
        return { ok: true, value: all };
      },
      async getLatestRunStatus(params) {
        const res = await changeImpactService.getScanStatus(params);
        if (!res.ok) {
          if (res.error.code === 'NOT_FOUND') {
            return { ok: true, value: null };
          }
          return res;
        }
        return {
          ok: true,
          value: {
            runId: res.value.run.id,
            status: res.value.run.status,
            partialReasons: res.value.progress?.partialReasons ?? [],
          },
        };
      },
    },
    configPort: {
      async getThresholds(params) {
        const cfg = await configService.getConfig(params);
        if (!cfg.ok) return cfg;
        return {
          ok: true,
          value: {
            coverageThreshold: cfg.value?.coverageThreshold ?? 80,
            staleDocumentDays: cfg.value?.staleDocumentDays ?? 90,
          },
        };
      },
      async getApprovalPolicy(params) {
        const cfg = await configService.getConfig(params);
        if (!cfg.ok) return cfg;
        return { ok: true, value: cfg.value?.approvalPolicy };
      },
    },
    registryCoveragePort: createRegistryCoveragePort(registryService),
    certificationExpiryPort: createRegistryCertificationExpiryPort(registryService),
    partReadPort: {
      async getPart({ cloudId, partId }) {
        const res = await registryService.getPart({ cloudId, partId });
        if (!res.ok) {
          return res.error.code === 'NOT_FOUND' ? { ok: true, value: null } : res;
        }
        return {
          ok: true,
          value: {
            id: res.value.part.id,
            partNumber: res.value.part.partNumber,
            name: res.value.part.name,
          },
        };
      },
    },
    confluencePacketPort: {
      async publishPacketPage({ packet }) {
        return { ok: true, value: { confluencePageId: `conf-${packet.id}` } };
      },
    },
    packetAuditPort: {
      async recordPacketEvent(params) {
        const res = await approvalAuditService.appendAuditEvent({
          cloudId: params.cloudId,
          actorId: params.actorId,
          correlationId: params.correlationId,
          changeId: params.changeId,
          action: params.action,
          targetType: 'packet',
          targetId: params.packetId,
          beforeValue: params.beforeStatus,
          afterValue: params.afterStatus,
          reason: params.reason,
        });
        return res.ok ? { ok: true, value: undefined } : { ok: false, error: res.error as never };
      },
    },
  });

  const idempotency = createInMemoryIdempotencyStore();

  const metadata: SettingsMetadataPort = {
    async isAdmin() {
      return true;
    },
    async getSettingsMetadata() {
      return {
        requestedScopes: ['storage:app', 'read:jira-work'],
        availableProjects: [{ id: '10001', key: 'ENG', name: 'Engineering' }],
        availableIssueTypes: [
          { id: '10101', name: 'Change' },
          { id: '10102', name: 'Part' },
          { id: '10103', name: 'Supplier' },
          { id: '10104', name: 'Certification' },
        ],
        availableRecipients: [{ accountId: 'acc-quality', displayName: 'Quality Manager' }],
        integrationsAvailability: { agentAvailable: true, mcpAvailable: true },
      };
    },
  };

  const configResolvers = createConfigResolvers({
    configService,
    auth: {
      async isAdmin() {
        return true;
      },
    },
    metadata,
    idempotencyStore: idempotency,
  });

  const changeResolvers = createChangeResolvers({
    changeImpactService,
    auth: {
      async canAccessProject() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const scanWorker = createScanWorkerHandler({ changeImpactService });

  const coverageResolvers = createCoverageResolvers({
    coverageService: coveragePacketService,
    changeImpactService,
    auth: {
      async canAccessProject() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const registryResolvers = createRegistryResolvers({
    registryService,
    auth: {
      async canAccessRegistry() {
        return true;
      },
      async canEditCertification() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const notificationResolvers = createNotificationResolvers({
    notificationService,
    auth: {
      async canUseNotifications() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const changeRepo = createChangeImpactRepository(db);
  const coverageRepo = createCoveragePacketRepository(db);

  async function drainScanBatches(cloudId = 'cloud-p3', correlationId = 'corr-drain') {
    while (queuedBatches.length > 0) {
      const payload = queuedBatches.shift()!;
      await scanWorker({
        body: payload,
        context: { cloudId, correlationId, accountId: 'acc-maya' },
      });
    }
  }

  async function drainImports() {
    while (queuedImports.length > 0) {
      const payload = queuedImports.shift()!;
      const result = await registryService.processCsvImportBatch(payload);
      if (!result.ok) {
        throw new Error(result.error.message);
      }
    }
  }

  return {
    db,
    raw,
    configService,
    configResolvers,
    registryService,
    registryResolvers,
    notificationService,
    notificationResolvers,
    changeImpactService,
    changeResolvers,
    coverageResolvers,
    changeRepo,
    coverageRepo,
    scanWorker,
    queuedBatches,
    sentEmails,
    renewalNotifications,
    drainScanBatches,
    drainImports,
    setNow(value: string) {
      clock = value;
    },
    setDriftState(state: Record<string, DriftProbeOutput>) {
      driftState = state;
    },
    setUserActive(accountId: string, active: boolean) {
      activeUsers.set(accountId, active);
    },
    setChangeAccess(accountId: string, changeKey: string, allowed: boolean) {
      accessAllowed.set(`${accountId}:${changeKey}`, allowed);
    },
  };
}
