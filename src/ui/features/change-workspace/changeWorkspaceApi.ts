import { invokeBridge } from '../../bootstrap/forge';
import type { ChangeRecord } from '../impact-workspace/impactWorkspaceSchema';
import {
  AddManualArtifactInputSchema,
  AgentResponseSchema,
  CalculateCoverageResponseSchema,
  ChangeRecordSchema,
  CoverageSummarySchema,
  GetScanStatusResponseSchema,
  ImpactArtifactSchema,
  ListImpactArtifactsResponseSchema,
  ResolveCoverageGapInputSchema,
  ResolveCoverageGapResponseSchema,
  StartScanResponseSchema,
  UpdateArtifactDispositionInputSchema,
  UpdateChangeInputSchema,
  type AddManualArtifactInput,
  type AgentResponse,
  type ArtifactDisposition,
  type AccessStatus,
  type CalculateCoverageResponse,
  type CoverageSummary,
  type GetScanStatusResponse,
  type ImpactArtifact,
  type ListImpactArtifactsResponse,
  type ResolveCoverageGapInput,
  type ResolveCoverageGapResponse,
  type StartScanResponse,
  type UpdateArtifactDispositionInput,
  type UpdateChangeInput,
} from './changeWorkspaceSchema';

export interface ListArtifactsParams {
  changeId: string;
  disposition?: ArtifactDisposition;
  accessStatus?: AccessStatus;
  limit?: number;
  offset?: number;
}

export interface ChangeWorkspaceApiClient {
  getChange: (changeId: string) => Promise<ChangeRecord>;
  updateChange?: (input: UpdateChangeInput) => Promise<ChangeRecord>;
  startScan: (changeId: string) => Promise<StartScanResponse>;
  getScanStatus: (changeId: string, runId?: string) => Promise<GetScanStatusResponse>;
  listImpactArtifacts: (params: ListArtifactsParams) => Promise<ListImpactArtifactsResponse>;
  addManualArtifact: (input: AddManualArtifactInput) => Promise<ImpactArtifact>;
  updateArtifactDisposition: (input: UpdateArtifactDispositionInput) => Promise<ImpactArtifact>;
  recheckArtifactReadability: (changeId: string, artifactId: string) => Promise<ImpactArtifact>;
  removeArtifact?: (
    changeId: string,
    artifactId: string,
  ) => Promise<{ deleted: boolean; artifactId: string }>;
  getCoverageSummary: (changeId: string) => Promise<CoverageSummary>;
  calculateCoverage: (changeId: string, runId?: string) => Promise<CalculateCoverageResponse>;
  resolveCoverageGap: (input: ResolveCoverageGapInput) => Promise<ResolveCoverageGapResponse>;
  resolveUsers?: (accountIds: string[]) => Promise<Record<string, string>>;
  searchUsers?: (query: string) => Promise<Array<{ accountId: string; displayName: string }>>;
  generatePacket?: (changeId: string) => Promise<{ packet: { id: string; version: number } }>;
  draftAssessment?: (changeId: string) => Promise<AgentResponse>;
  askAgent?: (changeId: string, question: string) => Promise<AgentResponse>;
  getAgentEnabled?: () => Promise<boolean>;
}

/**
 * Default Forge bridge implementation for Change Workspace; parses every response with Zod.
 */
export function createBridgeChangeWorkspaceClient(): ChangeWorkspaceApiClient {
  return {
    async getChange(changeId: string): Promise<ChangeRecord> {
      const raw = await invokeBridge<unknown>('getChange', { changeId });
      return ChangeRecordSchema.parse(raw);
    },
    async updateChange(input: UpdateChangeInput): Promise<ChangeRecord> {
      const validated = UpdateChangeInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('updateChange', validated);
      return ChangeRecordSchema.parse(raw);
    },
    async startScan(changeId: string): Promise<StartScanResponse> {
      const raw = await invokeBridge<unknown>('startScan', { changeId });
      return StartScanResponseSchema.parse(raw);
    },
    async getScanStatus(changeId: string, runId?: string): Promise<GetScanStatusResponse> {
      const raw = await invokeBridge<unknown>('getScanStatus', {
        changeId,
        ...(runId ? { runId } : {}),
      });
      return GetScanStatusResponseSchema.parse(raw);
    },
    async listImpactArtifacts(params: ListArtifactsParams): Promise<ListImpactArtifactsResponse> {
      const raw = await invokeBridge<unknown>('listImpactArtifacts', params);
      return ListImpactArtifactsResponseSchema.parse(raw);
    },
    async addManualArtifact(input: AddManualArtifactInput): Promise<ImpactArtifact> {
      const validated = AddManualArtifactInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('addManualArtifact', validated);
      return ImpactArtifactSchema.parse(raw);
    },
    async updateArtifactDisposition(
      input: UpdateArtifactDispositionInput,
    ): Promise<ImpactArtifact> {
      const validated = UpdateArtifactDispositionInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('updateArtifactDisposition', validated);
      return ImpactArtifactSchema.parse(raw);
    },
    async recheckArtifactReadability(
      changeId: string,
      artifactId: string,
    ): Promise<ImpactArtifact> {
      const raw = await invokeBridge<unknown>('recheckArtifactReadability', {
        changeId,
        artifactId,
      });
      return ImpactArtifactSchema.parse(raw);
    },
    async removeArtifact(
      changeId: string,
      artifactId: string,
    ): Promise<{ deleted: boolean; artifactId: string }> {
      return invokeBridge<{ deleted: boolean; artifactId: string }>('removeArtifact', {
        changeId,
        artifactId,
      });
    },
    async getCoverageSummary(changeId: string): Promise<CoverageSummary> {
      const raw = await invokeBridge<unknown>('getCoverageSummary', { changeId });
      return CoverageSummarySchema.parse(raw);
    },
    async calculateCoverage(changeId: string, runId?: string): Promise<CalculateCoverageResponse> {
      const raw = await invokeBridge<unknown>('calculateCoverage', {
        changeId,
        ...(runId ? { runId } : {}),
        idempotencyKey: `calc-${changeId}-${Date.now()}`,
      });
      return CalculateCoverageResponseSchema.parse(raw);
    },
    async resolveCoverageGap(input: ResolveCoverageGapInput): Promise<ResolveCoverageGapResponse> {
      const validated = ResolveCoverageGapInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('resolveCoverageGap', validated);
      return ResolveCoverageGapResponseSchema.parse(raw);
    },
    async resolveUsers(accountIds: string[]): Promise<Record<string, string>> {
      const raw = await invokeBridge<{ users?: Record<string, string> }>('resolveUsers', {
        accountIds,
      });
      return raw?.users ?? {};
    },
    async searchUsers(query: string): Promise<Array<{ accountId: string; displayName: string }>> {
      const raw = await invokeBridge<{
        users?: Array<{ accountId: string; displayName: string }>;
      }>('searchUsers', { query });
      return raw?.users ?? [];
    },
    async generatePacket(changeId: string): Promise<{ packet: { id: string; version: number } }> {
      return invokeBridge<{ packet: { id: string; version: number } }>('generatePacket', {
        changeId,
        idempotencyKey: `gen-packet-${changeId}-${Date.now()}`,
      });
    },
    async draftAssessment(changeId: string): Promise<AgentResponse> {
      const raw = await invokeBridge<unknown>('draftAssessment', { changeId });
      return AgentResponseSchema.parse(raw);
    },
    async askAgent(changeId: string, question: string): Promise<AgentResponse> {
      const raw = await invokeBridge<unknown>('askAgent', { changeId, question });
      return AgentResponseSchema.parse(raw);
    },
    async getAgentEnabled(): Promise<boolean> {
      const raw = await invokeBridge<{ config?: { agentEnabled?: boolean } | null }>(
        'getSettings',
        {},
      );
      return raw?.config?.agentEnabled !== false;
    },
  };
}
