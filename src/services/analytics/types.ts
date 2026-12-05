/**
 * Domain types, ports, and typed errors for the Analytics and Evaluation Service.
 * Specs: architecture.md (Product Events), NFR-033, NFR-024, NFR-034.
 */

export type ProductEventName =
  | 'change_created'
  | 'scan_started'
  | 'scan_completed'
  | 'scan_failed'
  | 'artifact_disposition_set'
  | 'coverage_calculated'
  | 'gap_resolved'
  | 'packet_generated'
  | 'packet_issued'
  | 'packet_exported'
  | 'approval_recorded'
  | 'registry_record_created'
  | 'registry_imported'
  | 'certification_flagged'
  | 'certification_renewed'
  | 'notification_delivered'
  | 'agent_draft_requested'
  | 'mcp_tool_invoked';

export type ProductEventPlatform = 'jira' | 'confluence';

export interface ProductEventRow {
  cloudId: string;
  eventId: string;
  eventName: ProductEventName;
  occurredAt: string;
  actorRef: string | null;
  installationRef: string | null;
  platform: ProductEventPlatform | null;
  appVersion: string | null;
  locale: string | null;
  payload: string | null;
  aggregateCount: number;
  anonymized: boolean;
  createdAt: string;
}

export interface ProductEventSummaryRow {
  eventName: ProductEventName;
  count: number;
  earliestOccurredAt: string;
}

export interface AnalyticsRepository {
  /** Returns true when a new row was written, false when the event id already exists. */
  insertEvent(row: ProductEventRow, tx?: SqlExecutor): Promise<boolean>;
  /** Groups and anonymizes detail rows older than the cutoff. Returns the number of detail rows removed. */
  aggregateExpiredEvents(
    tx: SqlExecutor,
    cloudId: string,
    cutoffIso: string,
    nowIso: string,
  ): Promise<number>;
  /** Removes the pseudonymous actor reference a data subject deletion request names. */
  stripActorRef(tx: SqlExecutor, cloudId: string, actorRef: string): Promise<number>;
  /** Lists the installations that have stored product events. */
  listInstallations(): Promise<string[]>;
}

export type ServiceErrorCode =
  'VALIDATION_ERROR' | 'FORBIDDEN' | 'NOT_FOUND' | 'DEPENDENCY_UNAVAILABLE' | 'INTERNAL_ERROR';

export interface ServiceErrorDetail {
  path: string;
  message: string;
}

export interface ServiceError {
  code: ServiceErrorCode;
  message: string;
  details?: ServiceErrorDetail[];
}

export type Result<T, E = ServiceError> = { ok: true; value: T } | { ok: false; error: E };

/**
 * Strictly allowlisted telemetry fields for service logs. Never carries an event
 * payload, account id, title, content, or free text (NFR-024, NFR-034).
 */
export interface ServiceLogFields {
  correlationId?: string;
  cloudId?: string;
  service: 'analytics';
  operation: 'emit' | 'runRetention' | 'eraseSubject';
  outcome: 'success' | 'error' | 'dropped';
  errorCode?: ServiceErrorCode;
  count?: number;
  durationMs?: number;
}

export interface ServiceLogger {
  info(message: string, fields: ServiceLogFields): void;
  warn(message: string, fields: ServiceLogFields): void;
  error(message: string, fields: ServiceLogFields): void;
}

/**
 * Reads the organization-level consent switch. Analytics is off when the
 * configuration is absent or cannot be read, so a withdrawn switch stops all paths.
 */
export interface AnalyticsConfigPort {
  isAnalyticsEnabled(params: { cloudId: string; correlationId?: string }): Promise<Result<boolean>>;
}

/**
 * Supplies the per-installation secret salt used to derive `actor_ref` and
 * `installation_ref`. The raw account id never reaches storage.
 */
export interface AnalyticsSaltPort {
  getSalt(cloudId: string): Promise<string>;
}

export interface EmitProductEventResult {
  accepted: boolean;
  duplicate: boolean;
  reason?: 'consent_disabled' | 'consent_unavailable';
}

export interface RetentionRunResult {
  installations: number;
  aggregatedEvents: number;
  removedDetailRows: number;
  cutoff: string;
}

export interface EraseSubjectResult {
  strippedRows: number;
}

export interface AnalyticsService {
  emit(input: unknown): Promise<Result<EmitProductEventResult>>;
  runRetention(input?: unknown): Promise<Result<RetentionRunResult>>;
  eraseSubject(input: unknown): Promise<Result<EraseSubjectResult>>;
}

export interface AnalyticsServiceDependencies {
  db: SqlDatabase;
  configPort: AnalyticsConfigPort;
  saltPort: AnalyticsSaltPort;
  logger?: ServiceLogger;
  now?: () => string;
  generateId?: () => string;
  defaultPlatform?: ProductEventPlatform;
  defaultAppVersion?: string;
  defaultLocale?: string;
}

export type SqlParameter = string | number | boolean | null;

export interface SqlQueryResult<Row = Record<string, unknown>> {
  rows: Row[];
}

export interface SqlExecutor {
  query<Row = Record<string, unknown>>(
    sql: string,
    params: readonly SqlParameter[],
  ): Promise<SqlQueryResult<Row>>;
  execute(sql: string, params: readonly SqlParameter[]): Promise<{ changes: number }>;
}

export interface SqlDatabase extends SqlExecutor {
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}
