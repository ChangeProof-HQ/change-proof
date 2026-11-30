import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { isForgeHost } from '../bootstrap/forge';
import type { ThemeMode } from './theme';

export interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function normalizeThemeMode(colorMode: unknown): ThemeMode {
  return colorMode === 'dark' ? 'dark' : 'light';
}

export interface ThemeProviderProps {
  children: ReactNode;
  initialTheme?: ThemeMode;
}

/**
 * Applies ChangeProof design tokens via `data-theme` and tracks the Forge host theme (NFR-031).
 */
export function ThemeProvider({ children, initialTheme = 'light' }: ThemeProviderProps) {
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    async function syncHostTheme() {
      if (!isForgeHost()) return;

      try {
        const { events, view } = await import('@forge/bridge');
        await view.theme.enable().catch(() => undefined);

        const ctx = await view.getContext().catch(() => null);
        if (active && ctx?.theme?.colorMode) {
          setTheme(normalizeThemeMode(ctx.theme.colorMode));
        }

        const subscription = await events.on('THEME_CHANGE', (payload: unknown) => {
          if (!active) return;
          const colorMode =
            typeof payload === 'object' && payload !== null && 'colorMode' in payload
              ? (payload as { colorMode?: unknown }).colorMode
              : payload;
          setTheme(normalizeThemeMode(colorMode));
        });
        if (subscription && typeof subscription.unsubscribe === 'function') {
          unsubscribe = subscription.unsubscribe;
        }
      } catch {
        // Ignore when running outside Forge host
      }
    }

    void syncHostTheme();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <div data-theme={theme} data-testid="theme-root">
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
