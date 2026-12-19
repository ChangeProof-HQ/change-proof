/**
 * Forge SQL repository for the registry aggregates: `part_record`,
 * `supplier_record`, `part_supplier_link`, and `certification_record`.
 * Every statement binds parameters, selects from a closed column allowlist,
 * and filters by `cloud_id` (NFR-020, NFR-024).
 * Specs: FEAT-009, FEAT-010, schema.md.
 */

import type {
  CertificationRecord,
  CertificationScope,
  CertificationStatus,
  CertificationType,
  DocumentIssue,
  DocumentStatus,
  LinkedPartSummary,
  LinkedPartView,
  LinkedSupplierSummary,
  LinkedSupplierView,
  OpenChangeView,
  PartLifecycleStatus,
  PartRecord,
  PartSupplierLink,
  PartSupplierLinkStatus,
  PartSupplierRole,
  SqlDatabase,
  SqlExecutor,
  SupplierRecord,
  SupplierRiskTier,
  SupplierStatus,
} from './types';

const PART_COLUMNS = [
  'id',
  'part_number',
  'name',
  'description',
  'lifecycle_status',
  'owner_id',
  'jira_issue_key',
  'confluence_page_id',
  'created_at',
  'updated_at',
] as const;

const SUPPLIER_COLUMNS = [
  'id',
  'supplier_code',
  'name',
  'status',
  'risk_tier',
  'owner_id',
  'jira_issue_key',
  'confluence_page_id',
  'contact_name',
  'contact_email',
  'created_at',
  'updated_at',
] as const;

const LINK_COLUMNS = [
  'id',
  'part_id',
  'supplier_id',
  'role',
  'status',
  'approved_at',
  'created_at',
] as const;

const CERTIFICATION_COLUMNS = [
  'id',
  'certification_type',
  'certificate_number',
  'scope',
  'part_id',
  'supplier_id',
  'issued_at',
  'expires_at',
  'status',
  'document_status',
  'document_issue',
  'document_issue_note',
  'document_flagged_by',
  'document_flagged_at',
  'evidence_url',
  'verified_by',
  'verified_at',
  'created_at',
  'updated_at',
] as const;

interface PartRow {
  id: string;
  part_number: string;
  name: string;
  description: string | null;
  lifecycle_status: PartLifecycleStatus;
  owner_id: string;
  jira_issue_key: string | null;
  confluence_page_id: string | null;
  created_at: string;
  updated_at: string;
}

interface SupplierRow {
  id: string;
  supplier_code: string;
  name: string;
  status: SupplierStatus;
  risk_tier: SupplierRiskTier;
  owner_id: string;
  jira_issue_key: string | null;
  confluence_page_id: string | null;
  contact_name: string | null;
  contact_email: string | null;
  created_at: string;
  updated_at: string;
}

interface LinkRow {
  id: string;
  part_id: string;
  supplier_id: string;
  role: PartSupplierRole;
  status: PartSupplierLinkStatus;
  approved_at: string | null;
  created_at: string;
}

interface CertificationRow {
  id: string;
  certification_type: CertificationType;
  certificate_number: string;
  scope: CertificationScope;
  part_id: string | null;
  supplier_id: string | null;
  issued_at: string;
  expires_at: string;
  status: CertificationStatus;
  document_status: DocumentStatus;
  document_issue: DocumentIssue | null;
  document_issue_note: string | null;
  document_flagged_by: string | null;
  document_flagged_at: string | null;
  evidence_url: string | null;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

interface JoinedSupplierRow extends LinkRow {
  supplier_code: string;
  supplier_name: string;
  supplier_status: SupplierStatus;
  risk_tier: SupplierRiskTier;
}

interface JoinedPartRow extends LinkRow {
  part_number: string;
  part_name: string;
  lifecycle_status: PartLifecycleStatus;
}

interface ChangeRow {
  id: string;
  jira_issue_key: string;
  title: string;
  status: string;
}

function mapPartRow(row: PartRow): PartRecord {
  return {
    id: row.id,
    partNumber: row.part_number,
    name: row.name,
    ...(row.description !== null ? { description: row.description } : {}),
    lifecycleStatus: row.lifecycle_status,
    ownerId: row.owner_id,
    ...(row.jira_issue_key !== null ? { jiraIssueKey: row.jira_issue_key } : {}),
    ...(row.confluence_page_id !== null ? { confluencePageId: row.confluence_page_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSupplierRow(row: SupplierRow): SupplierRecord {
  return {
    id: row.id,
    supplierCode: row.supplier_code,
    name: row.name,
    status: row.status,
    riskTier: row.risk_tier,
    ownerId: row.owner_id,
    ...(row.jira_issue_key !== null ? { jiraIssueKey: row.jira_issue_key } : {}),
    ...(row.confluence_page_id !== null ? { confluencePageId: row.confluence_page_id } : {}),
    ...(row.contact_name !== null ? { contactName: row.contact_name } : {}),
    ...(row.contact_email !== null ? { contactEmail: row.contact_email } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLinkRow(row: LinkRow): PartSupplierLink {
  return {
    id: row.id,
    partId: row.part_id,
    supplierId: row.supplier_id,
    role: row.role,
    status: row.status,
    ...(row.approved_at !== null ? { approvedAt: row.approved_at } : {}),
    createdAt: row.created_at,
  };
}

function mapCertificationRow(row: CertificationRow): CertificationRecord {
  return {
    id: row.id,
    certificationType: row.certification_type,
    certificateNumber: row.certificate_number,
    scope: row.scope,
    ...(row.part_id !== null ? { partId: row.part_id } : {}),
    ...(row.supplier_id !== null ? { supplierId: row.supplier_id } : {}),
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    status: row.status,
    documentStatus: row.document_status,
    ...(row.document_issue !== null ? { documentIssue: row.document_issue } : {}),
    ...(row.document_issue_note !== null ? { documentIssueNote: row.document_issue_note } : {}),
    ...(row.document_flagged_by !== null ? { documentFlaggedBy: row.document_flagged_by } : {}),
    ...(row.document_flagged_at !== null ? { documentFlaggedAt: row.document_flagged_at } : {}),
    ...(row.evidence_url !== null ? { evidenceUrl: row.evidence_url } : {}),
    ...(row.verified_by !== null ? { verifiedBy: row.verified_by } : {}),
    ...(row.verified_at !== null ? { verifiedAt: row.verified_at } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapChangeRow(row: ChangeRow): OpenChangeView {
  return {
    id: row.id,
    jiraIssueKey: row.jira_issue_key,
    title: row.title,
    status: row.status,
  };
}

export interface ListPartsFilter {
  search?: string;
  lifecycleStatus?: PartLifecycleStatus;
  ownerId?: string;
  limit: number;
  offset: number;
}

export interface ListSuppliersFilter {
  search?: string;
  status?: SupplierStatus;
  riskTier?: SupplierRiskTier;
  ownerId?: string;
  limit: number;
  offset: number;
}

export interface ListCertificationsFilter {
  status?: CertificationStatus;
  certificationType?: CertificationType;
  scope?: CertificationScope;
  partId?: string;
  supplierId?: string;
  documentStatus?: DocumentStatus;
  /** Inclusive lower bound for expiry-date filtering (YYYY-MM-DD). */
  expiresFrom?: string;
  /** Inclusive upper bound for expiry-date filtering (YYYY-MM-DD). */
  expiresTo?: string;
  /** When set, `status` is interpreted against today's date instead of the stored enum. */
  today?: string;
  warningUntil?: string;
  limit: number;
  offset: number;
}

export interface PartPatch {
  partNumber?: string;
  name?: string;
  description?: string | null;
  lifecycleStatus?: PartLifecycleStatus;
  ownerId?: string;
  jiraIssueKey?: string | null;
  confluencePageId?: string | null;
  updatedAt: string;
}

export interface SupplierPatch {
  supplierCode?: string;
  name?: string;
  status?: SupplierStatus;
  riskTier?: SupplierRiskTier;
  ownerId?: string;
  jiraIssueKey?: string | null;
  confluencePageId?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  updatedAt: string;
}

export interface CertificationPatch {
  certificationType?: CertificationType;
  certificateNumber?: string;
  scope?: CertificationScope;
  partId?: string | null;
  supplierId?: string | null;
  issuedAt?: string;
  expiresAt?: string;
  status?: CertificationStatus;
  documentStatus?: DocumentStatus;
  documentIssue?: DocumentIssue | null;
  documentIssueNote?: string | null;
  documentFlaggedBy?: string | null;
  documentFlaggedAt?: string | null;
  evidenceUrl?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  updatedAt: string;
}

const PART_SELECT = PART_COLUMNS.join(', ');
const SUPPLIER_SELECT = SUPPLIER_COLUMNS.join(', ');
const LINK_SELECT = LINK_COLUMNS.join(', ');
const CERTIFICATION_SELECT = CERTIFICATION_COLUMNS.join(', ');

const PART_UPDATE_COLUMNS: Record<Exclude<keyof PartPatch, 'updatedAt'>, string> = {
  partNumber: 'part_number',
  name: 'name',
  description: 'description',
  lifecycleStatus: 'lifecycle_status',
  ownerId: 'owner_id',
  jiraIssueKey: 'jira_issue_key',
  confluencePageId: 'confluence_page_id',
};

const SUPPLIER_UPDATE_COLUMNS: Record<Exclude<keyof SupplierPatch, 'updatedAt'>, string> = {
  supplierCode: 'supplier_code',
  name: 'name',
  status: 'status',
  riskTier: 'risk_tier',
  ownerId: 'owner_id',
  jiraIssueKey: 'jira_issue_key',
  confluencePageId: 'confluence_page_id',
  contactName: 'contact_name',
  contactEmail: 'contact_email',
};

const CERTIFICATION_UPDATE_COLUMNS: Record<
  Exclude<keyof CertificationPatch, 'updatedAt'>,
  string
> = {
  certificationType: 'certification_type',
  certificateNumber: 'certificate_number',
  scope: 'scope',
  partId: 'part_id',
  supplierId: 'supplier_id',
  issuedAt: 'issued_at',
  expiresAt: 'expires_at',
  status: 'status',
  documentStatus: 'document_status',
  documentIssue: 'document_issue',
  documentIssueNote: 'document_issue_note',
  documentFlaggedBy: 'document_flagged_by',
  documentFlaggedAt: 'document_flagged_at',
  evidenceUrl: 'evidence_url',
  verifiedBy: 'verified_by',
  verifiedAt: 'verified_at',
};

function buildUpdate(
  table: string,
  columns: Record<string, string>,
  patch: object,
  cloudId: string,
  id: string,
): { sql: string; params: Array<string | number | null> } {
  const assignments: string[] = [];
  const params: Array<string | number | null> = [];
  const values = patch as Record<string, unknown>;
  for (const [field, column] of Object.entries(columns)) {
    if (values[field] !== undefined) {
      assignments.push(`${column} = ?`);
      params.push(values[field] as string | number | null);
    }
  }
  params.push(cloudId, id);
  return {
    sql: `UPDATE ${table} SET ${assignments.join(', ')} WHERE cloud_id = ? AND id = ?`,
    params,
  };
}

export interface RegistryRepository {
  findPartById(cloudId: string, id: string, executor?: SqlExecutor): Promise<PartRecord | null>;
  findPartByNumber(
    cloudId: string,
    partNumber: string,
    executor?: SqlExecutor,
  ): Promise<PartRecord | null>;
  listParts(
    cloudId: string,
    filter: ListPartsFilter,
  ): Promise<{ items: PartRecord[]; total: number }>;
  insertPart(cloudId: string, part: PartRecord, executor: SqlExecutor): Promise<void>;
  updatePart(
    cloudId: string,
    id: string,
    patch: PartPatch,
    executor: SqlExecutor,
  ): Promise<PartRecord | null>;
  deletePart(cloudId: string, id: string, executor: SqlExecutor): Promise<boolean>;
  listPartSuppliers(cloudId: string, partId: string): Promise<LinkedSupplierView[]>;
  listPartSupplierSummaries(
    cloudId: string,
    partIds: readonly string[],
  ): Promise<Map<string, { items: LinkedSupplierSummary[]; total: number }>>;
  listSupplierPartSummaries(
    cloudId: string,
    supplierIds: readonly string[],
  ): Promise<Map<string, { items: LinkedPartSummary[]; total: number }>>;
  listOpenChangesForPart(cloudId: string, partId: string): Promise<OpenChangeView[]>;
  listOpenChangesForSupplier(cloudId: string, supplierId: string): Promise<OpenChangeView[]>;

  findSupplierById(
    cloudId: string,
    id: string,
    executor?: SqlExecutor,
  ): Promise<SupplierRecord | null>;
  findSupplierByCode(
    cloudId: string,
    supplierCode: string,
    executor?: SqlExecutor,
  ): Promise<SupplierRecord | null>;
  listSuppliers(
    cloudId: string,
    filter: ListSuppliersFilter,
  ): Promise<{ items: SupplierRecord[]; total: number }>;
  insertSupplier(cloudId: string, supplier: SupplierRecord, executor: SqlExecutor): Promise<void>;
  updateSupplier(
    cloudId: string,
    id: string,
    patch: SupplierPatch,
    executor: SqlExecutor,
  ): Promise<SupplierRecord | null>;
  deleteSupplier(cloudId: string, id: string, executor: SqlExecutor): Promise<boolean>;
  listSupplierParts(cloudId: string, supplierId: string): Promise<LinkedPartView[]>;

  findLinkById(
    cloudId: string,
    id: string,
    executor?: SqlExecutor,
  ): Promise<PartSupplierLink | null>;
  findLinkByPair(
    cloudId: string,
    partId: string,
    supplierId: string,
    executor?: SqlExecutor,
  ): Promise<PartSupplierLink | null>;
  insertLink(cloudId: string, link: PartSupplierLink, executor: SqlExecutor): Promise<void>;
  updateLink(
    cloudId: string,
    id: string,
    patch: { role?: PartSupplierRole; status?: PartSupplierLinkStatus; approvedAt?: string | null },
    executor: SqlExecutor,
  ): Promise<PartSupplierLink | null>;
  deleteLink(cloudId: string, id: string, executor: SqlExecutor): Promise<boolean>;
  deleteLinksForPart(cloudId: string, partId: string, executor: SqlExecutor): Promise<number>;
  deleteLinksForSupplier(
    cloudId: string,
    supplierId: string,
    executor: SqlExecutor,
  ): Promise<number>;
  listLinksForPart(cloudId: string, partId: string): Promise<PartSupplierLink[]>;

  findCertificationById(
    cloudId: string,
    id: string,
    executor?: SqlExecutor,
  ): Promise<CertificationRecord | null>;
  listCertifications(
    cloudId: string,
    filter: ListCertificationsFilter,
  ): Promise<{ items: CertificationRecord[]; total: number }>;
  listCertificationsForPart(
    cloudId: string,
    partId: string,
    executor?: SqlExecutor,
  ): Promise<CertificationRecord[]>;
  listCertificationsForSupplier(
    cloudId: string,
    supplierId: string,
    executor?: SqlExecutor,
  ): Promise<CertificationRecord[]>;
  findCertificationByNumber(
    cloudId: string,
    certificateNumber: string,
    scope: CertificationScope,
    targetId: string,
    executor?: SqlExecutor,
  ): Promise<CertificationRecord | null>;
  insertCertification(
    cloudId: string,
    certification: CertificationRecord,
    executor: SqlExecutor,
  ): Promise<void>;
  updateCertification(
    cloudId: string,
    id: string,
    patch: CertificationPatch,
    executor: SqlExecutor,
  ): Promise<CertificationRecord | null>;
  deleteCertification(cloudId: string, id: string, executor: SqlExecutor): Promise<boolean>;
  listSuppliersWithoutCertifications(cloudId: string): Promise<SupplierRecord[]>;
  countCertificationsForPart(cloudId: string, partId: string): Promise<number>;
  countCertificationsForSupplier(cloudId: string, supplierId: string): Promise<number>;
  countChangesForPart(cloudId: string, partId: string): Promise<number>;
  countPartsForSupplier(cloudId: string, supplierId: string): Promise<number>;
  supplierCodeExists(cloudId: string, supplierCode: string): Promise<boolean>;
  partNumberExists(cloudId: string, partNumber: string): Promise<boolean>;
}

export function createRegistryRepository(db: SqlDatabase): RegistryRepository {
  return {
    async findPartById(cloudId, id, executor = db) {
      const result = await executor.query<PartRow>(
        `SELECT ${PART_SELECT} FROM part_record WHERE cloud_id = ? AND id = ? LIMIT 1`,
        [cloudId, id],
      );
      return result.rows[0] ? mapPartRow(result.rows[0]) : null;
    },

    async findPartByNumber(cloudId, partNumber, executor = db) {
      const result = await executor.query<PartRow>(
        `SELECT ${PART_SELECT} FROM part_record WHERE cloud_id = ? AND part_number = ? LIMIT 1`,
        [cloudId, partNumber],
      );
      return result.rows[0] ? mapPartRow(result.rows[0]) : null;
    },

    async listParts(cloudId, filter) {
      const where: string[] = ['cloud_id = ?'];
      const params: Array<string | number> = [cloudId];
      if (filter.lifecycleStatus) {
        where.push('lifecycle_status = ?');
        params.push(filter.lifecycleStatus);
      }
      if (filter.ownerId) {
        where.push('owner_id = ?');
        params.push(filter.ownerId);
      }
      if (filter.search) {
        where.push('(LOWER(part_number) LIKE ? OR LOWER(name) LIKE ?)');
        const needle = `%${filter.search.toLowerCase()}%`;
        params.push(needle, needle);
      }
      const clause = where.join(' AND ');
      const count = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM part_record WHERE ${clause}`,
        params,
      );
      const safeLimit = Math.max(1, Math.min(1000, Math.trunc(filter.limit)));
      const safeOffset = Math.max(0, Math.trunc(filter.offset));
      const rows = await db.query<PartRow>(
        `SELECT ${PART_SELECT} FROM part_record WHERE ${clause}
         ORDER BY created_at DESC, part_number ASC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
        params,
      );
      return {
        items: rows.rows.map(mapPartRow),
        total: Number(count.rows[0]?.total ?? 0),
      };
    },

    async insertPart(cloudId, part, executor) {
      await executor.execute(
        `INSERT INTO part_record (
          cloud_id, id, part_number, name, description, lifecycle_status, owner_id,
          jira_issue_key, confluence_page_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          part.id,
          part.partNumber,
          part.name,
          part.description ?? null,
          part.lifecycleStatus,
          part.ownerId,
          part.jiraIssueKey ?? null,
          part.confluencePageId ?? null,
          part.createdAt,
          part.updatedAt,
        ],
      );
    },

    async updatePart(cloudId, id, patch, executor) {
      const { sql, params } = buildUpdate('part_record', PART_UPDATE_COLUMNS, patch, cloudId, id);
      await executor.execute(sql, params);
      return this.findPartById(cloudId, id, executor);
    },

    async deletePart(cloudId, id, executor) {
      const result = await executor.execute(
        'DELETE FROM part_record WHERE cloud_id = ? AND id = ?',
        [cloudId, id],
      );
      return result.changes > 0;
    },

    async listPartSuppliers(cloudId, partId) {
      const result = await db.query<JoinedSupplierRow>(
        `SELECT l.id, l.part_id, l.supplier_id, l.role, l.status, l.approved_at, l.created_at,
                s.supplier_code, s.name AS supplier_name, s.status AS supplier_status, s.risk_tier
         FROM part_supplier_link l
         JOIN supplier_record s ON s.cloud_id = l.cloud_id AND s.id = l.supplier_id
         WHERE l.cloud_id = ? AND l.part_id = ?
         ORDER BY CASE l.role WHEN 'primary' THEN 0 WHEN 'secondary' THEN 1 ELSE 2 END,
                  s.name ASC`,
        [cloudId, partId],
      );
      return result.rows.map((row) => ({
        ...mapLinkRow(row),
        supplierCode: row.supplier_code,
        supplierName: row.supplier_name,
        supplierStatus: row.supplier_status,
        riskTier: row.risk_tier,
      }));
    },

    async listPartSupplierSummaries(cloudId, partIds) {
      const grouped = new Map<string, { items: LinkedSupplierSummary[]; total: number }>();
      if (partIds.length === 0) {
        return grouped;
      }
      const placeholders = partIds.map(() => '?').join(', ');
      const result = await db.query<JoinedSupplierRow>(
        `SELECT l.id, l.part_id, l.supplier_id, l.role, l.status, l.approved_at, l.created_at,
                s.supplier_code, s.name AS supplier_name, s.status AS supplier_status, s.risk_tier
         FROM part_supplier_link l
         JOIN supplier_record s ON s.cloud_id = l.cloud_id AND s.id = l.supplier_id
         WHERE l.cloud_id = ? AND l.part_id IN (${placeholders})
         ORDER BY CASE l.role WHEN 'primary' THEN 0 WHEN 'secondary' THEN 1 ELSE 2 END,
                  s.name ASC`,
        [cloudId, ...partIds],
      );
      for (const row of result.rows) {
        const entry = grouped.get(row.part_id) ?? { items: [], total: 0 };
        entry.total += 1;
        if (entry.items.length < 3) {
          entry.items.push({
            id: row.id,
            supplierId: row.supplier_id,
            supplierCode: row.supplier_code,
            supplierName: row.supplier_name,
            role: row.role,
            status: row.status,
          });
        }
        grouped.set(row.part_id, entry);
      }
      return grouped;
    },

    async listSupplierPartSummaries(cloudId, supplierIds) {
      const grouped = new Map<string, { items: LinkedPartSummary[]; total: number }>();
      if (supplierIds.length === 0) {
        return grouped;
      }
      const placeholders = supplierIds.map(() => '?').join(', ');
      const result = await db.query<JoinedPartRow>(
        `SELECT l.id, l.part_id, l.supplier_id, l.role, l.status, l.approved_at, l.created_at,
                p.part_number, p.name AS part_name, p.lifecycle_status
         FROM part_supplier_link l
         JOIN part_record p ON p.cloud_id = l.cloud_id AND p.id = l.part_id
         WHERE l.cloud_id = ? AND l.supplier_id IN (${placeholders})
         ORDER BY CASE l.role WHEN 'primary' THEN 0 WHEN 'secondary' THEN 1 ELSE 2 END,
                  p.part_number ASC`,
        [cloudId, ...supplierIds],
      );
      for (const row of result.rows) {
        const entry = grouped.get(row.supplier_id) ?? { items: [], total: 0 };
        entry.total += 1;
        if (entry.items.length < 3) {
          entry.items.push({
            id: row.id,
            partId: row.part_id,
            partNumber: row.part_number,
            partName: row.part_name,
            role: row.role,
            status: row.status,
          });
        }
        grouped.set(row.supplier_id, entry);
      }
      return grouped;
    },

    async listOpenChangesForPart(cloudId, partId) {
      const result = await db.query<ChangeRow>(
        `SELECT id, jira_issue_key, title, status FROM change_record
         WHERE cloud_id = ? AND part_id = ? AND status NOT IN ('closed', 'orphaned')
         ORDER BY updated_at DESC LIMIT 50`,
        [cloudId, partId],
      );
      return result.rows.map(mapChangeRow);
    },

    async listOpenChangesForSupplier(cloudId, supplierId) {
      const result = await db.query<ChangeRow>(
        `SELECT c.id, c.jira_issue_key, c.title, c.status
         FROM change_record c
         WHERE c.cloud_id = ? AND c.status NOT IN ('closed', 'orphaned')
           AND EXISTS (
             SELECT 1 FROM part_supplier_link l
             WHERE l.cloud_id = c.cloud_id AND l.part_id = c.part_id AND l.supplier_id = ?
           )
         ORDER BY c.updated_at DESC LIMIT 50`,
        [cloudId, supplierId],
      );
      return result.rows.map(mapChangeRow);
    },

    async findSupplierById(cloudId, id, executor = db) {
      const result = await executor.query<SupplierRow>(
        `SELECT ${SUPPLIER_SELECT} FROM supplier_record WHERE cloud_id = ? AND id = ? LIMIT 1`,
        [cloudId, id],
      );
      return result.rows[0] ? mapSupplierRow(result.rows[0]) : null;
    },

    async findSupplierByCode(cloudId, supplierCode, executor = db) {
      const result = await executor.query<SupplierRow>(
        `SELECT ${SUPPLIER_SELECT} FROM supplier_record WHERE cloud_id = ? AND supplier_code = ? LIMIT 1`,
        [cloudId, supplierCode],
      );
      return result.rows[0] ? mapSupplierRow(result.rows[0]) : null;
    },

    async listSuppliers(cloudId, filter) {
      const where: string[] = ['cloud_id = ?'];
      const params: Array<string | number> = [cloudId];
      if (filter.status) {
        where.push('status = ?');
        params.push(filter.status);
      }
      if (filter.riskTier) {
        where.push('risk_tier = ?');
        params.push(filter.riskTier);
      }
      if (filter.ownerId) {
        where.push('owner_id = ?');
        params.push(filter.ownerId);
      }
      if (filter.search) {
        where.push('(LOWER(supplier_code) LIKE ? OR LOWER(name) LIKE ?)');
        const needle = `%${filter.search.toLowerCase()}%`;
        params.push(needle, needle);
      }
      const clause = where.join(' AND ');
      const count = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM supplier_record WHERE ${clause}`,
        params,
      );
      const safeLimit = Math.max(1, Math.min(1000, Math.trunc(filter.limit)));
      const safeOffset = Math.max(0, Math.trunc(filter.offset));
      const rows = await db.query<SupplierRow>(
        `SELECT ${SUPPLIER_SELECT} FROM supplier_record WHERE ${clause}
         ORDER BY created_at DESC, supplier_code ASC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
        params,
      );
      return {
        items: rows.rows.map(mapSupplierRow),
        total: Number(count.rows[0]?.total ?? 0),
      };
    },

    async insertSupplier(cloudId, supplier, executor) {
      await executor.execute(
        `INSERT INTO supplier_record (
          cloud_id, id, supplier_code, name, status, risk_tier, owner_id,
          jira_issue_key, confluence_page_id, contact_name, contact_email, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          supplier.id,
          supplier.supplierCode,
          supplier.name,
          supplier.status,
          supplier.riskTier,
          supplier.ownerId,
          supplier.jiraIssueKey ?? null,
          supplier.confluencePageId ?? null,
          supplier.contactName ?? null,
          supplier.contactEmail ?? null,
          supplier.createdAt,
          supplier.updatedAt,
        ],
      );
    },

    async updateSupplier(cloudId, id, patch, executor) {
      const { sql, params } = buildUpdate(
        'supplier_record',
        SUPPLIER_UPDATE_COLUMNS,
        patch,
        cloudId,
        id,
      );
      await executor.execute(sql, params);
      return this.findSupplierById(cloudId, id, executor);
    },

    async deleteSupplier(cloudId, id, executor) {
      const result = await executor.execute(
        'DELETE FROM supplier_record WHERE cloud_id = ? AND id = ?',
        [cloudId, id],
      );
      return result.changes > 0;
    },

    async listSupplierParts(cloudId, supplierId) {
      const result = await db.query<JoinedPartRow>(
        `SELECT l.id, l.part_id, l.supplier_id, l.role, l.status, l.approved_at, l.created_at,
                p.part_number, p.name AS part_name, p.lifecycle_status
         FROM part_supplier_link l
         JOIN part_record p ON p.cloud_id = l.cloud_id AND p.id = l.part_id
         WHERE l.cloud_id = ? AND l.supplier_id = ?
         ORDER BY p.part_number ASC`,
        [cloudId, supplierId],
      );
      return result.rows.map((row) => ({
        ...mapLinkRow(row),
        partNumber: row.part_number,
        partName: row.part_name,
        lifecycleStatus: row.lifecycle_status,
      }));
    },

    async findLinkById(cloudId, id, executor = db) {
      const result = await executor.query<LinkRow>(
        `SELECT ${LINK_SELECT} FROM part_supplier_link WHERE cloud_id = ? AND id = ? LIMIT 1`,
        [cloudId, id],
      );
      return result.rows[0] ? mapLinkRow(result.rows[0]) : null;
    },

    async findLinkByPair(cloudId, partId, supplierId, executor = db) {
      const result = await executor.query<LinkRow>(
        `SELECT ${LINK_SELECT} FROM part_supplier_link
         WHERE cloud_id = ? AND part_id = ? AND supplier_id = ? LIMIT 1`,
        [cloudId, partId, supplierId],
      );
      return result.rows[0] ? mapLinkRow(result.rows[0]) : null;
    },

    async insertLink(cloudId, link, executor) {
      await executor.execute(
        `INSERT INTO part_supplier_link (
          cloud_id, id, part_id, supplier_id, role, status, approved_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          link.id,
          link.partId,
          link.supplierId,
          link.role,
          link.status,
          link.approvedAt ?? null,
          link.createdAt,
        ],
      );
    },

    async deleteLink(cloudId, id, executor) {
      const result = await executor.execute(
        'DELETE FROM part_supplier_link WHERE cloud_id = ? AND id = ?',
        [cloudId, id],
      );
      return result.changes > 0;
    },

    async updateLink(cloudId, id, patch, executor) {
      const assignments: string[] = [];
      const params: Array<string | null> = [];
      if (patch.role !== undefined) {
        assignments.push('role = ?');
        params.push(patch.role);
      }
      if (patch.status !== undefined) {
        assignments.push('status = ?');
        params.push(patch.status);
      }
      if (patch.approvedAt !== undefined) {
        assignments.push('approved_at = ?');
        params.push(patch.approvedAt);
      }
      if (assignments.length > 0) {
        params.push(cloudId, id);
        await executor.execute(
          `UPDATE part_supplier_link SET ${assignments.join(', ')} WHERE cloud_id = ? AND id = ?`,
          params,
        );
      }
      return this.findLinkById(cloudId, id, executor);
    },

    async deleteLinksForPart(cloudId, partId, executor) {
      const result = await executor.execute(
        'DELETE FROM part_supplier_link WHERE cloud_id = ? AND part_id = ?',
        [cloudId, partId],
      );
      return result.changes;
    },

    async deleteLinksForSupplier(cloudId, supplierId, executor) {
      const result = await executor.execute(
        'DELETE FROM part_supplier_link WHERE cloud_id = ? AND supplier_id = ?',
        [cloudId, supplierId],
      );
      return result.changes;
    },

    async listLinksForPart(cloudId, partId) {
      const result = await db.query<LinkRow>(
        `SELECT ${LINK_SELECT} FROM part_supplier_link
         WHERE cloud_id = ? AND part_id = ? ORDER BY created_at ASC`,
        [cloudId, partId],
      );
      return result.rows.map(mapLinkRow);
    },

    async findCertificationById(cloudId, id, executor = db) {
      const result = await executor.query<CertificationRow>(
        `SELECT ${CERTIFICATION_SELECT} FROM certification_record
         WHERE cloud_id = ? AND id = ? LIMIT 1`,
        [cloudId, id],
      );
      return result.rows[0] ? mapCertificationRow(result.rows[0]) : null;
    },

    async listCertifications(cloudId, filter) {
      const where: string[] = ['cloud_id = ?'];
      const params: Array<string | number> = [cloudId];

      if (filter.certificationType) {
        where.push('certification_type = ?');
        params.push(filter.certificationType);
      }
      if (filter.scope) {
        where.push('scope = ?');
        params.push(filter.scope);
      }
      if (filter.partId) {
        where.push('part_id = ?');
        params.push(filter.partId);
      }
      if (filter.supplierId) {
        where.push('supplier_id = ?');
        params.push(filter.supplierId);
      }
      if (filter.documentStatus) {
        where.push('document_status = ?');
        params.push(filter.documentStatus);
      }
      if (filter.expiresFrom) {
        where.push('expires_at >= ?');
        params.push(filter.expiresFrom);
      }
      if (filter.expiresTo) {
        where.push('expires_at <= ?');
        params.push(filter.expiresTo);
      }

      if (filter.status) {
        const terminal = "status NOT IN ('revoked', 'superseded')";
        if (filter.status === 'valid' && filter.today && filter.warningUntil) {
          where.push(`${terminal} AND verified_at IS NOT NULL AND expires_at > ?`);
          params.push(filter.warningUntil);
          // FEAT-010: an incorrect certificate keeps its expiry state but never counts as Valid.
          where.push("document_status = 'accepted'");
        } else if (filter.status === 'expiring' && filter.today && filter.warningUntil) {
          where.push(
            `${terminal} AND verified_at IS NOT NULL AND expires_at >= ? AND expires_at <= ?`,
          );
          params.push(filter.today, filter.warningUntil);
        } else if (filter.status === 'expired' && filter.today) {
          where.push(`${terminal} AND verified_at IS NOT NULL AND expires_at < ?`);
          params.push(filter.today);
        } else if (filter.status === 'unverified') {
          where.push(`${terminal} AND verified_at IS NULL`);
        } else if (filter.status === 'valid') {
          where.push("status = 'valid' AND document_status = 'accepted'");
        } else {
          where.push('status = ?');
          params.push(filter.status);
        }
      }

      const clause = where.join(' AND ');
      const count = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM certification_record WHERE ${clause}`,
        params,
      );
      const safeLimit = Math.max(1, Math.min(1000, Math.trunc(filter.limit)));
      const safeOffset = Math.max(0, Math.trunc(filter.offset));
      const rows = await db.query<CertificationRow>(
        `SELECT ${CERTIFICATION_SELECT} FROM certification_record WHERE ${clause}
         ORDER BY created_at DESC, expires_at ASC, certificate_number ASC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
        params,
      );
      return {
        items: rows.rows.map(mapCertificationRow),
        total: Number(count.rows[0]?.total ?? 0),
      };
    },

    async listCertificationsForPart(cloudId, partId, executor = db) {
      const result = await executor.query<CertificationRow>(
        `SELECT ${CERTIFICATION_SELECT} FROM certification_record
         WHERE cloud_id = ? AND part_id = ? ORDER BY expires_at ASC`,
        [cloudId, partId],
      );
      return result.rows.map(mapCertificationRow);
    },

    async listCertificationsForSupplier(cloudId, supplierId, executor = db) {
      const result = await executor.query<CertificationRow>(
        `SELECT ${CERTIFICATION_SELECT} FROM certification_record
         WHERE cloud_id = ? AND supplier_id = ? ORDER BY expires_at ASC`,
        [cloudId, supplierId],
      );
      return result.rows.map(mapCertificationRow);
    },

    async findCertificationByNumber(cloudId, certificateNumber, scope, targetId, executor = db) {
      const column = scope === 'part' ? 'part_id' : 'supplier_id';
      const result = await executor.query<CertificationRow>(
        `SELECT ${CERTIFICATION_SELECT} FROM certification_record
         WHERE cloud_id = ? AND certificate_number = ? AND scope = ? AND ${column} = ?
         LIMIT 1`,
        [cloudId, certificateNumber, scope, targetId],
      );
      return result.rows[0] ? mapCertificationRow(result.rows[0]) : null;
    },

    async insertCertification(cloudId, certification, executor) {
      await executor.execute(
        `INSERT INTO certification_record (
          cloud_id, id, certification_type, certificate_number, scope, part_id, supplier_id,
          issued_at, expires_at, status, document_status, document_issue, document_issue_note,
          document_flagged_by, document_flagged_at, evidence_url, verified_by, verified_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          certification.id,
          certification.certificationType,
          certification.certificateNumber,
          certification.scope,
          certification.partId ?? null,
          certification.supplierId ?? null,
          certification.issuedAt,
          certification.expiresAt,
          certification.status,
          certification.documentStatus,
          certification.documentIssue ?? null,
          certification.documentIssueNote ?? null,
          certification.documentFlaggedBy ?? null,
          certification.documentFlaggedAt ?? null,
          certification.evidenceUrl ?? null,
          certification.verifiedBy ?? null,
          certification.verifiedAt ?? null,
          certification.createdAt,
          certification.updatedAt,
        ],
      );
    },

    async updateCertification(cloudId, id, patch, executor) {
      const { sql, params } = buildUpdate(
        'certification_record',
        CERTIFICATION_UPDATE_COLUMNS,
        patch,
        cloudId,
        id,
      );
      await executor.execute(sql, params);
      return this.findCertificationById(cloudId, id, executor);
    },

    async deleteCertification(cloudId, id, executor) {
      const result = await executor.execute(
        'DELETE FROM certification_record WHERE cloud_id = ? AND id = ?',
        [cloudId, id],
      );
      return result.changes > 0;
    },

    async listSuppliersWithoutCertifications(cloudId) {
      // FEAT-010: Missing is derived only for Approved or Conditional suppliers, and only
      // supplier-scoped certificates count toward the requirement. A certificate is current
      // unless it is Superseded or Revoked; an expired or unverified record still clears Missing.
      const result = await db.query<SupplierRow>(
        `SELECT s.id, s.supplier_code, s.name, s.status, s.risk_tier, s.owner_id,
                s.jira_issue_key, s.confluence_page_id,
                s.contact_name, s.contact_email, s.created_at, s.updated_at
         FROM supplier_record s
         WHERE s.cloud_id = ?
           AND s.status IN ('approved', 'conditional')
           AND NOT EXISTS (
             SELECT 1 FROM certification_record c
             WHERE c.cloud_id = s.cloud_id AND c.supplier_id = s.id
               AND c.scope = 'supplier'
               AND c.status NOT IN ('superseded', 'revoked')
           )
         ORDER BY s.supplier_code ASC`,
        [cloudId],
      );
      return result.rows.map(mapSupplierRow);
    },

    async countCertificationsForPart(cloudId, partId) {
      const result = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM certification_record
         WHERE cloud_id = ? AND part_id = ? AND status NOT IN ('superseded', 'revoked')`,
        [cloudId, partId],
      );
      return Number(result.rows[0]?.total ?? 0);
    },

    async countCertificationsForSupplier(cloudId, supplierId) {
      const result = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM certification_record
         WHERE cloud_id = ? AND supplier_id = ? AND status NOT IN ('superseded', 'revoked')`,
        [cloudId, supplierId],
      );
      return Number(result.rows[0]?.total ?? 0);
    },

    async countChangesForPart(cloudId, partId) {
      const result = await db.query<{ total: number }>(
        'SELECT COUNT(*) AS total FROM change_record WHERE cloud_id = ? AND part_id = ?',
        [cloudId, partId],
      );
      return Number(result.rows[0]?.total ?? 0);
    },

    async countPartsForSupplier(cloudId, supplierId) {
      const result = await db.query<{ total: number }>(
        'SELECT COUNT(*) AS total FROM part_supplier_link WHERE cloud_id = ? AND supplier_id = ?',
        [cloudId, supplierId],
      );
      return Number(result.rows[0]?.total ?? 0);
    },

    async supplierCodeExists(cloudId, supplierCode) {
      const result = await db.query<{ id: string }>(
        'SELECT id FROM supplier_record WHERE cloud_id = ? AND supplier_code = ? LIMIT 1',
        [cloudId, supplierCode],
      );
      return result.rows.length > 0;
    },

    async partNumberExists(cloudId, partNumber) {
      const result = await db.query<{ id: string }>(
        'SELECT id FROM part_record WHERE cloud_id = ? AND part_number = ? LIMIT 1',
        [cloudId, partNumber],
      );
      return result.rows.length > 0;
    },
  };
}
