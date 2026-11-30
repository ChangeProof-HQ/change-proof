export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  correlationId: string;
  resolver?: string;
  message: string;
  data?: Record<string, unknown>;
}

export type LogSink = (line: string) => void;

export interface Logger {
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

const REDACTED = '[REDACTED]';

/**
 * Keys whose values must never appear in logs (NFR-019, NFR-034).
 */
const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|set-cookie|password|passwd|secret|token|api[-_]?key|access[-_]?token|refresh[-_]?token|private[-_]?key|email|display[-_]?name|full[-_]?name|user[-_]?name|phone|address|title|content|body|excerpt|description)$/i;

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const ATLASSIAN_TOKEN_PATTERN = /\bATATT[A-Za-z0-9\-._=]+/g;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

function redactString(value: string): string {
  return value
    .replace(BEARER_PATTERN, `Bearer ${REDACTED}`)
    .replace(ATLASSIAN_TOKEN_PATTERN, REDACTED)
    .replace(EMAIL_PATTERN, REDACTED);
}

/**
 * Recursively redacts PII, document content, and secret values from log metadata.
 */
export function redactLogValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return redactString(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    return value.map((item) => redactLogValue(item, seen));
  }

  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = REDACTED;
      } else {
        out[key] = redactLogValue(entryValue, seen);
      }
    }
    return out;
  }

  return String(value);
}

function defaultSink(line: string): void {
  process.stdout.write(`${line}\n`);
}

export interface CreateLoggerOptions {
  correlationId: string;
  resolver?: string;
  sink?: LogSink;
}

/**
 * Creates a structured JSON logger bound to a correlationId with automatic PII/secret redaction.
 * NFR-019: No secrets or unmasked PII in logs.
 */
export function createLogger(options: CreateLoggerOptions): Logger {
  const sink = options.sink ?? defaultSink;

  const emit = (level: LogLevel, message: string, data?: Record<string, unknown>): void => {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      correlationId: options.correlationId,
      ...(options.resolver ? { resolver: options.resolver } : {}),
      message: redactString(message),
      ...(data ? { data: redactLogValue(data) as Record<string, unknown> } : {}),
    };
    sink(JSON.stringify(entry));
  };

  return {
    debug: (message, data) => emit('debug', message, data),
    info: (message, data) => emit('info', message, data),
    warn: (message, data) => emit('warn', message, data),
    error: (message, data) => emit('error', message, data),
  };
}
