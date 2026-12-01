import { invokeBridge } from '../../bootstrap/forge';
import {
  ChangeRecordSchema,
  CreateChangeInputSchema,
  ListChangesParamsSchema,
  ListChangesResponseSchema,
  LookupJiraIssueResponseSchema,
  type ChangeRecord,
  type CreateChangeInput,
  type ListChangesParams,
  type ListChangesResponse,
  type LookupJiraIssueResponse,
} from './impactWorkspaceSchema';

export const IMPACT_WORKSPACE_QUERY_KEY = ['changes', 'list'] as const;

export interface ImpactWorkspaceApiClient {
  listChanges: (params: Partial<ListChangesParams>) => Promise<ListChangesResponse>;
  createChange: (input: CreateChangeInput) => Promise<ChangeRecord>;
  lookupJiraIssue: (params: { jiraIssueKey: string }) => Promise<LookupJiraIssueResponse>;
  resolveUsers?: (accountIds: string[]) => Promise<Record<string, string>>;
  searchUsers?: (query: string) => Promise<Array<{ accountId: string; displayName: string }>>;
}

/**
 * Default Forge bridge implementation for Impact Workspace; parses every response with Zod.
 */
export function createBridgeImpactWorkspaceClient(): ImpactWorkspaceApiClient {
  return {
    async listChanges(params: Partial<ListChangesParams>): Promise<ListChangesResponse> {
      const validated = ListChangesParamsSchema.parse(params);
      const raw = await invokeBridge<unknown>('listChanges', validated);
      return ListChangesResponseSchema.parse(raw);
    },
    async createChange(input: CreateChangeInput): Promise<ChangeRecord> {
      const validated = CreateChangeInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('createChange', validated);
      return ChangeRecordSchema.parse(raw);
    },
    async lookupJiraIssue(params: { jiraIssueKey: string }): Promise<LookupJiraIssueResponse> {
      const raw = await invokeBridge<unknown>('lookupJiraIssue', params);
      return LookupJiraIssueResponseSchema.parse(raw);
    },
    async resolveUsers(accountIds: string[]): Promise<Record<string, string>> {
      const raw = await invokeBridge<{ users?: Record<string, string> }>('resolveUsers', {
        accountIds,
      });
      return raw?.users ?? {};
    },
    async searchUsers(query: string): Promise<Array<{ accountId: string; displayName: string }>> {
      const raw = await invokeBridge<{ users?: Array<{ accountId: string; displayName: string }> }>(
        'searchUsers',
        { query },
      );
      return raw?.users ?? [];
    },
  };
}
