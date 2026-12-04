import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ImpactWorkspace } from './ImpactWorkspace';
import type { ImpactWorkspaceApiClient } from '../../api/client';
import type { ChangeRecord, ListChangesResponse } from '../../api/schemas';

const SAMPLE_CHANGES: ChangeRecord[] = [
  {
    id: 'chg-1',
    jiraIssueKey: 'ENG-101',
    projectId: 'proj-1',
    title: 'Update brake caliper torque specification',
    description: 'Increase torque spec to 45 Nm across assembly drawings.',
    changeType: 'design',
    partId: 'PART-4402',
    reason: 'Field reliability improvement',
    disposition: 'pending',
    status: 'assessing',
    ownerId: 'acc-maya',
    createdBy: 'acc-maya',
    implementationDate: '2026-08-15',
    riskLevel: 'high',
    coveragePercent: 75,
    coverageStatus: 'incomplete',
    lastScanAt: '2026-05-01T10:00:00.000Z',
    createdAt: '2026-05-01T09:00:00.000Z',
    updatedAt: '2026-05-01T10:00:00.000Z',
  },
  {
    id: 'chg-2',
    jiraIssueKey: 'ENG-102',
    projectId: 'proj-1',
    title: 'Qualify secondary sensor supplier',
    description: 'Add secondary vendor qualification report.',
    changeType: 'supplier',
    partId: 'PART-9901',
    reason: 'Supply continuity',
    disposition: 'pending',
    status: 'draft',
    ownerId: 'acc-darius',
    createdBy: 'acc-maya',
    riskLevel: 'low',
    coveragePercent: 100,
    coverageStatus: 'complete',
    createdAt: '2026-05-02T09:00:00.000Z',
    updatedAt: '2026-05-02T09:00:00.000Z',
  },
];

/**
 * Renders the current location so tests can assert that the URL owns filter state
 * (src/ui AGENTS.md Discipline 4): seeded query params drive the view, clearing restores
 * the unfiltered URL.
 */
function UrlProbe() {
  const location = useLocation();
  return <output data-testid="url-probe">{location.pathname + location.search}</output>;
}

function renderImpactWorkspace(
  apiClient: Partial<ImpactWorkspaceApiClient> &
    Pick<ImpactWorkspaceApiClient, 'listChanges' | 'createChange'>,
  initialEntries: string[] = ['/'],
) {
  const fullClient: ImpactWorkspaceApiClient = {
    lookupJiraIssue: vi.fn(async (params) => ({
      id: 'issue-1',
      key: params.jiraIssueKey,
      title: 'Sample Issue Title',
      description: 'Sample description from Jira',
    })),
    ...apiClient,
  };

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route
              path="/"
              element={
                <>
                  <UrlProbe />
                  <ImpactWorkspace apiClient={fullClient} />
                </>
              }
            />
            <Route path="/changes/:issueKey" element={<div>Change Workspace Route Target</div>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('ImpactWorkspace & routing (FEAT-001, FEAT-003, 01-impact-workspace.md, NFR-031)', () => {
  it('wires routes for /, /changes/:issueKey, /settings, and * with Workspace & Settings nav', () => {
    render(<App initialEntries={['/']} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Impact Workspace' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');

    render(<App initialEntries={['/does-not-exist']} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();

    render(<App initialEntries={['/settings']} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    render(<App initialEntries={['/changes/ENG-101']} />);
    expect(screen.getByRole('link', { name: 'Back to Workspace' })).toBeInTheDocument();
  });

  it('renders loading skeleton while fetching changes', () => {
    const apiClient = {
      listChanges: () => new Promise<ListChangesResponse>(() => {}),
      createChange: vi.fn(),
    };

    renderImpactWorkspace(apiClient);
    expect(screen.getByLabelText('Loading impact workspace')).toHaveAttribute('aria-busy', 'true');
  });

  it('renders empty state with empty-workbench illustration when no changes are in scope', async () => {
    const apiClient = {
      listChanges: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
      createChange: vi.fn(),
    };

    renderImpactWorkspace(apiClient);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'No engineering changes in scope' }),
    ).toBeInTheDocument();
    expect(screen.getByAltText(/clean workbench with a single unlinked tag/i)).toBeInTheDocument();
  });

  it('renders error banner with Retry when loading changes fails', async () => {
    const user = userEvent.setup();
    const listChanges = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce({ items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 });

    renderImpactWorkspace({ listChanges, createChange: vi.fn() });

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load changes');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('ENG-101')).toBeInTheDocument();
  });

  it('renders summary cards, change list, URL-owned filters, and Clear filters empty state', async () => {
    const user = userEvent.setup();
    const listChanges = vi.fn().mockImplementation(async (params) => {
      if (params.search === 'NOMATCH') {
        return { items: [], total: 0, limit: 25, offset: 0 };
      }
      return { items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 };
    });

    renderImpactWorkspace({ listChanges, createChange: vi.fn() });

    expect(await screen.findByText('ENG-101')).toBeInTheDocument();
    expect(screen.getByText('Update brake caliper torque specification')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open change' })).not.toBeInTheDocument();

    await user.click(screen.getByText('Update brake caliper torque specification'));
    const openBtn = screen.getByRole('button', { name: 'Open change' });
    expect(openBtn).toBeEnabled();

    const searchInput = screen.getByPlaceholderText(/search by key, title, or part/i);
    fireEvent.change(searchInput, { target: { value: 'NOMATCH' } });

    // The search input debounces the URL write before the filtered query runs. Wait for that
    // causal chain rather than racing the scheduler on a loaded machine (issue 166).
    await waitFor(
      () => {
        expect(listChanges).toHaveBeenCalledWith(expect.objectContaining({ search: 'NOMATCH' }));
      },
      { timeout: 5000 },
    );
    expect(
      await screen.findByRole(
        'heading',
        { level: 2, name: 'No matching changes' },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      expect(screen.getByTestId('url-probe').textContent).toBe('/');
    });
    expect(await screen.findByRole('link', { name: 'ENG-101' })).toBeInTheDocument();
  });

  it('navigates to Change Workspace when Open change is clicked', async () => {
    const user = userEvent.setup();
    renderImpactWorkspace({
      listChanges: vi
        .fn()
        .mockResolvedValue({ items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 }),
      createChange: vi.fn(),
    });

    await user.click(await screen.findByText('Update brake caliper torque specification'));
    await user.click(screen.getByRole('button', { name: 'Open change' }));

    expect(await screen.findByText('Change Workspace Route Target')).toBeInTheDocument();
  });

  it('supports change intake with validation, submitting state, and server-confirmed success', async () => {
    const user = userEvent.setup();
    let resolveCreate!: (value: ChangeRecord) => void;
    const createChange = vi.fn(
      () =>
        new Promise<ChangeRecord>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    renderImpactWorkspace({
      listChanges: vi
        .fn()
        .mockResolvedValue({ items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 }),
      createChange,
    });

    await user.click(await screen.findByRole('button', { name: 'Create change' }));
    await user.click(screen.getByRole('button', { name: 'Save change' }));

    expect(
      screen.getByText('A linked part is required for design, material, and supplier changes.'),
    ).toBeInTheDocument();
    expect(createChange).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Jira issue key'), { target: { value: 'ENG-205' } });
    fireEvent.change(screen.getByLabelText('Linked part'), { target: { value: 'PART-777' } });
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Replace housing gasket' },
    });
    fireEvent.change(screen.getByLabelText('Change owner'), { target: { value: 'acc-maya' } });
    fireEvent.change(screen.getByLabelText('Reason for change'), {
      target: { value: 'Thermal seal improvement' },
    });

    await user.click(screen.getByRole('button', { name: 'Save change' }));
    expect(screen.getByRole('button', { name: 'Creating…' })).toBeDisabled();

    resolveCreate({
      ...SAMPLE_CHANGES[0]!,
      id: 'chg-205',
      jiraIssueKey: 'ENG-205',
      partId: 'PART-777',
      title: 'Replace housing gasket',
      status: 'draft',
    });

    await waitFor(() => {
      expect(screen.getByText('Change ENG-205 created in Draft status.')).toBeInTheDocument();
    });
  });

  it('renders pagination controls for 500+ changes and blocks writes when offline', async () => {
    const listChanges = vi.fn().mockResolvedValue({
      items: SAMPLE_CHANGES,
      total: 520,
      limit: 25,
      offset: 0,
    });

    renderImpactWorkspace({ listChanges, createChange: vi.fn() });

    expect(await screen.findByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
    expect(screen.getByText('Showing 1–25 of 520')).toBeInTheDocument();

    fireEvent(window, new Event('offline'));
    expect(await screen.findByText('You are offline')).toBeInTheDocument();
    fireEvent(window, new Event('online'));
  });

  it('autofills title and description when Jira issue key is blurred or autofill button clicked', async () => {
    const user = userEvent.setup();
    const listChanges = vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
    const lookupJiraIssue = vi.fn().mockResolvedValue({
      id: 'issue-30',
      key: 'ENGS-30',
      title: 'Redesign wire clips for metal exhaustion',
      description: 'Fatigue testing showed microfractures',
    });

    renderImpactWorkspace({ listChanges, createChange: vi.fn(), lookupJiraIssue });

    await user.click(await screen.findByRole('button', { name: 'Create change' }));
    const issueKeyInput = screen.getByLabelText('Jira issue key');
    await user.type(issueKeyInput, 'ENGS-30');
    await user.click(screen.getByRole('button', { name: 'Autofill from Jira' }));

    await waitFor(() => {
      expect(lookupJiraIssue).toHaveBeenCalledWith({ jiraIssueKey: 'ENGS-30' });
      expect(screen.getByLabelText('Title')).toHaveValue(
        'Redesign wire clips for metal exhaustion',
      );
      expect(screen.getByLabelText('Description')).toHaveValue(
        'Fatigue testing showed microfractures',
      );
    });
  });

  it('allows creating a software change without a linked part', async () => {
    const user = userEvent.setup();
    const listChanges = vi.fn().mockResolvedValue({
      items: [],
      total: 0,
      limit: 25,
      offset: 0,
    });
    const createChange = vi.fn().mockResolvedValue({
      id: 'chg-sw-1',
      jiraIssueKey: 'ENGS-44',
      projectId: 'ENGS',
      title: 'Update PID algorithm',
      description: '',
      changeType: 'software',
      reason: 'Improve stability',
      disposition: 'pending',
      status: 'draft',
      ownerId: 'acc-1',
      createdBy: 'acc-1',
      riskLevel: 'low',
      coverageStatus: 'not_started',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });

    renderImpactWorkspace({ listChanges, createChange });
    await user.click(await screen.findByRole('button', { name: 'Create change' }));

    await user.click(screen.getByLabelText('Change type'));
    await user.click(screen.getByRole('option', { name: 'Software' }));
    expect(screen.getByLabelText('Linked part / component (optional)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Jira issue key'), { target: { value: 'ENGS-44' } });
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Update PID algorithm' },
    });
    fireEvent.change(screen.getByLabelText('Reason for change'), {
      target: { value: 'Improve stability' },
    });
    fireEvent.change(screen.getByLabelText('Change owner'), { target: { value: 'acc-1' } });
    await user.click(screen.getByRole('button', { name: 'Save change' }));

    await waitFor(
      () => {
        expect(createChange).toHaveBeenCalledWith(
          expect.objectContaining({
            jiraIssueKey: 'ENGS-44',
            changeType: 'software',
            partId: undefined,
          }),
        );
      },
      { timeout: 3000 },
    );
  });

  it('exposes the table as a grid and navigates rows by keyboard, opening the selection with Enter', async () => {
    renderImpactWorkspace({
      listChanges: vi
        .fn()
        .mockResolvedValue({ items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 }),
      createChange: vi.fn(),
    });

    const table = await screen.findByRole('grid', { name: 'Engineering changes' });
    const rows = within(table).getAllByRole('row');
    const firstRow = rows[1] as HTMLElement;
    const secondRow = rows[2] as HTMLElement;

    // aria-selected is only used with valid grid/table roles; rows are the grid's rows and the
    // first column header cell is the row header.
    expect(firstRow).toHaveAttribute('aria-selected', 'false');
    expect(within(firstRow).getByRole('rowheader', { name: 'ENG-101' })).toBeInTheDocument();
    expect(firstRow).toHaveAttribute('tabindex', '0');
    expect(secondRow).toHaveAttribute('tabindex', '-1');

    firstRow.focus();
    fireEvent.keyDown(firstRow, { key: 'ArrowDown' });
    expect(secondRow).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(secondRow);

    fireEvent.keyDown(secondRow, { key: 'ArrowUp' });
    expect(firstRow).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(firstRow);

    fireEvent.keyDown(firstRow, { key: 'Enter' });
    expect(await screen.findByText('Change Workspace Route Target')).toBeInTheDocument();
  });

  it('renders risk and status through StatusBadge with a label and an icon, never label-only', async () => {
    renderImpactWorkspace({
      listChanges: vi
        .fn()
        .mockResolvedValue({ items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 }),
      createChange: vi.fn(),
    });

    const table = await screen.findByRole('grid', { name: 'Engineering changes' });
    const riskBadges = within(table)
      .getAllByText('High')
      .map((element) => element.closest('.cp-status-badge'));
    expect(riskBadges.length).toBeGreaterThan(0);
    for (const badge of riskBadges) {
      expect(badge).not.toBeNull();
    }

    const statusBadges = within(table)
      .getAllByText('Assessing')
      .map((element) => element.closest('.cp-status-badge'));
    expect(statusBadges.length).toBeGreaterThan(0);
    for (const badge of statusBadges) {
      expect(badge).not.toBeNull();
      expect(badge?.querySelector('.cp-icon')).not.toBeNull();
    }
  });

  it('renders the create-change mutation error inline and preserves the draft', async () => {
    const user = userEvent.setup();
    const createChange = vi.fn().mockRejectedValue(new Error('Resolver returned 503'));
    renderImpactWorkspace({
      listChanges: vi
        .fn()
        .mockResolvedValue({ items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 }),
      createChange,
    });

    await user.click(await screen.findByRole('button', { name: 'Create change' }));
    fireEvent.change(screen.getByLabelText('Jira issue key'), { target: { value: 'ENG-206' } });
    fireEvent.change(screen.getByLabelText('Linked part'), { target: { value: 'PART-778' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Swap bearing seal' } });
    fireEvent.change(screen.getByLabelText('Change owner'), { target: { value: 'acc-maya' } });
    fireEvent.change(screen.getByLabelText('Reason for change'), {
      target: { value: 'Seal wear' },
    });
    await user.click(screen.getByRole('button', { name: 'Save change' }));

    expect(await screen.findByText('Failed to create change')).toBeInTheDocument();
    expect(screen.getByText('Resolver returned 503')).toBeInTheDocument();
    expect(createChange).toHaveBeenCalledTimes(1);
    // The failed request keeps the form open with the entered values (writes are server-confirmed).
    expect(screen.getByLabelText('Title')).toHaveValue('Swap bearing seal');
  });

  it('reads filters from the URL and returns the unfiltered URL after clearing', async () => {
    const user = userEvent.setup();
    const listChanges = vi.fn().mockImplementation(async (params) => {
      if (params.search === 'NOMATCH') {
        return { items: [], total: 0, limit: 25, offset: 0 };
      }
      return { items: SAMPLE_CHANGES, total: 2, limit: 25, offset: 0 };
    });

    renderImpactWorkspace({ listChanges, createChange: vi.fn() }, ['/?search=NOMATCH&risk=high']);

    await waitFor(
      () => {
        expect(listChanges).toHaveBeenCalledWith(
          expect.objectContaining({ search: 'NOMATCH', riskLevel: 'high' }),
        );
        expect(screen.getByTestId('url-probe')).toHaveTextContent('/?search=NOMATCH&risk=high');
      },
      { timeout: 5000 },
    );
    expect(
      await screen.findByRole(
        'heading',
        { level: 2, name: 'No matching changes' },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      expect(screen.getByTestId('url-probe').textContent).toBe('/');
    });
    expect(await screen.findByRole('link', { name: 'ENG-101' })).toBeInTheDocument();
  });
});
