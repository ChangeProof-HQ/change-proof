/**
 * Domain types, port interfaces, and typed errors for the Change and Impact Service.
 * Specs: FEAT-001, FEAT-002, schema.md (ChangeRecord, ImpactArtifact, CoverageRun),
 *        architecture.md, NFR-002, NFR-003, NFR-004, NFR-005, NFR-017, NFR-023, NFR-024, NFR-034.
 */

import type {
  AccessStatus,
  AccessStatusContext,
  AccessStatusSource,
  ArtifactRelationship,
  ArtifactType,
} from '../../integrations';
import type { ProductEventEmitter } from '../analytics';

export type {
  AccessStatus,
  AccessStatusContext,
  AccessStatusSource,
  ArtifactRelationship,
  ArtifactType,
};

export type ChangeType =
  'design' | 'material' | 'process' | 'supplier' | 'software' | 'documentation' | 'other';

export const PART_REQUIRED_CHANGE_TYPES: readonly ChangeType[] = ['design', 'material', 'supplier'];

export function isPartRequiredForChangeType(changeType: ChangeType): boolean {
  return PART_REQUIRED_CHANGE_TYPES.includes(changeType);
}

export type ChangeDisposition = 'pending' | 'approved' | 'rejected' | 'on_hold';

export type ChangeStatus =
  | 'draft'
  | 'scanning'
  | 'assessing'
  | 'in_review'
  | 'approved'
  | 'implementing'
  | 'closed'
  | 'orphaned';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type CoverageStatus = 'not_started' | 'incomplete' | 'complete' | 'stale';

/** FEAT-011: a re-scan may cover the whole register or only rows that drifted. */
export type ScanMode = 'full' | 'changed';

export type ArtifactDisposition = 'affected' | 'not_affected' | 'unknown' | 'deferred';

export type ArtifactSource = 'manual' | 'graph_scan' | 'link_scan' | 'imported';

export type CoverageRunStatus = 'queued' | 'running' | 'complete' | 'partial' | 'failed';

export interface ChangeRecord {
  id: string;
  jiraIssueKey: string;
  projectId: string;
  title: string;
  description: string;
  changeType: ChangeType;
  partId?: string;
  reason: string;
  disposition: ChangeDisposition;
  status: ChangeStatus;
  ownerId: string;
  createdBy: string;
  implementationDate?: string;
  riskLevel: RiskLevel;
  coveragePercent?: number;
  coverageStatus: CoverageStatus;
  lastScanAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImpactArtifact {
  id: string;
  changeId: string;
  artifactType: ArtifactType;
  artifactRef: string;
  title?: string;
  relationships: ArtifactRelationship[];
  accessStatus: AccessStatus;
  accessStatusCheckedAt: string;
  accessStatusSource: AccessStatusSource;
  accessStatusContext: AccessStatusContext;
  disposition: ArtifactDisposition;
  severity: RiskLevel;
  ownerId?: string;
  requiredAction?: string;
  evidenceUrl?: string;
  rationale?: string;
  decidedBy?: string;
  decidedAt?: string;
  lastVerifiedAt?: string;
  source: ArtifactSource;
  createdAt: string;
  updatedAt: string;
}

export interface CoverageRun {
  id: string;
  changeId: string;
  status: CoverageRunStatus;
  startedAt?: string;
  completedAt?: string;
  scannerVersion: string;
  artifactCount: number;
  decidedCount: number;
  gapCount: number;
  coveragePercent: number;
  summary?: string;
  errorCode?: string;
  errorMessage?: string;
  triggeredBy: string;
  createdAt: string;
}

export type ServiceErrorCode =
  | 'VALIDATION_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'DEPENDENCY_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ServiceErrorDetail {
  path: string;
  message: string;
}

export interface ServiceError {
  code: ServiceErrorCode;
  message: string;
  retryAfterSeconds?: number;
  details?: ServiceErrorDetail[];
}

export type Result<T, E = ServiceError> = { ok: true; value: T } | { ok: false; error: E };

/**
 * Strictly allowlisted telemetry fields for service logs (no PII, titles, or content).
 */
export interface ServiceLogFields {
  correlationId: string;
  cloudId: string;
  service: 'change-impact';
  operation:
    | 'createChange'
    | 'listChanges'
    | 'getChange'
    | 'markChangeOrphaned'
    | 'startScan'
    | 'processScanBatch'
    | 'getScanStatus'
    | 'listImpactArtifacts'
    | 'addManualArtifact'
    | 'updateArtifactDisposition'
    | 'recheckArtifactReadability'
    | 'checkChangeDrift';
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

export interface ConfigRuleSnapshot {
  projectIds: string[];
  changeIssueTypeId: string;
}

export interface ConfigRulePort {
  getRules(cloudId: string): Promise<ConfigRuleSnapshot | null>;
}

/**
 * A readability snapshot carried by a discovery source that is itself the
 * authoritative store for the record (registry records, FEAT-009/FEAT-010).
 * External artifacts omit it and are probed through `ReadabilityProbePort`.
 */
export interface PreclassifiedCandidate {
  accessStatus: AccessStatus;
  accessStatusCheckedAt: string;
  accessStatusContext: AccessStatusContext;
  title?: string;
  ownerId?: string;
}

export interface DiscoveredCandidate {
  artifactType: ArtifactType;
  artifactRef: string;
  relationships: ArtifactRelationship[];
  source: ArtifactSource;
  /** Optional owner account ID resolved from Teamwork Graph (applied only when readable). */
  graphOwnerId?: string;
  preclassified?: PreclassifiedCandidate;
}

/**
 * Registry-backed discovery for FEAT-009/FEAT-010: a change linked to a part
 * proposes that part's active suppliers and certifications as artifacts.
 */
export interface RegistryDiscoveryResult {
  candidates: DiscoveredCandidate[];
  missingSupplier: boolean;
  missingCertification: boolean;
}

export interface RegistryDiscoveryPort {
  discoverForPart(
    ctx: { cloudId: string; correlationId: string },
    params: { changeId: string; partId: string; implementationDate?: string },
  ): Promise<RegistryDiscoveryResult>;
}

export type DriftReason = 'content' | 'revision' | 'owner' | 'certification' | 'deleted';

export interface DriftProbeInput {
  cloudId: string;
  artifactType: ArtifactType;
  artifactRef: string;
  relationships: readonly ArtifactRelationship[];
  correlationId: string;
}

export interface DriftProbeOutput {
  exists: boolean;
  /** Last external modification time in UTC, when the source exposes one. */
  lastModifiedAt?: string;
  /** Monotonic revision/content version, when the source exposes one. */
  contentRevision?: string;
  ownerId?: string;
  /** Effective certification state for a certification record. */
  certificationStatus?: string;
}

/**
 * Reads the current external state of one artifact so `checkChangeDrift` can
 * compare it with the snapshot stored at the last assessment (FEAT-011).
 */
export interface DriftProbePort {
  probe(input: DriftProbeInput): Promise<DriftProbeOutput>;
}

export interface DriftFinding {
  artifactId: string;
  artifactRef: string;
  artifactType: ArtifactType;
  reasons: DriftReason[];
}

export interface DriftCheckResult {
  changeId: string;
  checkedCount: number;
  changedCount: number;
  stale: boolean;
  coverageStatus: CoverageStatus;
  findings: DriftFinding[];
}

export interface GraphDiscoveryResult {
  candidates: DiscoveredCandidate[];
  partial: boolean;
  missingScopes: string[];
  errorReason?: string;
}

export interface ChangeDiscoveryPort {
  discoverDirectLinks(
    ctx: { correlationId: string },
    params: { changeId: string; jiraIssueKey: string; partId?: string },
  ): Promise<DiscoveredCandidate[]>;
  discoverGraphLinks(
    ctx: { correlationId: string; cloudId?: string },
    params: { changeId: string; jiraIssueKey: string },
  ): Promise<GraphDiscoveryResult>;
}

export interface ReadabilityProbeOutput {
  accessStatus: AccessStatus;
  accessStatusCheckedAt: string;
  accessStatusSource: AccessStatusSource;
  accessStatusContext: AccessStatusContext;
  title?: string;
  ownerId?: string;
}

export interface ReadabilityProbePort {
  probe(input: {
    artifactType: ArtifactType;
    artifactRef: string;
    relationships: ArtifactRelationship[];
    source: AccessStatusSource;
    correlationId: string;
  }): Promise<ReadabilityProbeOutput>;
}

export type ScanStage = 'discovering' | 'probing' | 'computing';

export type ScanStepKey = 'direct' | 'graph' | 'registry' | 'probing';
export type ScanStepStatus = 'pending' | 'running' | 'completed' | 'warning' | 'skipped';

export interface ScanStepProgress {
  key: ScanStepKey;
  label: string;
  status: ScanStepStatus;
  detail?: string;
  count?: number;
}

export interface ScanProgressState {
  runId: string;
  changeId: string;
  scannerVersion: string;
  mode?: ScanMode;
  stage?: ScanStage;
  cursor: number;
  totalCandidates: number;
  discoveredCount: number;
  partialReasons: string[];
  candidates: DiscoveredCandidate[];
  /** Every discovered `(type, ref)` key for this run, used to mark removals on re-scan. */
  discoveredKeys?: string[];
  registryFindings?: { missingSupplier: boolean; missingCertification: boolean };
  steps?: ScanStepProgress[];
  prefetchedDirectCandidates?: DiscoveredCandidate[];
  prefetchedGraphResult?: GraphDiscoveryResult;
  prefetchedProbes?: Record<string, ReadabilityProbeOutput>;
  leaseOwner: string;
  leaseExpiresAt: string;
  updatedAt: string;
  startedAt?: string;
  etaSeconds?: number | null;
}

export interface ScanProgressStorePort {
  get(key: string): Promise<ScanProgressState | null>;
  set(key: string, value: ScanProgressState, ttlSeconds?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RateLimitStorePort {
  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitDecision>;
}

export interface ScanBatchEventPayload {
  cloudId: string;
  accountId: string;
  correlationId: string;
  changeId: string;
  runId: string;
  cursor: number;
  scannerVersion: string;
  mode?: ScanMode;
}

export interface AsyncScanDispatcherPort {
  enqueueScanBatch(payload: ScanBatchEventPayload): Promise<void>;
}

/**
 * FEAT-012: event-time notification emitted when a scan finishes. The Change
 * Impact Service owns detection of completion; the Notification Service owns
 * channel preference, deduplication, and access-loss suppression.
 */
export interface ChangeImpactNotificationPort {
  scanCompleted(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
    ownerId: string;
  }): Promise<void>;
}

export interface ChangeListResult {
  items: ChangeRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface ImpactArtifactListResult {
  items: ImpactArtifact[];
  total: number;
  limit: number;
  offset: number;
}

export interface ScanStatusResult {
  run: CoverageRun;
  progress?: {
    cursor: number;
    totalCandidates: number;
    discoveredCount: number;
    partialReasons: string[];
    stage?: ScanStage;
    etaSeconds?: number | null;
    steps?: ScanStepProgress[];
  };
}

export interface StartScanResult {
  run: CoverageRun;
  replayed: boolean;
  mode?: ScanMode;
}

export interface ChangeImpactServiceDependencies {
  db: SqlDatabase;
  configRules: ConfigRulePort;
  discovery: ChangeDiscoveryPort;
  readability: ReadabilityProbePort;
  scanProgress: ScanProgressStorePort;
  rateLimiter: RateLimitStorePort;
  asyncDispatcher: AsyncScanDispatcherPort;
  /** Optional FEAT-009/FEAT-010 registry discovery; absent means no registry links. */
  registryDiscovery?: RegistryDiscoveryPort;
  /** Optional FEAT-011 drift probe; `checkChangeDrift` fails typed when absent. */
  driftProbe?: DriftProbePort;
  /** Optional FEAT-012 event-time notifications; absent means no push on completion. */
  notifications?: ChangeImpactNotificationPort;
  /** architecture.md Product Events: server-fact emission for changes and scans. */
  analytics?: ProductEventEmitter;
  logger?: ServiceLogger;
  now?: () => string;
  generateId?: () => string;
  rateLimitConfig?: {
    perUserLimit?: number;
    perSiteLimit?: number;
    windowSeconds?: number;
  };
}

export interface ChangeImpactService {
  createChange(input: unknown): Promise<Result<ChangeRecord>>;
  listChanges(input: unknown): Promise<Result<ChangeListResult>>;
  getChange(input: unknown): Promise<Result<ChangeRecord>>;
  updateChange(input: unknown): Promise<Result<ChangeRecord>>;
  markChangeOrphaned(input: unknown): Promise<Result<ChangeRecord>>;
  startScan(input: unknown): Promise<Result<StartScanResult>>;
  processScanBatch(input: unknown): Promise<Result<CoverageRun>>;
  getScanStatus(input: unknown): Promise<Result<ScanStatusResult>>;
  listImpactArtifacts(input: unknown): Promise<Result<ImpactArtifactListResult>>;
  addManualArtifact(input: unknown): Promise<Result<ImpactArtifact>>;
  updateArtifactDisposition(input: unknown): Promise<Result<ImpactArtifact>>;
  recheckArtifactReadability(input: unknown): Promise<Result<ImpactArtifact>>;
  removeArtifact(input: unknown): Promise<Result<{ deleted: boolean; artifactId: string }>>;
  deleteChange(input: unknown): Promise<Result<{ deleted: boolean; changeId: string }>>;
  checkChangeDrift(input: unknown): Promise<Result<DriftCheckResult>>;
}
