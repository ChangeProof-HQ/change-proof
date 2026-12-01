// @vitest-environment node
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import {
  createConfigService,
  createJiraConfigValidationPort,
  getConfigCacheKey,
  type AppConfigInput,
  type ConfigCacheStore,
  type ConfigValidationPort,
  type ServiceLogFields,
  type ServiceLogger,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';

function createSqliteTestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    CREATE TABLE app_config (
      cloud_id TEXT NOT NULL,
      id TEXT NOT NULL,
      project_ids TEXT NOT NULL CHECK (json_valid(project_ids) AND json_type(project_ids) = 'array'),
      change_issue_type_id TEXT NOT NULL,
      part_issue_type_id TEXT NOT NULL,
      supplier_issue_type_id TEXT NOT NULL,
      certification_issue_type_id TEXT NOT NULL,
      coverage_threshold REAL NOT NULL CHECK (coverage_threshold >= 0 AND coverage_threshold <= 100),
      stale_document_days INTEGER NOT NULL CHECK (stale_document_days >= 1 AND stale_document_days <= 365),
      notification_recipients TEXT NOT NULL CHECK (json_valid(notification_recipients) AND json_type(notification_recipients) = 'array'),
      agent_enabled INTEGER NOT NULL CHECK (agent_enabled IN (0, 1)),
      mcp_enabled INTEGER NOT NULL CHECK (mcp_enabled IN (0, 1)),
      analytics_enabled INTEGER NOT NULL CHECK (analytics_enabled IN (0, 1)),
      data_retention_days INTEGER NOT NULL CHECK (data_retention_days >= 365 AND data_retention_days <= 3650),
      approval_policy TEXT CHECK (approval_policy IS NULL OR (json_valid(approval_policy) AND json_type(approval_policy) = 'object')),
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (cloud_id, id),
      UNIQUE (cloud_id)
    );
    CREATE TABLE change_record (
      cloud_id TEXT NOT NULL,
      id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      PRIMARY KEY (cloud_id, id)
    );
  `);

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

function createInMemoryCache(): ConfigCacheStore & { store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: unknown) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function createPassingValidator(): ConfigValidationPort {
  return {
    async validateProjects(_ctx, projectIds) {
      return {
        validIds: projectIds,
        missingIds: [],
        projects: projectIds.map((id) => ({ id, key: `KEY-${id}`, name: `Project ${id}` })),
      };
    },
    async validateIssueTypes(_ctx, issueTypeIds) {
      return {
        validIds: issueTypeIds,
        missingIds: [],
        issueTypes: issueTypeIds.map((id) => ({ id, name: `Type ${id}` })),
      };
    },
  };
}

const VALID_INPUT: AppConfigInput = {
  projectIds: ['10001', '10002'],
  changeIssueTypeId: '10101',
  partIssueTypeId: '10102',
  supplierIssueTypeId: '10103',
  certificationIssueTypeId: '10104',
  coverageThreshold: 85,
  staleDocumentDays: 90,
  notificationRecipients: ['acc-admin-1'],
  agentEnabled: true,
  mcpEnabled: true,
  analyticsEnabled: true,
  dataRetentionDays: 2555,
};

describe('ConfigService', () => {
  it('saves AppConfig scoped by cloud_id in SQL and refreshes KVS cache (FEAT-008)', async () => {
    const { db } = createSqliteTestDb();
    const cache = createInMemoryCache();
    let tick = 0;
    const service = createConfigService({
      db,
      cache,
      validator: createPassingValidator(),
      now: () => `2026-11-30T08:00:0${tick++}.000Z`,
      generateId: () => 'cfg-1',
    });

    const initial = await service.getConfig({ cloudId: 'cloud-1' });
    expect(initial).toEqual({ ok: true, value: null });

    const saved = await service.saveConfig({
      cloudId: 'cloud-1',
      accountId: 'acc-admin-1',
      config: VALID_INPUT,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    expect(saved.value.id).toBe('cfg-1');
    expect(saved.value.projectIds).toEqual(['10001', '10002']);
    expect(cache.store.get(getConfigCacheKey('cloud-1'))).toEqual(saved.value);

    // Update preserves id and createdAt, advances updatedAt
    const updated = await service.saveConfig({
      cloudId: 'cloud-1',
      accountId: 'acc-admin-2',
      config: { ...VALID_INPUT, coverageThreshold: 95 },
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;

    expect(updated.value.id).toBe('cfg-1');
    expect(updated.value.createdAt).toBe(saved.value.createdAt);
    expect(updated.value.updatedAt).not.toBe(saved.value.updatedAt);
    expect(updated.value.coverageThreshold).toBe(95);

    // Cache hit returns updated config even if SQL is not queried
    const fromCache = await service.getConfig({ cloudId: 'cloud-1' });
    expect(fromCache).toEqual({ ok: true, value: updated.value });

    // Cache miss or corrupt cache falls back to SQL and refreshes cache
    cache.store.set(getConfigCacheKey('cloud-1'), { corrupt: true });
    const fromSql = await service.getConfig({ cloudId: 'cloud-1' });
    expect(fromSql).toEqual({ ok: true, value: updated.value });
    expect(cache.store.get(getConfigCacheKey('cloud-1'))).toEqual(updated.value);
  });

  it('validates selected projects and Jira issue types via integration port', async () => {
    const { db } = createSqliteTestDb();
    const cache = createInMemoryCache();
    const validator = createJiraConfigValidationPort({
      async listProjects() {
        return [{ id: '10001', key: 'ENG', name: 'Engineering', projectType: 'software' }];
      },
      async listIssueTypesForProject() {
        return [
          { id: '10101', name: 'Change', isSubtask: false },
          { id: '10102', name: 'Part', isSubtask: false },
          { id: '10103', name: 'Supplier', isSubtask: false },
        ];
      },
    });

    const service = createConfigService({ db, cache, validator });
    const result = await service.saveConfig({
      cloudId: 'cloud-1',
      accountId: 'acc-1',
      config: VALID_INPUT,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(result.error.details).toEqual([
      {
        path: 'projectIds',
        message: 'One or more selected Jira projects do not exist or are inaccessible.',
      },
      {
        path: 'certificationIssueTypeId',
        message: 'Selected Jira issue type does not exist.',
      },
    ]);
    expect(cache.store.size).toBe(0);
  });

  it('rolls back partial save failure and leaves previous valid config and cache intact', async () => {
    const { db } = createSqliteTestDb();
    const cache = createInMemoryCache();
    const service = createConfigService({
      db,
      cache,
      validator: createPassingValidator(),
      generateId: () => 'cfg-1',
    });

    const first = await service.saveConfig({
      cloudId: 'cloud-1',
      accountId: 'acc-1',
      config: VALID_INPUT,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Simulate SQL failure on UPDATE inside transaction
    const failingDb: SqlDatabase = {
      query: db.query.bind(db),
      execute: db.execute.bind(db),
      async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        return db.withTransaction(async (tx) => {
          const failingTx: SqlExecutor = {
            query: tx.query.bind(tx),
            async execute() {
              throw new Error('Simulated partial write failure');
            },
          };
          return fn(failingTx);
        });
      },
    };

    const failingService = createConfigService({
      db: failingDb,
      cache,
      validator: createPassingValidator(),
    });

    const second = await failingService.saveConfig({
      cloudId: 'cloud-1',
      accountId: 'acc-2',
      config: { ...VALID_INPUT, coverageThreshold: 50 },
    });
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.error.code).toBe('INTERNAL_ERROR');

    // Cache and SQL still hold the previous valid config
    expect(cache.store.get(getConfigCacheKey('cloud-1'))).toEqual(first.value);
    cache.store.clear();
    const reloaded = await service.getConfig({ cloudId: 'cloud-1' });
    expect(reloaded).toEqual({ ok: true, value: first.value });
  });

  it('keeps existing records readable when removing a project while blocking new scans', async () => {
    const { db, raw } = createSqliteTestDb();
    const cache = createInMemoryCache();
    const service = createConfigService({
      db,
      cache,
      validator: createPassingValidator(),
    });

    await service.saveConfig({
      cloudId: 'cloud-1',
      accountId: 'acc-1',
      config: VALID_INPUT,
    });

    raw
      .prepare('INSERT INTO change_record (cloud_id, id, project_id, title) VALUES (?, ?, ?, ?)')
      .run('cloud-1', 'chg-1', '10002', 'Existing ECO');

    // Remove project 10002
    const updated = await service.saveConfig({
      cloudId: 'cloud-1',
      accountId: 'acc-1',
      config: { ...VALID_INPUT, projectIds: ['10001'] },
    });
    expect(updated.ok).toBe(true);

    // Existing change record remains readable
    const existingRow = raw
      .prepare('SELECT id, project_id FROM change_record WHERE cloud_id = ? AND id = ?')
      .get('cloud-1', 'chg-1') as { id: string; project_id: string } | undefined;
    expect(existingRow).toEqual({ id: 'chg-1', project_id: '10002' });

    // New scans are allowed for 10001 and blocked for removed 10002
    const allowedRes = await service.canScanProject({ cloudId: 'cloud-1', projectId: '10001' });
    expect(allowedRes).toEqual({ ok: true, value: { allowed: true } });

    const blockedRes = await service.canScanProject({ cloudId: 'cloud-1', projectId: '10002' });
    expect(blockedRes.ok).toBe(true);
    if (blockedRes.ok) {
      expect(blockedRes.value.allowed).toBe(false);
    }
  });

  it('enforces tenant isolation (NFR-024) and rejects SQL injection fixtures', async () => {
    const { db } = createSqliteTestDb();
    const cache = createInMemoryCache();
    const service = createConfigService({
      db,
      cache,
      validator: createPassingValidator(),
    });

    await service.saveConfig({
      cloudId: 'cloud-tenant-a',
      accountId: 'acc-a',
      config: VALID_INPUT,
    });

    const tenantB = await service.getConfig({ cloudId: 'cloud-tenant-b' });
    expect(tenantB).toEqual({ ok: true, value: null });

    const injectionAttempt = await service.getConfig({
      cloudId: "cloud-tenant-a' OR '1'='1",
    });
    expect(injectionAttempt).toEqual({ ok: true, value: null });
  });

  it('exports secret-free configuration and emits no PII in telemetry logs', async () => {
    const { db } = createSqliteTestDb();
    const cache = createInMemoryCache();
    const logged: Array<{ message: string; fields: ServiceLogFields }> = [];
    const logger: ServiceLogger = {
      info: vi.fn((message, fields) => logged.push({ message, fields })),
      warn: vi.fn((message, fields) => logged.push({ message, fields })),
      error: vi.fn((message, fields) => logged.push({ message, fields })),
    };

    const service = createConfigService({
      db,
      cache,
      validator: createPassingValidator(),
      logger,
    });

    const sentinelAccountId = 'sentinel-pii-aisha@example.com';
    await service.saveConfig({
      cloudId: 'cloud-1',
      accountId: sentinelAccountId,
      config: { ...VALID_INPUT, notificationRecipients: [sentinelAccountId] },
    });

    const exported = await service.exportConfig({ cloudId: 'cloud-1' });
    expect(exported.ok).toBe(true);
    if (exported.ok) {
      expect('updatedBy' in exported.value).toBe(false);
    }

    const serializedLogs = JSON.stringify(logged);
    expect(serializedLogs).not.toContain(sentinelAccountId);
  });
});
