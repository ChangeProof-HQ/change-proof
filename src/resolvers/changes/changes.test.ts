// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type {
  ChangeImpactService,
  ChangeRecord,
  CoverageRun,
  ImpactArtifact,
} from '../../services/change-impact';
import { ERROR_CODES } from '../lib/errors';
import { createInMemoryIdempotencyStore } from '../lib/idempotency';
import { createChangeResolvers } from './resolver';
import { createScanWorkerHandler } from './scanWorker';

function makeChange(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: 'chg-1',
    jiraIssueKey: 'ECO-1',
    projectId: '10001',
    title: 'Bracket Update',
    description: 'Updated thickness',
    changeType: 'design',
    partId: 'part-1',
    reason: 'Fatigue fix',
    disposition: 'pending',
    status: 'draft',
    ownerId: 'acc-maya',
    createdBy: 'acc-maya',
    riskLevel: 'high',
    coverageStatus: 'not_started',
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
    artifactRef: '9001',
    relationships: ['documents'],
    accessStatus: 'restricted',
    accessStatusCheckedAt: '2026-01-01T00:00:00.000Z',
    accessStatusSource: 'scan',
    accessStatusContext: 'user',
    disposition: 'unknown',
    severity: 'medium',
    source: 'link_scan',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRun(overrides: Partial<CoverageRun> = {}): CoverageRun {
  return {
    id: 'run-1',
    changeId: 'chg-1',
    status: 'queued',
    scannerVersion: '1.0.0',
    artifactCount: 0,
    decidedCount: 0,
    gapCount: 0,
    coveragePercent: 0,
    triggeredBy: 'acc-maya',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeMockService(): ChangeImpactService {
  return {
    createChange: vi.fn(async () => ({ ok: true as const, value: makeChange() })),
    listChanges: vi.fn(async () => ({
      ok: true as const,
      value: {
        items: [
          makeChange({ projectId: '10001' }),
          makeChange({ id: 'chg-2', projectId: '10002' }),
        ],
        total: 2,
        limit: 25,
        offset: 0,
      },
    })),
    getChange: vi.fn(async () => ({ ok: true as const, value: makeChange() })),
    updateChange: vi.fn(async () => ({ ok: true as const, value: makeChange() })),
    markChangeOrphaned: vi.fn(async () => ({
      ok: true as const,
      value: makeChange({ status: 'orphaned' }),
    })),
    startScan: vi.fn(async () => ({
      ok: true as const,
      value: { run: makeRun(), replayed: false },
    })),
    processScanBatch: vi.fn(async () => ({
      ok: true as const,
      value: makeRun({ status: 'complete', artifactCount: 1 }),
    })),
    getScanStatus: vi.fn(async () => ({
      ok: true as const,
      value: { run: makeRun() },
    })),
    listImpactArtifacts: vi.fn(async () => ({
      ok: true as const,
      value: {
        items: [
          makeArtifact({
            accessStatus: 'restricted',
            title: 'MUST_BE_REDACTED_BY_OUTPUT_SCHEMA',
          }),
        ],
        total: 1,
        limit: 100,
        offset: 0,
      },
    })),
    addManualArtifact: vi.fn(async () => ({ ok: true as const, value: makeArtifact() })),
    updateArtifactDisposition: vi.fn(async () => ({
      ok: true as const,
      value: makeArtifact({ disposition: 'affected' }),
    })),
    recheckArtifactReadability: vi.fn(async () => ({ ok: true as const, value: makeArtifact() })),
    removeArtifact: vi.fn(async () => ({
      ok: true as const,
      value: { deleted: true, artifactId: 'art-1' },
    })),
    deleteChange: vi.fn(async () => ({
      ok: true as const,
      value: { deleted: true, changeId: 'chg-1' },
    })),
    checkChangeDrift: vi.fn(async () => ({
      ok: true as const,
      value: {
        changeId: 'chg-1',
        checkedCount: 0,
        changedCount: 0,
        stale: false,
        coverageStatus: 'not_started' as const,
        findings: [],
      },
    })),
  };
}

const VALID_CONTEXT = {
  accountId: 'acc-maya',
  cloudId: 'cloud-1',
  correlationId: 'corr-1',
};

describe('change resolvers', () => {
  it('rejects spoofed identity fields and missing Forge context', async () => {
    const service = makeMockService();
    const resolvers = createChangeResolvers({
      changeImpactService: service,
      auth: { canAccessProject: async () => true },
    });

    await expect(
      resolvers.createChange({
        payload: {
          accountId: 'spoofed',
          jiraIssueKey: 'ECO-1',
          projectId: '10001',
          issueTypeId: '10010',
          title: 'T',
          description: 'D',
          changeType: 'design',
          partId: 'part-1',
          reason: 'R',
          ownerId: 'acc-maya',
          riskLevel: 'low',
        },
        context: VALID_CONTEXT,
      }),
    ).rejects.toThrow();

    await expect(
      resolvers.getChange({
        payload: { changeId: 'chg-1' },
        context: {},
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.UNAUTHORIZED });
  });

  it('enforces project permissions on single reads and filters listChanges by project access', async () => {
    const service = makeMockService();
    const resolvers = createChangeResolvers({
      changeImpactService: service,
      auth: {
        canAccessProject: async (_ctx, projectId) => projectId === '10001',
      },
    });

    const list = await resolvers.listChanges({ payload: {}, context: VALID_CONTEXT });
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.projectId).toBe('10001');

    vi.mocked(service.getChange).mockResolvedValueOnce({
      ok: true,
      value: makeChange({ projectId: '10002' }),
    });
    await expect(
      resolvers.getChange({ payload: { changeId: 'chg-2' }, context: VALID_CONTEXT }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });

  it('enforces idempotency replay and conflict on startScan', async () => {
    const service = makeMockService();
    const resolvers = createChangeResolvers({
      changeImpactService: service,
      auth: { canAccessProject: async () => true },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    const first = await resolvers.startScan({
      payload: { idempotencyKey: 'scan-key-1', changeId: 'chg-1' },
      context: VALID_CONTEXT,
    });
    expect(first.run.id).toBe('run-1');

    const replay = await resolvers.startScan({
      payload: { idempotencyKey: 'scan-key-1', changeId: 'chg-1' },
      context: VALID_CONTEXT,
    });
    expect(replay.run.id).toBe('run-1');
    expect(service.startScan).toHaveBeenCalledTimes(1);

    await expect(
      resolvers.startScan({
        payload: { idempotencyKey: 'scan-key-1', changeId: 'chg-other' },
        context: VALID_CONTEXT,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.CONFLICT });
  });

  it('maps RATE_LIMITED to retryable AppError and enforces NFR-034 title redaction in output', async () => {
    const service = makeMockService();
    const resolvers = createChangeResolvers({
      changeImpactService: service,
      auth: { canAccessProject: async () => true },
    });

    const artifacts = await resolvers.listImpactArtifacts({
      payload: { changeId: 'chg-1' },
      context: VALID_CONTEXT,
    });
    expect(artifacts.items[0]?.title).toBeUndefined();

    vi.mocked(service.startScan).mockResolvedValueOnce({
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'Too many scans', retryAfterSeconds: 60 },
    });
    await expect(
      resolvers.startScan({ payload: { changeId: 'chg-1' }, context: VALID_CONTEXT }),
    ).rejects.toMatchObject({ code: ERROR_CODES.RATE_LIMITED, retryable: true });
  });

  it('forwards selective scan mode and runs a drift check through the service (FEAT-011)', async () => {
    const service = makeMockService();
    const resolvers = createChangeResolvers({
      changeImpactService: service,
      auth: { canAccessProject: async () => true },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    const started = await resolvers.startScan({
      payload: { changeId: 'chg-1', mode: 'changed' },
      context: VALID_CONTEXT,
    });
    expect(started.run.id).toBe('run-1');
    expect(service.startScan).toHaveBeenCalledWith(
      expect.objectContaining({ changeId: 'chg-1', mode: 'changed' }),
    );

    const drift = await resolvers.checkChangeDrift({
      payload: { changeId: 'chg-1' },
      context: VALID_CONTEXT,
    });
    expect(drift.stale).toBe(false);
    expect(service.checkChangeDrift).toHaveBeenCalledWith(
      expect.objectContaining({ changeId: 'chg-1', accountId: 'acc-maya' }),
    );
  });

  it('executes async scan worker batch handler', async () => {
    const service = makeMockService();
    const processScanBatch = createScanWorkerHandler({ changeImpactService: service });

    const run = await processScanBatch({
      body: {
        cloudId: 'cloud-1',
        accountId: 'acc-maya',
        correlationId: 'corr-1',
        changeId: 'chg-1',
        runId: 'run-1',
        cursor: 0,
        scannerVersion: '1.0.0',
      },
    });

    expect(run.status).toBe('complete');
    expect(service.processScanBatch).toHaveBeenCalledTimes(1);
  });

  it('looks up Jira issue for autofill', async () => {
    const service = makeMockService();
    const mockGetIssue = vi.fn().mockResolvedValue({
      id: 'issue-30',
      key: 'ENGS-30',
      title: 'Redesign wire clips',
      description: 'Test description',
      assigneeAccountId: 'acc-larry',
    });
    const resolvers = createChangeResolvers({
      changeImpactService: service,
      auth: { canAccessProject: async () => true },
      jira: {
        listProjects: vi.fn().mockResolvedValue([]),
        getIssue: mockGetIssue,
      },
    });

    const result = await resolvers.lookupJiraIssue({
      payload: { jiraIssueKey: 'ENGS-30' },
      context: VALID_CONTEXT,
    });

    expect(result.key).toBe('ENGS-30');
    expect(result.title).toBe('Redesign wire clips');
    expect(result.description).toBe('Test description');
    expect(result.assigneeAccountId).toBe('acc-larry');
  });
});
