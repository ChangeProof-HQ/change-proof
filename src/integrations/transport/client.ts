import { z } from 'zod';
import { INTEGRATION_ERROR_CODES, IntegrationError, type IntegrationErrorCode } from './errors';
import {
  computeBackoffMs,
  DEFAULT_RETRY_POLICY,
  isRetryableStatus,
  parseRetryAfterMs,
  type RetryPolicy,
} from './retry';
import type {
  AuthContext,
  ForgeApiProvider,
  ForgeProduct,
  ForgeRequester,
  HttpMethod,
  TransportLogger,
  TransportRequestInit,
  TransportResponse,
} from './types';

export const DEFAULT_MAX_PAGES = 50;

export interface TransportClientOptions {
  api: ForgeApiProvider;
  logger?: TransportLogger;
  retryPolicy?: Partial<RetryPolicy>;
  defaultMaxPages?: number;
}

export interface TransportRequestOptions<T> {
  product: ForgeProduct;
  authContext: AuthContext;
  operation: string;
  method?: HttpMethod;
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  idempotencyKey?: string;
  correlationId: string;
  schema: z.ZodType<T>;
}

export interface PaginateOptions<TPage, TItem> {
  product: ForgeProduct;
  authContext: AuthContext;
  operation: string;
  initialPath: string;
  initialQuery?: Record<string, string | number | boolean | undefined>;
  correlationId: string;
  schema: z.ZodType<TPage>;
  maxPages?: number;
  extractItems: (page: TPage) => TItem[];
  getNextPage: (
    page: TPage,
    pageIndex: number,
  ) => { path: string; query?: Record<string, string | number | boolean | undefined> } | null;
}

export interface TransportClient {
  request<T>(options: TransportRequestOptions<T>): Promise<T>;
  paginate<TPage, TItem>(options: PaginateOptions<TPage, TItem>): Promise<TItem[]>;
}

function buildPathWithQuery(
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
): string {
  if (!query) {
    return path;
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }

  const qs = params.toString();
  if (!qs) {
    return path;
  }

  return path.includes('?') ? `${path}&${qs}` : `${path}?${qs}`;
}

function mapStatusToErrorCode(status: number): IntegrationErrorCode {
  if (status === 401) return INTEGRATION_ERROR_CODES.UNAUTHORIZED;
  if (status === 403) return INTEGRATION_ERROR_CODES.FORBIDDEN;
  if (status === 404 || status === 410) return INTEGRATION_ERROR_CODES.NOT_FOUND;
  if (status === 429) return INTEGRATION_ERROR_CODES.RATE_LIMITED;
  return INTEGRATION_ERROR_CODES.UPSTREAM_ERROR;
}

function selectRequester(api: ForgeApiProvider, authContext: AuthContext): ForgeRequester {
  return authContext === 'user' ? api.asUser() : api.asApp();
}

function extractTeamworkGraphPayload(body: string | undefined): {
  query: string;
  variables?: Record<string, unknown>;
  operationName?: string;
  extensions?: Record<string, unknown>;
} | null {
  if (!body) {
    return null;
  }
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (typeof parsed.query !== 'string' || parsed.query.length === 0) {
      return null;
    }
    return {
      query: parsed.query,
      ...(parsed.variables && typeof parsed.variables === 'object'
        ? { variables: parsed.variables as Record<string, unknown> }
        : {}),
      ...(typeof parsed.operationName === 'string' && parsed.operationName.length > 0
        ? { operationName: parsed.operationName }
        : {}),
      ...(parsed.extensions && typeof parsed.extensions === 'object'
        ? { extensions: parsed.extensions as Record<string, unknown> }
        : {}),
    };
  } catch {
    return null;
  }
}

async function dispatchProductRequest(
  requester: ForgeRequester,
  product: ForgeProduct,
  pathWithQuery: string,
  init: TransportRequestInit,
  correlationId: string,
  operation: string,
  attempt: number,
): Promise<TransportResponse> {
  if (product === 'jira') {
    return requester.requestJira(pathWithQuery, init);
  }
  if (product === 'confluence') {
    return requester.requestConfluence(pathWithQuery, init);
  }
  if (requester.requestTeamworkGraph) {
    const twgPayload = extractTeamworkGraphPayload(init.body);
    if (twgPayload) {
      return requester.requestTeamworkGraph(
        twgPayload.query,
        twgPayload.variables,
        twgPayload.operationName,
        twgPayload.extensions,
        init.headers,
      );
    }
  }
  if (requester.requestGraph) {
    return requester.requestGraph(pathWithQuery, init);
  }
  throw new IntegrationError(
    INTEGRATION_ERROR_CODES.UNSUPPORTED_OPERATION,
    'Teamwork Graph requester is not configured on this Forge API provider.',
    {
      retryable: false,
      correlationId,
      operation,
      attempt,
    },
  );
}

/**
 * Creates the single shared HTTP transport layer for all Atlassian product adapters.
 * Enforces retry/backoff on 429/5xx, no-retry on other 4xx, Zod schema validation,
 * idempotency keys on writes, and hard pagination ceilings.
 * Specs: architecture.md (Integration Adapter), NFR-017, NFR-020.
 */
export function createTransportClient(options: TransportClientOptions): TransportClient {
  const policy: RetryPolicy = {
    ...DEFAULT_RETRY_POLICY,
    ...options.retryPolicy,
  };
  const defaultMaxPages = options.defaultMaxPages ?? DEFAULT_MAX_PAGES;
  const log = options.logger;

  async function request<T>(req: TransportRequestOptions<T>): Promise<T> {
    const method: HttpMethod = req.method ?? 'GET';
    const pathWithQuery = buildPathWithQuery(req.path, req.query);
    const requester = selectRequester(options.api, req.authContext);

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...req.headers,
    };

    if (req.body !== undefined) {
      headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
    }

    if (req.idempotencyKey) {
      headers['Idempotency-Key'] = req.idempotencyKey;
    }

    const init: TransportRequestInit = {
      method,
      headers,
      ...(req.body !== undefined ? { body: JSON.stringify(req.body) } : {}),
    };

    let lastError: IntegrationError | undefined;

    for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
      let response: TransportResponse;

      try {
        response = await dispatchProductRequest(
          requester,
          req.product,
          pathWithQuery,
          init,
          req.correlationId,
          req.operation,
          attempt,
        );
      } catch (err) {
        if (err instanceof IntegrationError) {
          throw err;
        }

        const networkErr = new IntegrationError(
          INTEGRATION_ERROR_CODES.NETWORK_ERROR,
          `Network error during ${req.operation}.`,
          {
            retryable: true,
            correlationId: req.correlationId,
            operation: req.operation,
            attempt,
            cause: err,
          },
        );
        lastError = networkErr;

        log?.({
          level: attempt < policy.maxAttempts ? 'warn' : 'error',
          correlationId: req.correlationId,
          operation: req.operation,
          authContext: req.authContext,
          attempt,
          message: 'Upstream request threw a network error.',
        });

        if (attempt < policy.maxAttempts) {
          const delayMs = computeBackoffMs(attempt, policy);
          await policy.sleep(delayMs);
          continue;
        }
        throw networkErr;
      }

      if (response.status >= 200 && response.status < 300) {
        let rawJson: unknown;
        try {
          rawJson = await response.json();
        } catch (err) {
          throw new IntegrationError(
            INTEGRATION_ERROR_CODES.SCHEMA_VALIDATION_ERROR,
            `Failed to parse JSON response for ${req.operation}.`,
            {
              status: response.status,
              retryable: false,
              correlationId: req.correlationId,
              operation: req.operation,
              attempt,
              cause: err,
            },
          );
        }

        const parsed = req.schema.safeParse(rawJson);
        if (!parsed.success) {
          log?.({
            level: 'error',
            correlationId: req.correlationId,
            operation: req.operation,
            authContext: req.authContext,
            status: response.status,
            attempt,
            message: 'Response payload failed Zod schema validation.',
          });

          throw new IntegrationError(
            INTEGRATION_ERROR_CODES.SCHEMA_VALIDATION_ERROR,
            `Response schema validation failed for ${req.operation}.`,
            {
              status: response.status,
              retryable: false,
              correlationId: req.correlationId,
              operation: req.operation,
              attempt,
              details: parsed.error.issues.map((issue) => ({
                path: issue.path.length > 0 ? issue.path.join('.') : '$',
                message: issue.message,
              })),
            },
          );
        }

        return parsed.data;
      }

      const retryable = isRetryableStatus(response.status);
      const retryAfterMs = retryable ? parseRetryAfterMs(response.headers) : undefined;
      const errorCode = mapStatusToErrorCode(response.status);

      lastError = new IntegrationError(
        errorCode,
        `Upstream ${req.product} request ${req.operation} failed with status ${response.status}.`,
        {
          status: response.status,
          retryable,
          correlationId: req.correlationId,
          operation: req.operation,
          attempt,
          retryAfterMs,
        },
      );

      log?.({
        level: retryable && attempt < policy.maxAttempts ? 'warn' : 'error',
        correlationId: req.correlationId,
        operation: req.operation,
        authContext: req.authContext,
        status: response.status,
        attempt,
        message: retryable
          ? 'Retryable upstream status received.'
          : 'Non-retryable upstream status received.',
      });

      if (!retryable || attempt >= policy.maxAttempts) {
        throw lastError;
      }

      const delayMs = computeBackoffMs(attempt, policy, retryAfterMs);
      await policy.sleep(delayMs);
    }

    throw (
      lastError ??
      new IntegrationError(
        INTEGRATION_ERROR_CODES.UPSTREAM_ERROR,
        `Request ${req.operation} exhausted retry attempts.`,
        {
          retryable: false,
          correlationId: req.correlationId,
          operation: req.operation,
          attempt: policy.maxAttempts,
        },
      )
    );
  }

  async function paginate<TPage, TItem>(options: PaginateOptions<TPage, TItem>): Promise<TItem[]> {
    const maxPages = options.maxPages ?? defaultMaxPages;
    const items: TItem[] = [];

    let next: {
      path: string;
      query?: Record<string, string | number | boolean | undefined>;
    } | null = {
      path: options.initialPath,
      query: options.initialQuery,
    };

    for (let pageIndex = 0; pageIndex < maxPages && next !== null; pageIndex++) {
      const page = await request<TPage>({
        product: options.product,
        authContext: options.authContext,
        operation: options.operation,
        method: 'GET',
        path: next.path,
        query: next.query,
        correlationId: options.correlationId,
        schema: options.schema,
      });

      items.push(...options.extractItems(page));
      next = options.getNextPage(page, pageIndex);
    }

    if (next !== null) {
      throw new IntegrationError(
        INTEGRATION_ERROR_CODES.TRUNCATED_RESULT,
        `Pagination for ${options.operation} exceeded ceiling of ${maxPages} pages.`,
        {
          retryable: false,
          correlationId: options.correlationId,
          operation: options.operation,
          attempt: 1,
        },
      );
    }

    return items;
  }

  return {
    request,
    paginate,
  };
}
