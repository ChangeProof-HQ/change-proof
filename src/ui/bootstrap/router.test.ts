import { afterEach, describe, expect, it } from 'vitest';
import { appRoutes } from '../routes';
import { createAppBrowserRouter, getAppBasename } from './router';

const FORGE_RUNTIME_PATH =
  '/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e/fa6889f8/main-ui/_ctx_abc123';

function routerAt(pathname: string, forgeHost: boolean) {
  window.history.replaceState(null, '', pathname);
  return createAppBrowserRouter(appRoutes, pathname, forgeHost);
}

describe('getAppBasename', () => {
  it('uses the site root on the web, including deep links', () => {
    expect(getAppBasename('/', false)).toBe('/');
    expect(getAppBasename('', false)).toBe('/');
    expect(getAppBasename('/settings', false)).toBe('/');
    expect(getAppBasename('/changes/ENG-1', false)).toBe('/');
  });

  it('uses the Forge Custom UI runtime path as the base, with or without a trailing slash', () => {
    expect(getAppBasename(`${FORGE_RUNTIME_PATH}/`, true)).toBe(FORGE_RUNTIME_PATH);
    expect(getAppBasename(FORGE_RUNTIME_PATH, true)).toBe(FORGE_RUNTIME_PATH);
  });

  it('falls back to the site root inside Forge when the pathname is empty', () => {
    expect(getAppBasename('/', true)).toBe('/');
  });
});

describe('createAppBrowserRouter', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('matches the workspace route under the Forge runtime base path', () => {
    const router = routerAt(`${FORGE_RUNTIME_PATH}/`, true);

    expect(router.state.matches.at(-1)?.route.path).toBe('/');
  });

  it('matches a screen route under the Forge runtime base path', () => {
    const router = routerAt(`${FORGE_RUNTIME_PATH}/audit`, true);

    expect(router.state.matches.at(-1)?.route.path).toBe('/audit');
  });

  it('resolves a web deep link against the site root', () => {
    const router = routerAt('/settings', false);

    expect(router.state.matches.at(-1)?.route.path).toBe('/settings');
  });
});
