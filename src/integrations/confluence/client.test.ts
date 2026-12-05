import { describe, expect, it } from 'vitest';
import { createMockForgeApi } from '../test-helpers/mock-forge-api';
import { createTransportClient } from '../transport';
import { createConfluenceClient } from './client';
import {
  CONFLUENCE_CHILD_PAGES_PAGE_1,
  CONFLUENCE_CHILD_PAGES_PAGE_2,
  CONFLUENCE_CURRENT_USER_ADMIN_FIXTURE,
  CONFLUENCE_CURRENT_USER_NON_ADMIN_FIXTURE,
  CONFLUENCE_LABELS_FIXTURE,
  CONFLUENCE_METADATA_PROBE_FIXTURE,
  CONFLUENCE_PAGE_FIXTURE,
} from './fixtures/confluence-fixtures';

describe('Confluence Cloud REST v2 adapter (FEAT-002)', () => {
  it('reads page and version metadata in user context', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 200,
      body: CONFLUENCE_PAGE_FIXTURE,
    }));

    const confluence = createConfluenceClient(createTransportClient({ api }));
    const page = await confluence.getPage({ correlationId: 'corr-conf-1' }, '9001', {
      includeBody: true,
    });

    expect(page.id).toBe('9001');
    expect(page.title).toBe('Thermal Qualification Protocol');
    expect(page.version.number).toBe(4);
    expect(page.bodyStorage).toContain('85C');
    expect(calls[0]?.authContext).toBe('user');
    expect(calls[0]?.path).toContain('body-format=storage');
  });

  it('paginates child pages via _links.next cursor and lists labels', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      if (call.path.includes('/labels')) {
        return { status: 200, body: CONFLUENCE_LABELS_FIXTURE };
      }
      if (call.path.includes('cursor=page2')) {
        return { status: 200, body: CONFLUENCE_CHILD_PAGES_PAGE_2 };
      }
      return { status: 200, body: CONFLUENCE_CHILD_PAGES_PAGE_1 };
    });

    const confluence = createConfluenceClient(createTransportClient({ api }));
    const children = await confluence.listChildPages({ correlationId: 'corr-conf-2' }, '9001');
    const labels = await confluence.listPageLabels({ correlationId: 'corr-conf-2' }, '9001');

    expect(children.map((c) => c.id)).toEqual(['9002', '9003']);
    expect(labels.map((l) => l.name)).toEqual(['part-eng-43', 'thermal-spec']);
    expect(calls.every((c) => c.authContext === 'user')).toBe(true);
  });

  it('grants administrator access only for the site-wide administer operation', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 200,
      body: CONFLUENCE_CURRENT_USER_ADMIN_FIXTURE,
    }));

    const confluence = createConfluenceClient(createTransportClient({ api }));
    const isAdmin = await confluence.hasAdministratorPermission({
      correlationId: 'corr-conf-admin',
    });

    expect(isAdmin).toBe(true);
    expect(calls[0]?.authContext).toBe('user');
    expect(calls[0]?.path).toContain('/wiki/rest/api/user/current');
    expect(calls[0]?.path).toContain('expand=operations');
  });

  it('denies administrator access for a non-admin user or absent operations', async () => {
    const nonAdmin = createMockForgeApi(() => ({
      status: 200,
      body: CONFLUENCE_CURRENT_USER_NON_ADMIN_FIXTURE,
    }));
    const confluenceNoOperations = createConfluenceClient(
      createTransportClient({ api: nonAdmin.api }),
    );
    await expect(
      confluenceNoOperations.hasAdministratorPermission({ correlationId: 'corr-conf-3' }),
    ).resolves.toBe(false);

    const missing = createMockForgeApi(() => ({ status: 200, body: { type: 'known' } }));
    const confluenceMissing = createConfluenceClient(createTransportClient({ api: missing.api }));
    await expect(
      confluenceMissing.hasAdministratorPermission({ correlationId: 'corr-conf-4' }),
    ).resolves.toBe(false);
  });

  it('runs metadata probe in app context and never exposes title or body (NFR-017, NFR-034)', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 200,
      body: CONFLUENCE_METADATA_PROBE_FIXTURE,
    }));

    const confluence = createConfluenceClient(createTransportClient({ api }));
    const probe = await confluence.getPageMetadataProbe(
      { correlationId: 'corr-conf-probe' },
      '9001',
    );

    expect(probe).toEqual({
      id: '9001',
      status: 'current',
      spaceId: 'SP-ENG',
      versionNumber: 4,
      versionCreatedAt: '2026-11-28T12:00:00.000Z',
    });
    expect('title' in probe).toBe(false);
    expect(calls[0]?.authContext).toBe('app');
  });
});
