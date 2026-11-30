import type { FullContext } from '@forge/bridge';

export interface ForgeBootstrapResult {
  context: FullContext | null;
  isStandalone: boolean;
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
 * Initializes the @forge/bridge view context and signals readiness to the Atlassian host.
 * Falls back immediately when running standalone in Vite dev or Playwright E2E.
 */
export async function bootstrapForge(): Promise<ForgeBootstrapResult> {
  if (!isForgeHost()) {
    return { context: null, isStandalone: true };
  }

  try {
    const { view } = await import('@forge/bridge');
    await view.theme.enable().catch(() => undefined);
    const context = await view.getContext();
    await view.emitReadyEvent().catch(() => undefined);
    return { context, isStandalone: false };
  } catch {
    return { context: null, isStandalone: true };
  }
}
