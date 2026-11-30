/**
 * Typed integration errors for Atlassian REST and Teamwork Graph transport.
 * Specs: architecture.md (Integration Adapter), NFR-017, NFR-020, NFR-034.
 */

export const INTEGRATION_ERROR_CODES = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  RATE_LIMITED: 'RATE_LIMITED',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  TRUNCATED_RESULT: 'TRUNCATED_RESULT',
  SCHEMA_VALIDATION_ERROR: 'SCHEMA_VALIDATION_ERROR',
  NETWORK_ERROR: 'NETWORK_ERROR',
  UNSUPPORTED_OPERATION: 'UNSUPPORTED_OPERATION',
} as const;

export type IntegrationErrorCode =
  (typeof INTEGRATION_ERROR_CODES)[keyof typeof INTEGRATION_ERROR_CODES];

export interface IntegrationErrorDetail {
  path: string;
  message: string;
}

export interface IntegrationErrorOptions {
  status?: number;
  retryable: boolean;
  correlationId: string;
  operation: string;
  attempt: number;
  retryAfterMs?: number;
  details?: IntegrationErrorDetail[];
  cause?: unknown;
}

/**
 * Normalized integration error. Carries correlationId, operation, status, and attempt
 * without ever storing raw response bodies, headers, tokens, or request payloads.
 */
export class IntegrationError extends Error {
  public readonly code: IntegrationErrorCode;
  public readonly status?: number;
  public readonly retryable: boolean;
  public readonly correlationId: string;
  public readonly operation: string;
  public readonly attempt: number;
  public readonly retryAfterMs?: number;
  public readonly details?: IntegrationErrorDetail[];

  constructor(code: IntegrationErrorCode, message: string, options: IntegrationErrorOptions) {
    super(message, { cause: options.cause });
    this.name = 'IntegrationError';
    this.code = code;
    this.status = options.status;
    this.retryable = options.retryable;
    this.correlationId = options.correlationId;
    this.operation = options.operation;
    this.attempt = options.attempt;
    this.retryAfterMs = options.retryAfterMs;
    this.details = options.details;
  }
}
