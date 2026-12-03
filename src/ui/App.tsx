import { useEffect, useMemo, useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import type { ForgeHistory } from './bootstrap/forge';
import { createAppBrowserRouter, createAppMemoryRouter } from './bootstrap/router';
import { ForgeRuntimeProvider } from './bootstrap/forgeContext';
import { appRoutes } from './routes';
import { ThemeProvider } from './theme/ThemeProvider';
import type { ThemeMode } from './theme/theme';

export interface AppProps {
  initialTheme?: ThemeMode;
  initialEntries?: string[];
  siteUrl?: string | null;
  accountId?: string | null;
  forgeHistory?: ForgeHistory | null;
}

function formatLocation(loc: { pathname: string; search: string; hash: string }): string {
  return `${loc.pathname || '/'}${loc.search || ''}${loc.hash || ''}`;
}

/**
 * Root ChangeProof Custom UI composition: QueryClient, ThemeProvider, and RouterProvider.
 */
export function App({
  initialTheme = 'light',
  initialEntries,
  siteUrl = null,
  accountId = null,
  forgeHistory = null,
}: AppProps) {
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

  const router = useMemo(() => {
    if (initialEntries) {
      return createAppMemoryRouter(appRoutes, initialEntries);
    }
    if (forgeHistory) {
      return createAppMemoryRouter(appRoutes, [formatLocation(forgeHistory.location)]);
    }
    return createAppBrowserRouter(appRoutes);
  }, [forgeHistory, initialEntries]);

  const isSyncingRef = useRef(false);

  useEffect(() => {
    if (!forgeHistory || initialEntries) {
      return;
    }

    const unsubscribeRouter = router.subscribe((state) => {
      if (isSyncingRef.current) {
        return;
      }
      const routerPath = formatLocation(state.location);
      const hostPath = formatLocation(forgeHistory.location);
      if (routerPath === hostPath) {
        return;
      }
      isSyncingRef.current = true;
      try {
        if (state.historyAction === 'REPLACE') {
          forgeHistory.replace(routerPath);
        } else {
          forgeHistory.push(routerPath);
        }
      } finally {
        isSyncingRef.current = false;
      }
    });

    const unlistenHost = forgeHistory.listen(({ location }) => {
      if (isSyncingRef.current) {
        return;
      }
      const hostPath = formatLocation(location);
      const routerPath = formatLocation(router.state.location);
      if (hostPath === routerPath) {
        return;
      }
      isSyncingRef.current = true;
      void router.navigate(hostPath, { replace: true }).finally(() => {
        isSyncingRef.current = false;
      });
    });

    return () => {
      unsubscribeRouter();
      unlistenHost();
    };
  }, [forgeHistory, initialEntries, router]);

  const forgeRuntime = useMemo(() => ({ siteUrl, accountId }), [siteUrl, accountId]);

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
