import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { z, type ZodError } from 'zod';
import {
  IngestEvaluationScoresInputSchema,
  RunEvaluationInputSchema,
  type ServiceError,
  type ServiceErrorCode,
} from '../../services/analytics';
import { getProductionServices } from '../bootstrap';
import {
  ArtifactRequestSchema,
  evaluationJobStorageKey,
  type EvaluationJobState,
} from './schema';

/**
 * Token-gated Forge webtrigger transport for pilot evaluation administration.
 * Specs: architecture.md (Analytics and Evaluation Service; admin actions are gated
 *        and audited), NFR-025..NFR-027, evals/AGENTS.md (reproducible, immutable
 *        evaluation artifacts), issue #242.
 *
 * This handler is a thin transport over the Analytics and Evaluation Service and
 * Forge KVS. It authenticates the shared token in constant time, validates input
 * with the service's existing Zod schemas, unwraps the service `Result`, and never
 * logs the token or any request header.
 */

export const EVAL_ADMIN_TOKEN_HEADER = 'x-changeproof-eval-token';
export const EVAL_ADMIN_TOKEN_ENV = 'CHANGEPROOF_EVAL_TOKEN';
export const EVAL_EVALUATION_QUEUE_KEY = 'eval-evaluation-queue';

export interface AdminWebtriggerRequest {
  method?: string;
  body?: string;
  path?: string;
  headers?: Record<string, string | string[] | undefined>;
  queryParameters?: Record<string, string | string[] | undefined>;
}

export interface AdminWebtriggerResponse {
  statusCode: number;
  headers?: Record<string, string[]>;
  body: string;
}

const ERROR_STATUS: Record<ServiceErrorCode, number> = {
  VALIDATION_ERROR: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  AUDIT_UNAVAILABLE: 503,
  DEPENDENCY_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

function jsonResponse(statusCode: number, payload: unknown): AdminWebtriggerResponse {
  return {
    statusCode,
    headers: { 'content-type': ['application/json'] },
    body: JSON.stringify(payload),
  };
}

function errorResponse(error: ServiceError): AdminWebtriggerResponse {
  return jsonResponse(ERROR_STATUS[error.code] ?? 500, error);
}

function validationErrorResponse(error: ZodError): AdminWebtriggerResponse {
  const serviceError: ServiceError = {
    code: 'VALIDATION_ERROR',
    message: 'Evaluation admin request failed validation.',
    details: error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '$',
      message: issue.message,
    })),
  };
  return jsonResponse(400, serviceError);
}

/** Empty-body rejection: a failed authentication response reveals no detail. */
function authFailure(statusCode: 401 | 403): AdminWebtriggerResponse {
  return { statusCode, body: '' };
}

function constantTimeTokenEquals(provided: string, expected: string): boolean {
  // Hashing to a fixed length avoids leaking the expected token's length.
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

function readHeader(headers: AdminWebtriggerRequest['headers'], name: string): string | undefined {
  if (!headers) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;
    if (Array.isArray(value)) return value[0];
    return typeof value === 'string' ? value : undefined;
  }
  return undefined;
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function queryRecord(
  queryParameters: AdminWebtriggerRequest['queryParameters'],
): Record<string, string> {
  const record: Record<string, string> = {};
  if (!queryParameters) return record;
  for (const [key, value] of Object.entries(queryParameters)) {
    const first = firstValue(value);
    if (first !== undefined) record[key] = first;
  }
  return record;
}

/** Fails closed unless the shared token is configured and matches the request header. */
function authorize(request: AdminWebtriggerRequest): AdminWebtriggerResponse | null {
  const expected = process.env[EVAL_ADMIN_TOKEN_ENV];
  if (typeof expected !== 'string' || expected.trim().length === 0) {
    return authFailure(401);
  }
  const provided = readHeader(request.headers, EVAL_ADMIN_TOKEN_HEADER);
  if (!provided || provided.length === 0) {
    return authFailure(401);
  }
  if (!constantTimeTokenEquals(provided, expected)) {
    return authFailure(403);
  }
  return null;
}

function parseInput<T>(
  schema: z.ZodType<T>,
  input: unknown,
): { ok: true; data: T } | { ok: false; response: AdminWebtriggerResponse } {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, response: validationErrorResponse(parsed.error) };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Enqueues an evaluation job and returns 202 immediately. Forge caps webtrigger
 * functions at 55 s, so the actual run happens in the 300 s `eval-worker`
 * consumer (issue #246, architecture.md async dispatch, NFR-025..NFR-027).
 * Fails closed with a typed error when the queue or job store is unavailable.
 */
async function handleRun(input: unknown): Promise<AdminWebtriggerResponse> {
  const parsed = parseInput(RunEvaluationInputSchema, input);
  if (!parsed.ok) return parsed.response;

  let queue: Queue;
  try {
    queue = new Queue({ key: EVAL_EVALUATION_QUEUE_KEY });
  } catch {
    return errorResponse({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Evaluation queue is unavailable.',
    });
  }

  const jobId = `evaljob-${randomUUID()}`;
  const queuedAt = new Date().toISOString();
  const queued: EvaluationJobState = {
    jobId,
    status: 'queued',
    createdAt: queuedAt,
    updatedAt: queuedAt,
  };

  try {
    await kvs.set(evaluationJobStorageKey(jobId), queued);
  } catch {
    return errorResponse({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Evaluation job store is unavailable.',
    });
  }

  try {
    await queue.push({ body: { jobId, input: parsed.data } });
  } catch {
    const error: ServiceError = {
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Evaluation job could not be queued.',
    };
    await kvs
      .set(evaluationJobStorageKey(jobId), {
        jobId,
        status: 'error',
        error,
        updatedAt: new Date().toISOString(),
      } satisfies EvaluationJobState)
      .catch(() => undefined);
    return errorResponse(error);
  }

  return jsonResponse(202, { jobId, status: 'queued' });
}

async function handleIngest(input: unknown): Promise<AdminWebtriggerResponse> {
  const parsed = parseInput(IngestEvaluationScoresInputSchema, input);
  if (!parsed.ok) return parsed.response;
  try {
    const result = await getProductionServices().analyticsService.ingestEvaluationScores(
      parsed.data,
    );
    if (!result.ok) return errorResponse(result.error);
    return jsonResponse(200, result.value);
  } catch {
    return errorResponse({
      code: 'INTERNAL_ERROR',
      message: 'Evaluation admin action failed.',
    });
  }
}

async function handleArtifact(input: unknown): Promise<AdminWebtriggerResponse> {
  const parsed = parseInput(ArtifactRequestSchema, input);
  if (!parsed.ok) return parsed.response;
  try {
    if ('runId' in parsed.data) {
      const artifact = await kvs.get(`evaluation:run:${parsed.data.runId}`);
      if (artifact === undefined || artifact === null) {
        return errorResponse({
          code: 'NOT_FOUND',
          message: 'Evaluation run artifact was not found.',
        });
      }
      return jsonResponse(200, artifact);
    }

    const job = await kvs.get<EvaluationJobState>(evaluationJobStorageKey(parsed.data.jobId));
    if (job === undefined || job === null) {
      return errorResponse({
        code: 'NOT_FOUND',
        message: 'Evaluation job was not found.',
      });
    }
    if (job.status !== 'complete') {
      return jsonResponse(200, job);
    }
    if (!job.runId) {
      return errorResponse({
        code: 'NOT_FOUND',
        message: 'Evaluation run artifact was not found.',
      });
    }
    const artifact = await kvs.get(`evaluation:run:${job.runId}`);
    if (artifact === undefined || artifact === null) {
      return errorResponse({
        code: 'NOT_FOUND',
        message: 'Evaluation run artifact was not found.',
      });
    }
    return jsonResponse(200, artifact);
  } catch {
    return errorResponse({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Evaluation artifact store is unavailable.',
    });
  }
}

/**
 * Forge webtrigger entry referenced by manifest.yml. Accepts a JSON body
 * `{ action: 'run' | 'ingest' | 'artifact', input }` (or the input fields beside
 * `action`) and returns JSON with the service Result unwrapped or the typed error.
 */
export async function handler(request: AdminWebtriggerRequest): Promise<AdminWebtriggerResponse> {
  const denied = authorize(request);
  if (denied) return denied;

  let parsedBody: unknown = {};
  const rawBody = typeof request.body === 'string' ? request.body.trim() : '';
  if (rawBody.length > 0) {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      return errorResponse({
        code: 'VALIDATION_ERROR',
        message: 'Request body must be valid JSON.',
      });
    }
  }
  if (parsedBody === null || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return errorResponse({
      code: 'VALIDATION_ERROR',
      message: 'Request body must be a JSON object.',
    });
  }

  const bodyRecord = parsedBody as Record<string, unknown>;
  const query = queryRecord(request.queryParameters);
  const rawAction = typeof bodyRecord.action === 'string' ? bodyRecord.action : query.action;
  const action = typeof rawAction === 'string' ? rawAction.trim() : '';
  if (action.length === 0) {
    return jsonResponse(400, {
      code: 'VALIDATION_ERROR',
      message: 'Evaluation admin request failed validation.',
      details: [{ path: 'action', message: "Expected one of 'run', 'ingest', or 'artifact'." }],
    } satisfies ServiceError);
  }

  let input: unknown;
  if (Object.prototype.hasOwnProperty.call(bodyRecord, 'input')) {
    input = bodyRecord.input;
  } else {
    const merged: Record<string, unknown> = { ...bodyRecord };
    delete merged.action;
    for (const [key, value] of Object.entries(query)) {
      if (key !== 'action' && !(key in merged)) merged[key] = value;
    }
    input = merged;
  }

  switch (action) {
    case 'run':
      return handleRun(input);
    case 'ingest':
      return handleIngest(input);
    case 'artifact':
      return handleArtifact(input);
    default:
      return jsonResponse(400, {
        code: 'VALIDATION_ERROR',
        message: 'Evaluation admin request failed validation.',
        details: [{ path: 'action', message: "Expected one of 'run', 'ingest', or 'artifact'." }],
      } satisfies ServiceError);
  }
}
