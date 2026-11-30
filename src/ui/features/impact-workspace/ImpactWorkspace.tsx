import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import { AppShell, PHASE_0_NAV_ITEMS } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';

/**
 * Impact Workspace screen (FEAT-001).
 * Phase 0 renders the empty workspace state with the empty-workbench illustration.
 */
export function ImpactWorkspace() {
  return (
    <AppShell
      title="Impact Workspace"
      context="No Jira project configured"
      navItems={PHASE_0_NAV_ITEMS}
    >
      <EmptyState
        illustrationSrc={emptyWorkbenchUrl}
        illustrationAlt="Clean workbench with a single unlinked tag, indicating no engineering changes are in scope yet"
        headline="No engineering changes in scope"
        body="Create a change issue in a configured Jira project to start tracing impacted artifacts and coverage."
      />
    </AppShell>
  );
}
