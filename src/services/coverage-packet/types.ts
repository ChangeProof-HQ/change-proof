/**
 * Domain types, port interfaces, and typed errors for the Coverage and Packet Service.
 * Specs: FEAT-003, FEAT-004, schema.md (CoverageGap, CoverageRun, ImpactArtifact, AppConfig, Packet),
 *        architecture.md, NFR-006, NFR-007, NFR-024, NFR-034.
 */

import type { ProductEventEmitter } from '../analytics';
import type {
  AccessStatus,
  ArtifactDisposition,
  ArtifactRelationship,
  ArtifactType,
  ChangeDisposition,
  ChangeRecord,
  ChangeStatus,
  ChangeType,
  CoverageRun,
  CoverageRunStatus,
  CoverageStatus,
  ImpactArtifact,
  RiskLevel,
} from '../change-impact';
import type { AppConfig } from '../config';
import type { DocumentStatus } from '../registry';

export type {
  AccessStatus,
  AppConfig,
  ArtifactDisposition,
  ArtifactRelationship,
  ArtifactType,
  ChangeDisposition,
  ChangeRecord,
  ChangeStatus,
  ChangeType,
  CoverageRun,
  CoverageRunStatus,
  CoverageStatus,
  ImpactArtifact,
  RiskLevel,
};

export type CoverageGapType =
  | 'unlinked_artifact'
  | 'missing_owner'
  | 'missing_evidence'
  | 'expiring_certification'
  | 'incorrect_certificate'
  | 'stale_document'
  | 'orphan_page'
  | 'ambiguous_link'
  | 'missing_disposition'
  | 'missing_part'
  | 'missing_supplier'
  | 'unreadable_artifact';

export type CoverageGapSeverity = 'low' | 'medium' | 'high' | 'critical';

export type CoverageGapStatus = 'open' | 'resolved' | 'accepted';

export type GapResolutionAction = 'resolve' | 'accept';

export interface CoverageGap {
  id: string;
  runId: string;
  changeId: string;
  gapType: CoverageGapType;
  artifactRef?: string;
  description: string;
  severity: CoverageGapSeverity;
  status: CoverageGapStatus;
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNote?: string;
  createdAt: string;
}

export interface DetectedGapSpec {
  gapType: CoverageGapType;
  artifactRef?: string;
  description: string;
  severity: CoverageGapSeverity;
}

export interface CertificationExpiryRecord {
  artifactRef: string;
  expiresAt: string;
  effectiveStatus?: string;
  verifiedAt?: string;
  /** FEAT-010: a persisted Incorrect document flag raises an incorrect_certificate gap. */
  documentStatus?: DocumentStatus;
  supplierId?: string;
  partId?: string;
}

/**
 * FEAT-009/FEAT-010: registry-backed coverage inputs for the linked part.
 * `null` means the part is not in the registry, which is itself a missing-part gap.
 */
export interface RegistryCoverageSnapshot {
  missingSupplier: boolean;
  certifications: CertificationExpiryRecord[];
}

export interface GapDetectionInput {
  change: ChangeRecord;
  artifacts: readonly ImpactArtifact[];
  config: Pick<AppConfig, 'coverageThreshold' | 'staleDocumentDays'>;
  referenceTime: string;
  latestRunPartialReasons?: readonly string[];
  certificationExpiries?: readonly CertificationExpiryRecord[];
  registryCoverage?: Pick<RegistryCoverageSnapshot, 'missingSupplier'>;
}

export interface CoverageCalculationInput {
  change: ChangeRecord;
  artifacts: readonly ImpactArtifact[];
  gaps: readonly CoverageGap[];
  coverageThreshold: number;
  latestRunStatus?: CoverageRunStatus;
}

export interface CoverageSummary {
  changeId: string;
  artifactCount: number;
  readableCount: number;
  coveredCount: number;
  undispositionedCount: number;
  unreadableCount: number;
  affectedCount: number;
  notAffectedCount: number;
  coveragePercent: number;
  coverageThreshold: number;
  meetsThreshold: boolean;
  openGapCount: number;
  totalGapCount: number;
  isComplete: boolean;
  coverageStatus: CoverageStatus;
  packetBlocked: boolean;
  allNotAffectedWarning: boolean;
  certificateExpiryEvaluation: 'evaluated' | 'not_evaluated';
  isPartialCoverage: boolean;
  gaps: CoverageGap[];
  statementLines: string[];
}

export interface CoverageCalculationRunResult {
  runId: string;
  summary: CoverageSummary;
}

export interface CoverageGapListResult {
  items: CoverageGap[];
  total: number;
  limit: number;
  offset: number;
}

export interface ResolveCoverageGapResult {
  gap: CoverageGap;
  summary: CoverageSummary;
}

export type PacketStatus = 'draft' | 'issued' | 'superseded';

export interface PacketRequiredRole {
  role: string;
  required: boolean;
  assigneeId?: string;
}

export interface Packet {
  id: string;
  changeId: string;
  version: number;
  confluencePageId?: string;
  coverageRunId: string;
  status: PacketStatus;
  generatedBy: string;
  generatedAt: string;
  summary: string;
  requiredRoles?: PacketRequiredRole[];
  approvalDueAt?: string;
  createdAt: string;
}

export interface PacketPartSummary {
  id: string;
  partNumber: string;
  name: string;
  status: 'present' | 'missing' | 'not_applicable';
}

export interface PacketArtifactItem {
  id: string;
  artifactType: ArtifactType;
  artifactRef: string;
  title?: string;
  relationships: ArtifactRelationship[];
  accessStatus: AccessStatus;
  disposition: ArtifactDisposition;
  severity: RiskLevel;
  ownerId?: string;
  requiredAction?: string;
  evidenceUrl?: string;
}

export interface PacketEvidenceLink {
  artifactId: string;
  artifactRef: string;
  url: string;
  label: string;
}

export interface PacketUnreadableArtifact {
  id: string;
  artifactType: ArtifactType;
  artifactRef: string;
  accessStatus: AccessStatus;
  reason: string;
}

export interface PacketCoverageStatement {
  headline: string;
  checkedSummary: string;
  notCheckedSummary: string;
  unreadableSummary: string;
  unreadableArtifacts: PacketUnreadableArtifact[];
  gaps: CoverageGap[];
  lines: string[];
}

export type PacketConfluenceStatus = 'not_configured' | 'published' | 'queued';

export interface PacketChangeSummary {
  id: string;
  jiraIssueKey: string;
  title: string;
  changeType: ChangeType;
  riskLevel: RiskLevel;
  disposition: ChangeDisposition;
  status: ChangeStatus;
  ownerId: string;
  implementationDate: string;
}

export interface PacketDocument {
  packet: Packet;
  change: PacketChangeSummary;
  part: PacketPartSummary;
  coverageSummary: CoverageSummary;
  coverageStatement: PacketCoverageStatement;
  isConditional: boolean;
  conditionalReasons: string[];
  isRetrospective: boolean;
  retrospectiveWarning?: string;
  isSuperseded: boolean;
  supersededReasons: string[];
  /** FEAT-011: the underlying assessment is stale (a linked artifact drifted). */
  isStale: boolean;
  staleReasons: string[];
  artifactSummary: PacketArtifactItem[];
  totalArtifactCount: number;
  registerTruncated: boolean;
  registerCsv?: string;
  evidenceLinks: PacketEvidenceLink[];
  confluenceStatus: PacketConfluenceStatus;
}

export interface PacketPdfExportResult {
  packetId: string;
  version: number;
  fileName: string;
  mimeType: 'application/pdf';
  contentBase64: string;
  byteLength: number;
  linkCount: number;
  registerCsv?: string;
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
  service: 'coverage-packet';
  operation:
    | 'calculateCoverageForChange'
    | 'getCoverageSummary'
    | 'listCoverageGaps'
    | 'resolveCoverageGap'
    | 'generatePacket'
    | 'getPacket'
    | 'listPackets'
    | 'issuePacket'
    | 'exportPacketPdf';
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

export interface ChangeCoverageReadPort {
  getChange(params: {
    cloudId: string;
    correlationId?: string;
    changeId: string;
  }): Promise<Result<ChangeRecord>>;
  listAllArtifacts(params: {
    cloudId: string;
    correlationId?: string;
    changeId: string;
  }): Promise<Result<ImpactArtifact[]>>;
  getLatestRunStatus(params: {
    cloudId: string;
    correlationId?: string;
    changeId: string;
  }): Promise<
    Result<{ runId: string; status: CoverageRunStatus; partialReasons: string[] } | null>
  >;
}

export interface CoverageConfigPort {
  getThresholds(params: {
    cloudId: string;
    correlationId?: string;
  }): Promise<Result<Pick<AppConfig, 'coverageThreshold' | 'staleDocumentDays'>>>;
  getApprovalPolicy?(params: {
    cloudId: string;
    correlationId?: string;
  }): Promise<Result<AppConfig['approvalPolicy']>>;
}

export interface CertificationExpiryPort {
  listExpiriesForArtifacts(params: {
    cloudId: string;
    artifactRefs: readonly string[];
  }): Promise<CertificationExpiryRecord[]>;
}

export interface RegistryCoveragePort {
  getPartCoverage(params: {
    cloudId: string;
    correlationId?: string;
    partId: string;
  }): Promise<Result<RegistryCoverageSnapshot | null>>;
}

export interface PartReadPort {
  getPart(params: {
    cloudId: string;
    correlationId?: string;
    partId: string;
  }): Promise<Result<{ id: string; partNumber: string; name: string } | null>>;
}

export interface ConfluencePacketPort {
  publishPacketPage(params: {
    cloudId: string;
    correlationId?: string;
    packet: Packet;
    document: PacketDocument;
  }): Promise<Result<{ confluencePageId: string }>>;
}

export interface PacketAuditPort {
  recordPacketEvent(params: {
    cloudId: string;
    correlationId: string;
    actorId: string;
    changeId: string;
    packetId: string;
    action: 'packet_generated' | 'packet_issued' | 'export_generated';
    beforeStatus?: PacketStatus;
    afterStatus?: PacketStatus;
    reason?: string;
  }): Promise<Result<void>>;
}

/**
 * FEAT-012: event-time notification when a packet is issued and needs approval.
 * Recipient resolution, channel preference, deduplication, and access-loss
 * suppression stay with the Notification Service.
 */
export interface PacketNotificationPort {
  approvalRequested(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
    packetId: string;
    recipientIds: string[];
  }): Promise<void>;
}

export interface CoveragePacketServiceDependencies {
  db: SqlDatabase;
  /** architecture.md Product Events: coverage and packet server-fact emission. */
  analytics?: ProductEventEmitter;
  changeReadPort: ChangeCoverageReadPort;
  configPort: CoverageConfigPort;
  certificationExpiryPort?: CertificationExpiryPort;
  registryCoveragePort?: RegistryCoveragePort;
  partReadPort?: PartReadPort;
  confluencePacketPort?: ConfluencePacketPort;
  packetAuditPort?: PacketAuditPort;
  notifications?: PacketNotificationPort;
  logger?: ServiceLogger;
  now?: () => string;
  generateId?: () => string;
}

export interface CoveragePacketService {
  calculateCoverageForChange(input: unknown): Promise<Result<CoverageCalculationRunResult>>;
  getCoverageSummary(input: unknown): Promise<Result<CoverageSummary>>;
  listCoverageGaps(input: unknown): Promise<Result<CoverageGapListResult>>;
  resolveCoverageGap(input: unknown): Promise<Result<ResolveCoverageGapResult>>;
  generatePacket(input: unknown): Promise<Result<PacketDocument>>;
  getPacket(input: unknown): Promise<Result<PacketDocument>>;
  listPackets(input: unknown): Promise<Result<Packet[]>>;
  issuePacket(input: unknown): Promise<Result<PacketDocument>>;
  exportPacketPdf(input: unknown): Promise<Result<PacketPdfExportResult>>;
}
