import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ForgeRuntimeProvider } from '../../bootstrap/forgeContext';
import type { SettingsApiClient } from '../../api/client';
import type { AppConfig, SettingsLoadResult, SettingsMetadata } from '../../api/schemas';
import type { NotificationApiClient } from '../../components/notifications/notification-client';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { Settings } from './Settings';

const METADATA: SettingsMetadata = {
  isAdmin: true,
  requestedScopes: ['read:jira-work'],
  availableProjects: [{ id: 'proj-1', key: 'ENG', name: 'Engineering Changes' }],
  availableIssueTypes: [
    { id: 'it-change', name: 'Engineering Change' },
    { id: 'it-part', name: 'Part' },
    { id: 'it-supplier', name: 'Supplier' },
    { id: 'it-cert', name: 'Certification' },
  ],
  availableRecipients: [],
  integrationsAvailability: { agentAvailable: true, mcpAvailable: true },
};

const CONFIG: AppConfig = {
  id: 'default',
  projectIds: ['proj-1'],
  changeIssueTypeId: 'it-change',
  partIssueTypeId: 'it-part',
  supplierIssueTypeId: 'it-supplier',
  certificationIssueTypeId: 'it-cert',
  coverageThreshold: 80,
  staleDocumentDays: 90,
  notificationRecipients: [],
  agentEnabled: true,
  mcpEnabled: true,
  analyticsEnabled: true,
  dataRetentionDays: 2555,
  updatedBy: 'acc-1',
  updatedAt: '2026-01-10T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function makeNotificationClient(
  overrides: Partial<NotificationApiClient> = {},
): NotificationApiClient {
  return {
    listNotifications: vi.fn().mockResolvedValue({
      items: [],
      total: 0,
      unreadCount: 0,
      limit: 25,
      offset: 0,
    }),
    markNotificationsRead: vi.fn().mockResolvedValue({ updated: 0 }),
    getNotificationPreference: vi.fn().mockResolvedValue({
      id: 'pref-1',
      userId: 'acc-maya',
      channel: 'in_app',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-01T09:00:00.000Z',
    }),
    saveNotificationPreference: vi.fn().mockResolvedValue({
      id: 'pref-1',
      userId: 'acc-maya',
      channel: 'both',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-04T11:30:00.000Z',
    }),
    ...overrides,
  };
}

const settingsClient: SettingsApiClient = {
  getSettings: async (): Promise<SettingsLoadResult> => ({ config: CONFIG, metadata: METADATA }),
  saveSettings: vi.fn(),
};

function renderSettings(
  notificationClient: NotificationApiClient,
  settingsApiClient: SettingsApiClient = settingsClient,
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ForgeRuntimeProvider
      value={{ siteUrl: 'https://example.atlassian.net', accountId: 'acc-maya' }}
    >
      <QueryClientProvider client={queryClient}>
        <ThemeProvider initialTheme="light">
          <MemoryRouter initialEntries={['/settings']}>
            <Settings apiClient={settingsApiClient} notificationClient={notificationClient} />
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    </ForgeRuntimeProvider>,
  );
}

describe('Settings notification channel preference (FEAT-012)', () => {
  it('loads the saved channel, defaults to in-app, and shows a locale-aware update time', async () => {
    renderSettings(makeNotificationClient());

    const inApp = await screen.findByRole('radio', { name: /In-app only/ }, { timeout: 5000 });
    expect(inApp).toBeChecked();
    expect(screen.getByRole('radio', { name: /Email only/ })).not.toBeChecked();
    expect(screen.getByText(/Last updated/)).toBeInTheDocument();
  });

  it('saves a changed channel only after the server confirms it', async () => {
    const user = userEvent.setup();
    let resolveSave:
      | ((value: Awaited<ReturnType<NotificationApiClient['saveNotificationPreference']>>) => void)
      | undefined;
    const saveNotificationPreference = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<NotificationApiClient['saveNotificationPreference']>>>(
          (resolve) => {
            resolveSave = resolve;
          },
        ),
    );
    renderSettings(makeNotificationClient({ saveNotificationPreference }));

    const both = await screen.findByRole('radio', { name: /In-app and email/ }, { timeout: 5000 });
    await user.click(both);

    await waitFor(() =>
      expect(saveNotificationPreference).toHaveBeenCalledWith(
        expect.objectContaining({ channel: 'both' }),
      ),
    );
    // Server-confirmed: the previous value stays until the resolver answers.
    expect(screen.getByRole('radio', { name: /In-app only/ })).toBeChecked();
    expect(screen.getByText('Saving…')).toBeInTheDocument();

    resolveSave?.({
      id: 'pref-1',
      userId: 'acc-maya',
      channel: 'both',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-04T11:30:00.000Z',
    });

    await waitFor(() => expect(both).toBeChecked());
  });

  it('keeps the previous channel and offers Retry when saving fails', async () => {
    const user = userEvent.setup();
    const saveNotificationPreference = vi
      .fn<NotificationApiClient['saveNotificationPreference']>()
      .mockRejectedValueOnce(new Error('Preference service unavailable'))
      .mockResolvedValueOnce({
        id: 'pref-1',
        userId: 'acc-maya',
        channel: 'email',
        createdAt: '2026-12-01T09:00:00.000Z',
        updatedAt: '2026-12-04T11:30:00.000Z',
      });
    renderSettings(makeNotificationClient({ saveNotificationPreference }));

    const email = await screen.findByRole('radio', { name: /Email only/ }, { timeout: 5000 });
    await user.click(email);

    expect(await screen.findByText('Preference service unavailable')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /In-app only/ })).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(email).toBeChecked());
  });
});
