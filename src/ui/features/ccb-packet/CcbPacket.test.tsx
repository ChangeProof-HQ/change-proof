import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { CcbPacket } from './CcbPacket';
import type { CcbPacketApiClient } from './ccbPacketApi';
import type { PacketDocument } from './ccbPacketSchema';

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

function renderPacket(apiClient: CcbPacketApiClient, issueKey = 'ECO-104') {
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
              element={<CcbPacket apiClient={apiClient} />}
            />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('CcbPacket (FEAT-004, FEAT-005, 03-ccb-packet.md, NFR-034)', () => {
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

    const apiClient: CcbPacketApiClient = {
      getPacket: vi.fn().mockResolvedValue(doc),
      listPackets: vi.fn().mockResolvedValue([doc.packet]),
      generatePacket: vi.fn().mockResolvedValue(doc),
      issuePacket: vi.fn().mockResolvedValue(doc),
      exportPacketPdf: vi.fn().mockResolvedValue({
        packetId: 'pkt-1',
        version: 1,
        fileName: 'ECO-104-packet-v1.pdf',
        mimeType: 'application/pdf',
        contentBase64: 'JVBERi0xLjQK',
        byteLength: 10,
        linkCount: 1,
      }),
      listApprovals: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      recordApproval,
      resolveUsers: vi.fn().mockResolvedValue({ 'acc-maya': 'Maya Lin', 'acc-darius': 'Darius' }),
    };

    renderPacket(apiClient);

    expect(await screen.findByText('1 of 2 artifacts checked (1 unreadable)')).toBeInTheDocument();
    expect(screen.getByText(/Conditional packet/i)).toBeInTheDocument();
    expect(screen.getByText('Assembly SOP')).toBeInTheDocument();
    expect(screen.queryByText('SECRET TITLE MUST NOT RENDER')).not.toBeInTheDocument();
    expect(screen.getAllByText('CONF-999').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.selectOptions(screen.getByLabelText('Board role'), 'quality');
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

  it('renders superseded banner and exports PDF', async () => {
    const user = userEvent.setup();
    const doc = makePacketDoc({
      packet: {
        ...makePacketDoc().packet,
        status: 'superseded',
      },
      isSuperseded: true,
      supersededReasons: ['Artifact register modified after packet issue'],
    });
    const exportPacketPdf = vi.fn().mockResolvedValue({
      packetId: 'pkt-1',
      version: 1,
      fileName: 'ECO-104-packet-v1.pdf',
      mimeType: 'application/pdf',
      contentBase64: 'JVBERi0xLjQK',
      byteLength: 10,
      linkCount: 1,
    });

    const apiClient: CcbPacketApiClient = {
      getPacket: vi.fn().mockResolvedValue(doc),
      listPackets: vi.fn().mockResolvedValue([doc.packet]),
      generatePacket: vi.fn().mockResolvedValue(doc),
      issuePacket: vi.fn().mockResolvedValue(doc),
      exportPacketPdf,
      listApprovals: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      recordApproval: vi.fn(),
    };

    renderPacket(apiClient);

    expect(await screen.findByText('Superseded packet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Export packet' }));
    await waitFor(() => {
      expect(exportPacketPdf).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('Exported ECO-104-packet-v1.pdf.')).toBeInTheDocument();
  });

  it('renders permission denied without packet content on FORBIDDEN error', async () => {
    const err = Object.assign(new Error('You do not have permission.'), { code: 'FORBIDDEN' });
    const apiClient: CcbPacketApiClient = {
      getPacket: vi.fn().mockRejectedValue(err),
      listPackets: vi.fn(),
      generatePacket: vi.fn(),
      issuePacket: vi.fn(),
      exportPacketPdf: vi.fn(),
      listApprovals: vi.fn(),
      recordApproval: vi.fn(),
    };

    renderPacket(apiClient);

    expect(await screen.findByText('Permission denied')).toBeInTheDocument();
    expect(screen.queryByText('Coverage statement')).not.toBeInTheDocument();
  });
});
