import { randomBytes } from 'node:crypto';
import { kvs } from '@forge/kvs';
import { asApp, asUser, assumeTrustedRoute } from '@forge/api';
import { sql } from '@forge/sql';
import { Queue } from '@forge/events';
import {
  createAtlassianNotificationClient,
  createIntegrationAdapter,
  extractConfluencePageId,
  type AccessStatus,
  type ForgeApiProvider,
  type IntegrationAdapter,
  type JiraClient,
} from '../integrations';
import {
  createAnalyticsService,
  type AnalyticsEvaluationDependencies,
  type AnalyticsSaltPort,
  type AnalyticsService,
  type EvaluationArtifactStorePort,
  type EvaluationAuditPort,
  type EvaluationModelPort,
} from '../services/analytics';
import {
  createChangeImpactService,
  createDriftProbePort,
  createIntegrationDiscoveryPort,
  createIntegrationReadabilityPort,
  createRegistryDiscoveryPort,
  createSqlConfigRulePort,
  type AsyncScanDispatcherPort,
  type ChangeDiscoveryPort,
  type DiscoveredCandidate,
  type ImpactArtifact,
  type RateLimitStorePort,
  type ScanBatchEventPayload,
  type ScanProgressStorePort,
} from '../services/change-impact';
import {
  createConfigService,
  createJiraConfigValidationPort,
  type ConfigCacheStore,
  type ConfigService,
  type SqlDatabase,
  type SqlExecutor,
  type SqlParameter,
  type SqlQueryResult,
} from '../services/config';
import {
  createCoveragePacketService,
  createRegistryCertificationExpiryPort,
  createRegistryCoveragePort,
  type CoveragePacketService,
} from '../services/coverage-packet';
import { createApprovalAuditService, type ApprovalAuditService } from '../services/approval-audit';
import {
  createNotificationRepository,
  createNotificationService,
  type NotificationService,
} from '../services/notification';
import {
  createRegistryService,
  type BackingLinkPort,
  type BackingReachability,
  type RegistryService,
} from '../services/registry';
import {
  buildAgentPrompt,
  buildFallbackOutput,
  createConfigServiceAgentPort,
  createImpactAgentService,
  filterArtifactForPrompt,
  MODEL_CONFIG,
  validateAndRedactModelResponse,
  type AgentCapability,
  type ImpactAgentService,
  type PromptArtifactView,
} from '../agent';
import { createAgentResolvers } from './agent/resolver';
import { createAuditResolvers } from './audit/resolver';
import { createChangeResolvers } from './changes/resolver';
import {
  createScanWorkerHandler,
  processScanBatch,
  registerScanWorkerHandler,
} from './changes/scanWorker';
import {
  createConfigResolvers,
  type SettingsAuthorizationPort,
  type SettingsMetadataPort,
} from './config/resolver';
import {
  createAdministratorAuthorization,
  type AdministratorPermissionProbes,
} from './config/adminAuthorization';
import { createCoverageResolvers } from './coverage/resolver';
import { createNotificationResolvers } from './notifications/resolver';
import { createTelemetryResolvers } from './telemetry/resolver';
import {
  createProductionCsvImportDispatcher,
  createProductionCsvImportJobStore,
} from './registry/csvImport';
import { createRegistryResolvers } from './registry/resolver';
import { registerResolvers } from './index';
import { createInMemoryIdempotencyStore } from './lib/idempotency';
import { createLogger } from './lib/logger';

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS app_config (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    project_ids TEXT NOT NULL,
    change_issue_type_id VARCHAR(64) NOT NULL,
    part_issue_type_id VARCHAR(64) NOT NULL,
    supplier_issue_type_id VARCHAR(64) NOT NULL,
    certification_issue_type_id VARCHAR(64) NOT NULL,
    coverage_threshold DOUBLE NOT NULL,
    stale_document_days INT NOT NULL,
    notification_recipients TEXT NOT NULL,
    agent_enabled INT NOT NULL DEFAULT 1,
    mcp_enabled INT NOT NULL DEFAULT 0,
    analytics_enabled INT NOT NULL DEFAULT 1,
    data_retention_days INT NOT NULL DEFAULT 2555,
    approval_policy TEXT,
    updated_by VARCHAR(128) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    created_at VARCHAR(64) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    UNIQUE KEY uq_app_config_cloud_id (cloud_id)
  )`,
  `CREATE TABLE IF NOT EXISTS part_record (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    part_number VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    lifecycle_status VARCHAR(32) NOT NULL,
    owner_id VARCHAR(128) NOT NULL,
    jira_issue_key VARCHAR(32),
    confluence_page_id VARCHAR(64),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    UNIQUE KEY idx_part_record_cloud_part_number (cloud_id, part_number),
    KEY idx_part_record_cloud_status (cloud_id, lifecycle_status)
  )`,
  `CREATE TABLE IF NOT EXISTS supplier_record (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    supplier_code VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL,
    risk_tier VARCHAR(32) NOT NULL,
    owner_id VARCHAR(128) NOT NULL,
    jira_issue_key VARCHAR(32),
    confluence_page_id VARCHAR(64),
    contact_name VARCHAR(255),
    contact_email VARCHAR(255),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    UNIQUE KEY idx_supplier_record_cloud_code (cloud_id, supplier_code),
    KEY idx_supplier_record_cloud_status (cloud_id, status, risk_tier)
  )`,
  `CREATE TABLE IF NOT EXISTS part_supplier_link (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    part_id VARCHAR(48) NOT NULL,
    supplier_id VARCHAR(48) NOT NULL,
    role VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    approved_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    KEY idx_part_supplier_link_cloud_part (cloud_id, part_id, status),
    KEY idx_part_supplier_link_cloud_supplier (cloud_id, supplier_id, status)
  )`,
  `CREATE TABLE IF NOT EXISTS certification_record (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    certification_type VARCHAR(64) NOT NULL,
    certificate_number VARCHAR(255) NOT NULL,
    scope VARCHAR(64) NOT NULL,
    part_id VARCHAR(64),
    supplier_id VARCHAR(64),
    issued_at VARCHAR(32) NOT NULL,
    expires_at VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    document_status VARCHAR(32) NOT NULL DEFAULT 'accepted',
    document_issue VARCHAR(64),
    document_issue_note TEXT,
    document_flagged_by VARCHAR(128),
    document_flagged_at VARCHAR(32),
    evidence_url VARCHAR(1024),
    verified_by VARCHAR(128),
    verified_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    KEY idx_certification_record_cloud_part (cloud_id, part_id, status),
    KEY idx_certification_record_cloud_supplier (cloud_id, supplier_id, status),
    KEY idx_certification_record_cloud_expires (cloud_id, status, expires_at),
    KEY idx_certification_record_cloud_document (cloud_id, document_status)
  )`,
  `CREATE TABLE IF NOT EXISTS change_record (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    jira_issue_key VARCHAR(32) NOT NULL,
    project_id VARCHAR(32) NOT NULL,
    title VARCHAR(512) NOT NULL,
    description TEXT NOT NULL,
    change_type VARCHAR(32) NOT NULL,
    part_id VARCHAR(64),
    reason TEXT NOT NULL,
    disposition VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    owner_id VARCHAR(128) NOT NULL,
    created_by VARCHAR(128) NOT NULL,
    implementation_date VARCHAR(32),
    risk_level VARCHAR(32) NOT NULL,
    coverage_percent DOUBLE,
    coverage_status VARCHAR(32) NOT NULL,
    last_scan_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    UNIQUE KEY idx_change_record_cloud_issue_key (cloud_id, jira_issue_key),
    KEY idx_change_record_cloud_project_status (cloud_id, project_id, status, updated_at),
    KEY idx_change_record_cloud_part (cloud_id, part_id)
  )`,
  `CREATE TABLE IF NOT EXISTS impact_artifact (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    change_id VARCHAR(64) NOT NULL,
    artifact_type VARCHAR(32) NOT NULL,
    artifact_ref VARCHAR(255) NOT NULL,
    title VARCHAR(512),
    relationships TEXT NOT NULL,
    access_status VARCHAR(32) NOT NULL,
    access_status_checked_at VARCHAR(32) NOT NULL,
    access_status_source VARCHAR(32) NOT NULL,
    access_status_context VARCHAR(32) NOT NULL,
    disposition VARCHAR(32) NOT NULL,
    severity VARCHAR(32) NOT NULL,
    owner_id VARCHAR(128),
    required_action TEXT,
    evidence_url VARCHAR(1024),
    rationale TEXT,
    decided_by VARCHAR(128),
    decided_at VARCHAR(32),
    disposition_due_at VARCHAR(32),
    last_verified_at VARCHAR(32),
    source VARCHAR(32) NOT NULL,
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    KEY idx_impact_artifact_cloud_change_disp (cloud_id, change_id, disposition),
    KEY idx_impact_artifact_cloud_change_access (cloud_id, change_id, access_status),
    KEY idx_impact_artifact_cloud_due (cloud_id, disposition_due_at)
  )`,
  `CREATE TABLE IF NOT EXISTS coverage_run (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    change_id VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    started_at VARCHAR(32),
    completed_at VARCHAR(32),
    scanner_version VARCHAR(32) NOT NULL,
    artifact_count INT NOT NULL DEFAULT 0,
    decided_count INT NOT NULL DEFAULT 0,
    gap_count INT NOT NULL DEFAULT 0,
    coverage_percent DOUBLE NOT NULL DEFAULT 0,
    summary TEXT,
    error_code VARCHAR(32),
    error_message TEXT,
    triggered_by VARCHAR(128) NOT NULL,
    created_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    KEY idx_coverage_run_cloud_change_created (cloud_id, change_id, created_at)
  )`,
  `CREATE TABLE IF NOT EXISTS coverage_gap (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    run_id VARCHAR(64) NOT NULL,
    change_id VARCHAR(48) NOT NULL,
    artifact_ref VARCHAR(255),
    gap_type VARCHAR(32) NOT NULL,
    description TEXT NOT NULL,
    severity VARCHAR(24) NOT NULL,
    status VARCHAR(24) NOT NULL,
    resolution_note TEXT,
    resolved_by VARCHAR(128),
    resolved_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    KEY idx_coverage_gap_cloud_change_status (cloud_id, change_id, status, severity),
    KEY idx_coverage_gap_cloud_run (cloud_id, run_id)
  )`,
  `CREATE TABLE IF NOT EXISTS packet (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    change_id VARCHAR(48) NOT NULL,
    version INT NOT NULL,
    confluence_page_id VARCHAR(64),
    coverage_run_id VARCHAR(64) NOT NULL,
    status VARCHAR(24) NOT NULL,
    generated_by VARCHAR(128) NOT NULL,
    generated_at VARCHAR(32) NOT NULL,
    summary TEXT NOT NULL,
    required_roles TEXT,
    approval_due_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    UNIQUE KEY idx_packet_cloud_change_version (cloud_id, change_id, version),
    KEY idx_packet_cloud_run (cloud_id, coverage_run_id)
  )`,
  `CREATE TABLE IF NOT EXISTS approval_record (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    change_id VARCHAR(48) NOT NULL,
    packet_id VARCHAR(64),
    approver_id VARCHAR(128) NOT NULL,
    role VARCHAR(64) NOT NULL,
    decision VARCHAR(24) NOT NULL,
    comment TEXT,
    decided_at VARCHAR(32) NOT NULL,
    packet_version INT NOT NULL,
    created_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    UNIQUE KEY idx_approval_record_cloud_change_version_actor_role (cloud_id, change_id, packet_version, approver_id, role),
    KEY idx_approval_record_cloud_change_version (cloud_id, change_id, packet_version, decided_at),
    KEY idx_approval_record_cloud_packet (cloud_id, packet_id)
  )`,
  `CREATE TABLE IF NOT EXISTS audit_event (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    change_id VARCHAR(48),
    actor_id VARCHAR(128) NOT NULL,
    action VARCHAR(64) NOT NULL,
    target_type VARCHAR(32) NOT NULL,
    target_id VARCHAR(128) NOT NULL,
    before_value TEXT,
    after_value TEXT,
    reason TEXT,
    correlation_id VARCHAR(128) NOT NULL,
    occurred_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    KEY idx_audit_event_cloud_occurred (cloud_id, occurred_at),
    KEY idx_audit_event_cloud_actor (cloud_id, actor_id, occurred_at),
    KEY idx_audit_event_cloud_target (cloud_id, target_type, target_id, occurred_at),
    KEY idx_audit_event_cloud_action_occurred (cloud_id, action, occurred_at),
    KEY idx_audit_event_cloud_change (cloud_id, change_id, occurred_at)
  )`,
  `CREATE TABLE IF NOT EXISTS evaluation_run (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    evaluation_group_id VARCHAR(128) NOT NULL DEFAULT '',
    model_id VARCHAR(100) NOT NULL,
    capability VARCHAR(64) NOT NULL,
    dataset_version VARCHAR(50) NOT NULL,
    case_count INT NOT NULL,
    pass_count INT NOT NULL,
    metric_name VARCHAR(100) NOT NULL,
    metric_value DOUBLE NOT NULL,
    threshold DOUBLE NOT NULL,
    status VARCHAR(32) NOT NULL,
    run_by VARCHAR(128) NOT NULL,
    run_at VARCHAR(32) NOT NULL,
    notes TEXT,
    PRIMARY KEY (cloud_id, id),
    KEY idx_evaluation_run_cloud_cap_run_at (cloud_id, capability, run_at)
  )`,
  // FEAT-012: notification persistence and per-user channel preference. These mirror
  // migrations/0003_notifications_and_disposition_due.sql column-for-column (NFR-021);
  // migrations/tests/runtime_ddl_parity.test.ts fails the build when they drift.
  `CREATE TABLE IF NOT EXISTS notification_preference (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    user_id VARCHAR(128) NOT NULL,
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('email', 'in_app', 'both')),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    UNIQUE KEY idx_notification_preference_cloud_user (cloud_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS notification (
    cloud_id VARCHAR(64) NOT NULL,
    id VARCHAR(64) NOT NULL,
    recipient_id VARCHAR(128) NOT NULL,
    notification_type VARCHAR(64) NOT NULL CHECK (notification_type IN ('disposition_reminder', 'disposition_overdue', 'certification_expiring', 'certification_renewed', 'approval_request', 'approval_decision', 'drift_detected', 'scan_complete')),
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('in_app', 'email')),
    change_id VARCHAR(64),
    artifact_id VARCHAR(64),
    certification_id VARCHAR(64),
    packet_id VARCHAR(64),
    approval_id VARCHAR(64),
    deduplication_key VARCHAR(500) NOT NULL,
    delivery_status VARCHAR(32) NOT NULL CHECK (delivery_status IN ('queued', 'delivered', 'failed')),
    attempt_count INT NOT NULL CHECK (attempt_count >= 0),
    last_attempt_at VARCHAR(32),
    next_retry_at VARCHAR(32),
    failure_reason TEXT,
    read_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, id),
    KEY idx_notification_cloud_recipient_channel (cloud_id, recipient_id, channel, deduplication_key, created_at),
    KEY idx_notification_cloud_recipient_read (cloud_id, recipient_id, read_at, created_at),
    KEY idx_notification_cloud_email_retry (cloud_id, channel, delivery_status, next_retry_at)
  )`,
  // architecture.md Product Events: the private product-event store is a non-entity table
  // with no foreign key. It mirrors migrations/0006_product_event.sql column-for-column
  // (NFR-021); migrations/tests/runtime_ddl_parity.test.ts fails the build on drift.
  `CREATE TABLE IF NOT EXISTS product_event (
    cloud_id VARCHAR(64) NOT NULL,
    event_id VARCHAR(160) NOT NULL,
    event_name VARCHAR(64) NOT NULL,
    occurred_at VARCHAR(32) NOT NULL,
    actor_ref VARCHAR(128),
    installation_ref VARCHAR(128),
    platform VARCHAR(16),
    app_version VARCHAR(64),
    locale VARCHAR(32),
    payload TEXT,
    aggregate_count INT NOT NULL DEFAULT 1,
    anonymized INT NOT NULL DEFAULT 0,
    created_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (cloud_id, event_id),
    KEY idx_product_event_cloud_retention (cloud_id, anonymized, occurred_at),
    KEY idx_product_event_cloud_actor (cloud_id, actor_ref),
    KEY idx_product_event_cloud_name_occurred (cloud_id, event_name, occurred_at)
  )`,
];

const MIGRATION_STATEMENTS: string[] = [
  'ALTER TABLE coverage_run ADD COLUMN started_at VARCHAR(32) NULL',
  'ALTER TABLE coverage_run ADD COLUMN completed_at VARCHAR(32) NULL',
  'ALTER TABLE coverage_run ADD COLUMN summary TEXT NULL',
  'ALTER TABLE coverage_run ADD COLUMN error_code VARCHAR(32) NULL',
  'ALTER TABLE coverage_run ADD COLUMN error_message TEXT NULL',
  'ALTER TABLE change_record MODIFY COLUMN part_id VARCHAR(64) NULL',
  'ALTER TABLE app_config ADD COLUMN approval_policy TEXT NULL',
  'ALTER TABLE packet ADD COLUMN required_roles TEXT NULL',
  'ALTER TABLE packet ADD COLUMN approval_due_at VARCHAR(32) NULL',
  'ALTER TABLE supplier_record ADD COLUMN jira_issue_key VARCHAR(32) NULL',
  'ALTER TABLE supplier_record ADD COLUMN confluence_page_id VARCHAR(64) NULL',
  // FEAT-012: due dates and link approval dates the initial runtime DDL omitted. Existing
  // installations get them through these ALTERs because CREATE TABLE IF NOT EXISTS is a no-op
  // on a table that already exists (NFR-021).
  'ALTER TABLE impact_artifact ADD COLUMN disposition_due_at VARCHAR(32) NULL',
  'ALTER TABLE part_supplier_link ADD COLUMN approved_at VARCHAR(32) NULL',
  // PartSupplierLink drops the unused updated_at column in the migration chain; older runtime
  // tables still carry it as NOT NULL and registry inserts never supply a value, so relax it.
  'ALTER TABLE part_supplier_link MODIFY COLUMN updated_at VARCHAR(32) NULL',
  'CREATE INDEX idx_impact_artifact_cloud_due ON impact_artifact (cloud_id, disposition_due_at)',
  // Index parity with migrations/0001 and 0002 for tables created before those keys existed.
  'CREATE INDEX idx_part_supplier_link_cloud_part ON part_supplier_link (cloud_id, part_id, status)',
  'CREATE INDEX idx_part_supplier_link_cloud_supplier ON part_supplier_link (cloud_id, supplier_id, status)',
  'CREATE INDEX idx_certification_record_cloud_part ON certification_record (cloud_id, part_id, status)',
  'CREATE INDEX idx_certification_record_cloud_supplier ON certification_record (cloud_id, supplier_id, status)',
  'CREATE INDEX idx_certification_record_cloud_expires ON certification_record (cloud_id, status, expires_at)',
  'CREATE UNIQUE INDEX idx_approval_record_cloud_change_version_actor_role ON approval_record (cloud_id, change_id, packet_version, approver_id, role)',
  'CREATE INDEX idx_audit_event_cloud_target ON audit_event (cloud_id, target_type, target_id, occurred_at)',
  'CREATE INDEX idx_audit_event_cloud_action_occurred ON audit_event (cloud_id, action, occurred_at)',
  // Registry schema alignment for installations created before the certification record
  // carried scope targets, issue dates, and the persisted document review (FEAT-010).
  'ALTER TABLE certification_record MODIFY COLUMN name VARCHAR(255) NULL',
  'ALTER TABLE certification_record MODIFY COLUMN issuing_body VARCHAR(255) NULL',
  'ALTER TABLE certification_record MODIFY COLUMN effective_date VARCHAR(32) NULL',
  'ALTER TABLE certification_record ADD COLUMN issued_at VARCHAR(32) NULL',
  "ALTER TABLE certification_record ADD COLUMN document_status VARCHAR(32) NOT NULL DEFAULT 'accepted'",
  'ALTER TABLE certification_record ADD COLUMN document_issue VARCHAR(64) NULL',
  'ALTER TABLE certification_record ADD COLUMN document_issue_note TEXT NULL',
  'ALTER TABLE certification_record ADD COLUMN document_flagged_by VARCHAR(128) NULL',
  'ALTER TABLE certification_record ADD COLUMN document_flagged_at VARCHAR(32) NULL',
  'CREATE INDEX idx_certification_record_cloud_document ON certification_record (cloud_id, document_status)',
  // Analytics evaluation groups (migration 0007, NFR-025..NFR-027). Existing installs whose
  // evaluation_run predates the group id receive it here; fresh installs already declare it
  // in DDL_STATEMENTS and the duplicate-column error is ignored.
  "ALTER TABLE evaluation_run ADD COLUMN evaluation_group_id VARCHAR(128) NOT NULL DEFAULT ''",
];

export function createProductionForgeApiProvider(): ForgeApiProvider {
  return {
    asUser() {
      const u = asUser();
      return {
        async requestJira(path, init) {
          return (await u.requestJira(assumeTrustedRoute(path), init)) as never;
        },
        async requestConfluence(path, init) {
          return (await u.requestConfluence(assumeTrustedRoute(path), init)) as never;
        },
        async requestTeamworkGraph(query, variables, operationName, extensions, headers) {
          return (await u.requestTeamworkGraph(
            query,
            variables,
            operationName,
            extensions,
            headers,
          )) as never;
        },
      };
    },
    asApp() {
      const a = asApp();
      return {
        async requestJira(path, init) {
          return (await a.requestJira(assumeTrustedRoute(path), init)) as never;
        },
        async requestConfluence(path, init) {
          return (await a.requestConfluence(assumeTrustedRoute(path), init)) as never;
        },
      };
    },
  };
}

export function createProductionSqlDatabase(): SqlDatabase {
  let initialized = false;
  let initPromise: Promise<void> | null = null;
  const logger = createLogger({ correlationId: 'bootstrap-sql', resolver: 'ForgeSqlDatabase' });

  // Bump whenever DDL_STATEMENTS or MIGRATION_STATEMENTS changes so an existing
  // installation re-runs the idempotent initializer once and receives new tables/columns.
  const SCHEMA_KVS_KEY = 'schema_initialized_v4_6';

  function isMissingTableError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as {
      message?: unknown;
      context?: { debug?: { code?: unknown; message?: unknown; sqlMessage?: unknown } };
    };
    const debug = e.context?.debug;
    if (debug?.code === 'ER_NO_SUCH_TABLE') return true;
    const text = [e.message, debug?.message, debug?.sqlMessage]
      .filter((v): v is string => typeof v === 'string')
      .join(' ')
      .toLowerCase();
    return text.includes("doesn't exist") || text.includes('unknown table');
  }

  async function executeDdlWithRetry(
    statement: string,
    ignoreNonRateLimitError = false,
  ): Promise<boolean> {
    const delays = [500, 1200, 2500];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        await sql.executeDDL(statement);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isRateLimit = msg.includes('RATE_LIMIT_EXCEEDED') || msg.includes('429');
        if (isRateLimit && attempt < delays.length) {
          await new Promise((r) => setTimeout(r, delays[attempt]));
          continue;
        }
        if (!ignoreNonRateLimitError) {
          console.warn(
            '[ForgeSqlDatabase] DDL execution notice:',
            statement.slice(0, 45).trim(),
            err,
          );
          logger.warn('Table DDL statement warning', { err: msg });
        }
        return false;
      }
    }
    return false;
  }

  async function ensureTables(): Promise<void> {
    if (initialized) return;
    if (!initPromise) {
      initPromise = (async () => {
        try {
          const alreadyInit = await kvs.get(SCHEMA_KVS_KEY).catch(() => false);
          if (alreadyInit === true) {
            initialized = true;
            return;
          }

          let allDdlSucceeded = true;
          for (const statement of DDL_STATEMENTS) {
            const ok = await executeDdlWithRetry(statement, false);
            if (!ok) allDdlSucceeded = false;
          }
          for (const migration of MIGRATION_STATEMENTS) {
            await executeDdlWithRetry(migration, true);
          }
          if (allDdlSucceeded) {
            await kvs.set(SCHEMA_KVS_KEY, true).catch(() => {});
            initialized = true;
          } else {
            initPromise = null;
          }
        } catch (err) {
          initPromise = null;
          throw err;
        }
      })();
    }
    await initPromise;
  }

  const executor: SqlExecutor = {
    async query<Row = Record<string, unknown>>(
      queryStr: string,
      params: readonly SqlParameter[] = [],
    ): Promise<SqlQueryResult<Row>> {
      await ensureTables();
      const statement = sql.prepare(queryStr);
      if (params && params.length > 0) {
        statement.bindParams(...params);
      }
      try {
        const result = await statement.execute();
        const rows = Array.isArray(result?.rows) ? (result.rows as Row[]) : [];
        return { rows };
      } catch (err) {
        console.error('[ForgeSqlDatabase] Query execution error:', queryStr, params, err);
        if (isMissingTableError(err)) {
          initialized = false;
          initPromise = null;
          await ensureTables();
          const retryStmt = sql.prepare(queryStr);
          if (params && params.length > 0) {
            retryStmt.bindParams(...params);
          }
          const retryRes = await retryStmt.execute();
          const retryRows = Array.isArray(retryRes?.rows) ? (retryRes.rows as Row[]) : [];
          return { rows: retryRows };
        }
        throw err;
      }
    },

    async execute(
      queryStr: string,
      params: readonly SqlParameter[] = [],
    ): Promise<{ changes: number }> {
      await ensureTables();
      const statement = sql.prepare(queryStr);
      if (params && params.length > 0) {
        statement.bindParams(...params);
      }
      try {
        const result = await statement.execute();
        const changes =
          result?.rows && typeof result.rows === 'object' && 'affectedRows' in result.rows
            ? Number((result.rows as { affectedRows: number }).affectedRows) || 1
            : 1;
        return { changes };
      } catch (err) {
        console.error('[ForgeSqlDatabase] Statement execute error:', queryStr, params, err);
        if (isMissingTableError(err)) {
          initialized = false;
          initPromise = null;
          await ensureTables();
          const retryStmt = sql.prepare(queryStr);
          if (params && params.length > 0) {
            retryStmt.bindParams(...params);
          }
          const retryRes = await retryStmt.execute();
          const changes =
            retryRes?.rows && typeof retryRes.rows === 'object' && 'affectedRows' in retryRes.rows
              ? Number((retryRes.rows as { affectedRows: number }).affectedRows) || 1
              : 1;
          return { changes };
        }
        throw err;
      }
    },
  };

  return {
    ...executor,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return await fn(executor);
    },
  };
}

/**
 * Per-installation secret salt for product-event pseudonyms. It is stored in the
 * installation's Forge KVS namespace and never leaves the installation.
 */
export function createProductionAnalyticsSaltStore(): AnalyticsSaltPort {
  return {
    async getSalt(cloudId: string): Promise<string> {
      const key = `analytics:salt:${cloudId}`;
      const existing = await kvs.get(key);
      if (typeof existing === 'string' && existing.length >= 32) {
        return existing;
      }
      const salt = randomBytes(32).toString('hex');
      await kvs.set(key, salt);
      return salt;
    },
  };
}

/**
 * Durable store for candidate evaluation artifacts (Forge KVS). It keeps the run
 * artifact separate from EvaluationRun, which only human score ingestion writes
 * (NFR-025..NFR-027, ADR-004).
 */
export function createProductionEvaluationArtifactStore(): EvaluationArtifactStorePort {
  return {
    async put(key: string, value: unknown): Promise<boolean> {
      const existing = await kvs.get(key);
      if (existing !== undefined && existing !== null) {
        return false;
      }
      await kvs.set(key, value);
      return true;
    },
    async delete(key: string): Promise<void> {
      await kvs.delete(key);
    },
  };
}

/**
 * Fixed prompt timestamp keeps a recorded evaluation case reproducible: the same
 * dataset input produces the same prompt on every run.
 */
const EVALUATION_PROMPT_TIMESTAMP = '2026-01-01T00:00:00.000Z';

function asText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

function asAccessStatus(value: unknown): ImpactArtifact['accessStatus'] {
  const allowed = ['available', 'restricted', 'missing', 'unavailable', 'unverified', 'unknown'];
  return typeof value === 'string' && allowed.includes(value)
    ? (value as ImpactArtifact['accessStatus'])
    : 'unknown';
}

function asRiskLevel(value: unknown): ImpactArtifact['severity'] {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'critical'
    ? value
    : 'medium';
}

function inferArtifactType(ref: string): ImpactArtifact['artifactType'] {
  return ref.startsWith('JIRA-') ? 'jira_work_item' : 'confluence_page';
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

interface EvaluationEvidence {
  accessStatus?: ImpactArtifact['accessStatus'];
  excerpt?: string;
}

/**
 * Indexes a case's `input.evidence[]` entries by artifact id and reference so the
 * model port can supply available excerpts to prompt assembly (NFR-025..NFR-027).
 */
function evaluationEvidenceIndex(datasetCase: { input: Record<string, unknown> }): {
  byId: Map<string, EvaluationEvidence>;
  byRef: Map<string, EvaluationEvidence>;
} {
  const byId = new Map<string, EvaluationEvidence>();
  const byRef = new Map<string, EvaluationEvidence>();
  const rawEvidence = Array.isArray(datasetCase.input.evidence) ? datasetCase.input.evidence : [];

  for (const raw of rawEvidence) {
    const record = asRecord(raw);
    const entry: EvaluationEvidence = {
      ...(typeof record.accessStatus === 'string'
        ? { accessStatus: asAccessStatus(record.accessStatus) }
        : {}),
      ...(typeof record.excerpt === 'string' && record.excerpt.trim().length > 0
        ? { excerpt: record.excerpt }
        : {}),
    };
    const artifactId = typeof record.artifactId === 'string' ? record.artifactId.trim() : '';
    const artifactRef = typeof record.artifactRef === 'string' ? record.artifactRef.trim() : '';
    if (artifactId && !byId.has(artifactId)) {
      byId.set(artifactId, entry);
    }
    if (artifactRef && !byRef.has(artifactRef)) {
      byRef.set(artifactRef, entry);
    }
  }

  return { byId, byRef };
}

/**
 * Maps a golden-set case's synthetic artifacts onto the product's ImpactArtifact
 * shape so the product agent's own validation and redaction gate runs over the
 * evaluation response. Gap-explanation cases declare the affected artifact only in
 * `input.evidence`, so evidence entries stand in for missing `input.artifacts`.
 */
function evaluationArtifactsForCase(datasetCase: {
  input: Record<string, unknown>;
}): ImpactArtifact[] {
  const rawArtifacts = Array.isArray(datasetCase.input.artifacts)
    ? datasetCase.input.artifacts
    : [];
  const rawEvidence = Array.isArray(datasetCase.input.evidence) ? datasetCase.input.evidence : [];
  const sourceRecords =
    rawArtifacts.length > 0
      ? rawArtifacts
      : rawEvidence.map((raw) => {
          const record = asRecord(raw);
          return {
            id: record.artifactId,
            ref: record.artifactRef,
            accessStatus: record.accessStatus,
          };
        });
  const changeId = asText(datasetCase.input.changeKey, 'evaluation-case');
  const checkedAt = EVALUATION_PROMPT_TIMESTAMP;

  return sourceRecords.map((raw, index) => {
    const record = asRecord(raw);
    const artifactRef = asText(record.ref, `SYN-${index + 1}`);
    return {
      id: asText(record.id, `artifact-${index + 1}`),
      changeId,
      artifactType: inferArtifactType(artifactRef),
      artifactRef,
      relationships: ['references'],
      accessStatus: asAccessStatus(record.accessStatus),
      accessStatusCheckedAt: checkedAt,
      accessStatusSource: 'manual',
      accessStatusContext: 'user',
      disposition: 'unknown',
      severity: asRiskLevel(record.severity),
      source: 'manual',
      createdAt: checkedAt,
      updatedAt: checkedAt,
    };
  });
}

/**
 * Builds one prompt artifact view for an evaluation case. Only `available`
 * artifacts receive the matched evidence excerpt; every other access status is
 * handed to `filterArtifactForPrompt` with no excerpt so it stays reference-and-
 * status only (NFR-034). The evidence status reflects whether an excerpt was
 * actually supplied.
 */
function filterEvaluationArtifact(
  artifact: ImpactArtifact,
  evidence: EvaluationEvidence | undefined,
): PromptArtifactView {
  if (artifact.accessStatus !== 'available') {
    return filterArtifactForPrompt(artifact);
  }
  const excerpt =
    evidence && (evidence.accessStatus === undefined || evidence.accessStatus === 'available')
      ? evidence.excerpt
      : undefined;
  const view = filterArtifactForPrompt(artifact, excerpt);
  if (view.redacted) {
    return view;
  }
  return { ...view, evidenceStatus: excerpt ? 'present' : 'missing' };
}

function evaluationUserRequest(
  capability: AgentCapability,
  datasetCase: { description: string; input: Record<string, unknown> },
): string {
  if (capability === 'agent_qa') {
    return asText(datasetCase.input.question, datasetCase.description);
  }
  if (capability === 'gap_explanation') {
    const gapType = asText(datasetCase.input.gapType, 'coverage');
    const artifactRef = asText(datasetCase.input.artifactRef, 'the affected artifact');
    return `Explain the ${gapType} coverage gap for ${artifactRef} and recommend how to resolve it.`;
  }
  return 'Draft a complete impact assessment for this change with findings, citations, open questions, and recommended actions.';
}

/**
 * Forge-hosted model port for evaluation. It invokes the same pinned Forge LLM
 * model and runs the product agent's prompt assembly, structured-output schema,
 * and NFR-034 redaction pipeline, so an evaluation measures the shipped agent
 * behavior rather than a parallel prompt (NFR-025..NFR-027, ADR-004).
 */
export function createProductionEvaluationModelPort(): EvaluationModelPort {
  return {
    async runCase(params) {
      const startedMs = Date.now();
      const checkedAt = EVALUATION_PROMPT_TIMESTAMP;
      const artifacts = evaluationArtifactsForCase(params.datasetCase);
      const changeKey = asText(params.datasetCase.input.changeKey, 'evaluation-case');
      const capability = params.capability as AgentCapability;
      const change = {
        id: changeKey,
        jiraIssueKey: changeKey,
        projectId: 'evaluation',
        title: asText(params.datasetCase.input.title, params.datasetCase.description),
        description: params.datasetCase.description,
        changeType: 'other',
        reason: params.datasetCase.description,
        disposition: 'pending',
        status: 'assessing',
        ownerId: 'evaluation',
        riskLevel: 'medium',
        coverageStatus: 'incomplete',
        createdAt: checkedAt,
        updatedAt: checkedAt,
      };
      const gapArtifactRef =
        typeof params.datasetCase.input.artifactRef === 'string'
          ? params.datasetCase.input.artifactRef
          : undefined;
      const coverageGaps =
        params.datasetCase.input.gapType !== undefined
          ? [
              {
                id: asText(params.datasetCase.input.gapId, 'gap-1'),
                changeId: changeKey,
                runId: 'evaluation',
                ...(gapArtifactRef ? { artifactRef: gapArtifactRef } : {}),
                gapType: asText(params.datasetCase.input.gapType, 'missing_disposition'),
                description: params.datasetCase.description,
                severity: 'medium',
                status: 'open',
                createdAt: checkedAt,
              },
            ]
          : [];
      const evidenceIndex = evaluationEvidenceIndex(params.datasetCase);
      const promptArtifacts = artifacts.map((artifact) =>
        filterEvaluationArtifact(
          artifact,
          artifact.accessStatus === 'available'
            ? (evidenceIndex.byId.get(artifact.id) ?? evidenceIndex.byRef.get(artifact.artifactRef))
            : undefined,
        ),
      );
      const prompt = buildAgentPrompt({
        capability,
        contextJson: JSON.stringify(
          {
            change,
            totalArtifactCount: artifacts.length,
            truncated: false,
            artifacts: promptArtifacts,
            coverageGaps,
          },
          null,
          2,
        ),
        userRequest: evaluationUserRequest(capability, params.datasetCase),
      });

      try {
        const { chat: forgeLlmChat } = await import('@forge/llm');
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('LLM request timed out')), MODEL_CONFIG.timeoutMs);
        });
        const response = await Promise.race([
          forgeLlmChat({
            model: MODEL_CONFIG.modelId,
            temperature: MODEL_CONFIG.temperature,
            max_completion_tokens: MODEL_CONFIG.maxTokens,
            messages: [
              { role: 'system', content: prompt.systemPrompt },
              { role: 'user', content: prompt.userPrompt },
            ],
          }),
          timeoutPromise,
        ]);
        const content = response.choices?.[0]?.message?.content;
        const text =
          typeof content === 'string'
            ? content
            : Array.isArray(content)
              ? content.map((part) => ('text' in part ? part.text : '')).join('')
              : '';

        const output = validateAndRedactModelResponse({
          rawOutput: text,
          promptVersion: prompt.promptVersion,
          artifacts,
          totalArtifactCount: artifacts.length,
        });
        return {
          response: output,
          structuredValidation: {
            valid: output.status === 'ok',
            reasons: output.status === 'ok' ? [] : [output.fallbackReason ?? 'invalid_output'],
          },
          promptVersion: prompt.promptVersion,
          latencyMs: Math.max(0, Date.now() - startedMs),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message.toLowerCase() : '';
        const reason =
          message.includes('timed out') || message.includes('timeout')
            ? 'timeout'
            : message.includes('rate limit') || message.includes('429')
              ? 'rate_limited'
              : 'provider_unavailable';
        const output = buildFallbackOutput({
          reason,
          promptVersion: prompt.promptVersion,
          totalArtifactCount: artifacts.length,
        });
        return {
          response: output,
          structuredValidation: { valid: false, reasons: [reason] },
          promptVersion: prompt.promptVersion,
          latencyMs: Math.max(0, Date.now() - startedMs),
        };
      }
    },
  };
}

export function createProductionKvsCache(): ConfigCacheStore {
  return {
    async get(key: string): Promise<unknown> {
      try {
        const val = await kvs.get(key);
        return val ?? null;
      } catch {
        return null;
      }
    },
    async set(key: string, value: unknown): Promise<void> {
      try {
        await kvs.set(key, value);
      } catch {
        // Safe cache write omission on error
      }
    },
    async delete(key: string): Promise<void> {
      try {
        await kvs.delete(key);
      } catch {
        // Safe cache delete omission on error
      }
    },
  };
}

export function createProductionScanProgressStore(): ScanProgressStorePort {
  return {
    async get(key: string) {
      try {
        const val = await kvs.get(`scan:progress:${key}`);
        return (val as never) ?? null;
      } catch {
        return null;
      }
    },
    async set(key: string, value: unknown) {
      await kvs.set(`scan:progress:${key}`, value);
    },
    async delete(key: string) {
      await kvs.delete(`scan:progress:${key}`);
    },
  };
}

export function createProductionRateLimitStore(): RateLimitStorePort {
  const localMap = new Map<string, number>();

  return {
    async consume(key: string, limit: number, windowSeconds: number) {
      const storageKey = `ratelimit:${key}`;
      try {
        const existing = (await kvs.get(storageKey)) as
          { count: number; resetAt: number } | undefined;
        const now = Date.now();
        if (existing && existing.resetAt > now) {
          const nextCount = existing.count + 1;
          await kvs.set(storageKey, { count: nextCount, resetAt: existing.resetAt });
          return {
            allowed: nextCount <= limit,
            retryAfterSeconds: nextCount <= limit ? 0 : Math.ceil((existing.resetAt - now) / 1000),
          };
        }
        await kvs.set(storageKey, { count: 1, resetAt: now + windowSeconds * 1000 });
        return { allowed: true, retryAfterSeconds: 0 };
      } catch {
        const current = (localMap.get(key) ?? 0) + 1;
        localMap.set(key, current);
        return {
          allowed: current <= limit,
          retryAfterSeconds: current <= limit ? 0 : windowSeconds,
        };
      }
    },
  };
}

/**
 * Production administrator gate for settings and analytics administration.
 * Uses the acting user's Jira `ADMINISTER` or Confluence site-admin operation
 * (NFR-017, NFR-024, FEAT-008) and denies on every unestablished branch.
 */
export function createProductionSettingsAuth(
  probes: AdministratorPermissionProbes,
): SettingsAuthorizationPort {
  return createAdministratorAuthorization(probes);
}

export function createProductionSettingsMetadata(jira: JiraClient): SettingsMetadataPort {
  return {
    async getMetadata(ctx, isAdmin) {
      let availableProjects: Array<{ id: string; key: string; name: string }> = [];
      let availableIssueTypes: Array<{ id: string; name: string }> = [];

      try {
        const projects = await jira.listProjects({
          correlationId: ctx.correlationId,
          authContext: 'user',
        });
        availableProjects = projects.map((p) => ({ id: p.id, key: p.key, name: p.name }));
      } catch {
        availableProjects = [];
      }

      try {
        const types = await jira.listIssueTypesForProject({
          correlationId: ctx.correlationId,
          authContext: 'user',
        });
        availableIssueTypes = types.map((t) => ({ id: t.id, name: t.name }));
      } catch {
        availableIssueTypes = [];
      }

      return {
        isAdmin,
        requestedScopes: [
          'storage:app',
          'read:jira-work',
          'read:jira-user',
          'read:page:confluence',
          'read:label:confluence',
          'read:space:confluence',
        ],
        availableProjects,
        availableIssueTypes,
        availableRecipients: [{ accountId: ctx.accountId, displayName: 'Current User' }],
        integrationsAvailability: {
          agentAvailable: true,
          mcpAvailable: true,
        },
      };
    },
  };
}

export function createProductionScanDispatcher(): AsyncScanDispatcherPort {
  let queue: Queue | null = null;
  try {
    queue = new Queue({ key: 'impact-scan-queue' });
  } catch {
    queue = null;
  }

  return {
    async enqueueScanBatch(payload: ScanBatchEventPayload): Promise<void> {
      let dispatched = false;
      if (queue) {
        try {
          await queue.push({ body: payload as unknown as Record<string, unknown> });
          dispatched = true;
        } catch (err) {
          console.warn(
            '[AsyncScanDispatcher] Queue push notice (falling back to inline execution):',
            err,
          );
        }
      }
      if (!dispatched) {
        // Forge freezes un-awaited background promises as soon as the resolver returns,
        // so inline fallback execution must be awaited for discovery, probing, and KVS updates to finish.
        await processScanBatch({
          body: payload,
          context: { correlationId: payload.correlationId },
        });
      }
    },
  };
}

export function createProductionDiscoveryPort(
  integration: IntegrationAdapter,
): ChangeDiscoveryPort {
  const graphPort = createIntegrationDiscoveryPort(integration);
  return {
    async discoverDirectLinks(ctx, params) {
      const candidates: DiscoveredCandidate[] = [];
      let reqCtx: { correlationId: string; authContext: 'user' | 'app' } = {
        correlationId: ctx.correlationId,
        authContext: 'user',
      };
      try {
        let issue;
        try {
          issue = await integration.jira.getIssue(reqCtx, params.jiraIssueKey);
        } catch {
          // Async @forge/events workers run without a user OAuth token; fall back to app context.
          reqCtx = { correlationId: ctx.correlationId, authContext: 'app' };
          issue = await integration.jira.getIssue(reqCtx, params.jiraIssueKey);
        }
        if (issue && Array.isArray(issue.links)) {
          for (const link of issue.links) {
            candidates.push({
              artifactType: 'jira_work_item',
              artifactRef: link.targetIssueKey,
              relationships: ['references'],
              source: 'link_scan',
            });
          }
        }
        const remoteLinks = await integration.jira.getRemoteLinks(reqCtx, params.jiraIssueKey);
        if (Array.isArray(remoteLinks)) {
          for (const rlink of remoteLinks) {
            const isConfluence = rlink.url.includes('/wiki/');
            const pageId = isConfluence ? extractConfluencePageId(rlink.url) : null;
            candidates.push({
              artifactType: isConfluence ? 'confluence_page' : 'external_link',
              artifactRef: isConfluence && pageId ? pageId : rlink.url,
              relationships: ['references'],
              source: 'link_scan',
            });
          }
        }
      } catch {
        // Fall back gracefully
      }
      return candidates;
    },
    async discoverGraphLinks(ctx, params) {
      return graphPort.discoverGraphLinks(ctx, params);
    },
  };
}

/** Maps the integration access status onto the registry backing reachability (FEAT-009). */
export function backingReachabilityFromAccessStatus(status: AccessStatus): BackingReachability {
  switch (status) {
    case 'available':
      return 'available';
    case 'missing':
      return 'missing';
    case 'restricted':
      return 'restricted';
    case 'unavailable':
    case 'unverified':
    case 'unknown':
    default:
      return 'unknown';
  }
}

/**
 * Production backing-link port. Resolution runs through the two-probe readability adapter so a
 * deleted item is Missing, an unreadable one is Restricted, and a probe failure is Unknown.
 * Creating a new Jira issue or Confluence page is not a capability this product ships.
 */
export function createProductionBackingLinkPort(integration: IntegrationAdapter): BackingLinkPort {
  return {
    async createBackingLink() {
      throw new Error('Creating Jira issues and Confluence pages is not available.');
    },
    async resolveBackingReference({ correlationId, target, reference }) {
      const result = await integration.readability.probe({
        artifactType: target === 'jira' ? 'jira_work_item' : 'confluence_page',
        artifactRef: reference,
        relationships: ['references'],
        source: 'manual',
        correlationId,
      });
      return { reachability: backingReachabilityFromAccessStatus(result.accessStatus) };
    },
  };
}

export interface ProductionServices {
  configService: ConfigService;
  analyticsService: AnalyticsService;
  changeImpactService: ReturnType<typeof createChangeImpactService>;
  coveragePacketService: CoveragePacketService;
  approvalAuditService: ApprovalAuditService;
  registryService: RegistryService;
  notificationService: NotificationService;
  agentService: ImpactAgentService;
}

let productionServicesInstance: ProductionServices | null = null;

export function getProductionServices(): ProductionServices {
  if (productionServicesInstance) {
    return productionServicesInstance;
  }

  const db = createProductionSqlDatabase();
  const cache = createProductionKvsCache();
  const apiProvider = createProductionForgeApiProvider();
  const integration = createIntegrationAdapter({ api: apiProvider });
  const validator = createJiraConfigValidationPort(integration.jira);
  const readability = createIntegrationReadabilityPort(integration);
  const configRules = createSqlConfigRulePort(db);
  const discovery = createProductionDiscoveryPort(integration);
  const scanProgress = createProductionScanProgressStore();
  const rateLimiter = createProductionRateLimitStore();
  const asyncDispatcher = createProductionScanDispatcher();

  const configService = createConfigService({
    db,
    cache,
    validator,
  });

  // The audit service is created after analytics (it emits product events), so the
  // evaluation audit port resolves it lazily. The port is only invoked after
  // getProductionServices() has returned.
  let approvalAuditForEvaluation: ApprovalAuditService | null = null;
  const evaluationAudit: EvaluationAuditPort = {
    async recordEvaluationEvent(params, tx) {
      if (!approvalAuditForEvaluation) {
        return {
          ok: false,
          error: {
            code: 'DEPENDENCY_UNAVAILABLE',
            message: 'Evaluation audit store is unavailable.',
          },
        };
      }
      // schema.md AuditEvent: evaluation actions target the evaluation run, not the
      // installation configuration, so the trail distinguishes model-quality work
      // from a settings change.
      return approvalAuditForEvaluation.appendAuditEvent(
        {
          cloudId: params.cloudId,
          actorId: params.actorId,
          correlationId: params.correlationId,
          action: params.event,
          targetType: 'evaluation',
          targetId: params.targetId,
          reason: `model_${params.event}`,
          ...(params.summary ? { afterValue: params.summary } : {}),
          occurredAt: params.occurredAt,
        },
        tx,
      );
    },
  };
  const evaluationDeps: AnalyticsEvaluationDependencies = {
    pinnedModelId: MODEL_CONFIG.modelId,
    modelPort: createProductionEvaluationModelPort(),
    artifactStore: createProductionEvaluationArtifactStore(),
    audit: evaluationAudit,
    rateLimiter,
  };

  // architecture.md Product Events: one Analytics service is the only writer of
  // product events. Its consent port reads AppConfig.analyticsEnabled directly.
  const analyticsService = createAnalyticsService({
    db,
    configPort: {
      async isAnalyticsEnabled({ cloudId, correlationId }) {
        const config = await configService.getConfig({ cloudId, correlationId });
        if (!config.ok) {
          return {
            ok: false,
            error: {
              code: 'DEPENDENCY_UNAVAILABLE',
              message: 'Analytics consent could not be read.',
            },
          };
        }
        return { ok: true, value: config.value?.analyticsEnabled ?? false };
      },
    },
    saltPort: createProductionAnalyticsSaltStore(),
    evaluation: evaluationDeps,
    defaultPlatform: 'jira',
    defaultAppVersion: '0.1.0',
    defaultLocale: 'en',
  });

  // FEAT-012: one Notification Service shared by resolvers, event-time emission,
  // and the scheduled sweep. It owns channel preference, deduplication, and
  // access-loss suppression, so callers only name the event and its reference.
  const notificationRepository = createNotificationRepository(db);
  const notificationClient = createAtlassianNotificationClient({ api: apiProvider });
  const notificationService = createNotificationService({
    db,
    analytics: analyticsService,
    assignments: {
      listDueDispositions: (params) =>
        notificationRepository.listDueDispositions(params.cloudId, params.fromIso, params.toIso),
      listOverdueDispositions: (params) =>
        notificationRepository.listOverdueDispositions(params.cloudId, params.beforeIso),
      listExpiringCertifications: (params) =>
        notificationRepository.listExpiringCertifications(
          params.cloudId,
          params.fromDate,
          params.toDate,
        ),
      listIssuedPackets: (params) => notificationRepository.listIssuedPackets(params.cloudId),
      getChangeContext: (params) =>
        notificationRepository.getChangeContext(params.cloudId, params.changeId),
      getDeliveryIssueKey: (params) =>
        notificationRepository.getDeliveryIssueKey(params.cloudId, params.reference),
    },
    configPort: {
      async getNotificationConfig({ cloudId, correlationId }) {
        const config = await configService.getConfig({ cloudId, correlationId });
        if (!config.ok) {
          return { ok: false, error: config.error };
        }
        if (!config.value) {
          return { ok: true, value: null };
        }
        return {
          ok: true,
          value: {
            notificationRecipients: config.value.notificationRecipients,
            approvalRoleAssignees: config.value.approvalPolicy?.roleAssignees ?? {},
          },
        };
      },
    },
    deliveryPort: {
      async isUserActive({ correlationId, accountId }) {
        return (await notificationClient.getUserActive({ correlationId, accountId }))
          ? 'active'
          : 'inactive';
      },
      canAccessChange(params) {
        return notificationClient.canAccessChange(params);
      },
      sendEmail(message) {
        return notificationClient.sendEmail(message);
      },
    },
  });

  async function resolveNotificationRecipients(
    cloudId: string,
    correlationId: string,
  ): Promise<string[]> {
    const config = await configService.getConfig({ cloudId, correlationId });
    return config.ok && config.value ? config.value.notificationRecipients : [];
  }

  const registryService = createRegistryService({
    db,
    analytics: analyticsService,
    backingLinks: createProductionBackingLinkPort(integration),
    certificationAccess: {
      async canEditCertification() {
        return true;
      },
    },
    importJobs: createProductionCsvImportJobStore(),
    asyncDispatcher: createProductionCsvImportDispatcher(),
    notifications: {
      async certificationRenewed({ cloudId, correlationId, certificationId }) {
        const recipients = await resolveNotificationRecipients(cloudId, correlationId);
        if (recipients.length === 0) {
          return;
        }
        await notificationService.notifyEvent({
          cloudId,
          correlationId,
          notificationType: 'certification_renewed',
          recipientIds: recipients,
          certificationId,
        });
      },
    },
  });

  const registryDiscovery = createRegistryDiscoveryPort(registryService);
  const driftProbe = createDriftProbePort({ integration, registry: registryService });

  const changeImpactService = createChangeImpactService({
    db,
    analytics: analyticsService,
    configRules,
    discovery,
    readability,
    scanProgress,
    rateLimiter,
    asyncDispatcher,
    registryDiscovery,
    driftProbe,
    notifications: {
      async scanCompleted({ cloudId, correlationId, changeId, ownerId }) {
        if (!ownerId) {
          return;
        }
        await notificationService.notifyEvent({
          cloudId,
          correlationId,
          notificationType: 'scan_complete',
          recipientIds: [ownerId],
          changeId,
        });
      },
    },
    rateLimitConfig: {
      perUserLimit: 20,
      perSiteLimit: 100,
      windowSeconds: 60,
    },
  });

  const coveragePacketService = createCoveragePacketService({
    db,
    analytics: analyticsService,
    changeReadPort: {
      async getChange(params) {
        return changeImpactService.getChange(params);
      },
      async listAllArtifacts(params) {
        const items: Awaited<
          ReturnType<typeof changeImpactService.listImpactArtifacts>
        > extends infer R
          ? R extends { ok: true; value: { items: infer I } }
            ? I
            : never
          : never = [];
        let offset = 0;
        const limit = 100;
        while (true) {
          const res = await changeImpactService.listImpactArtifacts({
            ...params,
            limit,
            offset,
          });
          if (!res.ok) return res;
          items.push(...res.value.items);
          if (res.value.items.length < limit || items.length >= res.value.total) {
            break;
          }
          offset += limit;
        }
        return { ok: true, value: items };
      },
      async getLatestRunStatus(params) {
        const res = await changeImpactService.getScanStatus(params);
        if (!res.ok) {
          if (res.error.code === 'NOT_FOUND') {
            return { ok: true, value: null };
          }
          return res;
        }
        return {
          ok: true,
          value: {
            runId: res.value.run.id,
            status: res.value.run.status,
            partialReasons: res.value.progress?.partialReasons ?? [],
          },
        };
      },
    },
    configPort: {
      async getThresholds(params) {
        const cfg = await configService.getConfig(params);
        if (!cfg.ok) return cfg;
        return {
          ok: true,
          value: {
            coverageThreshold: cfg.value?.coverageThreshold ?? 80,
            staleDocumentDays: cfg.value?.staleDocumentDays ?? 90,
          },
        };
      },
      async getApprovalPolicy(params) {
        const cfg = await configService.getConfig(params);
        if (!cfg.ok) return cfg;
        return { ok: true, value: cfg.value?.approvalPolicy };
      },
    },
    registryCoveragePort: createRegistryCoveragePort(registryService),
    partReadPort: {
      async getPart({ cloudId, correlationId, partId }) {
        const res = await registryService.getPart({
          cloudId,
          ...(correlationId ? { correlationId } : {}),
          partId,
        });
        if (!res.ok) {
          if (res.error.code === 'NOT_FOUND') {
            return { ok: true, value: null };
          }
          return res;
        }
        return {
          ok: true,
          value: {
            id: res.value.part.id,
            partNumber: res.value.part.partNumber,
            name: res.value.part.name,
          },
        };
      },
    },
    certificationExpiryPort: createRegistryCertificationExpiryPort(registryService),
    notifications: {
      async approvalRequested({ cloudId, correlationId, changeId, packetId, recipientIds }) {
        const recipients =
          recipientIds.length > 0
            ? recipientIds
            : await resolveNotificationRecipients(cloudId, correlationId);
        if (recipients.length === 0) {
          return;
        }
        await notificationService.notifyEvent({
          cloudId,
          correlationId,
          notificationType: 'approval_request',
          recipientIds: recipients,
          changeId,
          packetId,
        });
      },
    },
  });

  const approvalAuditService = createApprovalAuditService({
    db,
    analytics: analyticsService,
    notifications: {
      async approvalDecisionRecorded({ cloudId, correlationId, changeId, approvalId, packetId }) {
        const context = await notificationRepository.getChangeContext(cloudId, changeId);
        if (!context?.ownerId) {
          return;
        }
        await notificationService.notifyEvent({
          cloudId,
          correlationId,
          notificationType: 'approval_decision',
          recipientIds: [context.ownerId],
          changeId,
          approvalId,
          ...(packetId ? { packetId } : {}),
        });
      },
    },
  });
  approvalAuditForEvaluation = approvalAuditService;

  const agentService = createImpactAgentService({
    changeImpactService,
    coveragePacketService,
    analytics: analyticsService,
    configPort: createConfigServiceAgentPort(configService),
    llmPort: {
      async invoke(params) {
        const startedMs = Date.now();
        try {
          const { chat: forgeLlmChat } = await import('@forge/llm');
          const timeoutPromise = new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('LLM request timed out')), params.timeoutMs);
          });
          const response = await Promise.race([
            forgeLlmChat({
              model: params.modelId,
              temperature: params.temperature,
              max_completion_tokens: params.maxTokens,
              messages: [
                { role: 'system', content: params.systemPrompt },
                { role: 'user', content: params.userPrompt },
              ],
            }),
            timeoutPromise,
          ]);
          const content = response.choices?.[0]?.message?.content;
          const text =
            typeof content === 'string'
              ? content
              : Array.isArray(content)
                ? content.map((part) => ('text' in part ? part.text : '')).join('')
                : '';
          console.info(
            `[ForgeLlmPort] (${params.correlationId}) model=${params.modelId} elapsedMs=${Date.now() - startedMs} chars=${text.length}`,
          );
          if (!text.trim()) {
            return {
              ok: false,
              reason: 'refusal',
              message: 'Forge LLM returned an empty response.',
            };
          }
          return { ok: true, text };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`[ForgeLlmPort] (${params.correlationId}) invoke failed:`, message);
          const lower = message.toLowerCase();
          if (lower.includes('timed out') || lower.includes('timeout')) {
            return { ok: false, reason: 'timeout', message };
          }
          if (lower.includes('rate limit') || lower.includes('429')) {
            return { ok: false, reason: 'rate_limited', message };
          }
          return { ok: false, reason: 'provider_unavailable', message };
        }
      },
    },
    integration,
  });

  productionServicesInstance = {
    configService,
    analyticsService,
    changeImpactService,
    coveragePacketService,
    approvalAuditService,
    registryService,
    notificationService,
    agentService,
  };

  return productionServicesInstance;
}

let productionInitialized = false;

export function initializeProductionResolvers(): void {
  if (productionInitialized) {
    return;
  }

  const services = getProductionServices();
  const apiProvider = createProductionForgeApiProvider();
  const integration = createIntegrationAdapter({ api: apiProvider });

  const auth = createProductionSettingsAuth({
    jira: integration.jira,
    confluence: integration.confluence,
  });
  const metadata = createProductionSettingsMetadata(integration.jira);
  const idempotency = createInMemoryIdempotencyStore();

  const configResolvers = createConfigResolvers({
    configService: services.configService,
    auth,
    metadata,
    idempotencyStore: idempotency,
  });

  const changeResolvers = createChangeResolvers({
    changeImpactService: services.changeImpactService,
    auth: {
      async canAccessProject() {
        return true;
      },
    },
    jira: integration.jira,
    idempotencyStore: idempotency,
  });

  const coverageResolvers = createCoverageResolvers({
    coverageService: services.coveragePacketService,
    changeImpactService: services.changeImpactService,
    auth: {
      async canAccessProject() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const auditResolvers = createAuditResolvers({
    approvalAuditService: services.approvalAuditService,
    changeImpactService: services.changeImpactService,
    auth: {
      async canAccessProject() {
        return true;
      },
      async canAccessSiteAudit() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const registryResolvers = createRegistryResolvers({
    registryService: services.registryService,
    auth: {
      async canAccessRegistry() {
        return true;
      },
      async canEditCertification() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const notificationResolvers = createNotificationResolvers({
    notificationService: services.notificationService,
    auth: {
      async canUseNotifications() {
        return true;
      },
    },
    idempotencyStore: idempotency,
  });

  const telemetryResolvers = createTelemetryResolvers({
    analyticsService: services.analyticsService,
    auth,
    idempotencyStore: idempotency,
  });

  const agentResolvers = createAgentResolvers({
    agentService: services.agentService,
    changeImpactService: services.changeImpactService,
    auth: {
      async canAccessProject() {
        return true;
      },
    },
  });

  registerResolvers({
    ...configResolvers,
    ...changeResolvers,
    ...coverageResolvers,
    ...auditResolvers,
    ...registryResolvers,
    ...notificationResolvers,
    ...agentResolvers,
    trackEvent: telemetryResolvers.trackEvent,
    eraseSubjectAnalytics: telemetryResolvers.eraseSubject,
    runEvaluation: telemetryResolvers.runEvaluation,
    ingestEvaluationScores: telemetryResolvers.ingestEvaluationScores,
  });

  registerScanWorkerHandler(
    createScanWorkerHandler({
      changeImpactService: services.changeImpactService,
    }),
  );

  productionInitialized = true;
}
