// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import type { RegistryService } from '../../services/registry';
import { clearRegisteredResolvers, handler, registerResolvers } from '../index';
import { ERROR_CODES } from '../lib/errors';
import { createInMemoryIdempotencyStore } from '../lib/idempotency';
import { createRegistryResolvers } from './resolver';

const CONTEXT = {
  accountId: 'acc-elena',
  cloudId: 'cloud-1',
  extension: { type: 'jira:issuePanel' },
};

const PART = {
  id: 'part-1',
  partNumber: 'PN-100',
  name: 'Housing',
  lifecycleStatus: 'active' as const,
  ownerId: 'acc-elena',
  createdAt: '2026-01-15T09:00:00.000Z',
  updatedAt: '2026-01-15T09:00:00.000Z',
};

function createFakeService(overrides: Record<string, unknown> = {}): RegistryService {
  const base = {
    async createPart() {
      return { ok: true, value: PART };
    },
    async getPart() {
      return {
        ok: true,
        value: {
          part: PART,
          suppliers: [],
          openChanges: [],
          certifications: [],
          missingSupplier: true,
          backing: { references: [] },
        },
      };
    },
    async listParts() {
      return {
        ok: true,
        value: { items: [PART], total: 1, limit: 25, offset: 0 },
      };
    },
    async getWatchlist() {
      return { ok: true, value: { items: [], total: 0 } };
    },
    ...overrides,
  };
  return base as unknown as RegistryService;
}

describe('registry resolvers', () => {
  it('takes identity from the Forge context and rejects client-supplied tenant fields (NFR-017)', async () => {
    const service = createFakeService();
    const resolvers = createRegistryResolvers({
      registryService: service,
      auth: {
        async canAccessRegistry() {
          return true;
        },
      },
    });

    await expect(
      resolvers.createPart({
        payload: {
          cloudId: 'spoofed-cloud',
          accountId: 'spoofed-user',
          partNumber: 'PN-1',
          name: 'Spoof',
          lifecycleStatus: 'active',
          ownerId: 'acc-elena',
        },
        context: CONTEXT,
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('denies access when the authorization port denies the user (NFR-017)', async () => {
    const resolvers = createRegistryResolvers({
      registryService: createFakeService(),
      auth: {
        async canAccessRegistry() {
          return false;
        },
      },
    });

    await expect(resolvers.listParts({ payload: {}, context: CONTEXT })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('replays an idempotent create without writing a second record', async () => {
    const counter = { value: 0 };
    const createPart = vi.fn(async (input: Record<string, unknown>) => {
      counter.value += 1;
      return {
        ok: true as const,
        value: { ...PART, id: `part-${counter.value}`, name: String(input.name) },
      };
    });
    const resolvers = createRegistryResolvers({
      registryService: createFakeService({ createPart }),
      auth: {
        async canAccessRegistry() {
          return true;
        },
      },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    const payload = {
      idempotencyKey: 'create-part-key',
      partNumber: 'PN-100',
      name: 'Housing',
      lifecycleStatus: 'active' as const,
      ownerId: 'acc-elena',
    };

    const first = await resolvers.createPart({ payload, context: CONTEXT });
    const second = await resolvers.createPart({ payload, context: CONTEXT });

    expect(first).toEqual(second);
    expect(first.id).toBe('part-1');
    expect(createPart).toHaveBeenCalledTimes(1);
    expect(createPart).toHaveBeenCalledWith(
      expect.objectContaining({ cloudId: 'cloud-1', accountId: 'acc-elena' }),
    );
  });

  it('maps part detail and watchlist responses to their declared shapes', async () => {
    const resolvers = createRegistryResolvers({
      registryService: createFakeService(),
      auth: {
        async canAccessRegistry() {
          return true;
        },
      },
    });

    const detail = await resolvers.getPart({ payload: { partId: 'part-1' }, context: CONTEXT });
    expect(detail.part.partNumber).toBe('PN-100');
    expect(detail.missingSupplier).toBe(true);
    expect(detail.backing).toEqual({ references: [] });

    const watchlist = await resolvers.getCertificationWatchlist({
      payload: {},
      context: CONTEXT,
    });
    expect(watchlist).toEqual({ items: [], total: 0 });
  });

  it('attaches supplier backing through the resolver and rejects an empty reference set', async () => {
    const linkSupplierBacking = vi.fn(async () => ({
      ok: true as const,
      value: {
        id: 'sup-1',
        supplierCode: 'SUP-1',
        name: 'Acme Bearings',
        status: 'approved' as const,
        riskTier: 'medium' as const,
        ownerId: 'acc-elena',
        jiraIssueKey: 'SUP-12',
        createdAt: '2026-01-15T09:00:00.000Z',
        updatedAt: '2026-01-15T09:00:00.000Z',
      },
    }));
    const resolvers = createRegistryResolvers({
      registryService: createFakeService({ linkSupplierBacking }),
      auth: {
        async canAccessRegistry() {
          return true;
        },
      },
    });

    await expect(
      resolvers.linkSupplierBacking({ payload: { supplierId: 'sup-1' }, context: CONTEXT }),
    ).rejects.toBeInstanceOf(ZodError);

    const attached = await resolvers.linkSupplierBacking({
      payload: { supplierId: 'sup-1', jiraIssueKey: 'SUP-12' },
      context: CONTEXT,
    });
    expect(attached.jiraIssueKey).toBe('SUP-12');
    expect(linkSupplierBacking).toHaveBeenCalledWith(
      expect.objectContaining({ cloudId: 'cloud-1', supplierId: 'sup-1', jiraIssueKey: 'SUP-12' }),
    );
  });

  it('attaches part backing through the resolver, denies without access, and replays idempotently (FEAT-009, NFR-017)', async () => {
    const attachPartBacking = vi.fn(async () => ({
      ok: true as const,
      value: { ...PART, jiraIssueKey: 'PART-77' },
    }));
    const resolvers = createRegistryResolvers({
      registryService: createFakeService({ attachPartBacking }),
      auth: {
        async canAccessRegistry() {
          return true;
        },
      },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    await expect(
      resolvers.attachPartBacking({ payload: { partId: 'part-1' }, context: CONTEXT }),
    ).rejects.toBeInstanceOf(ZodError);

    const payload = {
      idempotencyKey: 'attach-part-key',
      partId: 'part-1',
      jiraIssueKey: 'PART-77',
    };
    const first = await resolvers.attachPartBacking({ payload, context: CONTEXT });
    const second = await resolvers.attachPartBacking({ payload, context: CONTEXT });

    expect(first).toEqual(second);
    expect(first.jiraIssueKey).toBe('PART-77');
    expect(attachPartBacking).toHaveBeenCalledTimes(1);
    expect(attachPartBacking).toHaveBeenCalledWith(
      expect.objectContaining({
        cloudId: 'cloud-1',
        accountId: 'acc-elena',
        partId: 'part-1',
        jiraIssueKey: 'PART-77',
      }),
    );

    const deniedAttach = vi.fn();
    const denied = createRegistryResolvers({
      registryService: createFakeService({ attachPartBacking: deniedAttach }),
      auth: {
        async canAccessRegistry() {
          return false;
        },
      },
    });
    await expect(
      denied.attachPartBacking({
        payload: { partId: 'part-1', jiraIssueKey: 'PART-77' },
        context: CONTEXT,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(deniedAttach).not.toHaveBeenCalled();
  });

  it('rejects a malformed Jira backing key before the service is reached', async () => {
    const linkSupplierBacking = vi.fn();
    const resolvers = createRegistryResolvers({
      registryService: createFakeService({ linkSupplierBacking }),
      auth: {
        async canAccessRegistry() {
          return true;
        },
      },
    });

    await expect(
      resolvers.linkSupplierBacking({
        payload: { supplierId: 'sup-1', jiraIssueKey: 'not a key' },
        context: CONTEXT,
      }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(linkSupplierBacking).not.toHaveBeenCalled();
  });

  it('flags and clears a certificate document through the resolver with edit authorization (FEAT-010)', async () => {
    const certification = {
      id: 'cert-1',
      certificationType: 'iso_9001' as const,
      certificateNumber: 'ISO-1',
      scope: 'supplier' as const,
      supplierId: 'sup-1',
      issuedAt: '2025-01-01',
      expiresAt: '2027-01-01',
      status: 'valid' as const,
      documentStatus: 'incorrect' as const,
      documentIssue: 'wrong_supplier' as const,
      documentIssueNote: 'Names another supplier.',
      documentFlaggedBy: 'acc-sam',
      documentFlaggedAt: '2026-01-15T09:00:00.000Z',
      evidenceUrl: 'https://docs.example/original.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: '2025-01-03T10:00:00.000Z',
      createdAt: '2025-01-03T10:00:00.000Z',
      updatedAt: '2026-01-15T09:00:00.000Z',
    };
    const flagCertificationDocument = vi.fn(async () => ({
      ok: true as const,
      value: certification,
    }));
    const clearCertificationDocument = vi.fn(async () => ({
      ok: true as const,
      value: { ...certification, documentStatus: 'accepted' as const },
    }));
    const canEditCertification = vi.fn(async () => true);
    const resolvers = createRegistryResolvers({
      registryService: createFakeService({ flagCertificationDocument, clearCertificationDocument }),
      auth: {
        async canAccessRegistry() {
          return true;
        },
        canEditCertification,
      },
    });

    const flagged = await resolvers.flagCertificationDocument({
      payload: {
        certificationId: 'cert-1',
        documentIssue: 'wrong_supplier',
        documentIssueNote: 'Names another supplier.',
      },
      context: CONTEXT,
    });
    expect(flagged.documentStatus).toBe('incorrect');
    expect(flagged.canClearGap).toBe(false);
    expect(flagCertificationDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        cloudId: 'cloud-1',
        accountId: 'acc-elena',
        certificationId: 'cert-1',
        documentIssue: 'wrong_supplier',
      }),
    );

    const cleared = await resolvers.clearCertificationDocument({
      payload: {
        certificationId: 'cert-1',
        evidenceUrl: 'https://docs.example/replacement.pdf',
      },
      context: CONTEXT,
    });
    expect(cleared.documentStatus).toBe('accepted');
    expect(canEditCertification).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'acc-elena' }),
      'cert-1',
    );
  });

  it('denies a flag when the user cannot edit the certificate (FEAT-010, NFR-017)', async () => {
    const flagCertificationDocument = vi.fn();
    const resolvers = createRegistryResolvers({
      registryService: createFakeService({ flagCertificationDocument }),
      auth: {
        async canAccessRegistry() {
          return true;
        },
        async canEditCertification() {
          return false;
        },
      },
    });

    await expect(
      resolvers.flagCertificationDocument({
        payload: { certificationId: 'cert-1', documentIssue: 'wrong_part' },
        context: CONTEXT,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(flagCertificationDocument).not.toHaveBeenCalled();
  });

  it('registers supplier backing and document review resolvers in the bridge surface (FEAT-009, FEAT-010)', async () => {
    registerResolvers({
      linkSupplierBacking: async () => ({ id: 'sup-1' }),
      attachPartBacking: async () => ({ id: 'part-1' }),
      flagCertificationDocument: async () => ({ id: 'cert-1', documentStatus: 'incorrect' }),
      clearCertificationDocument: async () => ({ id: 'cert-1', documentStatus: 'accepted' }),
    });

    try {
      for (const functionKey of [
        'linkSupplierBacking',
        'attachPartBacking',
        'flagCertificationDocument',
        'clearCertificationDocument',
      ]) {
        const response = await handler(
          { call: { functionKey, payload: {} }, context: { correlationId: `corr-${functionKey}` } },
          {} as never,
        );
        expect(response).not.toMatchObject({ error: { code: ERROR_CODES.INTERNAL_ERROR } });
      }
    } finally {
      clearRegisteredResolvers();
    }
  });
});
