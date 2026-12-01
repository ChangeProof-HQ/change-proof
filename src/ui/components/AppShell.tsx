import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import lockupLightUrl from '../../../.assets/brand/changeproof-lockup.svg';
import lockupDarkUrl from '../../../.assets/brand/changeproof-lockup-dark.svg';
import { useTheme } from '../theme/ThemeProvider';
import { SemanticIcon, type SemanticIconName } from './icons';
import './AppShell.css';

export interface NavItem {
  label: string;
  to: string;
  icon?: SemanticIconName;
}

export const PHASE_0_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
];

export const PHASE_1_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
  { label: 'Settings', to: '/settings', icon: 'gap' },
];

export const PHASE_2_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
  { label: 'Audit Trail', to: '/audit', icon: 'disposition' },
  { label: 'Settings', to: '/settings', icon: 'gap' },
];

export const FULL_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
  { label: 'Registry', to: '/registry', icon: 'coverage' },
  { label: 'Audit Trail', to: '/audit', icon: 'disposition' },
  { label: 'Settings', to: '/settings', icon: 'gap' },
];

export interface AppShellProps {
  title: string;
  context?: string;
  navItems?: readonly NavItem[];
  settingsTo?: string;
  onSettingsClick?: () => void;
  children: ReactNode;
}

/**
 * Shared ChangeProof application shell with brand lockup, workspace navigation,
 * page header, context line, optional settings action, and accessible landmarks (NFR-031).
 */
export function AppShell({
  title,
  context,
  navItems = PHASE_1_NAV_ITEMS,
  settingsTo,
  onSettingsClick,
  children,
}: AppShellProps) {
  const { theme } = useTheme();
  const lockupSrc = theme === 'dark' ? lockupDarkUrl : lockupLightUrl;

  return (
    <div className="cp-shell">
      <a href="#main-content" className="cp-skip-link">
        Skip to main content
      </a>

      <aside className="cp-shell-sidebar">
        <Link to="/" className="cp-shell-brand" aria-label="ChangeProof home">
          <img src={lockupSrc} alt="ChangeProof" className="cp-shell-lockup" />
        </Link>

        <nav aria-label="Workspace navigation">
          <ul className="cp-shell-nav-list">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/'} className="cp-shell-nav-link">
                  {item.icon ? <SemanticIcon name={item.icon} size="sm" /> : null}
                  <span>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="cp-shell-content">
        <header className="cp-shell-header">
          <div className="cp-shell-header-text">
            <h1 className="cp-shell-title">{title}</h1>
            {context ? <p className="cp-shell-context">{context}</p> : null}
          </div>

          {settingsTo ? (
            <Link to={settingsTo} className="cp-btn cp-btn-ghost">
              Settings
            </Link>
          ) : onSettingsClick ? (
            <button type="button" className="cp-btn cp-btn-ghost" onClick={onSettingsClick}>
              Settings
            </button>
          ) : null}
        </header>

        <main id="main-content" className="cp-shell-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
