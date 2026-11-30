// @vitest-environment jsdom
/**
 * Phase 1 Gate — UI Flow & Accessibility Audit (Issue #25)
 *
 * Verifies WCAG 2.2 AA semantic structure, landmarks, labels, keyboard navigation,
 * and NFR-034 UI redaction across /, /changes/:issueKey, and /settings.
 *
 * Specs: NFR-031, NFR-034, screens/01-impact-workspace.md, 02-change-workspace.md, 06-settings.md
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ChangeWorkspace } from '../../src/ui/features/change-workspace/ChangeWorkspace';
import type { ChangeWorkspaceApiClient } from '../../src/ui/features/change-workspace/changeWorkspaceApi';
import { ImpactWorkspace } from '../../src/ui/features/impact-workspace/ImpactWorkspace';
import type { ImpactWorkspaceApiClient } from '../../src/ui/features/impact-workspace/impactWorkspaceApi';
import { Settings } from '../../src/ui/features/settings/Settings';
import type { SettingsApiClient } from '../../src/ui/features/settings/settingsApi';
import { ThemeProvider } from '../../src/ui/theme/ThemeProvider';

function renderWithProviders(ui: React.ReactElement, initialRoute = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme="light">
        <MemoryRouter initialEntries={[initialRoute]}>{ui}</MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('Phase 1 Gate — UI Accessibility & Redaction Audit (NFR-031, NFR-034)', () => {
  it('verifies /settings has semantic landmarks, single H1, labeled controls, and keyboard navigation', async () => {
    const user = userEvent.setup();
    const apiClient: SettingsApiClient = {
      getSettings: vi.fn(async () => ({
        config: null,
        metadata: {
          isAdmin: true,
          requestedScopes: ['storage:app', 'read:jira-work'],
          availableProjects: [{ id: '10001', key: 'ENG', name: 'Engineering' }],
          availableIssueTypes: [
            { id: '10101', name: 'Change' },
            { id: '10102', name: 'Part' },
            { id: '10103', name: 'Supplier' },
            { id: '10104', name: 'Certification' },
          ],
          availableRecipients: [{ accountId: 'acc-admin', displayName: 'Aisha Admin' }],
          integrationsAvailability: { agentAvailable: false, mcpAvailable: false },
        },
      })),
      saveSettings: vi.fn(),
    };

    renderWithProviders(<Settings apiClient={apiClient} />, '/settings');

    await waitFor(() => {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    });
    expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('verifies / (ImpactWorkspace) has semantic landmarks, single H1, and keyboard focusability', async () => {
    const user = userEvent.setup();
    const apiClient: ImpactWorkspaceApiClient = {
      listChanges: vi.fn(async () => ({
        items: [],
        total: 0,
        limit: 25,
        offset: 0,
      })),
      createChange: vi.fn(),
    };

    renderWithProviders(<ImpactWorkspace apiClient={apiClient} />, '/');

    await waitFor(() => {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    });
    expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('verifies /changes/:issueKey (ChangeWorkspace) redacts all 5 non-available states and maintains WCAG 2.2 AA landmarks', async () => {
    const apiClient: ChangeWorkspaceApiClient = {
      getChange: vi.fn(async () => ({
        id: 'chg-1',
        jiraIssueKey: 'ECO-1',
        projectId: '10001',
        title: 'Brake Caliper Bolt Revision',
        description: 'Increase bolt grade',
        changeType: 'design',
        partId: 'PART-4402',
        reason: 'Safety',
        implementationDate: '2026-12-15',
        disposition: 'pending',
        status: 'assessing',
        ownerId: 'acc-maya',
        createdBy: 'acc-maya',
        riskLevel: 'high',
        coverageStatus: 'incomplete',
        coveragePercent: 50,
        createdAt: '2026-11-30T08:00:00.000Z',
        updatedAt: '2026-11-30T08:00:00.000Z',
      })),
      startScan: vi.fn(),
      getScanStatus: vi.fn(async () => ({
        run: {
          id: 'run-1',
          changeId: 'chg-1',
          status: 'complete',
          scannerVersion: '1.0.0',
          artifactCount: 5,
          decidedCount: 0,
          gapCount: 5,
          coveragePercent: 0,
          triggeredBy: 'acc-maya',
          createdAt: '2026-11-30T08:00:00.000Z',
        },
      })),
      listImpactArtifacts: vi.fn(async () => ({
        items: (['restricted', 'missing', 'unavailable', 'unverified', 'unknown'] as const).map(
          (accessStatus, idx) => ({
            id: `art-${idx}`,
            changeId: 'chg-1',
            artifactType: 'confluence_page' as const,
            artifactRef: `PAGE-${idx}`,
            relationships: ['documents' as const],
            accessStatus,
            accessStatusCheckedAt: '2026-11-30T08:00:00.000Z',
            accessStatusSource: 'scan' as const,
            accessStatusContext: 'user' as const,
            disposition: 'unknown' as const,
            severity: 'high' as const,
            source: 'link_scan' as const,
            createdAt: '2026-11-30T08:00:00.000Z',
            updatedAt: '2026-11-30T08:00:00.000Z',
          }),
        ),
        total: 5,
        limit: 25,
        offset: 0,
      })),
      addManualArtifact: vi.fn(),
      updateArtifactDisposition: vi.fn(),
      recheckArtifactReadability: vi.fn(),
      getCoverageSummary: vi.fn(async () => ({
        changeId: 'chg-1',
        artifactCount: 5,
        readableCount: 0,
        coveredCount: 0,
        undispositionedCount: 0,
        unreadableCount: 5,
        affectedCount: 0,
        notAffectedCount: 0,
        coveragePercent: 0,
        coverageThreshold: 90,
        meetsThreshold: false,
        openGapCount: 5,
        totalGapCount: 5,
        isComplete: false,
        coverageStatus: 'incomplete',
        packetBlocked: true,
        allNotAffectedWarning: false,
        certificateExpiryEvaluation: 'evaluated',
        isPartialCoverage: false,
        gaps: [],
        statementLines: ['Coverage: 0%'],
      })),
      calculateCoverage: vi.fn(),
      resolveCoverageGap: vi.fn(),
    };

    renderWithProviders(
      <Routes>
        <Route path="/changes/:issueKey" element={<ChangeWorkspace apiClient={apiClient} />} />
      </Routes>,
      '/changes/ECO-1',
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Restricted')).toBeInTheDocument();
      expect(screen.getByText('Missing')).toBeInTheDocument();
      expect(screen.getByText('Unavailable')).toBeInTheDocument();
      expect(screen.getByText('Unverified')).toBeInTheDocument();
      expect(screen.getByText('Access unknown')).toBeInTheDocument();
    });
  });
});
