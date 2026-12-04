import { canonicalizeRelationships, type ChangeImpactRepository } from './repository';
import type {
  AsyncScanDispatcherPort,
  ChangeDiscoveryPort,
  ChangeImpactNotificationPort,
  CoverageRun,
  DiscoveredCandidate,
  ReadabilityProbePort,
  RegistryDiscoveryPort,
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
        ...(candidate.preclassified ? { preclassified: candidate.preclassified } : {}),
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
    if (!existing.preclassified && candidate.preclassified) {
      existing.preclassified = candidate.preclassified;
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
  registryDiscovery?: RegistryDiscoveryPort;
  readability: ReadabilityProbePort;
  scanProgress: ScanProgressStorePort;
  asyncDispatcher: AsyncScanDispatcherPort;
  notifications?: ChangeImpactNotificationPort;
  logger?: ServiceLogger;
  now: () => string;
  generateId: () => string;
  batchSize?: number;
}

export function artifactCandidateKey(artifactType: string, artifactRef: string): string {
  return `${artifactType}\0${artifactRef}`;
}

/** Builds a run summary that names registry gaps without exposing record content. */
function buildCompletedSummary(
  artifactCount: number,
  progress: {
    registryFindings?: { missingSupplier: boolean; missingCertification: boolean };
  },
): string {
  const lines = [`Scan completed with ${artifactCount} artifacts.`];
  if (progress.registryFindings?.missingSupplier) {
    lines.push('Missing supplier: the linked part has no active supplier.');
  }
  if (progress.registryFindings?.missingCertification) {
    lines.push('Missing cert: no certification is on file for the linked part or its suppliers.');
  }
  return lines.join(' ');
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
      const existingArtifacts = await deps.repo.listAllImpactArtifacts(payload.cloudId, change.id);
      const existingByKey = new Map(
        existingArtifacts.map((artifact) => [
          artifactCandidateKey(artifact.artifactType, artifact.artifactRef),
          artifact,
        ]),
      );

      const [directCandidates, graphResult, registryResult] = await Promise.all([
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
        change.partId && deps.registryDiscovery
          ? deps.registryDiscovery.discoverForPart(
              { cloudId: payload.cloudId, correlationId: payload.correlationId },
              {
                changeId: change.id,
                partId: change.partId,
                ...(change.implementationDate
                  ? { implementationDate: change.implementationDate }
                  : {}),
              },
            )
          : Promise.resolve({
              candidates: [],
              missingSupplier: false,
              missingCertification: false,
            }),
      ]);

      const merged = mergeAndSortCandidates(
        [...directCandidates, ...registryResult.candidates],
        graphResult.candidates,
      );
      const discoveredKeys = merged.map((candidate) =>
        artifactCandidateKey(candidate.artifactType, candidate.artifactRef),
      );

      // FEAT-011 selective re-scan: probe only artifacts that are new, unreadable,
      // or were flagged by the drift check. Unchanged rows keep their disposition.
      const candidatesToProcess =
        payload.mode === 'changed'
          ? merged.filter((candidate) => {
              const existing = existingByKey.get(
                artifactCandidateKey(candidate.artifactType, candidate.artifactRef),
              );
              return (
                !existing ||
                existing.accessStatus !== 'available' ||
                existing.accessStatusSource === 'drift_check'
              );
            })
          : merged;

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
        mode: payload.mode ?? 'full',
        stage: candidatesToProcess.length === 0 ? 'computing' : 'probing',
        cursor: 0,
        totalCandidates: candidatesToProcess.length,
        discoveredCount: merged.length,
        partialReasons,
        candidates: candidatesToProcess,
        discoveredKeys,
        registryFindings: {
          missingSupplier: registryResult.missingSupplier,
          missingCertification: registryResult.missingCertification,
        },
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
    // Registry-backed candidates carry their authoritative snapshot instead.
    const probedBatch = await Promise.all(
      slice.map(async (candidate) => {
        if (candidate.preclassified) {
          return {
            candidate,
            probe: {
              accessStatus: candidate.preclassified.accessStatus,
              accessStatusCheckedAt: candidate.preclassified.accessStatusCheckedAt,
              accessStatusSource: 'scan' as const,
              accessStatusContext: candidate.preclassified.accessStatusContext,
              ...(candidate.preclassified.title !== undefined
                ? { title: candidate.preclassified.title }
                : {}),
              ...(candidate.preclassified.ownerId !== undefined
                ? { ownerId: candidate.preclassified.ownerId }
                : {}),
            },
          };
        }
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

      if (isFinished) {
        // FEAT-011: artifacts no longer discovered by a re-scan are retained with
        // accessStatus missing so they stay in the denominator and create a gap.
        const discovered = new Set(progress.discoveredKeys ?? []);
        const artifactRows = await deps.repo.listAllImpactArtifacts(payload.cloudId, change.id, tx);
        for (const artifact of artifactRows) {
          if (
            !discovered.has(artifactCandidateKey(artifact.artifactType, artifact.artifactRef)) &&
            artifact.accessStatus !== 'missing'
          ) {
            await deps.repo.markArtifactDrift(
              payload.cloudId,
              change.id,
              artifact.id,
              {
                accessStatus: 'missing',
                accessStatusContext: artifact.accessStatusContext,
                accessStatusCheckedAt: commitTime,
                updatedAt: commitTime,
              },
              tx,
            );
          }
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
                    : buildCompletedSummary(metrics.artifactCount, progress),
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

    // FEAT-012: notify at the moment the scan finishes, not on the next sweep.
    // A notification failure never invalidates the committed scan result.
    if (isFinished && deps.notifications) {
      try {
        await deps.notifications.scanCompleted({
          cloudId: payload.cloudId,
          correlationId: payload.correlationId,
          changeId: change.id,
          ownerId: change.ownerId,
        });
      } catch {
        // Delivery is retried by the notification service; the scan stays complete.
      }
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
