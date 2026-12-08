import { describe, expect, it } from 'vitest';
import { createMockForgeApi } from '../test-helpers/mock-forge-api';
import { createTransportClient } from '../transport';
import { createTeamworkGraphClient } from './client';
import {
  GRAPH_MISSING_SCOPE_ERROR_FIXTURE,
  GRAPH_PAGE_1_FIXTURE,
  GRAPH_PAGE_2_FIXTURE,
  GRAPH_PARTIAL_SCOPE_FIXTURE,
  TWG_CONFLUENCE_CONTEXT_FIXTURE,
  TWG_ISSUE_CONTEXT_PAGE_1_FIXTURE,
  TWG_ISSUE_CONTEXT_PAGE_2_FIXTURE,
  TWG_ISSUE_CONTEXT_PARTIAL_SCOPE_FIXTURE,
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

  it('discovers paginated Jira hierarchy, Goals, and dev artifacts via requestTeamworkGraph with operationName', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      const parsedBody = JSON.parse(call.init?.body ?? '{}') as {
        operationName?: string;
        variables?: { childAfter?: string };
      };
      expect(call.path).toBe('/graphql/twg');
      expect(parsedBody.operationName).toBe('changeproof_discoverIssueContext');

      if (parsedBody.variables?.childAfter === 'c-1') {
        return { status: 200, body: TWG_ISSUE_CONTEXT_PAGE_2_FIXTURE };
      }
      return { status: 200, body: TWG_ISSUE_CONTEXT_PAGE_1_FIXTURE };
    });

    const graph = createTeamworkGraphClient(createTransportClient({ api }));
    const result = await graph.discoverIssueContext(
      { correlationId: 'corr-twg-issue' },
      { issueAri: 'ari:cloud:jira:site-1:issue/66435' },
    );

    expect(result.status).toBe('complete');
    expect(result.coverageGaps).toEqual([]);
    expect(result.jiraIssues.map((i) => `${i.kind}:${i.key}`)).toEqual([
      'PARENT:ENGS-1',
      'CHILD:ENGS-41',
      'CHILD:ENGS-42',
    ]);
    expect(result.goals).toEqual([
      {
        ari: 'ari:cloud:townsquare:site-1:goal/goal-1',
        key: 'GOAL-12',
        name: 'Zero thermal derating in Q4',
        url: 'https://example.atlassian.net/o/site-1/goal/goal-1',
        ownerAccountId: 'acc-goal-owner',
      },
    ]);
    expect(result.devArtifacts).toEqual([
      {
        ari: 'ari:cloud:graph::pull-request/pr-101',
        typename: 'ExternalPullRequest',
        title: 'PR: Adjust EV-HSG-550 mount clearance',
        url: 'https://github.com/org/repo/pull/101',
        ownerAccountId: 'acc-pr-author',
      },
      {
        ari: 'ari:cloud:graph::design/fig-77',
        typename: 'ExternalDesign',
        title: 'Design: EV-HSG-550-REV-B Drawing',
        url: 'https://www.figma.com/file/fig-77',
      },
    ]);
    expect(calls.every((c) => c.authContext === 'user')).toBe(true);
  });

  it('preserves partial Jira hierarchy when another field fails with MISSING_SCOPE', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: TWG_ISSUE_CONTEXT_PARTIAL_SCOPE_FIXTURE,
    }));

    const graph = createTeamworkGraphClient(createTransportClient({ api }));
    const result = await graph.discoverIssueContext(
      { correlationId: 'corr-twg-partial-issue' },
      { issueAri: 'ari:cloud:jira:site-1:issue/66435' },
    );

    expect(result.status).toBe('partial');
    expect(result.jiraIssues).toHaveLength(1);
    expect(result.jiraIssues[0]?.key).toBe('ENGS-41');
    expect(result.coverageGaps).toEqual([
      {
        missingScope: 'read:graph:goal:atlassian',
        affectedObjectTypes: ['atlassian:goal'],
        reason: 'Missing required scope read:graph:goal:atlassian',
      },
    ]);
  });

  it('discovers 2nd-hop Confluence pages and page owners via discoverConfluencePageContext', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      const parsedBody = JSON.parse(call.init?.body ?? '{}') as {
        operationName?: string;
        variables?: { pageAri?: string };
      };
      expect(parsedBody.operationName).toBe('changeproof_discoverConfluenceContext');
      expect(parsedBody.variables?.pageAri).toBe('ari:cloud:confluence:site-1:page/9001');
      return { status: 200, body: TWG_CONFLUENCE_CONTEXT_FIXTURE };
    });

    const graph = createTeamworkGraphClient(createTransportClient({ api }));
    const result = await graph.discoverConfluencePageContext(
      { correlationId: 'corr-twg-conf' },
      { pageAri: 'ari:cloud:confluence:site-1:page/9001' },
    );

    expect(result.status).toBe('complete');
    expect(result.linkedPages).toEqual([
      {
        ari: 'ari:cloud:confluence:site-1:page/9002',
        pageId: '9002',
        title: 'Thermal Mount Assembly SOP',
        webUrl: 'https://example.atlassian.net/wiki/spaces/ENG/pages/9002',
        ownerAccountId: 'acc-sop-owner',
        authorAccountId: 'acc-sop-author',
      },
    ]);
    expect(result.owners).toEqual([
      {
        ari: 'ari:cloud:identity::user/acc-seed-owner',
        accountId: 'acc-seed-owner',
        name: 'Seed Page Owner',
      },
    ]);
    expect(calls.every((c) => c.authContext === 'user')).toBe(true);
  });
});
