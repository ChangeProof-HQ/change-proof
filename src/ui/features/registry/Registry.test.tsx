import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ForgeRuntimeProvider } from '../../bootstrap/forgeContext';
import type { RegistryApiClient } from '../../api/client';
import type {
  CertificationRecord,
  PartDetail,
  PartRecord,
  SupplierDetail,
  SupplierRecord,
  Watchlist,
} from '../../api/schemas';
import { Registry } from './Registry';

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
    evidenceUrl: 'https://docs.example/cert-1.pdf',
    verifiedBy: 'acc-sam',
    verifiedAt: '2025-01-03T10:00:00Z',
    createdAt: '2025-01-03T10:00:00Z',
    updatedAt: '2025-01-03T10:00:00Z',
    effectiveStatus: 'valid',
    canClearGap: true,
    documentStatus: 'accepted',
    supplierName: 'Acme Precision',
    ...overrides,
  };
}

function watchlist(items: Watchlist['items']): Watchlist {
  return { items, total: items.length };
}

const EXPIRING_CERT = certification({
  id: 'cert-expiring',
  certificateNumber: 'ISO-EXP-01',
  expiresAt: '2026-12-20',
  effectiveStatus: 'expiring',
  status: 'expiring',
});
const EXPIRED_CERT = certification({
  id: 'cert-expired',
  certificateNumber: 'IATF-OLD-02',
  certificationType: 'iatf_16949',
  expiresAt: '2026-11-01',
  effectiveStatus: 'expired',
  status: 'expired',
  canClearGap: false,
});

const EXPIRING_ITEM = {
  status: 'expiring' as const,
  effectiveStatus: 'expiring' as const,
  documentStatus: 'accepted' as const,
  certification: EXPIRING_CERT,
  supplierId: 'sup-1',
  supplierName: 'Acme Precision',
  expiresAt: '2026-12-20',
  daysUntilExpiry: 16,
};

const EXPIRED_ITEM = {
  status: 'expired' as const,
  effectiveStatus: 'expired' as const,
  documentStatus: 'accepted' as const,
  certification: EXPIRED_CERT,
  supplierId: 'sup-1',
  supplierName: 'Acme Precision',
  expiresAt: '2026-11-01',
  daysUntilExpiry: -33,
};

const MISSING_ITEM = {
  status: 'missing' as const,
  effectiveStatus: null,
  documentStatus: 'accepted' as const,
  supplierId: 'sup-2',
  supplierCode: 'ORB-02',
  supplierName: 'Orbit Castings',
  daysUntilExpiry: undefined,
};

const INCORRECT_CERT = certification({
  id: 'cert-incorrect',
  certificateNumber: 'ISO-BAD-03',
  expiresAt: '2027-06-01',
  documentStatus: 'incorrect',
  documentIssue: 'wrong_supplier',
  documentIssueNote: 'The evidence names Orbit Castings.',
  documentFlaggedBy: 'acc-sam',
  documentFlaggedAt: '2026-12-02T10:00:00Z',
  canClearGap: false,
});

const INCORRECT_ITEM = {
  status: 'valid' as const,
  effectiveStatus: 'valid' as const,
  documentStatus: 'incorrect' as const,
  certification: INCORRECT_CERT,
  supplierId: 'sup-1',
  supplierName: 'Acme Precision',
  expiresAt: '2027-06-01',
  daysUntilExpiry: 180,
};

function renderRegistry(apiClient: RegistryApiClient, initialEntry = '/registry') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ForgeRuntimeProvider
        value={{ siteUrl: 'https://example.atlassian.net', accountId: 'acc-elena' }}
      >
        <ThemeProvider initialTheme="light">
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/registry" element={<Registry apiClient={apiClient} />} />
              <Route path="/changes/:issueKey" element={<div>Change route</div>} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </ForgeRuntimeProvider>
    </QueryClientProvider>,
  );
}

function baseClient(overrides: Partial<RegistryApiClient> = {}): RegistryApiClient {
  return {
    listParts: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
    getPart: vi.fn().mockResolvedValue(PART_DETAIL),
    createPart: vi.fn().mockResolvedValue(PART),
    attachPartBacking: vi.fn().mockResolvedValue(PART),
    listSuppliers: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
    getSupplier: vi.fn().mockResolvedValue(SUPPLIER_DETAIL),
    createSupplier: vi.fn().mockResolvedValue(SUPPLIER),
    attachSupplierBacking: vi.fn().mockResolvedValue(SUPPLIER),
    linkSupplier: vi.fn().mockResolvedValue({ id: 'link-1' }),
    getCertification: vi.fn().mockResolvedValue({
      certification: EXPIRING_CERT,
      supplier: SUPPLIER,
      linkedChanges: [],
    }),
    createCertification: vi.fn().mockResolvedValue(EXPIRING_CERT),
    flagCertificationDocument: vi.fn().mockResolvedValue(INCORRECT_CERT),
    clearCertificationDocument: vi
      .fn()
      .mockResolvedValue(certification({ id: 'cert-incorrect', documentStatus: 'accepted' })),
    renewCertification: vi.fn().mockResolvedValue(
      certification({
        id: 'cert-renewed',
        certificateNumber: 'ISO-2027-01',
        expiresAt: '2027-12-31',
      }),
    ),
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

describe('Registry (FEAT-009, FEAT-010, 04-registry.md)', () => {
  it('renders the parts table, explains a missing supplier, and links a supplier after an empty search', async () => {
    const user = userEvent.setup();
    const listSuppliers = vi
      .fn()
      .mockResolvedValueOnce({ items: [], total: 0, limit: 20, offset: 0 })
      .mockResolvedValue({ items: [SUPPLIER], total: 1, limit: 20, offset: 0 });
    const linkSupplier = vi.fn().mockResolvedValue({ id: 'link-1' });
    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 }),
      getPart: vi.fn().mockResolvedValue(PART_DETAIL),
      listSuppliers,
      linkSupplier,
      getCertificationWatchlist: vi.fn().mockResolvedValue(watchlist([EXPIRING_ITEM])),
    });

    renderRegistry(apiClient);

    expect(await screen.findByText('PN-100')).toBeInTheDocument();
    expect(await screen.findByText('Elena Ruiz')).toBeInTheDocument();
    expect(screen.getByText('1 certificate needs attention')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'PN-100' }));
    const drawer = await screen.findByRole('dialog', { name: 'Part detail' });
    expect(within(drawer).getByText('Missing supplier')).toBeInTheDocument();
    expect(
      within(drawer).getByText(/It still scans; the gap is reported as Missing supplier/),
    ).toBeInTheDocument();

    await user.click(within(drawer).getAllByRole('button', { name: 'Link supplier' })[0]!);
    const modal = await screen.findByRole('dialog', { name: 'Link supplier' });
    const search = within(modal).getByLabelText('Find a supplier');
    await user.type(search, 'zzz');
    expect(await within(modal).findByText('No supplier matches “zzz”.')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'acme');
    expect(await within(modal).findByText('Acme Precision')).toBeInTheDocument();
    await user.click(within(modal).getByRole('radio'));
    await user.click(within(modal).getByRole('button', { name: 'Link supplier' }));

    await waitFor(() => {
      expect(linkSupplier).toHaveBeenCalledWith(
        expect.objectContaining({ partId: 'part-1', supplierId: 'sup-1', role: 'secondary' }),
      );
    });
    expect(await screen.findByText('Supplier linked to the part.')).toBeInTheDocument();
  });

  it('shows the supplier backing panel and attaches a reference after inline validation (FEAT-009)', async () => {
    const user = userEvent.setup();
    let resolveAttach: (value: SupplierRecord) => void = () => {};
    const attachSupplierBacking = vi.fn(
      () =>
        new Promise<SupplierRecord>((resolve) => {
          resolveAttach = resolve;
        }),
    );
    const apiClient = baseClient({
      listSuppliers: vi
        .fn()
        .mockResolvedValue({ items: [SUPPLIER], total: 1, limit: 25, offset: 0 }),
      getSupplier: vi.fn().mockResolvedValue(SUPPLIER_DETAIL),
      attachSupplierBacking,
    });

    renderRegistry(apiClient, '/registry?tab=suppliers');
    await user.click(await screen.findByRole('button', { name: 'ACM-01' }));

    const drawer = await screen.findByRole('dialog', { name: 'Supplier detail' });
    expect(within(drawer).getByText('No backing')).toBeInTheDocument();

    await user.click(within(drawer).getAllByRole('button', { name: 'Attach backing' })[0]!);
    const modal = await screen.findByRole('dialog', { name: 'Attach backing' });
    await user.click(within(modal).getByRole('button', { name: 'Attach backing' }));
    expect(
      await within(modal).findByText(
        'Enter a Jira issue key, a Confluence page identifier, or both.',
      ),
    ).toBeInTheDocument();

    const jiraField = within(modal).getByLabelText('Jira issue key');
    await user.type(jiraField, 'not a key');
    await user.click(within(modal).getByRole('button', { name: 'Attach backing' }));
    expect(
      await within(modal).findByText('Enter a valid Jira issue key (for example, ENG-101).'),
    ).toBeInTheDocument();

    await user.clear(jiraField);
    await user.type(jiraField, 'ACME-12');
    await user.click(within(modal).getByRole('button', { name: 'Attach backing' }));

    expect(await within(modal).findByRole('button', { name: 'Attaching…' })).toBeDisabled();
    expect(within(modal).getByLabelText('Jira issue key')).toBeDisabled();
    expect(within(modal).getByLabelText('Confluence page identifier')).toBeDisabled();

    resolveAttach({ ...SUPPLIER, jiraIssueKey: 'ACME-12' });
    await waitFor(() => {
      expect(attachSupplierBacking).toHaveBeenCalledWith(
        expect.objectContaining({ supplierId: 'sup-1', jiraIssueKey: 'ACME-12' }),
      );
    });
    expect(await screen.findByText('Backing record attached.')).toBeInTheDocument();
  });

  it('renders missing and restricted supplier backing without leaking a link (FEAT-009)', async () => {
    const user = userEvent.setup();
    const apiClient = baseClient({
      listSuppliers: vi
        .fn()
        .mockResolvedValue({ items: [SUPPLIER], total: 1, limit: 25, offset: 0 }),
      getSupplier: vi.fn().mockResolvedValue({
        ...SUPPLIER_DETAIL,
        backing: {
          references: [
            { target: 'jira', reference: 'NOVA-9', reachability: 'missing' },
            { target: 'confluence', reference: '98412', reachability: 'restricted' },
          ],
        },
      }),
    });

    renderRegistry(apiClient, '/registry?tab=suppliers');
    await user.click(await screen.findByRole('button', { name: 'ACM-01' }));

    const drawer = await screen.findByRole('dialog', { name: 'Supplier detail' });
    const panel = within(drawer).getByRole('region', { name: 'Backing record' });
    expect(within(panel).getByText('NOVA-9')).toBeInTheDocument();
    expect(within(panel).getByText('98412')).toBeInTheDocument();
    expect(within(panel).getByText('Missing')).toBeInTheDocument();
    expect(within(panel).getByText('Restricted')).toBeInTheDocument();
    expect(
      within(panel).getByText(/This backing item was deleted. The record and its part-supplier/),
    ).toBeInTheDocument();
    expect(within(panel).getByText(/You do not have access to read this item/)).toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: /NOVA-9/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: /98412/ })).not.toBeInTheDocument();
  });

  it('attaches a part backing reference from part detail (FEAT-009)', async () => {
    const user = userEvent.setup();
    let resolveAttach: (value: PartRecord) => void = () => {};
    const attachPartBacking = vi.fn(
      () =>
        new Promise<PartRecord>((resolve) => {
          resolveAttach = resolve;
        }),
    );
    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 }),
      getPart: vi.fn().mockResolvedValue(PART_DETAIL),
      attachPartBacking,
    });

    renderRegistry(apiClient);
    await user.click(await screen.findByRole('button', { name: 'PN-100' }));

    const drawer = await screen.findByRole('dialog', { name: 'Part detail' });
    expect(within(drawer).getByText('No backing')).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Attach backing' }));
    const modal = await screen.findByRole('dialog', { name: 'Attach backing' });
    await user.click(within(modal).getByRole('button', { name: 'Attach backing' }));
    expect(
      await within(modal).findByText(
        'Enter a Jira issue key, a Confluence page identifier, or both.',
      ),
    ).toBeInTheDocument();

    await user.type(within(modal).getByLabelText('Jira issue key'), 'PART-200');
    await user.click(within(modal).getByRole('button', { name: 'Attach backing' }));

    expect(await within(modal).findByRole('button', { name: 'Attaching…' })).toBeDisabled();
    expect(within(modal).getByLabelText('Jira issue key')).toBeDisabled();
    expect(within(modal).getByLabelText('Confluence page identifier')).toBeDisabled();

    resolveAttach({ ...PART, jiraIssueKey: 'PART-200' });
    await waitFor(() => {
      expect(attachPartBacking).toHaveBeenCalledWith(
        expect.objectContaining({ partId: 'part-1', jiraIssueKey: 'PART-200' }),
      );
    });
    expect(await screen.findByText('Backing record attached.')).toBeInTheDocument();
  });

  it('shows an inline validation error when a part backing reference does not resolve (FEAT-009)', async () => {
    const user = userEvent.setup();
    const failure = Object.assign(new Error('The backing record could not be resolved.'), {
      code: 'VALIDATION_ERROR',
      details: [
        {
          path: 'jiraIssueKey',
          message: 'That Jira issue could not be found. Check the key and try again.',
        },
      ],
    });
    const attachPartBacking = vi.fn().mockRejectedValue(failure);
    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 }),
      getPart: vi.fn().mockResolvedValue(PART_DETAIL),
      attachPartBacking,
    });

    renderRegistry(apiClient);
    await user.click(await screen.findByRole('button', { name: 'PN-100' }));

    const drawer = await screen.findByRole('dialog', { name: 'Part detail' });
    await user.click(within(drawer).getByRole('button', { name: 'Attach backing' }));
    const modal = await screen.findByRole('dialog', { name: 'Attach backing' });

    await user.type(within(modal).getByLabelText('Jira issue key'), 'PART-404');
    await user.click(within(modal).getByRole('button', { name: 'Attach backing' }));

    expect(
      await within(modal).findByText(
        'That Jira issue could not be found. Check the key and try again.',
      ),
    ).toBeInTheDocument();
    expect(within(modal).getByLabelText('Jira issue key')).toHaveAttribute('aria-invalid', 'true');
    // A field validation failure is not a transient error, so no retry banner renders.
    expect(within(modal).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('shows a part backing record in its detail drawer (FEAT-009)', async () => {
    const user = userEvent.setup();
    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 }),
      getPart: vi.fn().mockResolvedValue({
        ...PART_DETAIL,
        backing: {
          references: [{ target: 'jira', reference: 'PART-100', reachability: 'available' }],
        },
      }),
    });

    renderRegistry(apiClient);
    await user.click(await screen.findByRole('button', { name: 'PN-100' }));

    const drawer = await screen.findByRole('dialog', { name: 'Part detail' });
    expect(within(drawer).getByText('PART-100')).toBeInTheDocument();
    expect(within(drawer).getByText('Available')).toBeInTheDocument();
    expect(within(drawer).getByText('Jira issue')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: /PART-100/ })).toHaveAttribute(
      'href',
      'https://example.atlassian.net/browse/PART-100',
    );
  });

  it('shows the expiring-certificate warning, filters the watchlist, and records a renewal', async () => {
    const user = userEvent.setup();
    const renewCertification = vi.fn().mockResolvedValue(
      certification({
        id: 'cert-renewed',
        certificateNumber: 'ISO-2027-01',
        expiresAt: '2027-12-31',
      }),
    );
    const apiClient = baseClient({
      getCertificationWatchlist: vi
        .fn()
        .mockResolvedValue(watchlist([EXPIRING_ITEM, EXPIRED_ITEM, MISSING_ITEM])),
      renewCertification,
    });

    renderRegistry(apiClient, '/registry?tab=certifications');

    expect(
      await screen.findByRole('heading', { name: '3 certificates need attention' }),
    ).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('ISO-EXP-01')).toBeInTheDocument();
    expect(within(table).getByText('IATF-OLD-02')).toBeInTheDocument();
    expect(within(table).getByText('None')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review expiring' }));
    await waitFor(() => {
      expect(within(screen.getByRole('table')).queryByText('IATF-OLD-02')).not.toBeInTheDocument();
    });
    expect(within(screen.getByRole('table')).getByText('ISO-EXP-01')).toBeInTheDocument();

    await user.click(within(screen.getByRole('table')).getByRole('button', { name: 'ISO-EXP-01' }));
    const drawer = await screen.findByRole('dialog', { name: 'Certificate detail' });
    expect(within(drawer).getByRole('link', { name: /Open evidence/ })).toHaveAttribute(
      'href',
      'https://docs.example/cert-1.pdf',
    );
    expect(within(drawer).getByRole('link', { name: 'Request renewal' })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:dana@acme.example'),
    );

    await user.click(within(drawer).getByRole('button', { name: 'Renew certificate' }));
    const modal = await screen.findByRole('dialog', { name: 'Renew certificate' });
    await user.click(within(modal).getByRole('button', { name: 'Record renewal' }));
    expect(
      await within(modal).findByText('Enter a date in YYYY-MM-DD format.'),
    ).toBeInTheDocument();

    fireEvent.change(within(modal).getByLabelText('Expires on'), {
      target: { value: '2027-12-31' },
    });
    fireEvent.change(within(modal).getByLabelText('Evidence URL'), {
      target: { value: 'https://docs.example/renewed.pdf' },
    });
    await user.click(within(modal).getByRole('button', { name: 'Record renewal' }));

    await waitFor(() => {
      expect(renewCertification).toHaveBeenCalledWith(
        expect.objectContaining({
          certificationId: 'cert-expiring',
          expiresAt: '2027-12-31',
          evidenceUrl: 'https://docs.example/renewed.pdf',
        }),
      );
    });
    expect(
      await screen.findByText('Certificate renewed. The prior certificate is marked Superseded.'),
    ).toBeInTheDocument();
  });

  it('opens Supplier detail from a Missing row, offers no certificate actions, and searches only the supplier (FEAT-010)', async () => {
    const user = userEvent.setup();
    const getSupplier = vi.fn().mockResolvedValue({
      ...SUPPLIER_DETAIL,
      supplier: {
        ...SUPPLIER,
        id: 'sup-2',
        supplierCode: 'ORB-02',
        name: 'Orbit Castings',
      },
    });
    const apiClient = baseClient({
      getCertificationWatchlist: vi.fn().mockResolvedValue(watchlist([MISSING_ITEM])),
      getSupplier,
    });

    renderRegistry(apiClient, '/registry?tab=certifications');

    expect(await screen.findByText('No certificate')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('button', { name: 'Add certificate' })).toBeInTheDocument();
    expect(within(table).queryByText('Renew certificate')).not.toBeInTheDocument();
    expect(within(table).queryByText('Incorrect document')).not.toBeInTheDocument();

    const search = screen.getByLabelText('Search the registry');
    // FEAT-010: a Missing row has no certificate type, so its state name is not searchable.
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(await screen.findByText('No matching records')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'ORB-02' } });
    const filtered = await screen.findByRole('table');
    expect(within(filtered).getByText('No certificate')).toBeInTheDocument();

    await user.click(within(filtered).getByRole('button', { name: 'Open' }));
    const drawer = await screen.findByRole('dialog', { name: 'Supplier detail' });
    expect(within(drawer).getByText('ORB-02 · Orbit Castings')).toBeInTheDocument();
    expect(getSupplier).toHaveBeenCalledWith('sup-2');
  });

  it('reports CSV row errors and resolves duplicate keys with merge or link', async () => {
    const user = userEvent.setup();
    const startCsvImport = vi
      .fn()
      .mockResolvedValueOnce({
        jobId: 'job-dup',
        entityType: 'part',
        background: false,
        stage: 'completed',
        totalRows: 1,
        processedRows: 1,
        created: 0,
        updated: 0,
        linked: 0,
        rejected: 1,
        errors: [
          {
            row: 2,
            message: 'Part number PN-100 already exists. Choose merge or link to continue.',
          },
        ],
      })
      .mockResolvedValueOnce({
        jobId: 'job-merge',
        entityType: 'part',
        background: false,
        stage: 'completed',
        totalRows: 1,
        processedRows: 1,
        created: 0,
        updated: 1,
        linked: 0,
        rejected: 0,
        errors: [],
      });
    const apiClient = baseClient({ startCsvImport });

    renderRegistry(apiClient);
    await screen.findByText('No parts in the registry yet');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Add multiple parts' }));

    const modal = await screen.findByRole('dialog', { name: 'Import parts' });
    fireEvent.change(within(modal).getByLabelText('CSV rows'), {
      target: { value: 'partNumber,name,ownerId\nPN-100,Bracket,acc-elena\n' },
    });
    await user.click(within(modal).getByRole('button', { name: 'Import CSV' }));

    expect(await within(modal).findByText('Duplicate records found')).toBeInTheDocument();
    expect(
      within(within(modal).getByRole('region', { name: 'Duplicate records' })).getByText(
        'Part number PN-100 already exists. Choose merge or link to continue.',
      ),
    ).toBeInTheDocument();

    await user.click(within(modal).getByRole('button', { name: 'Merge duplicates' }));
    await waitFor(() => {
      expect(startCsvImport).toHaveBeenLastCalledWith(
        expect.objectContaining({ duplicateStrategy: 'merge', entityType: 'part' }),
      );
    });
    expect(
      await screen.findByText('Imported 0 new record(s), updated 1, linked 0; 0 row(s) rejected.'),
    ).toBeInTheDocument();
  });

  it('shows background import progress above 1,000 rows and closes when complete', async () => {
    const user = userEvent.setup();
    const startCsvImport = vi.fn().mockResolvedValue({
      jobId: 'job-big',
      entityType: 'part',
      background: true,
      stage: 'queued',
      totalRows: 1500,
      processedRows: 0,
      created: 0,
      updated: 0,
      linked: 0,
      rejected: 0,
      errors: [],
    });
    const getCsvImportStatus = vi
      .fn()
      .mockResolvedValueOnce({
        jobId: 'job-big',
        entityType: 'part',
        background: true,
        stage: 'running',
        totalRows: 1500,
        processedRows: 750,
        created: 700,
        updated: 0,
        linked: 0,
        rejected: 50,
        errors: [],
      })
      .mockResolvedValueOnce({
        jobId: 'job-big',
        entityType: 'part',
        background: true,
        stage: 'completed',
        totalRows: 1500,
        processedRows: 1500,
        created: 1450,
        updated: 0,
        linked: 0,
        rejected: 50,
        errors: [],
      });
    const apiClient = baseClient({ startCsvImport, getCsvImportStatus });

    renderRegistry(apiClient);
    await screen.findByText('No parts in the registry yet');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Add multiple parts' }));
    const modal = await screen.findByRole('dialog', { name: 'Import parts' });

    const rows = ['partNumber,name,ownerId'];
    for (let index = 0; index < 1200; index += 1) {
      rows.push(`PN-${index},Part ${index},acc-elena`);
    }
    fireEvent.change(within(modal).getByLabelText('CSV rows'), {
      target: { value: rows.join('\n') },
    });
    expect(
      within(modal).getByText(/Files above 1,000 rows import in the background with progress/),
    ).toBeInTheDocument();

    await user.click(within(modal).getByRole('button', { name: 'Import CSV' }));
    expect(await within(modal).findByText('Importing 750 of 1500 rows')).toBeInTheDocument();

    expect(
      await within(modal).findByText('Import complete', undefined, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(
      within(within(modal).getByRole('region', { name: 'Import summary' })).getByText(
        '1450 created · 0 updated · 0 linked · 50 rejected',
      ),
    ).toBeInTheDocument();
    await user.click(within(modal).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Import parts' })).not.toBeInTheDocument();
  });

  it('recovers from a failed load with Retry and validates the add-part form', async () => {
    const user = userEvent.setup();
    const listParts = vi
      .fn()
      .mockRejectedValueOnce(new Error('Registry unavailable'))
      .mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
    const createPart = vi.fn().mockResolvedValue(PART);
    const apiClient = baseClient({ listParts, createPart });

    renderRegistry(apiClient);
    expect(await screen.findByRole('alert')).toHaveTextContent('Registry unavailable');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No parts in the registry yet')).toBeInTheDocument();

    const addButtons = screen.getAllByRole('button', { name: 'Add part' });
    await user.click(addButtons[0]!);
    const modal = await screen.findByRole('dialog', { name: 'Add part' });
    await user.click(within(modal).getByRole('button', { name: 'Add part' }));
    expect(await within(modal).findByText('Part number is required.')).toBeInTheDocument();

    await user.type(within(modal).getByLabelText('Part number'), 'PN-200');
    await user.type(within(modal).getByLabelText('Name'), 'Housing');
    await user.type(within(modal).getByLabelText('Owner'), 'acc-elena');
    await user.click(within(modal).getByRole('button', { name: 'Add part' }));

    await waitFor(() => {
      expect(createPart).toHaveBeenCalledWith(
        expect.objectContaining({
          partNumber: 'PN-200',
          name: 'Housing',
          lifecycleStatus: 'active',
        }),
      );
    });
    expect(await screen.findByText('Part added.')).toBeInTheDocument();
  });

  it('shows the Incorrect document badge, filters by it, and clears the flag with replacement evidence (FEAT-010)', async () => {
    const user = userEvent.setup();
    const clearCertificationDocument = vi
      .fn()
      .mockResolvedValue(certification({ id: 'cert-incorrect', documentStatus: 'accepted' }));
    const apiClient = baseClient({
      getCertificationWatchlist: vi
        .fn()
        .mockResolvedValue(watchlist([EXPIRING_ITEM, INCORRECT_ITEM])),
      getCertification: vi.fn().mockResolvedValue({
        certification: INCORRECT_CERT,
        supplier: SUPPLIER,
        linkedChanges: [],
      }),
      clearCertificationDocument,
    });

    renderRegistry(apiClient, '/registry?tab=certifications&status=incorrect');

    expect(await screen.findByText('ISO-BAD-03')).toBeInTheDocument();
    expect(screen.queryByText('ISO-EXP-01')).not.toBeInTheDocument();
    expect(screen.getAllByText('Incorrect document').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'ISO-BAD-03' }));
    const drawer = await screen.findByRole('dialog', { name: 'Certificate detail' });
    expect(within(drawer).getByText(/Wrong supplier/)).toBeInTheDocument();
    expect(within(drawer).getByText(/The evidence names Orbit Castings/)).toBeInTheDocument();
    expect(within(drawer).getByText(/Flagged.*acc-sam/)).toBeInTheDocument();
    expect(within(drawer).getByText('No')).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Clear incorrect document' }));
    const modal = await screen.findByRole('dialog', { name: 'Clear incorrect document' });
    const evidence = within(modal).getByLabelText('Replacement evidence link');
    await user.type(evidence, 'https://docs.example/cert-1.pdf');
    await user.click(within(modal).getByRole('button', { name: 'Clear flag' }));
    expect(
      await within(modal).findByText(
        'The replacement evidence must differ from the flagged evidence.',
      ),
    ).toBeInTheDocument();

    await user.clear(evidence);
    await user.type(evidence, 'https://docs.example/replacement.pdf');
    await user.click(within(modal).getByRole('button', { name: 'Clear flag' }));

    await waitFor(() => {
      expect(clearCertificationDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          certificationId: 'cert-incorrect',
          evidenceUrl: 'https://docs.example/replacement.pdf',
        }),
      );
    });
    expect(await screen.findByText('Incorrect document flag cleared.')).toBeInTheDocument();
  });

  it('adds a part with an existing supplier and selects owner via UserPicker', async () => {
    const user = userEvent.setup();
    const createPart = vi.fn().mockResolvedValue(PART);
    const linkSupplier = vi.fn().mockResolvedValue({ id: 'link-1' });
    const searchUsers = vi
      .fn()
      .mockResolvedValue([{ accountId: 'acc-elena', displayName: 'Elena Rossi' }]);
    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
      listSuppliers: vi
        .fn()
        .mockResolvedValue({ items: [SUPPLIER], total: 1, limit: 100, offset: 0 }),
      createPart,
      linkSupplier,
      searchUsers,
    });

    renderRegistry(apiClient);
    const addButtons = await screen.findAllByRole('button', { name: 'Add part' });
    await user.click(addButtons[0]!);
    const modal = await screen.findByRole('dialog', { name: 'Add part' });

    await user.type(within(modal).getByLabelText('Part number'), 'PN-300');
    await user.type(within(modal).getByLabelText('Name'), 'Coolant Manifold');

    const ownerInput = within(modal).getByLabelText('Owner');
    await user.click(ownerInput);
    await user.clear(ownerInput);
    await user.type(ownerInput, 'Elena');
    await user.click(await screen.findByRole('option', { name: /Elena Rossi/ }));

    await user.click(within(modal).getByRole('button', { name: 'Add supplier' }));
    await user.click(within(modal).getByRole('button', { name: 'Add part' }));

    await waitFor(() => {
      expect(createPart).toHaveBeenCalledWith(
        expect.objectContaining({
          partNumber: 'PN-300',
          name: 'Coolant Manifold',
          ownerId: 'acc-elena',
        }),
      );
      expect(linkSupplier).toHaveBeenCalledWith(
        expect.objectContaining({
          partId: 'part-1',
          supplierId: 'sup-1',
          role: 'primary',
          status: 'active',
        }),
      );
    });
  });

  it('edits part, supplier, and certification records, unlinks a supplier, and locks superseded certs', async () => {
    const user = userEvent.setup();
    const updatePart = vi.fn().mockResolvedValue({ ...PART, name: 'Updated Bracket' });
    const updateSupplier = vi.fn().mockResolvedValue({
      ...SUPPLIER,
      contactName: 'Dana Holt',
      contactEmail: 'dana@acme.example',
    });
    const updateCertification = vi
      .fn()
      .mockResolvedValue(certification({ certificateNumber: 'ISO-2025-99' }));
    const unlinkSupplier = vi.fn().mockResolvedValue({ deleted: true, linkId: 'link-1' });
    const supersededCert = certification({
      id: 'cert-superseded',
      status: 'superseded',
      effectiveStatus: 'superseded',
    });

    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({ items: [PART], total: 1, limit: 25, offset: 0 }),
      getPart: vi.fn().mockResolvedValue({
        ...PART_DETAIL,
        missingSupplier: false,
        suppliers: [
          {
            id: 'link-1',
            partId: 'part-1',
            supplierId: 'sup-1',
            supplierCode: 'ACM-01',
            supplierName: 'Acme Precision',
            supplierStatus: 'approved',
            role: 'primary',
            status: 'active',
          },
        ],
      }),
      listSuppliers: vi
        .fn()
        .mockResolvedValue({ items: [SUPPLIER], total: 1, limit: 25, offset: 0 }),
      getCertificationWatchlist: vi.fn().mockResolvedValue(watchlist([EXPIRING_ITEM])),
      getCertification: vi
        .fn()
        .mockResolvedValueOnce({
          certification: EXPIRING_CERT,
          supplier: SUPPLIER,
          linkedChanges: [],
        })
        .mockResolvedValueOnce({
          certification: supersededCert,
          supplier: SUPPLIER,
          linkedChanges: [],
        }),
      updatePart,
      updateSupplier,
      updateCertification,
      unlinkSupplier,
      resolveUsers: vi
        .fn()
        .mockResolvedValue({ 'acc-elena': 'Elena Rossi', 'acc-sam': 'Sam Haddad' }),
    });

    renderRegistry(apiClient);

    // Edit part & unlink supplier
    await user.click(await screen.findByRole('button', { name: 'PN-100' }));
    const partDrawer = await screen.findByRole('dialog', { name: 'Part detail' });
    await user.click(within(partDrawer).getByRole('button', { name: 'Edit part' }));
    const editPartModal = await screen.findByRole('dialog', { name: 'Edit part' });
    const nameInput = within(editPartModal).getByLabelText('Name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Updated Bracket');
    await user.click(within(editPartModal).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(updatePart).toHaveBeenCalledWith(
        expect.objectContaining({ partId: 'part-1', name: 'Updated Bracket' }),
      );
    });

    await user.click(within(partDrawer).getByRole('button', { name: 'Unlink Acme Precision' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Unlink supplier' });
    await user.click(within(confirmDialog).getByRole('button', { name: 'Unlink supplier' }));
    await waitFor(() => {
      expect(unlinkSupplier).toHaveBeenCalledWith(expect.objectContaining({ linkId: 'link-1' }));
    });
    await user.click(within(partDrawer).getByRole('button', { name: 'Close' }));

    // Edit supplier
    await user.click(screen.getByRole('tab', { name: 'Suppliers' }));
    await user.click(await screen.findByRole('button', { name: 'ACM-01' }));
    const supplierDrawer = await screen.findByRole('dialog', { name: 'Supplier detail' });
    await user.click(within(supplierDrawer).getByRole('button', { name: 'Edit supplier' }));
    const editSupplierModal = await screen.findByRole('dialog', { name: 'Edit supplier' });
    await user.click(within(editSupplierModal).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(updateSupplier).toHaveBeenCalledWith(
        expect.objectContaining({ supplierId: 'sup-1', supplierCode: 'ACM-01' }),
      );
    });
    await user.click(within(supplierDrawer).getByRole('button', { name: 'Close' }));

    // Edit certification + resolved verifier name
    await user.click(screen.getByRole('tab', { name: 'Certifications' }));
    await user.click(await screen.findByRole('button', { name: 'ISO-EXP-01' }));
    const certDrawer = await screen.findByRole('dialog', { name: 'Certificate detail' });
    expect(await within(certDrawer).findByText(/Sam Haddad/)).toBeInTheDocument();
    await user.click(within(certDrawer).getByRole('button', { name: 'Edit certificate' }));
    const editCertModal = await screen.findByRole('dialog', { name: 'Edit certificate' });
    const certNumInput = within(editCertModal).getByLabelText('Certificate number');
    await user.clear(certNumInput);
    await user.type(certNumInput, 'ISO-2025-99');
    await user.click(within(editCertModal).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(updateCertification).toHaveBeenCalledWith(
        expect.objectContaining({
          certificationId: 'cert-expiring',
          certificateNumber: 'ISO-2025-99',
        }),
      );
    });
  });

  it('opens pre-filled Add certificate from Missing rows and filters Certifications by scope', async () => {
    const user = userEvent.setup();
    const partCertItem = {
      status: 'valid' as const,
      effectiveStatus: 'valid' as const,
      documentStatus: 'accepted' as const,
      certification: certification({
        id: 'cert-part-1',
        certificationType: 'rohs',
        certificateNumber: 'ROHS-991',
        scope: 'part',
        partId: 'part-1',
        supplierId: undefined,
      }),
      supplierId: '',
      partId: 'part-1',
      partNumber: 'PN-100',
      expiresAt: '2027-06-01',
      daysUntilExpiry: 180,
    };

    const apiClient = baseClient({
      listSuppliers: vi
        .fn()
        .mockResolvedValue({ items: [SUPPLIER], total: 1, limit: 100, offset: 0 }),
      getCertificationWatchlist: vi
        .fn()
        .mockResolvedValue(watchlist([EXPIRING_ITEM, MISSING_ITEM, partCertItem])),
    });

    renderRegistry(apiClient, '/registry?tab=certifications');
    expect(await screen.findByText('ROHS-991')).toBeInTheDocument();
    expect(screen.getByText('ISO-EXP-01')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Applies to' })).toBeInTheDocument();
    const partRow = screen.getByRole('button', { name: 'ROHS-991' }).closest('tr')!;
    expect(within(partRow).getByText('Part')).toBeInTheDocument();
    expect(within(partRow).getByText('PN-100')).toBeInTheDocument();
    const supplierRow = screen.getByRole('button', { name: 'ISO-EXP-01' }).closest('tr')!;
    expect(within(supplierRow).getByText('Supplier')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filter by certificate scope' }));
    await user.click(screen.getByRole('option', { name: 'Part' }));
    expect(screen.getByText('ROHS-991')).toBeInTheDocument();
    expect(screen.queryByText('ISO-EXP-01')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filter by certificate scope' }));
    await user.click(screen.getByRole('option', { name: 'All scopes' }));

    const missingRow = screen.getByRole('button', { name: 'No certificate' }).closest('tr')!;
    await user.click(within(missingRow).getByRole('button', { name: 'Add certificate' }));
    const certModal = await screen.findByRole('dialog', { name: 'Add certificate' });
    expect(within(certModal).getByRole('button', { name: 'Certificate scope' })).toHaveTextContent(
      'Supplier',
    );
  });

  it('verifies unverified certificates when evidence is present and disables Verify when missing', async () => {
    const user = userEvent.setup();
    const unverifiedNoEvidence = certification({
      id: 'cert-unv-no-ev',
      certificateNumber: 'ISO-UNV-01',
      status: 'unverified',
      effectiveStatus: 'unverified',
      evidenceUrl: undefined,
      verifiedAt: undefined,
      verifiedBy: undefined,
      canClearGap: false,
    });
    const unverifiedWithEvidence = certification({
      id: 'cert-unv-with-ev',
      certificateNumber: 'ISO-UNV-02',
      status: 'unverified',
      effectiveStatus: 'unverified',
      evidenceUrl: 'https://docs.example/unverified.pdf',
      verifiedAt: undefined,
      verifiedBy: undefined,
      canClearGap: false,
    });
    const verifyCertification = vi
      .fn()
      .mockResolvedValue(certification({ id: 'cert-unv-with-ev', status: 'valid' }));

    const apiClient = baseClient({
      getCertificationWatchlist: vi.fn().mockResolvedValue(
        watchlist([
          {
            status: 'unverified',
            effectiveStatus: 'unverified',
            documentStatus: 'accepted',
            certification: unverifiedNoEvidence,
            supplierId: 'sup-1',
            supplierName: 'Acme Precision',
            expiresAt: '2027-06-01',
            daysUntilExpiry: 180,
          },
          {
            status: 'unverified',
            effectiveStatus: 'unverified',
            documentStatus: 'accepted',
            certification: unverifiedWithEvidence,
            supplierId: 'sup-1',
            supplierName: 'Acme Precision',
            expiresAt: '2027-06-01',
            daysUntilExpiry: 180,
          },
        ]),
      ),
      getCertification: vi
        .fn()
        .mockResolvedValueOnce({
          certification: unverifiedNoEvidence,
          supplier: SUPPLIER,
          linkedChanges: [],
        })
        .mockResolvedValueOnce({
          certification: unverifiedWithEvidence,
          supplier: SUPPLIER,
          linkedChanges: [],
        }),
      verifyCertification,
    });

    renderRegistry(apiClient, '/registry?tab=certifications');

    await user.click(await screen.findByRole('button', { name: 'ISO-UNV-01' }));
    const drawer1 = await screen.findByRole('dialog', { name: 'Certificate detail' });
    expect(within(drawer1).getByRole('button', { name: 'Verify certificate' })).toBeDisabled();
    expect(
      within(drawer1).getByText('Add an evidence URL before verifying this certificate.'),
    ).toBeInTheDocument();
    await user.click(within(drawer1).getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'ISO-UNV-02' }));
    const drawer2 = await screen.findByRole('dialog', { name: 'Certificate detail' });
    const verifyBtn = within(drawer2).getByRole('button', { name: 'Verify certificate' });
    expect(verifyBtn).toBeEnabled();
    await user.click(verifyBtn);

    await waitFor(() => {
      expect(verifyCertification).toHaveBeenCalledWith(
        expect.objectContaining({ certificationId: 'cert-unv-with-ev' }),
      );
    });
    expect(await screen.findByText('Certificate verified.')).toBeInTheDocument();
  });

  it('offers Verify this certificate now in Add certificate modal only when an evidence URL is entered', async () => {
    const user = userEvent.setup();
    const createCertification = vi.fn().mockResolvedValue(
      certification({
        id: 'cert-new-1',
        certificateNumber: 'ISO-NEW-1',
        status: 'unverified',
        effectiveStatus: 'unverified',
      }),
    );
    const verifyCertification = vi.fn().mockResolvedValue(
      certification({
        id: 'cert-new-1',
        certificateNumber: 'ISO-NEW-1',
        status: 'valid',
        effectiveStatus: 'valid',
      }),
    );

    const apiClient = baseClient({
      listSuppliers: vi.fn().mockResolvedValue({ items: [SUPPLIER], total: 1 }),
      createCertification,
      verifyCertification,
    });

    renderRegistry(apiClient, '/registry?tab=certifications');

    await user.click(await screen.findByRole('button', { name: 'Add certificate' }));
    const modal = await screen.findByRole('dialog', { name: 'Add certificate' });

    expect(
      within(modal).queryByRole('checkbox', { name: 'Verify this certificate now' }),
    ).not.toBeInTheDocument();

    await user.type(within(modal).getByLabelText('Certificate number'), 'ISO-NEW-1');
    await user.type(within(modal).getByLabelText('Issued on'), '2026-01-01');
    await user.type(within(modal).getByLabelText('Expires on'), '2028-01-01');
    await user.click(within(modal).getByRole('button', { name: 'Supplier' }));
    await user.click(screen.getByRole('option', { name: /Acme Precision/ }));
    await user.type(within(modal).getByLabelText('Evidence URL'), 'https://docs.example/new.pdf');

    const verifyCheckbox = within(modal).getByRole('checkbox', {
      name: 'Verify this certificate now',
    });
    expect(verifyCheckbox).not.toBeChecked();
    await user.click(verifyCheckbox);
    expect(verifyCheckbox).toBeChecked();

    await user.click(within(modal).getByRole('button', { name: 'Add certificate' }));

    await waitFor(() => {
      expect(createCertification).toHaveBeenCalledTimes(1);
      expect(verifyCertification).toHaveBeenCalledWith(
        expect.objectContaining({ certificationId: 'cert-new-1' }),
      );
    });
    expect(await screen.findByText('Certificate added.')).toBeInTheDocument();
  });

  it('displays linked Suppliers in the Parts table and Linked parts in the Suppliers table', async () => {
    const user = userEvent.setup();
    const partUnlinked: PartRecord = {
      ...PART,
      id: 'part-unlinked',
      partNumber: 'PN-000',
      name: 'Unlinked Gasket',
      linkedSuppliers: [],
      linkedSupplierCount: 0,
    };
    const partDual: PartRecord = {
      ...PART,
      linkedSuppliers: [
        {
          id: 'link-1',
          supplierId: 'sup-1',
          supplierCode: 'ACM-01',
          supplierName: 'Acme Precision',
          role: 'primary',
          status: 'active',
        },
        {
          id: 'link-2',
          supplierId: 'sup-2',
          supplierCode: 'ORB-02',
          supplierName: 'Orbit Castings',
          role: 'alternate',
          status: 'active',
        },
      ],
      linkedSupplierCount: 2,
    };
    const supplierWithParts: SupplierRecord = {
      ...SUPPLIER,
      linkedParts: [
        {
          id: 'link-1',
          partId: 'part-1',
          partNumber: 'PN-100',
          partName: 'Bracket assembly',
          role: 'primary',
          status: 'active',
        },
        {
          id: 'link-3',
          partId: 'part-2',
          partNumber: 'PN-200',
          partName: 'Housing',
          role: 'secondary',
          status: 'active',
        },
      ],
      linkedPartCount: 2,
    };
    const supplierNoParts: SupplierRecord = {
      ...SUPPLIER,
      id: 'sup-2',
      supplierCode: 'ORB-02',
      name: 'Orbit Castings',
      linkedParts: [],
      linkedPartCount: 0,
    };

    const apiClient = baseClient({
      listParts: vi.fn().mockResolvedValue({
        items: [partUnlinked, partDual],
        total: 2,
        limit: 25,
        offset: 0,
      }),
      listSuppliers: vi.fn().mockResolvedValue({
        items: [supplierWithParts, supplierNoParts],
        total: 2,
        limit: 25,
        offset: 0,
      }),
    });

    renderRegistry(apiClient);
    expect(await screen.findByText('PN-100')).toBeInTheDocument();
    const partsTable = screen.getByRole('table');
    expect(within(partsTable).getByRole('columnheader', { name: 'Suppliers' })).toBeInTheDocument();
    const unlinkedRow = screen.getByRole('button', { name: 'PN-000' }).closest('tr')!;
    expect(within(unlinkedRow).getByText('Missing supplier')).toBeInTheDocument();
    const dualRow = screen.getByRole('button', { name: 'PN-100' }).closest('tr')!;
    expect(within(dualRow).getByText('Acme Precision')).toBeInTheDocument();
    expect(within(dualRow).getByText('+1 more')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Suppliers' }));
    expect(await screen.findByText('ACM-01')).toBeInTheDocument();
    const suppliersTable = screen.getByRole('table');
    expect(
      within(suppliersTable).getByRole('columnheader', { name: 'Linked parts' }),
    ).toBeInTheDocument();
    const acmeRow = screen.getByRole('button', { name: 'ACM-01' }).closest('tr')!;
    expect(within(acmeRow).getByText('PN-100')).toBeInTheDocument();
    expect(within(acmeRow).getByText('+1 more')).toBeInTheDocument();
    const orbitRow = screen.getByRole('button', { name: 'ORB-02' }).closest('tr')!;
    expect(within(orbitRow).getAllByText('None')).toHaveLength(2);
  });
});
