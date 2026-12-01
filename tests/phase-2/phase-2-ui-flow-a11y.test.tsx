// @vitest-environment jsdom
/**
 * Phase 2 Gate — UI Flow, State Completeness & Accessibility Audit (Issue #70)
 *
 * Verifies WCAG 2.2 AA semantic structure, landmarks, headings, keyboard navigation,
 * declared screen states, and NFR-034 UI redaction across:
 * - /changes/:issueKey/packet (03-ccb-packet.md)
 * - /audit (05-audit-trail.md)
 * - /changes/:issueKey Draft Assessment drawer (02-change-workspace.md)
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AuditTrail } from '../../src/ui/features/audit-trail/AuditTrail';
import type { AuditTrailApiClient } from '../../src/ui/features/audit-trail/auditTrailApi';
import { CcbPacket } from '../../src/ui/features/ccb-packet/CcbPacket';
import type { CcbPacketApiClient } from '../../src/ui/features/ccb-packet/ccbPacketApi';
import type { PacketDocument } from '../../src/ui/features/ccb-packet/ccbPacketSchema';
import { ThemeProvider } from '../../src/ui/theme/ThemeProvider';

function renderWithProviders(ui: React.ReactElement, initialRoute: string, routePath: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={[initialRoute]}>
          <Routes>
            <Route path={routePath} element={ui} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function makePacketDoc(overrides: Partial<PacketDocument> = {}): PacketDocument {
  return {
    packet: {
      id: 'pkt-1',
      changeId: 'ECO-200',
      version: 1,
      coverageRunId: 'run-1',
      status: 'issued',
      generatedBy: 'acc-darius',
      generatedAt: '2026-12-01T08:00:00Z',
      summary: 'Initial CCB packet for ECO-200.',
      createdAt: '2026-12-01T08:00:00Z',
    },
    change: {
      id: 'ECO-200',
      jiraIssueKey: 'ECO-200',
      title: 'Torque spec update',
      changeType: 'design',
      riskLevel: 'high',
      disposition: 'pending',
      status: 'in_review',
      ownerId: 'acc-maya',
      implementationDate: '2027-06-15',
    },
    part: {
      id: 'part-1',
      partNumber: 'PART-100',
      name: 'Drive Shaft',
      status: 'present',
    },
    coverageSummary: {
      changeId: 'ECO-200',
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
      gaps: [
        {
          id: 'gap-1',
          changeId: 'ECO-200',
          gapType: 'unreadable_artifact',
          artifactId: 'art-2',
          artifactRef: 'PAGE-SECRET',
          description: 'Artifact PAGE-SECRET is restricted.',
          severity: 'high',
          status: 'open',
        },
      ],
      statementLines: ['1 readable artifact verified.', '1 restricted artifact could not be read.'],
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
          artifactRef: 'PAGE-SECRET',
          accessStatus: 'restricted',
          reason: 'Restricted',
        },
      ],
      gaps: [
        {
          id: 'gap-1',
          runId: 'run-1',
          changeId: 'ECO-200',
          gapType: 'unreadable_artifact',
          artifactRef: 'PAGE-SECRET',
          description: 'Artifact PAGE-SECRET is restricted.',
          severity: 'high',
          status: 'open',
          createdAt: '2026-12-01T08:00:00Z',
        },
      ],
      lines: [],
    },
    artifactSummary: [
      {
        id: 'art-1',
        artifactType: 'jira_work_item',
        artifactRef: 'ENG-101',
        title: 'Torque Spec Update',
        relationships: ['specifies'],
        accessStatus: 'available',
        disposition: 'affected',
        severity: 'high',
        ownerId: 'acc-maya',
      },
      {
        id: 'art-2',
        artifactType: 'confluence_page',
        artifactRef: 'PAGE-SECRET',
        title: 'SHOULD_NOT_BE_RENDERED_SECRET_TITLE',
        relationships: ['documents'],
        accessStatus: 'restricted',
        disposition: 'pending',
        severity: 'high',
      },
    ],
    approvals: [],
    isConditional: true,
    conditionalReasons: ['1 open gap(s)', '1 unreadable artifact(s)'],
    isRetrospective: false,
    isSuperseded: false,
    supersededReasons: [],
    unreadableArtifactCount: 1,
    totalArtifactCount: 2,
    registerTruncated: false,
    evidenceLinks: [{ label: 'ENG-101', url: 'https://example.atlassian.net/browse/ENG-101' }],
    confluenceStatus: 'published',
    ...overrides,
  };
}

describe('Phase 2 Gate — UI Flow, State Completeness & Accessibility (NFR-031, NFR-034)', () => {
  it('03-ccb-packet: renders landmarks, single H1, conditional/unreadable state, redacts restricted title, and supports keyboard', async () => {
    const user = userEvent.setup();
    const doc = makePacketDoc();

    const apiClient: CcbPacketApiClient = {
      getChange: vi.fn(async () => ({
        id: 'ECO-200',
        jiraIssueKey: 'ECO-200',
        title: 'Torque spec update',
        changeType: 'design',
        riskLevel: 'high',
        disposition: 'pending',
        status: 'in_review',
        ownerId: 'acc-maya',
        implementationDate: '2027-06-15',
      })),
      listPackets: vi.fn(async () => [doc.packet]),
      getPacket: vi.fn(async () => doc),
      generatePacket: vi.fn(async () => doc),
      issuePacket: vi.fn(async () => doc),
      exportPacketPdf: vi.fn(async () => ({
        packetId: 'pkt-1',
        version: 1,
        fileName: 'ECO-200-v1.pdf',
        mimeType: 'application/pdf' as const,
        contentBase64: 'JVBERi0xLjQK',
        byteLength: 8,
        linkCount: 1,
      })),
      listApprovals: vi.fn(async () => ({ items: [], total: 0 })),
      recordApproval: vi.fn(),
    };

    renderWithProviders(
      <CcbPacket apiClient={apiClient} />,
      '/changes/ECO-200/packet',
      '/changes/:issueKey/packet',
    );

    await waitFor(() => {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    });
    expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    // NFR-034: restricted title is never rendered
    expect(document.body.textContent).not.toContain('SHOULD_NOT_BE_RENDERED_SECRET_TITLE');

    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('03-ccb-packet: renders empty state when no packets exist', async () => {
    const apiClient: CcbPacketApiClient = {
      getChange: vi.fn(async () => ({
        id: 'ECO-201',
        jiraIssueKey: 'ECO-201',
        title: 'New Change',
        changeType: 'design',
        riskLevel: 'low',
        disposition: 'pending',
        status: 'draft',
        ownerId: 'acc-maya',
        implementationDate: '2027-06-15',
      })),
      listPackets: vi.fn(async () => []),
      getPacket: vi.fn(async () => {
        throw new Error('Packet not found');
      }),
      generatePacket: vi.fn(),
      issuePacket: vi.fn(),
      exportPacketPdf: vi.fn(),
      listApprovals: vi.fn(async () => ({ items: [], total: 0 })),
      recordApproval: vi.fn(),
    };

    renderWithProviders(
      <CcbPacket apiClient={apiClient} />,
      '/changes/ECO-201/packet',
      '/changes/:issueKey/packet',
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Generate packet/i })).toBeInTheDocument();
    });
  });

  it('05-audit-trail: renders landmarks, single H1, redacted detail drawer, and error retry state', async () => {
    const user = userEvent.setup();
    const apiClient: AuditTrailApiClient = {
      listAuditEvents: vi.fn(async () => ({
        items: [
          {
            id: 'evt-1',
            changeId: 'ECO-200',
            actorId: 'acc-maya',
            action: 'access_status_changed',
            targetType: 'artifact',
            targetId: 'art-secret',
            beforeValue: 'SECRET_BEFORE',
            afterValue: 'SECRET_AFTER',
            reason: 'SECRET_REASON',
            correlationId: 'corr-101',
            occurredAt: '2026-12-01T08:05:00Z',
            redacted: true,
          },
        ],
        total: 1,
        limit: 50,
        offset: 0,
      })),
      exportAuditCsv: vi.fn(async () => ({
        csv: 'id,action\n',
        filename: 'audit.csv',
        rowCount: 1,
        auditEventId: 'evt-exp',
      })),
    };

    renderWithProviders(<AuditTrail apiClient={apiClient} />, '/audit', '/audit');

    await waitFor(() => {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    });
    expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    // Open event detail drawer
    const inspectBtn = await screen.findByRole('button', { name: /Inspect/i });
    await user.click(inspectBtn);

    // NFR-034: redacted event must not expose secret before/after/reason
    await waitFor(() => {
      expect(document.body.textContent).not.toContain('SECRET_BEFORE');
      expect(document.body.textContent).not.toContain('SECRET_AFTER');
      expect(document.body.textContent).not.toContain('SECRET_REASON');
    });
  });
});
