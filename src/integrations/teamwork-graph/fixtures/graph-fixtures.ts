/**
 * Recorded Teamwork Graph read-only GraphQL fixtures for unit tests.
 */

export const GRAPH_PAGE_1_FIXTURE = {
  data: {
    relationships: {
      edges: [
        {
          cursor: 'c-1',
          relationshipType: 'documents',
          node: {
            ari: 'ari:cloud:confluence:site-1:page/9001',
            objectType: 'confluence:page',
            title: 'Thermal Qualification Protocol',
          },
        },
      ],
      pageInfo: {
        hasNextPage: true,
        endCursor: 'c-1',
      },
      missingScopes: [],
    },
  },
};

export const GRAPH_PAGE_2_FIXTURE = {
  data: {
    relationships: {
      edges: [
        {
          cursor: 'c-2',
          relationshipType: 'implements',
          node: {
            ari: 'ari:cloud:jira:site-1:issue/20002',
            objectType: 'jira:issue',
            title: 'Chassis Assembly Spec',
          },
        },
      ],
      pageInfo: {
        hasNextPage: false,
        endCursor: null,
      },
      missingScopes: [],
    },
  },
};

export const GRAPH_MISSING_SCOPE_ERROR_FIXTURE = {
  data: {
    relationships: null,
  },
  errors: [
    {
      message: 'Missing required scope read:graph:goal for object type atlassian:goal',
      extensions: {
        code: 'MISSING_SCOPE',
        missingScope: 'read:graph:goal',
        affectedObjectTypes: ['atlassian:goal'],
      },
    },
  ],
};

export const GRAPH_PARTIAL_SCOPE_FIXTURE = {
  data: {
    relationships: {
      edges: [
        {
          cursor: 'c-1',
          relationshipType: 'documents',
          node: {
            ari: 'ari:cloud:confluence:site-1:page/9001',
            objectType: 'confluence:page',
          },
        },
      ],
      pageInfo: {
        hasNextPage: false,
        endCursor: null,
      },
      missingScopes: [
        {
          scope: 'read:graph:team',
          affectedObjectTypes: ['atlassian:team'],
          reason: 'Organization admin has not consented to read:graph:team',
        },
      ],
    },
  },
};

export const TWG_ISSUE_CONTEXT_PAGE_1_FIXTURE = {
  data: {
    parentItems: {
      edges: [
        {
          cursor: 'p-1',
          node: {
            __typename: 'JiraWorkItem',
            id: 'ari:cloud:jira:site-1:issue/66001',
            issueId: '66001',
            key: 'ENGS-1',
            summary: '800V Inverter Program Epic',
            webUrl: 'https://example.atlassian.net/browse/ENGS-1',
            assignee: {
              id: 'ari:cloud:identity::user/acc-parent',
              name: 'Lead Engineer',
              accountId: 'acc-parent',
            },
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
    childItems: {
      edges: [
        {
          cursor: 'c-1',
          node: {
            __typename: 'JiraWorkItem',
            id: 'ari:cloud:jira:site-1:issue/66436',
            issueId: '66436',
            key: 'ENGS-41',
            summary: 'Update thermal mount CAD tolerance',
            webUrl: 'https://example.atlassian.net/browse/ENGS-41',
            assignee: {
              id: 'ari:cloud:identity::user/acc-child',
              name: 'CAD Engineer',
              accountId: 'acc-child',
            },
          },
        },
      ],
      pageInfo: { hasNextPage: true, endCursor: 'c-1' },
    },
    blocksItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    blockedByItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    linkedItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    goals: {
      edges: [
        {
          cursor: 'g-1',
          node: {
            __typename: 'AtlassianGoal',
            id: 'ari:cloud:townsquare:site-1:goal/goal-1',
            key: 'GOAL-12',
            name: 'Zero thermal derating in Q4',
            url: 'https://example.atlassian.net/o/site-1/goal/goal-1',
            owner: {
              id: 'ari:cloud:identity::user/acc-goal-owner',
              name: 'Program Manager',
              accountId: 'acc-goal-owner',
            },
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
    devArtifacts: {
      edges: [
        {
          cursor: 'd-1',
          node: {
            __typename: 'ExternalPullRequest',
            id: 'ari:cloud:graph::pull-request/pr-101',
            title: 'Adjust EV-HSG-550 mount clearance',
            displayId: '#101',
            url: 'https://github.com/org/repo/pull/101',
            author: {
              id: 'ari:cloud:identity::user/acc-pr-author',
              name: 'PR Author',
              accountId: 'acc-pr-author',
            },
          },
        },
        {
          cursor: 'd-2',
          node: {
            __typename: 'ExternalDesign',
            id: 'ari:cloud:graph::design/fig-77',
            displayName: 'EV-HSG-550-REV-B Drawing',
            url: 'https://www.figma.com/file/fig-77',
            createdBy: null,
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
  },
};

export const TWG_ISSUE_CONTEXT_PAGE_2_FIXTURE = {
  data: {
    parentItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    childItems: {
      edges: [
        {
          cursor: 'c-2',
          node: {
            __typename: 'JiraWorkItem',
            id: 'ari:cloud:jira:site-1:issue/66437',
            issueId: '66437',
            key: 'ENGS-42',
            summary: 'Qualify CNC fixture for REV-B',
            webUrl: 'https://example.atlassian.net/browse/ENGS-42',
            assignee: null,
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
    blocksItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    blockedByItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    linkedItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    goals: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    devArtifacts: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
  },
};

export const TWG_ISSUE_CONTEXT_PARTIAL_SCOPE_FIXTURE = {
  data: {
    parentItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    childItems: {
      edges: [
        {
          cursor: 'c-1',
          node: {
            __typename: 'JiraWorkItem',
            id: 'ari:cloud:jira:site-1:issue/66436',
            issueId: '66436',
            key: 'ENGS-41',
            summary: 'Child work item',
            webUrl: 'https://example.atlassian.net/browse/ENGS-41',
            assignee: null,
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
    blocksItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    blockedByItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    linkedItems: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    goals: null,
    devArtifacts: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
  },
  errors: [
    {
      message: 'Missing required scope read:graph:goal:atlassian',
      path: ['goals'],
      extensions: {
        code: 'MISSING_SCOPE',
        missingScope: 'read:graph:goal:atlassian',
        affectedObjectTypes: ['atlassian:goal'],
      },
    },
  ],
};

export const TWG_CONFLUENCE_CONTEXT_FIXTURE = {
  data: {
    linkedPages: {
      edges: [
        {
          cursor: 'cp-1',
          node: {
            __typename: 'ConfluencePage',
            id: 'ari:cloud:confluence:site-1:page/9002',
            pageId: '9002',
            title: 'Thermal Mount Assembly SOP',
            webUrl: 'https://example.atlassian.net/wiki/spaces/ENG/pages/9002',
            owner: {
              id: 'ari:cloud:identity::user/acc-sop-owner',
              name: 'SOP Owner',
              accountId: 'acc-sop-owner',
            },
            author: {
              id: 'ari:cloud:identity::user/acc-sop-author',
              name: 'SOP Author',
              accountId: 'acc-sop-author',
            },
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
    owners: {
      edges: [
        {
          cursor: 'ow-1',
          node: {
            id: 'ari:cloud:identity::user/acc-seed-owner',
            name: 'Seed Page Owner',
            accountId: 'acc-seed-owner',
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
  },
};
