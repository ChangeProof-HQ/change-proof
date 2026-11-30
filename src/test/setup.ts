import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import type { FullContext } from '@forge/bridge';

export const mockForgeViewContext: FullContext = {
  accountId: 'mock-account-id',
  cloudId: 'mock-cloud-id',
  environmentId: 'mock-environment-id',
  environmentType: 'DEVELOPMENT',
  extension: {
    type: 'jira:globalPage',
  },
  localId: 'mock-local-id',
  locale: 'en-US',
  moduleKey: 'changeproof-workspace',
  siteUrl: 'https://mock-site.atlassian.net',
  timezone: 'UTC',
  theme: {
    colorMode: 'light',
  },
};

vi.mock('@forge/bridge', () => ({
  invoke: vi.fn(async () => {
    throw new Error('Unmocked @forge/bridge invoke call in test');
  }),
  view: {
    getContext: vi.fn(async () => mockForgeViewContext),
    submit: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    onClose: vi.fn(async () => undefined),
    open: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    changeWindowTitle: vi.fn(async () => undefined),
    emitReadyEvent: vi.fn(async () => undefined),
    theme: {
      enable: vi.fn(async () => undefined),
    },
  },
  router: {
    navigate: vi.fn(async () => undefined),
    open: vi.fn(async () => undefined),
    getUrl: vi.fn(async () => 'https://mock-site.atlassian.net/'),
  },
  events: {
    on: vi.fn(async () => ({ unsubscribe: vi.fn() })),
    emit: vi.fn(async () => undefined),
  },
  showFlag: vi.fn(() => ({ close: vi.fn() })),
  requestJira: vi.fn(async () => {
    throw new Error('Direct requestJira calls are disabled in tests');
  }),
  requestConfluence: vi.fn(async () => {
    throw new Error('Direct requestConfluence calls are disabled in tests');
  }),
  requestTeamworkGraph: vi.fn(async () => {
    throw new Error('Direct requestTeamworkGraph calls are disabled in tests');
  }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
