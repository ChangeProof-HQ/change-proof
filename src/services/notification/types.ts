/**
 * Domain types, port interfaces, and typed results for the Notification Service.
 * Specs: FEAT-011, FEAT-012, schema.md (Notification, NotificationPreference),
 *        architecture.md (Notification Service), NFR-011, NFR-017, NFR-024.
 */

import type { ProductEventEmitter } from '../analytics';
import type { SqlDatabase, SqlExecutor, SqlParameter, SqlQueryResult } from '../config';

export type { SqlDatabase, SqlExecutor, SqlParameter, SqlQueryResult };

export type NotificationType =
  | 'disposition_reminder'
  | 'disposition_overdue'
  | 'certification_expiring'
  | 'certification_renewed'
  | 'approval_request'
  | 'approval_decision'
  | 'drift_detected'
  | 'scan_complete';

export type NotificationChannel = 'in_app' | 'email';

export type PreferenceChannel = 'email' | 'in_app' | 'both';

export type DeliveryStatus = 'queued' | 'delivered' | 'failed';

export interface NotificationPreference {
  id: string;
  userId: string;
  channel: PreferenceChannel;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationReference {
  changeId?: string;
  artifactId?: string;
  certificationId?: string;
  packetId?: string;
  approvalId?: string;
}

export interface Notification extends NotificationReference {
  id: string;
  recipientId: string;
  notificationType: NotificationType;
  channel: NotificationChannel;
  deduplicationKey: string;
  deliveryStatus: DeliveryStatus;
  attemptCount: number;
  lastAttemptAt?: string;
  nextRetryAt?: string;
  failureReason?: string;
  readAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListNotificationsResult {
  items: Notification[];
  total: number;
  unreadCount: number;
  limit: number;
  offset: number;
}

export interface NotifyEventResult {
  created: Notification[];
  suppressed: number;
  escalatedRecipients: string[];
}

export interface ScheduledNotificationRunResult {
  notificationsCreated: number;
  suppressed: number;
  retriesAttempted: number;
  retriesFailed: number;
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

export interface ServiceLogFields {
  correlationId: string;
  cloudId: string;
  service: 'notification';
  operation:
    | 'getPreference'
    | 'savePreference'
    | 'listNotifications'
    | 'markRead'
    | 'notifyEvent'
    | 'runScheduledChecks'
    | 'retryEmail';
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

/** The fields the Notification Service needs from AppConfig (FEAT-008, FEAT-012). */
export interface NotificationConfig {
  notificationRecipients: string[];
  approvalRoleAssignees: Record<string, string[]>;
}

export interface NotificationConfigPort {
  getNotificationConfig(params: {
    cloudId: string;
    correlationId: string;
  }): Promise<Result<NotificationConfig | null>>;
}

/**
 * Outbound delivery and recipient checks owned by the integration adapter.
 * The service never imports @forge/api or a vendor client (src/services/AGENTS.md).
 */
export interface NotificationDeliveryPort {
  /** Jira account active flag. Inactive recipients escalate (FEAT-012). */
  isUserActive(params: {
    correlationId: string;
    accountId: string;
  }): Promise<'active' | 'inactive' | 'unknown'>;
  /**
   * Scheduled jobs have no user request context, so access is probed as the app
   * before delivery; a recipient without access is suppressed (FEAT-012).
   */
  canAccessChange(params: {
    correlationId: string;
    accountId: string;
    changeKey: string;
  }): Promise<boolean>;
  sendEmail(params: {
    correlationId: string;
    recipientId: string;
    notificationType: NotificationType;
    changeKey?: string;
    subject: string;
    textBody: string;
    htmlBody: string;
  }): Promise<void>;
}

/** Assignment reads used by scheduled checks. */
export interface DueDisposition {
  artifactId: string;
  changeId: string;
  jiraIssueKey: string;
  artifactOwnerId?: string;
  changeOwnerId: string;
  dispositionDueAt: string;
}

export interface ExpiringCertification {
  certificationId: string;
  certificateNumber: string;
  expiresAt: string;
}

export interface IssuedPacket {
  packetId: string;
  changeId: string;
  jiraIssueKey: string;
  requiredRoles: string[];
}

export interface NotificationAssignmentPort {
  listDueDispositions(params: {
    cloudId: string;
    fromIso: string;
    toIso: string;
  }): Promise<DueDisposition[]>;
  listOverdueDispositions(params: {
    cloudId: string;
    beforeIso: string;
  }): Promise<DueDisposition[]>;
  listExpiringCertifications(params: {
    cloudId: string;
    fromDate: string;
    toDate: string;
  }): Promise<ExpiringCertification[]>;
  listIssuedPackets(params: { cloudId: string }): Promise<IssuedPacket[]>;
  getChangeContext(params: {
    cloudId: string;
    changeId: string;
  }): Promise<{ jiraIssueKey: string; ownerId: string } | null>;
  /** Resolves the Jira issue used as the email delivery anchor for a notification. */
  getDeliveryIssueKey(params: {
    cloudId: string;
    reference: NotificationReference;
  }): Promise<string | undefined>;
}

export interface NotificationServiceDependencies {
  db: SqlDatabase;
  /** architecture.md Product Events: delivered notifications emit one event. */
  analytics?: ProductEventEmitter;
  configPort: NotificationConfigPort;
  deliveryPort: NotificationDeliveryPort;
  assignments: NotificationAssignmentPort;
  logger?: ServiceLogger;
  now?: () => string;
  generateId?: () => string;
}

export interface NotificationService {
  getPreference(input: unknown): Promise<Result<NotificationPreference>>;
  savePreference(input: unknown): Promise<Result<NotificationPreference>>;
  listNotifications(input: unknown): Promise<Result<ListNotificationsResult>>;
  markRead(input: unknown): Promise<Result<{ updated: number }>>;
  notifyEvent(input: unknown): Promise<Result<NotifyEventResult>>;
  runScheduledChecks(input: unknown): Promise<Result<ScheduledNotificationRunResult>>;
}
