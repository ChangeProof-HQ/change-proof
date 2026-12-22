import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as useAppContextModule from '../hooks/useAppContext';
import { ThemeProvider } from '../theme/ThemeProvider';
import { AppShell } from './AppShell';
import { FULL_NAV_ITEMS } from './app-shell-nav';

describe('AppShell', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  it('renders product lockup, full declared navigation, title, context line, and settings action', async () => {
    const user = userEvent.setup();
    const onSettingsClick = vi.fn();

    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider initialTheme="light">
          <AppShell
            title="Impact Workspace"
            context="Project: ENG-1"
            navItems={FULL_NAV_ITEMS}
            notificationCenter={null}
            onSettingsClick={onSettingsClick}
          >
            <p>Shell body</p>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Impact Workspace' })).toBeInTheDocument();
    expect(screen.getByText('Project: ENG-1')).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Workspace navigation' });
    expect(nav).toBeInTheDocument();
    for (const item of FULL_NAV_ITEMS) {
      expect(screen.getByRole('link', { name: item.label })).toHaveAttribute('href', item.to);
    }
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page');

    const settingsBtn = screen.getByRole('button', { name: 'Settings' });
    await user.click(settingsBtn);
    expect(onSettingsClick).toHaveBeenCalledTimes(1);
  });

  it('is keyboard reachable via skip link and interactive landmarks', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider initialTheme="light">
          <AppShell title="Impact Workspace" navItems={FULL_NAV_ITEMS} notificationCenter={null}>
            <p>Content</p>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveFocus();
  });

  it('collapses and expands the sidebar to icon-only mode', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider initialTheme="light">
          <AppShell title="Impact Workspace" navItems={FULL_NAV_ITEMS} notificationCenter={null}>
            <p>Content</p>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');

    await user.click(collapseBtn);
    const expandBtn = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute('title', 'Workspace');
  });

  it('maintains separate sidebar and scrollable main landmarks in expanded and collapsed modes', async () => {
    const user = userEvent.setup();

    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider initialTheme="light">
          <AppShell title="Impact Workspace" navItems={FULL_NAV_ITEMS} notificationCenter={null}>
            <div style={{ height: '3000px' }}>Tall content</div>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    const shell = container.querySelector('.cp-shell');
    const sidebar = container.querySelector('.cp-shell-sidebar');
    const content = container.querySelector('.cp-shell-content');
    const main = container.querySelector('main#main-content.cp-shell-main');

    expect(shell).toBeInTheDocument();
    expect(sidebar).toBeInTheDocument();
    expect(content).toBeInTheDocument();
    expect(main).toBeInTheDocument();
    expect(main).toHaveAttribute('tabindex', '-1');

    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(shell).toHaveClass('cp-shell--collapsed');
    expect(sidebar).toBeInTheDocument();
    expect(main).toBeInTheDocument();
  });

  it('applies cp-shell--embedded when running inside an embedded Jira issue panel', () => {
    vi.spyOn(useAppContextModule, 'useAppContext').mockReturnValueOnce({
      siteUrl: 'https://example.atlassian.net',
      accountId: 'acc-1',
      projectId: '10001',
      projectKey: 'ENGS',
      spaceId: null,
      spaceKey: null,
      issueKey: 'ENGS-72',
    });

    const { container } = render(
      <MemoryRouter initialEntries={['/changes/ENGS-72']}>
        <ThemeProvider initialTheme="light">
          <AppShell title="ENGS-72" navItems={FULL_NAV_ITEMS} notificationCenter={null}>
            <p>Embedded panel content</p>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    const shell = container.querySelector('.cp-shell');
    expect(shell).toHaveClass('cp-shell--embedded');
  });
});
