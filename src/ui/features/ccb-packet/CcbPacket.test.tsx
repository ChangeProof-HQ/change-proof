import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { CcbPacket } from './CcbPacket';
import type { CcbPacketApiClient } from '../../api/client';
import type { PacketDocument } from '../../api/schemas';
import type { IssuePacketWithOverrideOptions } from './packet-override-client';

function makePacketDoc(overrides: Partial<PacketDocument> = {}): PacketDocument {
  return {
    packet: {
      id: 'pkt-1',
      changeId: 'ECO-104',
      version: 1,
      coverageRunId: 'run-1',
      status: 'issued',
      generatedBy: 'acc-darius',
      generatedAt: '2026-12-01T08:00:00Z',
      summary: 'Initial CCB packet for ECO-104.',
      createdAt: '2026-12-01T08:00:00Z',
    },
    change: {
      id: 'ECO-104',
      jiraIssueKey: 'ECO-104',
      title: 'Torque spec update',
      changeType: 'design',
      riskLevel: 'high',
      disposition: 'pending',
      status: 'in_review',
      ownerId: 'acc-maya',
      implementationDate: '2026-12-20',
    },
    part: {
      id: 'part-1',
      partNumber: 'PART-100',
      name: 'Drive Shaft',
      status: 'present',
    },
    coverageSummary: {
      changeId: 'ECO-104',
      artifactCount: 2,
      readableCount: 1,
      coveredCount: 1,
      undispositionedCount: 0,
      unreadableCount: 1,
      affectedCount: 1,
      notAffectedCount: 0,
      coveragePercent: 100,
      coverageThreshold: 80,
      meetsThreshold: true,
      openGapCount: 1,
      totalGapCount: 1,
      isComplete: false,
      coverageStatus: 'incomplete',
      packetBlocked: false,
      allNotAffectedWarning: false,
      certificateExpiryEvaluation: 'evaluated',
      isPartialCoverage: false,
      gaps: [],
      statementLines: ['1 of 1 readable artifacts covered.'],
    },
    coverageStatement: {
      headline: '1 of 2 artifacts checked (1 unreadable)',
      checkedSummary: '1 readable artifact dispositioned',
      notCheckedSummary: '0 readable artifacts pending',
      unreadableSummary: '1 artifact could not be read',
      unreadableArtifacts: [
        {
          id: 'art-2',
          artifactType: 'confluence_page',
          artifactRef: 'CONF-999',
          accessStatus: 'restricted',
          reason: 'User lacks Confluence page permission',
        },
      ],
      gaps: [
        {
          id: 'gap-1',
          runId: 'run-1',
          changeId: 'ECO-104',
          gapType: 'unreadable_artifact',
          artifactRef: 'CONF-999',
          description: 'Restricted page requires review',
          severity: 'high',
          status: 'open',
          createdAt: '2026-12-01T08:00:00Z',
        },
      ],
      lines: [],
    },
    isConditional: true,
    conditionalReasons: ['1 open gap(s)', '1 unreadable artifact(s)'],
    isRetrospective: false,
    isSuperseded: false,
    supersededReasons: [],
    artifactSummary: [
      {
        id: 'art-1',
        artifactType: 'confluence_page',
        artifactRef: 'CONF-101',
        title: 'Assembly SOP',
        relationships: ['documents'],
        accessStatus: 'available',
        disposition: 'affected',
        severity: 'high',
        ownerId: 'acc-maya',
        evidenceUrl: 'https://example.atlassian.net/wiki/pages/101',
      },
      {
        id: 'art-2',
        artifactType: 'confluence_page',
        artifactRef: 'CONF-999',
        title: 'SECRET TITLE MUST NOT RENDER',
        relationships: ['references'],
        accessStatus: 'restricted',
        disposition: 'unknown',
        severity: 'high',
        evidenceUrl: 'https://secret.example.com',
      },
    ],
    totalArtifactCount: 2,
    registerTruncated: false,
    evidenceLinks: [],
    confluenceStatus: 'not_configured',
    ...overrides,
  };
}

function renderPacket(
  apiClient: CcbPacketApiClient,
  issueKey = 'ECO-104',
  issuePacketWithOverride?: (
    changeId: string,
    packetId: string | undefined,
    options: IssuePacketWithOverrideOptions,
  ) => Promise<PacketDocument>,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={[`/changes/${issueKey}/packet`]}>
          <Routes>
            <Route
              path="/changes/:issueKey/packet"
              element={
                <CcbPacket
                  apiClient={apiClient}
                  {...(issuePacketWithOverride ? { issuePacketWithOverride } : {})}
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** Controlled promise so async mutations can be held in their pending state for assertions. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const EXPORT_RESULT = {
  packetId: 'pkt-1',
  version: 1,
  fileName: 'ECO-104-packet-v1.pdf',
  mimeType: 'application/pdf',
  contentBase64: 'JVBERi0xLjQK',
  byteLength: 10,
  linkCount: 1,
};

function makeApiClient(overrides: Partial<CcbPacketApiClient>, doc: PacketDocument) {
  return {
    getPacket: vi.fn().mockResolvedValue(doc),
    listPackets: vi.fn().mockResolvedValue([doc.packet]),
    generatePacket: vi.fn().mockResolvedValue(doc),
    issuePacket: vi.fn().mockResolvedValue(doc),
    exportPacketPdf: vi.fn().mockResolvedValue(EXPORT_RESULT),
    listApprovals: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    recordApproval: vi.fn(),
    ...overrides,
  } satisfies CcbPacketApiClient;
}

describe('CcbPacket (FEAT-004, FEAT-005, 03-ccb-packet.md, NFR-031, NFR-034)', () => {
  it('renders coverage statement, conditional banner, redacts restricted artifact title, and records approval', async () => {
    const user = userEvent.setup();
    const doc = makePacketDoc();
    const recordApproval = vi.fn().mockResolvedValue({
      approval: {
        id: 'appr-1',
        changeId: 'ECO-104',
        packetId: 'pkt-1',
        approverId: 'acc-darius',
        role: 'quality',
        decision: 'approved',
        comment: 'Approved with condition.',
        decidedAt: '2026-12-01T09:00:00Z',
        packetVersion: 1,
        createdAt: '2026-12-01T09:00:00Z',
      },
      deduplicated: false,
      changeStatusUpdated: true,
      auditEventId: 'evt-1',
    });

    const apiClient = makeApiClient({ recordApproval }, doc);

    renderPacket(apiClient);

    expect(await screen.findByText('1 of 2 artifacts checked (1 unreadable)')).toBeInTheDocument();
    expect(screen.getByText('Conditional packet')).toBeInTheDocument();
    expect(screen.getByText('1 unreadable artifact')).toBeInTheDocument();
    expect(screen.getByText('Assembly SOP')).toBeInTheDocument();
    expect(screen.queryByText('SECRET TITLE MUST NOT RENDER')).not.toBeInTheDocument();
    expect(screen.getAllByText('CONF-999').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByLabelText('Board role'));
    await user.click(screen.getByRole('option', { name: 'Quality' }));
    await user.type(screen.getByLabelText('Approval comment'), 'Approved with condition.');
    await user.click(screen.getByRole('button', { name: 'Record approval' }));

    await waitFor(() => {
      expect(recordApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          changeId: 'ECO-104',
          role: 'quality',
          decision: 'approved',
          comment: 'Approved with condition.',
        }),
      );
    });
  });

  it('exposes both packet tables with an accessible name, column headers, and row headers', async () => {
    const doc = makePacketDoc();
    const apiClient = makeApiClient({}, doc);

    const { container } = renderPacket(apiClient);

    await screen.findByText('Coverage statement');
    expect(
      screen.getByText('Artifact register summary for packet v1', { selector: 'caption' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Coverage gaps recorded for packet v1', { selector: 'caption' }),
    ).toBeInTheDocument();
    // 5 artifact-table headers + 5 gap-table headers.
    expect(screen.getAllByRole('columnheader')).toHaveLength(10);
    // One row header per row's first column: 2 artifact rows + 1 gap row.
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);
    // The external reference glyph is a semantic Atlassian icon, not a text arrow.
    expect(
      container.querySelector('.cp-packet-artifact-title-row .cp-icon svg'),
    ).toBeInTheDocument();
  });

  it('announces the loading skeleton as busy', async () => {
    const apiClient = makeApiClient(
      { getPacket: vi.fn().mockImplementation(() => new Promise(() => {})) },
      makePacketDoc(),
    );

    renderPacket(apiClient);

    expect(screen.getByLabelText('Loading packet')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Coverage statement')).not.toBeInTheDocument();
  });

  it('renders the blocked banner and disables decision controls when the packet is blocked', async () => {
    const doc = makePacketDoc({
      coverageSummary: {
        ...makePacketDoc().coverageSummary,
        packetBlocked: true,
      },
    });
    const apiClient = makeApiClient({}, doc);

    renderPacket(apiClient);

    expect(await screen.findByText('Packet blocked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
  });

  it('renders the unreadable-artifact banner independently of the open-gap conditional state', async () => {
    const doc = makePacketDoc({ isConditional: false, conditionalReasons: [] });
    const apiClient = makeApiClient({}, doc);

    renderPacket(apiClient);

    expect(await screen.findByText('1 unreadable artifact')).toBeInTheDocument();
    expect(screen.queryByText('Conditional packet')).not.toBeInTheDocument();
    // The reason renders in the banner and in the coverage statement's unreadable list.
    expect(screen.getAllByText(/User lacks Confluence page permission/).length).toBeGreaterThan(0);
  });

  it('renders the empty state and generate action when no packet exists', async () => {
    const getPacket = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('No packet found for this change.'), { code: 'NOT_FOUND' }),
      );
    const generatePacket = vi.fn().mockResolvedValue(makePacketDoc());
    const apiClient = makeApiClient({ getPacket, generatePacket }, makePacketDoc());

    renderPacket(apiClient);

    expect(await screen.findByText('No CCB packet generated yet')).toBeInTheDocument();
    expect(screen.queryByText('Coverage statement')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate packet' })).toBeInTheDocument();
  });

  it('renders the superseded banner, disabled decisions, and a working export', async () => {
    const user = userEvent.setup();
    const doc = makePacketDoc({
      packet: { ...makePacketDoc().packet, status: 'superseded' },
      isSuperseded: true,
      supersededReasons: ['Artifact register modified after packet issue'],
    });
    const exportPacketPdf = vi.fn().mockResolvedValue(EXPORT_RESULT);
    const apiClient = makeApiClient({ exportPacketPdf }, doc);

    renderPacket(apiClient);

    expect(await screen.findByText('Superseded packet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Export packet' }));
    await waitFor(() => {
      expect(exportPacketPdf).toHaveBeenCalledTimes(1);
    });
    expect(exportPacketPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        changeId: 'ECO-104',
        version: 1,
      }),
    );
    expect(exportPacketPdf.mock.calls[0]?.[0]).not.toHaveProperty('packetVersion');
    expect(await screen.findByText('Exported ECO-104-packet-v1.pdf.')).toBeInTheDocument();
  });

  it('renders a spinner on the export action while the PDF generates', async () => {
    const user = userEvent.setup();
    const exportGate = deferred<unknown>();
    const exportPacketPdf = vi.fn().mockReturnValue(exportGate.promise);
    const apiClient = makeApiClient({ exportPacketPdf }, makePacketDoc());

    const { container } = renderPacket(apiClient);

    await screen.findByText('Coverage statement');
    await user.click(screen.getByRole('button', { name: 'Export packet' }));

    const exportButton = screen.getByRole('button', { name: /Generating PDF/ });
    expect(exportButton).toBeDisabled();
    expect(container.querySelector('.cp-packet-spinner')).toBeInTheDocument();

    exportGate.resolve(EXPORT_RESULT);
    expect(await screen.findByText('Exported ECO-104-packet-v1.pdf.')).toBeInTheDocument();
    await waitFor(() => {
      expect(container.querySelector('.cp-packet-spinner')).not.toBeInTheDocument();
    });
  });

  it('disables the generate confirmation while the packet generates', async () => {
    const user = userEvent.setup();
    const doc = makePacketDoc({
      packet: { ...makePacketDoc().packet, status: 'superseded' },
      isSuperseded: true,
    });
    const generateGate = deferred<PacketDocument>();
    const generatePacket = vi.fn().mockReturnValue(generateGate.promise);
    const apiClient = makeApiClient({ generatePacket }, doc);

    renderPacket(apiClient);

    await screen.findByText('Superseded packet');
    const [generateButton] = screen.getAllByRole('button', { name: 'Generate new version' });
    expect(generateButton).toBeDefined();
    await user.click(generateButton!);

    const confirmButton = screen.getByRole('button', { name: 'Generate packet' });
    await user.click(confirmButton);

    expect(generatePacket).toHaveBeenCalledTimes(1);
    expect(confirmButton).toBeDisabled();

    generateGate.resolve(doc);
  });

  it('disables the approval form while the decision submits', async () => {
    const user = userEvent.setup();
    const approvalGate = deferred<unknown>();
    const recordApproval = vi.fn().mockReturnValue(approvalGate.promise);
    const apiClient = makeApiClient({ recordApproval }, makePacketDoc());

    renderPacket(apiClient);

    await screen.findByText('Coverage statement');
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByLabelText('Board role'));
    await user.click(screen.getByRole('option', { name: 'Quality' }));
    await user.type(screen.getByLabelText('Approval comment'), 'Approved with condition.');
    await user.click(screen.getByRole('button', { name: 'Record approval' }));

    const submitButton = screen.getByRole('button', { name: 'Submitting…' });
    expect(submitButton).toBeDisabled();
    expect(screen.getByLabelText('Board role')).toBeDisabled();
    expect(screen.getByLabelText('Approval comment')).toBeDisabled();

    approvalGate.resolve({
      approval: {
        id: 'appr-1',
        changeId: 'ECO-104',
        packetId: 'pkt-1',
        approverId: 'acc-darius',
        role: 'quality',
        decision: 'approved',
        comment: 'Approved with condition.',
        decidedAt: '2026-12-01T09:00:00Z',
        packetVersion: 1,
        createdAt: '2026-12-01T09:00:00Z',
      },
      deduplicated: false,
      changeStatusUpdated: true,
      auditEventId: 'evt-1',
    });
  });

  it('renders inline validation errors when role or comment are missing', async () => {
    const user = userEvent.setup();
    const recordApproval = vi.fn();
    const apiClient = makeApiClient({ recordApproval }, makePacketDoc());

    renderPacket(apiClient);

    await screen.findByText('Coverage statement');
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Record approval' }));

    expect(await screen.findByText('Select your board role.')).toBeInTheDocument();
    expect(screen.getByText('Enter an approval comment.')).toBeInTheDocument();
    expect(recordApproval).not.toHaveBeenCalled();
  });

  it('renders permission denied without packet content on FORBIDDEN error', async () => {
    const err = Object.assign(new Error('You do not have permission.'), { code: 'FORBIDDEN' });
    const apiClient = makeApiClient({ getPacket: vi.fn().mockRejectedValue(err) }, makePacketDoc());

    renderPacket(apiClient);

    expect(await screen.findByText('Permission denied')).toBeInTheDocument();
    expect(screen.queryByText('Coverage statement')).not.toBeInTheDocument();
  });

  it('renders Board approval checklist with overdue indicator and Issue packet modal', async () => {
    const user = userEvent.setup();
    const issuePacket = vi.fn().mockResolvedValue(
      makePacketDoc({
        packet: {
          ...makePacketDoc().packet,
          status: 'issued',
          requiredRoles: [
            { role: 'engineering', required: true },
            { role: 'quality', required: true },
          ],
          approvalDueAt: '2026-12-10T23:59:59.000Z',
        },
      }),
    );

    const draftDoc = makePacketDoc({
      packet: {
        ...makePacketDoc().packet,
        status: 'draft',
      },
    });

    renderPacket(makeApiClient({ issuePacket }, draftDoc));

    await screen.findByText('Coverage statement');
    await user.click(screen.getByRole('button', { name: 'Issue packet' }));
    expect(await screen.findByText('Issue CCB packet for board voting')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm & Issue packet' }));

    await waitFor(() => {
      expect(issuePacket).toHaveBeenCalledWith(
        'ECO-104',
        'pkt-1',
        expect.objectContaining({
          requiredRoles: expect.arrayContaining([
            expect.objectContaining({ role: 'engineering', required: true }),
          ]),
          approvalDueAt: expect.stringMatching(/T23:59:59\.000Z$/),
        }),
      );
    });

    const overdueIssuedDoc = makePacketDoc({
      packet: {
        ...makePacketDoc().packet,
        status: 'issued',
        requiredRoles: [
          { role: 'engineering', required: true },
          { role: 'quality', required: true },
        ],
        approvalDueAt: '2020-01-01T23:59:59.000Z',
      },
    });
    renderPacket(makeApiClient({}, overdueIssuedDoc));
    expect(
      await screen.findByText(/Board approval checklist \(0 of 2 required\)/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Overdue \(due 2020-01-01\)/)).toBeInTheDocument();
  });

  it('blocks issuing a stale draft until a reason is recorded, then issues with the override (FEAT-011)', async () => {
    const user = userEvent.setup();
    const base = makePacketDoc();
    const staleDraft = makePacketDoc({
      packet: { ...base.packet, status: 'draft' },
      coverageSummary: { ...base.coverageSummary, coverageStatus: 'stale', packetBlocked: true },
    });
    const issuePacketWithOverride = vi.fn().mockResolvedValue({
      ...staleDraft,
      packet: { ...staleDraft.packet, status: 'issued' },
    });
    const apiClient = makeApiClient({}, staleDraft);

    renderPacket(apiClient, 'ECO-104', issuePacketWithOverride);

    expect(await screen.findByText('Stale assessment')).toBeInTheDocument();
    expect(screen.queryByText('Packet blocked')).not.toBeInTheDocument();

    const overrideButtons = screen.getAllByRole('button', { name: 'Override & issue' });
    await user.click(overrideButtons[0]!);

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Override the stale assessment and issue this packet',
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Record override & issue' }));
    expect(
      screen.getByText('Record why the board accepts the stale register (at least 10 characters).'),
    ).toBeInTheDocument();
    expect(issuePacketWithOverride).not.toHaveBeenCalled();

    const reason =
      'Board accepted the stale register at the 4 December meeting after reviewing the delta.';
    await user.type(screen.getByLabelText('Override reason'), reason);
    await user.click(screen.getByRole('button', { name: 'Record override & issue' }));

    await waitFor(() => {
      expect(issuePacketWithOverride).toHaveBeenCalledWith(
        'ECO-104',
        'pkt-1',
        expect.objectContaining({ staleOverrideReason: reason }),
      );
    });
    expect(apiClient.issuePacket).not.toHaveBeenCalled();
  });

  it('keeps voting open on a stale packet that was already issued with an override', async () => {
    const base = makePacketDoc();
    const staleIssued = makePacketDoc({
      packet: { ...base.packet, status: 'issued' },
      coverageSummary: { ...base.coverageSummary, coverageStatus: 'stale', packetBlocked: true },
    });

    renderPacket(makeApiClient({}, staleIssued));

    expect(await screen.findByText('Stale assessment')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
  });
});
