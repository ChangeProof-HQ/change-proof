// @vitest-environment jsdom
/**
 * Phase 3 Gate — UI State, Flow, and Accessibility Audit (Issue #143)
 *
 * Verifies the declared screen states for the registry (04-registry.md) and the
 * notification channel preference (06-settings.md), plus FEAT-009 part backing
 * attachment and FEAT-012 server-confirmed preference writes (NFR-031).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { RegistryApiClient } from '../../src/ui/api/client';
import type {
  CertificationRecord,
  PartDetail,
  SupplierDetail,
  Watchlist,
} from '../../src/ui/api/schemas';
import { ForgeRuntimeProvider } from '../../src/ui/bootstrap/forgeContext';
import { NotificationPreferencePanel } from '../../src/ui/features/settings/NotificationPreferencePanel';
import { Registry } from '../../src/ui/features/registry/Registry';
import type { NotificationApiClient } from '../../src/ui/components/notifications/notification-client';
import { ThemeProvider } from '../../src/ui/theme/ThemeProvider';

const PART = {
  id: 'part-1',
  partNumber: 'PN-100',
  name: 'Bracket assembly',
  description: 'Holds the actuator',
  lifecycleStatus: 'active' as const,
  ownerId: 'acc-elena',
  createdAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-01T08:00:00Z',
};

const SUPPLIER = {
  id: 'sup-1',
  supplierCode: 'ACM-01',
  name: 'Acme Precision',
  status: 'approved' as const,
  riskTier: 'medium' as const,
  ownerId: 'acc-elena',
  contactName: 'Dana Holt',
  contactEmail: 'dana@acme.example',
  createdAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-01T08:00:00Z',
};

const PART_DETAIL: PartDetail = {
  part: PART,
  suppliers: [],
  openChanges: [],
  certifications: [],
  missingSupplier: true,
  backing: { references: [] },
};

const SUPPLIER_DETAIL: SupplierDetail = {
  supplier: SUPPLIER,
  parts: [],
  certifications: [],
  atRisk: false,
  backing: { references: [] },
};

function certification(overrides: Partial<CertificationRecord> = {}): CertificationRecord {
  return {
    id: 'cert-1',
    certificationType: 'iso_9001',
    certificateNumber: 'ISO-2025-14',
    scope: 'supplier',
    supplierId: 'sup-1',
    issuedAt: '2025-01-01',
    expiresAt: '2027-01-01',
    status: 'valid',
    documentStatus: 'accepted',
    verifiedBy: 'acc-sam',
    verifiedAt: '2025-01-03T10:00:00Z',
    createdAt: '2025-01-03T10:00:00Z',
    updatedAt: '2025-01-03T10:00:00Z',
    effectiveStatus: 'valid',
    canClearGap: true,
    supplierName: 'Acme Precision',
    ...overrides,
  };
}

function watchlist(items: Watchlist['items']): Watchlist {
  return { items, total: items.length };
}

function baseClient(overrides: Partial<RegistryApiClient> = {}): RegistryApiClient {
  return {
    listParts: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
    getPart: vi.fn().mockResolvedValue(PART_DETAIL),
    createPart: vi.fn().mockResolvedValue(PART),
    listSuppliers: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
    getSupplier: vi.fn().mockResolvedValue(SUPPLIER_DETAIL),
    createSupplier: vi.fn().mockResolvedValue(SUPPLIER),
    attachSupplierBacking: vi.fn().mockResolvedValue(SUPPLIER),
    linkSupplier: vi.fn().mockResolvedValue({ id: 'link-1' }),
    getCertification: vi.fn().mockResolvedValue({
      certification: certification(),
      supplier: SUPPLIER,
      linkedChanges: [],
    }),
    createCertification: vi.fn().mockResolvedValue(certification()),
    flagCertificationDocument: vi
      .fn()
      .mockResolvedValue(certification({ documentStatus: 'incorrect' })),
    clearCertificationDocument: vi.fn().mockResolvedValue(certification()),
    renewCertification: vi.fn().mockResolvedValue(certification()),
    getCertificationWatchlist: vi.fn().mockResolvedValue(watchlist([])),
    startCsvImport: vi.fn().mockResolvedValue({
      jobId: 'job-1',
      entityType: 'part',
      background: false,
      stage: 'completed',
      totalRows: 0,
      processedRows: 0,
      created: 0,
      updated: 0,
      linked: 0,
      rejected: 0,
      errors: [],
    }),
    getCsvImportStatus: vi.fn(),
    resolveUsers: vi.fn().mockResolvedValue({ 'acc-elena': 'Elena Ruiz' }),
    ...overrides,
  };
}

function renderRegistry(apiClient: RegistryApiClient, initialEntry = '/registry') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ForgeRuntimeProvider
        value={{ siteUrl: 'https://example.atlassian.net', accountId: 'acc-elena' }}
      >
        <ThemeProvider initialTheme="light">
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/registry" element={<Registry apiClient={apiClient} />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </ForgeRuntimeProvider>
    </QueryClientProvider>,
  );
}

describe('Phase 3 Gate — Registry UI (04-registry.md, NFR-031)', () => {
  it('renders the loading skeleton, the empty state, and the parts table with keyboard-operable tabs', async () => {
    const user = userEvent.setup();
    const pending = new Promise<never>(() => {});
    const loadingClient = baseClient({ listParts: vi.fn().mockReturnValue(pending) });
    const loading = renderRegistry(loadingClient);
    expect(await screen.findByRole('status', { name: 'Loading registry' })).toBeInTheDocument();
    loading.unmount();

    const empty = renderRegistry(baseClient());
    expect(
      await screen.findByRole('heading', { name: 'No parts in the registry yet' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Registry categories' })).toBeInTheDocument();
    const partsTab = screen.getByRole('tab', { name: 'Parts' });
    const suppliersTab = screen.getByRole('tab', { name: 'Suppliers' });
    expect(partsTab).toHaveAttribute('aria-selected', 'true');
    partsTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(suppliersTab).toHaveAttribute('aria-selected', 'true');
    empty.unmount();

    const tableClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 }),
    });
    renderRegistry(tableClient);
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: /^Part$/ })).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'PN-100' })).toBeInTheDocument();
    expect(await screen.findByText('Elena Ruiz')).toBeInTheDocument();
  });

  it('renders an inline error with Retry that reloads the active table', async () => {
    const user = userEvent.setup();
    const listParts = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 });
    renderRegistry(baseClient({ listParts }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/Unable to load|Network unavailable/i)).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'PN-100' })).toBeInTheDocument();
  });

  it('shows every certification watchlist state, including Missing and Incorrect document', async () => {
    const expiring = certification({
      id: 'cert-expiring',
      certificateNumber: 'ISO-EXP-01',
      expiresAt: '2026-12-20',
      status: 'expiring',
      effectiveStatus: 'expiring',
    });
    const expired = certification({
      id: 'cert-expired',
      certificateNumber: 'IATF-OLD-02',
      certificationType: 'iatf_16949',
      expiresAt: '2026-11-01',
      status: 'expired',
      effectiveStatus: 'expired',
      canClearGap: false,
    });
    const incorrect = certification({
      id: 'cert-incorrect',
      certificateNumber: 'ISO-BAD-03',
      expiresAt: '2027-06-01',
      documentStatus: 'incorrect',
      documentIssue: 'wrong_supplier',
      documentIssueNote: 'The evidence names Orbit Castings.',
      canClearGap: false,
    });
    const apiClient = baseClient({
      getCertificationWatchlist: vi.fn().mockResolvedValue(
        watchlist([
          {
            status: 'expiring',
            effectiveStatus: 'expiring',
            documentStatus: 'accepted',
            certification: expiring,
            supplierId: 'sup-1',
            supplierName: 'Acme Precision',
            expiresAt: '2026-12-20',
            daysUntilExpiry: 16,
          },
          {
            status: 'expired',
            effectiveStatus: 'expired',
            documentStatus: 'accepted',
            certification: expired,
            supplierId: 'sup-1',
            supplierName: 'Acme Precision',
            expiresAt: '2026-11-01',
            daysUntilExpiry: -33,
          },
          {
            status: 'valid',
            effectiveStatus: 'valid',
            documentStatus: 'incorrect',
            certification: incorrect,
            supplierId: 'sup-1',
            supplierName: 'Acme Precision',
            expiresAt: '2027-06-01',
            daysUntilExpiry: 180,
          },
          {
            status: 'missing',
            effectiveStatus: null,
            documentStatus: 'accepted',
            supplierId: 'sup-2',
            supplierCode: 'ORB-02',
            supplierName: 'Orbit Castings',
          },
        ]),
      ),
    });

    renderRegistry(apiClient, '/registry?tab=certifications');
    expect(
      await screen.findByRole('heading', { name: '3 certificates need attention' }),
    ).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('ISO-EXP-01')).toBeInTheDocument();
    expect(within(table).getByText('IATF-OLD-02')).toBeInTheDocument();
    expect(within(table).getByText('ISO-BAD-03')).toBeInTheDocument();
    expect(within(table).getByText('No certificate')).toBeInTheDocument();
    expect(within(table).getByText('Missing')).toBeInTheDocument();
    expect(within(table).getByText('Incorrect document')).toBeInTheDocument();
    expect(within(table).getByText('Expiring')).toBeInTheDocument();
    expect(within(table).getByText('Expired')).toBeInTheDocument();
  });

  it('part detail shows the missing-supplier state and the backing record, and offers Attach backing (FEAT-009)', async () => {
    const user = userEvent.setup();
    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 }),
      getPart: vi.fn().mockResolvedValue(PART_DETAIL),
    });
    renderRegistry(apiClient);
    await user.click(await screen.findByRole('button', { name: 'PN-100' }));

    const drawer = await screen.findByRole('dialog', { name: 'Part detail' });
    expect(within(drawer).getByText('Missing supplier')).toBeInTheDocument();
    const backing = within(drawer).getByRole('region', { name: 'Backing record' });
    expect(within(backing).getByText('No backing')).toBeInTheDocument();
    // 04-registry.md: Attach backing opens from the backing record for a part or supplier.
    expect(within(backing).getByRole('button', { name: 'Attach backing' })).toBeInTheDocument();
  });
});

describe('Phase 3 Gate — Notification preference UI (06-settings.md, FEAT-012)', () => {
  function notificationClient(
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
        updatedAt: '2026-12-04T11:30:00.000Z',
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

  function renderPanel(client: NotificationApiClient, isOffline = false) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider initialTheme="light">
          <NotificationPreferencePanel client={client} accountId="acc-maya" isOffline={isOffline} />
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  it('defaults to in-app, saves a change only after the server confirms it, and shows the locale time', async () => {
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
    renderPanel(notificationClient({ saveNotificationPreference }));

    const inApp = await screen.findByRole('radio', { name: /In-app only/ });
    expect(inApp).toBeChecked();
    expect(screen.getByText(/Last updated/)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /In-app and email/ }));
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /In-app only/ })).toBeChecked();

    resolveSave?.({
      id: 'pref-1',
      userId: 'acc-maya',
      channel: 'both',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-04T11:30:00.000Z',
    });
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /In-app and email/ })).toBeChecked();
    });
  });

  it('disables channel changes while offline', async () => {
    renderPanel(notificationClient(), true);
    const inApp = await screen.findByRole('radio', { name: /In-app only/ });
    expect(inApp).toBeDisabled();
    expect(screen.getByText(/Offline — channel changes are disabled/)).toBeInTheDocument();
  });
});
