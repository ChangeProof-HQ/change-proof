-- Concern: Private product-event table for the Analytics and Evaluation Service.
-- Spec: docs/ChangeProof/architecture.md (Product Events: common properties, payload storage,
--       consent gate, 25-month retention and anonymization, DSR erasure), docs/ChangeProof/nfr.md (NFR-033).
-- Rollback: forward-only; compensating migration 0007_drop_product_event
--           (never edit this file after merge).
--
-- The event row is deliberately not a product entity: no foreign key, no customer record,
-- and no user-authored text. architecture.md keeps the schema at 15 entities, so this table
-- is a documented non-entity store rather than a schema.md aggregate.
--
-- Named query: src/services/analytics/repository.ts (retention scan for events older than 25 months)
--   idx_product_event_cloud_retention (cloud_id, anonymized, occurred_at)
-- Named query: src/services/analytics/repository.ts (data-subject deletion by pseudonymous actor_ref)
--   idx_product_event_cloud_actor (cloud_id, actor_ref)
-- Named query: src/services/analytics/repository.ts (retention aggregation by event name)
--   idx_product_event_cloud_name_occurred (cloud_id, event_name, occurred_at)

CREATE TABLE IF NOT EXISTS product_event (
  cloud_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_name TEXT NOT NULL CHECK (event_name IN ('change_created', 'scan_started', 'scan_completed', 'scan_failed', 'artifact_disposition_set', 'coverage_calculated', 'gap_resolved', 'packet_generated', 'packet_issued', 'packet_exported', 'approval_recorded', 'registry_record_created', 'registry_imported', 'certification_flagged', 'certification_renewed', 'notification_delivered', 'agent_draft_requested', 'mcp_tool_invoked')),
  occurred_at TEXT NOT NULL,
  actor_ref TEXT,
  installation_ref TEXT,
  platform TEXT,
  app_version TEXT,
  locale TEXT,
  payload TEXT,
  aggregate_count INTEGER NOT NULL DEFAULT 1 CHECK (aggregate_count >= 1),
  anonymized INTEGER NOT NULL DEFAULT 0 CHECK (anonymized IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_product_event_cloud_retention
  ON product_event (cloud_id, anonymized, occurred_at);

CREATE INDEX IF NOT EXISTS idx_product_event_cloud_actor
  ON product_event (cloud_id, actor_ref);

CREATE INDEX IF NOT EXISTS idx_product_event_cloud_name_occurred
  ON product_event (cloud_id, event_name, occurred_at);
