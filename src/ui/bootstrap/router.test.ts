import { afterEach, describe, expect, it } from 'vitest';
import { appRoutes } from '../routes';
import { createAppBrowserRouter, getAppBasename } from './router';

function routerAt(pathname: string) {
  window.history.replaceState(null, '', pathname);
  return createAppBrowserRouter(appRoutes, pathname);
}

describe('getAppBasename', () => {
  it('uses the site root for web paths, including deep links', () => {
    expect(getAppBasename('/')).toBe('/');
    expect(getAppBasename('')).toBe('/');
    expect(getAppBasename('/settings')).toBe('/');
    expect(getAppBasename('/changes/ENG-1')).toBe('/');
  });

  it('strips a Jira global page base, with or without a trailing slash', () => {
    expect(getAppBasename('/jira/apps/app-id/env-id')).toBe('/jira/apps/app-id/env-id');
    expect(getAppBasename('/jira/apps/app-id/env-id/')).toBe('/jira/apps/app-id/env-id');
    expect(getAppBasename('/jira/apps/app-id/env-id/audit')).toBe('/jira/apps/app-id/env-id');
  });

  it('strips a Confluence global page base and the declared route', () => {
    expect(getAppBasename('/wiki/apps/app-id/env-id')).toBe('/wiki/apps/app-id/env-id');
    expect(getAppBasename('/wiki/apps/app-id/env-id/changeproof')).toBe('/wiki/apps/app-id/env-id');
  });

  it('strips a legacy full page base', () => {
    expect(getAppBasename('/forge-apps/a/app-id/e/env-id/main')).toBe(
      '/forge-apps/a/app-id/e/env-id',
    );
  });
});

describe('createAppBrowserRouter', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('matches the workspace route under a Forge global page base path', () => {
    const router = routerAt('/jira/apps/app-id/env-id');

    expect(router.state.matches.at(-1)?.route.path).toBe('/');
  });

  it('matches a screen route under a Forge global page base path', () => {
    const router = routerAt('/jira/apps/app-id/env-id/audit');

    expect(router.state.matches.at(-1)?.route.path).toBe('/audit');
  });

  it('resolves a web deep link against the site root', () => {
    const router = routerAt('/settings');

    expect(router.state.matches.at(-1)?.route.path).toBe('/settings');
  });
});
