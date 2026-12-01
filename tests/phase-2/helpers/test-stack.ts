import {
  createConfigServiceAgentPort,
  createImpactAgentService,
  type ForgeLlmInvokeParams,
  type ForgeLlmInvokeResult,
} from '../../../src/agent';
import {
  createMcpServer,
  type ChangeAccessVerdict,
  type McpAccessPort,
  type McpCallerContext,
  type McpReadPort,
} from '../../../src/agent/mcp';
import { createAgentResolvers } from '../../../src/resolvers/agent/resolver';
import { createAuditResolvers } from '../../../src/resolvers/audit/resolver';
import { createChangeResolvers } from '../../../src/resolvers/changes/resolver';
import { createScanWorkerHandler } from '../../../src/resolvers/changes/scanWorker';
import {
  createConfigResolvers,
  type SettingsMetadataPort,
} from '../../../src/resolvers/config/resolver';
import { createCoverageResolvers } from '../../../src/resolvers/coverage/resolver';
import { createInMemoryIdempotencyStore } from '../../../src/resolvers/lib/idempotency';
import {
  createApprovalAuditService,
  type AuditArtifactVisibilityPort,
} from '../../../src/services/approval-audit';
import {
  createChangeImpactRepository,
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
  createCoveragePacketRepository,
  createCoveragePacketService,
  type CertificationExpiryRecord,
} from '../../../src/services/coverage-packet';
import { createPhase2TestDb } from './sqlite-test-db';

export interface Phase2TestStackOptions {
  isAdmin?: (accountId: string) => boolean;
  allowedProjects?: (accountId: string, projectId: string) => boolean;
  canAccessSiteAudit?: (accountId: string) => boolean;
  discoveredCandidates?: DiscoveredCandidate[];
  readabilityByRef?: Record<string, ReadabilityProbeOutput>;
  certificationExpiries?: CertificationExpiryRecord[];
  perUserScanLimit?: number;
  perSiteScanLimit?: number;
  mcpRateLimitMax?: number;
  confluenceAvailable?: boolean;
  llmResponder?: (params: ForgeLlmInvokeParams) => Promise<ForgeLlmInvokeResult>;
  unreadableArtifactIdsForAudit?: string[];
  callerReadableArtifacts?: (accountId: string, artifactRef: string) => boolean;
  deletedChangeKeys?: Set<string>;
}

export function createPhase2TestStack(options: Phase2TestStackOptions = {}) {
  const { db, raw } = createPhase2TestDb();
  const cacheMap = new Map<string, unknown>();
  const progressMap = new Map<string, ScanProgressState>();
  const queuedBatches: ScanBatchEventPayload[] = [];
  const rateCounts = new Map<string, number>();

  let confluenceAvailable = options.confluenceAvailable ?? true;
  let llmResponder =
    options.llmResponder ??
    (async (): Promise<ForgeLlmInvokeResult> => ({
      ok: true,
      text: JSON.stringify({
        summary: 'Grounded draft assessment based on impact register.',
        findings: [],
        openQuestions: [],
        recommendedActions: [],
      }),
    }));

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
      const configured = options.readabilityByRef?.[input.artifactRef];
      if (configured) {
        return configured;
      }
      return {
        accessStatus: 'available',
        title: `Artifact ${input.artifactRef}`,
        accessStatusCheckedAt: new Date().toISOString(),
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
      perUserLimit: options.perUserScanLimit ?? 100,
      perSiteLimit: options.perSiteScanLimit ?? 500,
      windowSeconds: 60,
    },
  });

  const artifactVisibilityPort: AuditArtifactVisibilityPort = {
    async getUnreadableArtifactIds() {
      return new Set(options.unreadableArtifactIdsForAudit ?? []);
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
    },
    certificationExpiryPort: options.certificationExpiries
      ? {
          async listExpiriesForArtifacts() {
            return options.certificationExpiries ?? [];
          },
        }
      : undefined,
    partReadPort: {
      async getPart({ cloudId, partId }) {
        const res = await db.query<{ id: string; part_number: string; name: string }>(
          'SELECT id, part_number, name FROM part_record WHERE cloud_id = ? AND id = ?',
          [cloudId, partId],
        );
        const row = res.rows[0];
        if (!row) return { ok: true, value: null };
        return {
          ok: true,
          value: { id: row.id, partNumber: row.part_number, name: row.name },
        };
      },
    },
    confluencePacketPort: {
      async publishPacketPage({ packet }) {
        if (!confluenceAvailable) {
          return {
            ok: false,
            error: {
              code: 'DEPENDENCY_UNAVAILABLE',
              message: 'Confluence destination is temporarily unavailable.',
            },
          };
        }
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

  const agentService = createImpactAgentService({
    changeImpactService,
    coveragePacketService,
    configPort: createConfigServiceAgentPort(configService),
    llmPort: {
      async invoke(params) {
        return llmResponder(params);
      },
    },
  });

  const idempotency = createInMemoryIdempotencyStore();
  const isAdmin = options.isAdmin ?? ((accountId: string) => accountId === 'acc-admin');
  const allowedProjects = options.allowedProjects ?? (() => true);

  const metadata: SettingsMetadataPort = {
    async isAdmin(ctx) {
      return isAdmin(ctx.accountId);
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
        availableRecipients: [{ accountId: 'acc-admin', displayName: 'Admin User' }],
        integrationsAvailability: { agentAvailable: true, mcpAvailable: true },
      };
    },
  };

  const configResolvers = createConfigResolvers({
    configService,
    auth: {
      async isAdmin(ctx) {
        return isAdmin(ctx.accountId);
      },
    },
    metadata,
    idempotencyStore: idempotency,
  });

  const changeResolvers = createChangeResolvers({
    changeImpactService,
    auth: {
      async canAccessProject(ctx, projectId) {
        return allowedProjects(ctx.accountId, projectId);
      },
    },
    idempotencyStore: idempotency,
  });

  const scanWorker = createScanWorkerHandler({ changeImpactService });

  const coverageResolvers = createCoverageResolvers({
    coverageService: coveragePacketService,
    changeImpactService,
    auth: {
      async canAccessProject(ctx, projectId) {
        return allowedProjects(ctx.accountId, projectId);
      },
    },
    idempotencyStore: idempotency,
  });

  const auditResolvers = createAuditResolvers({
    approvalAuditService,
    changeImpactService,
    auth: {
      async canAccessProject(ctx, projectId) {
        return allowedProjects(ctx.accountId, projectId);
      },
      async canAccessSiteAudit(ctx) {
        return options.canAccessSiteAudit ? options.canAccessSiteAudit(ctx.accountId) : true;
      },
    },
    idempotencyStore: idempotency,
  });

  const agentResolvers = createAgentResolvers({
    agentService,
    changeImpactService,
    auth: {
      async canAccessProject(ctx, projectId) {
        return allowedProjects(ctx.accountId, projectId);
      },
    },
  });

  const changeRepo = createChangeImpactRepository(db);
  const coverageRepo = createCoveragePacketRepository(db);

  const mcpReadPort: McpReadPort = {
    async getConfig(ctx: McpCallerContext) {
      const cfg = await configService.getConfig({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
      });
      if (!cfg.ok || !cfg.value) return null;
      return {
        mcpEnabled: cfg.value.mcpEnabled,
        coverageThreshold: cfg.value.coverageThreshold,
      };
    },
    async findChangeByIssueKey(ctx, jiraIssueKey) {
      return changeRepo.findChangeByIssueKey(ctx.cloudId, jiraIssueKey);
    },
    async listAllArtifacts(ctx, changeId) {
      const all = [];
      let offset = 0;
      let total = 0;
      do {
        const page = await changeRepo.listImpactArtifacts(ctx.cloudId, changeId, {
          limit: 100,
          offset,
        });
        all.push(...page.items);
        total = page.total;
        offset += page.items.length;
        if (page.items.length === 0) break;
      } while (offset < total);
      return all;
    },
    async getLatestCoverageRun(ctx, changeId) {
      return changeRepo.findLatestCoverageRun(ctx.cloudId, changeId);
    },
    async listAllOpenGaps(ctx, changeId) {
      return coverageRepo.listGapsForChange(ctx.cloudId, changeId, { status: 'open' });
    },
    async getPartialReasons() {
      return [];
    },
  };

  const mcpAccessPort: McpAccessPort = {
    async checkChangeAccess(ctx, change): Promise<ChangeAccessVerdict> {
      if (options.deletedChangeKeys?.has(change.jiraIssueKey)) {
        return 'not_found';
      }
      return allowedProjects(ctx.accountId, change.projectId) ? 'readable' : 'forbidden';
    },
    async canReadArtifact(ctx, artifact) {
      if (options.callerReadableArtifacts) {
        return options.callerReadableArtifacts(ctx.accountId, artifact.artifactRef);
      }
      return artifact.accessStatus === 'available';
    },
  };

  const mcpRateLimitCounts = new Map<string, number>();
  const mcpServer = createMcpServer({
    readPort: mcpReadPort,
    accessPort: mcpAccessPort,
    rateLimiter: {
      async consume(key, limit, windowSeconds) {
        const effectiveLimit = options.mcpRateLimitMax ?? limit;
        const next = (mcpRateLimitCounts.get(key) ?? 0) + 1;
        mcpRateLimitCounts.set(key, next);
        return {
          allowed: next <= effectiveLimit,
          retryAfterSeconds: next <= effectiveLimit ? 0 : windowSeconds,
        };
      },
    },
  });

  async function drainScanBatches(cloudId: string, correlationId = 'corr-drain') {
    while (queuedBatches.length > 0) {
      const payload = queuedBatches.shift()!;
      await scanWorker({
        body: payload,
        context: { cloudId, correlationId, accountId: 'acc-maya' },
      });
    }
  }

  function seedPart(cloudId: string, id: string, partNumber = `P-${id}`, name = 'Caliper Bolt') {
    const now = '2026-11-30T08:00:00.000Z';
    raw
      .prepare(
        `INSERT OR IGNORE INTO part_record (
          cloud_id, id, part_number, name, description, lifecycle_status,
          owner_id, jira_issue_key, confluence_page_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        cloudId,
        id,
        partNumber,
        name,
        'Seeded test part',
        'active',
        'acc-maya',
        id,
        null,
        now,
        now,
      );
  }

  function deletePart(cloudId: string, id: string) {
    raw.prepare('DELETE FROM part_record WHERE cloud_id = ? AND id = ?').run(cloudId, id);
  }

  return {
    db,
    raw,
    configService,
    changeImpactService,
    coveragePacketService,
    approvalAuditService,
    agentService,
    configResolvers,
    changeResolvers,
    coverageResolvers,
    auditResolvers,
    agentResolvers,
    scanWorker,
    mcpServer,
    drainScanBatches,
    seedPart,
    deletePart,
    setConfluenceAvailable(val: boolean) {
      confluenceAvailable = val;
    },
    setLlmResponder(fn: (params: ForgeLlmInvokeParams) => Promise<ForgeLlmInvokeResult>) {
      llmResponder = fn;
    },
  };
}
