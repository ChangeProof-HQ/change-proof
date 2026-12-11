import { invokeBridge } from './bridge';
import {
  AddManualArtifactInputSchema,
  AgentResponseSchema,
  AppConfigInputSchema,
  AppConfigSchema,
  AttachPartBackingInputSchema,
  AttachSupplierBackingInputSchema,
  CalculateCoverageResponseSchema,
  CertificationDetailSchema,
  CertificationRecordSchema,
  ClearCertificationDocumentInputSchema,
  ChangeRecordSchema,
  CoverageSummarySchema,
  CreateCertificationInputSchema,
  CreateChangeInputSchema,
  CreatePartInputSchema,
  CreateSupplierInputSchema,
  CsvImportSummarySchema,
  GetWatchlistParamsSchema,
  ExportAuditCsvResponseSchema,
  ExportPacketPdfResponseSchema,
  FlagCertificationDocumentInputSchema,
  GetScanStatusResponseSchema,
  ImpactArtifactSchema,
  ListApprovalsResponseSchema,
  ListAuditEventsResponseSchema,
  ListChangesParamsSchema,
  ListChangesResponseSchema,
  ListImpactArtifactsResponseSchema,
  ListPacketsResponseSchema,
  ListPartsParamsSchema,
  ListPartsResponseSchema,
  ListSuppliersParamsSchema,
  ListSuppliersResponseSchema,
  LinkSupplierInputSchema,
  LookupJiraIssueResponseSchema,
  PacketDocumentSchema,
  PartDetailSchema,
  PartRecordSchema,
  RecordApprovalInputSchema,
  RecordApprovalResponseSchema,
  RenewCertificationInputSchema,
  ResolveCoverageGapInputSchema,
  ResolveCoverageGapResponseSchema,
  SettingsLoadResultSchema,
  StartCsvImportInputSchema,
  StartScanResponseSchema,
  SupplierDetailSchema,
  SupplierRecordSchema,
  UnlinkSupplierInputSchema,
  UpdateArtifactDispositionInputSchema,
  UpdateCertificationInputSchema,
  UpdateChangeInputSchema,
  UpdatePartInputSchema,
  UpdateSupplierInputSchema,
  VerifyCertificationInputSchema,
  WatchlistSchema,
  type AccessStatus,
  type AddManualArtifactInput,
  type AgentResponse,
  type AppConfig,
  type AppConfigInput,
  type ArtifactDisposition,
  type AttachPartBackingInput,
  type AttachSupplierBackingInput,
  type AuditAction,
  type AuditTargetType,
  type CalculateCoverageResponse,
  type CertificationDetail,
  type CertificationRecord,
  type ClearCertificationDocumentInput,
  type ChangeRecord,
  type CoverageSummary,
  type CreateCertificationInput,
  type CreateChangeInput,
  type CreatePartInput,
  type CreateSupplierInput,
  type CsvImportSummary,
  type ExportAuditCsvResponse,
  type ExportPacketPdfResponse,
  type FlagCertificationDocumentInput,
  type GetScanStatusResponse,
  type ImpactArtifact,
  type LinkSupplierInput,
  type ListApprovalsResponse,
  type ListAuditEventsResponse,
  type ListChangesParams,
  type ListChangesResponse,
  type ListImpactArtifactsResponse,
  type ListPartsParams,
  type ListPartsResponse,
  type ListSuppliersParams,
  type ListSuppliersResponse,
  type LookupJiraIssueResponse,
  type Packet,
  type PacketDocument,
  type PartDetail,
  type PartRecord,
  type RecordApprovalInput,
  type RecordApprovalResponse,
  type RenewCertificationInput,
  type ResolveCoverageGapInput,
  type ResolveCoverageGapResponse,
  type SettingsLoadResult,
  type StartCsvImportInput,
  type StartScanResponse,
  type SupplierDetail,
  type SupplierRecord,
  type UnlinkSupplierInput,
  type UpdateArtifactDispositionInput,
  type UpdateCertificationInput,
  type UpdateChangeInput,
  type UpdatePartInput,
  type UpdateSupplierInput,
  type VerifyCertificationInput,
  type Watchlist,
} from './schemas';

/*
 * Typed resolver endpoints for every screen. Each call validates its request payload with the
 * boundary schema from api/schemas.ts, invokes the resolver through api/bridge.ts (the only
 * door to @forge/bridge invoke), and parses the response with its Zod schema before it can
 * reach a screen (Discipline 5: one door to the platform, NFR-034).
 *
 * One client interface per screen module; TanStack Query wiring lives in api/queries.ts.
 */

export interface ImpactWorkspaceApiClient {
  listChanges: (params: Partial<ListChangesParams>) => Promise<ListChangesResponse>;
  createChange: (input: CreateChangeInput) => Promise<ChangeRecord>;
  deleteChange?: (changeId: string) => Promise<{ deleted: boolean; changeId: string }>;
  lookupJiraIssue: (params: { jiraIssueKey: string }) => Promise<LookupJiraIssueResponse>;
  searchJiraIssues?: (
    query: string,
  ) => Promise<Array<{ id: string; key: string; summary: string }>>;
  resolveUsers?: (accountIds: string[]) => Promise<Record<string, string>>;
  searchUsers?: (query: string) => Promise<Array<{ accountId: string; displayName: string }>>;
}

/** Default Forge bridge implementation for Impact Workspace; parses every response with Zod. */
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
    async deleteChange(changeId: string): Promise<{ deleted: boolean; changeId: string }> {
      return invokeBridge<{ deleted: boolean; changeId: string }>('deleteChange', { changeId });
    },
    async lookupJiraIssue(params: { jiraIssueKey: string }): Promise<LookupJiraIssueResponse> {
      const raw = await invokeBridge<unknown>('lookupJiraIssue', params);
      return LookupJiraIssueResponseSchema.parse(raw);
    },
    async searchJiraIssues(
      query: string,
    ): Promise<Array<{ id: string; key: string; summary: string }>> {
      const raw = await invokeBridge<{
        issues?: Array<{ id: string; key: string; summary: string }>;
      }>('searchJiraIssues', { query });
      return raw?.issues ?? [];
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
  deleteChange?: (changeId: string) => Promise<{ deleted: boolean; changeId: string }>;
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
  getPacket?: (changeId: string) => Promise<PacketDocument | null>;
  generatePacket?: (changeId: string) => Promise<{ packet: { id: string; version: number } }>;
  draftAssessment?: (changeId: string) => Promise<AgentResponse>;
  askAgent?: (
    changeId: string,
    question: string,
    history?: Array<{ role: 'user' | 'assistant'; content: string }>,
  ) => Promise<AgentResponse>;
  getAgentEnabled?: () => Promise<boolean>;
}

/** Default Forge bridge implementation for Change Workspace; parses every response with Zod. */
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
    async deleteChange(changeId: string): Promise<{ deleted: boolean; changeId: string }> {
      return invokeBridge<{ deleted: boolean; changeId: string }>('deleteChange', { changeId });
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
    async getPacket(changeId: string): Promise<PacketDocument | null> {
      try {
        const raw = await invokeBridge<unknown>('getPacket', { changeId });
        return PacketDocumentSchema.parse(raw);
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (/not found|no packet|NOT_FOUND/i.test(message)) {
          return null;
        }
        throw err;
      }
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
    async askAgent(
      changeId: string,
      question: string,
      history?: Array<{ role: 'user' | 'assistant'; content: string }>,
    ): Promise<AgentResponse> {
      const raw = await invokeBridge<unknown>('askAgent', {
        changeId,
        question,
        ...(history && history.length > 0 ? { history } : {}),
      });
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

export interface CcbPacketApiClient {
  getPacket: (params: {
    changeId: string;
    packetId?: string;
    version?: number;
  }) => Promise<PacketDocument>;
  listPackets: (changeId: string) => Promise<Packet[]>;
  generatePacket: (changeId: string) => Promise<PacketDocument>;
  issuePacket: (
    changeId: string,
    packetId?: string,
    options?: {
      requiredRoles?: Array<{ role: string; required: boolean; assigneeId?: string }>;
      approvalDueAt?: string;
    },
  ) => Promise<PacketDocument>;
  exportPacketPdf: (params: {
    changeId: string;
    packetId?: string;
    version?: number;
  }) => Promise<ExportPacketPdfResponse>;
  listApprovals: (params: {
    changeId: string;
    packetId?: string;
    packetVersion?: number;
  }) => Promise<ListApprovalsResponse>;
  recordApproval: (input: RecordApprovalInput) => Promise<RecordApprovalResponse>;
  resolveUsers?: (accountIds: string[]) => Promise<Record<string, string>>;
  searchUsers?: (query: string) => Promise<Array<{ accountId: string; displayName: string }>>;
}

/** Default Forge bridge client for CCB Packet; parses every response with Zod. */
export function createBridgeCcbPacketClient(): CcbPacketApiClient {
  return {
    async getPacket(params): Promise<PacketDocument> {
      const raw = await invokeBridge<unknown>('getPacket', params);
      return PacketDocumentSchema.parse(raw);
    },
    async listPackets(changeId: string): Promise<Packet[]> {
      const raw = await invokeBridge<unknown>('listPackets', { changeId });
      return ListPacketsResponseSchema.parse(raw).items;
    },
    async generatePacket(changeId: string): Promise<PacketDocument> {
      const raw = await invokeBridge<unknown>('generatePacket', {
        changeId,
        idempotencyKey: `gen-packet-${changeId}-${Date.now()}`,
      });
      return PacketDocumentSchema.parse(raw);
    },
    async issuePacket(
      changeId: string,
      packetId?: string,
      options?: {
        requiredRoles?: Array<{ role: string; required: boolean; assigneeId?: string }>;
        approvalDueAt?: string;
      },
    ): Promise<PacketDocument> {
      const raw = await invokeBridge<unknown>('issuePacket', {
        changeId,
        ...(packetId ? { packetId } : {}),
        ...(options?.requiredRoles ? { requiredRoles: options.requiredRoles } : {}),
        ...(options?.approvalDueAt ? { approvalDueAt: options.approvalDueAt } : {}),
        idempotencyKey: `issue-packet-${changeId}-${packetId ?? 'latest'}-${Date.now()}`,
      });
      return PacketDocumentSchema.parse(raw);
    },
    async exportPacketPdf(params): Promise<ExportPacketPdfResponse> {
      const raw = await invokeBridge<unknown>('exportPacketPdf', params);
      return ExportPacketPdfResponseSchema.parse(raw);
    },
    async searchUsers(query: string): Promise<Array<{ accountId: string; displayName: string }>> {
      const raw = await invokeBridge<{
        users?: Array<{ accountId: string; displayName: string }>;
      }>('searchUsers', { query });
      return raw?.users ?? [];
    },
    async listApprovals(params): Promise<ListApprovalsResponse> {
      const raw = await invokeBridge<unknown>('listApprovals', params);
      return ListApprovalsResponseSchema.parse(raw);
    },
    async recordApproval(input: RecordApprovalInput): Promise<RecordApprovalResponse> {
      const validated = RecordApprovalInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('recordApproval', validated);
      return RecordApprovalResponseSchema.parse(raw);
    },
    async resolveUsers(accountIds: string[]): Promise<Record<string, string>> {
      const raw = await invokeBridge<{ users?: Record<string, string> }>('resolveUsers', {
        accountIds,
      });
      return raw?.users ?? {};
    },
  };
}

export interface ListAuditEventsParams {
  changeId?: string;
  actorId?: string;
  action?: AuditAction;
  targetType?: AuditTargetType;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ExportAuditCsvParams {
  changeId?: string;
  actorFilter?: string;
  action?: AuditAction;
  targetType?: AuditTargetType;
  search?: string;
}

export interface AuditTrailApiClient {
  listAuditEvents: (params: ListAuditEventsParams) => Promise<ListAuditEventsResponse>;
  exportAuditCsv: (params: ExportAuditCsvParams) => Promise<ExportAuditCsvResponse>;
  resolveUsers?: (accountIds: string[]) => Promise<Record<string, string>>;
}

/** Default Forge bridge client for Audit Trail; parses every response with Zod. */
export function createBridgeAuditTrailClient(): AuditTrailApiClient {
  return {
    async listAuditEvents(params: ListAuditEventsParams): Promise<ListAuditEventsResponse> {
      const raw = await invokeBridge<unknown>('listAuditEvents', params);
      return ListAuditEventsResponseSchema.parse(raw);
    },
    async exportAuditCsv(params: ExportAuditCsvParams): Promise<ExportAuditCsvResponse> {
      const raw = await invokeBridge<unknown>('exportAuditCsv', params);
      return ExportAuditCsvResponseSchema.parse(raw);
    },
    async resolveUsers(accountIds: string[]): Promise<Record<string, string>> {
      const raw = await invokeBridge<{ users?: Record<string, string> }>('resolveUsers', {
        accountIds,
      });
      return raw?.users ?? {};
    },
  };
}

export interface RegistryApiClient {
  listParts: (params: Partial<ListPartsParams>) => Promise<ListPartsResponse>;
  getPart: (partId: string) => Promise<PartDetail>;
  createPart: (input: CreatePartInput) => Promise<PartRecord>;
  updatePart?: (input: UpdatePartInput) => Promise<PartRecord>;
  attachPartBacking: (input: AttachPartBackingInput) => Promise<PartRecord>;
  listSuppliers: (params: Partial<ListSuppliersParams>) => Promise<ListSuppliersResponse>;
  getSupplier: (supplierId: string) => Promise<SupplierDetail>;
  createSupplier: (input: CreateSupplierInput) => Promise<SupplierRecord>;
  updateSupplier?: (input: UpdateSupplierInput) => Promise<SupplierRecord>;
  attachSupplierBacking: (input: AttachSupplierBackingInput) => Promise<SupplierRecord>;
  linkSupplier: (input: LinkSupplierInput) => Promise<{ id: string }>;
  unlinkSupplier?: (input: UnlinkSupplierInput) => Promise<{ deleted: boolean; linkId: string }>;
  getCertification: (certificationId: string) => Promise<CertificationDetail>;
  createCertification: (input: CreateCertificationInput) => Promise<CertificationRecord>;
  updateCertification?: (input: UpdateCertificationInput) => Promise<CertificationRecord>;
  renewCertification: (input: RenewCertificationInput) => Promise<CertificationRecord>;
  verifyCertification?: (input: VerifyCertificationInput) => Promise<CertificationRecord>;
  flagCertificationDocument: (
    input: FlagCertificationDocumentInput,
  ) => Promise<CertificationRecord>;
  clearCertificationDocument: (
    input: ClearCertificationDocumentInput,
  ) => Promise<CertificationRecord>;
  getCertificationWatchlist: (params?: {
    status?: string;
    documentStatus?: string;
    limit?: number;
  }) => Promise<Watchlist>;
  startCsvImport: (input: StartCsvImportInput) => Promise<CsvImportSummary>;
  getCsvImportStatus: (jobId: string) => Promise<CsvImportSummary>;
  resolveUsers?: (accountIds: string[]) => Promise<Record<string, string>>;
  searchUsers?: (query: string) => Promise<Array<{ accountId: string; displayName: string }>>;
}

/** Default Forge bridge client for the Registry; parses every response with Zod. */
export function createBridgeRegistryClient(): RegistryApiClient {
  return {
    async listParts(params: Partial<ListPartsParams>): Promise<ListPartsResponse> {
      const validated = ListPartsParamsSchema.parse(params);
      const raw = await invokeBridge<unknown>('listParts', validated);
      return ListPartsResponseSchema.parse(raw);
    },
    async getPart(partId: string): Promise<PartDetail> {
      const raw = await invokeBridge<unknown>('getPart', { partId });
      return PartDetailSchema.parse(raw);
    },
    async createPart(input: CreatePartInput): Promise<PartRecord> {
      const validated = CreatePartInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('createPart', validated);
      return PartRecordSchema.parse(raw);
    },
    async updatePart(input: UpdatePartInput): Promise<PartRecord> {
      const validated = UpdatePartInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('updatePart', validated);
      return PartRecordSchema.parse(raw);
    },
    async attachPartBacking(input: AttachPartBackingInput): Promise<PartRecord> {
      // FEAT-009: attaching an existing reference must resolve it before it is stored,
      // so the dedicated resolver rejects a deleted Jira issue or Confluence page.
      const validated = AttachPartBackingInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('attachPartBacking', validated);
      return PartRecordSchema.parse(raw);
    },
    async listSuppliers(params: Partial<ListSuppliersParams>): Promise<ListSuppliersResponse> {
      const validated = ListSuppliersParamsSchema.parse(params);
      const raw = await invokeBridge<unknown>('listSuppliers', validated);
      return ListSuppliersResponseSchema.parse(raw);
    },
    async getSupplier(supplierId: string): Promise<SupplierDetail> {
      const raw = await invokeBridge<unknown>('getSupplier', { supplierId });
      return SupplierDetailSchema.parse(raw);
    },
    async createSupplier(input: CreateSupplierInput): Promise<SupplierRecord> {
      const validated = CreateSupplierInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('createSupplier', validated);
      return SupplierRecordSchema.parse(raw);
    },
    async updateSupplier(input: UpdateSupplierInput): Promise<SupplierRecord> {
      const validated = UpdateSupplierInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('updateSupplier', validated);
      return SupplierRecordSchema.parse(raw);
    },
    async attachSupplierBacking(input: AttachSupplierBackingInput): Promise<SupplierRecord> {
      const validated = AttachSupplierBackingInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('linkSupplierBacking', validated);
      return SupplierRecordSchema.parse(raw);
    },
    async linkSupplier(input: LinkSupplierInput): Promise<{ id: string }> {
      const validated = LinkSupplierInputSchema.parse(input);
      const raw = await invokeBridge<{ id?: string }>('linkSupplier', validated);
      return { id: raw?.id ?? '' };
    },
    async unlinkSupplier(
      input: UnlinkSupplierInput,
    ): Promise<{ deleted: boolean; linkId: string }> {
      const validated = UnlinkSupplierInputSchema.parse(input);
      const raw = await invokeBridge<{ deleted?: boolean; linkId?: string }>(
        'unlinkSupplier',
        validated,
      );
      return { deleted: Boolean(raw?.deleted ?? true), linkId: raw?.linkId ?? validated.linkId };
    },
    async getCertification(certificationId: string): Promise<CertificationDetail> {
      const raw = await invokeBridge<unknown>('getCertification', { certificationId });
      return CertificationDetailSchema.parse(raw);
    },
    async createCertification(input: CreateCertificationInput): Promise<CertificationRecord> {
      const validated = CreateCertificationInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('createCertification', validated);
      return CertificationRecordSchema.parse(raw);
    },
    async updateCertification(input: UpdateCertificationInput): Promise<CertificationRecord> {
      const validated = UpdateCertificationInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('updateCertification', validated);
      return CertificationRecordSchema.parse(raw);
    },
    async renewCertification(input: RenewCertificationInput): Promise<CertificationRecord> {
      const validated = RenewCertificationInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('renewCertification', validated);
      return CertificationRecordSchema.parse(raw);
    },
    async verifyCertification(input: VerifyCertificationInput): Promise<CertificationRecord> {
      const validated = VerifyCertificationInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('verifyCertification', validated);
      return CertificationRecordSchema.parse(raw);
    },
    async flagCertificationDocument(
      input: FlagCertificationDocumentInput,
    ): Promise<CertificationRecord> {
      const validated = FlagCertificationDocumentInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('flagCertificationDocument', validated);
      return CertificationRecordSchema.parse(raw);
    },
    async clearCertificationDocument(
      input: ClearCertificationDocumentInput,
    ): Promise<CertificationRecord> {
      const validated = ClearCertificationDocumentInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('clearCertificationDocument', validated);
      return CertificationRecordSchema.parse(raw);
    },
    async getCertificationWatchlist(
      params: {
        status?: string;
        documentStatus?: string;
        limit?: number;
      } = {},
    ): Promise<Watchlist> {
      const validated = GetWatchlistParamsSchema.parse(params);
      const raw = await invokeBridge<unknown>('getCertificationWatchlist', validated);
      return WatchlistSchema.parse(raw);
    },
    async startCsvImport(input: StartCsvImportInput): Promise<CsvImportSummary> {
      const validated = StartCsvImportInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('startCsvImport', validated);
      return CsvImportSummarySchema.parse(raw);
    },
    async getCsvImportStatus(jobId: string): Promise<CsvImportSummary> {
      const raw = await invokeBridge<unknown>('getCsvImportStatus', { jobId });
      return CsvImportSummarySchema.parse(raw);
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
  };
}

export interface SettingsApiClient {
  getSettings: () => Promise<SettingsLoadResult>;
  saveSettings: (input: AppConfigInput) => Promise<AppConfig>;
}

/** Default Forge bridge implementation for Settings; parses every response with Zod. */
export function createBridgeSettingsClient(): SettingsApiClient {
  return {
    async getSettings(): Promise<SettingsLoadResult> {
      const raw = await invokeBridge<unknown>('getSettings');
      return SettingsLoadResultSchema.parse(raw);
    },
    async saveSettings(input: AppConfigInput): Promise<AppConfig> {
      const validated = AppConfigInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('saveSettings', validated);
      return AppConfigSchema.parse(raw);
    },
  };
}
