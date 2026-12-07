import type {
  AccessStatus,
  AccessStatusContext,
  AccessStatusSource,
  ArtifactDisposition,
  ArtifactRelationship,
  ArtifactSource,
  ArtifactType,
  ChangeDisposition,
  ChangeRecord,
  ChangeStatus,
  ChangeType,
  CoverageRun,
  CoverageRunStatus,
  CoverageStatus,
  ImpactArtifact,
  RiskLevel,
  SqlDatabase,
  SqlExecutor,
  SqlParameter,
} from './types';

/**
 * Forge SQL repository for `change_record`, `impact_artifact`, and `coverage_run`.
 * Every statement uses parameterized bindings and filters by `cloud_id` (NFR-020, NFR-024).
 * Closed column allowlists prevent SQL identifier injection.
 */

export const CHANGE_RECORD_COLUMNS = [
  'cloud_id',
  'id',
  'jira_issue_key',
  'project_id',
  'title',
  'description',
  'change_type',
  'part_id',
  'reason',
  'disposition',
  'status',
  'owner_id',
  'created_by',
  'implementation_date',
  'risk_level',
  'coverage_percent',
  'coverage_status',
  'last_scan_at',
  'created_at',
  'updated_at',
] as const;

export const IMPACT_ARTIFACT_COLUMNS = [
  'cloud_id',
  'id',
  'change_id',
  'artifact_type',
  'artifact_ref',
  'title',
  'relationships',
  'access_status',
  'access_status_checked_at',
  'access_status_source',
  'access_status_context',
  'disposition',
  'severity',
  'owner_id',
  'required_action',
  'evidence_url',
  'rationale',
  'decided_by',
  'decided_at',
  'last_verified_at',
  'source',
  'created_at',
  'updated_at',
] as const;

export const COVERAGE_RUN_COLUMNS = [
  'cloud_id',
  'id',
  'change_id',
  'status',
  'started_at',
  'completed_at',
  'scanner_version',
  'artifact_count',
  'decided_count',
  'gap_count',
  'coverage_percent',
  'summary',
  'error_code',
  'error_message',
  'triggered_by',
  'created_at',
] as const;

const CANONICAL_RELATIONSHIP_ORDER: readonly ArtifactRelationship[] = [
  'implements',
  'tests',
  'documents',
  'specifies',
  'supplies',
  'certifies',
  'references',
  'unknown',
];

/**
 * Deduplicates and orders relationships canonically (`FEAT-002`, `schema.md`).
 * Drops `unknown` when any specific relationship is present.
 */
export function canonicalizeRelationships(
  relationships: readonly ArtifactRelationship[],
): ArtifactRelationship[] {
  const unique = new Set(relationships);
  if (unique.size > 1 && unique.has('unknown')) {
    unique.delete('unknown');
  }
  const ordered = CANONICAL_RELATIONSHIP_ORDER.filter((rel) => unique.has(rel));
  return ordered.length > 0 ? ordered : ['unknown'];
}

/**
 * Enforces NFR-034: non-available artifacts never expose title or content.
 */
export function sanitizeImpactArtifact(artifact: ImpactArtifact): ImpactArtifact {
  if (artifact.accessStatus === 'available') {
    return artifact;
  }
  const copy = { ...artifact };
  delete copy.title;
  return copy;
}

interface ChangeRecordRow {
  cloud_id: string;
  id: string;
  jira_issue_key: string;
  project_id: string;
  title: string;
  description: string;
  change_type: ChangeType;
  part_id: string | null;
  reason: string;
  disposition: ChangeDisposition;
  status: ChangeStatus;
  owner_id: string;
  created_by: string;
  implementation_date: string | null;
  risk_level: RiskLevel;
  coverage_percent: number | null;
  coverage_status: CoverageStatus;
  last_scan_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ImpactArtifactRow {
  cloud_id: string;
  id: string;
  change_id: string;
  artifact_type: ArtifactType;
  artifact_ref: string;
  title: string | null;
  relationships: string;
  access_status: AccessStatus;
  access_status_checked_at: string;
  access_status_source: AccessStatusSource;
  access_status_context: AccessStatusContext;
  disposition: ArtifactDisposition;
  severity: RiskLevel;
  owner_id: string | null;
  required_action: string | null;
  evidence_url: string | null;
  rationale: string | null;
  decided_by: string | null;
  decided_at: string | null;
  last_verified_at: string | null;
  source: ArtifactSource;
  created_at: string;
  updated_at: string;
}

interface CoverageRunRow {
  cloud_id: string;
  id: string;
  change_id: string;
  status: CoverageRunStatus;
  started_at: string | null;
  completed_at: string | null;
  scanner_version: string;
  artifact_count: number;
  decided_count: number;
  gap_count: number;
  coverage_percent: number;
  summary: string | null;
  error_code: string | null;
  error_message: string | null;
  triggered_by: string;
  created_at: string;
}

function mapChangeRow(row: ChangeRecordRow): ChangeRecord {
  return {
    id: row.id,
    jiraIssueKey: row.jira_issue_key,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    changeType: row.change_type,
    ...(row.part_id !== null && row.part_id.trim().length > 0 ? { partId: row.part_id } : {}),
    reason: row.reason,
    disposition: row.disposition,
    status: row.status,
    ownerId: row.owner_id,
    createdBy: row.created_by,
    ...(row.implementation_date !== null ? { implementationDate: row.implementation_date } : {}),
    riskLevel: row.risk_level,
    ...(row.coverage_percent !== null ? { coveragePercent: row.coverage_percent } : {}),
    coverageStatus: row.coverage_status,
    ...(row.last_scan_at !== null ? { lastScanAt: row.last_scan_at } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapArtifactRow(row: ImpactArtifactRow): ImpactArtifact {
  let parsedRelationships: ArtifactRelationship[] = ['unknown'];
  try {
    const raw = JSON.parse(row.relationships) as unknown;
    if (Array.isArray(raw) && raw.length > 0) {
      parsedRelationships = canonicalizeRelationships(raw as ArtifactRelationship[]);
    }
  } catch {
    parsedRelationships = ['unknown'];
  }

  return sanitizeImpactArtifact({
    id: row.id,
    changeId: row.change_id,
    artifactType: row.artifact_type,
    artifactRef: row.artifact_ref,
    ...(row.title !== null && row.access_status === 'available' ? { title: row.title } : {}),
    relationships: parsedRelationships,
    accessStatus: row.access_status,
    accessStatusCheckedAt: row.access_status_checked_at,
    accessStatusSource: row.access_status_source,
    accessStatusContext: row.access_status_context,
    disposition: row.disposition,
    severity: row.severity,
    ...(row.owner_id !== null ? { ownerId: row.owner_id } : {}),
    ...(row.required_action !== null ? { requiredAction: row.required_action } : {}),
    ...(row.evidence_url !== null ? { evidenceUrl: row.evidence_url } : {}),
    ...(row.rationale !== null ? { rationale: row.rationale } : {}),
    ...(row.decided_by !== null ? { decidedBy: row.decided_by } : {}),
    ...(row.decided_at !== null ? { decidedAt: row.decided_at } : {}),
    ...(row.last_verified_at !== null ? { lastVerifiedAt: row.last_verified_at } : {}),
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapCoverageRunRow(row: CoverageRunRow): CoverageRun {
  return {
    id: row.id,
    changeId: row.change_id,
    status: row.status,
    ...(row.started_at !== null ? { startedAt: row.started_at } : {}),
    ...(row.completed_at !== null ? { completedAt: row.completed_at } : {}),
    scannerVersion: row.scanner_version,
    artifactCount: row.artifact_count,
    decidedCount: row.decided_count,
    gapCount: row.gap_count,
    coveragePercent: row.coverage_percent,
    ...(row.summary !== null ? { summary: row.summary } : {}),
    ...(row.error_code !== null ? { errorCode: row.error_code } : {}),
    ...(row.error_message !== null ? { errorMessage: row.error_message } : {}),
    triggeredBy: row.triggered_by,
    createdAt: row.created_at,
  };
}

const CHANGE_SELECT = CHANGE_RECORD_COLUMNS.join(', ');
const ARTIFACT_SELECT = IMPACT_ARTIFACT_COLUMNS.join(', ');
const RUN_SELECT = COVERAGE_RUN_COLUMNS.join(', ');

export interface ListChangesFilters {
  status?: ChangeStatus;
  riskLevel?: RiskLevel;
  partId?: string;
  ownerId?: string;
  projectId?: string;
  search?: string;
  limit: number;
  offset: number;
}

export interface ListArtifactsFilters {
  disposition?: ArtifactDisposition;
  accessStatus?: AccessStatus;
  limit: number;
  offset: number;
}

export interface UpsertArtifactParams {
  id: string;
  changeId: string;
  artifactType: ArtifactType;
  artifactRef: string;
  title?: string;
  relationships: ArtifactRelationship[];
  accessStatus: AccessStatus;
  accessStatusCheckedAt: string;
  accessStatusSource: AccessStatusSource;
  accessStatusContext: AccessStatusContext;
  disposition: ArtifactDisposition;
  severity: RiskLevel;
  ownerId?: string;
  requiredAction?: string;
  evidenceUrl?: string;
  rationale?: string;
  source: ArtifactSource;
  now: string;
}

export interface CoverageMetricsSnapshot {
  artifactCount: number;
  decidedCount: number;
  gapCount: number;
  coveragePercent: number;
}

export function createChangeImpactRepository(db: SqlDatabase) {
  return {
    async partExists(
      cloudId: string,
      partId: string,
      executor: SqlExecutor = db,
    ): Promise<boolean> {
      const res = await executor.query<{ id: string }>(
        'SELECT id FROM part_record WHERE cloud_id = ? AND id = ? LIMIT 1',
        [cloudId, partId],
      );
      return res.rows.length > 0;
    },

    async ensurePart(
      cloudId: string,
      partIdOrNumber: string,
      ownerId: string,
      now: string,
      executor: SqlExecutor = db,
    ): Promise<string> {
      const existing = await executor.query<{ id: string }>(
        'SELECT id FROM part_record WHERE cloud_id = ? AND (id = ? OR part_number = ?) LIMIT 1',
        [cloudId, partIdOrNumber, partIdOrNumber],
      );
      const existingId = existing.rows[0]?.id;
      if (existingId) {
        return existingId;
      }
      await executor.execute(
        `INSERT INTO part_record (
          cloud_id, id, part_number, name, description, lifecycle_status,
          owner_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          partIdOrNumber,
          partIdOrNumber,
          `Part ${partIdOrNumber}`,
          'Created during change intake',
          'active',
          ownerId,
          now,
          now,
        ],
      );
      return partIdOrNumber;
    },

    async findChangeById(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<ChangeRecord | null> {
      let res = await executor.query<ChangeRecordRow>(
        `SELECT ${CHANGE_SELECT} FROM change_record WHERE cloud_id = ? AND id = ? LIMIT 1`,
        [cloudId, changeId],
      );
      if (res.rows.length === 0) {
        res = await executor.query<ChangeRecordRow>(
          `SELECT ${CHANGE_SELECT} FROM change_record WHERE cloud_id = ? AND (jira_issue_key = ? OR jira_issue_key = ?) LIMIT 1`,
          [cloudId, changeId, changeId.toUpperCase()],
        );
      }
      return res.rows[0] ? mapChangeRow(res.rows[0]) : null;
    },

    async findChangeByIssueKey(
      cloudId: string,
      jiraIssueKey: string,
      executor: SqlExecutor = db,
    ): Promise<ChangeRecord | null> {
      const res = await executor.query<ChangeRecordRow>(
        `SELECT ${CHANGE_SELECT} FROM change_record WHERE cloud_id = ? AND jira_issue_key = ? LIMIT 1`,
        [cloudId, jiraIssueKey],
      );
      return res.rows[0] ? mapChangeRow(res.rows[0]) : null;
    },

    async insertChange(
      cloudId: string,
      record: ChangeRecord,
      executor: SqlExecutor = db,
    ): Promise<void> {
      await executor.execute(
        `INSERT INTO change_record (
          cloud_id, id, jira_issue_key, project_id, title, description, change_type,
          part_id, reason, disposition, status, owner_id, created_by,
          implementation_date, risk_level, coverage_percent, coverage_status,
          last_scan_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          record.id,
          record.jiraIssueKey,
          record.projectId,
          record.title,
          record.description,
          record.changeType,
          record.partId ?? null,
          record.reason,
          record.disposition,
          record.status,
          record.ownerId,
          record.createdBy,
          record.implementationDate ?? null,
          record.riskLevel,
          record.coveragePercent ?? null,
          record.coverageStatus,
          record.lastScanAt ?? null,
          record.createdAt,
          record.updatedAt,
        ],
      );
    },

    async updateChange(
      cloudId: string,
      changeId: string,
      patch: Partial<
        Pick<
          ChangeRecord,
          | 'title'
          | 'description'
          | 'changeType'
          | 'reason'
          | 'ownerId'
          | 'riskLevel'
          | 'status'
          | 'coveragePercent'
          | 'coverageStatus'
          | 'lastScanAt'
          | 'updatedAt'
        >
      > & { partId?: string | null; implementationDate?: string | null },
      executor: SqlExecutor = db,
    ): Promise<void> {
      const setClauses: string[] = [];
      const params: SqlParameter[] = [];

      if (patch.title !== undefined) {
        setClauses.push('title = ?');
        params.push(patch.title);
      }
      if (patch.description !== undefined) {
        setClauses.push('description = ?');
        params.push(patch.description);
      }
      if (patch.changeType !== undefined) {
        setClauses.push('change_type = ?');
        params.push(patch.changeType);
      }
      if (patch.partId !== undefined) {
        setClauses.push('part_id = ?');
        params.push(patch.partId ?? null);
      }
      if (patch.reason !== undefined) {
        setClauses.push('reason = ?');
        params.push(patch.reason);
      }
      if (patch.ownerId !== undefined) {
        setClauses.push('owner_id = ?');
        params.push(patch.ownerId);
      }
      if (patch.implementationDate !== undefined) {
        setClauses.push('implementation_date = ?');
        params.push(patch.implementationDate);
      }
      if (patch.riskLevel !== undefined) {
        setClauses.push('risk_level = ?');
        params.push(patch.riskLevel);
      }
      if (patch.status !== undefined) {
        setClauses.push('status = ?');
        params.push(patch.status);
      }
      if (patch.coveragePercent !== undefined) {
        setClauses.push('coverage_percent = ?');
        params.push(patch.coveragePercent);
      }
      if (patch.coverageStatus !== undefined) {
        setClauses.push('coverage_status = ?');
        params.push(patch.coverageStatus);
      }
      if (patch.lastScanAt !== undefined) {
        setClauses.push('last_scan_at = ?');
        params.push(patch.lastScanAt);
      }
      if (patch.updatedAt !== undefined) {
        setClauses.push('updated_at = ?');
        params.push(patch.updatedAt);
      }

      if (setClauses.length === 0) {
        return;
      }

      params.push(cloudId, changeId);
      await executor.execute(
        `UPDATE change_record SET ${setClauses.join(', ')} WHERE cloud_id = ? AND id = ?`,
        params,
      );
    },

    async listChanges(
      cloudId: string,
      filters: ListChangesFilters,
    ): Promise<{ items: ChangeRecord[]; total: number }> {
      const where: string[] = ['cloud_id = ?'];
      const params: SqlParameter[] = [cloudId];

      if (filters.status) {
        where.push('status = ?');
        params.push(filters.status);
      }
      if (filters.riskLevel) {
        where.push('risk_level = ?');
        params.push(filters.riskLevel);
      }
      if (filters.partId) {
        where.push('part_id = ?');
        params.push(filters.partId);
      }
      if (filters.ownerId) {
        where.push('owner_id = ?');
        params.push(filters.ownerId);
      }
      if (filters.projectId) {
        where.push('project_id = ?');
        params.push(filters.projectId);
      }
      if (filters.search) {
        where.push('(jira_issue_key LIKE ? OR title LIKE ?)');
        const pattern = `%${filters.search}%`;
        params.push(pattern, pattern);
      }

      const whereSql = where.join(' AND ');
      const countRes = await db.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM change_record WHERE ${whereSql}`,
        params,
      );
      const total = Number(countRes.rows[0]?.cnt ?? 0);
      if (total === 0) {
        return {
          items: [],
          total: 0,
        };
      }

      const limitNum = Math.max(1, Math.min(100, Math.floor(filters.limit)));
      const offsetNum = Math.max(0, Math.floor(filters.offset));
      const rowsRes = await db.query<ChangeRecordRow>(
        `SELECT ${CHANGE_SELECT} FROM change_record WHERE ${whereSql} ORDER BY updated_at DESC, id ASC LIMIT ${limitNum} OFFSET ${offsetNum}`,
        params,
      );

      return {
        items: rowsRes.rows.map(mapChangeRow),
        total,
      };
    },

    async findArtifactById(
      cloudId: string,
      changeId: string,
      artifactId: string,
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact | null> {
      const res = await executor.query<ImpactArtifactRow>(
        `SELECT ${ARTIFACT_SELECT} FROM impact_artifact WHERE cloud_id = ? AND change_id = ? AND id = ? LIMIT 1`,
        [cloudId, changeId, artifactId],
      );
      return res.rows[0] ? mapArtifactRow(res.rows[0]) : null;
    },

    async findArtifactByRef(
      cloudId: string,
      changeId: string,
      artifactType: ArtifactType,
      artifactRef: string,
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact | null> {
      const res = await executor.query<ImpactArtifactRow>(
        `SELECT ${ARTIFACT_SELECT} FROM impact_artifact WHERE cloud_id = ? AND change_id = ? AND artifact_type = ? AND artifact_ref = ? LIMIT 1`,
        [cloudId, changeId, artifactType, artifactRef],
      );
      return res.rows[0] ? mapArtifactRow(res.rows[0]) : null;
    },

    async upsertImpactArtifact(
      cloudId: string,
      params: UpsertArtifactParams,
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact> {
      const existing = await this.findArtifactByRef(
        cloudId,
        params.changeId,
        params.artifactType,
        params.artifactRef,
        executor,
      );

      const safeTitle = params.accessStatus === 'available' ? (params.title ?? null) : null;

      if (!existing) {
        const relationships = canonicalizeRelationships(params.relationships);
        await executor.execute(
          `INSERT INTO impact_artifact (
            cloud_id, id, change_id, artifact_type, artifact_ref, title, relationships,
            access_status, access_status_checked_at, access_status_source, access_status_context,
            disposition, severity, owner_id, required_action, evidence_url, rationale,
            decided_by, decided_at, last_verified_at, source, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            cloudId,
            params.id,
            params.changeId,
            params.artifactType,
            params.artifactRef,
            safeTitle,
            JSON.stringify(relationships),
            params.accessStatus,
            params.accessStatusCheckedAt,
            params.accessStatusSource,
            params.accessStatusContext,
            params.disposition,
            params.severity,
            params.ownerId ?? null,
            params.requiredAction ?? null,
            params.evidenceUrl ?? null,
            params.rationale ?? null,
            null,
            null,
            params.accessStatusCheckedAt,
            params.source,
            params.now,
            params.now,
          ],
        );

        return (await this.findArtifactById(
          cloudId,
          params.changeId,
          params.id,
          executor,
        )) as ImpactArtifact;
      }

      const mergedRelationships = canonicalizeRelationships([
        ...existing.relationships,
        ...params.relationships,
      ]);

      await executor.execute(
        `UPDATE impact_artifact
         SET title = ?,
             relationships = ?,
             access_status = ?,
             access_status_checked_at = ?,
             access_status_source = ?,
             access_status_context = ?,
             owner_id = COALESCE(owner_id, ?),
             last_verified_at = ?,
             updated_at = ?
         WHERE cloud_id = ? AND id = ?`,
        [
          safeTitle,
          JSON.stringify(mergedRelationships),
          params.accessStatus,
          params.accessStatusCheckedAt,
          params.accessStatusSource,
          params.accessStatusContext,
          params.accessStatus === 'available' ? (params.ownerId ?? null) : null,
          params.accessStatusCheckedAt,
          params.now,
          cloudId,
          existing.id,
        ],
      );

      // FEAT-011: an artifact flagged by drift and then re-scanned must be
      // dispositioned again; the prior decision was made against older content.
      if (params.accessStatusSource === 'scan' && existing.accessStatusSource === 'drift_check') {
        await executor.execute(
          `UPDATE impact_artifact
           SET disposition = 'unknown',
               decided_by = NULL,
               decided_at = NULL,
               rationale = NULL
           WHERE cloud_id = ? AND id = ?`,
          [cloudId, existing.id],
        );
      }

      return (await this.findArtifactById(
        cloudId,
        params.changeId,
        existing.id,
        executor,
      )) as ImpactArtifact;
    },

    async deduplicateConfluenceUrlArtifacts(
      cloudId: string,
      changeId: string,
      pageId: string,
      executor: SqlExecutor = db,
    ): Promise<void> {
      const canonical = await this.findArtifactByRef(
        cloudId,
        changeId,
        'confluence_page',
        pageId,
        executor,
      );
      if (!canonical) {
        return;
      }

      const res = await executor.query<ImpactArtifactRow>(
        `SELECT ${ARTIFACT_SELECT}
         FROM impact_artifact
         WHERE cloud_id = ? AND change_id = ? AND artifact_type = 'confluence_page' AND artifact_ref <> ?`,
        [cloudId, changeId, pageId],
      );

      const pageIdQueryPattern = new RegExp(`[?&]pageId=${pageId}(?:&|$)`, 'i');
      const pagesPathPattern = new RegExp(`/wiki/spaces/[^/]+/pages/${pageId}(?:/|\\?|$)`, 'i');

      for (const row of res.rows) {
        if (
          !pageIdQueryPattern.test(row.artifact_ref) &&
          !pagesPathPattern.test(row.artifact_ref)
        ) {
          continue;
        }
        const legacy = mapArtifactRow(row);
        const mergedRelationships = canonicalizeRelationships([
          ...canonical.relationships,
          ...legacy.relationships,
        ]);
        const nextDisposition =
          canonical.disposition === 'unknown' && legacy.disposition !== 'unknown'
            ? legacy.disposition
            : canonical.disposition;
        const nextOwnerId = canonical.ownerId ?? legacy.ownerId ?? null;

        await executor.execute(
          `UPDATE impact_artifact
           SET relationships = ?,
               disposition = ?,
               owner_id = ?
           WHERE cloud_id = ? AND change_id = ? AND id = ?`,
          [
            JSON.stringify(mergedRelationships),
            nextDisposition,
            nextOwnerId,
            cloudId,
            changeId,
            canonical.id,
          ],
        );

        await executor.execute(
          `DELETE FROM coverage_gap WHERE cloud_id = ? AND change_id = ? AND artifact_ref = ?`,
          [cloudId, changeId, legacy.artifactRef],
        );
        await executor.execute(
          `DELETE FROM impact_artifact WHERE cloud_id = ? AND change_id = ? AND id = ?`,
          [cloudId, changeId, legacy.id],
        );
      }
    },

    async updateArtifactDisposition(
      cloudId: string,
      changeId: string,
      artifactId: string,
      patch: {
        disposition: ArtifactDisposition;
        severity?: RiskLevel;
        ownerId?: string;
        requiredAction?: string;
        evidenceUrl?: string;
        rationale?: string;
        decidedBy: string;
        decidedAt: string;
      },
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact | null> {
      const existing = await this.findArtifactById(cloudId, changeId, artifactId, executor);
      if (!existing) {
        return null;
      }

      await executor.execute(
        `UPDATE impact_artifact
         SET disposition = ?,
             severity = ?,
             owner_id = ?,
             required_action = ?,
             evidence_url = ?,
             rationale = ?,
             decided_by = ?,
             decided_at = ?,
             updated_at = ?
         WHERE cloud_id = ? AND change_id = ? AND id = ?`,
        [
          patch.disposition,
          patch.severity ?? existing.severity,
          patch.ownerId ?? existing.ownerId ?? null,
          patch.requiredAction ?? existing.requiredAction ?? null,
          patch.evidenceUrl ?? existing.evidenceUrl ?? null,
          patch.rationale ?? existing.rationale ?? null,
          patch.decidedBy,
          patch.decidedAt,
          patch.decidedAt,
          cloudId,
          changeId,
          artifactId,
        ],
      );

      return this.findArtifactById(cloudId, changeId, artifactId, executor);
    },

    async deleteImpactArtifact(
      cloudId: string,
      changeId: string,
      artifactId: string,
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact | null> {
      const existing = await this.findArtifactById(cloudId, changeId, artifactId, executor);
      if (!existing) {
        return null;
      }
      await executor.execute(
        `DELETE FROM coverage_gap WHERE cloud_id = ? AND change_id = ? AND artifact_ref = ?`,
        [cloudId, changeId, existing.artifactRef],
      );
      await executor.execute(
        `DELETE FROM impact_artifact WHERE cloud_id = ? AND change_id = ? AND id = ?`,
        [cloudId, changeId, artifactId],
      );
      return existing;
    },

    async updateArtifactReadability(
      cloudId: string,
      changeId: string,
      artifactId: string,
      patch: {
        accessStatus: AccessStatus;
        accessStatusCheckedAt: string;
        accessStatusSource: AccessStatusSource;
        accessStatusContext: AccessStatusContext;
        title?: string;
        ownerId?: string;
      },
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact | null> {
      const safeTitle = patch.accessStatus === 'available' ? (patch.title ?? null) : null;
      await executor.execute(
        `UPDATE impact_artifact
         SET title = ?,
             access_status = ?,
             access_status_checked_at = ?,
             access_status_source = ?,
             access_status_context = ?,
             owner_id = COALESCE(owner_id, ?),
             last_verified_at = ?,
             updated_at = ?
         WHERE cloud_id = ? AND change_id = ? AND id = ?`,
        [
          safeTitle,
          patch.accessStatus,
          patch.accessStatusCheckedAt,
          patch.accessStatusSource,
          patch.accessStatusContext,
          patch.accessStatus === 'available' ? (patch.ownerId ?? null) : null,
          patch.accessStatusCheckedAt,
          patch.accessStatusCheckedAt,
          cloudId,
          changeId,
          artifactId,
        ],
      );

      return this.findArtifactById(cloudId, changeId, artifactId, executor);
    },

    async listImpactArtifacts(
      cloudId: string,
      changeId: string,
      filters: ListArtifactsFilters,
    ): Promise<{ items: ImpactArtifact[]; total: number }> {
      const where: string[] = ['cloud_id = ?', 'change_id = ?'];
      const params: SqlParameter[] = [cloudId, changeId];

      if (filters.disposition) {
        where.push('disposition = ?');
        params.push(filters.disposition);
      }
      if (filters.accessStatus) {
        where.push('access_status = ?');
        params.push(filters.accessStatus);
      }

      const whereSql = where.join(' AND ');
      const countRes = await db.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM impact_artifact WHERE ${whereSql}`,
        params,
      );
      const total = Number(countRes.rows[0]?.cnt ?? 0);
      if (total === 0) {
        return {
          items: [],
          total: 0,
        };
      }

      const limitNum = Math.max(1, Math.min(100, Math.floor(filters.limit)));
      const offsetNum = Math.max(0, Math.floor(filters.offset));
      const rowsRes = await db.query<ImpactArtifactRow>(
        `SELECT ${ARTIFACT_SELECT} FROM impact_artifact WHERE ${whereSql} ORDER BY artifact_type ASC, artifact_ref ASC, id ASC LIMIT ${limitNum} OFFSET ${offsetNum}`,
        params,
      );

      return {
        items: rowsRes.rows.map(mapArtifactRow),
        total,
      };
    },

    async listAllImpactArtifacts(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact[]> {
      const res = await executor.query<ImpactArtifactRow>(
        `SELECT ${ARTIFACT_SELECT} FROM impact_artifact WHERE cloud_id = ? AND change_id = ? ORDER BY artifact_type ASC, artifact_ref ASC, id ASC`,
        [cloudId, changeId],
      );
      return res.rows.map(mapArtifactRow);
    },

    /**
     * Records the drift-check snapshot for one artifact (`FEAT-011`).
     * Only the drift-check process may set `access_status_source = 'drift_check'`;
     * a later scan overwrites it and resets the stale disposition.
     */
    async markArtifactDrift(
      cloudId: string,
      changeId: string,
      artifactId: string,
      patch: {
        accessStatus: AccessStatus;
        accessStatusContext: AccessStatusContext;
        accessStatusCheckedAt: string;
        title?: string | null;
        ownerId?: string | null;
        updatedAt: string;
      },
      executor: SqlExecutor = db,
    ): Promise<ImpactArtifact | null> {
      const existing = await this.findArtifactById(cloudId, changeId, artifactId, executor);
      if (!existing) {
        return null;
      }

      const title =
        patch.accessStatus === 'available' ? (patch.title ?? existing.title ?? null) : null;

      await executor.execute(
        `UPDATE impact_artifact
         SET title = ?,
             access_status = ?,
             access_status_checked_at = ?,
             access_status_source = 'drift_check',
             access_status_context = ?,
             owner_id = COALESCE(?, owner_id),
             last_verified_at = ?,
             updated_at = ?
         WHERE cloud_id = ? AND change_id = ? AND id = ?`,
        [
          title,
          patch.accessStatus,
          patch.accessStatusCheckedAt,
          patch.accessStatusContext,
          patch.ownerId ?? null,
          patch.accessStatusCheckedAt,
          patch.updatedAt,
          cloudId,
          changeId,
          artifactId,
        ],
      );

      return this.findArtifactById(cloudId, changeId, artifactId, executor);
    },

    /** Refreshes the verified-at watermark without changing the stored snapshot. */
    async touchArtifactVerified(
      cloudId: string,
      changeId: string,
      artifactId: string,
      verifiedAt: string,
      executor: SqlExecutor = db,
    ): Promise<void> {
      await executor.execute(
        `UPDATE impact_artifact
         SET last_verified_at = ?
         WHERE cloud_id = ? AND change_id = ? AND id = ?`,
        [verifiedAt, cloudId, changeId, artifactId],
      );
    },

    async computeCoverageMetrics(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<CoverageMetricsSnapshot> {
      const res = await executor.query<{
        total_count: number;
        decided_count: number;
        unreadable_count: number;
      }>(
        `SELECT
          COUNT(*) AS total_count,
          SUM(CASE WHEN access_status = 'available' AND disposition != 'unknown' THEN 1 ELSE 0 END) AS decided_count,
          SUM(CASE WHEN access_status != 'available' THEN 1 ELSE 0 END) AS unreadable_count
         FROM impact_artifact
         WHERE cloud_id = ? AND change_id = ?`,
        [cloudId, changeId],
      );

      const row = res.rows[0];
      const artifactCount = Number(row?.total_count ?? 0);
      const decidedCount = Number(row?.decided_count ?? 0);
      const unreadableCount = Number(row?.unreadable_count ?? 0);
      const coveragePercent =
        artifactCount > 0 ? Math.round((decidedCount / artifactCount) * 10000) / 100 : 0;

      return {
        artifactCount,
        decidedCount,
        gapCount: unreadableCount,
        coveragePercent,
      };
    },

    async insertCoverageRun(
      cloudId: string,
      run: CoverageRun,
      executor: SqlExecutor = db,
    ): Promise<void> {
      await executor.execute(
        `INSERT INTO coverage_run (
          cloud_id, id, change_id, status, started_at, completed_at, scanner_version,
          artifact_count, decided_count, gap_count, coverage_percent, summary,
          error_code, error_message, triggered_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cloudId,
          run.id,
          run.changeId,
          run.status,
          run.startedAt ?? null,
          run.completedAt ?? null,
          run.scannerVersion,
          run.artifactCount,
          run.decidedCount,
          run.gapCount,
          run.coveragePercent,
          run.summary ?? null,
          run.errorCode ?? null,
          run.errorMessage ?? null,
          run.triggeredBy,
          run.createdAt,
        ],
      );
    },

    async updateCoverageRun(
      cloudId: string,
      runId: string,
      patch: Partial<
        Pick<
          CoverageRun,
          | 'status'
          | 'startedAt'
          | 'completedAt'
          | 'artifactCount'
          | 'decidedCount'
          | 'gapCount'
          | 'coveragePercent'
          | 'summary'
          | 'errorCode'
          | 'errorMessage'
        >
      >,
      executor: SqlExecutor = db,
    ): Promise<void> {
      const setClauses: string[] = [];
      const params: SqlParameter[] = [];

      if (patch.status !== undefined) {
        setClauses.push('status = ?');
        params.push(patch.status);
      }
      if (patch.startedAt !== undefined) {
        setClauses.push('started_at = ?');
        params.push(patch.startedAt);
      }
      if (patch.completedAt !== undefined) {
        setClauses.push('completed_at = ?');
        params.push(patch.completedAt);
      }
      if (patch.artifactCount !== undefined) {
        setClauses.push('artifact_count = ?');
        params.push(patch.artifactCount);
      }
      if (patch.decidedCount !== undefined) {
        setClauses.push('decided_count = ?');
        params.push(patch.decidedCount);
      }
      if (patch.gapCount !== undefined) {
        setClauses.push('gap_count = ?');
        params.push(patch.gapCount);
      }
      if (patch.coveragePercent !== undefined) {
        setClauses.push('coverage_percent = ?');
        params.push(patch.coveragePercent);
      }
      if (patch.summary !== undefined) {
        setClauses.push('summary = ?');
        params.push(patch.summary);
      }
      if (patch.errorCode !== undefined) {
        setClauses.push('error_code = ?');
        params.push(patch.errorCode);
      }
      if (patch.errorMessage !== undefined) {
        setClauses.push('error_message = ?');
        params.push(patch.errorMessage);
      }

      if (setClauses.length === 0) {
        return;
      }

      params.push(cloudId, runId);
      await executor.execute(
        `UPDATE coverage_run SET ${setClauses.join(', ')} WHERE cloud_id = ? AND id = ?`,
        params,
      );
    },

    async findCoverageRunById(
      cloudId: string,
      runId: string,
      executor: SqlExecutor = db,
    ): Promise<CoverageRun | null> {
      const res = await executor.query<CoverageRunRow>(
        `SELECT ${RUN_SELECT} FROM coverage_run WHERE cloud_id = ? AND id = ? LIMIT 1`,
        [cloudId, runId],
      );
      return res.rows[0] ? mapCoverageRunRow(res.rows[0]) : null;
    },

    async findLatestCoverageRun(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<CoverageRun | null> {
      const res = await executor.query<CoverageRunRow>(
        `SELECT ${RUN_SELECT} FROM coverage_run WHERE cloud_id = ? AND change_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
        [cloudId, changeId],
      );
      return res.rows[0] ? mapCoverageRunRow(res.rows[0]) : null;
    },

    async hasNonDraftHistoryForChange(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<boolean> {
      const approvalRes = await executor.query<{ found: number }>(
        `SELECT 1 AS found FROM approval_record WHERE cloud_id = ? AND change_id = ? LIMIT 1`,
        [cloudId, changeId],
      );
      if (approvalRes.rows.length > 0) return true;

      const packetRes = await executor.query<{ found: number }>(
        `SELECT 1 AS found FROM packet WHERE cloud_id = ? AND change_id = ? AND status != 'draft' LIMIT 1`,
        [cloudId, changeId],
      );
      if (packetRes.rows.length > 0) return true;

      const auditRes = await executor.query<{ found: number }>(
        `SELECT 1 AS found FROM audit_event WHERE cloud_id = ? AND change_id = ? LIMIT 1`,
        [cloudId, changeId],
      );
      return auditRes.rows.length > 0;
    },

    async deleteDraftChange(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<boolean> {
      await executor.execute(`DELETE FROM packet WHERE cloud_id = ? AND change_id = ?`, [
        cloudId,
        changeId,
      ]);
      await executor.execute(`DELETE FROM coverage_gap WHERE cloud_id = ? AND change_id = ?`, [
        cloudId,
        changeId,
      ]);
      await executor.execute(`DELETE FROM coverage_run WHERE cloud_id = ? AND change_id = ?`, [
        cloudId,
        changeId,
      ]);
      await executor.execute(`DELETE FROM impact_artifact WHERE cloud_id = ? AND change_id = ?`, [
        cloudId,
        changeId,
      ]);
      await executor.execute(`DELETE FROM change_record WHERE cloud_id = ? AND id = ?`, [
        cloudId,
        changeId,
      ]);
      return true;
    },
  };
}

export type ChangeImpactRepository = ReturnType<typeof createChangeImpactRepository>;
