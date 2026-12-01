import { act, render, screen, waitFor } from '@testing-library/react';
import { events, view } from '@forge/bridge';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from './ThemeProvider';
import { useTheme } from './theme-context';

function ThemeProbe() {
  const { theme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-value">{theme}</span>
      <button type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
        Toggle
      </button>
    </div>
  );
}

describe('ThemeProvider (NFR-031)', () => {
  it('applies host theme from Forge view.getContext and switches on THEME_CHANGE event', async () => {
    let themeChangeHandler: ((payload: unknown) => void) | undefined;
    vi.mocked(events.on).mockImplementation(async (eventName, cb) => {
      if (eventName === 'THEME_CHANGE') {
        themeChangeHandler = cb as (payload: unknown) => void;
      }
      return { unsubscribe: vi.fn() };
    });

    vi.mocked(view.getContext).mockResolvedValueOnce({
      accountId: 'mock-account',
      cloudId: 'mock-cloud',
      environmentId: 'mock-env',
      environmentType: 'DEVELOPMENT',
      extension: { type: 'jira:globalPage' },
      localId: 'mock-local',
      locale: 'en-US',
      moduleKey: 'changeproof-workspace',
      siteUrl: 'https://mock.atlassian.net',
      timezone: 'UTC',
      theme: { colorMode: 'dark' },
    });

    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('theme-value')).toHaveTextContent('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(screen.getByTestId('theme-root')).toHaveAttribute('data-theme', 'dark');
    });

    act(() => {
      themeChangeHandler?.({ colorMode: 'light' });
    });

    expect(screen.getByTestId('theme-value')).toHaveTextContent('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(screen.getByTestId('theme-root')).toHaveAttribute('data-theme', 'light');
  });
});
