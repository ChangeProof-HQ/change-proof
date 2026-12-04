import { formatDateTime } from '../../lib/format';
import type { SemanticIconName } from '../icons';
import type { StatusBadgeVariant } from '../StatusBadge';
import type { NotificationItem, NotificationType, PreferenceChannel } from './notification-schemas';

interface NotificationTypeMeta {
  label: string;
  body: string;
  tone: StatusBadgeVariant;
  icon: SemanticIconName;
}

/**
 * Human copy for each notification type. The persisted notification carries a type and a
 * reference, not free text, so the client owns the sentence a recipient reads (FEAT-012).
 */
export const NOTIFICATION_TYPE_META: Record<NotificationType, NotificationTypeMeta> = {
  disposition_reminder: {
    label: 'Disposition due soon',
    body: 'An assigned disposition reaches its due date in two days.',
    tone: 'deferred',
    icon: 'clock',
  },
  disposition_overdue: {
    label: 'Disposition overdue',
    body: 'An assigned disposition is three days overdue and has been escalated.',
    tone: 'affected',
    icon: 'warning',
  },
  certification_expiring: {
    label: 'Certification expiring',
    body: 'A certification entered its renewal warning window.',
    tone: 'unavailable',
    icon: 'warning',
  },
  certification_renewed: {
    label: 'Certification renewed',
    body: 'A supplier certification was renewed.',
    tone: 'complete',
    icon: 'disposition',
  },
  approval_request: {
    label: 'Approval requested',
    body: 'A board packet is waiting for your decision.',
    tone: 'deferred',
    icon: 'clock',
  },
  approval_decision: {
    label: 'Approval decision recorded',
    body: 'A board decision was recorded on a packet you follow.',
    tone: 'complete',
    icon: 'disposition',
  },
  drift_detected: {
    label: 'Linked artifact changed',
    body: 'A linked artifact changed after the assessment, so coverage is stale.',
    tone: 'stale',
    icon: 'impact',
  },
  scan_complete: {
    label: 'Impact scan complete',
    body: 'The impact scan finished and refreshed the register.',
    tone: 'unknown',
    icon: 'coverage',
  },
};

export const NOTIFICATION_CHANNEL_OPTIONS: ReadonlyArray<{
  value: PreferenceChannel;
  label: string;
  description: string;
}> = [
  {
    value: 'in_app',
    label: 'In-app only',
    description: 'Reminders appear in the notification bell. No email is sent.',
  },
  {
    value: 'email',
    label: 'Email only',
    description: 'Reminders are emailed to your Atlassian address; the bell stays quiet.',
  },
  {
    value: 'both',
    label: 'In-app and email',
    description: 'Reminders appear in the bell and are emailed to you.',
  },
];

/**
 * Resolves the screen a notification refers to. A packet notification opens the packet,
 * a change notification opens the workspace, and a certification-only notification opens
 * the certification tab of the registry.
 */
export function notificationReferenceHref(notification: NotificationItem): string | null {
  if (notification.changeId && notification.packetId) {
    return `/changes/${encodeURIComponent(notification.changeId)}/packet`;
  }
  if (notification.changeId) {
    return `/changes/${encodeURIComponent(notification.changeId)}`;
  }
  if (notification.certificationId) {
    return '/registry?tab=certifications';
  }
  return null;
}

/**
 * Displays a notification timestamp in the recipient's locale. Timestamps are persisted in
 * UTC and never rendered in the container's fixed zone (FEAT-012).
 */
export function formatNotificationTime(
  iso: string,
  locale = typeof navigator !== 'undefined' ? navigator.language : undefined,
): string {
  return formatDateTime(iso, locale);
}

export function isUnread(notification: NotificationItem): boolean {
  return !notification.readAt;
}

/** TanStack Query key for the recipient's in-app feed. */
export function notificationsFeedQueryKey(recipientId: string | null | undefined) {
  return ['notifications', 'feed', recipientId ?? 'anonymous'] as const;
}
