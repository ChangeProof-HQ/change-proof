import { useMemo } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { createAppBrowserRouter, createAppMemoryRouter } from './bootstrap/router';
import { appRoutes } from './routes';
import { ThemeProvider } from './theme/ThemeProvider';
import type { ThemeMode } from './theme/theme';

export interface AppProps {
  initialTheme?: ThemeMode;
  initialEntries?: string[];
}

/**
 * Root ChangeProof Custom UI composition: QueryClient, ThemeProvider, and RouterProvider.
 */
export function App({ initialTheme = 'light', initialEntries }: AppProps) {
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

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme={initialTheme}>
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
