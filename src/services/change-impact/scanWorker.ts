import { canonicalizeRelationships, type ChangeImpactRepository } from './repository';
import type {
  AsyncScanDispatcherPort,
  ChangeDiscoveryPort,
  CoverageRun,
  DiscoveredCandidate,
  ReadabilityProbePort,
  ScanBatchEventPayload,
  ScanProgressStorePort,
  ServiceLogger,
  SqlDatabase,
} from './types';

export const SCAN_BATCH_SIZE = 100;
export const SCANNER_VERSION = '1.0.0';
const DEFAULT_LEASE_MS = 60_000;
const PROGRESS_TTL_SECONDS = 24 * 60 * 60;

export function getScanProgressKey(cloudId: string, changeId: string, runId: string): string {
  return `scan-progress:${cloudId}:${changeId}:${runId}`;
}

/**
 * Deduplicates discovered candidates by `(artifactType, artifactRef)`, merges
 * relationships in canonical order, and sorts deterministically (`FEAT-002`, `scan/`).
 */
export function mergeAndSortCandidates(
  directCandidates: readonly DiscoveredCandidate[],
  graphCandidates: readonly DiscoveredCandidate[],
): DiscoveredCandidate[] {
  const byKey = new Map<string, DiscoveredCandidate>();

  const absorb = (candidate: DiscoveredCandidate) => {
    const key = `${candidate.artifactType}\0${candidate.artifactRef}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        artifactType: candidate.artifactType,
        artifactRef: candidate.artifactRef,
        relationships: canonicalizeRelationships(candidate.relationships),
        source: candidate.source,
      });
      return;
    }

    existing.relationships = canonicalizeRelationships([
      ...existing.relationships,
      ...candidate.relationships,
    ]);
    // Prefer direct link_scan attribution over graph_scan when both discover the same artifact.
    if (existing.source !== 'link_scan' && candidate.source === 'link_scan') {
      existing.source = 'link_scan';
    }
  };

  for (const c of directCandidates) {
    absorb(c);
  }
  for (const c of graphCandidates) {
    absorb(c);
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const typeCmp = a.artifactType.localeCompare(b.artifactType);
    if (typeCmp !== 0) {
      return typeCmp;
    }
    return a.artifactRef.localeCompare(b.artifactRef);
  });
}

export interface ScanWorkerDeps {
  db: SqlDatabase;
  repo: ChangeImpactRepository;
  discovery: ChangeDiscoveryPort;
  readability: ReadabilityProbePort;
  scanProgress: ScanProgressStorePort;
  asyncDispatcher: AsyncScanDispatcherPort;
  logger?: ServiceLogger;
  now: () => string;
  generateId: () => string;
  batchSize?: number;
}

/**
 * Processes one chunk (`SCAN_BATCH_SIZE = 100`) of an impact scan asynchronously.
 * Persists artifacts + run counters in one transaction, advances KVS checkpoint
 * only after commit, and re-enqueues the next batch until complete (`NFR-003`, `NFR-034`).
 */
export async function executeScanBatch(
  deps: ScanWorkerDeps,
  payload: ScanBatchEventPayload,
): Promise<CoverageRun> {
  const batchSize = deps.batchSize ?? SCAN_BATCH_SIZE;
  const startedMs = Date.now();
  const progressKey = getScanProgressKey(payload.cloudId, payload.changeId, payload.runId);

  const change = await deps.repo.findChangeById(payload.cloudId, payload.changeId);
  const run = await deps.repo.findCoverageRunById(payload.cloudId, payload.runId);
  if (!change || !run) {
    throw new Error('Change record or coverage run not found for scan batch.');
  }

  if (run.status === 'complete' || run.status === 'partial' || run.status === 'failed') {
    return run;
  }

  try {
    let progress = await deps.scanProgress.get(progressKey);
    const nowIso = deps.now();

    if (!progress) {
      const [directCandidates, graphResult] = await Promise.all([
        deps.discovery.discoverDirectLinks(
          { correlationId: payload.correlationId },
          {
            changeId: change.id,
            jiraIssueKey: change.jiraIssueKey,
            partId: change.partId,
          },
        ),
        deps.discovery.discoverGraphLinks(
          { correlationId: payload.correlationId },
          {
            changeId: change.id,
            jiraIssueKey: change.jiraIssueKey,
          },
        ),
      ]);

      const merged = mergeAndSortCandidates(directCandidates, graphResult.candidates);
      const partialReasons: string[] = [];
      if (graphResult.partial) {
        if (graphResult.missingScopes.length > 0) {
          partialReasons.push(
            `Teamwork Graph missing scopes: ${graphResult.missingScopes.join(', ')}`,
          );
        } else {
          partialReasons.push(
            graphResult.errorReason ?? 'Teamwork Graph returned partial results.',
          );
        }
      }

      progress = {
        runId: run.id,
        changeId: change.id,
        scannerVersion: payload.scannerVersion,
        stage: merged.length === 0 ? 'computing' : 'probing',
        cursor: 0,
        totalCandidates: merged.length,
        discoveredCount: merged.length,
        partialReasons,
        candidates: merged,
        leaseOwner: payload.correlationId,
        leaseExpiresAt: new Date(Date.parse(nowIso) + DEFAULT_LEASE_MS).toISOString(),
        updatedAt: nowIso,
        startedAt: nowIso,
        etaSeconds: null,
      };

      await deps.scanProgress.set(progressKey, progress, PROGRESS_TTL_SECONDS);
    } else {
      // Acquire or reclaim lease before processing the next chunk.
      progress = {
        ...progress,
        leaseOwner: payload.correlationId,
        leaseExpiresAt: new Date(Date.parse(nowIso) + DEFAULT_LEASE_MS).toISOString(),
        updatedAt: nowIso,
      };
      await deps.scanProgress.set(progressKey, progress, PROGRESS_TTL_SECONDS);
    }

    const effectiveCursor = Math.max(progress.cursor, payload.cursor);
    const slice = progress.candidates.slice(effectiveCursor, effectiveCursor + batchSize);
    const nextCursor = Math.min(effectiveCursor + slice.length, progress.totalCandidates);

    // Calculate throughput-based ETA (FEAT-002, 02-change-workspace.md)
    const elapsedMs = Math.max(1, Date.now() - Date.parse(progress.startedAt ?? nowIso));
    const processedSoFar = nextCursor;
    const remaining = progress.totalCandidates - nextCursor;
    let etaSeconds: number | null = null;
    if (processedSoFar >= 2 && elapsedMs > 500 && remaining > 0) {
      const msPerCandidate = elapsedMs / processedSoFar;
      etaSeconds = Math.max(1, Math.round((remaining * msPerCandidate) / 1000));
    } else if (remaining === 0) {
      etaSeconds = 0;
    }

    // Run two-step readability probes for each candidate in the current batch.
    const probedBatch = await Promise.all(
      slice.map(async (candidate) => {
        const probe = await deps.readability.probe({
          artifactType: candidate.artifactType,
          artifactRef: candidate.artifactRef,
          relationships: candidate.relationships,
          source: 'scan',
          correlationId: payload.correlationId,
        });
        return { candidate, probe };
      }),
    );

    const commitTime = deps.now();
    const isFinished = nextCursor >= progress.totalCandidates;
    const finalStatus = progress.partialReasons.length > 0 ? 'partial' : 'complete';

    const updatedRun = await deps.db.withTransaction(async (tx) => {
      for (const { candidate, probe } of probedBatch) {
        await deps.repo.upsertImpactArtifact(
          payload.cloudId,
          {
            id: deps.generateId(),
            changeId: change.id,
            artifactType: candidate.artifactType,
            artifactRef: candidate.artifactRef,
            title: probe.accessStatus === 'available' ? probe.title : undefined,
            ownerId: probe.accessStatus === 'available' ? probe.ownerId : undefined,
            relationships: candidate.relationships,
            accessStatus: probe.accessStatus,
            accessStatusCheckedAt: probe.accessStatusCheckedAt,
            accessStatusSource: probe.accessStatusSource,
            accessStatusContext: probe.accessStatusContext,
            disposition: 'unknown',
            severity: 'medium',
            source: candidate.source,
            now: commitTime,
          },
          tx,
        );
        if (candidate.artifactType === 'confluence_page' && /^\d+$/.test(candidate.artifactRef)) {
          await deps.repo.deduplicateConfluenceUrlArtifacts(
            payload.cloudId,
            change.id,
            candidate.artifactRef,
            tx,
          );
        }
      }

      const metrics = await deps.repo.computeCoverageMetrics(payload.cloudId, change.id, tx);

      await deps.repo.updateCoverageRun(
        payload.cloudId,
        run.id,
        {
          status: isFinished ? finalStatus : 'running',
          startedAt: run.startedAt ?? nowIso,
          ...(isFinished ? { completedAt: commitTime } : {}),
          artifactCount: metrics.artifactCount,
          decidedCount: metrics.decidedCount,
          gapCount: metrics.gapCount,
          coveragePercent: metrics.coveragePercent,
          ...(isFinished
            ? {
                summary:
                  progress.partialReasons.length > 0
                    ? `Scan completed partially: ${progress.partialReasons.join('; ')}`
                    : `Scan completed with ${metrics.artifactCount} artifacts.`,
              }
            : {}),
        },
        tx,
      );

      if (isFinished) {
        await deps.repo.updateChange(
          payload.cloudId,
          change.id,
          {
            status: 'assessing',
            coveragePercent: metrics.coveragePercent,
            coverageStatus:
              metrics.artifactCount > 0 &&
              metrics.decidedCount === metrics.artifactCount &&
              finalStatus === 'complete'
                ? 'complete'
                : 'incomplete',
            lastScanAt: commitTime,
            updatedAt: commitTime,
          },
          tx,
        );
      }

      return (await deps.repo.findCoverageRunById(payload.cloudId, run.id, tx)) as CoverageRun;
    });

    // Advance KVS checkpoint strictly after SQL transaction commits.
    if (isFinished) {
      await deps.scanProgress.delete(progressKey);
    } else {
      await deps.scanProgress.set(
        progressKey,
        {
          ...progress,
          stage: 'probing',
          cursor: nextCursor,
          discoveredCount: progress.totalCandidates,
          etaSeconds,
          updatedAt: commitTime,
        },
        PROGRESS_TTL_SECONDS,
      );

      await deps.asyncDispatcher.enqueueScanBatch({
        cloudId: payload.cloudId,
        accountId: payload.accountId,
        correlationId: payload.correlationId,
        changeId: change.id,
        runId: run.id,
        cursor: nextCursor,
        scannerVersion: payload.scannerVersion,
      });
    }

    deps.logger?.info('Processed scan batch', {
      correlationId: payload.correlationId,
      cloudId: payload.cloudId,
      service: 'change-impact',
      operation: 'processScanBatch',
      outcome: 'success',
      count: slice.length,
      durationMs: Date.now() - startedMs,
    });

    return updatedRun;
  } catch {
    const failedAt = deps.now();
    await deps.db.withTransaction(async (tx) => {
      await deps.repo.updateCoverageRun(
        payload.cloudId,
        run.id,
        {
          status: 'failed',
          completedAt: failedAt,
          errorCode: 'SCAN_BATCH_FAILED',
          errorMessage: 'Impact scan failed while processing artifacts.',
        },
        tx,
      );
    });

    deps.logger?.error('Scan batch failed', {
      correlationId: payload.correlationId,
      cloudId: payload.cloudId,
      service: 'change-impact',
      operation: 'processScanBatch',
      outcome: 'error',
      errorCode: 'DEPENDENCY_UNAVAILABLE',
      durationMs: Date.now() - startedMs,
    });

    return (await deps.repo.findCoverageRunById(payload.cloudId, run.id)) as CoverageRun;
  }
}
