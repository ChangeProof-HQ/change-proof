import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDateTime, formatDisplayError } from '../../lib/format';
import {
  createBridgeNotificationClient,
  type NotificationApiClient,
} from '../../components/notifications/notification-client';
import { NOTIFICATION_CHANNEL_OPTIONS } from '../../components/notifications/notification-model';
import type {
  NotificationPreference,
  PreferenceChannel,
} from '../../components/notifications/notification-schemas';
import './NotificationPreferencePanel.css';

export interface NotificationPreferencePanelProps {
  client?: NotificationApiClient;
  accountId?: string | null;
  isOffline?: boolean;
  onAnnounce?: (message: string) => void;
}

function preferenceQueryKey(accountId: string | null | undefined) {
  return ['notificationPreference', accountId ?? 'anonymous'] as const;
}

/**
 * Per-user notification channel preference (FEAT-012). The choice is server-confirmed: the
 * selected radio only moves after the resolver returns the saved preference, and a failure
 * leaves the previous channel visible with an inline Retry.
 */
export function NotificationPreferencePanel({
  client,
  accountId,
  isOffline = false,
  onAnnounce,
}: NotificationPreferencePanelProps) {
  const apiClient = useMemo(() => client ?? createBridgeNotificationClient(), [client]);
  const queryClient = useQueryClient();
  const [saveError, setSaveError] = useState<string | null>(null);
  const [failedChannel, setFailedChannel] = useState<PreferenceChannel | null>(null);

  const preferenceQuery = useQuery({
    queryKey: preferenceQueryKey(accountId),
    queryFn: () => apiClient.getNotificationPreference(),
    enabled: Boolean(accountId),
    retry: false,
    staleTime: 60_000,
  });

  const preference: NotificationPreference | undefined = preferenceQuery.data;

  const saveMutation = useMutation({
    mutationFn: (channel: PreferenceChannel) =>
      apiClient.saveNotificationPreference({
        channel,
        idempotencyKey: `notif-pref-${accountId ?? 'me'}-${channel}-${Date.now()}`,
      }),
    onSuccess: (saved) => {
      setSaveError(null);
      setFailedChannel(null);
      queryClient.setQueryData(preferenceQueryKey(accountId), saved);
      onAnnounce?.(
        saved.channel === 'both'
          ? 'Notification preference saved: in-app and email.'
          : saved.channel === 'email'
            ? 'Notification preference saved: email only.'
            : 'Notification preference saved: in-app only.',
      );
    },
    onError: (error, channel) => {
      setFailedChannel(channel);
      setSaveError(
        formatDisplayError(
          error,
          'Unable to save your notification preference. Your previous choice is unchanged.',
        ),
      );
      onAnnounce?.('Failed to save notification preference.');
    },
  });

  const activeChannel: PreferenceChannel = preference?.channel ?? 'in_app';
  const isSaving = saveMutation.isPending;
  const isDisabled = !accountId || isOffline || isSaving;

  return (
    <div className="cp-notif-pref">
      <div className="cp-notif-pref-heading">
        <p className="cp-settings-label">Your notification channels</p>
        <p className="cp-settings-section-desc">
          Choose how ChangeProof reminds you about dispositions, certifications, and approvals. This
          preference applies only to your account.
        </p>
      </div>

      {!accountId ? (
        <p className="cp-settings-help-text">
          Notification preferences are available once your Atlassian account is connected.
        </p>
      ) : preferenceQuery.isPending ? (
        <div
          className="cp-notif-pref-skeleton"
          aria-label="Loading notification preference"
          aria-busy="true"
        >
          <span className="cp-notif-pref-skeleton-line" />
          <span className="cp-notif-pref-skeleton-line" />
        </div>
      ) : preferenceQuery.isError ? (
        <div className="cp-notif-pref-banner" role="alert">
          <div>
            <p className="cp-settings-banner-title">Unable to load your notification preference</p>
            <p className="cp-notif-pref-banner-text">
              {formatDisplayError(
                preferenceQuery.error,
                'Your saved channel could not be read. Default reminders stay in-app.',
              )}
            </p>
          </div>
          <button
            type="button"
            className="cp-btn cp-btn-secondary"
            onClick={() => void preferenceQuery.refetch()}
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <fieldset className="cp-notif-pref-fieldset" disabled={isDisabled}>
            <legend className="cp-sr-only">Notification channel</legend>
            {NOTIFICATION_CHANNEL_OPTIONS.map((option) => (
              <label key={option.value} className="cp-notif-pref-option">
                <input
                  type="radio"
                  name="notification-channel"
                  value={option.value}
                  checked={activeChannel === option.value}
                  disabled={isDisabled}
                  onChange={() => {
                    setSaveError(null);
                    saveMutation.mutate(option.value);
                  }}
                />
                <span className="cp-notif-pref-option-copy">
                  <span className="cp-notif-pref-option-label">{option.label}</span>
                  <span className="cp-notif-pref-option-desc">{option.description}</span>
                </span>
                {isSaving && saveMutation.variables === option.value ? (
                  <span className="cp-notif-pref-saving" role="status">
                    Saving…
                  </span>
                ) : null}
              </label>
            ))}
          </fieldset>

          <div className="cp-notif-pref-meta">
            <span>
              {isOffline
                ? 'Offline — channel changes are disabled until connectivity returns.'
                : preference
                  ? `Last updated ${formatDateTime(preference.updatedAt)}`
                  : 'Default: in-app only'}
            </span>
          </div>

          {saveError ? (
            <div className="cp-notif-pref-banner cp-notif-pref-banner--error" role="alert">
              <p className="cp-notif-pref-banner-text">{saveError}</p>
              <button
                type="button"
                className="cp-btn cp-btn-secondary"
                disabled={isDisabled || !failedChannel}
                onClick={() => {
                  if (failedChannel) {
                    saveMutation.mutate(failedChannel);
                  }
                }}
              >
                Retry
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
