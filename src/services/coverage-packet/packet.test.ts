// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { AccessStatus, ArtifactDisposition, CoverageRunStatus } from '../change-impact';
import {
  createCoveragePacketService,
  type ChangeCoverageReadPort,
  type ChangeRecord,
  type ConfluencePacketPort,
  type CoverageConfigPort,
  type ImpactArtifact,
  type PacketAuditPort,
  type PartReadPort,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';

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

function seedChangeAndRun(
  raw: DatabaseSync,
  options: { cloudId?: string; changeId?: string; runId?: string } = {},
): void {
  const cloudId = options.cloudId ?? 'cloud-1';
  const changeId = options.changeId ?? 'chg-1';
  const runId = options.runId ?? 'run-1';
  const now = '2026-01-01T00:00:00.000Z';

  raw
    .prepare(
      `INSERT INTO part_record (
        cloud_id, id, part_number, name, lifecycle_status, owner_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(cloudId, 'part-1', 'PN-100', 'Bracket', 'active', 'acc-1', now, now);

  raw
    .prepare(
      `INSERT INTO change_record (
        cloud_id, id, jira_issue_key, project_id, title, description, change_type,
        part_id, reason, disposition, status, owner_id, created_by, implementation_date,
        risk_level, coverage_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cloudId,
      changeId,
      'ECO-42',
      '10001',
      'Bracket Thickness Update',
      'Increase wall thickness',
      'design',
      'part-1',
      'Fatigue margin',
      'pending',
      'assessing',
      'acc-darius',
      'acc-maya',
      '2026-08-01',
      'high',
      'complete',
      now,
      now,
    );

  raw
    .prepare(
      `INSERT INTO coverage_run (
        cloud_id, id, change_id, status, started_at, completed_at, scanner_version,
        artifact_count, decided_count, gap_count, coverage_percent, triggered_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(cloudId, runId, changeId, 'complete', now, now, '1.0.0', 2, 2, 0, 100, 'acc-maya', now);
}

function makeChange(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: 'chg-1',
    jiraIssueKey: 'ECO-42',
    projectId: '10001',
    title: 'Bracket Thickness Update',
    description: 'Increase wall thickness',
    changeType: 'design',
    partId: 'part-1',
    reason: 'Fatigue margin',
    disposition: 'pending',
    status: 'assessing',
    ownerId: 'acc-darius',
    createdBy: 'acc-maya',
    implementationDate: '2026-08-01',
    riskLevel: 'high',
    coverageStatus: 'complete',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeArtifact(overrides: Partial<ImpactArtifact> = {}): ImpactArtifact {
  return {
    id: 'art-1',
    changeId: 'chg-1',
    artifactType: 'confluence_page',
    artifactRef: 'page-101',
    title: 'CAD Spec Rev B',
    relationships: ['specifies'],
    accessStatus: 'available',
    accessStatusCheckedAt: '2026-01-01T00:00:00.000Z',
    accessStatusSource: 'scan',
    accessStatusContext: 'user',
    disposition: 'affected',
    severity: 'high',
    ownerId: 'acc-maya',
    requiredAction: 'Update drawing rev C',
    evidenceUrl: 'https://example.atlassian.net/wiki/spaces/ENG/pages/101',
    source: 'link_scan',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makePorts(state: {
  change: ChangeRecord;
  artifacts: ImpactArtifact[];
  latestRun: { runId: string; status: CoverageRunStatus; partialReasons: string[] } | null;
  part?: { id: string; partNumber: string; name: string } | null;
  confluencePacketPort?: ConfluencePacketPort;
}): {
  changeReadPort: ChangeCoverageReadPort;
  configPort: CoverageConfigPort;
  partReadPort: PartReadPort;
  confluencePacketPort?: ConfluencePacketPort;
} {
  return {
    changeReadPort: {
      async getChange() {
        return { ok: true, value: state.change };
      },
      async listAllArtifacts() {
        return { ok: true, value: state.artifacts };
      },
      async getLatestRunStatus() {
        return { ok: true, value: state.latestRun };
      },
    },
    configPort: {
      async getThresholds() {
        return { ok: true, value: { coverageThreshold: 80, staleDocumentDays: 90 } };
      },
    },
    partReadPort: {
      async getPart() {
        return {
          ok: true,
          value:
            state.part !== undefined
              ? state.part
              : { id: 'part-1', partNumber: 'PN-100', name: 'Bracket' },
        };
      },
    },
    ...(state.confluencePacketPort ? { confluencePacketPort: state.confluencePacketPort } : {}),
  };
}

describe('CoveragePacketService — CCB Packet, Versioning & PDF Export (FEAT-004, NFR-034)', () => {
  it('blocks packet generation when implementationDate or scan run is missing', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    const noDateService = createCoveragePacketService({
      db,
      ...makePorts({
        change: makeChange({ implementationDate: undefined }),
        artifacts: [makeArtifact()],
        latestRun: { runId: 'run-1', status: 'complete', partialReasons: [] },
      }),
    });

    const noDateRes = await noDateService.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(noDateRes.ok).toBe(false);
    if (!noDateRes.ok) {
      expect(noDateRes.error.code).toBe('VALIDATION_ERROR');
      expect(noDateRes.error.message).toMatch(/implementation date/i);
    }

    const noScanService = createCoveragePacketService({
      db,
      ...makePorts({
        change: makeChange(),
        artifacts: [makeArtifact()],
        latestRun: null,
      }),
    });

    const noScanRes = await noScanService.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(noScanRes.ok).toBe(false);
    if (!noScanRes.ok) {
      expect(noScanRes.error.code).toBe('VALIDATION_ERROR');
      expect(noScanRes.error.message).toMatch(/scan/i);
    }
  });

  it('generates versioned packets idempotently and supersedes on register, gap, or implementationDate changes', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    let clock = '2026-02-01T10:00:00.000Z';
    let seq = 0;
    const state = {
      change: makeChange(),
      artifacts: [makeArtifact()],
      latestRun: { runId: 'run-1', status: 'complete' as CoverageRunStatus, partialReasons: [] },
    };

    const service = createCoveragePacketService({
      db,
      ...makePorts(state),
      now: () => clock,
      generateId: () => `id-${++seq}`,
    });

    // First generation -> v1 draft
    const v1 = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(v1.ok).toBe(true);
    if (!v1.ok) return;
    expect(v1.value.packet.version).toBe(1);
    expect(v1.value.packet.status).toBe('draft');
    expect(v1.value.isSuperseded).toBe(false);
    expect(v1.value.evidenceLinks).toHaveLength(1);

    // Repeated generation with unchanged register -> idempotent, still v1
    clock = '2026-02-01T10:05:00.000Z';
    const v1Again = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(v1Again.ok).toBe(true);
    if (!v1Again.ok) return;
    expect(v1Again.value.packet.id).toBe(v1.value.packet.id);
    expect(v1Again.value.packet.version).toBe(1);

    // Issue v1
    const issuedV1 = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(issuedV1.ok).toBe(true);
    if (!issuedV1.ok) return;
    expect(issuedV1.value.packet.status).toBe('issued');

    // Change implementationDate after issue -> v1 becomes Superseded automatically
    clock = '2026-02-01T11:00:00.000Z';
    state.change = makeChange({
      implementationDate: '2026-09-01',
      updatedAt: '2026-02-01T10:30:00.000Z',
    });

    const v1AfterDateChange = await service.getPacket({
      cloudId: 'cloud-1',
      changeId: 'chg-1',
    });
    expect(v1AfterDateChange.ok).toBe(true);
    if (!v1AfterDateChange.ok) return;
    expect(v1AfterDateChange.value.packet.status).toBe('superseded');
    expect(v1AfterDateChange.value.isSuperseded).toBe(true);

    // Generating again creates v2
    const v2 = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(v2.ok).toBe(true);
    if (!v2.ok) return;
    expect(v2.value.packet.version).toBe(2);
    expect(v2.value.packet.status).toBe('draft');

    // Register artifact update supersedes v2
    clock = '2026-02-01T12:00:00.000Z';
    state.artifacts = [
      makeArtifact({
        disposition: 'not_affected' as ArtifactDisposition,
        updatedAt: '2026-02-01T11:30:00.000Z',
      }),
    ];

    const listRes = await service.listPackets({ cloudId: 'cloud-1', changeId: 'chg-1' });
    expect(listRes.ok).toBe(true);
    if (!listRes.ok) return;
    expect(listRes.value.map((p) => [p.version, p.status])).toEqual([
      [2, 'superseded'],
      [1, 'superseded'],
    ]);

    // Cross-tenant isolation check (NFR-024)
    const crossTenant = await service.getPacket({ cloudId: 'cloud-other', changeId: 'chg-1' });
    expect(crossTenant.ok).toBe(false);
    if (!crossTenant.ok) {
      expect(crossTenant.error.code).toBe('NOT_FOUND');
    }
  });

  it('requests approval at issue time through the notification port (FEAT-012)', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    let seq = 0;
    const state = {
      change: makeChange(),
      artifacts: [makeArtifact()],
      latestRun: { runId: 'run-1', status: 'complete' as CoverageRunStatus, partialReasons: [] },
    };
    const ports = makePorts(state);
    const approvalRequests: Array<{
      changeId: string;
      packetId: string;
      recipientIds: string[];
    }> = [];

    const service = createCoveragePacketService({
      db,
      ...ports,
      configPort: {
        ...ports.configPort,
        async getApprovalPolicy() {
          return {
            ok: true,
            value: {
              rules: {},
              defaultVotingDays: 3,
              roleAssignees: {
                engineering: ['acc-eng'],
                quality: ['acc-quality'],
              },
            },
          };
        },
      },
      notifications: {
        async approvalRequested(params) {
          approvalRequests.push({
            changeId: params.changeId,
            packetId: params.packetId,
            recipientIds: params.recipientIds,
          });
        },
      },
      now: () => '2026-02-01T10:00:00.000Z',
      generateId: () => `id-${++seq}`,
    });

    const generated = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(generated.ok).toBe(true);

    const issued = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(approvalRequests).toHaveLength(1);
    expect(approvalRequests[0]?.changeId).toBe('chg-1');
    expect(approvalRequests[0]?.packetId).toBe(issued.value.packet.id);
    expect([...(approvalRequests[0]?.recipientIds ?? [])].sort()).toEqual([
      'acc-eng',
      'acc-quality',
    ]);
  });

  it('requires a recorded reason to issue a stale packet and records it as an audit event', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    let clock = '2026-02-01T10:00:00.000Z';
    let seq = 0;
    const state = {
      change: makeChange(),
      artifacts: [makeArtifact()],
      latestRun: { runId: 'run-1', status: 'complete' as CoverageRunStatus, partialReasons: [] },
    };
    const auditEvents: Array<Parameters<PacketAuditPort['recordPacketEvent']>[0]> = [];
    const packetAuditPort: PacketAuditPort = {
      async recordPacketEvent(params) {
        auditEvents.push(params);
        return { ok: true, value: undefined };
      },
    };

    const service = createCoveragePacketService({
      db,
      ...makePorts(state),
      packetAuditPort,
      now: () => clock,
      generateId: () => `id-${++seq}`,
    });

    const generated = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(generated.ok).toBe(true);

    // A linked artifact and the change itself changed after generation.
    clock = '2026-03-02T00:00:00.000Z';
    state.change = makeChange({
      coverageStatus: 'stale',
      updatedAt: '2026-03-01T00:00:00.000Z',
    });
    state.artifacts = [
      makeArtifact({
        updatedAt: '2026-03-01T00:00:00.000Z',
        lastVerifiedAt: '2026-03-01T00:00:00.000Z',
        accessStatusSource: 'drift_check',
      }),
    ];

    const blocked = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('CONFLICT');
      expect(blocked.error.message).toMatch(/stale|override/i);
    }

    const overridden = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
      staleOverrideReason: 'Board accepted the stale register on 2026-03-02.',
    });
    expect(overridden.ok).toBe(true);
    if (!overridden.ok) return;
    expect(overridden.value.packet.status).toBe('issued');
    expect(overridden.value.isStale).toBe(true);
    expect(overridden.value.isSuperseded).toBe(false);

    const overrideEvent = auditEvents.find(
      (event) => event.reason === 'Board accepted the stale register on 2026-03-02.',
    );
    expect(overrideEvent?.action).toBe('packet_issued');
    expect(overrideEvent?.afterStatus).toBe('issued');
  });

  it('blocks a packet generated while coverage is already stale and records the override exactly once (FEAT-011)', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    const clock = '2026-02-01T10:00:00.000Z';
    const reason = 'Board accepted the stale register on 2026-02-01.';

    // Drift marked the change stale before the packet existed, so the packet
    // snapshot matches the latest run and supersession detection stays false.
    const state = {
      change: makeChange({ coverageStatus: 'stale' }),
      artifacts: [makeArtifact({ updatedAt: '2026-01-15T00:00:00.000Z' })],
      latestRun: { runId: 'run-1', status: 'complete' as CoverageRunStatus, partialReasons: [] },
    };
    const auditEvents: Array<Parameters<PacketAuditPort['recordPacketEvent']>[0]> = [];

    const service = createCoveragePacketService({
      db,
      ...makePorts(state),
      packetAuditPort: {
        async recordPacketEvent(params) {
          auditEvents.push(params);
          return { ok: true, value: undefined };
        },
      },
      now: () => clock,
      generateId: () => 'id-1',
    });

    const generated = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    expect(generated.value.isStale).toBe(true);
    expect(generated.value.isSuperseded).toBe(false);

    const blocked = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('CONFLICT');
      expect(blocked.error.message).toMatch(/stale|override/i);
    }

    const overridden = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
      staleOverrideReason: reason,
    });
    expect(overridden.ok).toBe(true);
    if (!overridden.ok) return;
    expect(overridden.value.packet.status).toBe('issued');
    expect(overridden.value.isStale).toBe(true);
    expect(overridden.value.isSuperseded).toBe(false);

    const reasonEvents = auditEvents.filter((event) => event.reason === reason);
    expect(reasonEvents).toHaveLength(1);
    expect(reasonEvents[0]?.action).toBe('packet_issued');
    expect(reasonEvents[0]?.afterStatus).toBe('issued');
  });

  it('blocks issuing a superseded non-stale packet without an override reason (FEAT-011)', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    let clock = '2026-02-01T10:00:00.000Z';
    const state = {
      change: makeChange(),
      artifacts: [makeArtifact()],
      latestRun: { runId: 'run-1', status: 'complete' as CoverageRunStatus, partialReasons: [] },
    };

    const service = createCoveragePacketService({
      db,
      ...makePorts(state),
      now: () => clock,
      generateId: () => 'id-1',
    });

    const generated = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(generated.ok).toBe(true);

    // The implementation date moves after generation; coverage is still complete.
    clock = '2026-02-01T11:00:00.000Z';
    state.change = makeChange({
      implementationDate: '2026-09-01',
      updatedAt: '2026-02-01T10:30:00.000Z',
    });

    const blocked = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('CONFLICT');
      expect(blocked.error.message).toMatch(/stale|override/i);
    }

    const packetRes = await service.listPackets({ cloudId: 'cloud-1', changeId: 'chg-1' });
    expect(packetRes.ok).toBe(true);
    if (!packetRes.ok) return;
    expect(packetRes.value[0]?.status).toBe('superseded');
  });

  it('issues a non-stale packet without an override reason (FEAT-011)', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    const auditEvents: Array<Parameters<PacketAuditPort['recordPacketEvent']>[0]> = [];
    const service = createCoveragePacketService({
      db,
      ...makePorts({
        change: makeChange(),
        artifacts: [makeArtifact()],
        latestRun: { runId: 'run-1', status: 'complete', partialReasons: [] },
      }),
      packetAuditPort: {
        async recordPacketEvent(params) {
          auditEvents.push(params);
          return { ok: true, value: undefined };
        },
      },
      now: () => '2026-02-01T10:00:00.000Z',
      generateId: () => 'id-1',
    });

    const generated = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(generated.ok).toBe(true);

    const issued = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.value.packet.status).toBe('issued');
    expect(issued.value.isStale).toBe(false);

    const issuedEvents = auditEvents.filter((event) => event.action === 'packet_issued');
    expect(issuedEvents).toHaveLength(1);
    expect(issuedEvents[0]?.reason).toBeUndefined();
  });

  it('shows Conditional banner, redacts restricted/missing artifacts, warns on retrospective dates, and marks missing parts', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    const sentinelTitle = 'CONFIDENTIAL_RESTRICTED_TITLE_999';
    const sentinelUrl = 'https://secret.example.com/restricted-doc';

    const service = createCoveragePacketService({
      db,
      ...makePorts({
        change: makeChange({ implementationDate: '2025-01-15' }), // Past relative to 2026-02-01
        artifacts: [
          makeArtifact(),
          makeArtifact({
            id: 'art-restricted',
            artifactRef: 'page-secret-403',
            title: sentinelTitle,
            accessStatus: 'restricted' as AccessStatus,
            disposition: 'unknown',
            requiredAction: 'SECRET_ACTION_SHOULD_NOT_LEAK',
            evidenceUrl: sentinelUrl,
          }),
        ],
        latestRun: { runId: 'run-1', status: 'complete', partialReasons: [] },
        part: null, // Deleted part record
      }),
      now: () => '2026-02-01T10:00:00.000Z',
    });

    // Calculate coverage first so open gap exists
    await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
      runId: 'run-1',
    });

    const pkt = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(pkt.ok).toBe(true);
    if (!pkt.ok) return;

    expect(pkt.value.isConditional).toBe(true);
    expect(pkt.value.conditionalReasons.length).toBeGreaterThanOrEqual(2);
    expect(pkt.value.isRetrospective).toBe(true);
    expect(pkt.value.retrospectiveWarning).toMatch(/2025-01-15/);
    expect(pkt.value.part.status).toBe('missing');
    expect(pkt.value.part.partNumber).toBe('Missing');

    // Sentinel leak check (NFR-034)
    const serialized = JSON.stringify(pkt.value);
    expect(serialized).not.toContain(sentinelTitle);
    expect(serialized).not.toContain(sentinelUrl);
    expect(serialized).not.toContain('SECRET_ACTION_SHOULD_NOT_LEAK');
    expect(pkt.value.coverageStatement.unreadableArtifacts).toHaveLength(1);
    expect(pkt.value.coverageStatement.unreadableArtifacts[0]?.artifactRef).toBe('page-secret-403');

    // PDF export must also redact sentinel and include working evidence links for available artifacts
    const pdfRes = await service.exportPacketPdf({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(pdfRes.ok).toBe(true);
    if (!pdfRes.ok) return;
    expect(pdfRes.value.mimeType).toBe('application/pdf');
    expect(pdfRes.value.linkCount).toBe(1);

    const pdfText = Buffer.from(pdfRes.value.contentBase64, 'base64').toString('utf8');
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdfText).toContain('/Subtype /Link');
    expect(pdfText).toContain('https://example.atlassian.net/wiki/spaces/ENG/pages/101');
    expect(pdfText).not.toContain(sentinelTitle);
    expect(pdfText).not.toContain(sentinelUrl);
  });

  it('summarizes registers above 200 rows with CSV attachment and queues when Confluence is unavailable', async () => {
    const { db, raw } = createMigrationTestDb();
    seedChangeAndRun(raw);

    const manyArtifacts: ImpactArtifact[] = Array.from({ length: 205 }, (_, i) =>
      makeArtifact({
        id: `art-${String(i + 1).padStart(3, '0')}`,
        artifactRef: `ENG-${i + 1}`,
        title: `Artifact ${i + 1}`,
      }),
    );

    const service = createCoveragePacketService({
      db,
      ...makePorts({
        change: makeChange(),
        artifacts: manyArtifacts,
        latestRun: { runId: 'run-1', status: 'complete', partialReasons: [] },
        confluencePacketPort: {
          async publishPacketPage() {
            return {
              ok: false,
              error: {
                code: 'DEPENDENCY_UNAVAILABLE',
                message: 'Confluence is temporarily unavailable.',
              },
            };
          },
        },
      }),
      now: () => '2026-02-01T10:00:00.000Z',
    });

    const gen = await service.generatePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(gen.ok).toBe(true);
    if (!gen.ok) return;

    expect(gen.value.totalArtifactCount).toBe(205);
    expect(gen.value.artifactSummary).toHaveLength(200);
    expect(gen.value.registerTruncated).toBe(true);
    expect(gen.value.registerCsv).toBeDefined();
    expect(gen.value.registerCsv!.split('\n')).toHaveLength(206); // header + 205 rows

    const issued = await service.issuePacket({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.value.packet.status).toBe('issued');
    expect(issued.value.confluenceStatus).toBe('queued');
  });
});
