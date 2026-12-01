import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { deriveAppHostContext, useAppContext } from './useAppContext';
import { ForgeRuntimeProvider } from '../bootstrap/forgeContext';
import type { FullContext } from '@forge/bridge';

function jiraIssueContext(overrides: Partial<FullContext> = {}): FullContext {
  return {
    accountId: 'acc-maya',
    cloudId: 'cloud-1',
    environmentId: 'env-1',
    environmentType: 'PRODUCTION',
    extension: {
      type: 'jira:panel',
      project: { id: '10001', key: 'ENG' },
      issue: { key: 'ENG-101', id: '10010' },
    },
    localId: 'local-1',
    locale: 'en-US',
    moduleKey: 'changeproof-workspace',
    siteUrl: 'https://example.atlassian.net',
    timezone: 'UTC',
    ...overrides,
  } as FullContext;
}

describe('deriveAppHostContext', () => {
  it('returns every field null when there is no bootstrap context', () => {
    const host = deriveAppHostContext(null, null);
    expect(host).toEqual({
      siteUrl: null,
      accountId: null,
      projectId: null,
      projectKey: null,
      spaceId: null,
      spaceKey: null,
      issueKey: null,
    });
  });

  it('falls back to the runtime site URL when the context has none', () => {
    const host = deriveAppHostContext({ extension: {} }, 'https://fallback.atlassian.net');
    expect(host.siteUrl).toBe('https://fallback.atlassian.net');
  });

  it('derives the Jira project, issue, and account from the extension context', () => {
    const host = deriveAppHostContext(jiraIssueContext(), null);
    expect(host.siteUrl).toBe('https://example.atlassian.net');
    expect(host.accountId).toBe('acc-maya');
    expect(host.projectId).toBe('10001');
    expect(host.projectKey).toBe('ENG');
    expect(host.issueKey).toBe('ENG-101');
    expect(host.spaceId).toBeNull();
    expect(host.spaceKey).toBeNull();
  });

  it('derives the Confluence space from the extension context', () => {
    const context = jiraIssueContext({
      extension: {
        type: 'confluence:panel',
        space: { id: '98304', key: 'QA' },
      },
    } as Partial<FullContext>);
    const host = deriveAppHostContext(context, null);
    expect(host.spaceId).toBe('98304');
    expect(host.spaceKey).toBe('QA');
    expect(host.projectId).toBeNull();
    expect(host.issueKey).toBeNull();
  });

  it('ignores blank and non-string context fields', () => {
    const context = jiraIssueContext({
      accountId: '   ',
      extension: { project: { id: 123, key: '' }, issue: { key: null } },
    } as unknown as FullContext);
    const host = deriveAppHostContext(context, null);
    expect(host.accountId).toBeNull();
    expect(host.projectId).toBeNull();
    expect(host.projectKey).toBeNull();
    expect(host.issueKey).toBeNull();
  });
});

describe('useAppContext', () => {
  it('reports the runtime site URL and null host details in standalone mode', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ForgeRuntimeProvider value={{ siteUrl: 'https://runtime.atlassian.net' }}>
        {children}
      </ForgeRuntimeProvider>
    );
    const { result } = renderHook(() => useAppContext(), { wrapper });
    expect(result.current.siteUrl).toBe('https://runtime.atlassian.net');
    // No bootstrap ran in this test process, so no host context is cached.
    expect(result.current.accountId).toBeNull();
    expect(result.current.issueKey).toBeNull();
  });
});
