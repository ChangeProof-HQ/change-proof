import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router';
import { isForgeHost } from './forge';

/**
 * Resolves the router basename for the current host.
 *
 * Inside Forge the Custom UI is served from a CDN path such as
 * `/{appId}/{envId}/{deploymentId}/{resourceKey}/_ctx_{token}/`, which is the runtime root of the
 * app; every screen route hangs off it. On the web the runtime is the site root, so a pathname
 * like `/settings` must stay a deep link rather than becoming its own base (screens.md).
 */
export function getAppBasename(pathname: string, forgeHost: boolean): string {
  if (!forgeHost) {
    return '/';
  }
  // The runtime base ends at the `_ctx_{token}` segment; anything after it is an app route.
  const runtimeMatch = /^(.*\/_ctx_[^/]+)/.exec(pathname);
  const base = runtimeMatch?.[1] ?? pathname;
  const trimmed = base.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function createAppBrowserRouter(
  routes: RouteObject[],
  pathname: string = window.location.pathname,
  forgeHost: boolean = isForgeHost(),
) {
  return createBrowserRouter(routes, { basename: getAppBasename(pathname, forgeHost) });
}

export function createAppMemoryRouter(routes: RouteObject[], initialEntries: string[] = ['/']) {
  return createMemoryRouter(routes, { initialEntries });
}
