import { useMemo } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { createAppBrowserRouter, createAppMemoryRouter } from './bootstrap/router';
import { ForgeRuntimeProvider } from './bootstrap/forgeContext';
import { appRoutes } from './routes';
import { ThemeProvider } from './theme/ThemeProvider';
import type { ThemeMode } from './theme/theme';

export interface AppProps {
  initialTheme?: ThemeMode;
  initialEntries?: string[];
  siteUrl?: string | null;
}

/**
 * Root ChangeProof Custom UI composition: QueryClient, ThemeProvider, and RouterProvider.
 */
export function App({ initialTheme = 'light', initialEntries, siteUrl = null }: AppProps) {
  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            refetchOnWindowFocus: false,
          },
        },
      }),
    [],
  );

  const router = useMemo(
    () =>
      initialEntries
        ? createAppMemoryRouter(appRoutes, initialEntries)
        : createAppBrowserRouter(appRoutes),
    [initialEntries],
  );

  const forgeRuntime = useMemo(() => ({ siteUrl }), [siteUrl]);

  return (
    <ForgeRuntimeProvider value={forgeRuntime}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider initialTheme={initialTheme}>
          <RouterProvider router={router} />
        </ThemeProvider>
      </QueryClientProvider>
    </ForgeRuntimeProvider>
  );
}
