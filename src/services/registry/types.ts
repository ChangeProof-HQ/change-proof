/**
 * Domain types, port interfaces, and typed errors for the Part, Supplier, and
 * Certification Registry Service.
 * Specs: FEAT-009, FEAT-010, schema.md (PartRecord, SupplierRecord, PartSupplierLink,
 *        CertificationRecord), NFR-004, NFR-020, NFR-024, NFR-033.
 */

import type { ProductEventEmitter } from '../analytics';

export type PartLifecycleStatus = 'active' | 'phase_out' | 'obsolete' | 'prototype';

export type SupplierStatus = 'approved' | 'conditional' | 'suspended' | 'disqualified';

export type SupplierRiskTier = 'low' | 'medium' | 'high';

export type PartSupplierRole = 'primary' | 'secondary' | 'alternate';

export type PartSupplierLinkStatus = 'active' | 'inactive';

export type CertificationType =
  | 'iso_9001'
  | 'iatf_16949'
  | 'as9100'
  | 'iso_13485'
  | 'ul'
  | 'ce'
  | 'rohs'
  | 'reach'
  | 'insurance'
  | 'cybersecurity'
  | 'other';

export type CertificationScope = 'part' | 'supplier' | 'process';

export type CertificationStatus =
  'valid' | 'expiring' | 'expired' | 'revoked' | 'unverified' | 'superseded';

/** Persisted review state of the evidence attached to a certificate (FEAT-010). */
export type DocumentStatus = 'accepted' | 'incorrect';

export type DocumentIssue =
  | 'wrong_supplier'
  | 'wrong_part'
  | 'wrong_facility'
  | 'wrong_certification_type'
  | 'unreadable_evidence'
  | 'other';

/** Watchlist rows add the "missing" state for a supplier that holds no certificate. */
export type WatchlistStatus = CertificationStatus | 'missing';

export type RegistryEntityType = 'part' | 'supplier' | 'certification';

/** Reachability of an optional Jira/Confluence backing item (FEAT-009). */
export type BackingReachability = 'available' | 'missing' | 'restricted' | 'unknown';

export type DuplicateStrategy = 'merge' | 'link' | 'reject';

export type CsvImportStage = 'queued' | 'running' | 'completed' | 'failed';

export interface LinkedSupplierSummary {
  id: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  role: PartSupplierRole;
  status: PartSupplierLinkStatus;
}

export interface LinkedPartSummary {
  id: string;
  partId: string;
  partNumber: string;
  partName: string;
  role: PartSupplierRole;
  status: PartSupplierLinkStatus;
}

export interface PartRecord {
  id: string;
  partNumber: string;
  name: string;
  description?: string;
  lifecycleStatus: PartLifecycleStatus;
  ownerId: string;
  jiraIssueKey?: string;
  confluencePageId?: string;
  linkedSuppliers?: LinkedSupplierSummary[];
  linkedSupplierCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierRecord {
  id: string;
  supplierCode: string;
  name: string;
  status: SupplierStatus;
  riskTier: SupplierRiskTier;
  ownerId: string;
  jiraIssueKey?: string;
  confluencePageId?: string;
  contactName?: string;
  contactEmail?: string;
  linkedParts?: LinkedPartSummary[];
  linkedPartCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PartSupplierLink {
  id: string;
  partId: string;
  supplierId: string;
  role: PartSupplierRole;
  status: PartSupplierLinkStatus;
  approvedAt?: string;
  createdAt: string;
}

export interface CertificationRecord {
  id: string;
  certificationType: CertificationType;
  certificateNumber: string;
  scope: CertificationScope;
  partId?: string;
  supplierId?: string;
  issuedAt: string;
  expiresAt: string;
  status: CertificationStatus;
  /** Persisted document review state; independent of the expiry state (FEAT-010). */
  documentStatus: DocumentStatus;
  documentIssue?: DocumentIssue;
  documentIssueNote?: string;
  documentFlaggedBy?: string;
  documentFlaggedAt?: string;
  evidenceUrl?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LinkedSupplierView extends PartSupplierLink {
  supplierCode: string;
  supplierName: string;
  supplierStatus: SupplierStatus;
  riskTier: SupplierRiskTier;
}

export interface LinkedPartView extends PartSupplierLink {
  partNumber: string;
  partName: string;
  lifecycleStatus: PartLifecycleStatus;
}

export interface OpenChangeView {
  id: string;
  jiraIssueKey: string;
  title: string;
  status: string;
}

export interface CertificationView extends CertificationRecord {
  /** Effective state for today, derived from expiry and verification (FEAT-010). */
  effectiveStatus: CertificationStatus;
  /** True only for a verified certificate inside its validity window that is not flagged. */
  canClearGap: boolean;
  /** Persisted review state of the attached evidence (FEAT-010). */
  documentStatus: DocumentStatus;
  documentIssue?: DocumentIssue;
  documentIssueNote?: string;
  documentFlaggedBy?: string;
  documentFlaggedAt?: string;
  supplierName?: string;
  partNumber?: string;
}

export interface PartDetail {
  part: PartRecord;
  suppliers: LinkedSupplierView[];
  openChanges: OpenChangeView[];
  certifications: CertificationView[];
  missingSupplier: boolean;
  /** Jira/Confluence backing references and their reachability (FEAT-009). */
  backing: BackingView;
}

export interface SupplierDetail {
  supplier: SupplierRecord;
  parts: LinkedPartView[];
  certifications: CertificationView[];
  atRisk: boolean;
  /** Jira/Confluence backing references and their reachability (FEAT-009). */
  backing: BackingView;
}

export interface CertificationDetail {
  certification: CertificationView;
  supplier?: SupplierRecord;
  part?: PartRecord;
  linkedChanges: OpenChangeView[];
}

export interface WatchlistItem {
  status: WatchlistStatus;
  effectiveStatus: CertificationStatus | null;
  documentStatus: DocumentStatus;
  certification?: CertificationView;
  supplierId: string;
  supplierCode?: string;
  supplierName?: string;
  partId?: string;
  partNumber?: string;
  expiresAt?: string;
  daysUntilExpiry?: number;
}

export interface PartListResult {
  items: PartRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface SupplierListResult {
  items: SupplierRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface CertificationListResult {
  items: CertificationView[];
  total: number;
  limit: number;
  offset: number;
}

export interface WatchlistResult {
  items: WatchlistItem[];
  total: number;
}

export interface CsvRowError {
  row: number;
  message: string;
}

export interface CsvImportSummary {
  jobId: string;
  entityType: RegistryEntityType;
  background: boolean;
  stage: CsvImportStage;
  totalRows: number;
  processedRows: number;
  created: number;
  updated: number;
  linked: number;
  rejected: number;
  errors: CsvRowError[];
}

export interface CsvImportRawRow {
  /** 1-based line number in the uploaded file, excluding the header. */
  row: number;
  values: Record<string, string>;
}

export interface CsvImportJobState {
  jobId: string;
  cloudId: string;
  entityType: RegistryEntityType;
  stage: CsvImportStage;
  totalRows: number;
  processedRows: number;
  created: number;
  updated: number;
  linked: number;
  rejected: number;
  errors: CsvRowError[];
  rows: CsvImportRawRow[];
  columnMapping: Record<string, string>;
  duplicateStrategy: DuplicateStrategy;
  startedAt: string;
  updatedAt: string;
  failureMessage?: string;
}

export interface CsvImportBatchPayload {
  cloudId: string;
  accountId: string;
  correlationId: string;
  jobId: string;
  cursor: number;
}

export interface CsvImportJobStorePort {
  get(key: string): Promise<CsvImportJobState | null>;
  set(key: string, value: CsvImportJobState, ttlSeconds?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface AsyncCsvImportDispatcherPort {
  enqueueCsvImportBatch(payload: CsvImportBatchPayload): Promise<void>;
}

/**
 * FEAT-012: event-time notification when a certification is renewed.
 * The port carries only the identifier; the Notification Service owns recipient
 * resolution, channel preference, deduplication, and access-loss suppression.
 */
export interface RegistryNotificationPort {
  certificationRenewed(params: {
    cloudId: string;
    correlationId: string;
    certificationId: string;
  }): Promise<void>;
}

export interface CertificationEditAccessPort {
  /** True when the acting user may edit the certification record (FEAT-010). */
  canEditCertification(params: {
    cloudId: string;
    accountId: string;
    certificationId: string;
  }): Promise<boolean>;
}

export interface BackingReferenceView {
  target: 'jira' | 'confluence';
  reference: string;
  /**
   * Reachability of the backing item as resolved by the integration port. `unknown` means
   * the probe could not classify it; the record and its links remain usable either way.
   */
  reachability: BackingReachability;
}

export interface BackingView {
  references: BackingReferenceView[];
}

export interface BackingLinkPort {
  createBackingLink(input: {
    cloudId: string;
    accountId: string;
    correlationId: string;
    target: 'jira' | 'confluence';
    recordType: 'part' | 'supplier';
    recordId: string;
    displayName: string;
    description?: string;
  }): Promise<{ jiraIssueKey?: string; confluencePageId?: string }>;
  /**
   * Resolves an entered Jira issue key or Confluence page identifier and classifies whether
   * the viewer can reach it (FEAT-009). A missing classification rejects the attachment;
   * restricted or available references are stored as entered.
   */
  resolveBackingReference(input: {
    cloudId: string;
    correlationId: string;
    target: 'jira' | 'confluence';
    reference: string;
  }): Promise<{ reachability: BackingReachability }>;
}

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
 * Strictly allowlisted telemetry fields for service logs (no contact details,
 * certificate numbers, or free text).
 */
export interface ServiceLogFields {
  correlationId: string;
  cloudId: string;
  service: 'registry';
  operation:
    | 'createPart'
    | 'getPart'
    | 'listParts'
    | 'updatePart'
    | 'deletePart'
    | 'linkPartBacking'
    | 'attachPartBacking'
    | 'createSupplier'
    | 'getSupplier'
    | 'listSuppliers'
    | 'updateSupplier'
    | 'deleteSupplier'
    | 'linkSupplierBacking'
    | 'linkSupplier'
    | 'unlinkSupplier'
    | 'createCertification'
    | 'getCertification'
    | 'listCertifications'
    | 'updateCertification'
    | 'deleteCertification'
    | 'renewCertification'
    | 'revokeCertification'
    | 'verifyCertification'
    | 'flagCertificationDocument'
    | 'clearCertificationDocument'
    | 'getWatchlist'
    | 'startCsvImport'
    | 'getCsvImportStatus'
    | 'processCsvImportBatch';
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

export interface RegistryServiceDependencies {
  db: SqlDatabase;
  /** architecture.md Product Events: registry creates, imports, and certification facts. */
  analytics?: ProductEventEmitter;
  logger?: ServiceLogger;
  now?: () => string;
  generateId?: () => string;
  /** Certificates expiring within this many days are reported as Expiring (FEAT-010). */
  certificationWarningWindowDays?: number;
  /** Rows above this count are imported in the background with progress (FEAT-009). */
  backgroundImportThreshold?: number;
  /** Rows processed per background import invocation. */
  importBatchSize?: number;
  backingLinks?: BackingLinkPort;
  certificationAccess?: CertificationEditAccessPort;
  importJobs?: CsvImportJobStorePort;
  asyncDispatcher?: AsyncCsvImportDispatcherPort;
  notifications?: RegistryNotificationPort;
}

export interface RegistryService {
  createPart(input: unknown): Promise<Result<PartRecord>>;
  getPart(input: unknown): Promise<Result<PartDetail>>;
  listParts(input: unknown): Promise<Result<PartListResult>>;
  updatePart(input: unknown): Promise<Result<PartRecord>>;
  deletePart(input: unknown): Promise<Result<{ deleted: boolean; partId: string }>>;
  linkPartBacking(input: unknown): Promise<Result<PartRecord>>;
  attachPartBacking(input: unknown): Promise<Result<PartRecord>>;

  createSupplier(input: unknown): Promise<Result<SupplierRecord>>;
  getSupplier(input: unknown): Promise<Result<SupplierDetail>>;
  listSuppliers(input: unknown): Promise<Result<SupplierListResult>>;
  updateSupplier(input: unknown): Promise<Result<SupplierRecord>>;
  deleteSupplier(input: unknown): Promise<Result<{ deleted: boolean; supplierId: string }>>;
  linkSupplierBacking(input: unknown): Promise<Result<SupplierRecord>>;

  linkSupplier(input: unknown): Promise<Result<PartSupplierLink>>;
  unlinkSupplier(input: unknown): Promise<Result<{ deleted: boolean; linkId: string }>>;

  createCertification(input: unknown): Promise<Result<CertificationRecord>>;
  getCertification(input: unknown): Promise<Result<CertificationDetail>>;
  listCertifications(input: unknown): Promise<Result<CertificationListResult>>;
  updateCertification(input: unknown): Promise<Result<CertificationRecord>>;
  deleteCertification(
    input: unknown,
  ): Promise<Result<{ deleted: boolean; certificationId: string }>>;
  renewCertification(input: unknown): Promise<Result<CertificationRecord>>;
  revokeCertification(input: unknown): Promise<Result<CertificationRecord>>;
  verifyCertification(input: unknown): Promise<Result<CertificationRecord>>;
  flagCertificationDocument(input: unknown): Promise<Result<CertificationRecord>>;
  clearCertificationDocument(input: unknown): Promise<Result<CertificationRecord>>;

  getWatchlist(input: unknown): Promise<Result<WatchlistResult>>;

  startCsvImport(input: unknown): Promise<Result<CsvImportSummary>>;
  getCsvImportStatus(input: unknown): Promise<Result<CsvImportSummary>>;
  processCsvImportBatch(input: unknown): Promise<Result<CsvImportSummary>>;
}
