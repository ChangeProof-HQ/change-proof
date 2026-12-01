-- Concern: Enforce approval_record immutability, deduplicate approval submissions per role/version, and index audit_event action queries
-- Spec: FEAT-005, docs/ChangeProof/schema.md (ApprovalRecord, AuditEvent), docs/ChangeProof/nfr.md (NFR-021, NFR-024)
-- Rollback: 0003_drop_approval_immutability_triggers_and_indexes (forward-only; never edit this file after merge)

-- Named query: src/services/approval-audit/repository.ts (recordApproval idempotency lookup by cloud_id, change_id, packet_version, approver_id, role)
CREATE UNIQUE INDEX IF NOT EXISTS idx_approval_record_cloud_change_version_actor_role
  ON approval_record (cloud_id, change_id, packet_version, approver_id, role);

-- Named query: src/services/approval-audit/repository.ts (listAuditEvents filtered by cloud_id, action, occurred_at)
CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_action_occurred
  ON audit_event (cloud_id, action, occurred_at);

-- Immutability triggers for approval_record (FEAT-005: recorded approvals cannot be edited or deleted)
CREATE TRIGGER IF NOT EXISTS trg_approval_record_prevent_update
BEFORE UPDATE ON approval_record
BEGIN
  SELECT RAISE(ABORT, 'approval_record is immutable: UPDATE is not permitted');
END;

CREATE TRIGGER IF NOT EXISTS trg_approval_record_prevent_delete
BEFORE DELETE ON approval_record
BEGIN
  SELECT RAISE(ABORT, 'approval_record is immutable: DELETE is not permitted');
END;
