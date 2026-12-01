import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../theme/ThemeProvider';
import { AppShell } from './AppShell';
import { FULL_NAV_ITEMS } from './app-shell-nav';

describe('AppShell', () => {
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
            onSettingsClick={onSettingsClick}
          >
            <p>Shell body</p>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('img', { name: 'ChangeProof' })).toBeInTheDocument();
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
          <AppShell title="Impact Workspace" navItems={FULL_NAV_ITEMS}>
            <p>Content</p>
          </AppShell>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: 'ChangeProof home' })).toHaveFocus();
  });
});
