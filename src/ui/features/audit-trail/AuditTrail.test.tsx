import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { AuditTrail } from './AuditTrail';
import type { AuditTrailApiClient } from './auditTrailApi';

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

    const apiClient: AuditTrailApiClient = {
      listAuditEvents,
      exportAuditCsv,
      resolveUsers: vi.fn().mockResolvedValue({ 'acc-darius': 'Darius Chen', 'acc-maya': 'Maya Lin' }),
    };

    renderAuditTrail(apiClient, '/audit?changeId=ECO-104');

    expect(await screen.findByText('corr-101')).toBeInTheDocument();
    expect(listAuditEvents).toHaveBeenCalledWith(
      expect.objectContaining({ changeId: 'ECO-104' }),
    );

    const inspectButtons = screen.getAllByRole('button', { name: 'Inspect' });
    await user.click(inspectButtons[0]!);
    expect(await screen.findByText('Board approved')).toBeInTheDocument();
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
      expect(exportAuditCsv).toHaveBeenCalledWith(
        expect.objectContaining({ changeId: 'ECO-104' }),
      );
    });
    expect(
      await screen.findByText('Exported 1 audit event(s) to audit-ECO-104.csv.'),
    ).toBeInTheDocument();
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
        expect.objectContaining({ limit: 100, offset: 0 }),
      );
    });
  });
});
