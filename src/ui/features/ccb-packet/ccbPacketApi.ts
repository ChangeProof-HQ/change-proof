import { invokeBridge } from '../../bootstrap/forge';
import {
  ExportPacketPdfResponseSchema,
  ListApprovalsResponseSchema,
  ListPacketsResponseSchema,
  PacketDocumentSchema,
  RecordApprovalInputSchema,
  RecordApprovalResponseSchema,
  type ExportPacketPdfResponse,
  type ListApprovalsResponse,
  type Packet,
  type PacketDocument,
  type RecordApprovalInput,
  type RecordApprovalResponse,
} from './ccbPacketSchema';

export interface CcbPacketApiClient {
  getPacket: (params: {
    changeId: string;
    packetId?: string;
    version?: number;
  }) => Promise<PacketDocument>;
  listPackets: (changeId: string) => Promise<Packet[]>;
  generatePacket: (changeId: string) => Promise<PacketDocument>;
  issuePacket: (changeId: string, packetId?: string) => Promise<PacketDocument>;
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
}

/**
 * Default Forge bridge client for CCB Packet; parses every response with Zod.
 */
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
    async issuePacket(changeId: string, packetId?: string): Promise<PacketDocument> {
      const raw = await invokeBridge<unknown>('issuePacket', {
        changeId,
        ...(packetId ? { packetId } : {}),
        idempotencyKey: `issue-packet-${changeId}-${packetId ?? 'latest'}-${Date.now()}`,
      });
      return PacketDocumentSchema.parse(raw);
    },
    async exportPacketPdf(params): Promise<ExportPacketPdfResponse> {
      const raw = await invokeBridge<unknown>('exportPacketPdf', params);
      return ExportPacketPdfResponseSchema.parse(raw);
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
