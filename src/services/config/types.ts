/**
 * Domain types, port interfaces, and typed errors for the Configuration Service.
 * Specs: FEAT-008, schema.md (AppConfig), architecture.md, NFR-017, NFR-020, NFR-024.
 */

export type ApprovalPolicyRole =
  | 'change_owner'
  | 'quality'
  | 'manufacturing'
  | 'engineering'
  | 'manufacturing_engineering'
  | 'supplier_quality'
  | 'document_control'
  | 'plant_operations'
  | 'compliance';

export interface ApprovalPolicy {
  rules: Record<string, ApprovalPolicyRole[]>;
  defaultVotingDays: number;
  roleAssignees?: Record<string, string[]>;
}

export interface AppConfig {
  id: string;
  projectIds: string[];
  changeIssueTypeId: string;
  partIssueTypeId: string;
  supplierIssueTypeId: string;
  certificationIssueTypeId: string;
  coverageThreshold: number;
  staleDocumentDays: number;
  notificationRecipients: string[];
  agentEnabled: boolean;
  mcpEnabled: boolean;
  analyticsEnabled: boolean;
  dataRetentionDays: number;
  approvalPolicy?: ApprovalPolicy;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
}

export type AppConfigInput = Omit<AppConfig, 'id' | 'updatedBy' | 'updatedAt' | 'createdAt'>;

export type ConfigExport = Omit<AppConfig, 'updatedBy'>;

export type ServiceErrorCode =
  | 'VALIDATION_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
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
 * Strictly allowlisted telemetry fields for service logs (no PII, titles, or raw inputs).
 */
export interface ServiceLogFields {
  correlationId: string;
  cloudId: string;
  service: 'config';
  operation: 'getConfig' | 'saveConfig' | 'canScanProject' | 'exportConfig';
  outcome: 'success' | 'error';
  errorCode?: ServiceErrorCode;
  count?: number;
  durationMs?: number;
}

export interface ServiceLogger {
  info(message: string, fields: ServiceLogFields): void;
  warn(message: string, fields: ServiceLogFields): void;
  error(message: string, fields: ServiceLogFields): void;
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

export interface ConfigCacheStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface ProjectValidationSummary {
  validIds: string[];
  missingIds: string[];
  projects: Array<{ id: string; key: string; name: string }>;
}

export interface IssueTypeValidationSummary {
  validIds: string[];
  missingIds: string[];
  issueTypes: Array<{ id: string; name: string }>;
}

export interface ConfigValidationPort {
  validateProjects(
    ctx: { correlationId: string },
    projectIds: string[],
  ): Promise<ProjectValidationSummary>;
  validateIssueTypes(
    ctx: { correlationId: string },
    issueTypeIds: string[],
  ): Promise<IssueTypeValidationSummary>;
}

export interface ConfigServiceDependencies {
  db: SqlDatabase;
  cache: ConfigCacheStore;
  validator: ConfigValidationPort;
  logger?: ServiceLogger;
  now?: () => string;
  generateId?: () => string;
}

export interface CanScanProjectResult {
  allowed: boolean;
  reason?: string;
}

export interface ConfigService {
  getConfig(input: unknown): Promise<Result<AppConfig | null>>;
  saveConfig(input: unknown): Promise<Result<AppConfig>>;
  canScanProject(input: unknown): Promise<Result<CanScanProjectResult>>;
  exportConfig(input: unknown): Promise<Result<ConfigExport>>;
}
