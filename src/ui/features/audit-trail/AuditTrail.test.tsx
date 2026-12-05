import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { AuditTrail } from './AuditTrail';
import type { AuditTrailApiClient } from '../../api/client';

const AUDIT_EVENT = {
  id: 'evt-1',
  changeId: 'ECO-104',
  actorId: 'acc-darius',
  action: 'approval_recorded',
  targetType: 'packet',
  targetId: 'pkt-1',
  beforeValue: 'draft',
  afterValue: 'approved',
  reason: 'Board approved',
  correlationId: 'corr-101',
  occurredAt: '2026-12-01T08:00:00Z',
  redacted: false,
} as const;

function renderAuditTrail(apiClient: AuditTrailApiClient, initialEntry = '/audit') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/audit" element={<AuditTrail apiClient={apiClient} />} />
            <Route path="/changes/:issueKey/packet" element={<div>Packet route</div>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('AuditTrail (FEAT-005, 05-audit-trail.md, NFR-034)', () => {
  it('renders URL-filtered events, opens detail drawer, redacts restricted events, and exports CSV', async () => {
    const user = userEvent.setup();
    const listAuditEvents = vi.fn().mockResolvedValue({
      items: [
        {
          id: 'evt-1',
          changeId: 'ECO-104',
          actorId: 'acc-darius',
          action: 'approval_recorded',
          targetType: 'packet',
          targetId: 'pkt-1',
          beforeValue: 'draft',
          afterValue: 'approved',
          reason: 'Board approved',
          correlationId: 'corr-101',
          occurredAt: '2026-12-01T08:00:00Z',
          redacted: false,
        },
        {
          id: 'evt-2',
          changeId: 'ECO-104',
          actorId: 'acc-maya',
          action: 'access_status_changed',
          targetType: 'artifact',
          targetId: 'art-secret',
          beforeValue: 'SECRET BEFORE',
          afterValue: 'SECRET AFTER',
          reason: 'SECRET REASON',
          correlationId: 'corr-102',
          occurredAt: '2026-12-01T08:05:00Z',
          redacted: true,
        },
      ],
      total: 2,
      limit: 100,
      offset: 0,
    });
    const exportAuditCsv = vi.fn().mockResolvedValue({
      csv: 'id,action\nevt-1,approval_recorded\n',
      filename: 'audit-ECO-104.csv',
      rowCount: 1,
      auditEventId: 'evt-export-1',
    });

    const resolveUsers = vi
      .fn()
      .mockResolvedValue({ 'acc-darius': 'Darius Chen', 'acc-maya': 'Maya Lin' });

    const apiClient: AuditTrailApiClient = {
      listAuditEvents,
      exportAuditCsv,
      resolveUsers,
    };

    renderAuditTrail(apiClient, '/audit?changeId=ECO-104');

    // Actor names resolve in a second query after the event rows land. Wait for that query to be
    // issued before asserting the rendered name (issue 166).
    await waitFor(
      () => {
        expect(resolveUsers).toHaveBeenCalledWith(['acc-darius', 'acc-maya']);
      },
      { timeout: 5000 },
    );
    expect(await screen.findByText('Darius Chen', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Draft → Approved')).toBeInTheDocument();
    expect(listAuditEvents).toHaveBeenCalledWith(expect.objectContaining({ changeId: 'ECO-104' }));
    expect(screen.getByLabelText('Filter by change')).toHaveValue('ECO-104');

    const inspectButtons = screen.getAllByRole('button', { name: 'Inspect' });
    await user.click(inspectButtons[0]!);
    expect(await screen.findByText('corr-101')).toBeInTheDocument();
    expect(screen.getByText('Board approved')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open packet' })).toHaveAttribute(
      'href',
      '/changes/ECO-104/packet',
    );
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]!);

    await user.click(inspectButtons[1]!);
    expect(
      await screen.findByText('Details redacted: you do not have access to this artifact.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('SECRET BEFORE')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => {
      expect(exportAuditCsv).toHaveBeenCalledWith(expect.objectContaining({ changeId: 'ECO-104' }));
    });
    expect(
      await screen.findByText('Exported 1 audit event(s) to audit-ECO-104.csv.'),
    ).toBeInTheDocument();
  });

  it('offers the evaluation actions in the action filter and filters by the selected action', async () => {
    const user = userEvent.setup();
    const listAuditEvents = vi.fn().mockResolvedValue({
      items: [],
      total: 0,
      limit: 25,
      offset: 0,
    });

    renderAuditTrail({ listAuditEvents, exportAuditCsv: vi.fn() });

    await user.click(await screen.findByRole('button', { name: 'Filter by action' }));
    expect(screen.getByRole('menuitemradio', { name: 'Evaluation run' })).toBeInTheDocument();
    expect(
      screen.getByRole('menuitemradio', { name: 'Evaluation scores ingested' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('menuitemradio', { name: 'Evaluation scores ingested' }));

    await waitFor(() => {
      expect(listAuditEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: 'evaluation_scores_ingested', limit: 25, offset: 0 }),
      );
    });
    expect(screen.getByRole('button', { name: 'Filter by action' })).toHaveTextContent(
      'Evaluation scores ingested',
    );
  });

  it('renders empty filtered state with clear filters and error retry state', async () => {
    const user = userEvent.setup();
    const listAuditEvents = vi
      .fn()
      .mockRejectedValueOnce(new Error('Audit store unavailable'))
      .mockResolvedValue({
        items: [],
        total: 0,
        limit: 100,
        offset: 0,
      });

    const apiClient: AuditTrailApiClient = {
      listAuditEvents,
      exportAuditCsv: vi.fn(),
    };

    renderAuditTrail(apiClient, '/audit?changeId=ECO-999');

    expect(await screen.findByText('Audit store unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No matching audit events')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!);

    await waitFor(() => {
      expect(listAuditEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ limit: 25, offset: 0 }),
      );
    });
  });

  it('formats rejected and abstained approvals with matching pill tones and paginates past 25 rows', async () => {
    const user = userEvent.setup();
    const listAuditEvents = vi
      .fn()
      .mockResolvedValueOnce({
        items: [
          {
            ...AUDIT_EVENT,
            id: 'evt-rej',
            afterValue: JSON.stringify({ role: 'quality', decision: 'rejected' }),
            reason: 'Missing torque test',
          },
          {
            ...AUDIT_EVENT,
            id: 'evt-abs',
            afterValue: JSON.stringify({ role: 'engineering', decision: 'abstained' }),
            reason: undefined,
          },
        ],
        total: 30,
        limit: 25,
        offset: 0,
      })
      .mockResolvedValueOnce({
        items: [AUDIT_EVENT],
        total: 30,
        limit: 25,
        offset: 25,
      });

    renderAuditTrail({
      listAuditEvents,
      exportAuditCsv: vi.fn(),
      resolveUsers: vi.fn().mockResolvedValue({ 'acc-darius': 'Darius Chen' }),
    });

    expect(await screen.findByText('Changes requested as Quality')).toBeInTheDocument();
    expect(screen.getByText('Abstained as Engineering')).toBeInTheDocument();

    const pills = within(screen.getByRole('table')).getAllByText(/approval recorded/i);
    expect(pills[0]).toHaveClass('cp-audit-action-pill--danger');
    expect(pills[1]).toHaveClass('cp-audit-action-pill--neutral');

    expect(screen.getByText('Showing 1–2 of 30')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(listAuditEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ limit: 25, offset: 25 }),
      );
    });
  });
});

describe('AuditTrail declared states (05-audit-trail.md, NFR-031)', () => {
  const singleEventClient = (
    overrides: Partial<AuditTrailApiClient> = {},
  ): AuditTrailApiClient => ({
    listAuditEvents: vi
      .fn()
      .mockResolvedValue({ items: [{ ...AUDIT_EVENT }], total: 1, limit: 100, offset: 0 }),
    exportAuditCsv: vi.fn(),
    resolveUsers: vi.fn().mockResolvedValue({ 'acc-darius': 'Darius Chen' }),
    ...overrides,
  });

  it('renders the loading skeleton on initial load', () => {
    const apiClient: AuditTrailApiClient = {
      listAuditEvents: vi.fn().mockReturnValue(new Promise(() => undefined)),
      exportAuditCsv: vi.fn(),
    };

    renderAuditTrail(apiClient);

    expect(screen.getByRole('status', { name: 'Loading audit events' })).toBeInTheDocument();
    expect(screen.queryByText('corr-101')).not.toBeInTheDocument();
  });

  it('renders the unfiltered empty state without a clear-filter action', async () => {
    const apiClient: AuditTrailApiClient = {
      listAuditEvents: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 100, offset: 0 }),
      exportAuditCsv: vi.fn(),
    };

    renderAuditTrail(apiClient);

    expect(await screen.findByText('No audit events recorded yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('shows an export spinner while generating and a retryable banner on failure', async () => {
    const user = userEvent.setup();
    let rejectFirst!: (reason?: unknown) => void;
    const exportAuditCsv = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValueOnce({
        csv: 'id,action\nevt-1,approval_recorded\n',
        filename: 'audit.csv',
        rowCount: 1,
        auditEventId: 'evt-export-1',
      });
    const apiClient = singleEventClient({ exportAuditCsv });

    renderAuditTrail(apiClient);
    // Actor names resolve in a second query after the event rows land; wait for it to be issued.
    await waitFor(() => expect(apiClient.resolveUsers).toHaveBeenCalled(), { timeout: 5000 });
    expect(await screen.findByText('Darius Chen')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(screen.getByText('Generating CSV export…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exporting CSV…' })).toBeDisabled();

    rejectFirst(new Error('Export service unavailable'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Export service unavailable');

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(exportAuditCsv).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Exported 1 audit event(s) to audit.csv.')).toBeInTheDocument();
    expect(screen.queryByText('Generating CSV export…')).not.toBeInTheDocument();
  });

  it('exposes an accessible table name and row headers for the first column', async () => {
    renderAuditTrail(singleEventClient());

    const table = await screen.findByRole('table', {
      name: 'Audit events with actor, action, target, timestamp, and correlation ID',
    });
    expect(within(table).getAllByRole('rowheader')).toHaveLength(1);
  });

  it('traps focus in the event drawer, closes on Escape, and restores focus to the row action', async () => {
    const user = userEvent.setup();
    renderAuditTrail(singleEventClient());

    const inspect = await screen.findByRole('button', { name: 'Inspect' });
    await user.click(inspect);

    const dialog = screen.getByRole('dialog', { name: 'Audit event detail' });
    const closeButtons = within(dialog).getAllByRole('button', { name: 'Close' });
    expect(closeButtons[0]).toHaveFocus();

    await user.tab({ shift: true });
    expect(closeButtons[1]).toHaveFocus();

    await user.tab();
    expect(closeButtons[0]).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(inspect).toHaveFocus();
  });
});
