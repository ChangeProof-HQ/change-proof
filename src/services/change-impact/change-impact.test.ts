// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createIntegrationAdapter } from '../../integrations';
import { createMockForgeApi } from '../../integrations/test-helpers/mock-forge-api';
import {
  TWG_CONFLUENCE_CONTEXT_FIXTURE,
  TWG_ISSUE_CONTEXT_PAGE_1_FIXTURE,
  TWG_ISSUE_CONTEXT_PAGE_2_FIXTURE,
} from '../../integrations/teamwork-graph/fixtures/graph-fixtures';
import {
  createChangeImpactService,
  createIntegrationDiscoveryPort,
  createSqlConfigRulePort,
  mergeAndSortCandidates,
  type AsyncScanDispatcherPort,
  type ChangeDiscoveryPort,
  type ChangeImpactNotificationPort,
  type DiscoveredCandidate,
  type DriftProbeOutput,
  type DriftProbePort,
  type RateLimitStorePort,
  type ReadabilityProbePort,
  type RegistryDiscoveryPort,
  type ScanBatchEventPayload,
  type ScanProgressState,
  type ScanProgressStorePort,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';
import { createChangeImpactRepository } from './repository';

function createMigrationTestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const migrationSql = readFileSync(
    resolve(process.cwd(), 'migrations/0001_initial_schema.sql'),
    'utf8',
  );
  raw.exec(migrationSql);

  const toSqliteParams = (params: readonly SqlParameter[]) =>
    params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));

  const executor: SqlExecutor = {
    async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
      const stmt = raw.prepare(sql);
      const rows = stmt.all(...toSqliteParams(params)) as Row[];
      return { rows };
    },
    async execute(sql: string, params: readonly SqlParameter[]) {
      const stmt = raw.prepare(sql);
      const info = stmt.run(...toSqliteParams(params));
      return { changes: Number(info.changes) };
    },
  };

  const db: SqlDatabase = {
    ...executor,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(executor);
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, raw };
}

function seedConfigAndPart(raw: DatabaseSync, cloudId = 'cloud-1'): void {
  const now = '2026-01-01T00:00:00.000Z';
  raw
    .prepare(
      `INSERT INTO app_config (
        cloud_id, id, project_ids, change_issue_type_id, part_issue_type_id,
        supplier_issue_type_id, certification_issue_type_id, coverage_threshold,
        stale_document_days, notification_recipients, agent_enabled, mcp_enabled,
        analytics_enabled, data_retention_days, updated_by, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cloudId,
      'cfg-1',
      JSON.stringify(['10001', '10002']),
      '10010',
      '10011',
      '10012',
      '10013',
      90,
      30,
      JSON.stringify([]),
      1,
      0,
      1,
      2555,
      'acc-admin',
      now,
      now,
    );

  raw
    .prepare(
      `INSERT INTO part_record (
        cloud_id, id, part_number, name, description, lifecycle_status,
        owner_id, jira_issue_key, confluence_page_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cloudId,
      'part-1',
      'PN-100',
      'Bracket Assembly',
      'Primary mounting bracket',
      'active',
      'acc-maya',
      'PART-100',
      null,
      now,
      now,
    );
}

function createInMemoryProgressStore(): ScanProgressStorePort & {
  map: Map<string, ScanProgressState>;
} {
  const map = new Map<string, ScanProgressState>();
  return {
    map,
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function createInMemoryRateLimiter(): RateLimitStorePort {
  const counts = new Map<string, number>();
  return {
    async consume(key, limit) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next <= limit
        ? { allowed: true, retryAfterSeconds: 0 }
        : { allowed: false, retryAfterSeconds: 60 };
    },
  };
}

function createTestHarness(options?: {
  directCandidates?: DiscoveredCandidate[];
  graphCandidates?: DiscoveredCandidate[];
  graphPartial?: boolean;
  missingScopes?: string[];
  perUserLimit?: number;
  registryCandidates?: DiscoveredCandidate[];
  missingSupplier?: boolean;
  missingCertification?: boolean;
  notifications?: ChangeImpactNotificationPort;
}) {
  const { db, raw } = createMigrationTestDb();
  seedConfigAndPart(raw, 'cloud-1');
  seedConfigAndPart(raw, 'cloud-2');

  const scanProgress = createInMemoryProgressStore();
  const enqueued: ScanBatchEventPayload[] = [];
  const events: Array<{ name: string; eventId?: string }> = [];
  const analytics = {
    async emit(input: unknown) {
      const parsed = input as { eventId?: string; event: { name: string } };
      events.push({
        name: parsed.event.name,
        ...(parsed.eventId ? { eventId: parsed.eventId } : {}),
      });
      return { ok: true as const, value: { accepted: true } };
    },
  };
  const asyncDispatcher: AsyncScanDispatcherPort = {
    async enqueueScanBatch(payload) {
      enqueued.push(payload);
    },
  };

  let directCandidates = options?.directCandidates ?? [];
  const discovery: ChangeDiscoveryPort = {
    async discoverDirectLinks() {
      return directCandidates;
    },
    async discoverGraphLinks() {
      return {
        candidates: options?.graphCandidates ?? [],
        partial: options?.graphPartial ?? false,
        missingScopes: options?.missingScopes ?? [],
      };
    },
  };

  const registryDiscovery: RegistryDiscoveryPort = {
    async discoverForPart() {
      return {
        candidates: options?.registryCandidates ?? [],
        missingSupplier: options?.missingSupplier ?? false,
        missingCertification: options?.missingCertification ?? false,
      };
    },
  };

  let driftState: Record<string, DriftProbeOutput> = {};
  const driftProbe: DriftProbePort = {
    async probe(input) {
      return (
        driftState[`${input.artifactType}:${input.artifactRef}`] ?? {
          exists: true,
        }
      );
    },
  };

  let probeAccessOverride: Record<string, 'available' | 'restricted' | 'missing' | 'unavailable'> =
    {};

  const readability: ReadabilityProbePort = {
    async probe(input) {
      const status =
        probeAccessOverride[input.artifactRef] ??
        (input.artifactType === 'external_link' ? 'unverified' : 'available');
      return {
        accessStatus: status,
        accessStatusCheckedAt: '2026-01-02T00:00:00.000Z',
        accessStatusSource: input.source,
        accessStatusContext: status === 'missing' ? 'app' : 'user',
        title: `Secret Title for ${input.artifactRef}`,
      };
    },
  };

  let idSeq = 0;
  const service = createChangeImpactService({
    db,
    analytics,
    configRules: createSqlConfigRulePort(db),
    discovery,
    registryDiscovery,
    driftProbe,
    readability,
    scanProgress,
    rateLimiter: createInMemoryRateLimiter(),
    asyncDispatcher,
    ...(options?.notifications ? { notifications: options.notifications } : {}),
    now: () => '2026-01-02T00:00:00.000Z',
    generateId: () => `id-${++idSeq}`,
    rateLimitConfig: {
      perUserLimit: options?.perUserLimit ?? 10,
      perSiteLimit: 50,
      windowSeconds: 60,
    },
  });

  return {
    db,
    raw,
    service,
    scanProgress,
    enqueued,
    events,
    setProbeStatus(ref: string, status: 'available' | 'restricted' | 'missing' | 'unavailable') {
      probeAccessOverride = { ...probeAccessOverride, [ref]: status };
    },
    setDirectCandidates(candidates: DiscoveredCandidate[]) {
      directCandidates = candidates;
    },
    setDriftState(state: Record<string, DriftProbeOutput>) {
      driftState = state;
    },
  };
}

describe('ChangeImpactService', () => {
  it('creates changes, enforces project/issue-type rules, deduplicates issue keys, and filters workspace', async () => {
    const { service } = createTestHarness();

    // Unconfigured project -> FORBIDDEN
    const badProject = await service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-1',
      jiraIssueKey: 'ECO-10',
      projectId: '99999',
      issueTypeId: '10010',
      title: 'Change A',
      description: 'Desc',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Safety',
      ownerId: 'acc-maya',
      riskLevel: 'high',
    });
    expect(badProject.ok).toBe(false);
    if (!badProject.ok) {
      expect(badProject.error.code).toBe('FORBIDDEN');
    }

    // Wrong issue type -> VALIDATION_ERROR
    const badType = await service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-2',
      jiraIssueKey: 'ECO-10',
      projectId: '10001',
      issueTypeId: '99999',
      title: 'Change A',
      description: 'Desc',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Safety',
      ownerId: 'acc-maya',
      riskLevel: 'high',
    });
    expect(badType.ok).toBe(false);
    if (!badType.ok) {
      expect(badType.error.code).toBe('VALIDATION_ERROR');
    }

    // Valid intake
    const created = await service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-3',
      jiraIssueKey: 'ECO-10',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Bracket Revision B',
      description: 'Thickness update',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Strength improvement',
      ownerId: 'acc-maya',
      riskLevel: 'high',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.status).toBe('draft');

    // Duplicate Jira issue key resolves to the same ChangeRecord (FEAT-001)
    const duplicate = await service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-4',
      jiraIssueKey: 'ECO-10',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Duplicate Attempt',
      description: 'Ignored',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Ignored',
      ownerId: 'acc-maya',
      riskLevel: 'low',
    });
    expect(duplicate.ok).toBe(true);
    if (duplicate.ok) {
      expect(duplicate.value.id).toBe(created.value.id);
    }

    // Workspace filtering
    const listed = await service.listChanges({
      cloudId: 'cloud-1',
      correlationId: 'c-5',
      riskLevel: 'high',
      partId: 'part-1',
    });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.value.total).toBe(1);
      expect(listed.value.items[0]?.jiraIssueKey).toBe('ECO-10');
    }

    // Lookup by Jira issue key (FEAT-001, 02-change-workspace.md)
    const byKey = await service.getChange({
      cloudId: 'cloud-1',
      correlationId: 'c-5b',
      changeId: 'ECO-10',
    });
    expect(byKey.ok).toBe(true);
    if (byKey.ok) {
      expect(byKey.value.id).toBe(created.value.id);
      expect(byKey.value.jiraIssueKey).toBe('ECO-10');
    }

    // Tenant isolation (NFR-024): cloud-2 sees zero rows
    const otherTenant = await service.getChange({
      cloudId: 'cloud-2',
      correlationId: 'c-6',
      changeId: created.value.id,
    });
    expect(otherTenant.ok).toBe(false);
    if (!otherTenant.ok) {
      expect(otherTenant.error.code).toBe('NOT_FOUND');
    }

    // Intake using an existing partNumber resolves to its existing part.id instead of inserting a duplicate
    const byPartNumber = await service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-7',
      jiraIssueKey: 'ECO-11',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Bracket Revision C',
      description: 'Uses partNumber PN-100',
      changeType: 'design',
      partId: 'PN-100',
      reason: 'Tolerance adjustment',
      ownerId: 'acc-maya',
      riskLevel: 'medium',
    });
    expect(byPartNumber.ok).toBe(true);
    if (byPartNumber.ok) {
      expect(byPartNumber.value.partId).toBe('part-1');
    }
  });

  it('emits change, scan, and disposition product events at their trigger points', async () => {
    const harness = createTestHarness({
      directCandidates: [
        {
          artifactType: 'jira_work_item',
          artifactRef: 'ENG-501',
          relationships: ['implements'],
          source: 'link_scan',
        },
      ],
    });

    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'evt-1',
      jiraIssueKey: 'ECO-30',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Telemetry change',
      description: 'Emits events',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Telemetry',
      ownerId: 'acc-maya',
      riskLevel: 'high',
    });
    if (!created.ok) throw new Error('Expected change creation');

    const artifact = await harness.service.addManualArtifact({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'evt-2',
      changeId: created.value.id,
      artifactType: 'confluence_page',
      artifactRef: 'page-1',
      relationships: ['documents'],
      severity: 'medium',
    });
    if (!artifact.ok) throw new Error('Expected manual artifact');

    const scan = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'evt-3',
      changeId: created.value.id,
    });
    if (!scan.ok) throw new Error('Expected scan start');
    while (harness.enqueued.length > 0) {
      const batch = harness.enqueued.shift();
      if (batch) await harness.service.processScanBatch(batch);
    }

    const disposition = await harness.service.updateArtifactDisposition({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'evt-4',
      changeId: created.value.id,
      artifactId: artifact.value.id,
      disposition: 'affected',
      severity: 'high',
    });
    expect(disposition.ok).toBe(true);

    const names = harness.events.map((event) => event.name);
    expect(names).toContain('change_created');
    expect(names).toContain('scan_started');
    expect(names).toContain('scan_completed');
    expect(names).toContain('artifact_disposition_set');
    expect(names.filter((name) => name === 'scan_completed')).toHaveLength(1);
  });

  it('notifies the change owner when a scan finishes, not before (FEAT-012)', async () => {
    const completed: Array<{ changeId: string; ownerId: string }> = [];
    const harness = createTestHarness({
      directCandidates: [
        {
          artifactType: 'jira_work_item',
          artifactRef: 'ENG-900',
          relationships: ['implements'],
          source: 'link_scan',
        },
      ],
      notifications: {
        async scanCompleted(params) {
          completed.push({ changeId: params.changeId, ownerId: params.ownerId });
        },
      },
    });

    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-scan-notify',
      jiraIssueKey: 'ECO-90',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Completion Notification Change',
      description: 'Verify the scan-complete notification fires once.',
      changeType: 'process',
      partId: 'part-1',
      reason: 'Notify owner',
      ownerId: 'acc-maya',
      riskLevel: 'low',
    });
    if (!created.ok) throw new Error('Expected change creation to succeed');

    const scanStart = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-scan-notify-2',
      changeId: created.value.id,
    });
    expect(scanStart.ok).toBe(true);
    if (!scanStart.ok) return;
    expect(completed).toHaveLength(0);

    while (harness.enqueued.length > 0) {
      const event = harness.enqueued.shift()!;
      const res = await harness.service.processScanBatch(event);
      expect(res.ok).toBe(true);
    }

    expect(completed).toEqual([{ changeId: created.value.id, ownerId: 'acc-maya' }]);
  });

  it('processes chunked scans in batches of 100, deduplicates links, redacts non-available titles, and marks partial on missing graph scope', async () => {
    const directCandidates: DiscoveredCandidate[] = Array.from({ length: 249 }, (_, i) => ({
      artifactType: 'jira_work_item',
      artifactRef: `ENG-${String(i + 1).padStart(3, '0')}`,
      relationships: ['implements'],
      source: 'link_scan',
    }));
    // Duplicate ENG-001 discovered by graph with 'tests' relationship -> merged canonically
    const graphCandidates: DiscoveredCandidate[] = [
      {
        artifactType: 'jira_work_item',
        artifactRef: 'ENG-001',
        relationships: ['tests'],
        source: 'graph_scan',
      },
      {
        artifactType: 'confluence_page',
        artifactRef: 'page-restricted',
        relationships: ['documents'],
        source: 'graph_scan',
      },
    ];

    const harness = createTestHarness({
      directCandidates,
      graphCandidates,
      graphPartial: true,
      missingScopes: ['read:graph:confluence'],
    });
    harness.setProbeStatus('page-restricted', 'restricted');

    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-1',
      jiraIssueKey: 'ECO-20',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Chunked Scan Change',
      description: '250 artifacts',
      changeType: 'process',
      partId: 'part-1',
      reason: 'Line update',
      ownerId: 'acc-maya',
      riskLevel: 'medium',
    });
    if (!created.ok) throw new Error('Expected change creation to succeed');

    const scanStart = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-2',
      changeId: created.value.id,
    });
    expect(scanStart.ok).toBe(true);
    if (!scanStart.ok) return;
    expect(scanStart.value.replayed).toBe(false);
    expect(harness.enqueued).toHaveLength(1);

    // Idempotent active scan replay returns the same run
    const replayStart = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-3',
      changeId: created.value.id,
    });
    expect(replayStart.ok).toBe(true);
    if (replayStart.ok) {
      expect(replayStart.value.replayed).toBe(true);
      expect(replayStart.value.run.id).toBe(scanStart.value.run.id);
    }

    // Drain the queued batches (100 + 100 + 50 = 250 total unique artifacts)
    let safety = 0;
    while (harness.enqueued.length > 0 && safety < 10) {
      const event = harness.enqueued.shift()!;
      const batchRes = await harness.service.processScanBatch(event);
      expect(batchRes.ok).toBe(true);
      safety += 1;
    }
    expect(safety).toBe(3);

    const status = await harness.service.getScanStatus({
      cloudId: 'cloud-1',
      correlationId: 'c-4',
      changeId: created.value.id,
      runId: scanStart.value.run.id,
    });
    expect(status.ok).toBe(true);
    if (status.ok) {
      expect(status.value.run.status).toBe('partial');
      expect(status.value.run.artifactCount).toBe(250);
      expect(status.value.run.gapCount).toBe(1);
      expect(status.value.progress?.steps?.map((s) => s.key)).toEqual([
        'direct',
        'graph',
        'registry',
        'probing',
      ]);
      expect(status.value.progress?.steps?.find((s) => s.key === 'graph')?.status).toBe('warning');
      expect(status.value.progress?.steps?.find((s) => s.key === 'probing')?.status).toBe(
        'completed',
      );
    }

    // Verify NFR-034 redaction on restricted artifact and canonical relationships on ENG-001
    const artifacts = await harness.service.listImpactArtifacts({
      cloudId: 'cloud-1',
      correlationId: 'c-5',
      changeId: created.value.id,
      limit: 500,
    });
    expect(artifacts.ok).toBe(true);
    if (artifacts.ok) {
      const restricted = artifacts.value.items.find((a) => a.artifactRef === 'page-restricted');
      expect(restricted?.accessStatus).toBe('restricted');
      expect(restricted?.title).toBeUndefined();

      const eng001 = artifacts.value.items.find((a) => a.artifactRef === 'ENG-001');
      expect(eng001?.relationships).toEqual(['implements', 'tests']);
      expect(eng001?.title).toBe('Secret Title for ENG-001');
    }
  });

  it('enforces NFR-023 rate limits on scan starts', async () => {
    const harness = createTestHarness({ perUserLimit: 1 });
    const c1 = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-1',
      jiraIssueKey: 'ECO-30',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Change 1',
      description: 'Desc',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Reason',
      ownerId: 'acc-maya',
      riskLevel: 'low',
    });
    const c2 = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-2',
      jiraIssueKey: 'ECO-31',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Change 2',
      description: 'Desc',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Reason',
      ownerId: 'acc-maya',
      riskLevel: 'low',
    });
    if (!c1.ok || !c2.ok) throw new Error('Setup failed');

    const first = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-3',
      changeId: c1.value.id,
    });
    expect(first.ok).toBe(true);

    const limited = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-4',
      changeId: c2.value.id,
    });
    expect(limited.ok).toBe(false);
    if (!limited.ok) {
      expect(limited.error.code).toBe('RATE_LIMITED');
      expect(limited.error.retryAfterSeconds).toBe(60);
    }
  });

  it('supports manual artifact linking, disposition updates, readability re-checks, and orphaned read-only guard', async () => {
    const harness = createTestHarness();
    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-1',
      jiraIssueKey: 'ECO-40',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Manual Link Test',
      description: 'Desc',
      changeType: 'supplier',
      partId: 'part-1',
      reason: 'New supplier',
      ownerId: 'acc-maya',
      riskLevel: 'high',
    });
    if (!created.ok) throw new Error('Setup failed');

    harness.setProbeStatus('9001', 'restricted');
    const manual = await harness.service.addManualArtifact({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-2',
      changeId: created.value.id,
      artifactType: 'confluence_page',
      artifactRef: '9001',
      relationships: ['documents'],
      severity: 'high',
    });
    expect(manual.ok).toBe(true);
    if (!manual.ok) return;
    expect(manual.value.source).toBe('manual');
    expect(manual.value.accessStatus).toBe('restricted');
    expect(manual.value.title).toBeUndefined();

    // Grant access and re-check readability
    harness.setProbeStatus('9001', 'available');
    const rechecked = await harness.service.recheckArtifactReadability({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-3',
      changeId: created.value.id,
      artifactId: manual.value.id,
    });
    expect(rechecked.ok).toBe(true);
    if (rechecked.ok) {
      expect(rechecked.value.accessStatus).toBe('available');
      expect(rechecked.value.title).toBe('Secret Title for 9001');
    }

    // Set disposition -> updates coveragePercent to 100
    const updated = await harness.service.updateArtifactDisposition({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-4',
      changeId: created.value.id,
      artifactId: manual.value.id,
      disposition: 'affected',
      rationale: 'SOP requires revision',
    });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.value.disposition).toBe('affected');
      expect(updated.value.decidedBy).toBe('acc-maya');
    }

    const refreshed = await harness.service.getChange({
      cloudId: 'cloud-1',
      correlationId: 'c-5',
      changeId: created.value.id,
    });
    expect(refreshed.ok).toBe(true);
    if (refreshed.ok) {
      expect(refreshed.value.coveragePercent).toBe(100);
      expect(refreshed.value.coverageStatus).toBe('complete');
    }

    // Mark orphaned -> blocks further mutations
    const orphaned = await harness.service.markChangeOrphaned({
      cloudId: 'cloud-1',
      correlationId: 'c-6',
      changeId: created.value.id,
    });
    expect(orphaned.ok).toBe(true);
    const blockedDisposition = await harness.service.updateArtifactDisposition({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-7',
      changeId: created.value.id,
      artifactId: manual.value.id,
      disposition: 'not_affected',
    });
    expect(blockedDisposition.ok).toBe(false);
    if (!blockedDisposition.ok) {
      expect(blockedDisposition.error.code).toBe('CONFLICT');
    }
  });

  it('populates ownerId from probe and deduplicates legacy Confluence URL artifacts on re-scan', async () => {
    const harness = createTestHarness();
    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-dedup-1',
      jiraIssueKey: 'ECO-41',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Clip redesign',
      description: 'Clip redesign description',
      changeType: 'design',
      partId: 'PART-102',
      reason: 'Fatigue',
      ownerId: 'acc-maya',
      riskLevel: 'medium',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const repo = createChangeImpactRepository(harness.db);

    // Simulate legacy pre-v3.7.0 raw-URL Confluence artifact row
    await repo.upsertImpactArtifact('cloud-1', {
      id: 'art-legacy-url',
      changeId: created.value.id,
      artifactType: 'confluence_page',
      artifactRef: 'https://one-atlas-ixbx.atlassian.net/wiki/pages/viewpage.action?pageId=4620297',
      relationships: ['references'],
      accessStatus: 'unavailable',
      accessStatusCheckedAt: '2026-05-01T09:00:00.000Z',
      accessStatusSource: 'scan',
      accessStatusContext: 'user',
      disposition: 'affected',
      severity: 'medium',
      source: 'link_scan',
      now: '2026-05-01T09:00:00.000Z',
    });

    // Now simulate scanWorker saving the normalized pageId '4620297' with an ownerId and deduplicating
    await repo.upsertImpactArtifact('cloud-1', {
      id: 'art-canonical-id',
      changeId: created.value.id,
      artifactType: 'confluence_page',
      artifactRef: '4620297',
      title: 'WI-102',
      ownerId: 'acc-max',
      relationships: ['references'],
      accessStatus: 'available',
      accessStatusCheckedAt: '2026-05-01T10:00:00.000Z',
      accessStatusSource: 'scan',
      accessStatusContext: 'user',
      disposition: 'unknown',
      severity: 'medium',
      source: 'link_scan',
      now: '2026-05-01T10:00:00.000Z',
    });
    await repo.deduplicateConfluenceUrlArtifacts('cloud-1', created.value.id, '4620297');

    const listed = await harness.service.listImpactArtifacts({
      cloudId: 'cloud-1',
      correlationId: 'c-dedup-2',
      changeId: created.value.id,
      limit: 100,
      offset: 0,
    });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.value.items).toHaveLength(1);
      expect(listed.value.items[0]?.artifactRef).toBe('4620297');
      expect(listed.value.items[0]?.disposition).toBe('affected');
      expect(listed.value.items[0]?.ownerId).toBe('acc-max');
    }
  });

  it('updates implementationDate and editable change fields, and blocks updates when orphaned', async () => {
    const harness = createTestHarness();
    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-upd-1',
      jiraIssueKey: 'ECO-55',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Original title',
      description: 'Original desc',
      changeType: 'design',
      partId: 'PART-100',
      reason: 'Original reason',
      ownerId: 'acc-maya',
      riskLevel: 'medium',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const updated = await harness.service.updateChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-upd-2',
      changeId: created.value.id,
      implementationDate: '2026-12-20',
      riskLevel: 'high',
      partId: 'PART-200',
      title: 'Updated title',
    });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.value.implementationDate).toBe('2026-12-20');
      expect(updated.value.riskLevel).toBe('high');
      expect(updated.value.partId).toBe('PART-200');
      expect(updated.value.title).toBe('Updated title');
    }

    await harness.service.markChangeOrphaned({
      cloudId: 'cloud-1',
      correlationId: 'c-upd-3',
      changeId: created.value.id,
    });
    const blocked = await harness.service.updateChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-upd-4',
      changeId: created.value.id,
      implementationDate: '2026-12-25',
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('CONFLICT');
    }
  });

  it('removes an impact artifact and recalculates coverage metrics', async () => {
    const harness = createTestHarness();
    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-rem-1',
      jiraIssueKey: 'ECO-66',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Remove Artifact Test',
      description: 'Desc',
      changeType: 'design',
      partId: 'PART-300',
      reason: 'Cleanup',
      ownerId: 'acc-maya',
      riskLevel: 'low',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const added = await harness.service.addManualArtifact({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-rem-2',
      changeId: created.value.id,
      artifactType: 'confluence_page',
      artifactRef: '9001',
      relationships: ['documents'],
      severity: 'low',
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const removed = await harness.service.removeArtifact({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-rem-3',
      changeId: created.value.id,
      artifactId: added.value.id,
    });
    expect(removed.ok).toBe(true);
    if (removed.ok) {
      expect(removed.value.deleted).toBe(true);
    }

    const listed = await harness.service.listImpactArtifacts({
      cloudId: 'cloud-1',
      correlationId: 'c-rem-4',
      changeId: created.value.id,
      limit: 100,
      offset: 0,
    });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.value.items).toHaveLength(0);
    }
  });

  it('requires partId for design/material/supplier changes and makes it optional for software/process/documentation/other', async () => {
    const harness = createTestHarness();

    const designMissingPart = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-cond-1',
      jiraIssueKey: 'ECO-201',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Bracket revision',
      description: 'Update flange thickness',
      changeType: 'design',
      reason: 'Stress margin',
      ownerId: 'acc-maya',
      riskLevel: 'medium',
    });
    expect(designMissingPart.ok).toBe(false);
    if (!designMissingPart.ok) {
      expect(designMissingPart.error.code).toBe('VALIDATION_ERROR');
    }

    const softwareNoPart = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-cond-2',
      jiraIssueKey: 'ECO-202',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Algorithm threshold update',
      description: 'Update PID loop gain',
      changeType: 'software',
      reason: 'Control stability',
      ownerId: 'acc-maya',
      riskLevel: 'low',
    });
    expect(softwareNoPart.ok).toBe(true);
    if (!softwareNoPart.ok) return;
    expect(softwareNoPart.value.partId).toBeUndefined();

    const switchToDesignNoPart = await harness.service.updateChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-cond-3',
      changeId: softwareNoPart.value.id,
      changeType: 'design',
    });
    expect(switchToDesignNoPart.ok).toBe(false);
    if (!switchToDesignNoPart.ok) {
      expect(switchToDesignNoPart.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('deletes a draft ECO and rejects deletion of non-draft ECOs', async () => {
    const harness = createTestHarness();

    const draft = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-del-1',
      jiraIssueKey: 'ECO-299',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Draft ECO to delete',
      description: 'Accidental draft',
      changeType: 'software',
      reason: 'Cleanup',
      ownerId: 'acc-maya',
      riskLevel: 'low',
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;

    const deleted = await harness.service.deleteChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-del-2',
      changeId: draft.value.id,
    });
    expect(deleted).toEqual({ ok: true, value: { deleted: true, changeId: draft.value.id } });

    const missing = await harness.service.getChange({
      cloudId: 'cloud-1',
      correlationId: 'c-del-3',
      changeId: draft.value.id,
    });
    expect(missing.ok).toBe(false);
  });

  it('proposes linked suppliers and certifications during scans and records missing registry gaps (FEAT-009, FEAT-010)', async () => {
    const checkedAt = '2026-01-02T00:00:00.000Z';
    const harness = createTestHarness({
      registryCandidates: [
        {
          artifactType: 'supplier_record',
          artifactRef: 'sup-1',
          relationships: ['supplies'],
          source: 'link_scan',
          preclassified: {
            accessStatus: 'available',
            accessStatusCheckedAt: checkedAt,
            accessStatusContext: 'app',
            title: 'Acme Precision',
          },
        },
        {
          artifactType: 'certification_record',
          artifactRef: 'cert-1',
          relationships: ['certifies'],
          source: 'link_scan',
          preclassified: {
            accessStatus: 'available',
            accessStatusCheckedAt: checkedAt,
            accessStatusContext: 'app',
            title: 'iso_9001 certification (supplier)',
          },
        },
      ],
      missingSupplier: true,
      missingCertification: true,
    });

    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-reg-1',
      jiraIssueKey: 'ECO-310',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Supplier change',
      description: 'Switch supplier',
      changeType: 'supplier',
      partId: 'part-1',
      reason: 'Second source',
      ownerId: 'acc-maya',
      implementationDate: '2026-08-01',
      riskLevel: 'high',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const started = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-reg-2',
      changeId: created.value.id,
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const completed = await harness.service.processScanBatch(harness.enqueued[0]);
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    expect(completed.value.summary).toContain('Missing supplier');
    expect(completed.value.summary).toContain('Missing cert');

    const listed = await harness.service.listImpactArtifacts({
      cloudId: 'cloud-1',
      correlationId: 'c-reg-3',
      changeId: created.value.id,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;

    const supplier = listed.value.items.find((item) => item.artifactType === 'supplier_record');
    const certification = listed.value.items.find(
      (item) => item.artifactType === 'certification_record',
    );
    expect(supplier?.artifactRef).toBe('sup-1');
    expect(supplier?.title).toBe('Acme Precision');
    expect(supplier?.relationships).toEqual(['supplies']);
    expect(certification?.artifactRef).toBe('cert-1');
    expect(certification?.relationships).toEqual(['certifies']);
  });

  it('detects drift, marks coverage stale, and selectively re-scans changed, added, and removed artifacts (FEAT-011)', async () => {
    const harness = createTestHarness({
      directCandidates: [
        {
          artifactType: 'jira_work_item',
          artifactRef: 'ENG-1',
          relationships: ['implements'],
          source: 'link_scan',
        },
        {
          artifactType: 'confluence_page',
          artifactRef: '9001',
          relationships: ['documents'],
          source: 'link_scan',
        },
        {
          artifactType: 'external_link',
          artifactRef: 'https://example.test/spec',
          relationships: ['references'],
          source: 'link_scan',
        },
      ],
    });

    const created = await harness.service.createChange({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-drift-1',
      jiraIssueKey: 'ECO-311',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Drift change',
      description: 'Linked document updates',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Fatigue',
      ownerId: 'acc-maya',
      implementationDate: '2026-08-01',
      riskLevel: 'high',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-drift-2',
      changeId: created.value.id,
    });
    await harness.service.processScanBatch(harness.enqueued[0]);

    const before = await harness.service.listImpactArtifacts({
      cloudId: 'cloud-1',
      correlationId: 'c-drift-3',
      changeId: created.value.id,
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;

    for (const item of before.value.items) {
      await harness.service.updateArtifactDisposition({
        cloudId: 'cloud-1',
        accountId: 'acc-maya',
        correlationId: 'c-drift-4',
        changeId: created.value.id,
        artifactId: item.id,
        disposition: 'affected',
        rationale: 'Assessed at rev A',
      });
    }

    harness.setDriftState({
      'jira_work_item:ENG-1': {
        exists: true,
        lastModifiedAt: '2026-01-01T00:00:00.000Z',
      },
      'confluence_page:9001': {
        exists: true,
        lastModifiedAt: '2026-01-03T00:00:00.000Z',
        contentRevision: '2',
      },
      'external_link:https://example.test/spec': { exists: true },
    });

    const drift = await harness.service.checkChangeDrift({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-drift-5',
      changeId: created.value.id,
    });
    expect(drift.ok).toBe(true);
    if (!drift.ok) return;
    expect(drift.value.changedCount).toBe(1);
    expect(drift.value.stale).toBe(true);
    expect(drift.value.coverageStatus).toBe('stale');
    expect(drift.value.findings[0]?.artifactRef).toBe('9001');
    expect(drift.value.findings[0]?.reasons).toContain('content');

    const staleChange = await harness.service.getChange({
      cloudId: 'cloud-1',
      correlationId: 'c-drift-6',
      changeId: created.value.id,
    });
    expect(staleChange.ok).toBe(true);
    if (!staleChange.ok) return;
    expect(staleChange.value.coverageStatus).toBe('stale');

    // Selective re-scan: 9001 changed, ENG-1 stays assessed, external link removed.
    harness.setDirectCandidates([
      {
        artifactType: 'jira_work_item',
        artifactRef: 'ENG-1',
        relationships: ['implements'],
        source: 'link_scan',
      },
      {
        artifactType: 'confluence_page',
        artifactRef: '9001',
        relationships: ['documents'],
        source: 'link_scan',
      },
    ]);

    const rescan = await harness.service.startScan({
      cloudId: 'cloud-1',
      accountId: 'acc-maya',
      correlationId: 'c-drift-7',
      changeId: created.value.id,
      mode: 'changed',
    });
    expect(rescan.ok).toBe(true);
    if (!rescan.ok) return;

    const rescanPayload =
      harness.enqueued.find((entry) => entry.runId === rescan.value.run.id) ?? harness.enqueued[1];
    const rescanned = await harness.service.processScanBatch(rescanPayload);
    expect(rescanned.ok).toBe(true);

    const after = await harness.service.listImpactArtifacts({
      cloudId: 'cloud-1',
      correlationId: 'c-drift-8',
      changeId: created.value.id,
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;

    const page = after.value.items.find((item) => item.artifactRef === '9001');
    const jira = after.value.items.find((item) => item.artifactRef === 'ENG-1');
    const removed = after.value.items.find(
      (item) => item.artifactRef === 'https://example.test/spec',
    );
    expect(page?.disposition).toBe('unknown');
    expect(page?.accessStatusSource).toBe('scan');
    expect(jira?.disposition).toBe('affected');
    expect(removed?.accessStatus).toBe('missing');

    const refreshed = await harness.service.getChange({
      cloudId: 'cloud-1',
      correlationId: 'c-drift-9',
      changeId: created.value.id,
    });
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) return;
    expect(refreshed.value.coverageStatus).not.toBe('stale');
  });

  it('constructs real cloudId/issueId ARIs, resolves multi-hop Confluence pages & owners, and redacts restricted graph nodes', async () => {
    const requestedIssueAris: string[] = [];
    const requestedPageAris: string[] = [];

    const { api } = createMockForgeApi((call) => {
      if (call.product === 'jira') {
        if (call.path.startsWith('/rest/api/3/issue/ENGS-40/remotelink')) {
          return {
            status: 200,
            body: [
              {
                id: 1,
                relationship: 'documents',
                object: {
                  url: 'https://one-atlas-ixbx.atlassian.net/wiki/spaces/ENG/pages/9001/Spec',
                  title: 'Thermal Mount Spec',
                },
              },
            ],
          };
        }
        if (call.path.startsWith('/rest/api/3/issue/ENGS-40')) {
          return {
            status: 200,
            body: {
              id: '66435',
              key: 'ENGS-40',
              fields: {
                summary: 'Upgrade 800V Inverter Housing Thermal Mount',
                issuetype: { id: '10010', name: 'ECO' },
                project: { id: '10001', key: 'ENGS' },
                issuelinks: [],
              },
            },
          };
        }
      }

      if (call.product === 'teamwork-graph') {
        const parsed = JSON.parse(call.init?.body ?? '{}') as {
          operationName?: string;
          variables?: { issueAri?: string; pageAri?: string; childAfter?: string };
        };
        if (parsed.operationName === 'changeproof_discoverIssueContext') {
          if (parsed.variables?.issueAri) {
            requestedIssueAris.push(parsed.variables.issueAri);
          }
          if (parsed.variables?.childAfter === 'c-1') {
            return { status: 200, body: TWG_ISSUE_CONTEXT_PAGE_2_FIXTURE };
          }
          return { status: 200, body: TWG_ISSUE_CONTEXT_PAGE_1_FIXTURE };
        }
        if (parsed.operationName === 'changeproof_discoverConfluenceContext') {
          if (parsed.variables?.pageAri) {
            requestedPageAris.push(parsed.variables.pageAri);
          }
          return { status: 200, body: TWG_CONFLUENCE_CONTEXT_FIXTURE };
        }
      }

      return { status: 404, body: { errorMessages: ['Not found'] } };
    });

    const adapter = createIntegrationAdapter({ api });
    const port = createIntegrationDiscoveryPort(adapter);
    const direct = await port.discoverDirectLinks(
      { correlationId: 'c-twg-live-1' },
      { changeId: 'chg-1', jiraIssueKey: 'ENGS-40' },
    );
    const graph = await port.discoverGraphLinks(
      { correlationId: 'c-twg-live-1', cloudId: '3a78153d-927a-4d2a-8826-5bf3de0dc467' },
      { changeId: 'chg-1', jiraIssueKey: 'ENGS-40' },
    );

    expect(requestedIssueAris).toContain(
      'ari:cloud:jira:3a78153d-927a-4d2a-8826-5bf3de0dc467:issue/66435',
    );
    expect(requestedPageAris).toContain(
      'ari:cloud:confluence:3a78153d-927a-4d2a-8826-5bf3de0dc467:page/9001',
    );
    expect(graph.partial).toBe(false);
    expect(graph.missingScopes).toEqual([]);

    const merged = mergeAndSortCandidates(direct, graph.candidates);
    const seedPage = merged.find((c) => c.artifactRef === '9001');
    const secondHopPage = merged.find((c) => c.artifactRef === '9002');
    const childIssue = merged.find((c) => c.artifactRef === 'ENGS-41');
    const pr = merged.find((c) => c.artifactRef === 'https://github.com/org/repo/pull/101');
    const goal = merged.find(
      (c) => c.artifactRef === 'https://example.atlassian.net/o/site-1/goal/goal-1',
    );

    // Seed page retains link_scan attribution while preserving TWG-resolved page owner.
    expect(seedPage?.source).toBe('link_scan');
    expect(seedPage?.graphOwnerId).toBe('acc-seed-owner');

    // 2nd-hop Confluence page discovered exclusively by Teamwork Graph.
    expect(secondHopPage?.source).toBe('graph_scan');
    expect(secondHopPage?.graphOwnerId).toBe('acc-sop-owner');
    expect(secondHopPage?.preclassified).toBeUndefined();

    expect(childIssue?.source).toBe('graph_scan');
    expect(childIssue?.relationships).toEqual(['implements']);
    expect(childIssue?.graphOwnerId).toBe('acc-child');

    // TWG-authenticated dev artifacts & goals keep readable titles and owners.
    expect(pr?.source).toBe('graph_scan');
    expect(pr?.preclassified?.accessStatus).toBe('available');
    expect(pr?.preclassified?.title).toBe('PR: Adjust EV-HSG-550 mount clearance');
    expect(pr?.preclassified?.ownerId).toBe('acc-pr-author');

    expect(goal?.source).toBe('graph_scan');
    expect(goal?.preclassified?.title).toBe('Goal (GOAL-12): Zero thermal derating in Q4');
    expect(goal?.preclassified?.ownerId).toBe('acc-goal-owner');

    // Run full scan pipeline where 9001 is available (TWG owner wins over editor) and 9002 is restricted (NFR-034 redacted).
    const { db, raw } = createMigrationTestDb();
    seedConfigAndPart(raw, '3a78153d-927a-4d2a-8826-5bf3de0dc467');
    const progressStore = createInMemoryProgressStore();
    const enqueued: ScanBatchEventPayload[] = [];
    const changeService = createChangeImpactService({
      db,
      discovery: port,
      readability: {
        async probe(input) {
          if (input.artifactRef === '9001') {
            return {
              accessStatus: 'available',
              accessStatusCheckedAt: '2026-12-07T00:00:00.000Z',
              accessStatusSource: 'scan',
              accessStatusContext: 'user',
              title: 'Thermal Mount Spec',
              ownerId: 'acc-last-editor',
            };
          }
          return {
            accessStatus: 'restricted',
            accessStatusCheckedAt: '2026-12-07T00:00:00.000Z',
            accessStatusSource: 'scan',
            accessStatusContext: 'user',
          };
        },
      },
      scanProgress: progressStore,
      rateLimiter: createInMemoryRateLimiter(),
      asyncDispatcher: {
        async enqueueScanBatch(p) {
          enqueued.push(p);
        },
      },
      configRules: createSqlConfigRulePort(db),
      now: () => '2026-12-07T00:00:00.000Z',
    });

    const change = await changeService.createChange({
      cloudId: '3a78153d-927a-4d2a-8826-5bf3de0dc467',
      accountId: 'acc-maya',
      correlationId: 'c-twg-scan-1',
      jiraIssueKey: 'ENGS-40',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Upgrade 800V Inverter Housing Thermal Mount',
      description: 'Updating mounting tolerances on EV-HSG-550-REV-B',
      changeType: 'design',
      partId: 'part-1',
      reason: 'Thermal improvement',
      ownerId: 'acc-maya',
      riskLevel: 'high',
    });
    if (!change.ok) throw new Error('Expected change creation to succeed');

    const started = await changeService.startScan({
      cloudId: '3a78153d-927a-4d2a-8826-5bf3de0dc467',
      accountId: 'acc-maya',
      correlationId: 'c-twg-scan-2',
      changeId: change.value.id,
    });
    expect(started.ok).toBe(true);
    while (enqueued.length > 0) {
      const batch = enqueued.shift()!;
      await changeService.processScanBatch(batch);
    }

    const saved = await changeService.listImpactArtifacts({
      cloudId: '3a78153d-927a-4d2a-8826-5bf3de0dc467',
      correlationId: 'c-twg-scan-3',
      changeId: change.value.id,
      limit: 50,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const savedSeed = saved.value.items.find((a) => a.artifactRef === '9001');
    const savedRestricted = saved.value.items.find((a) => a.artifactRef === '9002');
    const savedPr = saved.value.items.find(
      (a) => a.artifactRef === 'https://github.com/org/repo/pull/101',
    );

    expect(savedSeed?.ownerId).toBe('acc-seed-owner');
    expect(savedRestricted?.accessStatus).toBe('restricted');
    expect(savedRestricted?.title).toBeUndefined();
    expect(savedRestricted?.ownerId).toBeUndefined();
    expect(savedPr?.accessStatus).toBe('available');
    expect(savedPr?.title).toBe('PR: Adjust EV-HSG-550 mount clearance');
    expect(savedPr?.ownerId).toBe('acc-pr-author');
  });

  it('preserves prefetchedProbes across flushLiveDiscovery and probing transitions in async scan batches', async () => {
    const { db, raw } = createMigrationTestDb();
    seedConfigAndPart(raw, '3a78153d-927a-4d2a-8826-5bf3de0dc467');
    const scanProgress = createInMemoryProgressStore();
    const enqueued: ScanBatchEventPayload[] = [];
    let asyncPhase = false;

    const changeService = createChangeImpactService({
      db,
      discovery: {
        async discoverDirectLinks() {
          return [
            {
              artifactType: 'confluence_page',
              artifactRef: '13533185',
              relationships: ['references'],
              source: 'link_scan',
            },
          ];
        },
        async discoverGraphLinks() {
          return {
            candidates: [
              {
                artifactType: 'confluence_page',
                artifactRef: '13697025',
                relationships: ['documents'],
                source: 'graph_scan',
              },
            ],
            partial: false,
            missingScopes: [],
          };
        },
      },
      readability: {
        async probe(input) {
          if (asyncPhase) {
            return {
              accessStatus: 'unavailable',
              accessStatusCheckedAt: '2026-12-22T05:00:00Z',
              accessStatusSource: 'scan',
              accessStatusContext: 'user',
            };
          }
          return {
            accessStatus: 'available',
            accessStatusCheckedAt: '2026-12-22T05:00:00Z',
            accessStatusSource: 'scan',
            accessStatusContext: 'user',
            title:
              input.artifactRef === '13533185'
                ? 'ECN-2026-044 Spec'
                : 'Material Qualification Matrix',
          };
        },
      },
      scanProgress,
      rateLimiter: createInMemoryRateLimiter(),
      asyncDispatcher: {
        async enqueueScanBatch(payload) {
          enqueued.push(payload);
        },
      },
      configRules: createSqlConfigRulePort(db),
      now: () => '2026-12-22T05:00:00Z',
    });

    const change = await changeService.createChange({
      cloudId: '3a78153d-927a-4d2a-8826-5bf3de0dc467',
      accountId: 'acc-maya',
      correlationId: 'c-prefetch-1',
      jiraIssueKey: 'ENGS-72',
      projectId: '10001',
      issueTypeId: '10010',
      title: 'Qualify TIM2 pad',
      description: 'Updating TIM2 pad',
      changeType: 'material',
      partId: 'part-1',
      reason: 'Eliminate thermal throttling',
      ownerId: 'acc-maya',
      riskLevel: 'high',
    });
    expect(change.ok).toBe(true);
    if (!change.ok) return;

    const started = await changeService.startScan({
      cloudId: '3a78153d-927a-4d2a-8826-5bf3de0dc467',
      accountId: 'acc-maya',
      correlationId: 'c-prefetch-2',
      changeId: change.value.id,
    });
    expect(started.ok).toBe(true);

    // Simulate async Forge event worker lacking user auth context.
    asyncPhase = true;
    while (enqueued.length > 0) {
      const batch = enqueued.shift()!;
      await changeService.processScanBatch(batch);
    }

    const saved = await changeService.listImpactArtifacts({
      cloudId: '3a78153d-927a-4d2a-8826-5bf3de0dc467',
      correlationId: 'c-prefetch-3',
      changeId: change.value.id,
      limit: 50,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const directPage = saved.value.items.find((a) => a.artifactRef === '13533185');
    const graphPage = saved.value.items.find((a) => a.artifactRef === '13697025');
    expect(directPage?.accessStatus).toBe('available');
    expect(directPage?.title).toBe('ECN-2026-044 Spec');
    expect(graphPage?.accessStatus).toBe('available');
    expect(graphPage?.title).toBe('Material Qualification Matrix');
  });
});
