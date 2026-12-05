// @vitest-environment node
/**
 * Unit tests for the Analytics and Evaluation Service.
 * Specs: architecture.md (Product Events), NFR-033, NFR-024, NFR-034.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createAnalyticsService,
  findForbiddenField,
  PRODUCT_EVENT_NAMES,
  subtractMonths,
  type AnalyticsService,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';

const NOW = '2026-12-05T09:00:00.000Z';
const CLOUD = 'cloud-1';
const ACCOUNT = 'account-raw-123';

function createSqliteTestDb(): { db: SqlDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  const migrationsDir = path.join(process.cwd(), 'migrations');
  for (const file of fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    raw.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  const toParams = (params: readonly SqlParameter[]) =>
    params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));

  const executor: SqlExecutor = {
    async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
      return { rows: raw.prepare(sql).all(...toParams(params)) as Row[] };
    },
    async execute(sql: string, params: readonly SqlParameter[]) {
      const info = raw.prepare(sql).run(...toParams(params));
      return { changes: Number(info.changes) };
    },
  };

  const db: SqlDatabase = {
    query: executor.query,
    execute: executor.execute,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const value = await fn(executor);
        raw.exec('COMMIT');
        return value;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, raw };
}

interface Harness {
  service: AnalyticsService;
  raw: DatabaseSync;
  setConsent(enabled: boolean): void;
  advance(iso: string): void;
}

function createHarness(): Harness {
  const { db, raw } = createSqliteTestDb();
  let consent = true;
  let clock = NOW;
  let counter = 0;

  const service = createAnalyticsService({
    db,
    configPort: {
      async isAnalyticsEnabled() {
        return { ok: true, value: consent };
      },
    },
    saltPort: {
      async getSalt() {
        return 'test-installation-salt';
      },
    },
    now: () => clock,
    generateId: () => `generated-${(counter += 1)}`,
  });

  return {
    service,
    raw,
    setConsent(enabled: boolean) {
      consent = enabled;
    },
    advance(iso: string) {
      clock = iso;
    },
  };
}

function changeCreatedEvent(changeId = 'change-1') {
  return {
    name: 'change_created' as const,
    payload: {
      change_id: changeId,
      project_id: 'project-1',
      change_type: 'design' as const,
      risk_level: 'high' as const,
      source: 'workspace' as const,
    },
  };
}

function emitChangeCreated(
  harness: Harness,
  overrides: Partial<{
    cloudId: string;
    actorId: string;
    eventId: string;
    occurredAt: string;
  }> = {},
) {
  return harness.service.emit({
    cloudId: overrides.cloudId ?? CLOUD,
    actorId: overrides.actorId ?? ACCOUNT,
    ...(overrides.eventId ? { eventId: overrides.eventId } : {}),
    ...(overrides.occurredAt ? { occurredAt: overrides.occurredAt } : {}),
    event: changeCreatedEvent(),
  });
}

function rows(raw: DatabaseSync) {
  return raw
    .prepare(
      'SELECT event_id, event_name, occurred_at, actor_ref, installation_ref, aggregate_count, anonymized, payload FROM product_event ORDER BY event_id',
    )
    .all() as Array<Record<string, unknown>>;
}

describe('Analytics Service product events', () => {
  let harness: Harness;

  beforeEach(() => {
    harness = createHarness();
  });

  it('declares the 18-event catalog', () => {
    expect(PRODUCT_EVENT_NAMES).toHaveLength(18);
    expect(new Set(PRODUCT_EVENT_NAMES).size).toBe(18);
  });

  it('validates and stores a catalog event with pseudonymous references', async () => {
    const result = await emitChangeCreated(harness);
    expect(result).toEqual({ ok: true, value: { accepted: true, duplicate: false } });

    const stored = rows(harness.raw);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.event_name).toBe('change_created');
    expect(stored[0]?.actor_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(stored[0]?.actor_ref).not.toBe(ACCOUNT);
    expect(stored[0]?.installation_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(stored[0]?.installation_ref).not.toBe(CLOUD);
    expect(JSON.stringify(stored[0])).not.toContain(ACCOUNT);
  });

  it('derives a stable actor reference across occurrences', async () => {
    await emitChangeCreated(harness, { eventId: 'event-1' });
    await emitChangeCreated(harness, { eventId: 'event-2' });
    const stored = rows(harness.raw);
    expect(stored).toHaveLength(2);
    expect(stored[0]?.actor_ref).toBe(stored[1]?.actor_ref);
  });

  it('rejects an invalid payload without a partial write', async () => {
    const result = await harness.service.emit({
      cloudId: CLOUD,
      actorId: ACCOUNT,
      event: {
        name: 'scan_completed',
        payload: {
          change_id: 'change-1',
          run_id: 'run-1',
          status: 'bogus',
          artifact_count: 1,
          gap_count: 0,
          coverage_percent: 50,
          duration_ms: 10,
        },
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
    }
    expect(rows(harness.raw)).toHaveLength(0);
  });

  it('rejects a payload containing a forbidden free-text field without writing', async () => {
    const result = await harness.service.emit({
      cloudId: CLOUD,
      actorId: ACCOUNT,
      event: {
        name: 'change_created',
        payload: {
          change_id: 'change-1',
          project_id: 'project-1',
          change_type: 'design',
          risk_level: 'high',
          source: 'workspace',
          title: 'Sensitive change title',
        },
      },
    });
    expect(result.ok).toBe(false);
    expect(rows(harness.raw)).toHaveLength(0);
  });

  it('detects forbidden field names regardless of case and underscores', () => {
    expect(findForbiddenField({ change_id: 'x', contactEmail: 'a@example.com' })).toBe(
      'payload.contactEmail',
    );
    expect(findForbiddenField({ change_id: 'x', contact_email: 'a@example.com' })).toBe(
      'payload.contact_email',
    );
    expect(findForbiddenField({ change_id: 'x', tool_name: 'get_coverage' })).toBeNull();
  });

  it('discards every event while organization consent is withdrawn', async () => {
    harness.setConsent(false);
    const result = await emitChangeCreated(harness);
    expect(result).toEqual({
      ok: true,
      value: { accepted: false, duplicate: false, reason: 'consent_disabled' },
    });
    expect(rows(harness.raw)).toHaveLength(0);
  });

  it('keeps one row per event_id when a write is retried', async () => {
    const first = await emitChangeCreated(harness, { eventId: 'same-event' });
    const second = await emitChangeCreated(harness, { eventId: 'same-event' });
    expect(first).toEqual({ ok: true, value: { accepted: true, duplicate: false } });
    expect(second).toEqual({ ok: true, value: { accepted: true, duplicate: true } });
    expect(rows(harness.raw)).toHaveLength(1);
  });

  it('keeps installations isolated', async () => {
    await emitChangeCreated(harness, { eventId: 'event-1', cloudId: 'cloud-a' });
    await emitChangeCreated(harness, { eventId: 'event-1', cloudId: 'cloud-b' });
    expect(rows(harness.raw)).toHaveLength(2);
  });

  it('aggregates and anonymizes events older than 25 months', async () => {
    harness.advance('2024-01-15T00:00:00.000Z');
    await emitChangeCreated(harness, { eventId: 'old-event' });
    harness.advance(NOW);
    await emitChangeCreated(harness, { eventId: 'fresh-event' });

    const result = await harness.service.runRetention({ cloudId: CLOUD });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.removedDetailRows).toBe(1);
      expect(result.value.cutoff).toBe(subtractMonths(NOW, 25));
    }

    const stored = rows(harness.raw);
    const detail = stored.find((row) => row.event_id === 'fresh-event');
    const summary = stored.find((row) => row.event_id === 'retention:change_created');
    expect(detail).toBeDefined();
    expect(summary).toBeDefined();
    expect(summary?.actor_ref).toBeNull();
    expect(summary?.installation_ref).toBeNull();
    expect(summary?.anonymized).toBe(1);
    expect(summary?.aggregate_count).toBe(1);
    expect(summary?.payload).toBeNull();
    expect(stored.find((row) => row.event_id === 'old-event')).toBeUndefined();
  });

  it('strips actor_ref for a data-subject deletion request', async () => {
    await emitChangeCreated(harness, { eventId: 'event-subject' });
    await emitChangeCreated(harness, { eventId: 'event-other', actorId: 'other-account' });

    const result = await harness.service.eraseSubject({ cloudId: CLOUD, accountId: ACCOUNT });
    expect(result).toEqual({ ok: true, value: { strippedRows: 1 } });

    const stored = rows(harness.raw);
    const subject = stored.find((row) => row.event_id === 'event-subject');
    const other = stored.find((row) => row.event_id === 'event-other');
    expect(subject?.actor_ref).toBeNull();
    expect(other?.actor_ref).not.toBeNull();
  });
});
