/**
 * Recorded Confluence Cloud REST v2 fixtures for unit tests.
 */

export const CONFLUENCE_PAGE_FIXTURE = {
  id: '9001',
  status: 'current',
  title: 'Thermal Qualification Protocol',
  spaceId: 'SP-ENG',
  parentId: '9000',
  version: {
    number: 4,
    createdAt: '2026-11-28T12:00:00.000Z',
    message: 'Updated thermal soak limits',
    authorId: 'acc-maya-01',
  },
  body: {
    storage: {
      value: '<p>Thermal soak test at 85C for 48 hours.</p>',
    },
  },
  _links: {
    webui: '/spaces/ENG/pages/9001/Thermal+Qualification+Protocol',
  },
};

export const CONFLUENCE_METADATA_PROBE_FIXTURE = {
  id: '9001',
  status: 'current',
  title: 'Secret Title Should Be Dropped By Metadata Probe',
  spaceId: 'SP-ENG',
  version: {
    number: 4,
    createdAt: '2026-11-28T12:00:00.000Z',
  },
};

export const CONFLUENCE_CHILD_PAGES_PAGE_1 = {
  results: [
    {
      id: '9002',
      status: 'current',
      title: 'Appendix A: Thermocouple Placement',
      spaceId: 'SP-ENG',
    },
  ],
  _links: {
    next: '/wiki/api/v2/pages/9001/children?cursor=page2',
  },
};

export const CONFLUENCE_CHILD_PAGES_PAGE_2 = {
  results: [
    {
      id: '9003',
      status: 'current',
      title: 'Appendix B: Pass Criteria',
      spaceId: 'SP-ENG',
    },
  ],
  _links: {},
};

export const CONFLUENCE_LABELS_FIXTURE = {
  results: [
    { id: 'lbl-1', name: 'part-eng-43', prefix: 'global' },
    { id: 'lbl-2', name: 'thermal-spec', prefix: 'global' },
  ],
  _links: {},
};

export const CONFLUENCE_CURRENT_USER_ADMIN_FIXTURE = {
  type: 'known',
  accountId: 'acc-maya-01',
  displayName: 'Maya Chen',
  operations: [{ operation: 'administer', targetType: 'application' }],
};

export const CONFLUENCE_CURRENT_USER_NON_ADMIN_FIXTURE = {
  type: 'known',
  accountId: 'acc-maya-01',
  displayName: 'Maya Chen',
  operations: [{ operation: 'read', targetType: 'space' }],
};
