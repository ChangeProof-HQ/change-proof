import { describe, expect, it } from 'vitest';
import { appRoutes } from '../routes';
import { createAppBrowserRouter, getAppBasename } from './router';

describe('getAppBasename', () => {
  it('treats the site root as the root basename', () => {
    expect(getAppBasename('/')).toBe('/');
    expect(getAppBasename('')).toBe('/');
  });

  it('uses a Jira global page path as the basename, with or without a trailing slash', () => {
    expect(getAppBasename('/jira/apps/app-id/env-id')).toBe('/jira/apps/app-id/env-id');
    expect(getAppBasename('/jira/apps/app-id/env-id/')).toBe('/jira/apps/app-id/env-id');
  });

  it('uses a Confluence global page route as the basename', () => {
    expect(getAppBasename('/wiki/apps/app-id/env-id/changeproof')).toBe(
      '/wiki/apps/app-id/env-id/changeproof',
    );
  });
});

describe('createAppBrowserRouter', () => {
  it('matches the workspace route under a Forge global page base path', () => {
    const router = createAppBrowserRouter(appRoutes, '/jira/apps/app-id/env-id');

    expect(router.state.matches.at(-1)?.route.path).toBe('/');
  });

  it('keeps the base path when navigating to another screen', () => {
    const router = createAppBrowserRouter(appRoutes, '/jira/apps/app-id/env-id');

    void router.navigate('/audit');

    expect(router.state.location.pathname).toBe('/jira/apps/app-id/env-id/audit');
  });
});
