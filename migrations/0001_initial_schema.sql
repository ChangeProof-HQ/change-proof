-- Migration: 0001_initial_schema.sql
-- Concern: Initial Forge SQL relational schema for all 13 ChangeProof entities,
--          tenant installation scope (cloud_id), query-driven indexes, and the
--          append-only audit trigger on audit_event.
-- Spec: docs/ChangeProof/schema.md (all 13 entities);
--       docs/ChangeProof/architecture.md (Persistence Layer, Data Stores, Backup & Recovery);
--       docs/ChangeProof/nfr.md (NFR-021, NFR-033).
-- Infrastructure columns:
--   cloud_id - Atlassian installation/site scope key present on every table and
--              leading every unique and lookup index for strict tenant isolation.
-- Rollback: Forward-only; compensating migration 0002_drop_initial_schema.sql
--           (never edit or delete this file).
--
-- Index query paths:
--   part_record:
--     idx_part_record_cloud_part_number (UNIQUE: cloud_id, part_number) -> lookup by part number
--     idx_part_record_cloud_status (cloud_id, lifecycle_status) -> filter parts by lifecycle status
--   supplier_record:
--     idx_supplier_record_cloud_code (UNIQUE: cloud_id, supplier_code) -> lookup by supplier code
--     idx_supplier_record_cloud_status (cloud_id, status, risk_tier) -> filter suppliers by status and risk
--   part_supplier_link:
--     idx_part_supplier_link_cloud_part (cloud_id, part_id, status) -> list suppliers for a part
--     idx_part_supplier_link_cloud_supplier (cloud_id, supplier_id, status) -> list parts for a supplier
--   certification_record:
--     idx_certification_record_cloud_part (cloud_id, part_id, status) -> certifications by part
--     idx_certification_record_cloud_supplier (cloud_id, supplier_id, status) -> certifications by supplier
--     idx_certification_record_cloud_expires (cloud_id, status, expires_at) -> scheduled expiry check
--   change_record:
--     idx_change_record_cloud_issue_key (UNIQUE: cloud_id, jira_issue_key) -> resolve by Jira issue key
--     idx_change_record_cloud_project_status (cloud_id, project_id, status, updated_at) -> register listing
--     idx_change_record_cloud_part (cloud_id, part_id) -> changes affecting a part
--   impact_artifact:
--     idx_impact_artifact_cloud_change_disp (cloud_id, change_id, disposition) -> register by disposition
--     idx_impact_artifact_cloud_change_access (cloud_id, change_id, access_status) -> readability/drift check
--   coverage_run:
--     idx_coverage_run_cloud_change_created (cloud_id, change_id, created_at) -> latest run & retention
--   coverage_gap:
--     idx_coverage_gap_cloud_change_status (cloud_id, change_id, status, severity) -> open gaps by severity
--     idx_coverage_gap_cloud_run (cloud_id, run_id) -> gaps for a run
--   packet:
--     idx_packet_cloud_change_version (UNIQUE: cloud_id, change_id, version) -> versioned packets
--     idx_packet_cloud_run (cloud_id, coverage_run_id) -> packets by coverage run
--   approval_record:
--     idx_approval_record_cloud_change_version (cloud_id, change_id, packet_version, decided_at) -> board decisions
--     idx_approval_record_cloud_packet (cloud_id, packet_id) -> approvals for a packet
--   audit_event (NFR-021, NFR-033):
--     idx_audit_event_cloud_occurred (cloud_id, occurred_at) -> chronological audit export & retention
--     idx_audit_event_cloud_actor (cloud_id, actor_id, occurred_at) -> audit search by actor
--     idx_audit_event_cloud_target (cloud_id, target_type, target_id, occurred_at) -> target history
--     idx_audit_event_cloud_change (cloud_id, change_id, occurred_at) -> change-scoped audit timeline
--   app_config:
--     PRIMARY KEY (cloud_id, id) + UNIQUE (cloud_id) -> singleton per installation
--   evaluation_run:
--     idx_evaluation_run_cloud_cap_run_at (cloud_id, capability, run_at) -> latest evaluations by capability

CREATE TABLE IF NOT EXISTS part_record (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  part_number TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'phase_out', 'obsolete', 'prototype')),
  owner_id TEXT NOT NULL,
  jira_issue_key TEXT,
  confluence_page_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_part_record_cloud_part_number
  ON part_record (cloud_id, part_number);

CREATE INDEX IF NOT EXISTS idx_part_record_cloud_status
  ON part_record (cloud_id, lifecycle_status);

CREATE TABLE IF NOT EXISTS supplier_record (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  supplier_code TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('approved', 'conditional', 'suspended', 'disqualified')),
  risk_tier TEXT NOT NULL CHECK (risk_tier IN ('low', 'medium', 'high')),
  owner_id TEXT NOT NULL,
  contact_name TEXT,
  contact_email TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_supplier_record_cloud_code
  ON supplier_record (cloud_id, supplier_code);

CREATE INDEX IF NOT EXISTS idx_supplier_record_cloud_status
  ON supplier_record (cloud_id, status, risk_tier);

CREATE TABLE IF NOT EXISTS part_supplier_link (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  part_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('primary', 'secondary', 'alternate')),
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
  approved_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, part_id) REFERENCES part_record (cloud_id, id),
  FOREIGN KEY (cloud_id, supplier_id) REFERENCES supplier_record (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_part_supplier_link_cloud_part
  ON part_supplier_link (cloud_id, part_id, status);

CREATE INDEX IF NOT EXISTS idx_part_supplier_link_cloud_supplier
  ON part_supplier_link (cloud_id, supplier_id, status);

CREATE TABLE IF NOT EXISTS certification_record (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  certification_type TEXT NOT NULL CHECK (certification_type IN ('iso_9001', 'iatf_16949', 'as9100', 'iso_13485', 'ul', 'ce', 'rohs', 'reach', 'insurance', 'cybersecurity', 'other')),
  certificate_number TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('part', 'supplier', 'process')),
  part_id TEXT,
  supplier_id TEXT,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('valid', 'expiring', 'expired', 'revoked', 'unverified', 'superseded')),
  evidence_url TEXT,
  verified_by TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, part_id) REFERENCES part_record (cloud_id, id),
  FOREIGN KEY (cloud_id, supplier_id) REFERENCES supplier_record (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_certification_record_cloud_part
  ON certification_record (cloud_id, part_id, status);

CREATE INDEX IF NOT EXISTS idx_certification_record_cloud_supplier
  ON certification_record (cloud_id, supplier_id, status);

CREATE INDEX IF NOT EXISTS idx_certification_record_cloud_expires
  ON certification_record (cloud_id, status, expires_at);

CREATE TABLE IF NOT EXISTS change_record (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  jira_issue_key TEXT NOT NULL,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  change_type TEXT NOT NULL CHECK (change_type IN ('design', 'material', 'process', 'supplier', 'software', 'documentation', 'other')),
  part_id TEXT,
  reason TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition IN ('pending', 'approved', 'rejected', 'on_hold')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'scanning', 'assessing', 'in_review', 'approved', 'implementing', 'closed', 'orphaned')),
  owner_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  implementation_date TEXT,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  coverage_percent REAL CHECK (coverage_percent IS NULL OR (coverage_percent >= 0 AND coverage_percent <= 100)),
  coverage_status TEXT NOT NULL CHECK (coverage_status IN ('not_started', 'incomplete', 'complete', 'stale')),
  last_scan_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, part_id) REFERENCES part_record (cloud_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_change_record_cloud_issue_key
  ON change_record (cloud_id, jira_issue_key);

CREATE INDEX IF NOT EXISTS idx_change_record_cloud_project_status
  ON change_record (cloud_id, project_id, status, updated_at);

CREATE INDEX IF NOT EXISTS idx_change_record_cloud_part
  ON change_record (cloud_id, part_id);

CREATE TABLE IF NOT EXISTS impact_artifact (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN ('jira_work_item', 'confluence_page', 'part_record', 'supplier_record', 'certification_record', 'external_link')),
  artifact_ref TEXT NOT NULL,
  title TEXT,
  relationships TEXT NOT NULL CHECK (json_valid(relationships) AND json_type(relationships) = 'array'),
  access_status TEXT NOT NULL CHECK (access_status IN ('available', 'restricted', 'missing', 'unavailable', 'unverified', 'unknown')),
  access_status_checked_at TEXT NOT NULL,
  access_status_source TEXT NOT NULL CHECK (access_status_source IN ('scan', 'drift_check', 'manual')),
  access_status_context TEXT NOT NULL CHECK (access_status_context IN ('user', 'app')),
  disposition TEXT NOT NULL CHECK (disposition IN ('affected', 'not_affected', 'unknown', 'deferred')),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  owner_id TEXT,
  required_action TEXT,
  evidence_url TEXT,
  rationale TEXT,
  decided_by TEXT,
  decided_at TEXT,
  last_verified_at TEXT,
  source TEXT NOT NULL CHECK (source IN ('manual', 'graph_scan', 'link_scan', 'imported')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_impact_artifact_cloud_change_disp
  ON impact_artifact (cloud_id, change_id, disposition);

CREATE INDEX IF NOT EXISTS idx_impact_artifact_cloud_change_access
  ON impact_artifact (cloud_id, change_id, access_status);

CREATE TABLE IF NOT EXISTS coverage_run (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'complete', 'partial', 'failed')),
  started_at TEXT,
  completed_at TEXT,
  scanner_version TEXT NOT NULL,
  artifact_count INTEGER NOT NULL CHECK (artifact_count >= 0),
  decided_count INTEGER NOT NULL CHECK (decided_count >= 0),
  gap_count INTEGER NOT NULL CHECK (gap_count >= 0),
  coverage_percent REAL NOT NULL CHECK (coverage_percent >= 0 AND coverage_percent <= 100),
  summary TEXT,
  error_code TEXT,
  error_message TEXT,
  triggered_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_coverage_run_cloud_change_created
  ON coverage_run (cloud_id, change_id, created_at);

CREATE TABLE IF NOT EXISTS coverage_gap (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  gap_type TEXT NOT NULL CHECK (gap_type IN ('unlinked_artifact', 'missing_owner', 'missing_evidence', 'expiring_certification', 'stale_document', 'orphan_page', 'ambiguous_link', 'missing_disposition', 'missing_part', 'missing_supplier', 'unreadable_artifact')),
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

CREATE INDEX IF NOT EXISTS idx_coverage_gap_cloud_change_status
  ON coverage_gap (cloud_id, change_id, status, severity);

CREATE INDEX IF NOT EXISTS idx_coverage_gap_cloud_run
  ON coverage_gap (cloud_id, run_id);

CREATE TABLE IF NOT EXISTS packet (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  confluence_page_id TEXT,
  coverage_run_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'superseded')),
  generated_by TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  required_roles TEXT CHECK (required_roles IS NULL OR (json_valid(required_roles) AND json_type(required_roles) = 'array')),
  approval_due_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id),
  FOREIGN KEY (cloud_id, coverage_run_id) REFERENCES coverage_run (cloud_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_packet_cloud_change_version
  ON packet (cloud_id, change_id, version);

CREATE INDEX IF NOT EXISTS idx_packet_cloud_run
  ON packet (cloud_id, coverage_run_id);

CREATE TABLE IF NOT EXISTS approval_record (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  packet_id TEXT,
  approver_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('change_owner', 'quality', 'manufacturing', 'engineering', 'manufacturing_engineering', 'supplier_quality', 'document_control', 'plant_operations', 'compliance')),
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected', 'abstained')),
  comment TEXT,
  decided_at TEXT NOT NULL,
  packet_version INTEGER NOT NULL CHECK (packet_version >= 1),
  created_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id),
  FOREIGN KEY (cloud_id, packet_id) REFERENCES packet (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_approval_record_cloud_change_version
  ON approval_record (cloud_id, change_id, packet_version, decided_at);

CREATE INDEX IF NOT EXISTS idx_approval_record_cloud_packet
  ON approval_record (cloud_id, packet_id);

CREATE TABLE IF NOT EXISTS audit_event (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  change_id TEXT,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('change_created', 'change_updated', 'scan_started', 'scan_completed', 'scan_failed', 'disposition_set', 'gap_resolved', 'gap_accepted', 'packet_generated', 'packet_issued', 'approval_recorded', 'config_changed', 'export_generated', 'permission_denied', 'model_fallback', 'access_status_changed')),
  target_type TEXT NOT NULL CHECK (target_type IN ('change', 'artifact', 'gap', 'packet', 'config', 'certification')),
  target_id TEXT NOT NULL,
  before_value TEXT,
  after_value TEXT,
  reason TEXT,
  correlation_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_occurred
  ON audit_event (cloud_id, occurred_at);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_actor
  ON audit_event (cloud_id, actor_id, occurred_at);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_target
  ON audit_event (cloud_id, target_type, target_id, occurred_at);

CREATE INDEX IF NOT EXISTS idx_audit_event_cloud_change
  ON audit_event (cloud_id, change_id, occurred_at);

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

CREATE TABLE IF NOT EXISTS app_config (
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

CREATE TABLE IF NOT EXISTS evaluation_run (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  capability TEXT NOT NULL CHECK (capability IN ('assessment_drafting', 'agent_qa', 'gap_explanation')),
  dataset_version TEXT NOT NULL,
  case_count INTEGER NOT NULL CHECK (case_count >= 1),
  pass_count INTEGER NOT NULL CHECK (pass_count >= 0),
  metric_name TEXT NOT NULL,
  metric_value REAL NOT NULL,
  threshold REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pass', 'fail')),
  run_by TEXT NOT NULL,
  run_at TEXT NOT NULL,
  notes TEXT,
  PRIMARY KEY (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_evaluation_run_cloud_cap_run_at
  ON evaluation_run (cloud_id, capability, run_at);
