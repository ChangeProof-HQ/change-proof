// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import type { RegistryService } from '../../services/registry';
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

    const watchlist = await resolvers.getCertificationWatchlist({
      payload: {},
      context: CONTEXT,
    });
    expect(watchlist).toEqual({ items: [], total: 0 });
  });
});
