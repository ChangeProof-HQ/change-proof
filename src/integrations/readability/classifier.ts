import type { ConfluenceClient } from '../confluence';
import type { JiraClient } from '../jira';
import { INTEGRATION_ERROR_CODES, IntegrationError } from '../transport';

/**
 * Per-artifact two-step readability probe and NFR-034 redaction boundary.
 * Specs: FEAT-002, architecture.md, schema.md, NFR-017, NFR-034.
 */

export type ArtifactType =
  | 'jira_work_item'
  | 'confluence_page'
  | 'part_record'
  | 'supplier_record'
  | 'certification_record'
  | 'external_link';

export type AccessStatus =
  'available' | 'restricted' | 'missing' | 'unavailable' | 'unverified' | 'unknown';

export type AccessStatusSource = 'scan' | 'drift_check' | 'manual';

export type AccessStatusContext = 'user' | 'app';

export type ArtifactRelationship =
  | 'implements'
  | 'tests'
  | 'documents'
  | 'specifies'
  | 'supplies'
  | 'certifies'
  | 'references'
  | 'unknown';

export interface ReadabilityProbeInput {
  artifactType: ArtifactType;
  artifactRef: string;
  relationships: ArtifactRelationship[];
  source?: AccessStatusSource;
  correlationId: string;
  includeContent?: boolean;
}

export interface ReadabilityProbeResult {
  artifactType: ArtifactType;
  artifactRef: string;
  relationships: ArtifactRelationship[];
  accessStatus: AccessStatus;
  accessStatusCheckedAt: string;
  accessStatusSource: AccessStatusSource;
  accessStatusContext: AccessStatusContext;
  reason: string;
  title?: string;
  ownerAccountId?: string;
  content?: string;
}

export interface ReadabilityClassifierDeps {
  jira: JiraClient;
  confluence: ConfluenceClient;
  now?: () => string;
}

function isJiraBackedArtifact(artifactType: ArtifactType): boolean {
  return (
    artifactType === 'jira_work_item' ||
    artifactType === 'part_record' ||
    artifactType === 'supplier_record' ||
    artifactType === 'certification_record'
  );
}

export function extractConfluencePageId(refOrUrl: string): string {
  const queryMatch = /[?&]pageId=(\d+)/i.exec(refOrUrl);
  if (queryMatch?.[1]) {
    return queryMatch[1];
  }
  const pagesMatch = /\/wiki\/spaces\/[^/]+\/pages\/(\d+)/i.exec(refOrUrl);
  if (pagesMatch?.[1]) {
    return pagesMatch[1];
  }
  const directIdMatch = /^\d+$/.exec(refOrUrl.trim());
  if (directIdMatch?.[0]) {
    return directIdMatch[0];
  }
  return refOrUrl;
}

function isPermissionOrNotFoundError(err: unknown): err is IntegrationError {
  if (!(err instanceof IntegrationError)) {
    return false;
  }
  return (
    err.code === INTEGRATION_ERROR_CODES.UNAUTHORIZED ||
    err.code === INTEGRATION_ERROR_CODES.FORBIDDEN ||
    err.code === INTEGRATION_ERROR_CODES.NOT_FOUND
  );
}

function isTransientAvailabilityError(err: unknown): err is IntegrationError {
  if (!(err instanceof IntegrationError)) {
    return false;
  }
  return (
    err.code === INTEGRATION_ERROR_CODES.RATE_LIMITED ||
    err.code === INTEGRATION_ERROR_CODES.UPSTREAM_ERROR ||
    err.code === INTEGRATION_ERROR_CODES.NETWORK_ERROR
  );
}

/**
 * Strips title and content fields whenever accessStatus is not 'available' (NFR-034).
 */
export function redactNonAvailableArtifact<
  T extends {
    accessStatus: AccessStatus;
    title?: string;
    ownerAccountId?: string;
    content?: string;
    excerpt?: string;
    body?: string;
  },
>(artifact: T): T {
  if (artifact.accessStatus === 'available') {
    return artifact;
  }

  const sanitized = { ...artifact };
  delete sanitized.title;
  delete sanitized.ownerAccountId;
  delete sanitized.content;
  delete sanitized.excerpt;
  delete sanitized.body;
  return sanitized;
}

export interface ReadabilityClassifier {
  probe(input: ReadabilityProbeInput): Promise<ReadabilityProbeResult>;
}

/**
 * Classifies artifact readability using a two-step probe:
 * 1. Read as the current user (`user` context).
 * 2. On 401/403/404, run a metadata-only probe as `app` to distinguish `restricted` from `missing`
 *    (or `unknown` / `unavailable` if the app probe cannot verify).
 *
 * Non-available artifacts never expose title or content (NFR-034).
 */
export function createReadabilityClassifier(
  deps: ReadabilityClassifierDeps,
): ReadabilityClassifier {
  const now = deps.now ?? (() => new Date().toISOString());

  async function runMetadataProbe(
    artifactType: ArtifactType,
    artifactRef: string,
    correlationId: string,
  ): Promise<{ exists: boolean } | { status: 'unknown' | 'unavailable'; reason: string }> {
    try {
      if (isJiraBackedArtifact(artifactType)) {
        await deps.jira.getIssueMetadataProbe({ correlationId }, artifactRef);
        return { exists: true };
      }
      if (artifactType === 'confluence_page') {
        const pageId = extractConfluencePageId(artifactRef);
        await deps.confluence.getPageMetadataProbe({ correlationId }, pageId);
        return { exists: true };
      }
      return { status: 'unknown', reason: 'Unsupported artifact type for metadata probe.' };
    } catch (err) {
      if (err instanceof IntegrationError && err.code === INTEGRATION_ERROR_CODES.NOT_FOUND) {
        return { exists: false };
      }
      if (
        err instanceof IntegrationError &&
        (err.code === INTEGRATION_ERROR_CODES.FORBIDDEN ||
          err.code === INTEGRATION_ERROR_CODES.UNAUTHORIZED)
      ) {
        return {
          status: 'unknown',
          reason: 'App metadata probe lacked permission to verify artifact existence.',
        };
      }
      if (isTransientAvailabilityError(err)) {
        return {
          status: 'unavailable',
          reason: 'Upstream service unavailable during app metadata probe.',
        };
      }
      return {
        status: 'unknown',
        reason: 'Unable to verify artifact existence during app metadata probe.',
      };
    }
  }

  return {
    async probe(input): Promise<ReadabilityProbeResult> {
      const checkedAt = now();
      const source: AccessStatusSource = input.source ?? 'scan';
      const base = {
        artifactType: input.artifactType,
        artifactRef: input.artifactRef,
        relationships: input.relationships,
        accessStatusCheckedAt: checkedAt,
        accessStatusSource: source,
      };

      function buildNonAvailableResult(
        accessStatus: Exclude<AccessStatus, 'available'>,
        accessStatusContext: AccessStatusContext,
        reason: string,
      ): ReadabilityProbeResult {
        return redactNonAvailableArtifact<ReadabilityProbeResult>({
          ...base,
          accessStatus,
          accessStatusContext,
          reason,
        });
      }

      if (input.artifactType === 'external_link') {
        return buildNonAvailableResult(
          'unverified',
          'user',
          'External links are unverified until checked by an authorized verifier.',
        );
      }

      if (!isJiraBackedArtifact(input.artifactType) && input.artifactType !== 'confluence_page') {
        return buildNonAvailableResult(
          'unknown',
          'user',
          'Unknown artifact type cannot be probed.',
        );
      }

      // Step 1: Probe as the current user (NFR-017). Never silently fall back to app.
      try {
        if (isJiraBackedArtifact(input.artifactType)) {
          const issue = await deps.jira.getIssue(
            { correlationId: input.correlationId, authContext: 'user' },
            input.artifactRef,
          );
          return {
            ...base,
            accessStatus: 'available',
            accessStatusContext: 'user',
            reason: 'Artifact is readable by the current user.',
            title: issue.title,
            ...(issue.assigneeAccountId ? { ownerAccountId: issue.assigneeAccountId } : {}),
          };
        }

        const pageId = extractConfluencePageId(input.artifactRef);
        const page = await deps.confluence.getPage(
          { correlationId: input.correlationId, authContext: 'user' },
          pageId,
          { includeBody: input.includeContent },
        );
        return {
          ...base,
          accessStatus: 'available',
          accessStatusContext: 'user',
          reason: 'Artifact is readable by the current user.',
          title: page.title,
          ...(page.version.authorId ? { ownerAccountId: page.version.authorId } : {}),
          ...(page.bodyStorage !== undefined ? { content: page.bodyStorage } : {}),
        };
      } catch (err) {
        if (isTransientAvailabilityError(err)) {
          return buildNonAvailableResult(
            'unavailable',
            'user',
            'Upstream service unavailable while checking user readability.',
          );
        }

        if (!isPermissionOrNotFoundError(err)) {
          return buildNonAvailableResult(
            'unknown',
            'user',
            'Unexpected integration error while checking user readability.',
          );
        }

        // Step 2: Metadata-only app probe to separate `restricted` from `missing`.
        const probeOutcome = await runMetadataProbe(
          input.artifactType,
          input.artifactRef,
          input.correlationId,
        );

        if ('exists' in probeOutcome) {
          if (probeOutcome.exists) {
            return buildNonAvailableResult(
              'restricted',
              'user',
              'Artifact exists (confirmed via metadata-only app probe) but current user lacks access.',
            );
          }

          return buildNonAvailableResult(
            'missing',
            'app',
            'Artifact not found by user read or metadata-only app probe.',
          );
        }

        return buildNonAvailableResult(probeOutcome.status, 'app', probeOutcome.reason);
      }
    },
  };
}
