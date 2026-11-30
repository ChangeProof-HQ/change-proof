import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError, ERROR_CODES } from './errors';

export type AtlassianProduct = 'jira' | 'confluence' | 'unknown';

export interface ProjectContext {
  id?: string;
  key?: string;
}

export interface SpaceContext {
  id?: string;
  key?: string;
}

export interface RequestContext {
  correlationId: string;
  accountId: string;
  cloudId: string;
  siteUrl?: string;
  product: AtlassianProduct;
  project?: ProjectContext;
  space?: SpaceContext;
}

const ForgeInvocationContextSchema = z.object({
  accountId: z.string().min(1),
  cloudId: z.string().min(1),
  siteUrl: z.string().optional(),
  correlationId: z.string().min(1).optional(),
  extension: z
    .object({
      type: z.string().optional(),
      project: z
        .object({
          id: z.string().optional(),
          key: z.string().optional(),
        })
        .optional(),
      space: z
        .object({
          id: z.string().optional(),
          key: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

function normalizeRawContext(rawContext: unknown): unknown {
  if (!rawContext || typeof rawContext !== 'object') {
    return rawContext;
  }
  const raw = rawContext as Record<string, unknown>;
  const principal = raw.principal as Record<string, unknown> | undefined;
  const site = raw.site as Record<string, unknown> | undefined;

  const accountId =
    (typeof raw.accountId === 'string' && raw.accountId) ||
    (typeof principal?.accountId === 'string' && principal.accountId) ||
    undefined;

  const cloudId =
    (typeof raw.cloudId === 'string' && raw.cloudId) ||
    (typeof site?.cloudId === 'string' && site.cloudId) ||
    (typeof raw.installContext === 'string' && raw.installContext.split('/').pop()) ||
    undefined;

  return {
    ...raw,
    accountId: raw.accountId ?? accountId,
    cloudId: raw.cloudId ?? cloudId,
  };
}

/**
 * Derives authenticated user, installation, and product context strictly from the
 * Forge invocation context — never from client payload (NFR-016, NFR-017, NFR-024).
 * Fails closed with UNAUTHORIZED when principal or tenant identity is missing.
 */
export function extractRequestContext(rawContext: unknown): RequestContext {
  const normalized = normalizeRawContext(rawContext);
  const parsed = ForgeInvocationContextSchema.safeParse(normalized);
  if (!parsed.success) {
    throw new AppError(
      ERROR_CODES.UNAUTHORIZED,
      'Authenticated Atlassian user and site context are required.',
    );
  }

  const data = parsed.data;
  const extensionType = data.extension?.type ?? '';
  let product: AtlassianProduct = 'unknown';
  if (extensionType.startsWith('jira:') || data.extension?.project) {
    product = 'jira';
  } else if (extensionType.startsWith('confluence:') || data.extension?.space) {
    product = 'confluence';
  }

  return {
    correlationId: data.correlationId ?? randomUUID(),
    accountId: data.accountId,
    cloudId: data.cloudId,
    ...(data.siteUrl ? { siteUrl: data.siteUrl } : {}),
    product,
    ...(data.extension?.project ? { project: data.extension.project } : {}),
    ...(data.extension?.space ? { space: data.extension.space } : {}),
  };
}
