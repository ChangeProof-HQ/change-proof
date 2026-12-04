import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ForgeRuntimeProvider } from '../../bootstrap/forgeContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import type { NotificationApiClient } from './notification-client';
import { NotificationBell } from './NotificationBell';
import type { NotificationItem } from './notification-schemas';

function makeNotification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: 'ntf-1',
    recipientId: 'acc-maya',
    notificationType: 'drift_detected',
    channel: 'in_app',
    changeId: 'chg-1',
    packetId: 'pkt-1',
    deduplicationKey: 'drift:chg-1:pkt-1',
    deliveryStatus: 'delivered',
    attemptCount: 0,
    createdAt: '2026-12-04T10:30:00.000Z',
    updatedAt: '2026-12-04T10:30:00.000Z',
    ...overrides,
  };
}

function makeClient(overrides: Partial<NotificationApiClient> = {}): NotificationApiClient {
  return {
    listNotifications: vi.fn().mockResolvedValue({
      items: [makeNotification()],
      total: 1,
      unreadCount: 1,
      limit: 25,
      offset: 0,
    }),
    markNotificationsRead: vi.fn().mockResolvedValue({ updated: 1 }),
    getNotificationPreference: vi.fn().mockResolvedValue({
      id: 'pref-1',
      userId: 'acc-maya',
      channel: 'in_app',
      createdAt: '2026-12-04T10:00:00.000Z',
      updatedAt: '2026-12-04T10:00:00.000Z',
    }),
    saveNotificationPreference: vi.fn().mockResolvedValue({
      id: 'pref-1',
      userId: 'acc-maya',
      channel: 'both',
      createdAt: '2026-12-04T10:00:00.000Z',
      updatedAt: '2026-12-04T11:00:00.000Z',
    }),
    ...overrides,
  };
}

function renderBell(client: NotificationApiClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ForgeRuntimeProvider
      value={{ siteUrl: 'https://example.atlassian.net', accountId: 'acc-maya' }}
    >
      <QueryClientProvider client={queryClient}>
        <ThemeProvider initialTheme="light">
          <MemoryRouter initialEntries={['/']}>
            <NotificationBell client={client} pollIntervalMs={0} />
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    </ForgeRuntimeProvider>,
  );
}

describe('NotificationBell (FEAT-012)', () => {
  it('shows the unread count and lists the feed with a locale time and reference', async () => {
    const user = userEvent.setup();
    const client = makeClient();
    renderBell(client);

    const trigger = await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);

    expect(screen.getByRole('dialog', { name: 'Notification center' })).toBeInTheDocument();
    expect(screen.getByText('Linked artifact changed')).toBeInTheDocument();
    expect(screen.getByText('1 unread')).toBeInTheDocument();
    const time = document.querySelector('time');
    expect(time).toHaveAttribute('datetime', '2026-12-04T10:30:00.000Z');
    expect(time?.textContent?.length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      '/changes/chg-1/packet',
    );
  });

  it('renders the empty state when the recipient has no notifications', async () => {
    const user = userEvent.setup();
    const client = makeClient({
      listNotifications: vi.fn().mockResolvedValue({
        items: [],
        total: 0,
        unreadCount: 0,
        limit: 25,
        offset: 0,
      }),
    });
    renderBell(client);

    await user.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(screen.getByText('You are all caught up')).toBeInTheDocument();
  });

  it('renders the error state with Retry and recovers', async () => {
    const user = userEvent.setup();
    const listNotifications = vi
      .fn()
      .mockRejectedValueOnce(new Error('Feed unavailable'))
      .mockResolvedValue({
        items: [makeNotification()],
        total: 1,
        unreadCount: 1,
        limit: 25,
        offset: 0,
      });
    renderBell(makeClient({ listNotifications }));

    await user.click(await screen.findByRole('button', { name: 'Notifications' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByText('Notifications are unavailable')).toBeInTheDocument();

    await user.click(retry);
    expect(await screen.findByText('Linked artifact changed')).toBeInTheDocument();
    expect(listNotifications).toHaveBeenCalledTimes(2);
  });

  it('marks an unread notification read through the server and keeps it until confirmed', async () => {
    const user = userEvent.setup();
    let resolveRead: ((value: { updated: number }) => void) | undefined;
    const markNotificationsRead = vi.fn(
      () => new Promise<{ updated: number }>((resolve) => (resolveRead = resolve)),
    );
    renderBell(makeClient({ markNotificationsRead }));

    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    const readButton = screen.getByRole('button', {
      name: 'Mark Linked artifact changed as read',
    });
    await user.click(readButton);

    expect(markNotificationsRead).toHaveBeenCalledWith(
      expect.objectContaining({ notificationIds: ['ntf-1'] }),
    );
    expect(readButton).toBeDisabled();
    expect(readButton).toHaveTextContent('Saving…');

    resolveRead?.({ updated: 1 });
    await waitFor(() => expect(readButton).toBeEnabled());
  });

  it('closes on Escape and restores focus to the bell', async () => {
    const user = userEvent.setup();
    renderBell(makeClient());

    const trigger = await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Notification center' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Notification center' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
