import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { Settings } from './Settings';
import type { SettingsApiClient } from '../../api/client';
import type { AppConfig, SettingsLoadResult, SettingsMetadata } from '../../api/schemas';

const BASE_METADATA: SettingsMetadata = {
  isAdmin: true,
  requestedScopes: ['read:jira-work', 'write:jira-work', 'read:confluence-content.all'],
  availableProjects: [
    { id: 'proj-1', key: 'ENG', name: 'Engineering Changes' },
    { id: 'proj-2', key: 'MFG', name: 'Manufacturing' },
  ],
  availableIssueTypes: [
    { id: 'it-change', name: 'Engineering Change' },
    { id: 'it-part', name: 'Part' },
    { id: 'it-supplier', name: 'Supplier' },
    { id: 'it-cert', name: 'Certification' },
  ],
  availableRecipients: [
    { accountId: 'acc-1', displayName: 'Aisha Khan' },
    { accountId: 'acc-2', displayName: 'Marcus Chen' },
  ],
  integrationsAvailability: {
    agentAvailable: true,
    mcpAvailable: true,
  },
};

const SAVED_CONFIG: AppConfig = {
  id: 'default',
  projectIds: ['proj-1'],
  changeIssueTypeId: 'it-change',
  partIssueTypeId: 'it-part',
  supplierIssueTypeId: 'it-supplier',
  certificationIssueTypeId: 'it-cert',
  coverageThreshold: 80,
  staleDocumentDays: 90,
  notificationRecipients: ['acc-1'],
  agentEnabled: true,
  mcpEnabled: true,
  analyticsEnabled: true,
  dataRetentionDays: 2555,
  updatedBy: 'acc-1',
  updatedAt: '2026-01-10T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function renderSettings(
  apiClient: SettingsApiClient,
  options?: { onExportJson?: (json: string) => void },
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={['/settings']}>
          <Settings apiClient={apiClient} onExportJson={options?.onExportJson} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('Settings screen (FEAT-008, 06-settings.md, NFR-031)', () => {
  it('renders loading skeleton while fetching configuration', () => {
    const apiClient: SettingsApiClient = {
      getSettings: () => new Promise<SettingsLoadResult>(() => {}),
      saveSettings: vi.fn(),
    };

    renderSettings(apiClient);
    expect(screen.getByLabelText('Loading settings')).toHaveAttribute('aria-busy', 'true');
  });

  it('renders inline error with Retry when initial load fails and recovers on retry', async () => {
    const user = userEvent.setup();
    const getSettings = vi
      .fn<SettingsApiClient['getSettings']>()
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce({ config: SAVED_CONFIG, metadata: BASE_METADATA });

    renderSettings({ getSettings, saveSettings: vi.fn() });

    expect(await screen.findByText('Unable to load settings')).toBeInTheDocument();
    expect(screen.getByText('Network timeout')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText('Coverage threshold (%)')).toHaveValue(80);
  });

  it('renders blocking message when no eligible Jira projects exist', async () => {
    const apiClient: SettingsApiClient = {
      getSettings: async () => ({
        config: null,
        metadata: { ...BASE_METADATA, availableProjects: [] },
      }),
      saveSettings: vi.fn(),
    };

    renderSettings(apiClient);
    expect(await screen.findByText('No eligible Jira projects found')).toBeInTheDocument();
  });

  it('guides first-run setup stepper with data scopes and step validation', async () => {
    const user = userEvent.setup();
    const saveSettings = vi.fn<SettingsApiClient['saveSettings']>().mockResolvedValue(SAVED_CONFIG);

    renderSettings({
      getSettings: async () => ({ config: null, metadata: BASE_METADATA }),
      saveSettings,
    });

    expect(await screen.findByText('Setup required')).toBeInTheDocument();
    expect(screen.getByText('read:jira-work')).toBeInTheDocument();

    // Step 1 validation: missing project
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Select at least one Jira project.')).toBeInTheDocument();

    // Select a project and advance to Step 2
    await user.click(screen.getByLabelText('ENG — Engineering Changes'));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Step 2 validation: missing issue types
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Select a Change issue type.')).toBeInTheDocument();

    // Map all four issue types and advance to Step 3
    await user.click(screen.getByLabelText('Change issue type'));
    await user.click(screen.getByRole('option', { name: 'Engineering Change' }));
    await user.click(screen.getByLabelText('Part issue type'));
    await user.click(screen.getByRole('option', { name: 'Part' }));
    await user.click(screen.getByLabelText('Supplier issue type'));
    await user.click(screen.getByRole('option', { name: 'Supplier' }));
    await user.click(screen.getByLabelText('Certification issue type'));
    await user.click(screen.getByRole('option', { name: 'Certification' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Save on Step 3
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Configuration saved.')).toBeInTheDocument();
  });

  it('shows threshold-change banner, validation errors, submitting state, and save error retry', async () => {
    const user = userEvent.setup();
    let resolveSave: ((value: AppConfig) => void) | undefined;
    const saveSettings = vi
      .fn<SettingsApiClient['saveSettings']>()
      .mockRejectedValueOnce(new Error('Storage unavailable'))
      .mockImplementationOnce(
        () =>
          new Promise<AppConfig>((resolve) => {
            resolveSave = resolve;
          }),
      );

    renderSettings({
      getSettings: async () => ({ config: SAVED_CONFIG, metadata: BASE_METADATA }),
      saveSettings,
    });

    const thresholdInput = await screen.findByLabelText('Coverage threshold (%)');

    // Invalid threshold validation
    await user.clear(thresholdInput);
    await user.type(thresholdInput, '150');
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));
    expect(screen.getByText('Coverage threshold must be between 0 and 100.')).toBeInTheDocument();

    // Valid threshold triggers threshold-change banner
    await user.clear(thresholdInput);
    await user.type(thresholdInput, '90');
    expect(screen.getByText('Coverage threshold changed')).toBeInTheDocument();

    // Save failure preserves form state and offers Retry
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));
    expect(await screen.findByText('Failed to save configuration')).toBeInTheDocument();
    expect(thresholdInput).toHaveValue(90);

    // Retry enters submitting state with disabled buttons until server confirms
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();

    resolveSave?.({ ...SAVED_CONFIG, coverageThreshold: 90 });
    expect(await screen.findByText('Configuration saved.')).toBeInTheDocument();
  });

  it('renders read-only view for non-admin users', async () => {
    renderSettings({
      getSettings: async () => ({
        config: SAVED_CONFIG,
        metadata: { ...BASE_METADATA, isAdmin: false },
      }),
      saveSettings: vi.fn(),
    });

    expect(await screen.findByText('Read-only view')).toBeInTheDocument();
    expect(screen.getByLabelText('Coverage threshold (%)')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save configuration' })).toBeDisabled();
  });

  it('detects broken issue type mappings and repairs them', async () => {
    const user = userEvent.setup();
    renderSettings({
      getSettings: async () => ({
        config: { ...SAVED_CONFIG, partIssueTypeId: 'deleted-id' },
        metadata: BASE_METADATA,
      }),
      saveSettings: vi.fn(),
    });

    expect(await screen.findByText('Broken issue type mapping')).toBeInTheDocument();
    expect(screen.getByText('Broken mapping')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Repair mapping' }));
    expect(screen.queryByText('Broken mapping')).not.toBeInTheDocument();
  });

  it('requires confirmation before saving when a configured project is removed', async () => {
    const user = userEvent.setup();
    const saveSettings = vi
      .fn<SettingsApiClient['saveSettings']>()
      .mockResolvedValue({ ...SAVED_CONFIG, projectIds: ['proj-2'] });

    renderSettings({
      getSettings: async () => ({
        config: { ...SAVED_CONFIG, projectIds: ['proj-1', 'proj-2'] },
        metadata: BASE_METADATA,
      }),
      saveSettings,
    });

    const proj1Checkbox = await screen.findByLabelText('ENG — Engineering Changes');
    await user.click(proj1Checkbox);
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));

    expect(screen.getByRole('dialog', { name: 'Remove project from scope' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(1));
  });

  it('disables unavailable integration toggles with explanation and exports JSON without secrets', async () => {
    const user = userEvent.setup();
    const onExportJson = vi.fn();

    renderSettings(
      {
        getSettings: async () => ({
          config: SAVED_CONFIG,
          metadata: {
            ...BASE_METADATA,
            integrationsAvailability: {
              agentAvailable: false,
              agentUnavailableReason: 'Model provider unavailable',
              mcpAvailable: false,
              mcpUnavailableReason: 'MCP module disabled by site admin',
            },
          },
        }),
        saveSettings: vi.fn(),
      },
      { onExportJson },
    );

    const agentToggle = await screen.findByLabelText('Enable Rovo agent and AI drafting');
    expect(agentToggle).toBeDisabled();
    expect(screen.getByText('Model provider unavailable')).toBeInTheDocument();

    const mcpToggle = screen.getByLabelText('Enable read-only MCP tools');
    expect(mcpToggle).toBeDisabled();
    expect(screen.getByText('MCP module disabled by site admin')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Export JSON' }));
    expect(onExportJson).toHaveBeenCalledTimes(1);
    const exported = JSON.parse(onExportJson.mock.calls[0]?.[0] ?? '{}') as Record<string, unknown>;
    expect(exported.coverageThreshold).toBe(80);
    expect(exported).not.toHaveProperty('token');
    expect(exported).not.toHaveProperty('secret');
  });

  it('blocks writes and shows offline banner when offline', async () => {
    renderSettings({
      getSettings: async () => ({ config: SAVED_CONFIG, metadata: BASE_METADATA }),
      saveSettings: vi.fn(),
    });

    await screen.findByLabelText('Coverage threshold (%)');
    fireEvent(window, new Event('offline'));

    expect(await screen.findByText('You are offline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save configuration' })).toBeDisabled();

    // Restore connectivity for the tests that follow: React Query's global
    // onlineManager also listens to window online/offline events and would
    // otherwise keep blocking every fetch for the rest of this file.
    fireEvent(window, new Event('online'));
    expect(await screen.findByRole('button', { name: 'Save configuration' })).toBeEnabled();
  });

  it('wires aria-invalid and aria-describedby to the inline error on every validated field (NFR-031)', async () => {
    const user = userEvent.setup();
    renderSettings({
      getSettings: async () => ({ config: SAVED_CONFIG, metadata: BASE_METADATA }),
      saveSettings: vi.fn(),
    });

    // Coverage threshold: out of range
    const thresholdInput = await screen.findByLabelText('Coverage threshold (%)');
    await user.clear(thresholdInput);
    await user.type(thresholdInput, '150');
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));

    const thresholdError = screen.getByText('Coverage threshold must be between 0 and 100.');
    expect(thresholdInput).toHaveAttribute('aria-invalid', 'true');
    expect(thresholdInput).toHaveAttribute('aria-describedby', thresholdError.id);

    // Stale-document window: out of range
    const staleInput = screen.getByLabelText('Stale-document window (days)');
    await user.clear(staleInput);
    await user.type(staleInput, '400');
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));

    const staleError = screen.getByText('Stale-document window must be between 1 and 365 days.');
    expect(staleInput).toHaveAttribute('aria-invalid', 'true');
    expect(staleInput).toHaveAttribute('aria-describedby', staleError.id);

    // Issue type mapping: cleared mapping
    const changeSelect = screen.getByLabelText('Change issue type');
    await user.click(changeSelect);
    await user.click(screen.getByRole('option', { name: 'Select an issue type…' }));
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));

    const changeError = screen.getByText('Select a Change issue type.');
    expect(changeSelect).toHaveAttribute('aria-invalid', 'true');
    expect(changeSelect).toHaveAttribute('aria-describedby', changeError.id);

    // Projects: empty scope
    await user.click(screen.getByLabelText('ENG — Engineering Changes'));
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));

    const projectError = screen.getByText('Select at least one Jira project.');
    const projectCheckbox = screen.getByLabelText('ENG — Engineering Changes');
    expect(projectCheckbox).toHaveAttribute('aria-invalid', 'true');
    expect(projectCheckbox).toHaveAttribute('aria-describedby', projectError.id);
  });

  it('reads as one dominant form with a primary save action when configured', async () => {
    renderSettings({
      getSettings: async () => ({ config: SAVED_CONFIG, metadata: BASE_METADATA }),
      saveSettings: vi.fn(),
    });

    const form = await screen.findByRole('form', { name: 'ChangeProof configuration' });
    const saveButton = within(form).getByRole('button', { name: 'Save configuration' });
    expect(saveButton).toHaveClass('cp-btn-primary');
    expect(within(form).getAllByRole('heading')).toHaveLength(3);
    // The stepper is a setup-mode component; it must not render once configured
    expect(screen.queryByRole('navigation', { name: 'Setup steps' })).not.toBeInTheDocument();
  });

  it('keeps the setup stepper as the visual focus before configuration exists', async () => {
    renderSettings({
      getSettings: async () => ({ config: null, metadata: BASE_METADATA }),
      saveSettings: vi.fn(),
    });

    const stepper = await screen.findByRole('navigation', { name: 'Setup steps' });
    const steps = within(stepper).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[0]).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('form', { name: 'ChangeProof configuration' })).toBeInTheDocument();
  });
});
