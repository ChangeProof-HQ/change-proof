import { useMemo } from 'react';
import { getBootstrapContext } from '../bootstrap/forge';
import { useForgeRuntimeContext } from '../bootstrap/forgeContext';

/**
 * Host context the Custom UI runs in, derived from the Forge view context resolved during
 * bootstrap. Every field is null in standalone mode or when the host does not supply it.
 */
export interface AppHostContext {
  siteUrl: string | null;
  accountId: string | null;
  projectId: string | null;
  projectKey: string | null;
  spaceId: string | null;
  spaceKey: string | null;
  /** Jira issue key of the host panel context, when the app is embedded on an issue. */
  issueKey: string | null;
}

const NULL_HOST_CONTEXT: AppHostContext = {
  siteUrl: null,
  accountId: null,
  projectId: null,
  projectKey: null,
  spaceId: null,
  spaceKey: null,
  issueKey: null,
};

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

interface HostProject {
  id?: unknown;
  key?: unknown;
}

interface HostSpace {
  id?: unknown;
  key?: unknown;
}

interface HostExtension {
  project?: HostProject;
  issue?: { key?: unknown };
  space?: HostSpace;
}

/**
 * Pure derivation of the host context from a Forge view context. Takes an untyped context so
 * tests can pin the Jira and Confluence shapes without touching the bootstrap cache.
 */
export function deriveAppHostContext(
  context: unknown,
  runtimeSiteUrl: string | null,
): AppHostContext {
  const ctx = context as
    { accountId?: unknown; siteUrl?: unknown; extension?: HostExtension } | null | undefined;
  if (!ctx) {
    return runtimeSiteUrl ? { ...NULL_HOST_CONTEXT, siteUrl: runtimeSiteUrl } : NULL_HOST_CONTEXT;
  }

  const extension = ctx.extension ?? {};
  return {
    siteUrl: asString(ctx.siteUrl) ?? runtimeSiteUrl,
    accountId: asString(ctx.accountId),
    projectId: asString(extension.project?.id),
    projectKey: asString(extension.project?.key),
    spaceId: asString(extension.space?.id),
    spaceKey: asString(extension.space?.key),
    issueKey: asString(extension.issue?.key),
  };
}

/**
 * Reads the host project, space, and user context for the current Forge environment.
 *
 * The view context is fetched exactly once by the bootstrap before React mounts; this hook
 * reads the cached result and never calls the bridge itself.
 */
export function useAppContext(): AppHostContext {
  const runtime = useForgeRuntimeContext();
  return useMemo(
    () => deriveAppHostContext(getBootstrapContext(), runtime.siteUrl),
    [runtime.siteUrl],
  );
}
