/**
 * Forge SQL repository for `coverage_gap` and coverage-run persistence (`FEAT-003`, `NFR-024`).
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
  };
}
