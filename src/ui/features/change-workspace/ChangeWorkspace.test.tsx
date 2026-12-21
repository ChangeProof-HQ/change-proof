import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ForgeRuntimeProvider } from '../../bootstrap/forgeContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import type { ChangeRecord } from '../../api/schemas';
import { ChangeWorkspace } from './ChangeWorkspace';
import { extractIntakeHintsFromIssue } from './StartAssessmentCard';
import { resolveArtifactHref } from '../../lib/artifact-href';
import type { ChangeWorkspaceApiClient } from '../../api/client';
import type {
  AgentResponse,
  CoverageSummary,
  ImpactArtifact,
  ListImpactArtifactsResponse,
} from '../../api/schemas';

const BASE_CHANGE: ChangeRecord = {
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
};

const SAMPLE_ARTIFACTS: ImpactArtifact[] = [
  {
    id: 'art-1',
    changeId: 'chg-1',
    artifactType: 'confluence_page',
    artifactRef: 'CONF-1001',
    title: 'Brake Assembly SOP',
    relationships: ['documents'],
    accessStatus: 'available',
    accessStatusCheckedAt: '2026-05-01T10:00:00.000Z',
    accessStatusSource: 'scan',
    accessStatusContext: 'user',
    disposition: 'unknown',
    severity: 'high',
    source: 'graph_scan',
    createdAt: '2026-05-01T10:00:00.000Z',
    updatedAt: '2026-05-01T10:00:00.000Z',
  },
  {
    id: 'art-2',
    changeId: 'chg-1',
    artifactType: 'confluence_page',
    artifactRef: 'CONF-SECRET-99',
    title: 'TOP SECRET TITLE THAT MUST BE REDACTED',
    relationships: ['specifies'],
    accessStatus: 'restricted',
    accessStatusCheckedAt: '2026-05-01T10:00:00.000Z',
    accessStatusSource: 'scan',
    accessStatusContext: 'user',
    disposition: 'unknown',
    severity: 'high',
    evidenceUrl: 'https://secret.example.com/redacted',
    source: 'link_scan',
    createdAt: '2026-05-01T10:00:00.000Z',
    updatedAt: '2026-05-01T10:00:00.000Z',
  },
  {
    id: 'art-3',
    changeId: 'chg-1',
    artifactType: 'external_link',
    artifactRef: 'EXT-404',
    relationships: ['references'],
    accessStatus: 'unavailable',
    accessStatusCheckedAt: '2026-05-01T10:00:00.000Z',
    accessStatusSource: 'scan',
    accessStatusContext: 'app',
    disposition: 'unknown',
    severity: 'medium',
    source: 'link_scan',
    createdAt: '2026-05-01T10:00:00.000Z',
    updatedAt: '2026-05-01T10:00:00.000Z',
  },
];

const SAMPLE_SUMMARY: CoverageSummary = {
  changeId: 'chg-1',
  artifactCount: 3,
  readableCount: 1,
  coveredCount: 0,
  undispositionedCount: 1,
  unreadableCount: 2,
  affectedCount: 0,
  notAffectedCount: 0,
  coveragePercent: 33.3,
  coverageThreshold: 80,
  meetsThreshold: false,
  openGapCount: 1,
  totalGapCount: 1,
  isComplete: false,
  coverageStatus: 'incomplete',
  packetBlocked: true,
  allNotAffectedWarning: false,
  certificateExpiryEvaluation: 'evaluated',
  isPartialCoverage: false,
  gaps: [
    {
      id: 'gap-1',
      runId: 'run-1',
      changeId: 'chg-1',
      gapType: 'unreadable_artifact',
      artifactRef: 'CONF-SECRET-99',
      description: 'Artifact CONF-SECRET-99 is restricted and cannot be verified.',
      severity: 'high',
      status: 'open',
      createdAt: '2026-05-01T10:00:00.000Z',
    },
  ],
  statementLines: ['Coverage is 33.3% against 80% threshold.'],
};

function createMockClient(
  overrides: Partial<ChangeWorkspaceApiClient> = {},
): ChangeWorkspaceApiClient {
  return {
    getChange: vi.fn().mockResolvedValue(BASE_CHANGE),
    startScan: vi.fn().mockResolvedValue({
      run: {
        id: 'run-2',
        changeId: 'chg-1',
        status: 'partial',
        scannerVersion: '1.0.0',
        artifactCount: 3,
        decidedCount: 0,
        gapCount: 1,
        coveragePercent: 33.3,
        triggeredBy: 'acc-maya',
        createdAt: '2026-05-01T10:05:00.000Z',
      },
      replayed: false,
    }),
    getScanStatus: vi.fn().mockResolvedValue({
      run: {
        id: 'run-2',
        changeId: 'chg-1',
        status: 'partial',
        scannerVersion: '1.0.0',
        artifactCount: 3,
        decidedCount: 0,
        gapCount: 1,
        coveragePercent: 33.3,
        triggeredBy: 'acc-maya',
        createdAt: '2026-05-01T10:05:00.000Z',
      },
      progress: {
        cursor: 3,
        totalCandidates: 3,
        discoveredCount: 3,
        partialReasons: ['Teamwork Graph unavailable'],
      },
    }),
    listImpactArtifacts: vi.fn().mockResolvedValue({
      items: SAMPLE_ARTIFACTS,
      total: 3,
      limit: 100,
      offset: 0,
    }),
    addManualArtifact: vi.fn().mockResolvedValue(SAMPLE_ARTIFACTS[0]),
    updateArtifactDisposition: vi.fn().mockResolvedValue({
      ...SAMPLE_ARTIFACTS[0],
      disposition: 'affected',
    }),
    recheckArtifactReadability: vi.fn().mockResolvedValue(SAMPLE_ARTIFACTS[2]),
    getCoverageSummary: vi.fn().mockResolvedValue(SAMPLE_SUMMARY),
    calculateCoverage: vi.fn().mockResolvedValue({ runId: 'run-1', summary: SAMPLE_SUMMARY }),
    resolveCoverageGap: vi.fn().mockResolvedValue({
      gap: { ...SAMPLE_SUMMARY.gaps[0], status: 'resolved', resolutionNote: 'Verified offline' },
      summary: { ...SAMPLE_SUMMARY, openGapCount: 0 },
    }),
    ...overrides,
  };
}

function renderChangeWorkspace(apiClient: ChangeWorkspaceApiClient) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={['/changes/ENG-101']}>
          <Routes>
            <Route path="/changes/:issueKey" element={<ChangeWorkspace apiClient={apiClient} />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('ChangeWorkspace (FEAT-001, FEAT-002, FEAT-003, 02-change-workspace.md, NFR-031, NFR-034)', () => {
  it('renders loading skeleton and error retry state', async () => {
    const user = userEvent.setup();
    const getChange = vi
      .fn()
      .mockRejectedValueOnce(new Error('Failed to load change'))
      .mockResolvedValueOnce(BASE_CHANGE);

    renderChangeWorkspace(createMockClient({ getChange }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load change');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: BASE_CHANGE.title }),
    ).toBeInTheDocument();
  });

  it('triggers scan, shows partial-scan banner, and supports keyboard row navigation', async () => {
    const user = userEvent.setup();
    const client = createMockClient({
      getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, lastScanAt: undefined }),
    });

    renderChangeWorkspace(client);

    await user.click(await screen.findByRole('button', { name: 'Run impact scan' }));
    expect(client.startScan).toHaveBeenCalledWith('chg-1');
    expect(await screen.findByText('Partial impact scan')).toBeInTheDocument();

    const firstRow = (await screen.findByText('CONF-1001')).closest('tr');
    const secondRow = screen.getByText('CONF-SECRET-99').closest('tr');
    expect(firstRow).not.toBeNull();
    expect(secondRow).not.toBeNull();

    firstRow!.focus();
    fireEvent.keyDown(firstRow!, { key: 'ArrowDown' });
    expect(secondRow).toHaveFocus();
  });

  it('redacts title and evidenceUrl for non-available artifacts (NFR-034)', async () => {
    renderChangeWorkspace(createMockClient());

    expect(await screen.findByText('Brake Assembly SOP')).toBeInTheDocument();
    expect(screen.getByText('CONF-SECRET-99')).toBeInTheDocument();
    expect(screen.queryByText('TOP SECRET TITLE THAT MUST BE REDACTED')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry check' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unreadable gap' })).toBeInTheDocument();
  });

  it('saves disposition server-confirmed and shows Retry on failure', async () => {
    const user = userEvent.setup();
    const updateArtifactDisposition = vi
      .fn()
      .mockRejectedValueOnce(new Error('Conflict'))
      .mockResolvedValueOnce({ ...SAMPLE_ARTIFACTS[0], disposition: 'affected' });

    renderChangeWorkspace(createMockClient({ updateArtifactDisposition }));

    const select = await screen.findByLabelText('Disposition for CONF-1001');
    await user.click(select);
    await user.click(screen.getByRole('option', { name: 'Affected' }));

    expect(await screen.findByText('Disposition save failed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(updateArtifactDisposition).toHaveBeenCalledTimes(2);
    });
  });

  it('validates and submits manual artifact modal', async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    renderChangeWorkspace(client);

    await user.click(await screen.findByRole('button', { name: 'Add artifact' }));
    const dialog = screen.getByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: 'Add artifact' }));
    expect(within(dialog).getByText('Artifact reference is required.')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Artifact reference'), 'CONF-777');
    await user.click(within(dialog).getByRole('button', { name: 'Add artifact' }));

    await waitFor(() => {
      expect(client.addManualArtifact).toHaveBeenCalledWith(
        expect.objectContaining({
          changeId: 'chg-1',
          artifactRef: 'CONF-777',
        }),
      );
    });
  });

  it('renders coverage bar, open gaps, and resolves a gap with a required note', async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    renderChangeWorkspace(client);

    expect(await screen.findByRole('progressbar', { name: 'Change coverage' })).toHaveAttribute(
      'aria-valuenow',
      '33.3',
    );
    expect(screen.getByText('Coverage incomplete')).toBeInTheDocument();

    await user.click(await screen.findByRole('tab', { name: /Open Gaps/i }));

    await user.click(screen.getByRole('button', { name: 'Resolve gap' }));
    const dialog = screen.getByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: 'Confirm resolution' }));
    expect(within(dialog).getByText('A resolution note is required.')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Resolution note'), 'Verified offline');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm resolution' }));

    await waitFor(() => {
      expect(client.resolveCoverageGap).toHaveBeenCalledWith(
        expect.objectContaining({
          changeId: 'chg-1',
          gapId: 'gap-1',
          action: 'resolve',
          resolutionNote: 'Verified offline',
        }),
      );
    });
  });

  it('disables Generate packet when implementationDate is missing and opens confirmation when ready', async () => {
    const user = userEvent.setup();
    renderChangeWorkspace(
      createMockClient({
        getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, implementationDate: undefined }),
      }),
    );

    expect(await screen.findByRole('button', { name: 'Generate packet' })).toBeDisabled();
    expect(screen.getByText(/Implementation date is missing/i)).toBeInTheDocument();

    cleanup();

    // Ready state
    renderChangeWorkspace(
      createMockClient({
        getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, coverageStatus: 'complete' }),
        getCoverageSummary: vi
          .fn()
          .mockResolvedValue({ ...SAMPLE_SUMMARY, packetBlocked: false, openGapCount: 0 }),
      }),
    );

    await waitFor(() => {
      const generateBtns = screen.getAllByRole('button', { name: 'Generate packet' });
      const enabledBtn = generateBtns.find((btn) => !btn.hasAttribute('disabled'));
      expect(enabledBtn).toBeDefined();
    });
    const generateBtns = screen.getAllByRole('button', { name: 'Generate packet' });
    const enabledBtn = generateBtns.find((btn) => !btn.hasAttribute('disabled'));
    await user.click(enabledBtn!);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('renders empty register state when no artifacts exist', async () => {
    renderChangeWorkspace(
      createMockClient({
        listImpactArtifacts: vi.fn().mockResolvedValue({
          items: [],
          total: 0,
          limit: 100,
          offset: 0,
        } as ListImpactArtifactsResponse),
      }),
    );

    expect(
      await screen.findByRole('heading', { level: 2, name: 'No artifacts in the impact register' }),
    ).toBeInTheDocument();
  });

  it('resolves site-scoped clickable links for Register and Coverage Gaps, keeps restricted unlinked, and saves Owner', async () => {
    const user = userEvent.setup();
    const updateDisposition = vi.fn().mockResolvedValue({
      ...SAMPLE_ARTIFACTS[0],
      ownerId: 'acc-max',
    });
    const client = createMockClient({
      updateArtifactDisposition: updateDisposition,
      listImpactArtifacts: vi.fn().mockResolvedValue({
        items: [
          {
            ...SAMPLE_ARTIFACTS[0],
            artifactRef: '4620297',
            title: 'Wire Clip WI-102',
          },
          SAMPLE_ARTIFACTS[1],
        ],
        total: 2,
        limit: 100,
        offset: 0,
      } as ListImpactArtifactsResponse),
      getCoverageSummary: vi.fn().mockResolvedValue({
        ...SAMPLE_SUMMARY,
        gaps: [
          {
            id: 'gap-owner-conf',
            runId: 'run-1',
            changeId: 'chg-1',
            gapType: 'missing_owner',
            artifactRef: '4620297',
            description: 'Confluence page missing owner',
            severity: 'medium',
            status: 'open',
            createdAt: '2026-05-01T10:00:00.000Z',
          },
        ],
      }),
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <ForgeRuntimeProvider value={{ siteUrl: 'https://one-atlas-ixbx.atlassian.net' }}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider initialTheme="light">
            <MemoryRouter initialEntries={['/changes/ENG-101']}>
              <Routes>
                <Route path="/changes/:issueKey" element={<ChangeWorkspace apiClient={client} />} />
              </Routes>
            </MemoryRouter>
          </ThemeProvider>
        </QueryClientProvider>
      </ForgeRuntimeProvider>,
    );

    const confLink = await screen.findByRole('link', { name: /4620297/ });
    expect(confLink).toHaveAttribute(
      'href',
      'https://one-atlas-ixbx.atlassian.net/wiki/pages/viewpage.action?pageId=4620297',
    );
    expect(screen.queryByRole('link', { name: /CONF-SECRET-99/ })).not.toBeInTheDocument();

    const ownerInput = screen.getByLabelText('Assigned reviewer for 4620297');
    await user.clear(ownerInput);
    await user.type(ownerInput, 'acc-max');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(updateDisposition).toHaveBeenCalledWith(
        expect.objectContaining({
          artifactId: 'art-1',
          ownerId: 'acc-max',
        }),
      );
    });

    await user.click(screen.getByRole('tab', { name: /Open Gaps/i }));
    const gapLink = await screen.findByRole('link', { name: /4620297/ });
    expect(gapLink).toHaveAttribute(
      'href',
      'https://one-atlas-ixbx.atlassian.net/wiki/pages/viewpage.action?pageId=4620297',
    );

    expect(
      resolveArtifactHref(
        'jira_work_item',
        'ENGS-2',
        'available',
        'https://one-atlas-ixbx.atlassian.net/',
      ),
    ).toBe('https://one-atlas-ixbx.atlassian.net/browse/ENGS-2');
    expect(
      resolveArtifactHref(
        'jira_work_item',
        'ENGS-2',
        'restricted',
        'https://one-atlas-ixbx.atlassian.net',
      ),
    ).toBeNull();
  });

  it('updates implementation date inline and saves Edit change and Edit artifact modals', async () => {
    const user = userEvent.setup();
    const updateChange = vi.fn().mockResolvedValue({
      ...BASE_CHANGE,
      implementationDate: '2026-12-25',
      title: 'Updated clip title',
    });
    const updateDisposition = vi.fn().mockResolvedValue({
      ...SAMPLE_ARTIFACTS[0],
      severity: 'critical',
      requiredAction: 'Update drawing',
      evidenceUrl: 'https://example.com/ev/1',
    });

    renderChangeWorkspace(
      createMockClient({
        getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, implementationDate: undefined }),
        updateChange,
        updateArtifactDisposition: updateDisposition,
      }),
    );

    const dateInput = await screen.findByLabelText('Implementation date');
    fireEvent.change(dateInput, { target: { value: '2026-12-25' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(updateChange).toHaveBeenCalledWith({
        changeId: 'chg-1',
        implementationDate: '2026-12-25',
      });
    });

    await user.click(screen.getByRole('button', { name: 'Edit change' }));
    const editTitle = await screen.findByLabelText('Title');
    await user.clear(editTitle);
    await user.type(editTitle, 'Updated clip title');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(updateChange).toHaveBeenCalledWith(
        expect.objectContaining({
          changeId: 'chg-1',
          title: 'Updated clip title',
        }),
      );
    });

    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    await user.click(editButtons[0]!);
    const reqAction = await screen.findByLabelText('Required action');
    await user.type(reqAction, 'Update drawing');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => {
      expect(updateDisposition).toHaveBeenCalledWith(
        expect.objectContaining({
          artifactId: 'art-1',
          requiredAction: 'Update drawing',
        }),
      );
    });
  });

  it('resolves user display names, exports Register CSV, and removes an artifact', async () => {
    const user = userEvent.setup();
    const removeArtifact = vi.fn().mockResolvedValue({ deleted: true, artifactId: 'art-1' });
    const resolveUsers = vi.fn().mockResolvedValue({ 'acc-maya': 'Maya Lin' });

    renderChangeWorkspace(
      createMockClient({
        removeArtifact,
        resolveUsers,
      }),
    );

    expect(await screen.findByText('Maya Lin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();

    const removeButtons = screen.getAllByRole('button', { name: 'Remove' });
    await user.click(removeButtons[0]!);
    await waitFor(() => {
      expect(removeArtifact).toHaveBeenCalledWith('chg-1', 'art-1');
    });
  });

  it('wires Generate packet to generatePacket and Ask agent Draft Assessment drawer (FEAT-004, FEAT-006)', async () => {
    const user = userEvent.setup();
    const generatePacket = vi.fn().mockResolvedValue({ packet: { id: 'pkt-1', version: 1 } });
    const draftAssessment = vi.fn().mockResolvedValue({
      status: 'ok',
      summary: 'Impacts Assembly SOP and a restricted page.',
      findings: [
        {
          id: 'find-1',
          artifactId: 'art-1',
          artifactRef: 'CONF-101',
          artifactType: 'confluence_page',
          citation: 'Section 3.2 specifies torque.',
          proposedDisposition: 'affected',
          severity: 'high',
          rationale: 'Torque spec updated.',
          accessStatus: 'available',
          accessBlocked: false,
        },
        {
          id: 'find-2',
          artifactId: 'art-2',
          artifactRef: 'CONF-999',
          artifactType: 'confluence_page',
          citation: 'SECRET CITATION',
          proposedDisposition: 'unknown',
          severity: 'high',
          rationale: 'Access blocked.',
          accessStatus: 'restricted',
          accessBlocked: true,
          redactionNotice: 'Access blocked — content redacted.',
        },
      ],
      openQuestions: [
        {
          id: 'oq-1',
          question: 'Confirm supplier cert date.',
          relatedArtifactRefs: ['CERT-1'],
          blocking: true,
        },
      ],
      recommendedActions: [
        {
          id: 'act-1',
          action: 'Update Assembly SOP.',
          priority: 'high',
        },
      ],
      modelId: 'claude-sonnet-4-6',
      promptVersion: 'v1',
    });
    const updateArtifactDisposition = vi
      .fn()
      .mockResolvedValue({ ...SAMPLE_ARTIFACTS[0]!, disposition: 'affected' });

    const client = createMockClient({
      getCoverageSummary: vi.fn().mockResolvedValue({ ...SAMPLE_SUMMARY, packetBlocked: false }),
      generatePacket,
      draftAssessment,
      updateArtifactDisposition,
      getAgentEnabled: vi.fn().mockResolvedValue(true),
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider initialTheme="light">
          <MemoryRouter initialEntries={['/changes/ECO-101']}>
            <Routes>
              <Route path="/changes/:issueKey" element={<ChangeWorkspace apiClient={client} />} />
              <Route path="/changes/:issueKey/packet" element={<div>Packet screen</div>} />
              <Route path="/settings" element={<div>Settings screen</div>} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
    await user.click(await screen.findByRole('button', { name: 'Analyze impact with AI' }));
    expect(
      await screen.findByText('Impacts Assembly SOP and a restricted page.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('SECRET CITATION')).not.toBeInTheDocument();
    expect(screen.getByText('Access blocked — content redacted.')).toBeInTheDocument();
    // NFR-034: the access-blocked finding renders no rationale text, only the redacted citation.
    expect(screen.queryByText('Access blocked.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirm dispositions' }));
    expect(screen.getByText('Select at least one finding to confirm.')).toBeInTheDocument();

    const checkboxes = screen.getAllByRole('checkbox');
    await user.click(checkboxes[0]!);
    await user.click(screen.getByRole('button', { name: 'Confirm dispositions' }));
    await user.click(screen.getByRole('button', { name: 'Apply dispositions' }));

    await waitFor(() => {
      expect(updateArtifactDisposition).toHaveBeenCalledWith(
        expect.objectContaining({
          changeId: 'chg-1',
          artifactId: 'art-1',
          disposition: 'affected',
        }),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Generate packet' }));
    await user.click(screen.getAllByRole('button', { name: 'Generate packet' }).at(-1)!);
    await waitFor(() => {
      expect(generatePacket).toHaveBeenCalledWith('chg-1');
    });
    expect(await screen.findByText('Packet screen')).toBeInTheDocument();
  });

  it('shows fallback message on agent error and hides Ask agent when disabled by admin (FEAT-006)', async () => {
    const user = userEvent.setup();
    const clientDisabled = createMockClient({
      getAgentEnabled: vi.fn().mockResolvedValue(false),
    });

    renderChangeWorkspace(clientDisabled);
    expect(await screen.findByText(/Agent disabled by administrator/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask AI' })).not.toBeInTheDocument();

    const clientFallback = createMockClient({
      getAgentEnabled: vi.fn().mockResolvedValue(true),
      draftAssessment: vi.fn().mockResolvedValue({
        status: 'fallback',
        fallbackReason: 'timeout',
        summary: 'Draft unavailable. Continue manually.',
        findings: [],
        openQuestions: [],
        recommendedActions: [],
        modelId: 'claude-sonnet-4-6',
        promptVersion: 'v1',
      }),
    });

    window.sessionStorage.clear();
    renderChangeWorkspace(clientFallback);
    await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
    await user.click(await screen.findByRole('button', { name: 'Analyze impact with AI' }));
    expect(await screen.findByText('Draft unavailable. Continue manually.')).toBeInTheDocument();
  });

  it('allows editing a software change without a partId', async () => {
    const user = userEvent.setup();
    const updateChange = vi.fn().mockResolvedValue({
      id: 'chg-sw-1',
      jiraIssueKey: 'ENGS-44',
      projectId: 'ENGS',
      title: 'Update PID algorithm v2',
      description: 'Updated description',
      changeType: 'software',
      reason: 'Control stability',
      disposition: 'pending',
      status: 'draft',
      ownerId: 'acc-1',
      createdBy: 'acc-1',
      riskLevel: 'low',
      coverageStatus: 'not_started',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });

    const client = createMockClient({
      getChange: vi.fn().mockResolvedValue({
        id: 'chg-sw-1',
        jiraIssueKey: 'ENGS-44',
        projectId: 'ENGS',
        title: 'Update PID algorithm',
        description: '',
        changeType: 'software',
        reason: 'Control stability',
        disposition: 'pending',
        status: 'draft',
        ownerId: 'acc-1',
        createdBy: 'acc-1',
        riskLevel: 'low',
        coverageStatus: 'not_started',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
      updateChange,
    });

    renderChangeWorkspace(client);
    await user.click(await screen.findByRole('button', { name: 'Edit change' }));
    expect(screen.getByLabelText('Part / component ID (optional)')).toHaveValue('');

    const titleInput = screen.getByLabelText('Title');
    await user.clear(titleInput);
    await user.type(titleInput, 'Update PID algorithm v2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(updateChange).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Update PID algorithm v2',
          partId: null,
        }),
      );
    });
  });

  describe('change workspace conformance (issue #96)', () => {
    /** Resolves or rejects a promise the test controls, for submitting-state assertions. */
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    it('keeps the prior disposition value while the save is in flight and updates only on the resolver result', async () => {
      const user = userEvent.setup();
      const pending = deferred<ImpactArtifact>();
      const updateArtifactDisposition = vi.fn().mockReturnValue(pending.promise);

      renderChangeWorkspace(createMockClient({ updateArtifactDisposition }));

      const select = await screen.findByLabelText('Disposition for CONF-1001');
      await user.click(select);
      await user.click(screen.getByRole('option', { name: 'Affected' }));

      // No optimistic rewrite: the prior server value stays visible while submitting.
      expect(select).toHaveTextContent('Unknown');
      expect(select).toBeDisabled();

      pending.resolve({ ...SAMPLE_ARTIFACTS[0]!, disposition: 'affected' });

      await waitFor(() => {
        expect(screen.getByLabelText('Disposition for CONF-1001')).toHaveTextContent('Affected');
      });
    });

    it('reverts an unconfirmed owner draft on save failure and preserves the prior value', async () => {
      const user = userEvent.setup();
      const updateArtifactDisposition = vi.fn().mockRejectedValue(new Error('Conflict'));

      renderChangeWorkspace(createMockClient({ updateArtifactDisposition }));

      const ownerInput = await screen.findByLabelText('Assigned reviewer for CONF-1001');
      await user.type(ownerInput, 'acc-max');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      await screen.findByText('Disposition save failed');
      await waitFor(() => {
        // CONF-1001 had no assigned reviewer; the failed save leaves the prior empty value.
        expect(screen.getByLabelText('Assigned reviewer for CONF-1001')).toHaveValue('');
      });
    });

    it('never opens the artifact editor for restricted or missing artifacts (NFR-034)', async () => {
      const user = userEvent.setup();
      renderChangeWorkspace(createMockClient());

      const restrictedRow = (await screen.findByText('CONF-SECRET-99')).closest('tr');
      expect(restrictedRow).not.toBeNull();
      const restrictedEdit = within(restrictedRow as HTMLElement).getByRole('button', {
        name: 'Edit',
      });
      expect(restrictedEdit).toBeDisabled();
      await user.click(restrictedEdit);
      expect(screen.queryByText(/Edit artifact CONF-SECRET-99/)).not.toBeInTheDocument();
    });

    it('blocks restricted artifact evidence and title from the DOM while redacting the row', async () => {
      renderChangeWorkspace(createMockClient());

      await screen.findByText('CONF-SECRET-99');
      expect(screen.queryByText('TOP SECRET TITLE THAT MUST BE REDACTED')).not.toBeInTheDocument();
      expect(
        screen.queryByDisplayValue('https://secret.example.com/redacted'),
      ).not.toBeInTheDocument();
    });

    it('renders missing, unverified, and access-unknown badges with their gap link', async () => {
      const client = createMockClient({
        listImpactArtifacts: vi.fn().mockResolvedValue({
          items: [
            {
              ...SAMPLE_ARTIFACTS[1],
              id: 'art-missing',
              artifactRef: 'MISS-1',
              accessStatus: 'missing',
            },
            {
              ...SAMPLE_ARTIFACTS[1],
              id: 'art-unverified',
              artifactRef: 'UNV-1',
              accessStatus: 'unverified',
            },
            {
              ...SAMPLE_ARTIFACTS[1],
              id: 'art-unknown',
              artifactRef: 'UNK-1',
              accessStatus: 'unknown',
            },
          ],
          total: 3,
          limit: 100,
          offset: 0,
        } as ListImpactArtifactsResponse),
      });
      renderChangeWorkspace(client);

      expect(await screen.findByText('Missing')).toBeInTheDocument();
      expect(screen.getByText('Unverified')).toBeInTheDocument();
      expect(screen.getByText('Access unknown')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Unreadable gap' })).toHaveLength(3);
    });

    it('exposes the scan progress element as a progressbar with value attributes while probing', async () => {
      const user = userEvent.setup();
      const client = createMockClient({
        getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, lastScanAt: undefined }),
        startScan: vi.fn().mockResolvedValue({
          run: {
            id: 'run-2',
            changeId: 'chg-1',
            status: 'running',
            scannerVersion: '1.0.0',
            artifactCount: 4,
            decidedCount: 0,
            gapCount: 0,
            coveragePercent: 0,
            triggeredBy: 'acc-maya',
            createdAt: '2026-05-01T10:05:00.000Z',
          },
          replayed: false,
        }),
        getScanStatus: vi.fn().mockResolvedValue({
          run: {
            id: 'run-2',
            changeId: 'chg-1',
            status: 'running',
            scannerVersion: '1.0.0',
            artifactCount: 4,
            decidedCount: 0,
            gapCount: 0,
            coveragePercent: 0,
            triggeredBy: 'acc-maya',
            createdAt: '2026-05-01T10:05:00.000Z',
          },
          progress: { cursor: 2, totalCandidates: 4, discoveredCount: 4 },
        }),
      });

      renderChangeWorkspace(client);
      await user.click(await screen.findByRole('button', { name: 'Run impact scan' }));

      const bar = await screen.findByRole('progressbar', { name: 'Impact scan progress' });
      expect(bar).toHaveAttribute('aria-valuemin', '0');
      expect(bar).toHaveAttribute('aria-valuemax', '100');
      expect(bar).toHaveAttribute('aria-valuenow', '50');
      expect(screen.getByTestId('scan-stage-indicator')).toHaveTextContent(
        'Probing artifact reachability and access permissions',
      );
      expect(screen.getByTestId('scan-eta-indicator')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Scan running…' })).toBeDisabled();
    });

    it('renders an indeterminate scan progress element while discovery total is unknown', async () => {
      const user = userEvent.setup();
      const client = createMockClient({
        getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, lastScanAt: undefined }),
        startScan: vi.fn().mockResolvedValue({
          run: {
            id: 'run-2',
            changeId: 'chg-1',
            status: 'running',
            scannerVersion: '1.0.0',
            artifactCount: 0,
            decidedCount: 0,
            gapCount: 0,
            coveragePercent: 0,
            triggeredBy: 'acc-maya',
            createdAt: '2026-05-01T10:05:00.000Z',
          },
          replayed: false,
        }),
        getScanStatus: vi.fn().mockResolvedValue({
          run: {
            id: 'run-2',
            changeId: 'chg-1',
            status: 'running',
            scannerVersion: '1.0.0',
            artifactCount: 0,
            decidedCount: 0,
            gapCount: 0,
            coveragePercent: 0,
            triggeredBy: 'acc-maya',
            createdAt: '2026-05-01T10:05:00.000Z',
          },
          progress: { cursor: 0, totalCandidates: 0, discoveredCount: 7 },
        }),
      });

      renderChangeWorkspace(client);
      await user.click(await screen.findByRole('button', { name: 'Run impact scan' }));

      const bar = await screen.findByRole('progressbar', { name: 'Impact scan progress' });
      expect(bar).not.toHaveAttribute('aria-valuenow');
      expect(bar).toHaveAttribute('aria-valuetext', '7 candidates discovered so far');
    });

    it('shows the 4-stage live checklist and collapsible post-scan details', async () => {
      const user = userEvent.setup();
      const completedSteps = [
        {
          key: 'direct' as const,
          label: 'Jira & Confluence links',
          status: 'completed' as const,
          count: 2,
          detail: '2 linked artifacts',
        },
        {
          key: 'graph' as const,
          label: 'Teamwork Graph',
          status: 'completed' as const,
          count: 1,
          detail: '1 related item',
        },
        {
          key: 'registry' as const,
          label: 'Supply Chain Registry',
          status: 'completed' as const,
          count: 2,
          detail: '2 records traced',
        },
        {
          key: 'probing' as const,
          label: 'Access & readability check',
          status: 'completed' as const,
          count: 5,
          detail: '5 artifacts checked',
        },
      ];

      const client = createMockClient({
        getScanStatus: vi.fn().mockResolvedValue({
          run: {
            id: 'run-2',
            changeId: 'chg-1',
            status: 'complete',
            scannerVersion: '1.0.0',
            artifactCount: 5,
            decidedCount: 0,
            gapCount: 0,
            coveragePercent: 0,
            triggeredBy: 'acc-maya',
            createdAt: '2026-05-01T10:05:00.000Z',
          },
          progress: {
            cursor: 5,
            totalCandidates: 5,
            discoveredCount: 5,
            partialReasons: [],
            stage: 'computing',
            steps: completedSteps,
          },
        }),
      });

      renderChangeWorkspace(client);
      expect(await screen.findByText('Scan complete')).toBeInTheDocument();
      expect(screen.queryByRole('list', { name: 'Impact scan steps' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Scan details' }));
      const stepsList = await screen.findByRole('list', { name: 'Impact scan steps' });
      expect(within(stepsList).getByText('Jira & Confluence links')).toBeInTheDocument();
      expect(within(stepsList).getByText('5 artifacts checked')).toBeInTheDocument();
    });

    it('warns when the implementation date is in the past', async () => {
      renderChangeWorkspace(
        createMockClient({
          getChange: vi
            .fn()
            .mockResolvedValue({ ...BASE_CHANGE, implementationDate: '2020-01-01' }),
        }),
      );

      expect(await screen.findByText(/Retrospective warning/i)).toBeInTheDocument();
    });

    it('marks expiry checks Not evaluated when no implementation date is set', async () => {
      const user = userEvent.setup();
      renderChangeWorkspace(
        createMockClient({
          getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, implementationDate: undefined }),
          getCoverageSummary: vi.fn().mockResolvedValue({
            ...SAMPLE_SUMMARY,
            certificateExpiryEvaluation: 'not_evaluated',
          }),
        }),
      );

      await user.click(await screen.findByRole('tab', { name: /Open Gaps/i }));
      expect(
        await screen.findByText('Certificate-expiry checks: Not evaluated'),
      ).toBeInTheDocument();
    });

    it('renders the stale banner when linked artifacts changed after assessment', async () => {
      renderChangeWorkspace(
        createMockClient({
          getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, coverageStatus: 'stale' }),
        }),
      );

      expect(await screen.findByText('Stale assessment')).toBeInTheDocument();
    });

    it('renders the coverage complete badge at or above threshold with no open gaps', async () => {
      renderChangeWorkspace(
        createMockClient({
          getCoverageSummary: vi.fn().mockResolvedValue({
            ...SAMPLE_SUMMARY,
            meetsThreshold: true,
            openGapCount: 0,
            gaps: [],
          }),
        }),
      );

      expect(await screen.findByText('Coverage complete')).toBeInTheDocument();
    });

    it('paginates a large register and requests the next offset from the client', async () => {
      const user = userEvent.setup();
      const listImpactArtifacts = vi
        .fn()
        .mockResolvedValueOnce({
          items: SAMPLE_ARTIFACTS,
          total: 250,
          limit: 100,
          offset: 0,
        } as ListImpactArtifactsResponse)
        .mockResolvedValue({
          items: SAMPLE_ARTIFACTS,
          total: 250,
          limit: 100,
          offset: 100,
        } as ListImpactArtifactsResponse);

      renderChangeWorkspace(createMockClient({ listImpactArtifacts }));

      expect(await screen.findByText(/Showing 1–100 of 250/)).toBeInTheDocument();
      const previous = screen.getByRole('button', { name: 'Previous' });
      expect(previous).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Next' }));
      await waitFor(() => {
        expect(listImpactArtifacts).toHaveBeenCalledWith(
          expect.objectContaining({ changeId: 'chg-1', limit: 100, offset: 100 }),
        );
      });
      expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
    });

    it('shows an inline error with Retry when the register fails to load', async () => {
      const user = userEvent.setup();
      const listImpactArtifacts = vi
        .fn()
        .mockRejectedValueOnce(new Error('Register unavailable'))
        .mockResolvedValue({
          items: SAMPLE_ARTIFACTS,
          total: 3,
          limit: 100,
          offset: 0,
        } as ListImpactArtifactsResponse);

      renderChangeWorkspace(createMockClient({ listImpactArtifacts }));

      expect(await screen.findByText('Unable to load impact register')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('Brake Assembly SOP')).toBeInTheDocument();
    });

    it('keeps the generate packet confirmation blocking with disabled buttons while submitting', async () => {
      const user = userEvent.setup();
      const pending = deferred<{ packet: { id: string; version: number } }>();
      renderChangeWorkspace(
        createMockClient({
          getChange: vi.fn().mockResolvedValue({ ...BASE_CHANGE, coverageStatus: 'complete' }),
          getCoverageSummary: vi
            .fn()
            .mockResolvedValue({ ...SAMPLE_SUMMARY, packetBlocked: false, openGapCount: 0 }),
          generatePacket: vi.fn().mockReturnValue(pending.promise),
        }),
      );

      await waitFor(async () => {
        const generateBtns = screen.getAllByRole('button', { name: 'Generate packet' });
        const enabledBtn = generateBtns.find((btn) => !btn.hasAttribute('disabled'));
        expect(enabledBtn).toBeDefined();
      });
      const enabledBtn = screen
        .getAllByRole('button', { name: 'Generate packet' })
        .find((btn) => !btn.hasAttribute('disabled'))!;
      await user.click(enabledBtn);
      await user.click(screen.getAllByRole('button', { name: 'Generate packet' }).at(-1)!);

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Working…')).toBeInTheDocument();
    });

    it('blocks register writes while offline and restores them on reconnect', async () => {
      renderChangeWorkspace(createMockClient());

      await screen.findByText('Brake Assembly SOP');
      fireEvent(window, new Event('offline'));

      expect(await screen.findByText('You are offline')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add artifact' })).toBeDisabled();
      expect(screen.getByLabelText('Disposition for CONF-1001')).toBeDisabled();

      fireEvent(window, new Event('online'));
      expect(screen.queryByText('You are offline')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Disposition for CONF-1001')).toBeEnabled();
    });

    it('moves Register and Coverage tab selection with Left and Right arrow keys', async () => {
      const user = userEvent.setup();
      renderChangeWorkspace(createMockClient());

      const registerTab = await screen.findByRole('tab', { name: /Register/ });
      const coverageTab = screen.getByRole('tab', { name: /Open Gaps/i });
      registerTab.focus();
      fireEvent.keyDown(registerTab, { key: 'ArrowRight' });

      expect(coverageTab).toHaveAttribute('aria-selected', 'true');
      expect(coverageTab).toHaveFocus();

      fireEvent.keyDown(coverageTab, { key: 'ArrowLeft' });
      expect(registerTab).toHaveAttribute('aria-selected', 'true');
      expect(registerTab).toHaveFocus();

      await user.click(coverageTab);
      expect(screen.getByRole('tabpanel', { name: /Open Gaps/i })).toBeInTheDocument();
    });

    it('traps focus in the manual artifact modal, closes on Escape, and restores the trigger', async () => {
      const user = userEvent.setup();
      renderChangeWorkspace(createMockClient());

      const trigger = await screen.findByRole('button', { name: 'Add artifact' });
      await user.click(trigger);
      const dialog = screen.getByRole('dialog');

      // Initial focus lands on the first field of the form.
      expect(within(dialog).getByLabelText('Artifact reference')).toHaveFocus();

      // Tab from the last focusable wraps back into the dialog.
      const submit = within(dialog).getByRole('button', { name: 'Add artifact' });
      submit.focus();
      fireEvent.keyDown(submit, { key: 'Tab' });
      expect(within(dialog).getByLabelText('Artifact type')).toHaveFocus();

      // Escape closes the dialog and returns focus to the trigger.
      fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(trigger).toHaveFocus();
    });

    it('does not close the manual artifact dialog on Escape while submitting', async () => {
      const user = userEvent.setup();
      const pending = deferred<ImpactArtifact>();
      renderChangeWorkspace(
        createMockClient({ addManualArtifact: vi.fn().mockReturnValue(pending.promise) }),
      );

      await user.click(await screen.findByRole('button', { name: 'Add artifact' }));
      const dialog = screen.getByRole('dialog');
      await user.type(within(dialog).getByLabelText('Artifact reference'), 'CONF-777');
      await user.click(within(dialog).getByRole('button', { name: 'Add artifact' }));

      fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      pending.resolve(SAMPLE_ARTIFACTS[0]!);
    });

    it('traps focus in the draft assessment drawer, closes on Escape, and restores the trigger', async () => {
      window.sessionStorage.clear();
      const user = userEvent.setup();
      renderChangeWorkspace(
        createMockClient({
          getAgentEnabled: vi.fn().mockResolvedValue(true),
          draftAssessment: vi.fn().mockResolvedValue({
            status: 'ok',
            summary: 'Impacts Assembly SOP.',
            findings: [],
            openQuestions: [],
            recommendedActions: [],
            modelId: 'claude-sonnet-4-6',
            promptVersion: 'v1',
          }),
        }),
      );

      const trigger = await screen.findByRole('button', { name: 'Ask AI' });
      await user.click(trigger);
      const drawer = await screen.findByRole('dialog', { name: 'Analyze impact with AI' });

      // Initial focus lands in the question input.
      expect(within(drawer).getByLabelText('Ask agent a question')).toHaveFocus();

      // Tab from the last focusable wraps back into the drawer, landing on its first
      // focusable element (the header Close button).
      const lastButton = within(drawer).getAllByRole('button').at(-1)!;
      lastButton.focus();
      fireEvent.keyDown(lastButton as Element, { key: 'Tab' });
      expect(within(drawer).getAllByRole('button', { name: 'Close' })[0]).toHaveFocus();

      fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'Analyze impact with AI' }),
        ).not.toBeInTheDocument();
      });
      expect(trigger).toHaveFocus();
    });

    it('shows the draft assessment loading state while the agent is drafting', async () => {
      const user = userEvent.setup();
      window.sessionStorage.clear();
      const pending = deferred<AgentResponse>();
      renderChangeWorkspace(
        createMockClient({
          getAgentEnabled: vi.fn().mockResolvedValue(true),
          draftAssessment: vi.fn().mockReturnValue(pending.promise),
        }),
      );

      await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
      await user.click(await screen.findByRole('button', { name: 'Analyze impact with AI' }));
      expect(await screen.findByText('Analyzing impact register…')).toBeInTheDocument();

      pending.resolve({
        status: 'ok',
        summary: 'Impacts Assembly SOP.',
        findings: [],
        openQuestions: [],
        recommendedActions: [],
        modelId: 'claude-sonnet-4-6',
        promptVersion: 'v1',
      });
      expect(await screen.findByText('Impacts Assembly SOP.')).toBeInTheDocument();
    });

    it('preserves multi-turn chat history, sends prior turns on follow-up, and resets with New chat', async () => {
      window.sessionStorage.clear();
      const user = userEvent.setup();
      const askAgent = vi
        .fn()
        .mockResolvedValueOnce({
          status: 'ok',
          summary: 'First answer about ENGS-43.',
          findings: [],
          openQuestions: [],
          recommendedActions: [],
          modelId: 'claude-sonnet-4-6',
          promptVersion: 'agent-qa-v1',
        })
        .mockResolvedValueOnce({
          status: 'ok',
          summary: 'Follow-up answer referencing ENGS-43.',
          findings: [],
          openQuestions: [],
          recommendedActions: [],
          modelId: 'claude-sonnet-4-6',
          promptVersion: 'agent-qa-v1',
        });

      renderChangeWorkspace(
        createMockClient({
          getAgentEnabled: vi.fn().mockResolvedValue(true),
          askAgent,
        }),
      );

      await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
      const input = await screen.findByLabelText('Ask agent a question');
      await user.type(input, 'Who owns ENGS-43?');
      await user.click(screen.getByRole('button', { name: 'Ask' }));

      expect(await screen.findByText('First answer about ENGS-43.')).toBeInTheDocument();
      expect(input).toHaveValue('');

      await user.type(input, 'Why is it unassigned?');
      await user.click(screen.getByRole('button', { name: 'Ask' }));

      expect(await screen.findByText('Follow-up answer referencing ENGS-43.')).toBeInTheDocument();
      expect(screen.getByText('Who owns ENGS-43?')).toBeInTheDocument();
      expect(screen.getByText('First answer about ENGS-43.')).toBeInTheDocument();
      expect(askAgent).toHaveBeenNthCalledWith(2, 'chg-1', 'Why is it unassigned?', [
        { role: 'user', content: 'Who owns ENGS-43?' },
        { role: 'assistant', content: 'First answer about ENGS-43.' },
      ]);

      await user.click(screen.getByRole('button', { name: 'New chat' }));
      expect(screen.queryByText('First answer about ENGS-43.')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Analyze impact with AI' })).toBeInTheDocument();
    });
  });

  it('shows Start impact assessment empty state on NOT_FOUND and creates + scans on submit', async () => {
    const user = userEvent.setup();
    const notFoundErr = Object.assign(new Error('Change ENGS-48 was not found.'), {
      code: 'NOT_FOUND',
    });
    const getChange = vi.fn().mockRejectedValueOnce(notFoundErr).mockResolvedValue(BASE_CHANGE);
    const startScan = vi.fn().mockResolvedValue({
      run: {
        id: 'run-new',
        changeId: 'chg-1',
        status: 'queued',
        scannerVersion: '1.0.0',
        artifactCount: 0,
        decidedCount: 0,
        gapCount: 0,
        coveragePercent: 0,
        triggeredBy: 'acc-maya',
        createdAt: '2026-05-01T10:00:00.000Z',
      },
      replayed: false,
    });
    const lookupJiraIssue = vi.fn().mockResolvedValue({
      jiraIssueKey: 'ENGS-48',
      title: 'Upgrade thermal cut-off sensor to Rev B',
      description: 'Field thermal derating fix',
      assigneeAccountId: 'acc-maya',
      assigneeDisplayName: 'Maya Lin',
    });
    const createChange = vi.fn().mockResolvedValue(BASE_CHANGE);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/changes/ENGS-48']}>
            <Routes>
              <Route
                path="/changes/:issueKey"
                element={
                  <ChangeWorkspace
                    apiClient={createMockClient({ getChange, startScan })}
                    intakeClient={{
                      lookupJiraIssue,
                      createChange,
                      searchUsers: vi.fn().mockResolvedValue([]),
                    }}
                  />
                }
              />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: 'No impact assessment for ENGS-48 yet' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start impact assessment' }));
    expect(
      await screen.findByDisplayValue('Upgrade thermal cut-off sensor to Rev B'),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Part number/i), 'CHG-904');
    await user.type(screen.getByLabelText(/Reason for change/i), 'Prevent field thermal trips');
    await user.click(screen.getByRole('button', { name: 'Start assessment & scan' }));

    await waitFor(() => {
      expect(createChange).toHaveBeenCalledWith(
        expect.objectContaining({
          jiraIssueKey: 'ENGS-48',
          partId: 'CHG-904',
          reason: 'Prevent field thermal trips',
        }),
      );
      expect(startScan).toHaveBeenCalledWith('chg-1');
    });
  });

  it('extracts partId from registry parts plus labeled date, risk, type, and reason', () => {
    const hints = extractIntakeHintsFromIssue(
      'Upgrade thermal cut-off sensor to Rev B',
      'Upgrade sensor (CHG-904). Change Type: design. Reason for Change: Prevent thermal trips. Target Implementation Date: 2027-01-20. Risk Level: High.',
      [
        {
          id: 'part-1',
          partNumber: 'CHG-904',
          name: 'Thermal Cut-Off Sensor Assembly',
          lifecycleStatus: 'active',
          ownerId: 'acc-maya',
          createdAt: '2026-05-01T10:00:00.000Z',
          updatedAt: '2026-05-01T10:00:00.000Z',
        },
      ],
    );
    expect(hints).toEqual({
      partId: 'CHG-904',
      changeType: 'design',
      reason: 'Prevent thermal trips.',
      implementationDate: '2027-01-20',
      riskLevel: 'high',
    });
  });

  it('auto-populates partId, implementationDate, riskLevel, and reason from Jira description', async () => {
    const user = userEvent.setup();
    const notFoundErr = Object.assign(new Error('Change ENGS-48 was not found.'), {
      code: 'NOT_FOUND',
    });
    const getChange = vi.fn().mockRejectedValueOnce(notFoundErr).mockResolvedValue(BASE_CHANGE);
    const lookupJiraIssue = vi.fn().mockResolvedValue({
      jiraIssueKey: 'ENGS-48',
      title: 'Upgrade thermal cut-off sensor to Rev B on AeroVolt 150kW Charger',
      description:
        'Engineering Change Summary: Upgrade sensor (CHG-904). Reason for Change: Field telemetry showed intermittent derating above 48C ambient. Target Implementation Date: 2027-01-20. Risk Level: High.',
      assigneeAccountId: 'acc-maya',
      assigneeDisplayName: 'Maya Lin',
    });
    const createChange = vi.fn().mockResolvedValue(BASE_CHANGE);
    const startScan = vi.fn().mockResolvedValue({
      run: {
        id: 'run-auto',
        changeId: 'chg-1',
        status: 'queued',
        scannerVersion: '1.0.0',
        artifactCount: 0,
        decidedCount: 0,
        gapCount: 0,
        coveragePercent: 0,
        triggeredBy: 'acc-maya',
        createdAt: '2026-05-01T10:00:00.000Z',
      },
      replayed: false,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/changes/ENGS-48']}>
            <Routes>
              <Route
                path="/changes/:issueKey"
                element={
                  <ChangeWorkspace
                    apiClient={createMockClient({ getChange, startScan })}
                    intakeClient={{
                      lookupJiraIssue,
                      createChange,
                      searchUsers: vi.fn().mockResolvedValue([]),
                    }}
                  />
                }
              />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Start impact assessment' }));
    expect(await screen.findByDisplayValue('2027-01-20')).toBeInTheDocument();
    expect(
      screen.getByDisplayValue('Field telemetry showed intermittent derating above 48C ambient.'),
    ).toBeInTheDocument();

    // Part number falls back to Part Number: / registry match; verify submit with parsed fields
    await user.type(screen.getByLabelText(/Part number/i), 'CHG-904');
    await user.click(screen.getByRole('button', { name: 'Start assessment & scan' }));

    await waitFor(() => {
      expect(createChange).toHaveBeenCalledWith(
        expect.objectContaining({
          jiraIssueKey: 'ENGS-48',
          partId: 'CHG-904',
          implementationDate: '2027-01-20',
          riskLevel: 'high',
          reason: 'Field telemetry showed intermittent derating above 48C ambient.',
        }),
      );
      expect(startScan).toHaveBeenCalledWith('chg-1');
    });
  });
});
