/**
 * Domain types, ports, and typed errors for the Analytics and Evaluation Service.
 * Specs: architecture.md (Product Events, Analytics and Evaluation Service),
 *        schema.md (EvaluationRun), NFR-024, NFR-025..NFR-027, NFR-033, NFR-034.
 */

import type {
  EvaluationCapability,
  EvaluationCaseFixture,
  EvaluationReviewerRole,
} from './evaluation/dataset-contracts';

export type {
  EvaluationCapability,
  EvaluationCaseFixture,
  EvaluationDataset,
  EvaluationReviewerRole,
} from './evaluation/dataset-contracts';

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

export type EvaluationRunStatus = 'pass' | 'fail';

export interface EvaluationRunRow {
  cloudId: string;
  id: string;
  modelId: string;
  capability: EvaluationCapability;
  datasetVersion: string;
  caseCount: number;
  passCount: number;
  metricName: string;
  metricValue: number;
  threshold: number;
  status: EvaluationRunStatus;
  runBy: string;
  runAt: string;
  notes?: string;
}

export interface EvaluationStructuredValidation {
  valid: boolean;
  reasons: string[];
}

export interface EvaluationModelCaseResult {
  /** The product agent's validated and redacted structured response. */
  response: unknown;
  structuredValidation: EvaluationStructuredValidation;
  promptVersion: string;
  latencyMs: number;
}

/**
 * Runs one golden-set case through the product agent prompt and validation pipeline
 * at the pinned Forge LLM. The service never invokes a model directly.
 */
export interface EvaluationModelPort {
  runCase(params: {
    capability: EvaluationCapability;
    datasetCase: EvaluationCaseFixture;
    correlationId: string;
    modelId: string;
  }): Promise<EvaluationModelCaseResult>;
}

export interface EvaluationCaseResult {
  caseId: string;
  modelId: string;
  promptVersion: string;
  response: unknown;
  structuredValidation: EvaluationStructuredValidation;
  latencyMs: number;
}

/**
 * Candidate-response artifact. It deliberately carries no NFR status: only human
 * score ingestion writes an EvaluationRun (ADR-004).
 */
export interface EvaluationRunArtifact {
  runId: string;
  cloudId: string;
  capability: EvaluationCapability;
  datasetId: string;
  datasetVersion: string;
  modelId: string;
  seed: number;
  startedAt: string;
  completedAt: string;
  nfrStatusClaimed: false;
  cases: EvaluationCaseResult[];
}

export interface RunEvaluationInput {
  cloudId: string;
  accountId: string;
  correlationId?: string;
  capability: EvaluationCapability;
  datasetVersion?: string;
  modelId?: string;
  idempotencyKey?: string;
}

export interface RunEvaluationResult {
  runId: string;
  capability: EvaluationCapability;
  datasetId: string;
  datasetVersion: string;
  modelId: string;
  caseCount: number;
  completedAt: string;
  duplicate: boolean;
}

export interface HumanScoreEntry {
  caseId: string;
  reviewerRole: EvaluationReviewerRole;
  score: number;
  notes?: string;
  reviewedAt?: string;
}

export interface IngestEvaluationScoresInput {
  cloudId: string;
  accountId: string;
  correlationId?: string;
  capability: EvaluationCapability;
  datasetVersion: string;
  rubricRevision: string;
  modelId?: string;
  notes?: string;
  scores: HumanScoreEntry[];
  idempotencyKey?: string;
}

export interface IngestEvaluationScoresResult {
  evaluationRunId: string;
  capability: EvaluationCapability;
  datasetVersion: string;
  caseCount: number;
  passCount: number;
  metricName: string;
  metricValue: number;
  threshold: number;
  status: EvaluationRunStatus;
  duplicate: boolean;
}

/**
 * Durable candidate-run artifact store (Forge KVS in production). `put` returns
 * false when the key already exists, so a replay writes no second artifact.
 */
export interface EvaluationArtifactStorePort {
  put(key: string, value: unknown): Promise<boolean>;
  delete(key: string): Promise<void>;
}

export interface EvaluationRateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface EvaluationRateLimitPort {
  consume(key: string, limit: number, windowSeconds: number): Promise<EvaluationRateLimitDecision>;
}

/**
 * Append-only evaluation audit. Production maps this to the Approval and Audit
 * Trail Service's append operation inside the caller's transaction.
 */
export interface EvaluationAuditPort {
  recordEvaluationEvent(
    params: {
      cloudId: string;
      actorId: string;
      correlationId: string;
      targetId: string;
      event: 'evaluation_run' | 'evaluation_scores_ingested';
      occurredAt: string;
      summary?: string;
    },
    tx?: SqlExecutor,
  ): Promise<Result<unknown>>;
}

export interface AnalyticsEvaluationDependencies {
  /** Single pinned model id, sourced from `src/agent/config/model.ts` by bootstrap. */
  pinnedModelId: string;
  modelPort: EvaluationModelPort;
  artifactStore: EvaluationArtifactStorePort;
  audit?: EvaluationAuditPort;
  rateLimiter?: EvaluationRateLimitPort;
  runLimit?: number;
  ingestLimit?: number;
  rateLimitWindowSeconds?: number;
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
  /** Returns true when a new EvaluationRun row was written, false when the id already exists. */
  insertEvaluationRun(row: EvaluationRunRow, tx?: SqlExecutor): Promise<boolean>;
  /** Reads a run under its installation scope; used to prove idempotent replay. */
  findEvaluationRun(cloudId: string, id: string): Promise<EvaluationRunRow | null>;
}

export type ServiceErrorCode =
  | 'VALIDATION_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'AUDIT_UNAVAILABLE'
  | 'DEPENDENCY_UNAVAILABLE'
  | 'INTERNAL_ERROR';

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
  operation: 'emit' | 'runRetention' | 'eraseSubject' | 'runEvaluation' | 'ingestEvaluationScores';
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
  runEvaluation(input: unknown): Promise<Result<RunEvaluationResult>>;
  ingestEvaluationScores(input: unknown): Promise<Result<IngestEvaluationScoresResult>>;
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
  evaluation?: AnalyticsEvaluationDependencies;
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
