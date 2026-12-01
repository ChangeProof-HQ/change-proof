import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router';

/**
 * Forge serves an app under a host-owned path:
 * - Jira global page: `/jira/apps/{appId}/{envId}`
 * - Confluence global page: `/wiki/apps/{appId}/{envId}`
 * - legacy full page: `/forge-apps/a/{appId}/e/{envId}`
 *
 * Anything else is a normal web path, where the site root is the router root. Treating an
 * arbitrary pathname as the base would make a deep link like `/settings` its own basename, so
 * only the known Forge prefixes are stripped (screens.md).
 */
const FORGE_BASE_PATTERNS: readonly RegExp[] = [
  /^\/(?:jira|wiki)\/apps\/[^/]+\/[^/]+/,
  /^\/forge-apps\/a\/[^/]+\/e\/[^/]+/,
];

export function getAppBasename(pathname: string): string {
  for (const pattern of FORGE_BASE_PATTERNS) {
    const match = pattern.exec(pathname);
    if (match) {
      return match[0];
    }
  }
  return '/';
}

export function createAppBrowserRouter(
  routes: RouteObject[],
  pathname: string = window.location.pathname,
) {
  return createBrowserRouter(routes, { basename: getAppBasename(pathname) });
}

export function createAppMemoryRouter(routes: RouteObject[], initialEntries: string[] = ['/']) {
  return createMemoryRouter(routes, { initialEntries });
}
