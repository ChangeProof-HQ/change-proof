import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useForgeRuntimeContext } from '../../bootstrap/forgeContext';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { formatDisplayError } from '../../lib/format';
import { SemanticIcon } from '../icons';
import { StatusBadge } from '../StatusBadge';
import { createBridgeNotificationClient, type NotificationApiClient } from './notification-client';
import {
  formatNotificationTime,
  isUnread,
  NOTIFICATION_TYPE_META,
  notificationReferenceHref,
  notificationsFeedQueryKey,
} from './notification-model';
import type { ListNotificationsResponse, NotificationItem } from './notification-schemas';
import './NotificationBell.css';

export interface NotificationBellProps {
  client?: NotificationApiClient;
  /** Poll cadence for the unread badge; the feed refreshes while the tab is open. */
  pollIntervalMs?: number;
}

/**
 * In-app notification bell and center (FEAT-012, 06-settings.md notification preferences).
 *
 * The bell shows the unread count and opens a focus-trapped panel listing the recipient's
 * in-app notifications. Each notification starts unread and stays unread until the recipient
 * opens it or marks it read; acknowledgements are server-confirmed, never optimistic.
 */
export function NotificationBell({ client, pollIntervalMs = 60_000 }: NotificationBellProps) {
  const { accountId } = useForgeRuntimeContext();
  const queryClient = useQueryClient();
  const apiClient = useMemo(() => client ?? createBridgeNotificationClient(), [client]);
  const [isOpen, setIsOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const panelRef = useFocusTrap<HTMLDivElement>(isOpen);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const feedQuery = useQuery({
    queryKey: notificationsFeedQueryKey(accountId),
    queryFn: () => apiClient.listNotifications({ limit: 25 }),
    enabled: Boolean(accountId),
    retry: false,
    staleTime: 15_000,
    refetchInterval: pollIntervalMs,
    refetchOnWindowFocus: true,
  });

  const markReadMutation = useMutation({
    mutationFn: (notificationIds: string[]) =>
      apiClient.markNotificationsRead({
        notificationIds,
        idempotencyKey: `notif-read-${notificationIds.join('-')}-${Date.now()}`,
      }),
    onSuccess: (result) => {
      setActionError(null);
      setAnnouncement(
        result.updated === 1
          ? '1 notification marked as read.'
          : `${result.updated} notifications marked as read.`,
      );
      void queryClient.invalidateQueries({ queryKey: notificationsFeedQueryKey(accountId) });
    },
    onError: (error) => {
      setActionError(
        formatDisplayError(error, 'Unable to update notifications. The feed is unchanged.'),
      );
    },
  });

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false);
    }
    function handleOffline() {
      setIsOffline(true);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen]);

  const feed: ListNotificationsResponse | undefined = feedQuery.data;
  const unreadCount = feed?.unreadCount ?? 0;
  const isWriteDisabled = isOffline || markReadMutation.isPending;
  const unreadLabel = unreadCount > 99 ? '99+' : String(unreadCount);
  const bellLabel = !accountId
    ? 'Notifications unavailable'
    : unreadCount > 0
      ? `Notifications, ${unreadCount} unread`
      : 'Notifications';

  function handleNotificationOpen(notification: NotificationItem) {
    if (isUnread(notification) && !isOffline) {
      markReadMutation.mutate([notification.id]);
    }
    setIsOpen(false);
  }

  return (
    <div className="cp-notify" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="cp-notify-trigger"
        aria-label={bellLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        title={bellLabel}
        disabled={!accountId}
        onClick={() => {
          setActionError(null);
          setIsOpen((prev) => !prev);
        }}
      >
        <SemanticIcon name="notification" size="md" />
        {unreadCount > 0 ? (
          <span className="cp-notify-count" aria-hidden="true">
            {unreadLabel}
          </span>
        ) : null}
      </button>

      <div className="cp-sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {isOpen ? (
        <div
          ref={panelRef}
          className="cp-notify-panel"
          role="dialog"
          aria-modal="true"
          aria-label="Notification center"
        >
          <div className="cp-notify-header">
            <div>
              <h2 className="cp-notify-title">Notifications</h2>
              <p className="cp-notify-subtitle">
                {unreadCount > 0 ? `${unreadCount} unread` : 'Everything here has been read'}
              </p>
            </div>
            <div className="cp-notify-header-actions">
              {unreadCount > 0 ? (
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost cp-notify-mark-all"
                  disabled={isWriteDisabled || !feed}
                  onClick={() =>
                    markReadMutation.mutate(
                      (feed?.items ?? []).filter(isUnread).map((item) => item.id),
                    )
                  }
                >
                  Mark all read
                </button>
              ) : null}
              <button
                type="button"
                className="cp-notify-close"
                aria-label="Close notifications"
                onClick={() => {
                  setIsOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <SemanticIcon name="close" size="sm" />
              </button>
            </div>
          </div>

          {isOffline ? (
            <p className="cp-notify-offline" role="status">
              You are offline. Read receipts resume when connectivity returns.
            </p>
          ) : null}

          {actionError ? (
            <div className="cp-notify-error" role="alert">
              <p>{actionError}</p>
              <button
                type="button"
                className="cp-btn cp-btn-secondary"
                disabled={isWriteDisabled}
                onClick={() => {
                  const ids = (feed?.items ?? []).filter(isUnread).map((item) => item.id);
                  if (ids.length > 0) {
                    markReadMutation.mutate(ids);
                  }
                }}
              >
                Retry
              </button>
            </div>
          ) : null}

          {feedQuery.isPending ? (
            <div className="cp-notify-skeleton" aria-label="Loading notifications" aria-busy="true">
              <span className="cp-notify-skeleton-line" />
              <span className="cp-notify-skeleton-line" />
              <span className="cp-notify-skeleton-line" />
            </div>
          ) : feedQuery.isError ? (
            <div className="cp-notify-empty" role="alert">
              <p className="cp-notify-empty-title">Notifications are unavailable</p>
              <p className="cp-notify-empty-body">
                {formatDisplayError(
                  feedQuery.error,
                  'The notification feed could not be loaded. Your changes are unaffected.',
                )}
              </p>
              <button
                type="button"
                className="cp-btn cp-btn-secondary"
                onClick={() => void feedQuery.refetch()}
              >
                Retry
              </button>
            </div>
          ) : !feed || feed.items.length === 0 ? (
            <div className="cp-notify-empty">
              <p className="cp-notify-empty-title">You are all caught up</p>
              <p className="cp-notify-empty-body">
                Reminders for dispositions, certifications, and approvals appear here.
              </p>
            </div>
          ) : (
            <ul className="cp-notify-list">
              {feed.items.map((notification) => {
                const meta = NOTIFICATION_TYPE_META[notification.notificationType];
                const unread = isUnread(notification);
                const href = notificationReferenceHref(notification);
                const isMarking =
                  markReadMutation.isPending &&
                  Boolean(markReadMutation.variables?.includes(notification.id));
                return (
                  <li
                    key={notification.id}
                    className={unread ? 'cp-notify-item cp-notify-item--unread' : 'cp-notify-item'}
                    data-notification-type={notification.notificationType}
                  >
                    <span className="cp-notify-item-icon" aria-hidden="true">
                      <SemanticIcon name={meta.icon} size="sm" />
                    </span>
                    <div className="cp-notify-item-body">
                      <div className="cp-notify-item-heading">
                        <p className="cp-notify-item-title">{meta.label}</p>
                        <StatusBadge
                          status={meta.tone}
                          icon={meta.icon}
                          label={unread ? 'Unread' : 'Read'}
                        />
                      </div>
                      <p className="cp-notify-item-text">{meta.body}</p>
                      <div className="cp-notify-item-meta">
                        <time dateTime={notification.createdAt}>
                          {formatNotificationTime(notification.createdAt)}
                        </time>
                        <span className="cp-notify-channel">
                          {notification.channel === 'email' ? 'Email' : 'In app'}
                        </span>
                      </div>
                    </div>
                    <div className="cp-notify-item-actions">
                      {href ? (
                        <Link
                          to={href}
                          className="cp-btn cp-btn-secondary cp-notify-open"
                          onClick={() => handleNotificationOpen(notification)}
                        >
                          Open
                        </Link>
                      ) : null}
                      {unread ? (
                        <button
                          type="button"
                          className="cp-btn cp-btn-ghost cp-notify-read"
                          disabled={isWriteDisabled || isMarking}
                          aria-label={`Mark ${meta.label} as read`}
                          onClick={() => markReadMutation.mutate([notification.id])}
                        >
                          {isMarking ? 'Saving…' : 'Mark read'}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
