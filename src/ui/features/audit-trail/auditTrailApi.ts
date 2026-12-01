import { invokeBridge } from '../../bootstrap/forge';
import {
  ExportAuditCsvResponseSchema,
  ListAuditEventsResponseSchema,
  type AuditAction,
  type AuditTargetType,
  type ExportAuditCsvResponse,
  type ListAuditEventsResponse,
} from './auditTrailSchema';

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

/**
 * Default Forge bridge client for Audit Trail; parses every response with Zod.
 */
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
