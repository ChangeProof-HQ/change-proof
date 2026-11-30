import { invokeBridge } from '../../bootstrap/forge';
import {
  ChangeRecordSchema,
  CreateChangeInputSchema,
  ListChangesParamsSchema,
  ListChangesResponseSchema,
  type ChangeRecord,
  type CreateChangeInput,
  type ListChangesParams,
  type ListChangesResponse,
} from './impactWorkspaceSchema';

export const IMPACT_WORKSPACE_QUERY_KEY = ['changes', 'list'] as const;

export interface ImpactWorkspaceApiClient {
  listChanges: (params: Partial<ListChangesParams>) => Promise<ListChangesResponse>;
  createChange: (input: CreateChangeInput) => Promise<ChangeRecord>;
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
  };
}
