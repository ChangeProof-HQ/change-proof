import { Link } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { PHASE_0_NAV_ITEMS } from '../../components/app-shell-nav';

/**
 * Fallback route rendered for unrecognized paths.
 */
export function NotFound() {
  return (
    <AppShell
      title="Page not found"
      context="The requested route does not exist"
      navItems={PHASE_0_NAV_ITEMS}
    >
      <section aria-labelledby="not-found-heading">
        <h2 id="not-found-heading">We could not find that page</h2>
        <p>Check the address or return to the Impact Workspace.</p>
        <Link to="/" className="cp-btn cp-btn-primary">
          Return to Workspace
        </Link>
      </section>
    </AppShell>
  );
}
