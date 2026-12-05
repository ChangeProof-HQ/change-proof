/**
 * Types and port interfaces for ChangeProof MCP impact tools (`C-001`, `FEAT-007`).
 */

import type {
  AccessStatus,
  AccessStatusContext,
  AccessStatusSource,
  ArtifactType,
  ChangeRecord,
  CoverageRun,
  ImpactArtifact,
  RateLimitStorePort,
} from '../../services/change-impact';
import type { ProductEventEmitter } from '../../services/analytics';
import type { AppConfig } from '../../services/config';
import type { CoverageGap } from '../../services/coverage-packet';

export type McpToolName = 'get_change_impact' | 'get_coverage';

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  error: JsonRpcErrorObject;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface McpCallerContext {
  cloudId: string;
  accountId: string;
  correlationId: string;
}

export type McpToolErrorCode =
  | 'mcp_disabled'
  | 'invalid_change_key'
  | 'change_not_found'
  | 'permission_denied'
  | 'rate_limited'
  | 'internal_error';

export interface McpToolError {
  code: McpToolErrorCode;
  message: string;
  correlationId: string;
  field?: 'changeKey';
  expected?: string;
  retryAfterSeconds?: number;
}

export interface McpTextContent {
  type: 'text';
  text: string;
}

export interface McpToolSuccessResult<T extends Record<string, unknown> = Record<string, unknown>> {
  content: [McpTextContent];
  isError?: false;
  structuredContent: T;
}

export interface McpToolErrorResult {
  content: [McpTextContent];
  isError: true;
  structuredContent: {
    error: McpToolError;
  };
}

export type McpToolResult<T extends Record<string, unknown> = Record<string, unknown>> =
  McpToolSuccessResult<T> | McpToolErrorResult;

export interface McpToolAnnotations {
  readOnlyHint: true;
  destructiveHint: false;
  idempotentHint: true;
  openWorldHint: false;
}

export interface McpToolDefinition {
  name: McpToolName;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: McpToolAnnotations;
}

/**
 * Redacted projection of an ImpactArtifact per C-001 Section 7 and NFR-034.
 * Contains only identity, reference, and access-status metadata.
 */
export interface RedactedImpactArtifact {
  id: string;
  changeId: string;
  artifactType: ArtifactType;
  artifactRef: string;
  accessStatus: AccessStatus;
  accessStatusCheckedAt: string;
  accessStatusSource: AccessStatusSource;
  accessStatusContext: AccessStatusContext;
}

export type McpArtifactRow = ImpactArtifact | RedactedImpactArtifact;

export interface McpCitation {
  id: string;
  ref: string;
}

export interface McpPageInfo {
  returned: number;
  nextPageToken: string | null;
}

export interface GetChangeImpactOutput extends Record<string, unknown> {
  change: ChangeRecord;
  artifacts: McpArtifactRow[];
  citations: McpCitation[];
  partial: boolean;
  partialReason: string | null;
  pageInfo: McpPageInfo;
}

export interface GetCoverageOutput extends Record<string, unknown> {
  changeId: string;
  changeKey: string;
  coveragePercent?: number;
  coverageThreshold: number;
  coverageStatus: ChangeRecord['coverageStatus'];
  lastScanAt?: string;
  latestRun: CoverageRun | null;
  gaps: CoverageGap[];
  citations: McpCitation[];
  partial: boolean;
  partialReason: string | null;
  pageInfo: McpPageInfo;
}

export type ChangeAccessVerdict = 'readable' | 'not_found' | 'forbidden';

export interface McpReadPort {
  getConfig(
    ctx: McpCallerContext,
  ): Promise<Pick<AppConfig, 'mcpEnabled' | 'coverageThreshold'> | null>;
  findChangeByIssueKey(ctx: McpCallerContext, jiraIssueKey: string): Promise<ChangeRecord | null>;
  listAllArtifacts(ctx: McpCallerContext, changeId: string): Promise<ImpactArtifact[]>;
  getLatestCoverageRun(ctx: McpCallerContext, changeId: string): Promise<CoverageRun | null>;
  listAllOpenGaps(ctx: McpCallerContext, changeId: string): Promise<CoverageGap[]>;
  getPartialReasons(ctx: McpCallerContext, changeId: string, runId: string): Promise<string[]>;
}

export interface McpAccessPort {
  checkChangeAccess(ctx: McpCallerContext, change: ChangeRecord): Promise<ChangeAccessVerdict>;
  canReadArtifact(ctx: McpCallerContext, artifact: ImpactArtifact): Promise<boolean>;
}

export interface McpLogger {
  info(message: string, fields: Record<string, unknown>): void;
  warn(message: string, fields: Record<string, unknown>): void;
  error(message: string, fields: Record<string, unknown>): void;
}

export interface McpRateLimitConfig {
  perUserLimit: number;
  perSiteLimit: number;
  windowSeconds: number;
}

export interface McpServerDependencies {
  readPort: McpReadPort;
  accessPort: McpAccessPort;
  rateLimiter: RateLimitStorePort;
  rateLimitConfig?: McpRateLimitConfig;
  logger?: McpLogger;
  /** architecture.md Product Events: one event per tool result or tool error. */
  analytics?: ProductEventEmitter;
}
