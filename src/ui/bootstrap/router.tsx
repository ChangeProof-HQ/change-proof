import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router';

/**
 * Derives the router basename from the host URL.
 *
 * Forge hosts a global page at `/jira/apps/{appId}/{envId}` (and the Confluence equivalent), so
 * the router must treat that prefix as its root or no screen route matches (screens.md).
 */
export function getAppBasename(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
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
