// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { AccessStatus, ArtifactDisposition, CoverageRunStatus } from '../change-impact';
import {
  calculateCoverage,
  createCoveragePacketService,
  detectGaps,
  type CertificationExpiryPort,
  type ChangeCoverageReadPort,
  type ChangeRecord,
  type CoverageConfigPort,
  type CoverageGap,
  type ImpactArtifact,
  type RegistryCoveragePort,
  type ServiceLogFields,
  type ServiceLogger,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';

function createMigrationTestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const migrationDir = resolve(process.cwd(), 'migrations');
  for (const file of readdirSync(migrationDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    raw.exec(readFileSync(resolve(migrationDir, file), 'utf8'));
  }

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

function seedChangeRow(raw: DatabaseSync, cloudId = 'cloud-1', changeId = 'chg-1'): void {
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
      'ECO-1',
      '10001',
      'Bracket Change',
      'Thickness update',
      'design',
      'part-1',
      'Fatigue improvement',
      'pending',
      'assessing',
      'acc-darius',
      'acc-maya',
      '2026-06-01T00:00:00.000Z',
      'high',
      'incomplete',
      now,
      now,
    );
}

function makeChange(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: 'chg-1',
    jiraIssueKey: 'ECO-1',
    projectId: '10001',
    title: 'Bracket Change',
    description: 'Thickness update',
    changeType: 'design',
    partId: 'part-1',
    reason: 'Fatigue improvement',
    disposition: 'pending',
    status: 'assessing',
    ownerId: 'acc-darius',
    createdBy: 'acc-maya',
    implementationDate: '2026-06-01T00:00:00.000Z',
    riskLevel: 'high',
    coverageStatus: 'incomplete',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeArtifact(overrides: Partial<ImpactArtifact> = {}): ImpactArtifact {
  return {
    id: 'art-1',
    changeId: 'chg-1',
    artifactType: 'jira_work_item',
    artifactRef: 'ENG-101',
    title: 'Readable Artifact',
    relationships: ['implements'],
    accessStatus: 'available',
    accessStatusCheckedAt: '2026-01-10T00:00:00.000Z',
    accessStatusSource: 'scan',
    accessStatusContext: 'user',
    disposition: 'affected',
    severity: 'medium',
    ownerId: 'acc-maya',
    lastVerifiedAt: '2026-01-10T00:00:00.000Z',
    source: 'link_scan',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('Pure coverage calculation and gap detection (FEAT-003, NFR-006, NFR-034)', () => {
  it('computes 95% coverage for 40 readable artifacts with 38 explicit dispositions and 2 unknown gaps', () => {
    const change = makeChange();
    const artifacts: ImpactArtifact[] = Array.from({ length: 40 }, (_, i) =>
      makeArtifact({
        id: `art-${i + 1}`,
        artifactRef: `ENG-${100 + i}`,
        disposition: i < 38 ? 'affected' : 'unknown',
      }),
    );

    const detected = detectGaps({
      change,
      artifacts,
      config: { coverageThreshold: 90, staleDocumentDays: 30 },
      referenceTime: '2026-01-15T00:00:00.000Z',
    });

    const gaps: CoverageGap[] = detected.map((d, idx) => ({
      id: `gap-${idx + 1}`,
      runId: 'run-1',
      changeId: change.id,
      gapType: d.gapType,
      ...(d.artifactRef ? { artifactRef: d.artifactRef } : {}),
      description: d.description,
      severity: d.severity,
      status: 'open',
      createdAt: '2026-01-15T00:00:00.000Z',
    }));

    const summary = calculateCoverage({
      change,
      artifacts,
      gaps,
      coverageThreshold: 90,
    });

    expect(summary.artifactCount).toBe(40);
    expect(summary.coveredCount).toBe(38);
    expect(summary.coveragePercent).toBe(95);
    expect(summary.meetsThreshold).toBe(true);
    expect(summary.openGapCount).toBe(2);
    expect(summary.isComplete).toBe(false);
    expect(summary.coverageStatus).toBe('incomplete');
    expect(summary.packetBlocked).toBe(true);
    expect(gaps.every((g) => g.gapType === 'missing_disposition')).toBe(true);
  });

  it('keeps non-available artifacts in the denominator and blocks completion even at 95%', () => {
    const change = makeChange();
    const artifacts: ImpactArtifact[] = [
      ...Array.from({ length: 38 }, (_, i) =>
        makeArtifact({
          id: `art-${i + 1}`,
          artifactRef: `ENG-${100 + i}`,
          disposition: 'not_affected',
        }),
      ),
      makeArtifact({
        id: 'art-39',
        artifactType: 'confluence_page',
        artifactRef: 'page-secret-1',
        title: undefined,
        accessStatus: 'restricted',
        disposition: 'affected', // even if somehow set, non-available cannot count as covered
      }),
      makeArtifact({
        id: 'art-40',
        artifactType: 'confluence_page',
        artifactRef: 'page-missing-1',
        title: undefined,
        accessStatus: 'missing',
        disposition: 'unknown',
      }),
    ];

    const detected = detectGaps({
      change,
      artifacts,
      config: { coverageThreshold: 90, staleDocumentDays: 30 },
      referenceTime: '2026-01-15T00:00:00.000Z',
    });

    const gaps: CoverageGap[] = detected.map((d, idx) => ({
      id: `gap-${idx + 1}`,
      runId: 'run-1',
      changeId: change.id,
      ...d,
      status: 'open',
      createdAt: '2026-01-15T00:00:00.000Z',
    }));

    const summary = calculateCoverage({
      change,
      artifacts,
      gaps,
      coverageThreshold: 90,
    });

    expect(summary.artifactCount).toBe(40);
    expect(summary.readableCount).toBe(38);
    expect(summary.unreadableCount).toBe(2);
    expect(summary.coveredCount).toBe(38);
    expect(summary.coveragePercent).toBe(95);
    expect(summary.openGapCount).toBe(2);
    expect(summary.isComplete).toBe(false);
    expect(summary.coverageStatus).toBe('incomplete');
    expect(gaps.map((g) => g.gapType)).toEqual(['unreadable_artifact', 'unreadable_artifact']);
  });

  it('handles 0 artifacts, threshold boundaries, and all-not-affected warning', () => {
    const change = makeChange();

    // 0 artifacts -> 0% and unlinked_artifact gap
    const emptyDetected = detectGaps({
      change,
      artifacts: [],
      config: { coverageThreshold: 90, staleDocumentDays: 30 },
      referenceTime: '2026-01-15T00:00:00.000Z',
    });
    expect(emptyDetected).toHaveLength(1);
    expect(emptyDetected[0]?.gapType).toBe('unlinked_artifact');

    const emptySummary = calculateCoverage({
      change,
      artifacts: [],
      gaps: [
        {
          id: 'g-1',
          runId: 'run-1',
          changeId: change.id,
          ...emptyDetected[0]!,
          status: 'open',
          createdAt: '2026-01-15T00:00:00.000Z',
        },
      ],
      coverageThreshold: 90,
    });
    expect(emptySummary.coveragePercent).toBe(0);
    expect(emptySummary.meetsThreshold).toBe(false);
    expect(emptySummary.packetBlocked).toBe(true);

    // Exactly at threshold (90%) with 0 open gaps -> Complete
    const atThresholdArtifacts = Array.from({ length: 10 }, (_, i) =>
      makeArtifact({
        id: `a-${i}`,
        artifactRef: `ENG-${i}`,
        disposition: i < 9 ? 'not_affected' : 'deferred',
      }),
    );
    const belowOrAt = calculateCoverage({
      change,
      artifacts: atThresholdArtifacts,
      gaps: [],
      coverageThreshold: 90,
    });
    expect(belowOrAt.coveragePercent).toBe(90);
    expect(belowOrAt.meetsThreshold).toBe(true);
    expect(belowOrAt.isComplete).toBe(true);
    expect(belowOrAt.coverageStatus).toBe('complete');
    expect(belowOrAt.packetBlocked).toBe(false);

    // Below threshold (89% < 90%) -> Incomplete and packet blocked
    const belowSummary = calculateCoverage({
      change,
      artifacts: atThresholdArtifacts,
      gaps: [],
      coverageThreshold: 91,
    });
    expect(belowSummary.meetsThreshold).toBe(false);
    expect(belowSummary.isComplete).toBe(false);
    expect(belowSummary.packetBlocked).toBe(true);

    // All artifacts marked not_affected -> 100% with warning
    const allNotAffected = [
      makeArtifact({ id: 'a-1', artifactRef: 'ENG-1', disposition: 'not_affected' }),
      makeArtifact({ id: 'a-2', artifactRef: 'ENG-2', disposition: 'not_affected' }),
    ];
    const notAffectedSummary = calculateCoverage({
      change,
      artifacts: allNotAffected,
      gaps: [],
      coverageThreshold: 90,
    });
    expect(notAffectedSummary.coveragePercent).toBe(100);
    expect(notAffectedSummary.allNotAffectedWarning).toBe(true);
    expect(notAffectedSummary.statementLines.some((l) => l.includes('Not Affected'))).toBe(true);
  });

  it('produces byte-identical output regardless of input order and ignores model-shaped fields', () => {
    const change = makeChange();
    const a1 = makeArtifact({ id: 'art-1', artifactRef: 'ENG-1', disposition: 'affected' });
    const a2 = makeArtifact({
      id: 'art-2',
      artifactRef: 'ENG-2',
      disposition: 'unknown',
      severity: 'high',
    });
    const g1: CoverageGap = {
      id: 'gap-1',
      runId: 'run-1',
      changeId: change.id,
      gapType: 'missing_disposition',
      artifactRef: 'ENG-2',
      description: 'Needs disposition',
      severity: 'high',
      status: 'open',
      createdAt: '2026-01-15T00:00:00.000Z',
    };
    const g2: CoverageGap = {
      id: 'gap-2',
      runId: 'run-1',
      changeId: change.id,
      gapType: 'missing_owner',
      artifactRef: 'ENG-1',
      description: 'Needs owner',
      severity: 'medium',
      status: 'open',
      createdAt: '2026-01-15T00:00:00.000Z',
    };

    const summaryForward = calculateCoverage({
      change,
      artifacts: [a1, a2],
      gaps: [g1, g2],
      coverageThreshold: 90,
    });

    const injectedModelShaped = {
      ...a2,
      modelSuggestedDisposition: 'not_affected',
      confidence: 0.99,
    } as ImpactArtifact;

    const summaryReversed = calculateCoverage({
      change,
      artifacts: [injectedModelShaped, a1],
      gaps: [g2, g1],
      coverageThreshold: 90,
    });

    expect(JSON.stringify(summaryReversed)).toBe(JSON.stringify(summaryForward));
  });

  it('emits unreadable gaps for all non-available statuses without leaking sentinel titles (NFR-034)', () => {
    const sentinel = 'TOP_SECRET_RESTRICTED_TITLE_SENTINEL';
    const statuses: AccessStatus[] = [
      'restricted',
      'missing',
      'unavailable',
      'unverified',
      'unknown',
    ];
    const change = makeChange();
    const artifacts = statuses.map((accessStatus, idx) =>
      makeArtifact({
        id: `art-${idx + 1}`,
        artifactType: 'confluence_page',
        artifactRef: `page-${idx + 1}`,
        title: sentinel,
        accessStatus,
        disposition: 'unknown' as ArtifactDisposition,
      }),
    );

    const detected = detectGaps({
      change,
      artifacts,
      config: { coverageThreshold: 90, staleDocumentDays: 30 },
      referenceTime: '2026-01-15T00:00:00.000Z',
    });

    expect(detected).toHaveLength(statuses.length);
    expect(detected.every((g) => g.gapType === 'unreadable_artifact')).toBe(true);
    expect(JSON.stringify(detected)).not.toContain(sentinel);
  });

  it('detects missing_owner, missing_evidence, stale_document, expiring_certification, and handles missing implementationDate', () => {
    const changeWithImpl = makeChange({ implementationDate: '2026-06-01T00:00:00.000Z' });
    const artifacts: ImpactArtifact[] = [
      makeArtifact({
        id: 'art-1',
        artifactRef: 'ENG-1',
        disposition: 'affected',
        ownerId: undefined,
        requiredAction: 'Update drawing',
        evidenceUrl: undefined,
      }),
      makeArtifact({
        id: 'art-2',
        artifactType: 'confluence_page',
        artifactRef: 'page-stale',
        disposition: 'not_affected',
        lastVerifiedAt: '2025-11-01T00:00:00.000Z',
      }),
      makeArtifact({
        id: 'art-3',
        artifactType: 'certification_record',
        artifactRef: 'CERT-ISO-9001',
        disposition: 'not_affected',
      }),
    ];

    const detected = detectGaps({
      change: changeWithImpl,
      artifacts,
      config: { coverageThreshold: 90, staleDocumentDays: 30 },
      referenceTime: '2026-01-15T00:00:00.000Z',
      certificationExpiries: [
        { artifactRef: 'CERT-ISO-9001', expiresAt: '2026-05-01T00:00:00.000Z' },
      ],
    });

    const types = detected.map((g) => g.gapType);
    expect(types).toContain('missing_owner');
    expect(types).toContain('missing_evidence');
    expect(types).toContain('stale_document');
    expect(types).toContain('expiring_certification');

    const certGap = detected.find((g) => g.gapType === 'expiring_certification');
    expect(certGap?.severity).toBe('high');

    // Without implementationDate: cert expiry is not evaluated and coverage is partial
    const changeNoImpl = makeChange({ implementationDate: undefined });
    const detectedNoImpl = detectGaps({
      change: changeNoImpl,
      artifacts,
      config: { coverageThreshold: 90, staleDocumentDays: 30 },
      referenceTime: '2026-01-15T00:00:00.000Z',
      certificationExpiries: [
        { artifactRef: 'CERT-ISO-9001', expiresAt: '2026-05-01T00:00:00.000Z' },
      ],
    });
    expect(detectedNoImpl.some((g) => g.gapType === 'expiring_certification')).toBe(false);

    const summaryNoImpl = calculateCoverage({
      change: changeNoImpl,
      artifacts,
      gaps: [],
      coverageThreshold: 90,
    });
    expect(summaryNoImpl.certificateExpiryEvaluation).toBe('not_evaluated');
    expect(summaryNoImpl.isPartialCoverage).toBe(true);
  });

  it('raises an incorrect_certificate gap for a flagged linked certificate and none for a superseded one (FEAT-010)', () => {
    const change = makeChange({ implementationDate: '2026-06-01T00:00:00.000Z' });
    const artifacts: ImpactArtifact[] = [
      makeArtifact({
        id: 'art-flagged',
        artifactType: 'certification_record',
        artifactRef: 'CERT-FLAGGED',
        relationships: ['certifies'],
        disposition: 'affected',
      }),
      makeArtifact({
        id: 'art-superseded',
        artifactType: 'certification_record',
        artifactRef: 'CERT-SUPERSEDED',
        relationships: ['certifies'],
        disposition: 'affected',
      }),
    ];

    const detected = detectGaps({
      change,
      artifacts,
      config: { coverageThreshold: 90, staleDocumentDays: 30 },
      referenceTime: '2026-01-15T00:00:00.000Z',
      certificationExpiries: [
        {
          artifactRef: 'CERT-FLAGGED',
          expiresAt: '2027-01-01',
          effectiveStatus: 'valid',
          documentStatus: 'incorrect',
        },
        {
          artifactRef: 'CERT-SUPERSEDED',
          expiresAt: '2025-01-01',
          effectiveStatus: 'superseded',
          documentStatus: 'incorrect',
        },
      ],
    });

    const incorrectGaps = detected.filter((gap) => gap.gapType === 'incorrect_certificate');
    expect(incorrectGaps).toHaveLength(1);
    expect(incorrectGaps[0]?.artifactRef).toBe('CERT-FLAGGED');
    expect(incorrectGaps[0]?.severity).toBe('high');
  });
});

describe('CoveragePacketService persistence, resolution, and tenant isolation', () => {
  function setupService(options?: {
    artifacts?: ImpactArtifact[];
    coverageThreshold?: number;
    latestRunStatus?: CoverageRunStatus;
    partialReasons?: string[];
    logs?: ServiceLogFields[];
    registryCoverage?: {
      missingSupplier: boolean;
      missingCertification: boolean;
      certifications: Array<{
        artifactRef: string;
        expiresAt: string;
        effectiveStatus?: string;
        documentStatus?: 'accepted' | 'incorrect';
      }>;
    } | null;
  }) {
    const { db, raw } = createMigrationTestDb();
    seedChangeRow(raw, 'cloud-1', 'chg-1');

    let currentArtifacts = options?.artifacts ?? [
      makeArtifact({ id: 'art-1', artifactRef: 'ENG-1', disposition: 'affected' }),
      makeArtifact({
        id: 'art-2',
        artifactType: 'confluence_page',
        artifactRef: 'page-restricted',
        title: 'RESTRICTED_SENTINEL',
        accessStatus: 'restricted',
        disposition: 'unknown',
      }),
    ];

    const changeReadPort: ChangeCoverageReadPort = {
      async getChange({ cloudId, changeId }) {
        if (cloudId !== 'cloud-1' || changeId !== 'chg-1') {
          return { ok: false, error: { code: 'NOT_FOUND', message: 'Change not found.' } };
        }
        return { ok: true, value: makeChange() };
      },
      async listAllArtifacts({ cloudId, changeId }) {
        if (cloudId !== 'cloud-1' || changeId !== 'chg-1') {
          return { ok: false, error: { code: 'NOT_FOUND', message: 'Change not found.' } };
        }
        return { ok: true, value: currentArtifacts };
      },
      async getLatestRunStatus() {
        if (!options?.latestRunStatus) {
          return { ok: true, value: null };
        }
        return {
          ok: true,
          value: {
            runId: 'run-existing',
            status: options.latestRunStatus,
            partialReasons: options.partialReasons ?? [],
          },
        };
      },
    };

    const configPort: CoverageConfigPort = {
      async getThresholds() {
        return {
          ok: true,
          value: {
            coverageThreshold: options?.coverageThreshold ?? 90,
            staleDocumentDays: 30,
          },
        };
      },
    };

    const certPort: CertificationExpiryPort = {
      async listExpiriesForArtifacts() {
        return [];
      },
    };

    const registryCoveragePort: RegistryCoveragePort = {
      async getPartCoverage() {
        return { ok: true, value: options?.registryCoverage ?? null };
      },
    };

    const logger: ServiceLogger = {
      info(_msg, fields) {
        options?.logs?.push(fields);
      },
      warn(_msg, fields) {
        options?.logs?.push(fields);
      },
      error(_msg, fields) {
        options?.logs?.push(fields);
      },
    };

    let seq = 0;
    const service = createCoveragePacketService({
      db,
      changeReadPort,
      configPort,
      certificationExpiryPort: certPort,
      registryCoveragePort,
      logger,
      now: () => '2026-01-15T12:00:00.000Z',
      generateId: () => `id-${++seq}`,
    });

    return {
      service,
      raw,
      setArtifacts: (next: ImpactArtifact[]) => {
        currentArtifacts = next;
      },
    };
  }

  it('persists gaps, allows resolving/accepting with a note, preserves decisions, and auto-resolves fixed gaps', async () => {
    const logs: ServiceLogFields[] = [];
    const { service, setArtifacts } = setupService({
      logs,
      coverageThreshold: 50,
    });

    const calc1 = await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      correlationId: 'corr-1',
      changeId: 'chg-1',
    });
    expect(calc1.ok).toBe(true);
    if (!calc1.ok) return;

    expect(calc1.value.summary.coveragePercent).toBe(50);
    expect(calc1.value.summary.openGapCount).toBe(1);
    expect(calc1.value.summary.isComplete).toBe(false);

    const gap = calc1.value.summary.gaps[0]!;
    expect(gap.gapType).toBe('unreadable_artifact');

    // Accept the unreadable gap with a note
    const accepted = await service.resolveCoverageGap({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      correlationId: 'corr-2',
      changeId: 'chg-1',
      gapId: gap.id,
      action: 'accept',
      resolutionNote: 'Verified with space owner out of band.',
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;

    expect(accepted.value.gap.status).toBe('accepted');
    expect(accepted.value.gap.resolutionNote).toBe('Verified with space owner out of band.');
    expect(accepted.value.summary.openGapCount).toBe(0);
    expect(accepted.value.summary.isComplete).toBe(true);

    // Recalculate: accepted gap must remain accepted, not revert to open
    const calc2 = await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      correlationId: 'corr-3',
      changeId: 'chg-1',
    });
    expect(calc2.ok).toBe(true);
    if (!calc2.ok) return;
    expect(calc2.value.summary.gaps[0]?.status).toBe('accepted');
    expect(calc2.value.summary.openGapCount).toBe(0);

    // Add an undispositioned artifact, calculate, then fix it and verify auto-resolve
    setArtifacts([
      makeArtifact({ id: 'art-1', artifactRef: 'ENG-1', disposition: 'affected' }),
      makeArtifact({ id: 'art-3', artifactRef: 'ENG-3', disposition: 'unknown' }),
    ]);
    const calc3 = await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      correlationId: 'corr-4',
      changeId: 'chg-1',
    });
    expect(calc3.ok).toBe(true);
    if (!calc3.ok) return;
    expect(calc3.value.summary.openGapCount).toBe(1);

    setArtifacts([
      makeArtifact({ id: 'art-1', artifactRef: 'ENG-1', disposition: 'affected' }),
      makeArtifact({ id: 'art-3', artifactRef: 'ENG-3', disposition: 'not_affected' }),
    ]);
    const calc4 = await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      correlationId: 'corr-5',
      changeId: 'chg-1',
    });
    expect(calc4.ok).toBe(true);
    if (!calc4.ok) return;
    expect(calc4.value.summary.openGapCount).toBe(0);
    expect(calc4.value.summary.coveragePercent).toBe(100);
    expect(JSON.stringify(logs)).not.toContain('RESTRICTED_SENTINEL');
  });

  it('enforces cloudId tenant isolation on gap listing and resolution (NFR-024)', async () => {
    const { service } = setupService();

    const calc = await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      changeId: 'chg-1',
    });
    expect(calc.ok).toBe(true);

    const crossTenantList = await service.listCoverageGaps({
      cloudId: 'cloud-other',
      changeId: 'chg-1',
    });
    expect(crossTenantList.ok).toBe(false);
    if (!crossTenantList.ok) {
      expect(crossTenantList.error.code).toBe('NOT_FOUND');
    }
  });

  it('only emits missing_part gap for design, material, and supplier changes', () => {
    const baseChange = {
      id: 'chg-gap-1',
      jiraIssueKey: 'ECO-301',
      projectId: 'proj-1',
      title: 'Test change',
      description: '',
      reason: 'Reason',
      disposition: 'pending' as const,
      status: 'assessing' as const,
      ownerId: 'acc-1',
      createdBy: 'acc-1',
      riskLevel: 'medium' as const,
      coverageStatus: 'incomplete' as const,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const designGaps = detectGaps({
      change: { ...baseChange, changeType: 'design' },
      artifacts: [],
      config: { coverageThreshold: 80, staleDocumentDays: 30 },
      referenceTime: '2026-12-01T00:00:00.000Z',
    });
    expect(designGaps.some((g) => g.gapType === 'missing_part')).toBe(true);

    const softwareGaps = detectGaps({
      change: { ...baseChange, changeType: 'software' },
      artifacts: [],
      config: { coverageThreshold: 80, staleDocumentDays: 30 },
      referenceTime: '2026-12-01T00:00:00.000Z',
    });
    expect(softwareGaps.some((g) => g.gapType === 'missing_part')).toBe(false);
  });

  it('flags missing supplier, missing certification, and certification expiry against the implementation date (FEAT-009, FEAT-010)', async () => {
    const { service } = setupService({
      artifacts: [
        makeArtifact({
          id: 'art-sup',
          artifactType: 'supplier_record',
          artifactRef: 'sup-1',
          relationships: ['supplies'],
          disposition: 'affected',
        }),
        makeArtifact({
          id: 'art-cert',
          artifactType: 'certification_record',
          artifactRef: 'cert-1',
          relationships: ['certifies'],
          disposition: 'affected',
        }),
      ],
      coverageThreshold: 50,
      registryCoverage: {
        missingSupplier: true,
        missingCertification: true,
        certifications: [
          { artifactRef: 'cert-1', expiresAt: '2026-05-01', effectiveStatus: 'valid' },
        ],
      },
    });

    const calculated = await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      correlationId: 'corr-reg-1',
      changeId: 'chg-1',
    });
    expect(calculated.ok).toBe(true);
    if (!calculated.ok) return;

    const gapTypes = calculated.value.summary.gaps.map((gap) => gap.gapType);
    expect(gapTypes).toContain('missing_supplier');
    expect(
      gapTypes.filter((type) => type === 'expiring_certification').length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      calculated.value.summary.gaps.some((gap) =>
        gap.description.includes('expires before the planned implementation date'),
      ),
    ).toBe(true);
  });

  it('persists an open incorrect_certificate gap for a flagged linked certificate (FEAT-010)', async () => {
    const { service } = setupService({
      artifacts: [
        makeArtifact({
          id: 'art-cert-flagged',
          artifactType: 'certification_record',
          artifactRef: 'cert-flagged',
          relationships: ['certifies'],
          disposition: 'affected',
        }),
      ],
      registryCoverage: {
        missingSupplier: false,
        missingCertification: false,
        certifications: [
          {
            artifactRef: 'cert-flagged',
            expiresAt: '2027-01-01',
            effectiveStatus: 'valid',
            documentStatus: 'incorrect',
          },
        ],
      },
    });

    const calculated = await service.calculateCoverageForChange({
      cloudId: 'cloud-1',
      accountId: 'acc-darius',
      correlationId: 'corr-incorrect',
      changeId: 'chg-1',
    });
    expect(calculated.ok).toBe(true);
    if (!calculated.ok) return;

    const gap = calculated.value.summary.gaps.find(
      (entry) => entry.gapType === 'incorrect_certificate',
    );
    expect(gap).toMatchObject({
      artifactRef: 'cert-flagged',
      severity: 'high',
      status: 'open',
    });
    expect(calculated.value.summary.isComplete).toBe(false);
  });

  it('marks coverage stale and blocks the packet when drift is detected (FEAT-011)', () => {
    const staleChange = makeChange({ coverageStatus: 'stale' });
    const summary = calculateCoverage({
      change: staleChange,
      artifacts: [makeArtifact({ disposition: 'affected' })],
      gaps: [],
      coverageThreshold: 90,
    });

    expect(summary.coverageStatus).toBe('stale');
    expect(summary.packetBlocked).toBe(true);
    expect(
      summary.statementLines.some((line) => line.includes('changed after the assessment')),
    ).toBe(true);
  });
});
