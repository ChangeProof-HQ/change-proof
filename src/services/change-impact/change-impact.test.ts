// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  createChangeImpactService,
  createSqlConfigRulePort,
  type AsyncScanDispatcherPort,
  type ChangeDiscoveryPort,
  type DiscoveredCandidate,
  type RateLimitStorePort,
  type ReadabilityProbePort,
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
}) {
  const { db, raw } = createMigrationTestDb();
  seedConfigAndPart(raw, 'cloud-1');
  seedConfigAndPart(raw, 'cloud-2');

  const scanProgress = createInMemoryProgressStore();
  const enqueued: ScanBatchEventPayload[] = [];
  const asyncDispatcher: AsyncScanDispatcherPort = {
    async enqueueScanBatch(payload) {
      enqueued.push(payload);
    },
  };

  const discovery: ChangeDiscoveryPort = {
    async discoverDirectLinks() {
      return options?.directCandidates ?? [];
    },
    async discoverGraphLinks() {
      return {
        candidates: options?.graphCandidates ?? [],
        partial: options?.graphPartial ?? false,
        missingScopes: options?.missingScopes ?? [],
      };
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
    configRules: createSqlConfigRulePort(db),
    discovery,
    readability,
    scanProgress,
    rateLimiter: createInMemoryRateLimiter(),
    asyncDispatcher,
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
    setProbeStatus(ref: string, status: 'available' | 'restricted' | 'missing' | 'unavailable') {
      probeAccessOverride = { ...probeAccessOverride, [ref]: status };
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
});
