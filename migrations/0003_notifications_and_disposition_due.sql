-- Concern: Notification persistence, per-user channel preference, and the disposition due date FEAT-012 measures reminders from.
-- Spec: FEAT-011, FEAT-012, docs/ChangeProof/schema.md (Notification, NotificationPreference, ImpactArtifact.dispositionDueAt),
--       docs/ChangeProof/architecture.md (Notification Service, Scheduled data flow), docs/ChangeProof/nfr.md (NFR-011, NFR-024)
-- Rollback: 0004_drop_notifications_and_disposition_due (forward-only; never edit this file after merge)
--
-- Named query: src/services/notification/index.ts (createIfNotDuplicate 24-hour suppression lookup)
--   idx_notification_cloud_recipient_channel (cloud_id, recipient_id, channel, deduplication_key, created_at)
-- Named query: src/services/notification/index.ts (in-app feed for one recipient, unread first)
--   idx_notification_cloud_recipient_read (cloud_id, recipient_id, read_at, created_at)
-- Named query: src/services/notification/index.ts (email retry queue scan)
--   idx_notification_cloud_email_retry (cloud_id, channel, delivery_status, next_retry_at)
-- Named query: src/services/notification/index.ts (scheduled two-day reminder and three-day overdue scans)
--   idx_impact_artifact_cloud_due (cloud_id, disposition_due_at)
-- Named query: src/services/notification/index.ts (watchlist expiry scan)
--   idx_certification_record_cloud_status_expires already serves (cloud_id, status, expires_at)

ALTER TABLE impact_artifact ADD COLUMN disposition_due_at TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_impact_artifact_cloud_due
  ON impact_artifact (cloud_id, disposition_due_at);

CREATE TABLE IF NOT EXISTS notification_preference (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'in_app', 'both')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_preference_cloud_user
  ON notification_preference (cloud_id, user_id);

CREATE TABLE IF NOT EXISTS notification (
  cloud_id TEXT NOT NULL,
  id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('disposition_reminder', 'disposition_overdue', 'certification_expiring', 'certification_renewed', 'approval_request', 'approval_decision', 'drift_detected', 'scan_complete')),
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email')),
  change_id TEXT,
  artifact_id TEXT,
  certification_id TEXT,
  packet_id TEXT,
  approval_id TEXT,
  deduplication_key TEXT NOT NULL,
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('queued', 'delivered', 'failed')),
  attempt_count INTEGER NOT NULL CHECK (attempt_count >= 0),
  last_attempt_at TEXT,
  next_retry_at TEXT,
  failure_reason TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cloud_id, id),
  FOREIGN KEY (cloud_id, change_id) REFERENCES change_record (cloud_id, id),
  FOREIGN KEY (cloud_id, artifact_id) REFERENCES impact_artifact (cloud_id, id),
  FOREIGN KEY (cloud_id, certification_id) REFERENCES certification_record (cloud_id, id),
  FOREIGN KEY (cloud_id, packet_id) REFERENCES packet (cloud_id, id),
  FOREIGN KEY (cloud_id, approval_id) REFERENCES approval_record (cloud_id, id)
);

CREATE INDEX IF NOT EXISTS idx_notification_cloud_recipient_channel
  ON notification (cloud_id, recipient_id, channel, deduplication_key, created_at);

CREATE INDEX IF NOT EXISTS idx_notification_cloud_recipient_read
  ON notification (cloud_id, recipient_id, read_at, created_at);

CREATE INDEX IF NOT EXISTS idx_notification_cloud_email_retry
  ON notification (cloud_id, channel, delivery_status, next_retry_at);
