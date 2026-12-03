import type { FullContext } from '@forge/bridge';

export interface ForgeHistoryLocation {
  pathname: string;
  search: string;
  hash: string;
}

export interface ForgeHistory {
  location: ForgeHistoryLocation;
  push: (to: string) => void;
  replace: (to: string) => void;
  listen: (listener: (update: { location: ForgeHistoryLocation }) => void) => () => void;
}

export interface ForgeBootstrapResult {
  context: FullContext | null;
  isStandalone: boolean;
  history: ForgeHistory | null;
}

// The view context is fetched once during bootstrap, before React mounts. Hooks that need
// host project, space, or user details (hooks/useAppContext) read the cached result instead
// of calling the bridge again.
let bootstrapContext: FullContext | null = null;

/**
 * Returns the Forge view context resolved during bootstrap, or null in standalone mode.
 */
export function getBootstrapContext(): FullContext | null {
  return bootstrapContext;
}

/**
 * Returns true when running inside an Atlassian Forge iframe (or under Vitest bridge mocks).
 */
export function isForgeHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env?.MODE === 'test') return true;
  return window.parent !== window;
}

/**
 * Opens an external or Atlassian site URL using @forge/bridge router.open when inside
 * an Atlassian Forge iframe, falling back to window.open in standalone mode.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (typeof window === 'undefined') return;

  if (window.parent !== window && import.meta.env?.MODE !== 'test') {
    try {
      const { router } = await import('@forge/bridge');
      await router.open(url);
      return;
    } catch {
      // Fall back to standard browser open if bridge router fails.
    }
  }

  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Initializes the @forge/bridge view context and signals readiness to the Atlassian host.
 * Falls back immediately when running standalone in Vite dev.
 */
export async function bootstrapForge(): Promise<ForgeBootstrapResult> {
  if (!isForgeHost()) {
    return { context: null, isStandalone: true, history: null };
  }

  try {
    const { view } = await import('@forge/bridge');
    await view.theme.enable().catch(() => undefined);
    const [context, history] = await Promise.all([
      view.getContext(),
      view.createHistory().catch(() => null),
    ]);
    await view.emitReadyEvent().catch(() => undefined);
    bootstrapContext = context;
    return { context, isStandalone: false, history: (history as ForgeHistory | null) ?? null };
  } catch {
    return { context: null, isStandalone: true, history: null };
  }
}
