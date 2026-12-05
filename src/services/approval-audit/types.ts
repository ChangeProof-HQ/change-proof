/**
 * Domain types, port interfaces, and typed errors for the Approval and Audit Trail Service.
 * Specs: FEAT-005, schema.md (ApprovalRecord, AuditEvent), architecture.md, NFR-010, NFR-021, NFR-024, NFR-033, NFR-034.
 */

import type { ProductEventEmitter } from '../analytics';
import type {
  AccessStatus,
  AccessStatusContext,
  AccessStatusSource,
  ChangeRecord,
} from '../change-impact';
import type { SqlDatabase, SqlExecutor, SqlParameter, SqlQueryResult } from '../config';
import type { Packet } from '../coverage-packet';

export type {
  AccessStatus,
  AccessStatusContext,
  AccessStatusSource,
  ChangeRecord,
  Packet,
  SqlDatabase,
  SqlExecutor,
  SqlParameter,
  SqlQueryResult,
};

export type ApprovalRole =
  | 'change_owner'
  | 'quality'
  | 'manufacturing'
  | 'engineering'
  | 'manufacturing_engineering'
  | 'supplier_quality'
  | 'document_control'
  | 'plant_operations'
  | 'compliance';

export type ApprovalDecision = 'approved' | 'rejected' | 'abstained';

export interface ApprovalRecord {
  id: string;
  changeId: string;
  packetId?: string;
  approverId: string;
  role: ApprovalRole;
  decision: ApprovalDecision;
  comment?: string;
  decidedAt: string;
  packetVersion: number;
  createdAt: string;
}

export interface ApprovalRecordView extends ApprovalRecord {
  isFormerApprover: boolean;
}

export type AuditAction =
  | 'change_created'
  | 'change_updated'
  | 'scan_started'
  | 'scan_completed'
  | 'scan_failed'
  | 'disposition_set'
  | 'gap_resolved'
  | 'gap_accepted'
  | 'packet_generated'
  | 'packet_issued'
  | 'approval_recorded'
  | 'config_changed'
  | 'export_generated'
  | 'permission_denied'
  | 'model_fallback'
  | 'evaluation_run'
  | 'evaluation_scores_ingested'
  | 'access_status_changed';

export type AuditTargetType =
  | 'change'
  | 'artifact'
  | 'gap'
  | 'packet'
  | 'config'
  | 'certification'
  | 'evaluation';

export interface AuditEvent {
  id: string;
  changeId?: string;
  actorId: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  beforeValue?: string;
  afterValue?: string;
  reason?: string;
  correlationId: string;
  occurredAt: string;
}

export interface AuditEventView extends AuditEvent {
  redacted: boolean;
}

export type ServiceErrorCode =
  | 'VALIDATION_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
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

export interface ServiceLogFields {
  correlationId: string;
  cloudId: string;
  service: 'approval-audit';
  operation:
    | 'recordApproval'
    | 'listApprovals'
    | 'attemptEditApproval'
    | 'attemptDeleteApproval'
    | 'appendAuditEvent'
    | 'recordAccessStatusTransition'
    | 'listAuditEvents'
    | 'exportAuditCsv';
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

export interface RecordApprovalInput {
  cloudId: string;
  actorId: string;
  correlationId: string;
  changeId: string;
  packetId?: string;
  packetVersion?: number;
  role: ApprovalRole;
  decision: ApprovalDecision;
  comment?: string;
}

export interface RecordApprovalResult {
  approval: ApprovalRecord;
  deduplicated: boolean;
  changeStatusUpdated: boolean;
  auditEventId: string | null;
}

export interface ListApprovalsInput {
  cloudId: string;
  correlationId: string;
  changeId: string;
  packetId?: string;
  packetVersion?: number;
}

export interface ListApprovalsResult {
  items: ApprovalRecordView[];
  total: number;
}

export interface MutateApprovalAttemptInput {
  cloudId: string;
  actorId: string;
  correlationId: string;
  approvalId: string;
  reason?: string;
}

export interface AppendAuditEventInput {
  cloudId: string;
  actorId: string;
  correlationId: string;
  changeId?: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  beforeValue?: string;
  afterValue?: string;
  reason?: string;
  occurredAt?: string;
}

export interface RecordAccessStatusTransitionInput {
  cloudId: string;
  actorId: string;
  correlationId: string;
  changeId: string;
  artifactId: string;
  artifactRef: string;
  previousAccessStatus: AccessStatus;
  newAccessStatus: AccessStatus;
  source: AccessStatusSource;
  context: AccessStatusContext;
}

export interface ListAuditEventsInput {
  cloudId: string;
  correlationId: string;
  changeId?: string;
  actorId?: string;
  action?: AuditAction;
  targetType?: AuditTargetType;
  targetId?: string;
  fromOccurredAt?: string;
  toOccurredAt?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ListAuditEventsResult {
  items: AuditEventView[];
  total: number;
  limit: number;
  offset: number;
}

export interface ExportAuditCsvInput {
  cloudId: string;
  actorId: string;
  correlationId: string;
  changeId?: string;
  actorFilter?: string;
  action?: AuditAction;
  targetType?: AuditTargetType;
  targetId?: string;
  fromOccurredAt?: string;
  toOccurredAt?: string;
  search?: string;
}

export interface ExportAuditCsvResult {
  csv: string;
  filename: string;
  rowCount: number;
  auditEventId: string;
}

export interface AuditRetentionStatus {
  status: 'retained' | 'legal_hold' | 'eligible_for_archive';
  deletable: false;
  legalHold: boolean;
  retainUntil: string;
}

/**
 * Port for reading/updating ChangeRecord and reading Packet without importing other service repositories.
 */
export interface ApprovalChangePacketPort {
  getChange(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
  }): Promise<Result<ChangeRecord>>;
  getPacket?(params: {
    cloudId: string;
    correlationId: string;
    packetId: string;
  }): Promise<Result<Packet>>;
  listPackets?(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
  }): Promise<Result<Packet[]>>;
  returnChangeToInReview?(
    tx: SqlExecutor,
    params: {
      cloudId: string;
      changeId: string;
      updatedAt: string;
    },
  ): Promise<void>;
}

/**
 * Optional port to check whether a recorded approver still has active project access.
 * Former approvers always remain on the approval record (FEAT-005).
 */
export interface ApproverMembershipPort {
  isProjectMember(params: {
    cloudId: string;
    correlationId: string;
    projectId: string;
    accountId: string;
  }): Promise<boolean>;
}

/**
 * Optional port to check whether an artifact is restricted/unreadable for the viewing user (Screen 5).
 */
export interface AuditArtifactVisibilityPort {
  getUnreadableArtifactIds(params: {
    cloudId: string;
    correlationId: string;
    changeId?: string;
  }): Promise<ReadonlySet<string>>;
}

/**
 * FEAT-012: event-time notification when an approval decision is recorded.
 * Recipient resolution, channel preference, deduplication, and access-loss
 * suppression stay with the Notification Service.
 */
export interface ApprovalNotificationPort {
  approvalDecisionRecorded(params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
    approvalId: string;
    packetId?: string;
  }): Promise<void>;
}

export interface ApprovalAuditServiceDependencies {
  db: SqlDatabase;
  /** architecture.md Product Events: approval decisions emit one product event. */
  analytics?: ProductEventEmitter;
  changePacketPort?: ApprovalChangePacketPort;
  membershipPort?: ApproverMembershipPort;
  artifactVisibilityPort?: AuditArtifactVisibilityPort;
  notifications?: ApprovalNotificationPort;
  logger?: ServiceLogger;
  now?: () => string;
  generateId?: () => string;
}

export interface ApprovalAuditService {
  recordApproval(input: unknown): Promise<Result<RecordApprovalResult>>;
  listApprovals(input: unknown): Promise<Result<ListApprovalsResult>>;
  attemptEditApproval(input: unknown): Promise<Result<never>>;
  attemptDeleteApproval(input: unknown): Promise<Result<never>>;
  appendAuditEvent(input: unknown, tx?: SqlExecutor): Promise<Result<AuditEvent>>;
  recordAccessStatusTransition(
    input: unknown,
    tx?: SqlExecutor,
  ): Promise<Result<AuditEvent | null>>;
  listAuditEvents(input: unknown): Promise<Result<ListAuditEventsResult>>;
  exportAuditCsv(input: unknown): Promise<Result<ExportAuditCsvResult>>;
}
