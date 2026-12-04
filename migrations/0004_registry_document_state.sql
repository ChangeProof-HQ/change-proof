-- Migration: 0004_registry_document_state.sql
-- Concern: Persisted Incorrect-document review on certification_record and optional Jira/Confluence
--          backing references on supplier_record (FEAT-010, FEAT-009).
-- Spec: docs/ChangeProof/schema.md (CertificationRecord.documentStatus, documentIssue,
--       documentIssueNote, documentFlaggedBy, documentFlaggedAt; SupplierRecord.jiraIssueKey,
--       confluencePageId), docs/ChangeProof/features/FEAT-010.md.
-- Rollback: forward-only; compensating migration 0005_drop_registry_document_state (never edit this
--           file after merge).
--
-- Named query: src/services/registry/index.ts (watchlist and list filters read a certificate's
--   persisted document review)
--   idx_certification_record_cloud_document (cloud_id, document_status)
--
-- The supplier backing columns are read and written by id/code, so the existing primary key and
-- supplier-code index already serve every query; no additional index is earned.

ALTER TABLE certification_record
  ADD COLUMN document_status TEXT NOT NULL DEFAULT 'accepted'
  CHECK (document_status IN ('accepted', 'incorrect'));

ALTER TABLE certification_record
  ADD COLUMN document_issue TEXT
  CHECK (document_issue IN ('wrong_supplier', 'wrong_part', 'wrong_facility', 'wrong_certification_type', 'unreadable_evidence', 'other'));

ALTER TABLE certification_record
  ADD COLUMN document_issue_note TEXT;

ALTER TABLE certification_record
  ADD COLUMN document_flagged_by TEXT;

ALTER TABLE certification_record
  ADD COLUMN document_flagged_at TEXT;

ALTER TABLE supplier_record
  ADD COLUMN jira_issue_key TEXT;

ALTER TABLE supplier_record
  ADD COLUMN confluence_page_id TEXT;

CREATE INDEX IF NOT EXISTS idx_certification_record_cloud_document
  ON certification_record (cloud_id, document_status);
