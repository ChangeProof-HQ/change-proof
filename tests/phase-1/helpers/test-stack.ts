import { createInMemoryIdempotencyStore } from '../../../src/resolvers/lib/idempotency';
import { createChangeResolvers } from '../../../src/resolvers/changes/resolver';
import { createScanWorkerHandler } from '../../../src/resolvers/changes/scanWorker';
import {
  createConfigResolvers,
  type SettingsMetadataPort,
} from '../../../src/resolvers/config/resolver';
import { createCoverageResolvers } from '../../../src/resolvers/coverage/resolver';
import {
  createChangeImpactService,
  createSqlConfigRulePort,
  type AsyncScanDispatcherPort,
  type ChangeDiscoveryPort,
  type DiscoveredCandidate,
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
  createCoveragePacketService,
  type CertificationExpiryRecord,
} from '../../../src/services/coverage-packet';
import { createPhase1TestDb } from './sqlite-test-db';

export interface Phase1TestStackOptions {
  isAdmin?: (accountId: string) => boolean;
  allowedProjects?: (accountId: string, projectId: string) => boolean;
  discoveredCandidates?: DiscoveredCandidate[];
  readabilityByRef?: Record<string, ReadabilityProbeOutput>;
  certificationExpiries?: CertificationExpiryRecord[];
  perUserScanLimit?: number;
  perSiteScanLimit?: number;
}

export function createPhase1TestStack(options: Phase1TestStackOptions = {}) {
  const { db, raw } = createPhase1TestDb();
  const cacheMap = new Map<string, unknown>();
  const progressMap = new Map<string, ScanProgressState>();
  const queuedBatches: ScanBatchEventPayload[] = [];
  const rateCounts = new Map<string, number>();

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

  const configService = createConfigService({
    db,
    cache,
    validator,
  });

  const defaultCandidates: DiscoveredCandidate[] = options.discoveredCandidates ?? [
    {
      artifactType: 'jira_work_item',
      artifactRef: 'ENG-101',
      relationships: ['specifies'],
      source: 'link_scan',
    },
    {
      artifactType: 'confluence_page',
      artifactRef: 'PAGE-202',
      relationships: ['documents'],
      source: 'link_scan',
    },
  ];

  const discovery: ChangeDiscoveryPort = {
    async discoverDirectLinks() {
      return defaultCandidates;
    },
    async discoverGraphLinks() {
      return {
        candidates: [],
        partial: false,
        missingScopes: [],
      };
    },
  };

  const readability: ReadabilityProbePort = {
    async probe(input) {
      const override = options.readabilityByRef?.[input.artifactRef];
      if (override) {
        return override;
      }
      return {
        accessStatus: 'available',
        title: `Title for ${input.artifactRef}`,
        accessStatusCheckedAt: '2026-11-30T08:00:00.000Z',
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
      return {
        allowed: next <= limit,
        retryAfterSeconds: next <= limit ? 0 : windowSeconds,
      };
    },
  };

  const asyncDispatcher: AsyncScanDispatcherPort = {
    async enqueueScanBatch(payload) {
      queuedBatches.push(payload);
    },
  };

  const changeImpactService = createChangeImpactService({
    db,
    configRules: createSqlConfigRulePort(db),
    discovery,
    readability,
    scanProgress,
    rateLimiter,
    asyncDispatcher,
    rateLimitConfig: {
      perUserLimit: options.perUserScanLimit ?? 10,
      perSiteLimit: options.perSiteScanLimit ?? 50,
      windowSeconds: 60,
    },
  });

  const coverageService = createCoveragePacketService({
    db,
    changeReadPort: {
      async getChange(params) {
        return changeImpactService.getChange(params);
      },
      async listAllArtifacts(params) {
        const res = await changeImpactService.listImpactArtifacts({
          ...params,
          limit: 500,
          offset: 0,
        });
        if (!res.ok) return res;
        return { ok: true, value: res.value.items };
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
    },
    certificationExpiryPort: options.certificationExpiries
      ? {
          async listExpiriesForArtifacts() {
            return options.certificationExpiries ?? [];
          },
        }
      : undefined,
  });

  const idempotency = createInMemoryIdempotencyStore();
  const isAdminFn = options.isAdmin ?? ((accountId) => accountId === 'acc-admin');
  const allowedProjectFn = options.allowedProjects ?? (() => true);

  const metadataPort: SettingsMetadataPort = {
    async getMetadata(_ctx, isAdmin) {
      return {
        isAdmin,
        requestedScopes: [
          'storage:app',
          'read:jira-work',
          'read:jira-user',
          'read:page:confluence',
        ],
        availableProjects: [{ id: '10001', key: 'ENG', name: 'Engineering' }],
        availableIssueTypes: [
          { id: '10101', name: 'Change' },
          { id: '10102', name: 'Part' },
          { id: '10103', name: 'Supplier' },
          { id: '10104', name: 'Certification' },
        ],
        availableRecipients: [{ accountId: 'acc-admin', displayName: 'Aisha Admin' }],
        integrationsAvailability: {
          agentAvailable: false,
          mcpAvailable: false,
        },
      };
    },
  };

  const configResolvers = createConfigResolvers({
    configService,
    auth: {
      async isAdmin(ctx) {
        return isAdminFn(ctx.accountId);
      },
    },
    metadata: metadataPort,
    idempotency,
  });

  const changeResolvers = createChangeResolvers({
    changeImpactService,
    auth: {
      async canAccessProject(ctx, projectId) {
        return allowedProjectFn(ctx.accountId, projectId);
      },
    },
    idempotency,
  });

  const coverageResolvers = createCoverageResolvers({
    coverageService,
    changeImpactService,
    auth: {
      async canAccessProject(ctx, projectId) {
        return allowedProjectFn(ctx.accountId, projectId);
      },
    },
    idempotency,
  });

  const scanWorkerHandler = createScanWorkerHandler({ changeImpactService });

  function seedPart(cloudId: string, partId: string) {
    const now = '2026-11-30T08:00:00.000Z';
    raw
      .prepare(
        `INSERT INTO part_record (
          cloud_id, id, part_number, name, description, lifecycle_status,
          owner_id, jira_issue_key, confluence_page_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        cloudId,
        partId,
        `PN-${partId}`,
        `Part ${partId}`,
        'Seeded test part',
        'active',
        'acc-maya',
        partId,
        null,
        now,
        now,
      );
  }

  return {
    db,
    raw,
    seedPart,
    queuedBatches,
    configService,
    changeImpactService,
    coverageService,
    configResolvers,
    changeResolvers,
    coverageResolvers,
    scanWorkerHandler,
  };
}
