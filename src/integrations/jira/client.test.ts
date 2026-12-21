import { describe, expect, it } from 'vitest';
import { createMockForgeApi } from '../test-helpers/mock-forge-api';
import { createTransportClient, INTEGRATION_ERROR_CODES } from '../transport';
import { createJiraClient } from './client';
import {
  JIRA_CHANGE_ISSUE_FIXTURE,
  JIRA_ISSUE_TYPES_FIXTURE,
  JIRA_METADATA_PROBE_FIXTURE,
  JIRA_MY_PERMISSIONS_ADMIN_FIXTURE,
  JIRA_MY_PERMISSIONS_NON_ADMIN_FIXTURE,
  JIRA_PROJECTS_PAGE_1,
  JIRA_PROJECTS_PAGE_2,
  JIRA_REMOTE_LINKS_FIXTURE,
} from './fixtures/jira-fixtures';

describe('Jira Cloud REST v3 adapter (FEAT-002, FEAT-008)', () => {
  it('paginates projects and validates configured project keys', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      if (call.path.includes('startAt=0')) {
        return { status: 200, body: JIRA_PROJECTS_PAGE_1 };
      }
      return { status: 200, body: JIRA_PROJECTS_PAGE_2 };
    });

    const jira = createJiraClient(createTransportClient({ api }));
    const result = await jira.validateProjects({ correlationId: 'corr-proj' }, ['ENG', 'MISSING']);

    expect(result.validKeys).toEqual(['ENG']);
    expect(result.missingKeys).toEqual(['MISSING']);
    expect(result.projects).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.authContext === 'user')).toBe(true);
  });

  it('validates project issue types and reports missing types', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: JIRA_ISSUE_TYPES_FIXTURE,
    }));

    const jira = createJiraClient(createTransportClient({ api }));
    const result = await jira.validateIssueTypes({ correlationId: 'corr-it' }, '10001', [
      'Engineering Change',
      'Supplier',
    ]);

    expect(result.validTypes.map((t) => t.name)).toEqual(['Engineering Change']);
    expect(result.missingTypes).toEqual(['Supplier']);
  });

  it('reads a change issue with issue links and remote links in user context', async () => {
    const { api, calls } = createMockForgeApi((call) => {
      if (call.path.endsWith('/remotelink')) {
        return { status: 200, body: JIRA_REMOTE_LINKS_FIXTURE };
      }
      return { status: 200, body: JIRA_CHANGE_ISSUE_FIXTURE };
    });

    const jira = createJiraClient(createTransportClient({ api }));
    const issue = await jira.getIssue({ correlationId: 'corr-iss' }, 'ENG-42');
    const remoteLinks = await jira.getRemoteLinks({ correlationId: 'corr-iss' }, 'ENG-42');

    expect(issue.key).toBe('ENG-42');
    expect(issue.links).toHaveLength(1);
    expect(issue.links[0]?.targetIssueKey).toBe('ENG-43');
    expect(remoteLinks).toHaveLength(1);
    expect(remoteLinks[0]?.relationship).toBe('documents');
    expect(calls.every((c) => c.authContext === 'user')).toBe(true);
  });

  it('runs metadata probe strictly in app context with minimal fields (NFR-017, NFR-034)', async () => {
    const { api, calls } = createMockForgeApi(() => ({
      status: 200,
      body: JIRA_METADATA_PROBE_FIXTURE,
    }));

    const jira = createJiraClient(createTransportClient({ api }));
    const probe = await jira.getIssueMetadataProbe({ correlationId: 'corr-probe' }, 'ENG-42');

    expect(probe).toEqual({ id: '20001', key: 'ENG-42' });
    expect(calls[0]?.authContext).toBe('app');
    expect(calls[0]?.path).toContain('fields=id%2Ckey');
  });

  it('grants administrator access only when Jira reports ADMINISTER for the user', async () => {
    const { api, calls } = createMockForgeApi((call) =>
      call.path.includes('mypermissions')
        ? { status: 200, body: JIRA_MY_PERMISSIONS_ADMIN_FIXTURE }
        : { status: 200, body: JIRA_MY_PERMISSIONS_NON_ADMIN_FIXTURE },
    );

    const jira = createJiraClient(createTransportClient({ api }));
    const isAdmin = await jira.hasAdministratorPermission({ correlationId: 'corr-admin' });

    expect(isAdmin).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.authContext).toBe('user');
    expect(calls[0]?.path).toContain('/rest/api/3/mypermissions');
    expect(calls[0]?.path).toContain('permissions=ADMINISTER');
  });

  it('denies administrator access when Jira reports havePermission false', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: JIRA_MY_PERMISSIONS_NON_ADMIN_FIXTURE,
    }));

    const jira = createJiraClient(createTransportClient({ api }));
    await expect(
      jira.hasAdministratorPermission({ correlationId: 'corr-non-admin' }),
    ).resolves.toBe(false);
  });

  it('denies administrator access when Jira reports no permission entry', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: { permissions: {} },
    }));

    const jira = createJiraClient(createTransportClient({ api }));
    await expect(
      jira.hasAdministratorPermission({ correlationId: 'corr-non-admin' }),
    ).resolves.toBe(false);
  });

  it('rejects malformed Jira payloads with SCHEMA_VALIDATION_ERROR', async () => {
    const { api } = createMockForgeApi(() => ({
      status: 200,
      body: { id: 12345 }, // missing required key & fields
    }));

    const jira = createJiraClient(createTransportClient({ api }));
    await expect(jira.getIssue({ correlationId: 'corr-bad' }, 'ENG-42')).rejects.toMatchObject({
      code: INTEGRATION_ERROR_CODES.SCHEMA_VALIDATION_ERROR,
    });
  });

  it('extracts plain text from Jira Cloud ADF description payloads', async () => {
    const adfIssue = {
      ...JIRA_CHANGE_ISSUE_FIXTURE,
      fields: {
        ...JIRA_CHANGE_ISSUE_FIXTURE.fields,
        description: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Upgrade sensor (CHG-904).' }],
            },
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Target Implementation Date: 2027-01-20' },
                { type: 'hardBreak' },
                { type: 'text', text: 'Risk Level: High' },
              ],
            },
          ],
        },
      },
    };
    const { api } = createMockForgeApi(() => ({ status: 200, body: adfIssue }));

    const jira = createJiraClient(createTransportClient({ api }));
    const issue = await jira.getIssue({ correlationId: 'corr-adf' }, 'ENG-42');

    expect(issue.description).toBe(
      'Upgrade sensor (CHG-904).\nTarget Implementation Date: 2027-01-20\nRisk Level: High',
    );
  });
});
