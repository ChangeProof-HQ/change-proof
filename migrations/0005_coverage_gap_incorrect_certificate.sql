-- Migration: 0005_coverage_gap_incorrect_certificate.sql
-- Concern: Admit the incorrect_certificate gap type in coverage_gap (FEAT-010).
-- Spec: docs/ChangeProof/schema.md (CoverageGap.gapType includes incorrect_certificate),
--       docs/ChangeProof/features/FEAT-010.md.
-- Rebuild: coverage_gap
-- Rollback: forward-only; compensating migration 0006_remove_coverage_gap_incorrect_certificate
--           (never edit this file after merge).
--
-- SQLite cannot widen a CHECK constraint in place, so the table is rebuilt with its rows,
-- constraints, foreign keys, and indexes preserved. No inbound foreign key references
-- coverage_gap, so replacing the table is safe.
--
-- Named queries keep their existing indexes:
--   idx_coverage_gap_cloud_change_status (cloud_id, change_id, status, severity)
--   idx_coverage_gap_cloud_run (cloud_id, run_id)

CREATE TABLE coverage_gap_next (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  gap_type TEXT NOT NULL CHECK (gap_type IN ('unlinked_artifact', 'missing_owner', 'missing_evidence', 'expiring_certification', 'incorrect_certificate', 'stale_document', 'orphan_page', 'ambiguous_link', 'missing_disposition', 'missing_part', 'missing_supplier', 'unreadable_artifact')),
  artifact_ref TEXT,
  description TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL CHECK (status IN ('open', 'resolved', 'accepted')),
  resolved_by TEXT,
  resolved_at TEXT,
  resolution_note TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, run_id) REFERENCES coverage_run (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id)
);

INSERT INTO coverage_gap_next (
  cloud_id, id, run_id, change_id, gap_type, artifact_ref, description, severity,
  status, resolved_by, resolved_at, resolution_note, created_at
)
SELECT
  cloud_id, id, run_id, change_id, gap_type, artifact_ref, description, severity,
  status, resolved_by, resolved_at, resolution_note, created_at
FROM coverage_gap;

DROP TABLE coverage_gap;

ALTER TABLE coverage_gap_next RENAME TO coverage_gap;

CREATE INDEX IF NOT EXISTS idx_coverage_gap_cloud_change_status
  ON coverage_gap (cloud_id, change_id, status, severity);

CREATE INDEX IF NOT EXISTS idx_coverage_gap_cloud_run
  ON coverage_gap (cloud_id, run_id);
