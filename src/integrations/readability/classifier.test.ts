import { describe, expect, it } from 'vitest';
import { createIntegrationAdapter } from '../adapter';
import {
  CONFLUENCE_METADATA_PROBE_FIXTURE,
  CONFLUENCE_PAGE_FIXTURE,
} from '../confluence/fixtures/confluence-fixtures';
import {
  JIRA_CHANGE_ISSUE_FIXTURE,
  JIRA_METADATA_PROBE_FIXTURE,
} from '../jira/fixtures/jira-fixtures';
import { createMockForgeApi } from '../test-helpers/mock-forge-api';
import { redactNonAvailableArtifact } from './classifier';

const FIXED_NOW = '2026-11-30T08:00:00.000Z';

describe('Two-step readability probe and NFR-034 redaction (FEAT-002, NFR-017, NFR-034)', () => {
  it('classifies readable Jira and Confluence artifacts as available with title/content', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      if (call.product === 'jira') {
        return { status: 200, body: JIRA_CHANGE_ISSUE_FIXTURE };
      }
      return { status: 200, body: CONFLUENCE_PAGE_FIXTURE };
    });

    const adapter = createIntegrationAdapter({ api, now: () => FIXED_NOW });

    const jiraResult = await adapter.readability.probe({
      artifactType: 'jira_work_item',
      artifactRef: 'ENG-42',
      relationships: ['implements'],
      correlationId: 'corr-avail-1',
    });

    expect(jiraResult.accessStatus).toBe('available');
    expect(jiraResult.accessStatusContext).toBe('user');
    expect(jiraResult.title).toBe('Replace bracket fastener on chassis');
    expect(jiraResult.ownerAccountId).toBe(JIRA_CHANGE_ISSUE_FIXTURE.fields.assignee?.accountId);
    expect(calls[0]?.authContext).toBe('user');

    const confResult = await adapter.readability.probe({
      artifactType: 'confluence_page',
      artifactRef: '9001',
      relationships: ['documents'],
      correlationId: 'corr-avail-2',
      includeContent: true,
    });

    expect(confResult.accessStatus).toBe('available');
    expect(confResult.title).toBe('Thermal Qualification Protocol');
    expect(confResult.ownerAccountId).toBe(CONFLUENCE_PAGE_FIXTURE.version.authorId);
    expect(confResult.content).toContain('85C');
    expect(calls[1]?.authContext).toBe('user');

    const confUrlResult = await adapter.readability.probe({
      artifactType: 'confluence_page',
      artifactRef: 'https://one-atlas-ixbx.atlassian.net/wiki/pages/viewpage.action?pageId=9001',
      relationships: ['documents'],
      correlationId: 'corr-avail-url',
      includeContent: true,
    });
    expect(confUrlResult.accessStatus).toBe('available');
    expect(confUrlResult.title).toBe('Thermal Qualification Protocol');
  });

  it('uses two-step probe (user 404/403 -> app metadata 200) to classify restricted and drops title/content', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      if (call.authContext === 'user') {
        return { status: 404, body: { errorMessages: ['Issue does not exist or no permission'] } };
      }
      return { status: 200, body: CONFLUENCE_METADATA_PROBE_FIXTURE };
    });

    const adapter = createIntegrationAdapter({ api, now: () => FIXED_NOW });
    const result = await adapter.readability.probe({
      artifactType: 'confluence_page',
      artifactRef: '9001',
      relationships: ['documents'],
      correlationId: 'corr-restricted',
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.authContext).toBe('user');
    expect(calls[1]?.authContext).toBe('app');
    expect(result.accessStatus).toBe('restricted');
    expect(result.accessStatusContext).toBe('user');
    expect('title' in result).toBe(false);
    expect('content' in result).toBe(false);
  });

  it('uses two-step probe (user 404 -> app metadata 404) to classify missing and drops title/content', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 404,
      body: { errorMessages: ['Not found'] },
    }));

    const adapter = createIntegrationAdapter({ api, now: () => FIXED_NOW });
    const result = await adapter.readability.probe({
      artifactType: 'jira_work_item',
      artifactRef: 'ENG-9999',
      relationships: ['references'],
      correlationId: 'corr-missing',
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.authContext).toBe('user');
    expect(calls[1]?.authContext).toBe('app');
    expect(calls[1]?.path).toContain('fields=id%2Ckey');
    expect(result.accessStatus).toBe('missing');
    expect(result.accessStatusContext).toBe('app');
    expect('title' in result).toBe(false);
    expect('content' in result).toBe(false);
  });

  it('classifies upstream 5xx/429 failures as unavailable and drops title/content', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 503,
      body: { message: 'Service Unavailable' },
    }));

    const adapter = createIntegrationAdapter({
      api,
      retryPolicy: { maxAttempts: 1 },
      now: () => FIXED_NOW,
    });

    const result = await adapter.readability.probe({
      artifactType: 'jira_work_item',
      artifactRef: 'ENG-42',
      relationships: ['implements'],
      correlationId: 'corr-unavail',
    });

    expect(result.accessStatus).toBe('unavailable');
    expect('title' in result).toBe(false);
    expect('content' in result).toBe(false);
  });

  it('classifies external_link artifacts as unverified without calling Atlassian APIs and drops title/content', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 200,
      body: JIRA_METADATA_PROBE_FIXTURE,
    }));

    const adapter = createIntegrationAdapter({ api, now: () => FIXED_NOW });
    const result = await adapter.readability.probe({
      artifactType: 'external_link',
      artifactRef: 'https://vendor.example.com/spec/123',
      relationships: ['specifies'],
      correlationId: 'corr-ext',
    });

    expect(calls).toHaveLength(0);
    expect(result.accessStatus).toBe('unverified');
    expect('title' in result).toBe(false);
    expect('content' in result).toBe(false);
  });

  it('classifies user 403 + app 403 as unknown and drops title/content', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 403,
      body: { message: 'Forbidden' },
    }));

    const adapter = createIntegrationAdapter({ api, now: () => FIXED_NOW });
    const result = await adapter.readability.probe({
      artifactType: 'confluence_page',
      artifactRef: '9001',
      relationships: ['documents'],
      correlationId: 'corr-unknown',
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.authContext).toBe('user');
    expect(calls[1]?.authContext).toBe('app');
    expect(result.accessStatus).toBe('unknown');
    expect('title' in result).toBe(false);
    expect('content' in result).toBe(false);
  });

  it('redactNonAvailableArtifact strips title, content, excerpt, and body for all non-available statuses', () => {
    const nonAvailableStatuses = [
      'restricted',
      'missing',
      'unavailable',
      'unverified',
      'unknown',
    ] as const;

    for (const accessStatus of nonAvailableStatuses) {
      const sanitized = redactNonAvailableArtifact({
        artifactRef: 'ENG-42',
        accessStatus,
        title: 'Confidential Title',
        ownerAccountId: 'acc-secret',
        content: 'Confidential Content',
        excerpt: 'Confidential Excerpt',
        body: 'Confidential Body',
      });

      expect('title' in sanitized).toBe(false);
      expect('ownerAccountId' in sanitized).toBe(false);
      expect('content' in sanitized).toBe(false);
      expect('excerpt' in sanitized).toBe(false);
      expect('body' in sanitized).toBe(false);
    }
  });
});
