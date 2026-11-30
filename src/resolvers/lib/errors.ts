import { ZodError } from 'zod';

/**
 * Stable, client-safe error codes for all Forge resolver boundaries.
 * Specs: NFR-016, NFR-017, NFR-021, NFR-023, NFR-024.
 */
export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  AUDIT_UNAVAILABLE: 'AUDIT_UNAVAILABLE',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ErrorDetail {
  path: string;
  message: string;
}

export interface ErrorEnvelope {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    retryable: boolean;
    correlationId: string;
    details?: ErrorDetail[];
  };
}

const DEFAULT_RETRYABLE: Record<ErrorCode, boolean> = {
  VALIDATION_ERROR: false,
  UNAUTHORIZED: false,
  FORBIDDEN: false,
  NOT_FOUND: false,
  CONFLICT: false,
  RATE_LIMITED: true,
  AUDIT_UNAVAILABLE: true,
  DEPENDENCY_UNAVAILABLE: true,
  INTERNAL_ERROR: false,
};

export interface AppErrorOptions {
  retryable?: boolean;
  details?: ErrorDetail[];
  cause?: unknown;
}

/**
 * Typed domain/boundary error that maps deterministically to a client-safe ErrorEnvelope.
 */
export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly retryable: boolean;
  public readonly details?: ErrorDetail[];

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.retryable = options.retryable ?? DEFAULT_RETRYABLE[code];
    this.details = options.details;
  }
}

/**
 * Maps any thrown value to a client-safe ErrorEnvelope without leaking stack traces,
 * SQL statements, upstream response bodies, or PII.
 */
export function toErrorEnvelope(err: unknown, correlationId: string): ErrorEnvelope {
  if (err instanceof AppError) {
    return {
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        retryable: err.retryable,
        correlationId,
        ...(err.details && err.details.length > 0 ? { details: err.details } : {}),
      },
    };
  }

  if (err instanceof ZodError) {
    const details: ErrorDetail[] = err.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '$',
      message: issue.message,
    }));

    return {
      ok: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request payload failed validation.',
        retryable: false,
        correlationId,
        details,
      },
    };
  }

  return {
    ok: false,
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
      retryable: false,
      correlationId,
    },
  };
}
