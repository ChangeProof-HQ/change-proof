// @vitest-environment node
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRegistryService,
  type AsyncCsvImportDispatcherPort,
  type BackingReachability,
  type CsvImportBatchPayload,
  type CsvImportJobState,
  type CsvImportJobStorePort,
  type RegistryService,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
} from './index';

interface TestDb {
  db: SqlDatabase;
  raw: DatabaseSync;
}

function createSqliteTestDb(): TestDb {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    CREATE TABLE part_record (
      cloud_id TEXT NOT NULL,
      id TEXT NOT NULL,
      part_number TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      lifecycle_status TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      jira_issue_key TEXT,
      confluence_page_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cloud_id, id),
      UNIQUE (cloud_id, part_number)
    );
    CREATE TABLE supplier_record (
      cloud_id TEXT NOT NULL,
      id TEXT NOT NULL,
      supplier_code TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      risk_tier TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      jira_issue_key TEXT,
      confluence_page_id TEXT,
      contact_name TEXT,
      contact_email TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cloud_id, id),
      UNIQUE (cloud_id, supplier_code)
    );
    CREATE TABLE part_supplier_link (
      cloud_id TEXT NOT NULL,
      id TEXT NOT NULL,
      part_id TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      approved_at TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (cloud_id, id),
      UNIQUE (cloud_id, part_id, supplier_id)
    );
    CREATE TABLE certification_record (
      cloud_id TEXT NOT NULL,
      id TEXT NOT NULL,
      certification_type TEXT NOT NULL,
      certificate_number TEXT NOT NULL,
      scope TEXT NOT NULL,
      part_id TEXT,
      supplier_id TEXT,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL,
      document_status TEXT NOT NULL DEFAULT 'accepted',
      document_issue TEXT,
      document_issue_note TEXT,
      document_flagged_by TEXT,
      document_flagged_at TEXT,
      evidence_url TEXT,
      verified_by TEXT,
      verified_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cloud_id, id)
    );
    CREATE TABLE change_record (
      cloud_id TEXT NOT NULL,
      id TEXT NOT NULL,
      jira_issue_key TEXT NOT NULL,
      title TEXT NOT NULL,
      part_id TEXT,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cloud_id, id)
    );
  `);

  const toSqliteParams = (params: readonly SqlParameter[]) =>
    params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));

  const executor: SqlExecutor = {
    async query<Row = Record<string, unknown>>(sql: string, params: readonly SqlParameter[]) {
      const statement = raw.prepare(sql);
      return { rows: statement.all(...toSqliteParams(params)) as Row[] };
    },
    async execute(sql: string, params: readonly SqlParameter[]) {
      const statement = raw.prepare(sql);
      const info = statement.run(...toSqliteParams(params));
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

interface FakeImportStore extends CsvImportJobStorePort {
  states: Map<string, CsvImportJobState>;
}

function createImportStore(): FakeImportStore {
  const states = new Map<string, CsvImportJobState>();
  return {
    states,
    async get(key) {
      return states.get(key) ?? null;
    },
    async set(key, value) {
      states.set(key, value);
    },
    async delete(key) {
      states.delete(key);
    },
  };
}

function createDispatcher(): AsyncCsvImportDispatcherPort & { payloads: CsvImportBatchPayload[] } {
  const payloads: CsvImportBatchPayload[] = [];
  return {
    payloads,
    async enqueueCsvImportBatch(payload) {
      payloads.push(payload);
    },
  };
}

const FIXED_NOW = '2026-01-15T09:00:00.000Z';
const CLOUD = 'cloud-1';

describe('RegistryService', () => {
  let testDb: TestDb;
  let service: RegistryService;
  let idCounter: number;
  let analyticsEvents: string[];

  beforeEach(() => {
    testDb = createSqliteTestDb();
    idCounter = 0;
    analyticsEvents = [];
    service = createRegistryService({
      db: testDb.db,
      analytics: {
        async emit(input: unknown) {
          const parsed = input as { event: { name: string } };
          analyticsEvents.push(parsed.event.name);
          return { ok: true as const, value: { accepted: true } };
        },
      },
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      certificationWarningWindowDays: 30,
    });
  });

  async function createPart(overrides: Record<string, unknown> = {}) {
    const result = await service.createPart({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partNumber: 'PN-100',
      name: 'Housing',
      lifecycleStatus: 'active',
      ownerId: 'acc-elena',
      ...overrides,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  async function createSupplier(overrides: Record<string, unknown> = {}) {
    const result = await service.createSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierCode: 'SUP-1',
      name: 'Acme Bearings',
      status: 'approved',
      riskTier: 'medium',
      ownerId: 'acc-elena',
      ...overrides,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  it('emits registry product events at each declared trigger point', async () => {
    const part = await createPart();
    const supplier = await createSupplier();
    const link = await service.linkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      supplierId: supplier.id,
      role: 'primary',
      status: 'active',
    });
    expect(link.ok).toBe(true);

    const imported = await service.startCsvImport({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      entityType: 'part',
      csvText: 'partNumber,name,ownerId\nPN-201,Second part,acc-elena\n',
    });
    expect(imported.ok).toBe(true);

    const certification = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-EVT-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2025-01-01',
      expiresAt: '2028-01-01',
      evidenceUrl: 'https://example.com/iso-evt-1.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(certification.ok).toBe(true);
    if (!certification.ok) return;

    const flagged = await service.flagCertificationDocument({
      cloudId: CLOUD,
      accountId: 'acc-maya',
      certificationId: certification.value.id,
      documentIssue: 'wrong_supplier',
    });
    expect(flagged.ok).toBe(true);

    const renewed = await service.renewCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: certification.value.id,
      certificateNumber: 'ISO-EVT-2',
      issuedAt: '2026-01-10',
      expiresAt: '2028-01-10',
      evidenceUrl: 'https://example.com/iso-evt-2.pdf',
    });
    expect(renewed.ok).toBe(true);

    expect(analyticsEvents.filter((name) => name === 'registry_record_created')).toHaveLength(4);
    expect(analyticsEvents).toContain('registry_imported');
    expect(analyticsEvents).toContain('certification_flagged');
    expect(analyticsEvents).toContain('certification_renewed');
  });

  it('creates and reads a part with suppliers, open changes, and a missing-supplier flag (FEAT-009)', async () => {
    const part = await createPart();
    const supplier = await createSupplier();

    const link = await service.linkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      supplierId: supplier.id,
      role: 'primary',
      status: 'active',
    });
    expect(link.ok).toBe(true);

    testDb.raw
      .prepare(
        `INSERT INTO change_record (cloud_id, id, jira_issue_key, title, part_id, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(CLOUD, 'chg-1', 'ECO-12', 'Revise housing', part.id, 'in_review', FIXED_NOW);

    const detail = await service.getPart({ cloudId: CLOUD, partId: part.id });
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;
    expect(detail.value.part.partNumber).toBe('PN-100');
    expect(detail.value.suppliers).toHaveLength(1);
    expect(detail.value.suppliers[0]?.supplierName).toBe('Acme Bearings');
    expect(detail.value.openChanges[0]?.jiraIssueKey).toBe('ECO-12');
    expect(detail.value.missingSupplier).toBe(false);

    const byNumber = await service.getPart({ cloudId: CLOUD, partId: part.partNumber });
    expect(byNumber.ok).toBe(true);
    if (byNumber.ok) {
      expect(byNumber.value.part.id).toBe(part.id);
      expect(byNumber.value.suppliers).toHaveLength(1);
      expect(byNumber.value.openChanges[0]?.jiraIssueKey).toBe('ECO-12');
    }

    const unlink = await service.unlinkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      linkId: detail.value.suppliers[0]?.id ?? '',
    });
    expect(unlink.ok).toBe(true);

    const afterUnlink = await service.getPart({ cloudId: CLOUD, partId: part.id });
    expect(afterUnlink.ok).toBe(true);
    if (afterUnlink.ok) {
      expect(afterUnlink.value.missingSupplier).toBe(true);
    }
  });

  it('rejects duplicate part numbers and keeps tenant data isolated (FEAT-009, NFR-024)', async () => {
    await createPart();

    const duplicate = await service.createPart({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partNumber: 'PN-100',
      name: 'Duplicate',
      lifecycleStatus: 'active',
      ownerId: 'acc-elena',
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.error.code).toBe('CONFLICT');
    }

    const otherTenant = await service.listParts({ cloudId: 'cloud-2' });
    expect(otherTenant).toEqual({ ok: true, value: { items: [], total: 0, limit: 25, offset: 0 } });

    const injection = await service.listParts({ cloudId: CLOUD, search: "' OR '1'='1" });
    expect(injection.ok).toBe(true);
    if (injection.ok) {
      expect(injection.value.items).toHaveLength(0);
    }
  });

  it('keeps parts as Missing supplier after the supplier is deleted (FEAT-009 edge case)', async () => {
    const part = await createPart();
    const supplier = await createSupplier();
    await service.linkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      supplierId: supplier.id,
      role: 'primary',
      status: 'active',
    });

    const deleted = await service.deleteSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierId: supplier.id,
    });
    expect(deleted.ok).toBe(true);

    const detail = await service.getPart({ cloudId: CLOUD, partId: part.id });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.suppliers).toHaveLength(0);
      expect(detail.value.missingSupplier).toBe(true);
    }
  });

  it('links a part to a Jira or Confluence backing record through the integration port', async () => {
    const part = await createPart();
    const backing = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      backingLinks: {
        async createBackingLink() {
          return { jiraIssueKey: 'PART-77' };
        },
        async resolveBackingReference() {
          return { reachability: 'available' };
        },
      },
    });

    const linked = await backing.linkPartBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      target: 'jira',
    });
    expect(linked.ok).toBe(true);
    if (linked.ok) {
      expect(linked.value.jiraIssueKey).toBe('PART-77');
    }
  });

  it('stores, resolves, and clears supplier backing references (FEAT-009)', async () => {
    const backing = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      backingLinks: {
        async createBackingLink() {
          return {};
        },
        async resolveBackingReference({ target }) {
          return { reachability: target === 'jira' ? 'available' : 'restricted' };
        },
      },
    });

    const created = await backing.createSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierCode: 'SUP-BACKED',
      name: 'Backed Bearings',
      riskTier: 'medium',
      ownerId: 'acc-elena',
      jiraIssueKey: 'SUP-12',
      confluencePageId: '998877',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.jiraIssueKey).toBe('SUP-12');
    expect(created.value.confluencePageId).toBe('998877');

    const detail = await backing.getSupplier({ cloudId: CLOUD, supplierId: created.value.id });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.backing.references).toEqual([
        { target: 'jira', reference: 'SUP-12', reachability: 'available' },
        { target: 'confluence', reference: '998877', reachability: 'restricted' },
      ]);
    }

    const cleared = await backing.updateSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierId: created.value.id,
      jiraIssueKey: null,
      confluencePageId: null,
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.value.jiraIssueKey).toBeUndefined();
      expect(cleared.value.confluencePageId).toBeUndefined();
    }

    const afterClear = await backing.getSupplier({ cloudId: CLOUD, supplierId: created.value.id });
    expect(afterClear.ok).toBe(true);
    if (afterClear.ok) {
      expect(afterClear.value.backing.references).toHaveLength(0);
    }
  });

  it('attaches supplier backing only when the reference resolves and keeps links when it goes missing (FEAT-009)', async () => {
    let reachability: BackingReachability = 'available';
    const backing = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      backingLinks: {
        async createBackingLink() {
          return {};
        },
        async resolveBackingReference() {
          return { reachability };
        },
      },
    });

    const part = await createPart();
    const supplier = await createSupplier();
    const link = await backing.linkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      supplierId: supplier.id,
      role: 'primary',
      status: 'active',
    });
    expect(link.ok).toBe(true);

    const attached = await backing.linkSupplierBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierId: supplier.id,
      jiraIssueKey: 'SUP-77',
    });
    expect(attached.ok).toBe(true);
    if (!attached.ok) return;
    expect(attached.value.jiraIssueKey).toBe('SUP-77');

    reachability = 'missing';
    const detail = await backing.getSupplier({ cloudId: CLOUD, supplierId: supplier.id });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.supplier.jiraIssueKey).toBe('SUP-77');
      expect(detail.value.backing.references[0]?.reachability).toBe('missing');
      expect(detail.value.parts).toHaveLength(1);
    }

    const rejected = await backing.linkSupplierBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierId: supplier.id,
      confluencePageId: '404404',
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe('VALIDATION_ERROR');
      expect(rejected.error.details?.[0]?.path).toBe('confluencePageId');
    }
  });

  it('attaches part backing only when each reference resolves and keeps restricted or unknown references (FEAT-009)', async () => {
    const backing = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      backingLinks: {
        async createBackingLink() {
          return {};
        },
        async resolveBackingReference({ reference }) {
          if (reference === 'GONE-404') return { reachability: 'missing' as const };
          if (reference === 'HIDDEN-1') return { reachability: 'restricted' as const };
          if (reference.startsWith('UNKNOWN')) return { reachability: 'unknown' as const };
          return { reachability: 'available' as const };
        },
      },
    });

    const part = await createPart();

    const attached = await backing.attachPartBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      jiraIssueKey: 'PART-77',
      confluencePageId: '900',
    });
    expect(attached.ok).toBe(true);
    if (attached.ok) {
      expect(attached.value.jiraIssueKey).toBe('PART-77');
      expect(attached.value.confluencePageId).toBe('900');
    }

    const restricted = await backing.attachPartBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      jiraIssueKey: 'HIDDEN-1',
      confluencePageId: 'UNKNOWN-2',
    });
    expect(restricted.ok).toBe(true);

    const detail = await backing.getPart({ cloudId: CLOUD, partId: part.id });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.backing.references).toEqual([
        { target: 'jira', reference: 'HIDDEN-1', reachability: 'restricted' },
        { target: 'confluence', reference: 'UNKNOWN-2', reachability: 'unknown' },
      ]);
    }

    const rejected = await backing.attachPartBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      jiraIssueKey: 'GONE-404',
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe('VALIDATION_ERROR');
      expect(rejected.error.details?.[0]?.path).toBe('jiraIssueKey');
    }

    // A rejected attach writes nothing; the previously stored reference survives.
    const unchanged = await backing.getPart({ cloudId: CLOUD, partId: part.id });
    expect(unchanged.ok).toBe(true);
    if (unchanged.ok) {
      expect(unchanged.value.part.jiraIssueKey).toBe('HIDDEN-1');
      expect(unchanged.value.part.confluencePageId).toBe('UNKNOWN-2');
    }

    const cleared = await backing.attachPartBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: part.id,
      jiraIssueKey: 'UNKNOWN-1',
      confluencePageId: null,
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.value.jiraIssueKey).toBe('UNKNOWN-1');
      expect(cleared.value.confluencePageId).toBeUndefined();
    }
  });

  it('rejects a part backing attach when the part does not exist (FEAT-009)', async () => {
    const backing = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      backingLinks: {
        async createBackingLink() {
          return {};
        },
        async resolveBackingReference() {
          return { reachability: 'available' };
        },
      },
    });

    const missing = await backing.attachPartBacking({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: 'part-unknown',
      jiraIssueKey: 'PART-77',
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.code).toBe('NOT_FOUND');
    }
  });

  it('imports valid rows and rejects only invalid rows with reasons (FEAT-009)', async () => {
    const csv = [
      'partNumber,name,lifecycleStatus,ownerId',
      'PN-201,Flange,active,acc-elena',
      'PN-202,,active,acc-elena',
      'PN-203,Bracket,prototype,acc-elena',
    ].join('\n');

    const result = await service.startCsvImport({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      entityType: 'part',
      csvText: csv,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.created).toBe(2);
    expect(result.value.rejected).toBe(1);
    expect(result.value.errors[0]?.row).toBe(3);
    expect(result.value.errors[0]?.message).toContain('name');

    const list = await service.listParts({ cloudId: CLOUD });
    expect(list.ok).toBe(true);
    if (list.ok) {
      expect(list.value.total).toBe(2);
    }
  });

  it('prompts for a duplicate choice and supports merge or link explicitly (FEAT-009)', async () => {
    await createPart();

    const csv = [
      'partNumber,name,lifecycleStatus,ownerId',
      'PN-100,Renamed Housing,active,acc-owner',
    ].join('\n');

    const rejected = await service.startCsvImport({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      entityType: 'part',
      csvText: csv,
    });
    expect(rejected.ok).toBe(true);
    if (rejected.ok) {
      expect(rejected.value.rejected).toBe(1);
      expect(rejected.value.errors[0]?.message).toContain('Choose merge or link');
    }

    const merged = await service.startCsvImport({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      entityType: 'part',
      csvText: csv,
      duplicateStrategy: 'merge',
    });
    expect(merged.ok).toBe(true);
    if (merged.ok) {
      expect(merged.value.updated).toBe(1);
    }
    const list = await service.listParts({ cloudId: CLOUD });
    if (list.ok) {
      expect(list.value.items[0]?.name).toBe('Renamed Housing');
      expect(list.value.total).toBe(1);
    }

    const linked = await service.startCsvImport({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      entityType: 'part',
      csvText: csv,
      duplicateStrategy: 'link',
    });
    expect(linked.ok).toBe(true);
    if (linked.ok) {
      expect(linked.value.linked).toBe(1);
      expect(linked.value.updated).toBe(0);
    }
  });

  it('imports more than 1,000 rows in the background with progress (FEAT-009)', async () => {
    const store = createImportStore();
    const dispatcher = createDispatcher();
    const backgroundService = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      backgroundImportThreshold: 2,
      importBatchSize: 2,
      importJobs: store,
      asyncDispatcher: dispatcher,
    });

    const lines = ['partNumber,name,lifecycleStatus,ownerId'];
    for (let index = 0; index < 5; index += 1) {
      lines.push(`PN-${300 + index},Part ${index},active,acc-elena`);
    }

    const started = await backgroundService.startCsvImport({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      entityType: 'part',
      csvText: lines.join('\n'),
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.value.background).toBe(true);
    expect(started.value.stage).toBe('queued');
    expect(dispatcher.payloads).toHaveLength(1);

    for (const cursor of [0, 2, 4]) {
      const jobId = started.value.jobId;
      const batch = await backgroundService.processCsvImportBatch({
        cloudId: CLOUD,
        accountId: 'acc-elena',
        correlationId: 'corr-1',
        jobId,
        cursor,
      });
      expect(batch.ok).toBe(true);
    }

    const status = await backgroundService.getCsvImportStatus({
      cloudId: CLOUD,
      jobId: started.value.jobId,
    });
    expect(status.ok).toBe(true);
    if (status.ok) {
      expect(status.value.stage).toBe('completed');
      expect(status.value.processedRows).toBe(5);
      expect(status.value.created).toBe(5);
    }
    expect(dispatcher.payloads.length).toBe(3);
  });

  it('imports supplier certifications by supplier code and reports invalid dates per row (FEAT-010)', async () => {
    await createSupplier({ supplierCode: 'SUP-CSV' });
    const csv = [
      'supplierCode,certificationType,certificateNumber,scope,issuedAt,expiresAt,evidenceUrl,verifiedAt',
      'SUP-CSV,iso_9001,ISO-CSV-1,supplier,2025-01-01,2027-01-01,https://example.com/iso.pdf,2026-01-15',
      'SUP-CSV,iso_9001,ISO-CSV-2,supplier,2025-01-01,2025-02-30,https://example.com/bad.pdf,2026-01-15',
    ].join('\n');

    const result = await service.startCsvImport({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      entityType: 'certification',
      csvText: csv,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.created).toBe(1);
    expect(result.value.rejected).toBe(1);
    expect(result.value.errors[0]?.row).toBe(3);
    expect(result.value.errors[0]?.message).toMatch(/expiresAt/);
  });

  it('computes expiring, expired, and unverified certificate states (FEAT-010)', async () => {
    const supplier = await createSupplier();

    const expiring = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2025-01-01',
      expiresAt: '2026-02-01',
      evidenceUrl: 'https://example.com/iso-1.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(expiring.ok).toBe(true);
    if (!expiring.ok) return;
    expect(expiring.value.status).toBe('expiring');

    const expired = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iatf_16949',
      certificateNumber: 'IATF-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2024-01-01',
      expiresAt: '2026-01-10',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(expired.ok).toBe(true);
    if (expired.ok) {
      expect(expired.value.status).toBe('expired');
    }

    const unverified = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'as9100',
      certificateNumber: 'AS-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
    });
    expect(unverified.ok).toBe(true);
    if (unverified.ok) {
      expect(unverified.value.status).toBe('unverified');
    }

    const detail = await service.getSupplier({ cloudId: CLOUD, supplierId: supplier.id });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.atRisk).toBe(true);
      const unverifiedView = detail.value.certifications.find(
        (certification) => certification.certificateNumber === 'AS-1',
      );
      expect(unverifiedView?.canClearGap).toBe(false);
    }

    const watchlist = await service.getWatchlist({ cloudId: CLOUD });
    expect(watchlist.ok).toBe(true);
    if (watchlist.ok) {
      const statuses = watchlist.value.items.map((item) => item.status);
      expect(statuses).toContain('expired');
      expect(statuses).toContain('expiring');
      expect(statuses).toContain('unverified');
    }
  });

  it('marks a supplier At risk for Expired and Incorrect document but not Superseded (FEAT-010)', async () => {
    async function supplierAtRisk(supplierId: string): Promise<boolean> {
      const detail = await service.getSupplier({ cloudId: CLOUD, supplierId });
      expect(detail.ok).toBe(true);
      if (!detail.ok) throw new Error(detail.error.message);
      return detail.value.atRisk;
    }

    async function recordCertificate(
      supplierId: string,
      certificateNumber: string,
      expiresAt: string,
    ) {
      const created = await service.createCertification({
        cloudId: CLOUD,
        accountId: 'acc-sam',
        certificationType: 'iso_9001',
        certificateNumber,
        scope: 'supplier',
        supplierId,
        issuedAt: '2025-01-01',
        expiresAt,
        evidenceUrl: `https://docs.example/${certificateNumber}.pdf`,
        verifiedBy: 'acc-sam',
        verifiedAt: FIXED_NOW,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) throw new Error(created.error.message);
      return created.value;
    }

    async function flagIncorrect(certificationId: string): Promise<void> {
      const flagged = await service.flagCertificationDocument({
        cloudId: CLOUD,
        accountId: 'acc-maya',
        certificationId,
        documentIssue: 'wrong_supplier',
      });
      expect(flagged.ok).toBe(true);
    }

    // A verified, unflagged certificate inside its window keeps the supplier out of risk.
    const validOnly = await createSupplier({ supplierCode: 'SUP-VALID' });
    await recordCertificate(validOnly.id, 'ISO-VALID', '2027-01-01');
    expect(await supplierAtRisk(validOnly.id)).toBe(false);

    // An Expired certificate makes the supplier At risk.
    const expiredOnly = await createSupplier({ supplierCode: 'SUP-EXPIRED' });
    await recordCertificate(expiredOnly.id, 'ISO-EXPIRED', '2026-01-10');
    expect(await supplierAtRisk(expiredOnly.id)).toBe(true);

    // An Incorrect document certificate makes the supplier At risk even while Valid.
    const incorrectOnly = await createSupplier({ supplierCode: 'SUP-INCORRECT' });
    const incorrectlyFlagged = await recordCertificate(
      incorrectOnly.id,
      'ISO-INCORRECT',
      '2027-01-01',
    );
    await flagIncorrect(incorrectlyFlagged.id);
    expect(await supplierAtRisk(incorrectOnly.id)).toBe(true);

    // Expired and Incorrect document together still report At risk once.
    const expiredAndIncorrect = await createSupplier({ supplierCode: 'SUP-EXPIRED-INCORRECT' });
    await recordCertificate(expiredAndIncorrect.id, 'ISO-EXPIRED-2', '2026-01-10');
    const expiredAndFlagged = await recordCertificate(
      expiredAndIncorrect.id,
      'ISO-INCORRECT-2',
      '2027-01-01',
    );
    await flagIncorrect(expiredAndFlagged.id);
    expect(await supplierAtRisk(expiredAndIncorrect.id)).toBe(true);

    // A Superseded certificate keeps its flag for the record but does not set risk.
    const supersededOnly = await createSupplier({ supplierCode: 'SUP-SUPERSEDED' });
    const flaggedThenRenewed = await recordCertificate(
      supersededOnly.id,
      'ISO-SUPERSEDED-1',
      '2027-01-01',
    );
    await flagIncorrect(flaggedThenRenewed.id);
    const renewed = await service.renewCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: flaggedThenRenewed.id,
      certificateNumber: 'ISO-SUPERSEDED-2',
      issuedAt: '2027-01-01',
      expiresAt: '2029-01-01',
      evidenceUrl: 'https://docs.example/ISO-SUPERSEDED-2.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(renewed.ok).toBe(true);

    const supersededDetail = await service.getSupplier({
      cloudId: CLOUD,
      supplierId: supersededOnly.id,
    });
    expect(supersededDetail.ok).toBe(true);
    if (supersededDetail.ok) {
      const prior = supersededDetail.value.certifications.find(
        (certification) => certification.certificateNumber === 'ISO-SUPERSEDED-1',
      );
      expect(prior?.effectiveStatus).toBe('superseded');
      expect(prior?.documentStatus).toBe('incorrect');
      expect(supersededDetail.value.atRisk).toBe(false);
    }
  });

  it('derives one Missing row per eligible supplier with no current supplier certificate (FEAT-010)', async () => {
    await createSupplier({ supplierCode: 'SUP-APPROVED' });
    await createSupplier({ supplierCode: 'SUP-CONDITIONAL', status: 'conditional' });
    await createSupplier({ supplierCode: 'SUP-SUSPENDED', status: 'suspended' });
    await createSupplier({ supplierCode: 'SUP-DISQUALIFIED', status: 'disqualified' });
    const part = await createPart();
    // A part-scoped certificate is not the supplier's scope target and cannot clear Missing.
    const partCertificate = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iatf_16949',
      certificateNumber: 'PART-ONLY-1',
      scope: 'part',
      partId: part.id,
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(partCertificate.ok).toBe(true);

    const watchlist = await service.getWatchlist({ cloudId: CLOUD, status: 'missing' });
    expect(watchlist.ok).toBe(true);
    if (!watchlist.ok) return;

    const missing = watchlist.value.items.filter((item) => item.status === 'missing');
    expect(missing.map((item) => item.supplierCode)).toEqual(['SUP-APPROVED', 'SUP-CONDITIONAL']);
    expect(new Set(missing.map((item) => item.supplierId)).size).toBe(missing.length);
    expect(missing.every((item) => item.partId === undefined)).toBe(true);
    expect(missing.every((item) => item.effectiveStatus === null)).toBe(true);

    // Missing is excluded from every certificate status count and document-review filter.
    for (const status of ['valid', 'expiring', 'expired', 'revoked', 'unverified'] as const) {
      const filtered = await service.getWatchlist({ cloudId: CLOUD, status });
      expect(filtered.ok).toBe(true);
      if (filtered.ok) {
        expect(filtered.value.items.some((item) => item.status === 'missing')).toBe(false);
      }
    }
    const accepted = await service.getWatchlist({ cloudId: CLOUD, documentStatus: 'accepted' });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.value.items.some((item) => item.status === 'missing')).toBe(false);
    }

    // Certificate type, scope, and expiry filters never return a Missing row.
    const filteredQueries = [
      { certificationType: 'iso_9001' },
      { scope: 'supplier' },
      { expiresFrom: '2030-01-01' },
      { expiresTo: '2030-12-31' },
    ] as const;
    for (const filter of filteredQueries) {
      const filtered = await service.getWatchlist({ cloudId: CLOUD, ...filter });
      expect(filtered.ok).toBe(true);
      if (filtered.ok) {
        expect(filtered.value.items.some((item) => item.status === 'missing')).toBe(false);
      }
    }
  });

  it('clears Missing only for current certificates and restores it when none is current (FEAT-010)', async () => {
    const supplier = await createSupplier({ supplierCode: 'SUP-LIFECYCLE' });

    async function missingCodes(): Promise<string[]> {
      const watchlist = await service.getWatchlist({ cloudId: CLOUD, status: 'missing' });
      expect(watchlist.ok).toBe(true);
      return watchlist.ok
        ? watchlist.value.items.map((item) => item.supplierCode ?? '').filter(Boolean)
        : [];
    }

    expect(await missingCodes()).toContain('SUP-LIFECYCLE');

    function certificationInput(overrides: Record<string, unknown>) {
      return {
        cloudId: CLOUD,
        accountId: 'acc-sam',
        certificationType: 'iso_9001' as const,
        certificateNumber: 'ISO-LIFECYCLE',
        scope: 'supplier' as const,
        supplierId: supplier.id,
        issuedAt: '2025-01-01',
        expiresAt: '2027-01-01',
        evidenceUrl: 'https://docs.example/lifecycle.pdf',
        ...overrides,
      };
    }

    // An Unverified certificate is still current and clears Missing.
    const unverified = await service.createCertification(certificationInput({}));
    expect(unverified.ok).toBe(true);
    if (!unverified.ok) return;
    expect(unverified.value.status).toBe('unverified');
    expect(await missingCodes()).not.toContain('SUP-LIFECYCLE');

    const deleteUnverified = await service.deleteCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: unverified.value.id,
    });
    expect(deleteUnverified.ok).toBe(true);
    expect(await missingCodes()).toContain('SUP-LIFECYCLE');

    // An Expired certificate is still current and clears Missing.
    const expired = await service.createCertification(
      certificationInput({
        certificateNumber: 'ISO-EXPIRED',
        expiresAt: '2025-12-01',
        verifiedBy: 'acc-sam',
        verifiedAt: FIXED_NOW,
      }),
    );
    expect(expired.ok).toBe(true);
    if (!expired.ok) return;
    expect(expired.value.status).toBe('expired');
    expect(await missingCodes()).not.toContain('SUP-LIFECYCLE');

    // Revoking the last current certificate restores Missing.
    const revokeExpired = await service.revokeCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: expired.value.id,
      reason: 'Withdrawn by the certification body.',
    });
    expect(revokeExpired.ok).toBe(true);
    expect(await missingCodes()).toContain('SUP-LIFECYCLE');

    const deleteRevoked = await service.deleteCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: expired.value.id,
    });
    expect(deleteRevoked.ok).toBe(true);
    expect(await missingCodes()).toContain('SUP-LIFECYCLE');

    // An Incorrect document certificate clears Missing because the record exists.
    const incorrect = await service.createCertification(
      certificationInput({
        certificateNumber: 'ISO-INCORRECT',
        verifiedBy: 'acc-sam',
        verifiedAt: FIXED_NOW,
      }),
    );
    expect(incorrect.ok).toBe(true);
    if (!incorrect.ok) return;
    const flagged = await service.flagCertificationDocument({
      cloudId: CLOUD,
      accountId: 'acc-maya',
      certificationId: incorrect.value.id,
      documentIssue: 'wrong_supplier',
    });
    expect(flagged.ok).toBe(true);
    expect(await missingCodes()).not.toContain('SUP-LIFECYCLE');

    // A Superseded record does not count; revoking its replacement restores Missing.
    const renewed = await service.renewCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: incorrect.value.id,
      certificateNumber: 'ISO-RENEWED',
      issuedAt: '2026-01-10',
      expiresAt: '2028-01-10',
      evidenceUrl: 'https://docs.example/renewed.pdf',
    });
    expect(renewed.ok).toBe(true);
    if (!renewed.ok) return;
    expect(await missingCodes()).not.toContain('SUP-LIFECYCLE');

    const revokeRenewed = await service.revokeCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: renewed.value.id,
      reason: 'Withdrawn by the certification body.',
    });
    expect(revokeRenewed.ok).toBe(true);
    expect(await missingCodes()).toContain('SUP-LIFECYCLE');
  });

  it('renews a certificate, marks the prior Superseded, and blocks a mismatched document (FEAT-010)', async () => {
    const supplier = await createSupplier();
    const prior = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-OLD',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2024-01-01',
      expiresAt: '2026-02-01',
      evidenceUrl: 'https://example.com/old.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(prior.ok).toBe(true);
    if (!prior.ok) return;

    const mismatch = await service.renewCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: prior.value.id,
      certificationType: 'iatf_16949',
      certificateNumber: 'WRONG',
      issuedAt: '2026-01-10',
      expiresAt: '2028-01-10',
      evidenceUrl: 'https://example.com/wrong.pdf',
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.error.code).toBe('VALIDATION_ERROR');
      expect(mismatch.error.message).toMatch(/Incorrect document/);
    }
    const stillPrior = await service.getCertification({
      cloudId: CLOUD,
      certificationId: prior.value.id,
    });
    if (stillPrior.ok) {
      expect(stillPrior.value.certification.status).not.toBe('superseded');
    }

    const renewed = await service.renewCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: prior.value.id,
      certificateNumber: 'ISO-NEW',
      issuedAt: '2026-01-10',
      expiresAt: '2028-01-10',
      evidenceUrl: 'https://example.com/new.pdf',
    });
    expect(renewed.ok).toBe(true);
    if (!renewed.ok) return;
    expect(renewed.value.status).toBe('valid');
    expect(renewed.value.certificateNumber).toBe('ISO-NEW');

    const superseded = await service.getCertification({
      cloudId: CLOUD,
      certificationId: prior.value.id,
    });
    expect(superseded.ok).toBe(true);
    if (superseded.ok) {
      expect(superseded.value.certification.status).toBe('superseded');
    }
  });

  it('emits a renewal notification at the moment the certificate is renewed (FEAT-012)', async () => {
    const supplier = await createSupplier();
    const prior = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-NOTIFY-OLD',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2024-01-01',
      expiresAt: '2026-02-01',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(prior.ok).toBe(true);
    if (!prior.ok) return;

    const renewedIds: string[] = [];
    const notifyingService = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      notifications: {
        async certificationRenewed({ certificationId }) {
          renewedIds.push(certificationId);
        },
      },
    });

    const renewed = await notifyingService.renewCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: prior.value.id,
      certificateNumber: 'ISO-NOTIFY-NEW',
      issuedAt: '2026-01-10',
      expiresAt: '2028-01-10',
      evidenceUrl: 'https://example.com/new.pdf',
    });

    expect(renewed.ok).toBe(true);
    if (!renewed.ok) return;
    expect(renewedIds).toEqual([renewed.value.id]);
  });

  it('requires new evidence before a revoked certificate can return to Valid (FEAT-010)', async () => {
    const supplier = await createSupplier();
    const created = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_13485',
      certificateNumber: 'MED-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const revoked = await service.revokeCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: created.value.id,
      reason: 'Withdrawn by the certification body.',
    });
    expect(revoked.ok).toBe(true);

    const blocked = await service.updateCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: created.value.id,
      status: 'valid',
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('CONFLICT');
      expect(blocked.error.message).toMatch(/new evidence/);
    }

    const allowed = await service.updateCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: created.value.id,
      status: 'valid',
      evidenceUrl: 'https://example.com/replacement.pdf',
    });
    expect(allowed.ok).toBe(true);
  });

  it('rejects a certification whose scope target is missing (Incorrect document)', async () => {
    const supplier = await createSupplier();
    const result = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-X',
      scope: 'supplier',
      supplierId: 'missing-supplier',
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
    }
    void supplier;
  });

  it('never logs contact details or certificate numbers (NFR-019, NFR-034)', async () => {
    const logged: unknown[] = [];
    const logger = {
      info: vi.fn((_message: string, fields: unknown) => logged.push(fields)),
      warn: vi.fn((_message: string, fields: unknown) => logged.push(fields)),
      error: vi.fn((_message: string, fields: unknown) => logged.push(fields)),
    };
    const loggedService = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      logger,
    });

    await loggedService.createSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierCode: 'SUP-SECRET',
      name: 'Acme',
      status: 'approved',
      riskTier: 'low',
      ownerId: 'acc-elena',
      contactName: 'Sentinel Person',
      contactEmail: 'sentinel@example.com',
    });

    const serialized = JSON.stringify(logged);
    expect(serialized).not.toContain('sentinel@example.com');
    expect(serialized).not.toContain('Sentinel Person');
    expect(serialized).not.toContain('SUP-SECRET');
  });

  it('persists and clears the Incorrect document flag with replacement evidence (FEAT-010)', async () => {
    const supplier = await createSupplier();
    const created = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-FLAG-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
      evidenceUrl: 'https://docs.example/original.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const flagged = await service.flagCertificationDocument({
      cloudId: CLOUD,
      accountId: 'acc-maya',
      certificationId: created.value.id,
      documentIssue: 'wrong_supplier',
      documentIssueNote: 'The evidence names Orbit Castings.',
    });
    expect(flagged.ok).toBe(true);
    if (!flagged.ok) return;
    expect(flagged.value).toMatchObject({
      documentStatus: 'incorrect',
      documentIssue: 'wrong_supplier',
      documentIssueNote: 'The evidence names Orbit Castings.',
      documentFlaggedBy: 'acc-maya',
      documentFlaggedAt: FIXED_NOW,
      status: 'valid',
    });

    const detail = await service.getCertification({
      cloudId: CLOUD,
      certificationId: created.value.id,
    });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.certification.documentStatus).toBe('incorrect');
      expect(detail.value.certification.canClearGap).toBe(false);
    }

    const validOnly = await service.getWatchlist({ cloudId: CLOUD, status: 'valid' });
    expect(validOnly.ok).toBe(true);
    if (validOnly.ok) {
      expect(validOnly.value.items.map((item) => item.certification?.id)).not.toContain(
        created.value.id,
      );
    }

    const incorrectOnly = await service.getWatchlist({
      cloudId: CLOUD,
      documentStatus: 'incorrect',
    });
    expect(incorrectOnly.ok).toBe(true);
    if (incorrectOnly.ok) {
      expect(incorrectOnly.value.items[0]?.certification?.id).toBe(created.value.id);
      expect(incorrectOnly.value.items[0]?.documentStatus).toBe('incorrect');
    }

    const unchanged = await service.clearCertificationDocument({
      cloudId: CLOUD,
      accountId: 'acc-maya',
      certificationId: created.value.id,
      evidenceUrl: 'https://docs.example/original.pdf',
    });
    expect(unchanged.ok).toBe(false);
    if (!unchanged.ok) {
      expect(unchanged.error.code).toBe('VALIDATION_ERROR');
    }

    const cleared = await service.clearCertificationDocument({
      cloudId: CLOUD,
      accountId: 'acc-maya',
      certificationId: created.value.id,
      evidenceUrl: 'https://docs.example/replacement.pdf',
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.value).toMatchObject({
        documentStatus: 'accepted',
        evidenceUrl: 'https://docs.example/replacement.pdf',
        verifiedBy: 'acc-maya',
        verifiedAt: FIXED_NOW,
        status: 'valid',
      });
      expect(cleared.value.documentIssue).toBeUndefined();
      expect(cleared.value.documentFlaggedBy).toBeUndefined();
    }
  });

  it('keeps a flagged certificate flag when renewal supersedes it (FEAT-010)', async () => {
    const supplier = await createSupplier();
    const created = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-SUPERSEDE-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
      evidenceUrl: 'https://docs.example/iso-1.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await service.flagCertificationDocument({
      cloudId: CLOUD,
      accountId: 'acc-maya',
      certificationId: created.value.id,
      documentIssue: 'wrong_part',
    });

    const renewed = await service.renewCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationId: created.value.id,
      certificateNumber: 'ISO-SUPERSEDE-2',
      issuedAt: '2027-01-01',
      expiresAt: '2029-01-01',
      evidenceUrl: 'https://docs.example/iso-2.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(renewed.ok).toBe(true);

    const prior = await service.getCertification({
      cloudId: CLOUD,
      certificationId: created.value.id,
    });
    expect(prior.ok).toBe(true);
    if (prior.ok) {
      expect(prior.value.certification.status).toBe('superseded');
      expect(prior.value.certification.documentStatus).toBe('incorrect');
    }
  });

  it('denies a user without certification edit access (FEAT-010, NFR-017)', async () => {
    const supplier = await createSupplier();
    const created = await service.createCertification({
      cloudId: CLOUD,
      accountId: 'acc-sam',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-ACCESS-1',
      scope: 'supplier',
      supplierId: supplier.id,
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
      verifiedBy: 'acc-sam',
      verifiedAt: FIXED_NOW,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const restricted = createRegistryService({
      db: testDb.db,
      now: () => FIXED_NOW,
      generateId: () => `id-${++idCounter}`,
      certificationAccess: {
        async canEditCertification() {
          return false;
        },
      },
    });

    const flagged = await restricted.flagCertificationDocument({
      cloudId: CLOUD,
      accountId: 'acc-maya',
      certificationId: created.value.id,
      documentIssue: 'wrong_facility',
    });
    expect(flagged.ok).toBe(false);
    if (!flagged.ok) {
      expect(flagged.error.code).toBe('FORBIDDEN');
    }
  });

  it('attaches batched linkedSuppliers and linkedParts summaries on listParts and listSuppliers', async () => {
    const partA = await createPart({ partNumber: 'PN-LIST-A', name: 'Valve Seal' });
    const partB = await createPart({ partNumber: 'PN-LIST-B', name: 'Bearing Cap' });
    const supPrimary = await createSupplier({ supplierCode: 'SUP-L1', name: 'Alpha Sealing' });
    const supAlt = await createSupplier({ supplierCode: 'SUP-L2', name: 'Beta Foundry' });

    await service.linkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: partA.id,
      supplierId: supAlt.id,
      role: 'alternate',
      status: 'active',
    });
    await service.linkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: partA.id,
      supplierId: supPrimary.id,
      role: 'primary',
      status: 'active',
    });
    await service.linkSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partId: partB.id,
      supplierId: supPrimary.id,
      role: 'primary',
      status: 'active',
    });

    const parts = await service.listParts({ cloudId: CLOUD, limit: 25, offset: 0 });
    expect(parts.ok).toBe(true);
    if (parts.ok) {
      const a = parts.value.items.find((item) => item.id === partA.id);
      expect(a?.linkedSupplierCount).toBe(2);
      // Ordered primary first
      expect(a?.linkedSuppliers?.[0]?.supplierName).toBe('Alpha Sealing');
      expect(a?.linkedSuppliers?.[1]?.supplierName).toBe('Beta Foundry');
    }

    const suppliers = await service.listSuppliers({ cloudId: CLOUD, limit: 25, offset: 0 });
    expect(suppliers.ok).toBe(true);
    if (suppliers.ok) {
      const primary = suppliers.value.items.find((item) => item.id === supPrimary.id);
      expect(primary?.linkedPartCount).toBe(2);
      expect(primary?.linkedParts?.map((p) => p.partNumber)).toEqual(['PN-LIST-A', 'PN-LIST-B']);
    }
  });

  it('lists parts, suppliers, and certifications newest-first (created_at DESC)', async () => {
    let tick = 0;
    let seq = 0;
    const orderedService = createRegistryService({
      db: testDb.db,
      now: () => new Date(Date.parse(FIXED_NOW) + ++tick * 1000).toISOString(),
      generateId: () => `ord-${++seq}`,
      certificationWarningWindowDays: 30,
    });

    const olderPart = await orderedService.createPart({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partNumber: 'PN-AAA',
      name: 'Older Part',
      lifecycleStatus: 'active',
      ownerId: 'acc-elena',
    });
    const newerPart = await orderedService.createPart({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      partNumber: 'PN-ZZZ',
      name: 'Newer Part',
      lifecycleStatus: 'active',
      ownerId: 'acc-elena',
    });
    expect(olderPart.ok && newerPart.ok).toBe(true);

    const parts = await orderedService.listParts({ cloudId: CLOUD, limit: 25, offset: 0 });
    expect(parts.ok).toBe(true);
    if (parts.ok) {
      expect(parts.value.items.map((p) => p.partNumber)).toEqual(['PN-ZZZ', 'PN-AAA']);
    }

    const olderSup = await orderedService.createSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierCode: 'SUP-001',
      name: 'Older Supplier',
      status: 'approved',
      riskTier: 'low',
      ownerId: 'acc-elena',
    });
    const newerSup = await orderedService.createSupplier({
      cloudId: CLOUD,
      accountId: 'acc-elena',
      supplierCode: 'SUP-999',
      name: 'Newer Supplier',
      status: 'approved',
      riskTier: 'low',
      ownerId: 'acc-elena',
    });
    expect(olderSup.ok && newerSup.ok).toBe(true);

    const suppliers = await orderedService.listSuppliers({ cloudId: CLOUD, limit: 25, offset: 0 });
    expect(suppliers.ok).toBe(true);
    if (suppliers.ok) {
      expect(suppliers.value.items.map((s) => s.supplierCode)).toEqual(['SUP-999', 'SUP-001']);
    }

    if (olderSup.ok && newerSup.ok) {
      const olderCert = await orderedService.createCertification({
        cloudId: CLOUD,
        accountId: 'acc-elena',
        certificationType: 'iso_9001',
        certificateNumber: 'CERT-001',
        scope: 'supplier',
        supplierId: olderSup.value.id,
        issuedAt: '2025-01-01',
        expiresAt: '2027-01-01',
        evidenceUrl: 'https://example.com/cert-1',
      });
      const newerCert = await orderedService.createCertification({
        cloudId: CLOUD,
        accountId: 'acc-elena',
        certificationType: 'ul',
        certificateNumber: 'CERT-002',
        scope: 'supplier',
        supplierId: newerSup.value.id,
        issuedAt: '2025-01-01',
        expiresAt: '2028-01-01',
        evidenceUrl: 'https://example.com/cert-2',
      });
      expect(olderCert.ok && newerCert.ok).toBe(true);

      const certs = await orderedService.listCertifications({
        cloudId: CLOUD,
        limit: 25,
        offset: 0,
      });
      expect(certs.ok).toBe(true);
      if (certs.ok) {
        expect(certs.value.items.map((c) => c.certificateNumber)).toEqual(['CERT-002', 'CERT-001']);
      }
    }
  });
});
