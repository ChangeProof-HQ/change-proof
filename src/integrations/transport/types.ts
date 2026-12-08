/**
 * Shared transport interfaces for Atlassian Forge API calls.
 * Specs: architecture.md (Integration Adapter), NFR-017.
 */

export type AuthContext = 'user' | 'app';

export type ForgeProduct = 'jira' | 'confluence' | 'teamwork-graph';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface TransportRequestInit {
  method: HttpMethod;
  headers?: Record<string, string>;
  body?: string;
}

export interface TransportHeaders {
  get(name: string): string | null;
}

export interface TransportResponse {
  status: number;
  headers: TransportHeaders;
  json(): Promise<unknown>;
  text(): Promise<string>;
}

/**
 * Minimal requester contract matching Forge's `asUser()` / `asApp()` surface.
 * Product clients never call fetch or @forge/api directly; they compose this transport.
 */
export interface ForgeRequester {
  requestJira(path: string, init?: TransportRequestInit): Promise<TransportResponse>;
  requestConfluence(path: string, init?: TransportRequestInit): Promise<TransportResponse>;
  requestGraph?(path: string, init?: TransportRequestInit): Promise<TransportResponse>;
  requestTeamworkGraph?(
    query: string,
    variables?: Record<string, unknown>,
    operationName?: string,
    extensions?: Record<string, unknown>,
    headers?: Record<string, string>,
  ): Promise<TransportResponse>;
}

export interface ForgeApiProvider {
  asUser(): ForgeRequester;
  asApp(): ForgeRequester;
}

export interface TransportLogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  correlationId: string;
  operation: string;
  authContext: AuthContext;
  status?: number;
  attempt: number;
  message: string;
}

export type TransportLogger = (entry: TransportLogEntry) => void;

export interface RequestContext {
  correlationId: string;
  authContext?: AuthContext;
}
