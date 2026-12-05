/**
 * Recorded Jira Cloud REST v3 fixtures for unit tests.
 */

export const JIRA_PROJECTS_PAGE_1 = {
  startAt: 0,
  maxResults: 1,
  total: 2,
  isLast: false,
  values: [
    {
      id: '10001',
      key: 'ENG',
      name: 'Engineering Changes',
      projectTypeKey: 'software',
    },
  ],
};

export const JIRA_PROJECTS_PAGE_2 = {
  startAt: 1,
  maxResults: 1,
  total: 2,
  isLast: true,
  values: [
    {
      id: '10002',
      key: 'QA',
      name: 'Quality Assurance',
      projectTypeKey: 'software',
    },
  ],
};

export const JIRA_ISSUE_TYPES_FIXTURE = [
  { id: '10100', name: 'Engineering Change', subtask: false },
  { id: '10101', name: 'Part', subtask: false },
  { id: '10102', name: 'Certification', subtask: false },
];

export const JIRA_CHANGE_ISSUE_FIXTURE = {
  id: '20001',
  key: 'ENG-42',
  fields: {
    summary: 'Replace bracket fastener on chassis',
    issuetype: { id: '10100', name: 'Engineering Change' },
    project: { id: '10001', key: 'ENG', name: 'Engineering Changes' },
    status: { name: 'In Review' },
    assignee: { accountId: 'acc-maya-01' },
    updated: '2026-11-30T07:00:00.000Z',
    issuelinks: [
      {
        id: '30001',
        type: {
          id: '10000',
          name: 'Relates',
          inward: 'is related to',
          outward: 'relates to',
        },
        outwardIssue: {
          id: '20002',
          key: 'ENG-43',
          fields: {
            summary: 'Chassis Assembly Spec',
            issuetype: { name: 'Part' },
            status: { name: 'Active' },
          },
        },
      },
    ],
  },
};

export const JIRA_REMOTE_LINKS_FIXTURE = [
  {
    id: 40001,
    globalId: 'appId=conf&pageId=9001',
    relationship: 'documents',
    object: {
      url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/9001',
      title: 'Thermal Qualification Protocol',
    },
  },
];

export const JIRA_METADATA_PROBE_FIXTURE = {
  id: '20001',
  key: 'ENG-42',
};

export const JIRA_MY_PERMISSIONS_ADMIN_FIXTURE = {
  permissions: {
    ADMINISTER: {
      id: 'ADMINISTER',
      key: 'ADMINISTER',
      name: 'Administer Jira',
      havePermission: true,
    },
  },
};

export const JIRA_MY_PERMISSIONS_NON_ADMIN_FIXTURE = {
  permissions: {
    ADMINISTER: {
      id: 'ADMINISTER',
      key: 'ADMINISTER',
      name: 'Administer Jira',
      havePermission: false,
    },
  },
};
