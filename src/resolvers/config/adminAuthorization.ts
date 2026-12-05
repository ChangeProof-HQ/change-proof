import type { RequestContext } from '../lib/context';

/**
 * Server-side administrator authorization for settings and analytics operations.
 *
 * NFR-017 and NFR-024 require every privileged action to be authorized against the
 * Atlassian product the function runs in, using the acting user's own permissions.
 * Every unexpected branch — no principal, ambiguous product, a probe that throws,
 * or a probe that returns anything other than `true` — is a denial.
 */

export interface AdministratorPermissionProbe {
  hasAdministratorPermission(ctx: RequestContext): Promise<boolean>;
}

export interface AdministratorPermissionProbes {
  jira: AdministratorPermissionProbe;
  confluence: AdministratorPermissionProbe;
}

export interface AdministratorAuthorizationPort {
  isAdmin(ctx: RequestContext): Promise<boolean>;
}

function isEstablishedPrincipal(ctx: RequestContext | undefined | null): boolean {
  return Boolean(ctx && ctx.accountId && ctx.cloudId);
}

/**
 * Builds the single `isAdmin` port shared by the settings and telemetry resolvers.
 * It never caches an allow decision, so a permission revoked in Atlassian is
 * effective on the next call, and one user's result cannot authorize another.
 */
export function createAdministratorAuthorization(
  probes: AdministratorPermissionProbes,
): AdministratorAuthorizationPort {
  return {
    async isAdmin(ctx: RequestContext): Promise<boolean> {
      if (!isEstablishedPrincipal(ctx)) {
        return false;
      }

      try {
        if (ctx.product === 'jira') {
          return (await probes.jira.hasAdministratorPermission(ctx)) === true;
        }
        if (ctx.product === 'confluence') {
          return (await probes.confluence.hasAdministratorPermission(ctx)) === true;
        }
        // An ambiguous product context cannot establish an allow.
        return false;
      } catch {
        // An upstream failure or unreadable response is a denial, never an allow.
        return false;
      }
    },
  };
}
