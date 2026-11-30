import { describe, expect, it } from 'vitest';
import { invoke, view } from '@forge/bridge';

describe('@forge/bridge test mock', () => {
  it('returns a usable Forge view context without hitting Atlassian APIs', async () => {
    const context = await view.getContext();

    expect(context.cloudId).toBe('mock-cloud-id');
    expect(context.siteUrl).toBe('https://mock-site.atlassian.net');
    expect(context.moduleKey).toBe('changeproof-workspace');
    expect(context.environmentType).toBe('DEVELOPMENT');
    expect(context.locale).toBe('en-US');
    expect(context.timezone).toBe('UTC');
    expect(context.extension).toEqual({ type: 'jira:globalPage' });
  });

  it('rejects unmocked invoke calls by default so no live resolver is called', async () => {
    await expect(invoke('getChanges')).rejects.toThrow(
      'Unmocked @forge/bridge invoke call in test',
    );
  });
});
