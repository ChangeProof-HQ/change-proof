-- Migration: 0008_audit_event_evaluation_actions.sql
-- Concern: Widen the audit_event action CHECK to the administrator-only model-quality
--          actions and add the evaluation target type so evaluation runs and ingested
--          human scores are audited (FEAT-005, NFR-025, NFR-026, NFR-027, NFR-033).
-- Spec: docs/ChangeProof/schema.md (AuditEvent.action, AuditEvent.targetType);
--       docs/ChangeProof/architecture.md (audit trail covers evaluation actions,
--       audit records are append-only); docs/ChangeProof/screens/05-audit-trail.md
--       (audit filters cover the declared actions).
-- Rebuild: audit_event
-- Row preservation: audit_event
-- Rollback: forward-only; a compensating migration that rebuilds audit_event with the
--           narrower CHECK, never an edit of this file after merge.
--
-- SQLite (and Forge SQL) cannot widen a CHECK constraint in place, so the table is
-- rebuilt. The INSERT ... SELECT copies every row, column, primary key, and foreign key.
-- No table references audit_event, so replacing it is safe. The migration test
-- (migrations/tests/audit_event_evaluation_actions.test.ts) asserts the row count and
-- every column value are identical before and after the rebuild.
--
-- Index query paths (recreated after the rebuild):
--   idx_audit_event_cloud_occurred (cloud_id, occurred_at) -> chronological audit export & retention
--   idx_audit_event_cloud_actor (cloud_id, actor_id, occurred_at) -> audit search by actor
--   idx_audit_event_cloud_target (cloud_id, target_type, target_id, occurred_at) -> target history
--   idx_audit_event_cloud_change (cloud_id, change_id, occurred_at) -> change-scoped audit timeline
--   idx_audit_event_cloud_action_occurred (cloud_id, action, occurred_at) -> filter by action
--     (src/services/approval-audit/repository.ts listAuditEvents; 0002)

CREATE TABLE audit_event_rebuild (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  change_id TEXT,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('change_created', 'change_updated', 'scan_started', 'scan_completed', 'scan_failed', 'disposition_set', 'gap_resolved', 'gap_accepted', 'packet_generated', 'packet_issued', 'approval_recorded', 'config_changed', 'export_generated', 'permission_denied', 'model_fallback', 'evaluation_run', 'evaluation_scores_ingested', 'access_status_changed')),
  target_type TEXT NOT NULL CHECK (target_type IN ('change', 'artifact', 'gap', 'packet', 'config', 'certification', 'evaluation')),
  target_id TEXT NOT NULL,
  before_value TEXT,
  after_value TEXT,
  reason TEXT,
  correlation_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id)
);

-- Row-preservation assertion: this copy is total; the test suite verifies the count and
-- every value survive the rebuild.
INSERT INTO audit_event_rebuild (
  cloud_id,
  id,
  change_id,
  actor_id,
  action,
  target_type,
  target_id,
  before_value,
  after_value,
  reason,
  correlation_id,
  occurred_at
)
SELECT
  cloud_id,
  id,
  change_id,
  actor_id,
  action,
  target_type,
  target_id,
  before_value,
  after_value,
  reason,
  correlation_id,
  occurred_at
FROM audit_event;

DROP TABLE audit_event;

ALTER TABLE audit_event_rebuild RENAME TO audit_event;

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_occurred
  ON audit_event (cloud_id, occurred_at);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_actor
  ON audit_event (cloud_id, actor_id, occurred_at);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_target
  ON audit_event (cloud_id, target_type, target_id, occurred_at);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_change
  ON audit_event (cloud_id, change_id, occurred_at);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_action_occurred
  ON audit_event (cloud_id, action, occurred_at);

-- The rebuilt table is still append-only (NFR-021).
CREATE TRIGGER IF NOT EXISTS trg_audit_event_prevent_update
BEFORE UPDATE ON audit_event
BEGIN
  SELECT RAISE(ABORT, 'audit_event is append-only: UPDATE is not permitted');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_event_prevent_delete
BEFORE DELETE ON audit_event
BEGIN
  SELECT RAISE(ABORT, 'audit_event is append-only: DELETE is not permitted');
END;
