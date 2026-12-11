import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { ChangeWorkspaceApiClient } from '../../api/client';
import type { ChangeRecord, CoverageSummary, ImpactArtifact } from '../../api/schemas';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ChangeWorkspace } from './ChangeWorkspace';

const STALE_CHANGE: ChangeRecord = {
  id: 'chg-1',
  jiraIssueKey: 'ENG-101',
  projectId: 'proj-1',
  title: 'Update brake caliper torque specification',
  description: 'Increase torque spec to 45 Nm.',
  changeType: 'design',
  partId: 'PART-4402',
  reason: 'Field reliability improvement',
  disposition: 'pending',
  status: 'in_review',
  ownerId: 'acc-maya',
  createdBy: 'acc-maya',
  implementationDate: '2026-08-15',
  riskLevel: 'high',
  coveragePercent: 80,
  coverageStatus: 'stale',
  lastScanAt: '2026-05-01T10:00:00.000Z',
  createdAt: '2026-05-01T09:00:00.000Z',
  updatedAt: '2026-05-01T10:00:00.000Z',
};

const DRIFT_ARTIFACT: ImpactArtifact = {
  id: 'art-1',
  changeId: 'chg-1',
  artifactType: 'confluence_page',
  artifactRef: 'CONF-1001',
  title: 'Brake Assembly SOP',
  relationships: ['documents'],
  accessStatus: 'available',
  accessStatusCheckedAt: '2026-05-02T10:00:00.000Z',
  accessStatusSource: 'drift_check',
  accessStatusContext: 'user',
  disposition: 'unknown',
  severity: 'high',
  source: 'graph_scan',
  createdAt: '2026-05-01T10:00:00.000Z',
  updatedAt: '2026-05-02T10:00:00.000Z',
};

const UNCHANGED_ARTIFACT: ImpactArtifact = {
  ...DRIFT_ARTIFACT,
  id: 'art-2',
  artifactRef: 'ENG-77',
  title: 'Torque validation test',
  artifactType: 'jira_work_item',
  accessStatusSource: 'scan',
  disposition: 'not_affected',
};

const STALE_SUMMARY: CoverageSummary = {
  changeId: 'chg-1',
  artifactCount: 2,
  readableCount: 2,
  coveredCount: 1,
  undispositionedCount: 1,
  unreadableCount: 0,
  affectedCount: 0,
  notAffectedCount: 1,
  coveragePercent: 50,
  coverageThreshold: 80,
  meetsThreshold: false,
  openGapCount: 0,
  totalGapCount: 0,
  isComplete: false,
  coverageStatus: 'stale',
  packetBlocked: true,
  allNotAffectedWarning: false,
  certificateExpiryEvaluation: 'evaluated',
  isPartialCoverage: false,
  gaps: [],
  statementLines: ['Coverage is stale.'],
};

function createClient(overrides: Partial<ChangeWorkspaceApiClient> = {}): ChangeWorkspaceApiClient {
  return {
    getChange: vi.fn().mockResolvedValue(STALE_CHANGE),
    startScan: vi.fn().mockResolvedValue({
      run: {
        id: 'run-2',
        changeId: 'chg-1',
        status: 'running',
        scannerVersion: '1.0.0',
        artifactCount: 2,
        decidedCount: 0,
        gapCount: 0,
        coveragePercent: 50,
        triggeredBy: 'acc-maya',
        createdAt: '2026-05-02T10:05:00.000Z',
      },
      replayed: false,
    }),
    getScanStatus: vi.fn().mockResolvedValue({
      run: {
        id: 'run-1',
        changeId: 'chg-1',
        status: 'complete',
        scannerVersion: '1.0.0',
        artifactCount: 2,
        decidedCount: 1,
        gapCount: 0,
        coveragePercent: 50,
        triggeredBy: 'acc-maya',
        createdAt: '2026-05-01T10:00:00.000Z',
      },
      progress: {
        cursor: 2,
        totalCandidates: 2,
        discoveredCount: 2,
        partialReasons: [],
      },
    }),
    listImpactArtifacts: vi.fn().mockResolvedValue({
      items: [DRIFT_ARTIFACT, UNCHANGED_ARTIFACT],
      total: 2,
      limit: 100,
      offset: 0,
    }),
    addManualArtifact: vi.fn(),
    updateArtifactDisposition: vi.fn().mockResolvedValue(DRIFT_ARTIFACT),
    recheckArtifactReadability: vi.fn().mockResolvedValue(DRIFT_ARTIFACT),
    getCoverageSummary: vi.fn().mockResolvedValue(STALE_SUMMARY),
    calculateCoverage: vi.fn().mockResolvedValue({ runId: 'run-1', summary: STALE_SUMMARY }),
    resolveCoverageGap: vi.fn(),
    ...overrides,
  };
}

function renderWorkspace(
  client: ChangeWorkspaceApiClient,
  changedScan?: (
    changeId: string,
  ) => Promise<Awaited<ReturnType<ChangeWorkspaceApiClient['startScan']>>>,
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={['/changes/ENG-101']}>
          <Routes>
            <Route
              path="/changes/:issueKey"
              element={
                <ChangeWorkspace apiClient={client} {...(changedScan ? { changedScan } : {})} />
              }
            />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('ChangeWorkspace drift state (FEAT-011)', () => {
  it('shows the stale banner, flags only drift rows, and re-scans those rows from the banner', async () => {
    const user = userEvent.setup();
    const client = createClient();
    const changedScan = vi.fn().mockResolvedValue({
      run: {
        id: 'run-3',
        changeId: 'chg-1',
        status: 'running',
        scannerVersion: '1.0.0',
        artifactCount: 1,
        decidedCount: 0,
        gapCount: 0,
        coveragePercent: 50,
        triggeredBy: 'acc-maya',
        createdAt: '2026-05-02T10:06:00.000Z',
      },
      replayed: false,
    });
    renderWorkspace(client, changedScan);

    expect(await screen.findByText('Stale assessment')).toBeInTheDocument();
    expect(
      await screen.findByText(/1 linked artifact has changed since the assessment/, undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();

    const table = await screen.findByRole('table', { name: 'Impact register' }, { timeout: 5000 });
    const changedRow = within(table).getByRole('row', { name: /CONF-1001/ });
    const unchangedRow = within(table).getByRole('row', { name: /ENG-77/ });
    expect(within(changedRow).getByText('Changed since assessment')).toBeInTheDocument();
    expect(within(unchangedRow).queryByText('Changed since assessment')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Re-scan changed artifacts' }));
    expect(changedScan).toHaveBeenCalledWith('chg-1');
    expect(client.startScan).not.toHaveBeenCalled();
  });
});
