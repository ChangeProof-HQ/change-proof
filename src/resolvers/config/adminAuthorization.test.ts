// @vitest-environment node
/**
 * Administrator authorization tests.
 * Specs: NFR-017 (server-side, deny-by-default permission enforcement),
 *        NFR-024 (no client-supplied identity; absence of an allow is a denial),
 *        FEAT-008 (admin-only setup and configuration).
 */
import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsService } from '../../services/analytics';
import type { ConfigService } from '../../services/config';
import { ERROR_CODES } from '../lib/errors';
import { createTelemetryResolvers } from '../telemetry/resolver';
import { createProductionSettingsAuth } from '../bootstrap';
import { createAdministratorAuthorization } from './adminAuthorization';
import { createConfigResolvers } from './resolver';

const JIRA_CONTEXT = {
  accountId: 'acc-admin',
  cloudId: 'cloud-1',
  correlationId: 'corr-admin',
  product: 'jira',
  extension: { type: 'jira:globalPage' },
};

const CONFLUENCE_CONTEXT = {
  accountId: 'acc-admin',
  cloudId: 'cloud-1',
  correlationId: 'corr-admin',
  product: 'confluence',
  extension: { type: 'confluence:globalPage' },
};

function probes(
  overrides: {
    jira?: (ctx: unknown) => Promise<boolean>;
    confluence?: (ctx: unknown) => Promise<boolean>;
  } = {},
) {
  return {
    jira: {
      hasAdministratorPermission: overrides.jira ?? (async () => Promise.resolve(false)),
    },
    confluence: {
      hasAdministratorPermission: overrides.confluence ?? (async () => Promise.resolve(false)),
    },
  };
}

function analyticsService(): AnalyticsService {
  return {
    emit: vi.fn(),
    runRetention: vi.fn(),
    eraseSubject: vi.fn(async () => ({ ok: true as const, value: { strippedRows: 0 } })),
    runEvaluation: vi.fn(),
    ingestEvaluationScores: vi.fn(),
  } as unknown as AnalyticsService;
}

function configService(): ConfigService {
  return {
    getConfig: vi.fn(async () => ({ ok: true as const, value: null })),
    saveConfig: vi.fn(),
    canScanProject: vi.fn(),
    exportConfig: vi.fn(),
  } as unknown as ConfigService;
}

describe('administrator authorization', () => {
  it('allows a Jira user whom Jira reports as ADMINISTER', async () => {
    const auth = createAdministratorAuthorization(probes({ jira: async () => true }));

    await expect(auth.isAdmin(JIRA_CONTEXT as never)).resolves.toBe(true);
  });

  it('allows a Confluence user with the site-wide administer operation', async () => {
    const auth = createAdministratorAuthorization(probes({ confluence: async () => true }));

    await expect(auth.isAdmin(CONFLUENCE_CONTEXT as never)).resolves.toBe(true);
  });

  it('denies a user whom the product reports as a non-admin', async () => {
    const jira = createAdministratorAuthorization(probes({ jira: async () => false }));
    const confluence = createAdministratorAuthorization(probes({ confluence: async () => false }));

    await expect(jira.isAdmin(JIRA_CONTEXT as never)).resolves.toBe(false);
    await expect(confluence.isAdmin(CONFLUENCE_CONTEXT as never)).resolves.toBe(false);
  });

  it('denies when the principal or product context is missing', async () => {
    const jiraProbe = vi.fn(async () => true);
    const confluenceProbe = vi.fn(async () => true);
    const auth = createAdministratorAuthorization({
      jira: { hasAdministratorPermission: jiraProbe },
      confluence: { hasAdministratorPermission: confluenceProbe },
    });

    await expect(
      auth.isAdmin({ cloudId: 'cloud-1', correlationId: 'c', product: 'jira' } as never),
    ).resolves.toBe(false);
    await expect(
      auth.isAdmin({ accountId: 'acc', correlationId: 'c', product: 'jira' } as never),
    ).resolves.toBe(false);
    await expect(
      auth.isAdmin({
        accountId: 'acc',
        cloudId: 'cloud-1',
        correlationId: 'c',
        product: 'unknown',
      } as never),
    ).resolves.toBe(false);
    await expect(auth.isAdmin(undefined as never)).resolves.toBe(false);

    expect(jiraProbe).not.toHaveBeenCalled();
    expect(confluenceProbe).not.toHaveBeenCalled();
  });

  it('denies when the upstream permission call fails', async () => {
    const auth = createAdministratorAuthorization(
      probes({
        jira: async () => {
          throw new Error('upstream unavailable');
        },
      }),
    );

    await expect(auth.isAdmin(JIRA_CONTEXT as never)).resolves.toBe(false);
  });

  it('denies when a probe answers with a non-boolean truthy value', async () => {
    const auth = createAdministratorAuthorization({
      jira: { hasAdministratorPermission: async () => 'yes' as unknown as boolean },
      confluence: { hasAdministratorPermission: async () => true },
    });

    await expect(auth.isAdmin(JIRA_CONTEXT as never)).resolves.toBe(false);
  });

  it('gates settings and telemetry administration through the production port', async () => {
    const nonAdminAuth = createProductionSettingsAuth(probes());
    const nonAdminConfig = createConfigResolvers({
      configService: configService(),
      auth: nonAdminAuth,
      metadata: {
        async getMetadata(_ctx, isAdmin) {
          return {
            isAdmin,
            requestedScopes: [],
            availableProjects: [],
            availableIssueTypes: [],
            availableRecipients: [],
            integrationsAvailability: { agentAvailable: true, mcpAvailable: true },
          };
        },
      },
    });
    const nonAdminTelemetry = createTelemetryResolvers({
      analyticsService: analyticsService(),
      auth: nonAdminAuth,
    });

    const settings = await nonAdminConfig.getSettings({
      payload: {},
      context: JIRA_CONTEXT,
    });
    expect(settings.metadata.isAdmin).toBe(false);
    await expect(
      nonAdminTelemetry.eraseSubject({
        payload: { subjectAccountId: 'acc-subject' },
        context: JIRA_CONTEXT,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const adminAuth = createProductionSettingsAuth(probes({ jira: async () => true }));
    const adminConfig = createConfigResolvers({
      configService: configService(),
      auth: adminAuth,
      metadata: {
        async getMetadata(_ctx, isAdmin) {
          return {
            isAdmin,
            requestedScopes: [],
            availableProjects: [],
            availableIssueTypes: [],
            availableRecipients: [],
            integrationsAvailability: { agentAvailable: true, mcpAvailable: true },
          };
        },
      },
    });

    const adminSettings = await adminConfig.getSettings({
      payload: {},
      context: JIRA_CONTEXT,
    });
    expect(adminSettings.metadata.isAdmin).toBe(true);
  });
});
