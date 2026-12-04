/**
 * Forge SQL repository for `coverage_gap`, `coverage_run`, and `packet` persistence (`FEAT-003`, `FEAT-004`, `NFR-024`).
 * Every statement uses parameterized bindings, closed column allowlists, and `cloud_id` scoping.
 */

import { compareGapsCanonical } from './gaps';
import type {
  CoverageGap,
  CoverageGapSeverity,
  CoverageGapStatus,
  CoverageGapType,
  CoverageRun,
  CoverageRunStatus,
  Packet,
  PacketRequiredRole,
  PacketStatus,
  SqlDatabase,
  SqlExecutor,
  SqlParameter,
} from './types';

export const COVERAGE_GAP_COLUMNS = [
  'cloud_id',
  'id',
  'run_id',
  'change_id',
  'gap_type',
  'artifact_ref',
  'description',
  'severity',
  'status',
  'resolved_by',
  'resolved_at',
  'resolution_note',
  'created_at',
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

export const PACKET_COLUMNS = [
  'cloud_id',
  'id',
  'change_id',
  'version',
  'confluence_page_id',
  'coverage_run_id',
  'status',
  'generated_by',
  'generated_at',
  'summary',
  'required_roles',
  'approval_due_at',
  'created_at',
] as const;

interface PacketRow {
  cloud_id: string;
  id: string;
  change_id: string;
  version: number;
  confluence_page_id: string | null;
  coverage_run_id: string;
  status: PacketStatus;
  generated_by: string;
  generated_at: string;
  summary: string;
  required_roles: string | null;
  approval_due_at: string | null;
  created_at: string;
}

function mapPacketRow(row: PacketRow): Packet {
  let requiredRoles: PacketRequiredRole[] | undefined;
  if (row.required_roles) {
    try {
      const parsed = JSON.parse(row.required_roles) as unknown;
      if (Array.isArray(parsed)) {
        requiredRoles = parsed as PacketRequiredRole[];
      }
    } catch {
      requiredRoles = undefined;
    }
  }
  return {
    id: row.id,
    changeId: row.change_id,
    version: row.version,
    ...(row.confluence_page_id !== null ? { confluencePageId: row.confluence_page_id } : {}),
    coverageRunId: row.coverage_run_id,
    status: row.status,
    generatedBy: row.generated_by,
    generatedAt: row.generated_at,
    summary: row.summary,
    ...(requiredRoles !== undefined ? { requiredRoles } : {}),
    ...(row.approval_due_at !== null ? { approvalDueAt: row.approval_due_at } : {}),
    createdAt: row.created_at,
  };
}

interface CoverageGapRow {
  cloud_id: string;
  id: string;
  run_id: string;
  change_id: string;
  gap_type: CoverageGapType;
  artifact_ref: string | null;
  description: string;
  severity: CoverageGapSeverity;
  status: CoverageGapStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
}

function mapCoverageGapRow(row: CoverageGapRow): CoverageGap {
  return {
    id: row.id,
    runId: row.run_id,
    changeId: row.change_id,
    gapType: row.gap_type,
    ...(row.artifact_ref !== null ? { artifactRef: row.artifact_ref } : {}),
    description: row.description,
    severity: row.severity,
    status: row.status,
    ...(row.resolved_by !== null ? { resolvedBy: row.resolved_by } : {}),
    ...(row.resolved_at !== null ? { resolvedAt: row.resolved_at } : {}),
    ...(row.resolution_note !== null ? { resolutionNote: row.resolution_note } : {}),
    createdAt: row.created_at,
  };
}

export interface CoverageGapFilter {
  status?: CoverageGapStatus;
  gapType?: CoverageGapType;
  severity?: CoverageGapSeverity;
}

export function createCoveragePacketRepository(db: SqlDatabase) {
  return {
    async listGapsForChange(
      cloudId: string,
      changeId: string,
      filter: CoverageGapFilter = {},
      executor: SqlExecutor = db,
    ): Promise<CoverageGap[]> {
      const conditions: string[] = ['cloud_id = ?', 'change_id = ?'];
      const params: SqlParameter[] = [cloudId, changeId];

      if (filter.status) {
        conditions.push('status = ?');
        params.push(filter.status);
      }
      if (filter.gapType) {
        conditions.push('gap_type = ?');
        params.push(filter.gapType);
      }
      if (filter.severity) {
        conditions.push('severity = ?');
        params.push(filter.severity);
      }

      const sql = `
        SELECT ${COVERAGE_GAP_COLUMNS.join(', ')}
        FROM coverage_gap
        WHERE ${conditions.join(' AND ')}
        ORDER BY created_at ASC, id ASC
      `;

      const result = await executor.query<CoverageGapRow>(sql, params);
      return result.rows.map(mapCoverageGapRow).sort(compareGapsCanonical);
    },

    async findGapById(
      cloudId: string,
      changeId: string,
      gapId: string,
      executor: SqlExecutor = db,
    ): Promise<CoverageGap | null> {
      const sql = `
        SELECT ${COVERAGE_GAP_COLUMNS.join(', ')}
        FROM coverage_gap
        WHERE cloud_id = ? AND change_id = ? AND id = ?
        LIMIT 1
      `;
      const result = await executor.query<CoverageGapRow>(sql, [cloudId, changeId, gapId]);
      const row = result.rows[0];
      return row ? mapCoverageGapRow(row) : null;
    },

    async coverageRunExists(
      cloudId: string,
      runId: string,
      executor: SqlExecutor = db,
    ): Promise<boolean> {
      const sql = `
        SELECT id
        FROM coverage_run
        WHERE cloud_id = ? AND id = ?
        LIMIT 1
      `;
      const result = await executor.query<{ id: string }>(sql, [cloudId, runId]);
      return result.rows.length > 0;
    },

    async insertCoverageRun(
      cloudId: string,
      run: CoverageRun,
      executor: SqlExecutor = db,
    ): Promise<void> {
      const sql = `
        INSERT INTO coverage_run (
          ${COVERAGE_RUN_COLUMNS.join(', ')}
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await executor.execute(sql, [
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
      ]);
    },

    async updateCoverageRunMetrics(
      cloudId: string,
      runId: string,
      metrics: {
        status?: CoverageRunStatus;
        completedAt?: string;
        artifactCount: number;
        decidedCount: number;
        gapCount: number;
        coveragePercent: number;
        summary?: string;
      },
      executor: SqlExecutor = db,
    ): Promise<void> {
      const sets: string[] = [
        'artifact_count = ?',
        'decided_count = ?',
        'gap_count = ?',
        'coverage_percent = ?',
      ];
      const params: SqlParameter[] = [
        metrics.artifactCount,
        metrics.decidedCount,
        metrics.gapCount,
        metrics.coveragePercent,
      ];

      if (metrics.status !== undefined) {
        sets.push('status = ?');
        params.push(metrics.status);
      }
      if (metrics.completedAt !== undefined) {
        sets.push('completed_at = ?');
        params.push(metrics.completedAt);
      }
      if (metrics.summary !== undefined) {
        sets.push('summary = ?');
        params.push(metrics.summary);
      }

      params.push(cloudId, runId);

      const sql = `
        UPDATE coverage_run
        SET ${sets.join(', ')}
        WHERE cloud_id = ? AND id = ?
      `;
      await executor.execute(sql, params);
    },

    async updateChangeCoverageSnapshot(
      cloudId: string,
      changeId: string,
      coveragePercent: number,
      coverageStatus: string,
      executor: SqlExecutor = db,
    ): Promise<void> {
      await executor.execute(
        `UPDATE change_record
         SET coverage_percent = ?, coverage_status = ?
         WHERE cloud_id = ? AND id = ?`,
        [coveragePercent, coverageStatus, cloudId, changeId],
      );
    },

    async insertGap(cloudId: string, gap: CoverageGap, executor: SqlExecutor = db): Promise<void> {
      const sql = `
        INSERT INTO coverage_gap (
          ${COVERAGE_GAP_COLUMNS.join(', ')}
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await executor.execute(sql, [
        cloudId,
        gap.id,
        gap.runId,
        gap.changeId,
        gap.gapType,
        gap.artifactRef ?? null,
        gap.description,
        gap.severity,
        gap.status,
        gap.resolvedBy ?? null,
        gap.resolvedAt ?? null,
        gap.resolutionNote ?? null,
        gap.createdAt,
      ]);
    },

    async updateGap(cloudId: string, gap: CoverageGap, executor: SqlExecutor = db): Promise<void> {
      const sql = `
        UPDATE coverage_gap
        SET
          run_id = ?,
          description = ?,
          severity = ?,
          status = ?,
          resolved_by = ?,
          resolved_at = ?,
          resolution_note = ?
        WHERE cloud_id = ? AND change_id = ? AND id = ?
      `;
      await executor.execute(sql, [
        gap.runId,
        gap.description,
        gap.severity,
        gap.status,
        gap.resolvedBy ?? null,
        gap.resolvedAt ?? null,
        gap.resolutionNote ?? null,
        cloudId,
        gap.changeId,
        gap.id,
      ]);
    },

    async listPacketsForChange(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<Packet[]> {
      const sql = `
        SELECT ${PACKET_COLUMNS.join(', ')}
        FROM packet
        WHERE cloud_id = ? AND change_id = ?
        ORDER BY version DESC
      `;
      const result = await executor.query<PacketRow>(sql, [cloudId, changeId]);
      return result.rows.map(mapPacketRow);
    },

    async findPacketById(
      cloudId: string,
      changeId: string,
      packetId: string,
      executor: SqlExecutor = db,
    ): Promise<Packet | null> {
      const sql = `
        SELECT ${PACKET_COLUMNS.join(', ')}
        FROM packet
        WHERE cloud_id = ? AND change_id = ? AND id = ?
        LIMIT 1
      `;
      const result = await executor.query<PacketRow>(sql, [cloudId, changeId, packetId]);
      const row = result.rows[0];
      return row ? mapPacketRow(row) : null;
    },

    async findPacketByVersion(
      cloudId: string,
      changeId: string,
      version: number,
      executor: SqlExecutor = db,
    ): Promise<Packet | null> {
      const sql = `
        SELECT ${PACKET_COLUMNS.join(', ')}
        FROM packet
        WHERE cloud_id = ? AND change_id = ? AND version = ?
        LIMIT 1
      `;
      const result = await executor.query<PacketRow>(sql, [cloudId, changeId, version]);
      const row = result.rows[0];
      return row ? mapPacketRow(row) : null;
    },

    async findLatestPacket(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<Packet | null> {
      const sql = `
        SELECT ${PACKET_COLUMNS.join(', ')}
        FROM packet
        WHERE cloud_id = ? AND change_id = ?
        ORDER BY version DESC
        LIMIT 1
      `;
      const result = await executor.query<PacketRow>(sql, [cloudId, changeId]);
      const row = result.rows[0];
      return row ? mapPacketRow(row) : null;
    },

    async getNextPacketVersion(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<number> {
      const sql = `
        SELECT COALESCE(MAX(version), 0) AS max_version
        FROM packet
        WHERE cloud_id = ? AND change_id = ?
      `;
      const result = await executor.query<{ max_version: number | null }>(sql, [cloudId, changeId]);
      const maxVersion = result.rows[0]?.max_version ?? 0;
      return Number(maxVersion) + 1;
    },

    async insertPacket(cloudId: string, packet: Packet, executor: SqlExecutor = db): Promise<void> {
      const sql = `
        INSERT INTO packet (
          ${PACKET_COLUMNS.join(', ')}
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await executor.execute(sql, [
        cloudId,
        packet.id,
        packet.changeId,
        packet.version,
        packet.confluencePageId ?? null,
        packet.coverageRunId,
        packet.status,
        packet.generatedBy,
        packet.generatedAt,
        packet.summary,
        packet.requiredRoles ? JSON.stringify(packet.requiredRoles) : null,
        packet.approvalDueAt ?? null,
        packet.createdAt,
      ]);
    },

    /**
     * FEAT-011: a recorded stale override refreshes the packet snapshot so the
     * issued packet is anchored to the register state the board accepted.
     */
    async refreshPacketSnapshot(
      cloudId: string,
      changeId: string,
      packetId: string,
      generatedAt: string,
      coverageRunId: string,
      executor: SqlExecutor = db,
    ): Promise<number> {
      const sql = `
        UPDATE packet
        SET generated_at = ?, coverage_run_id = ?
        WHERE cloud_id = ? AND change_id = ? AND id = ?
      `;
      const res = await executor.execute(sql, [
        generatedAt,
        coverageRunId,
        cloudId,
        changeId,
        packetId,
      ]);
      return res.changes;
    },

    async updatePacketStatus(
      cloudId: string,
      changeId: string,
      packetId: string,
      status: PacketStatus,
      executor: SqlExecutor = db,
    ): Promise<number> {
      const sql = `
        UPDATE packet
        SET status = ?
        WHERE cloud_id = ? AND change_id = ? AND id = ?
      `;
      const res = await executor.execute(sql, [status, cloudId, changeId, packetId]);
      return res.changes;
    },

    async issuePacketWithPolicy(
      cloudId: string,
      changeId: string,
      packetId: string,
      requiredRoles: PacketRequiredRole[],
      approvalDueAt: string,
      executor: SqlExecutor = db,
    ): Promise<number> {
      const sql = `
        UPDATE packet
        SET status = 'issued', required_roles = ?, approval_due_at = ?
        WHERE cloud_id = ? AND change_id = ? AND id = ?
      `;
      const res = await executor.execute(sql, [
        JSON.stringify(requiredRoles),
        approvalDueAt,
        cloudId,
        changeId,
        packetId,
      ]);
      return res.changes;
    },

    async updatePacketConfluencePageId(
      cloudId: string,
      changeId: string,
      packetId: string,
      confluencePageId: string,
      executor: SqlExecutor = db,
    ): Promise<number> {
      const sql = `
        UPDATE packet
        SET confluence_page_id = ?
        WHERE cloud_id = ? AND change_id = ? AND id = ?
      `;
      const res = await executor.execute(sql, [confluencePageId, cloudId, changeId, packetId]);
      return res.changes;
    },

    async supersedeActivePackets(
      cloudId: string,
      changeId: string,
      executor: SqlExecutor = db,
    ): Promise<number> {
      const sql = `
        UPDATE packet
        SET status = 'superseded'
        WHERE cloud_id = ? AND change_id = ? AND status IN ('draft', 'issued')
      `;
      const res = await executor.execute(sql, [cloudId, changeId]);
      return res.changes;
    },
  };
}
