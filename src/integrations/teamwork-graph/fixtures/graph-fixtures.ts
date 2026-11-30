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
