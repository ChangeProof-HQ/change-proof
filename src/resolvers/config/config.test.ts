import { describe, expect, it, vi } from 'vitest';
import type { AppConfig, ConfigExport, ConfigService } from '../../services/config';
import { ERROR_CODES } from '../lib/errors';
import { createInMemoryIdempotencyStore } from '../lib/idempotency';
import { createConfigResolvers, type SettingsMetadataPort } from './resolver';
import type { SettingsMetadata } from './schema';

const SAMPLE_CONFIG: AppConfig = {
  id: 'cfg-1',
  projectIds: ['10001'],
  changeIssueTypeId: '10101',
  partIssueTypeId: '10102',
  supplierIssueTypeId: '10103',
  certificationIssueTypeId: '10104',
  coverageThreshold: 80,
  staleDocumentDays: 90,
  notificationRecipients: ['acc-admin'],
  agentEnabled: true,
  mcpEnabled: true,
  analyticsEnabled: true,
  dataRetentionDays: 2555,
  updatedBy: 'acc-admin',
  updatedAt: '2026-11-30T08:00:00.000Z',
  createdAt: '2026-11-30T08:00:00.000Z',
};

const SAMPLE_METADATA: SettingsMetadata = {
  isAdmin: true,
  requestedScopes: ['read:jira-work', 'write:jira-work', 'read:confluence-content.all'],
  availableProjects: [{ id: '10001', key: 'ENG', name: 'Engineering' }],
  availableIssueTypes: [
    { id: '10101', name: 'Change' },
    { id: '10102', name: 'Part' },
    { id: '10103', name: 'Supplier' },
    { id: '10104', name: 'Certification' },
  ],
  availableRecipients: [{ accountId: 'acc-admin', displayName: 'Aisha Admin' }],
  integrationsAvailability: {
    agentAvailable: true,
    mcpAvailable: true,
  },
};

function createFakeConfigService(): ConfigService {
  return {
    getConfig: vi.fn(async () => ({ ok: true as const, value: SAMPLE_CONFIG })),
    saveConfig: vi.fn(async () => ({ ok: true as const, value: SAMPLE_CONFIG })),
    canScanProject: vi.fn(async () => ({ ok: true as const, value: { allowed: true } })),
    exportConfig: vi.fn(async () => {
      const exported: ConfigExport = {
        id: SAMPLE_CONFIG.id,
        projectIds: SAMPLE_CONFIG.projectIds,
        changeIssueTypeId: SAMPLE_CONFIG.changeIssueTypeId,
        partIssueTypeId: SAMPLE_CONFIG.partIssueTypeId,
        supplierIssueTypeId: SAMPLE_CONFIG.supplierIssueTypeId,
        certificationIssueTypeId: SAMPLE_CONFIG.certificationIssueTypeId,
        coverageThreshold: SAMPLE_CONFIG.coverageThreshold,
        staleDocumentDays: SAMPLE_CONFIG.staleDocumentDays,
        notificationRecipients: SAMPLE_CONFIG.notificationRecipients,
        agentEnabled: SAMPLE_CONFIG.agentEnabled,
        mcpEnabled: SAMPLE_CONFIG.mcpEnabled,
        analyticsEnabled: SAMPLE_CONFIG.analyticsEnabled,
        dataRetentionDays: SAMPLE_CONFIG.dataRetentionDays,
        updatedAt: SAMPLE_CONFIG.updatedAt,
        createdAt: SAMPLE_CONFIG.createdAt,
      };
      return { ok: true as const, value: exported };
    }),
  };
}

function createFakeMetadataPort(): SettingsMetadataPort {
  return {
    async getMetadata(_ctx, isAdmin) {
      return { ...SAMPLE_METADATA, isAdmin };
    },
  };
}

const VALID_SAVE_PAYLOAD = {
  projectIds: ['10001'],
  changeIssueTypeId: '10101',
  partIssueTypeId: '10102',
  supplierIssueTypeId: '10103',
  certificationIssueTypeId: '10104',
  coverageThreshold: 80,
  staleDocumentDays: 90,
  notificationRecipients: ['acc-admin'],
  agentEnabled: true,
  mcpEnabled: true,
  analyticsEnabled: true,
  dataRetentionDays: 2555,
};

describe('config resolvers', () => {
  it('getSettings fails closed without Forge principal/site context (NFR-017, NFR-024)', async () => {
    const resolvers = createConfigResolvers({
      configService: createFakeConfigService(),
      auth: { isAdmin: async () => true },
      metadata: createFakeMetadataPort(),
    });

    await expect(resolvers.getSettings({ payload: {}, context: {} })).rejects.toMatchObject({
      code: ERROR_CODES.UNAUTHORIZED,
    });
  });

  it('getSettings rejects spoofed payload fields and returns read-only metadata for non-admins', async () => {
    const resolvers = createConfigResolvers({
      configService: createFakeConfigService(),
      auth: { isAdmin: async () => false },
      metadata: createFakeMetadataPort(),
    });

    await expect(
      resolvers.getSettings({
        payload: { cloudId: 'spoofed-tenant' },
        context: { accountId: 'acc-user', cloudId: 'cloud-1' },
      }),
    ).rejects.toThrow();

    const result = await resolvers.getSettings({
      payload: {},
      context: { accountId: 'acc-user', cloudId: 'cloud-1' },
    });

    expect(result.config).toEqual(SAMPLE_CONFIG);
    expect(result.metadata.isAdmin).toBe(false);
  });

  it('saveSettings enforces admin authorization and rejects spoofed or invalid payloads', async () => {
    const configService = createFakeConfigService();
    const nonAdminResolvers = createConfigResolvers({
      configService,
      auth: { isAdmin: async () => false },
      metadata: createFakeMetadataPort(),
    });

    // Rejects spoofed identity fields at Zod boundary before auth/service
    await expect(
      nonAdminResolvers.saveSettings({
        payload: { ...VALID_SAVE_PAYLOAD, cloudId: 'attacker-cloud' },
        context: { accountId: 'acc-user', cloudId: 'cloud-1' },
      }),
    ).rejects.toThrow();

    // Non-admin receives FORBIDDEN
    await expect(
      nonAdminResolvers.saveSettings({
        payload: VALID_SAVE_PAYLOAD,
        context: { accountId: 'acc-user', cloudId: 'cloud-1' },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });

    expect(configService.saveConfig).not.toHaveBeenCalled();
  });

  it('saveSettings derives tenant/actor from Forge context and supports idempotent replay & conflict', async () => {
    const configService = createFakeConfigService();
    const resolvers = createConfigResolvers({
      configService,
      auth: { isAdmin: async () => true },
      metadata: createFakeMetadataPort(),
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    const ctx = {
      accountId: 'acc-admin',
      cloudId: 'cloud-1',
      correlationId: 'corr-save-1',
    };

    const first = await resolvers.saveSettings({
      payload: { ...VALID_SAVE_PAYLOAD, idempotencyKey: 'save-key-1' },
      context: ctx,
    });
    expect(first).toEqual(SAMPLE_CONFIG);
    expect(configService.saveConfig).toHaveBeenCalledTimes(1);
    expect(configService.saveConfig).toHaveBeenCalledWith({
      cloudId: 'cloud-1',
      accountId: 'acc-admin',
      correlationId: 'corr-save-1',
      config: VALID_SAVE_PAYLOAD,
    });

    // Replay with same key and payload does not call service again
    const replayed = await resolvers.saveSettings({
      payload: { ...VALID_SAVE_PAYLOAD, idempotencyKey: 'save-key-1' },
      context: ctx,
    });
    expect(replayed).toEqual(SAMPLE_CONFIG);
    expect(configService.saveConfig).toHaveBeenCalledTimes(1);

    // Reuse of same key with different payload throws CONFLICT
    await expect(
      resolvers.saveSettings({
        payload: {
          ...VALID_SAVE_PAYLOAD,
          coverageThreshold: 99,
          idempotencyKey: 'save-key-1',
        },
        context: ctx,
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.CONFLICT,
    });
  });

  it('exportSettings enforces admin authorization and returns secret-free ConfigExport', async () => {
    const nonAdminResolvers = createConfigResolvers({
      configService: createFakeConfigService(),
      auth: { isAdmin: async () => false },
      metadata: createFakeMetadataPort(),
    });

    await expect(
      nonAdminResolvers.exportSettings({
        payload: {},
        context: { accountId: 'acc-user', cloudId: 'cloud-1' },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });

    const adminResolvers = createConfigResolvers({
      configService: createFakeConfigService(),
      auth: { isAdmin: async () => true },
      metadata: createFakeMetadataPort(),
    });

    const exported = await adminResolvers.exportSettings({
      payload: {},
      context: { accountId: 'acc-admin', cloudId: 'cloud-1' },
    });
    expect('updatedBy' in exported).toBe(false);
    expect(exported.id).toBe('cfg-1');
  });
});
