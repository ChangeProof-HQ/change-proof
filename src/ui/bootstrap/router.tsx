import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router';

export function createAppBrowserRouter(routes: RouteObject[]) {
  return createBrowserRouter(routes);
}

export function createAppMemoryRouter(routes: RouteObject[], initialEntries: string[] = ['/']) {
  return createMemoryRouter(routes, { initialEntries });
}
