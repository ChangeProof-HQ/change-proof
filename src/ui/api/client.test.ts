import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@forge/bridge';
import { createBridgeSettingsClient, createBridgeImpactWorkspaceClient } from './client';

const mockInvoke = vi.mocked(invoke);

beforeEach(() => {
  mockInvoke.mockReset();
});

describe('api client response parsing', () => {
  it('parses a valid resolver response with its Zod schema', async () => {
    mockInvoke.mockResolvedValueOnce({
      config: null,
      metadata: {
        isAdmin: true,
        requestedScopes: [],
        availableProjects: [],
        availableIssueTypes: [],
        availableRecipients: [],
        integrationsAvailability: { agentAvailable: false, mcpAvailable: false },
      },
    });
    const client = createBridgeSettingsClient();
    const result = await client.getSettings();
    expect(result.metadata.isAdmin).toBe(true);
  });

  it('rejects a malformed resolver response instead of rendering it', async () => {
    // Missing the metadata block entirely: the boundary must refuse it.
    mockInvoke.mockResolvedValueOnce({ config: null });
    const client = createBridgeSettingsClient();
    await expect(client.getSettings()).rejects.toThrow();
  });

  it('throws the resolver error envelope as an Error with its code', async () => {
    mockInvoke.mockResolvedValueOnce({
      error: { message: 'You do not have permission to export.', code: 'FORBIDDEN' },
    });
    const client = createBridgeImpactWorkspaceClient();
    await expect(client.listChanges({})).rejects.toMatchObject({
      message: 'You do not have permission to export.',
      code: 'FORBIDDEN',
    });
  });

  it('validates request payloads before crossing the bridge', async () => {
    const client = createBridgeImpactWorkspaceClient();
    await expect(
      client.createChange({
        // Missing title and reason; the schema owns the messages.
        jiraIssueKey: 'ENG-101',
        projectId: '10001',
        issueTypeId: '10101',
        description: '',
        changeType: 'design',
        reason: '',
        ownerId: 'acc-maya',
        riskLevel: 'medium',
      } as never),
    ).rejects.toThrow();
    expect(mockInvoke).not.toHaveBeenCalled();
  });
});
