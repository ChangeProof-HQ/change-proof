import { describe, expect, it } from 'vitest';
import { createMockForgeApi } from '../test-helpers/mock-forge-api';
import { createTransportClient } from '../transport';
import { createTeamworkGraphClient } from './client';
import {
  GRAPH_MISSING_SCOPE_ERROR_FIXTURE,
  GRAPH_PAGE_1_FIXTURE,
  GRAPH_PAGE_2_FIXTURE,
  GRAPH_PARTIAL_SCOPE_FIXTURE,
} from './fixtures/graph-fixtures';

describe('Teamwork Graph read-only adapter (FEAT-002, NFR-017)', () => {
  it('traverses paginated cross-product relationships as read-only query in user context', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      const parsedBody = JSON.parse(call.init?.body ?? '{}') as {
        query?: string;
        variables?: { after?: string };
      };
      expect(parsedBody.query?.trimStart().startsWith('query ')).toBe(true);

      if (parsedBody.variables?.after === 'c-1') {
        return { status: 200, body: GRAPH_PAGE_2_FIXTURE };
      }
      return { status: 200, body: GRAPH_PAGE_1_FIXTURE };
    });

    const graph = createTeamworkGraphClient(createTransportClient({ api }));
    const result = await graph.queryRelationships(
      { correlationId: 'corr-twg-1' },
      {
        rootAri: 'ari:cloud:jira:site-1:issue/20001',
        objectTypes: ['confluence:page', 'jira:issue'],
      },
    );

    expect(result.status).toBe('complete');
    expect(result.coverageGaps).toEqual([]);
    expect(result.relationships).toHaveLength(2);
    expect(calls.every((c) => c.authContext === 'user')).toBe(true);
  });

  it('returns explicit partial result with missing scope on GraphQL MISSING_SCOPE error', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: GRAPH_MISSING_SCOPE_ERROR_FIXTURE,
    }));

    const graph = createTeamworkGraphClient(createTransportClient({ api }));
    const result = await graph.queryRelationships(
      { correlationId: 'corr-twg-gap' },
      {
        rootAri: 'ari:cloud:jira:site-1:issue/20001',
        objectTypes: ['atlassian:goal'],
      },
    );

    expect(result.status).toBe('partial');
    expect(result.relationships).toEqual([]);
    expect(result.coverageGaps).toEqual([
      {
        missingScope: 'read:graph:goal',
        affectedObjectTypes: ['atlassian:goal'],
        reason: 'Missing required scope read:graph:goal for object type atlassian:goal',
      },
    ]);
  });

  it('returns partial result with coverageGaps when response reports partial missingScopes', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: GRAPH_PARTIAL_SCOPE_FIXTURE,
    }));

    const graph = createTeamworkGraphClient(createTransportClient({ api }));
    const result = await graph.queryRelationships(
      { correlationId: 'corr-twg-partial' },
      {
        rootAri: 'ari:cloud:jira:site-1:issue/20001',
        objectTypes: ['confluence:page', 'atlassian:team'],
      },
    );

    expect(result.status).toBe('partial');
    expect(result.relationships).toHaveLength(1);
    expect(result.coverageGaps).toHaveLength(1);
    expect(result.coverageGaps[0]?.missingScope).toBe('read:graph:team');
    expect(result.coverageGaps[0]?.affectedObjectTypes).toEqual(['atlassian:team']);
  });

  it('surfaces HTTP 403 as an explicit partial coverage gap rather than throwing or returning empty complete', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 403,
      body: { message: 'Forbidden' },
    }));

    const graph = createTeamworkGraphClient(createTransportClient({ api }));
    const result = await graph.queryRelationships(
      { correlationId: 'corr-twg-403' },
      {
        rootAri: 'ari:cloud:jira:site-1:issue/20001',
        objectTypes: ['jira:issue', 'confluence:page'],
      },
    );

    expect(result.status).toBe('partial');
    expect(result.coverageGaps).toHaveLength(1);
    expect(result.coverageGaps[0]?.affectedObjectTypes).toEqual(['jira:issue', 'confluence:page']);
  });
});
