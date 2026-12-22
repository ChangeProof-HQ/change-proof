import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { useAppContext } from '../hooks/useAppContext';
import { PHASE_1_NAV_ITEMS, type NavItem } from './app-shell-nav';
import { SemanticIcon } from './icons';
import { NotificationBell } from './notifications/NotificationBell';
import './AppShell.css';

const SIDEBAR_STORAGE_KEY = 'cp_sidebar_collapsed';

function readInitialCollapsed(): boolean {
  try {
    return (
      typeof window !== 'undefined' && window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1'
    );
  } catch {
    return false;
  }
}

export interface AppShellBackLink {
  label: string;
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
}

export interface AppShellProps {
  title: string;
  context?: string;
  contextBadge?: ReactNode;
  backLink?: AppShellBackLink;
  navItems?: readonly NavItem[];
  actions?: ReactNode;
  /** Overrides the default notification bell; pass null to omit it entirely. */
  notificationCenter?: ReactNode;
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
  contextBadge,
  backLink,
  navItems = PHASE_1_NAV_ITEMS,
  actions,
  notificationCenter,
  settingsTo,
  onSettingsClick,
  children,
}: AppShellProps) {
  const { issueKey } = useAppContext();
  const isEmbeddedPanel = Boolean(issueKey);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(readInitialCollapsed);

  function toggleSidebar() {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage restrictions inside sandboxed iframes.
      }
      return next;
    });
  }

  const shellClassName = [
    'cp-shell',
    isCollapsed ? 'cp-shell--collapsed' : '',
    isEmbeddedPanel ? 'cp-shell--embedded' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={shellClassName}>
      <a href="#main-content" className="cp-skip-link">
        Skip to main content
      </a>

      <aside className="cp-shell-sidebar">
        <div className="cp-shell-brand-bar">
          <span className={isCollapsed ? 'cp-sr-only' : 'cp-shell-brand-label'}>Navigation</span>
          <button
            type="button"
            className="cp-shell-collapse-btn"
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!isCollapsed}
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleSidebar}
          >
            <span
              className={
                isCollapsed
                  ? 'cp-shell-collapse-icon cp-shell-collapse-icon--collapsed'
                  : 'cp-shell-collapse-icon cp-shell-collapse-icon--expanded'
              }
              aria-hidden="true"
            >
              <SemanticIcon name="chevron-down" size="sm" />
            </span>
          </button>
        </div>

        <nav className="cp-shell-nav" aria-label="Workspace navigation">
          <ul className="cp-shell-nav-list">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  className="cp-shell-nav-link"
                  aria-label={item.label}
                  title={isCollapsed ? item.label : undefined}
                >
                  {item.icon ? <SemanticIcon name={item.icon} size="sm" /> : null}
                  <span className={isCollapsed ? 'cp-sr-only' : undefined}>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="cp-shell-content">
        <header className="cp-shell-header">
          <div className="cp-shell-header-text">
            {backLink ? (
              backLink.to ? (
                <Link to={backLink.to} className="cp-shell-back-link">
                  <span aria-hidden="true">←</span>
                  <span>{backLink.label}</span>
                </Link>
              ) : (
                <button
                  type="button"
                  className="cp-shell-back-link"
                  disabled={backLink.disabled}
                  onClick={backLink.onClick}
                >
                  <span aria-hidden="true">←</span>
                  <span>{backLink.label}</span>
                </button>
              )
            ) : null}
            <h1 className="cp-shell-title">{title}</h1>
            {context || contextBadge ? (
              <div className="cp-shell-context-row">
                {context ? <p className="cp-shell-context">{context}</p> : null}
                {contextBadge}
              </div>
            ) : null}
          </div>

          <div className="cp-shell-header-actions">
            {actions}
            {notificationCenter === undefined ? <NotificationBell /> : notificationCenter}
            {settingsTo ? (
              <Link to={settingsTo} className="cp-btn cp-btn-ghost">
                Settings
              </Link>
            ) : onSettingsClick ? (
              <button type="button" className="cp-btn cp-btn-ghost" onClick={onSettingsClick}>
                Settings
              </button>
            ) : null}
          </div>
        </header>

        <main id="main-content" className="cp-shell-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
