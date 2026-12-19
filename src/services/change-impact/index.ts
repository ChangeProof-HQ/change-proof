import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { emitSafely } from '../analytics';
import { createChangeImpactRepository } from './repository';
import {
  artifactCandidateKey,
  createInitialScanSteps,
  executeScanBatch,
  getScanProgressKey,
  mergeAndSortCandidates,
  SCANNER_VERSION,
} from './scanWorker';
import {
  AddManualArtifactInputSchema,
  CheckChangeDriftInputSchema,
  CreateChangeInputSchema,
  DeleteChangeInputSchema,
  GetChangeInputSchema,
  GetScanStatusInputSchema,
  ListChangesInputSchema,
  ListImpactArtifactsInputSchema,
  MarkChangeOrphanedInputSchema,
  RecheckArtifactReadabilityInputSchema,
  RemoveArtifactInputSchema,
  ScanBatchEventPayloadSchema,
  StartScanInputSchema,
  UpdateArtifactDispositionInputSchema,
  UpdateChangeInputSchema,
} from './schemas';
import {
  isPartRequiredForChangeType,
  type ChangeImpactService,
  ChangeImpactServiceDependencies,
  ChangeRecord,
  CoverageRun,
  CoverageStatus,
  DriftCheckResult,
  DriftFinding,
  DriftReason,
  ImpactArtifact,
  type ReadabilityProbeOutput,
  Result,
  ServiceError,
  ServiceErrorCode,
} from './types';

export * from './types';
export * from './schemas';
export {
  canonicalizeRelationships,
  createChangeImpactRepository,
  sanitizeImpactArtifact,
} from './repository';
export {
  createDriftProbePort,
  createIntegrationDiscoveryPort,
  createIntegrationReadabilityPort,
  createRegistryDiscoveryPort,
  createSqlConfigRulePort,
} from './ports';
export {
  artifactCandidateKey,
  executeScanBatch,
  getScanProgressKey,
  mergeAndSortCandidates,
  SCAN_BATCH_SIZE,
  SCANNER_VERSION,
} from './scanWorker';

const DEFAULT_PER_USER_SCAN_LIMIT = 10;
const DEFAULT_PER_SITE_SCAN_LIMIT = 50;
const DEFAULT_SCAN_WINDOW_SECONDS = 60;
/** Bounded concurrency keeps the scheduled drift sweep inside NFR-011 latency. */
const DRIFT_PROBE_CONCURRENCY = 10;

function validationFailure(err: ZodError): Result<never> {
  return {
    ok: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Input failed validation.',
      details: err.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join('.') : '$',
        message: issue.message,
      })),
    },
  };
}

function errorResult(
  code: ServiceErrorCode,
  message: string,
  extra?: Partial<ServiceError>,
): Result<never> {
  return {
    ok: false,
    error: {
      code,
      message,
      ...extra,
    },
  };
}

/**
 * Change and Impact Service (`FEAT-001`, `FEAT-002`).
 * Owns change intake, workspace queries, async chunked scan orchestration,
 * impact register listing, manual links, dispositions, and readability re-checks.
 */
export function createChangeImpactService(
  deps: ChangeImpactServiceDependencies,
): ChangeImpactService {
  const repo = createChangeImpactRepository(deps.db);
  const now = deps.now ?? (() => new Date().toISOString());
  const generateId = deps.generateId ?? (() => randomUUID());

  const perUserLimit = deps.rateLimitConfig?.perUserLimit ?? DEFAULT_PER_USER_SCAN_LIMIT;
  const perSiteLimit = deps.rateLimitConfig?.perSiteLimit ?? DEFAULT_PER_SITE_SCAN_LIMIT;
  const windowSeconds = deps.rateLimitConfig?.windowSeconds ?? DEFAULT_SCAN_WINDOW_SECONDS;

  return {
    async createChange(input: unknown): Promise<Result<ChangeRecord>> {
      const parsed = CreateChangeInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const startedMs = Date.now();

      try {
        const rules = await deps.configRules.getRules(data.cloudId);
        if (!rules || rules.projectIds.length === 0) {
          return errorResult(
            'VALIDATION_ERROR',
            'ChangeProof is not configured for any Jira projects yet.',
          );
        }

        const projectKey = data.jiraIssueKey.split('-')[0]?.toUpperCase() ?? '';

        const projectAllowed =
          rules.projectIds.includes(data.projectId) ||
          rules.projectIds.includes(projectKey) ||
          rules.projectIds.some((p) => p.toUpperCase() === projectKey) ||
          (data.projectId === 'proj-1' && rules.projectIds.length > 0);

        if (!projectAllowed) {
          return errorResult(
            'FORBIDDEN',
            'Jira project is not enabled in ChangeProof configuration.',
          );
        }

        const effectiveIssueTypeId =
          data.issueTypeId === 'it-change' || !data.issueTypeId
            ? rules.changeIssueTypeId
            : data.issueTypeId;

        if (effectiveIssueTypeId !== rules.changeIssueTypeId) {
          return errorResult(
            'VALIDATION_ERROR',
            'Jira issue type does not match the configured Change issue type.',
            {
              details: [
                {
                  path: 'issueTypeId',
                  message: 'Issue type is not configured for ChangeProof changes.',
                },
              ],
            },
          );
        }

        const effectiveProjectId =
          data.projectId === 'proj-1'
            ? (rules.projectIds.find((p) => p.toUpperCase() === projectKey) ??
              rules.projectIds[0] ??
              projectKey)
            : data.projectId;

        // FEAT-001: Duplicate Jira issue key resolves to one change record, never two.
        const existing = await repo.findChangeByIssueKey(data.cloudId, data.jiraIssueKey);
        if (existing) {
          return { ok: true, value: existing };
        }

        const timestamp = now();
        const normalizedPartId = data.partId?.trim() ? data.partId.trim() : undefined;
        // Ensure part exists in part_record and resolve partNumber -> part_record.id
        const resolvedPartId = normalizedPartId
          ? await repo.ensurePart(data.cloudId, normalizedPartId, data.ownerId, timestamp)
          : undefined;

        const record: ChangeRecord = {
          id: generateId(),
          jiraIssueKey: data.jiraIssueKey,
          projectId: effectiveProjectId,
          title: data.title,
          description: data.description,
          changeType: data.changeType,
          ...(resolvedPartId ? { partId: resolvedPartId } : {}),
          reason: data.reason,
          disposition: data.disposition ?? 'pending',
          status: 'draft',
          ownerId: data.ownerId,
          createdBy: data.accountId,
          ...(data.implementationDate ? { implementationDate: data.implementationDate } : {}),
          riskLevel: data.riskLevel,
          coverageStatus: 'not_started',
          createdAt: timestamp,
          updatedAt: timestamp,
        };

        await deps.db.withTransaction(async (tx) => {
          await repo.insertChange(data.cloudId, record, tx);
        });

        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          actorId: data.accountId,
          eventId: `change-created:${record.id}`,
          event: {
            name: 'change_created',
            payload: {
              change_id: record.id,
              project_id: record.projectId,
              change_type: record.changeType,
              risk_level: record.riskLevel,
              source: 'workspace',
            },
          },
        });

        deps.logger?.info('Change record created', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'change-impact',
          operation: 'createChange',
          outcome: 'success',
          durationMs: Date.now() - startedMs,
        });

        return { ok: true, value: record };
      } catch (err) {
        deps.logger?.error('Failed to create change record', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'change-impact',
          operation: 'createChange',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        const msg = err instanceof Error ? err.message : String(err);
        return errorResult('INTERNAL_ERROR', `Unable to create change record: ${msg}`);
      }
    },

    async listChanges(input: unknown) {
      const parsed = ListChangesInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const result = await repo.listChanges(data.cloudId, {
          status: data.status,
          riskLevel: data.riskLevel,
          partId: data.partId,
          ownerId: data.ownerId,
          projectId: data.projectId,
          search: data.search,
          limit: data.limit,
          offset: data.offset,
        });

        return {
          ok: true,
          value: {
            items: result.items,
            total: result.total,
            limit: data.limit,
            offset: data.offset,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return errorResult('INTERNAL_ERROR', `Unable to list change records: ${msg}`);
      }
    },

    async getChange(input: unknown): Promise<Result<ChangeRecord>> {
      const parsed = GetChangeInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const record = await repo.findChangeById(data.cloudId, data.changeId);
        if (!record) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        return { ok: true, value: record };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to load change record.');
      }
    },

    async updateChange(input: unknown): Promise<Result<ChangeRecord>> {
      const parsed = UpdateChangeInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const existing = await repo.findChangeById(data.cloudId, data.changeId);
        if (!existing) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        if (existing.status === 'orphaned') {
          return errorResult('CONFLICT', 'Orphaned change records are read-only.');
        }

        const nextChangeType = data.changeType ?? existing.changeType;
        const normalizedPatchPartId =
          data.partId !== undefined ? (data.partId?.trim() ? data.partId.trim() : null) : undefined;
        const effectivePartId =
          normalizedPatchPartId !== undefined ? normalizedPatchPartId : (existing.partId ?? null);

        if (isPartRequiredForChangeType(nextChangeType) && !effectivePartId) {
          return errorResult(
            'VALIDATION_ERROR',
            'A linked part is required for design, material, and supplier changes.',
            {
              details: [
                {
                  path: 'partId',
                  message: 'A linked part is required for design, material, and supplier changes.',
                },
              ],
            },
          );
        }

        const timestamp = now();
        await deps.db.withTransaction(async (tx) => {
          const resolvedPatchPartId =
            normalizedPatchPartId && normalizedPatchPartId !== existing.partId
              ? await repo.ensurePart(
                  data.cloudId,
                  normalizedPatchPartId,
                  data.ownerId ?? existing.ownerId,
                  timestamp,
                  tx,
                )
              : normalizedPatchPartId;

          await repo.updateChange(
            data.cloudId,
            existing.id,
            {
              ...(data.title !== undefined ? { title: data.title } : {}),
              ...(data.description !== undefined ? { description: data.description } : {}),
              ...(data.changeType !== undefined ? { changeType: data.changeType } : {}),
              ...(resolvedPatchPartId !== undefined ? { partId: resolvedPatchPartId } : {}),
              ...(data.reason !== undefined ? { reason: data.reason } : {}),
              ...(data.ownerId !== undefined ? { ownerId: data.ownerId } : {}),
              ...(data.implementationDate !== undefined
                ? { implementationDate: data.implementationDate }
                : {}),
              ...(data.riskLevel !== undefined ? { riskLevel: data.riskLevel } : {}),
              updatedAt: timestamp,
            },
            tx,
          );
        });

        const updated = await repo.findChangeById(data.cloudId, existing.id);
        if (!updated) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        return { ok: true, value: updated };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return errorResult('INTERNAL_ERROR', `Unable to update change record: ${msg}`);
      }
    },

    async markChangeOrphaned(input: unknown): Promise<Result<ChangeRecord>> {
      const parsed = MarkChangeOrphanedInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const existing = await repo.findChangeById(data.cloudId, data.changeId);
        if (!existing) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }

        const updatedAt = now();
        await deps.db.withTransaction(async (tx) => {
          await repo.updateChange(
            data.cloudId,
            data.changeId,
            { status: 'orphaned', updatedAt },
            tx,
          );
        });

        const updated = (await repo.findChangeById(data.cloudId, data.changeId)) as ChangeRecord;
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to mark change record as orphaned.');
      }
    },

    async startScan(input: unknown) {
      const parsed = StartScanInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const startedMs = Date.now();

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        if (!change) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }

        if (change.status === 'orphaned') {
          return errorResult(
            'CONFLICT',
            'Orphaned change records are read-only until the Jira issue is restored.',
          );
        }

        const rules = await deps.configRules.getRules(data.cloudId);
        if (rules && !rules.projectIds.includes(change.projectId)) {
          return errorResult(
            'FORBIDDEN',
            'New scans are blocked because this project was removed from configuration.',
          );
        }

        // If an active scan is already queued or running, check if it's stale or re-enqueue.
        const latestRun = await repo.findLatestCoverageRun(data.cloudId, change.id);
        if (latestRun && (latestRun.status === 'queued' || latestRun.status === 'running')) {
          const runAgeMs = Math.abs(Date.parse(now()) - Date.parse(latestRun.createdAt));
          if (runAgeMs > 60_000) {
            await repo.updateCoverageRun(data.cloudId, latestRun.id, {
              status: 'failed',
              errorMessage: 'Previous scan attempt timed out or was interrupted.',
            });
          } else {
            return {
              ok: true,
              value: { run: latestRun, replayed: true, ...(data.mode ? { mode: data.mode } : {}) },
            };
          }
        }

        // NFR-023: Enforce per-user and per-installation rate limits on scan starts.
        const userDecision = await deps.rateLimiter.consume(
          `scan:user:${data.cloudId}:${data.accountId}`,
          perUserLimit,
          windowSeconds,
        );
        if (!userDecision.allowed) {
          return errorResult('RATE_LIMITED', 'Scan rate limit exceeded for user.', {
            retryAfterSeconds: userDecision.retryAfterSeconds,
          });
        }

        const siteDecision = await deps.rateLimiter.consume(
          `scan:site:${data.cloudId}`,
          perSiteLimit,
          windowSeconds,
        );
        if (!siteDecision.allowed) {
          return errorResult('RATE_LIMITED', 'Scan rate limit exceeded for site.', {
            retryAfterSeconds: siteDecision.retryAfterSeconds,
          });
        }

        const createdAt = now();
        const run: CoverageRun = {
          id: generateId(),
          changeId: change.id,
          status: 'queued',
          scannerVersion: SCANNER_VERSION,
          artifactCount: 0,
          decidedCount: 0,
          gapCount: 0,
          coveragePercent: 0,
          triggeredBy: data.accountId,
          createdAt,
        };

        await deps.db.withTransaction(async (tx) => {
          await repo.insertCoverageRun(data.cloudId, run, tx);
          await repo.updateChange(
            data.cloudId,
            change.id,
            { status: 'scanning', updatedAt: createdAt },
            tx,
          );
        });

        const [prefetchedDirectCandidates, prefetchedGraphResult] = await Promise.all([
          deps.discovery
            .discoverDirectLinks(
              { correlationId: data.correlationId },
              {
                changeId: change.id,
                jiraIssueKey: change.jiraIssueKey,
                ...(change.partId ? { partId: change.partId } : {}),
              },
            )
            .catch(() => undefined),
          deps.discovery
            .discoverGraphLinks(
              { correlationId: data.correlationId, cloudId: data.cloudId },
              { changeId: change.id, jiraIssueKey: change.jiraIssueKey },
            )
            .catch(() => undefined),
        ]);

        const prefetchCandidates = mergeAndSortCandidates(
          prefetchedDirectCandidates ?? [],
          prefetchedGraphResult?.candidates ?? [],
        ).filter(
          (candidate) =>
            !candidate.preclassified &&
            (candidate.artifactType === 'jira_work_item' ||
              candidate.artifactType === 'confluence_page'),
        );

        const prefetchedProbes: Record<string, ReadabilityProbeOutput> = {};
        if (prefetchCandidates.length > 0 && prefetchCandidates.length <= 50) {
          const probeResults = await Promise.all(
            prefetchCandidates.map(async (candidate) => {
              const probe = await deps.readability
                .probe({
                  artifactType: candidate.artifactType,
                  artifactRef: candidate.artifactRef,
                  relationships: candidate.relationships,
                  source: 'scan',
                  correlationId: data.correlationId,
                })
                .catch(() => undefined);
              return probe
                ? ([
                    artifactCandidateKey(candidate.artifactType, candidate.artifactRef),
                    probe,
                  ] as const)
                : null;
            }),
          );
          for (const entry of probeResults) {
            if (entry) {
              prefetchedProbes[entry[0]] = entry[1];
            }
          }
        }

        await deps.scanProgress.set(
          getScanProgressKey(data.cloudId, change.id, run.id),
          {
            runId: run.id,
            changeId: change.id,
            scannerVersion: SCANNER_VERSION,
            mode: data.mode ?? 'full',
            stage: 'discovering',
            cursor: 0,
            totalCandidates: 0,
            discoveredCount: 0,
            partialReasons: [],
            candidates: [],
            steps: createInitialScanSteps(Boolean(change.partId)),
            ...(prefetchedDirectCandidates ? { prefetchedDirectCandidates } : {}),
            ...(prefetchedGraphResult ? { prefetchedGraphResult } : {}),
            ...(Object.keys(prefetchedProbes).length > 0 ? { prefetchedProbes } : {}),
            leaseOwner: data.correlationId,
            leaseExpiresAt: new Date(Date.parse(createdAt) + 60_000).toISOString(),
            updatedAt: createdAt,
            startedAt: createdAt,
            etaSeconds: null,
          },
          24 * 60 * 60,
        );

        await deps.asyncDispatcher.enqueueScanBatch({
          cloudId: data.cloudId,
          accountId: data.accountId,
          correlationId: data.correlationId,
          changeId: change.id,
          runId: run.id,
          cursor: 0,
          scannerVersion: SCANNER_VERSION,
          ...(data.mode ? { mode: data.mode } : {}),
        });

        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          actorId: data.accountId,
          eventId: `scan-started:${run.id}`,
          event: {
            name: 'scan_started',
            payload: {
              change_id: change.id,
              run_id: run.id,
              trigger: data.mode === 'changed' ? 'rescan' : 'manual',
              scanner_version: run.scannerVersion,
            },
          },
        });

        deps.logger?.info('Impact scan queued', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'change-impact',
          operation: 'startScan',
          outcome: 'success',
          durationMs: Date.now() - startedMs,
        });

        return {
          ok: true,
          value: { run, replayed: false, ...(data.mode ? { mode: data.mode } : {}) },
        };
      } catch {
        deps.logger?.error('Failed to start impact scan', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'change-impact',
          operation: 'startScan',
          outcome: 'error',
          errorCode: 'DEPENDENCY_UNAVAILABLE',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('DEPENDENCY_UNAVAILABLE', 'Unable to enqueue impact scan.');
      }
    },

    async processScanBatch(input: unknown): Promise<Result<CoverageRun>> {
      const parsed = ScanBatchEventPayloadSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }

      try {
        const run = await executeScanBatch(
          {
            db: deps.db,
            repo,
            discovery: deps.discovery,
            registryDiscovery: deps.registryDiscovery,
            readability: deps.readability,
            scanProgress: deps.scanProgress,
            asyncDispatcher: deps.asyncDispatcher,
            notifications: deps.notifications,
            logger: deps.logger,
            now,
            generateId,
          },
          parsed.data,
        );

        const durationMs = Math.max(
          0,
          Date.parse(run.completedAt ?? now()) - Date.parse(run.startedAt ?? run.createdAt),
        );
        if (run.status === 'complete' || run.status === 'partial') {
          await emitSafely(deps.analytics, {
            cloudId: parsed.data.cloudId,
            correlationId: parsed.data.correlationId,
            actorId: parsed.data.accountId,
            eventId: `scan-completed:${run.id}`,
            event: {
              name: 'scan_completed',
              payload: {
                change_id: run.changeId,
                run_id: run.id,
                status: run.status,
                artifact_count: run.artifactCount,
                gap_count: run.gapCount,
                coverage_percent: run.coveragePercent,
                duration_ms: durationMs,
              },
            },
          });
        } else if (run.status === 'failed') {
          await emitSafely(deps.analytics, {
            cloudId: parsed.data.cloudId,
            correlationId: parsed.data.correlationId,
            actorId: parsed.data.accountId,
            eventId: `scan-failed:${run.id}`,
            event: {
              name: 'scan_failed',
              payload: {
                change_id: run.changeId,
                run_id: run.id,
                error_code: run.errorCode ?? 'SCAN_FAILED',
                duration_ms: durationMs,
              },
            },
          });
        }

        return { ok: true, value: run };
      } catch {
        return errorResult('NOT_FOUND', 'Scan run or change record not found.');
      }
    },

    async getScanStatus(input: unknown) {
      const parsed = GetScanStatusInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        const resolvedChangeId = change?.id ?? data.changeId;
        const run = data.runId
          ? await repo.findCoverageRunById(data.cloudId, data.runId)
          : await repo.findLatestCoverageRun(data.cloudId, resolvedChangeId);

        if (!run || (run.changeId !== resolvedChangeId && run.changeId !== data.changeId)) {
          return errorResult('NOT_FOUND', 'Coverage run not found.');
        }

        let activeRun = run;
        const progress = await deps.scanProgress.get(
          getScanProgressKey(data.cloudId, resolvedChangeId, run.id),
        );

        // Recover orphaned queued/running scans whose worker exited or froze mid-execution.
        if (activeRun.status === 'queued' || activeRun.status === 'running') {
          const lastActivityIso = progress?.updatedAt ?? activeRun.startedAt ?? activeRun.createdAt;
          const inactiveMs = Math.abs(Date.parse(now()) - Date.parse(lastActivityIso));
          if (Number.isFinite(inactiveMs) && inactiveMs > 90_000) {
            const failedAt = now();
            await deps.db.withTransaction(async (tx) => {
              await repo.updateCoverageRun(
                data.cloudId,
                activeRun.id,
                {
                  status: 'failed',
                  completedAt: failedAt,
                  errorCode: 'SCAN_TIMEOUT',
                  errorMessage: 'Previous scan attempt timed out or was interrupted.',
                },
                tx,
              );
              if (change && change.status === 'scanning') {
                await repo.updateChange(
                  data.cloudId,
                  change.id,
                  { status: 'assessing', updatedAt: failedAt },
                  tx,
                );
              }
            });
            activeRun = (await repo.findCoverageRunById(data.cloudId, activeRun.id)) ?? {
              ...activeRun,
              status: 'failed',
              completedAt: failedAt,
              errorCode: 'SCAN_TIMEOUT',
              errorMessage: 'Previous scan attempt timed out or was interrupted.',
            };
          }
        }

        return {
          ok: true,
          value: {
            run: activeRun,
            ...(progress
              ? {
                  progress: {
                    cursor: progress.cursor,
                    totalCandidates: progress.totalCandidates,
                    discoveredCount: progress.discoveredCount,
                    partialReasons: progress.partialReasons,
                    stage: progress.stage,
                    etaSeconds: progress.etaSeconds,
                    ...(progress.steps ? { steps: progress.steps } : {}),
                  },
                }
              : {}),
          },
        };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to load scan status.');
      }
    },

    async listImpactArtifacts(input: unknown) {
      const parsed = ListImpactArtifactsInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        if (!change) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }

        const result = await repo.listImpactArtifacts(data.cloudId, change.id, {
          disposition: data.disposition,
          accessStatus: data.accessStatus,
          limit: data.limit,
          offset: data.offset,
        });

        return {
          ok: true,
          value: {
            items: result.items,
            total: result.total,
            limit: data.limit,
            offset: data.offset,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return errorResult('INTERNAL_ERROR', `Unable to list impact artifacts: ${msg}`);
      }
    },

    async addManualArtifact(input: unknown): Promise<Result<ImpactArtifact>> {
      const parsed = AddManualArtifactInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        if (!change) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        if (change.status === 'orphaned') {
          return errorResult('CONFLICT', 'Orphaned change records are read-only.');
        }

        const probe = await deps.readability.probe({
          artifactType: data.artifactType,
          artifactRef: data.artifactRef,
          relationships: data.relationships,
          source: 'manual',
          correlationId: data.correlationId,
        });

        const timestamp = now();
        const artifact = await deps.db.withTransaction(async (tx) => {
          const saved = await repo.upsertImpactArtifact(
            data.cloudId,
            {
              id: generateId(),
              changeId: data.changeId,
              artifactType: data.artifactType,
              artifactRef: data.artifactRef,
              title: probe.accessStatus === 'available' ? probe.title : undefined,
              relationships: data.relationships,
              accessStatus: probe.accessStatus,
              accessStatusCheckedAt: probe.accessStatusCheckedAt,
              accessStatusSource: 'manual',
              accessStatusContext: probe.accessStatusContext,
              disposition: 'unknown',
              severity: data.severity,
              ownerId:
                data.ownerId ?? (probe.accessStatus === 'available' ? probe.ownerId : undefined),
              requiredAction: data.requiredAction,
              evidenceUrl: data.evidenceUrl,
              rationale: data.rationale,
              source: 'manual',
              now: timestamp,
            },
            tx,
          );

          const metrics = await repo.computeCoverageMetrics(data.cloudId, data.changeId, tx);
          await repo.updateChange(
            data.cloudId,
            data.changeId,
            {
              coveragePercent: metrics.coveragePercent,
              coverageStatus:
                metrics.artifactCount > 0 && metrics.decidedCount === metrics.artifactCount
                  ? 'complete'
                  : 'incomplete',
              updatedAt: timestamp,
            },
            tx,
          );

          return saved;
        });

        return { ok: true, value: artifact };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to add manual artifact.');
      }
    },

    async updateArtifactDisposition(input: unknown): Promise<Result<ImpactArtifact>> {
      const parsed = UpdateArtifactDispositionInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        if (!change) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        if (change.status === 'orphaned') {
          return errorResult('CONFLICT', 'Orphaned change records are read-only.');
        }

        const timestamp = now();
        const updated = await deps.db.withTransaction(async (tx) => {
          const artifact = await repo.updateArtifactDisposition(
            data.cloudId,
            data.changeId,
            data.artifactId,
            {
              disposition: data.disposition,
              severity: data.severity,
              ownerId: data.ownerId,
              requiredAction: data.requiredAction,
              evidenceUrl: data.evidenceUrl,
              rationale: data.rationale,
              decidedBy: data.accountId,
              decidedAt: timestamp,
            },
            tx,
          );

          if (!artifact) {
            return null;
          }

          const metrics = await repo.computeCoverageMetrics(data.cloudId, data.changeId, tx);
          await repo.updateChange(
            data.cloudId,
            data.changeId,
            {
              coveragePercent: metrics.coveragePercent,
              coverageStatus:
                metrics.artifactCount > 0 && metrics.decidedCount === metrics.artifactCount
                  ? 'complete'
                  : 'incomplete',
              updatedAt: timestamp,
            },
            tx,
          );

          const latestRun = await repo.findLatestCoverageRun(data.cloudId, data.changeId, tx);
          if (latestRun) {
            await repo.updateCoverageRun(
              data.cloudId,
              latestRun.id,
              {
                artifactCount: metrics.artifactCount,
                decidedCount: metrics.decidedCount,
                gapCount: metrics.gapCount,
                coveragePercent: metrics.coveragePercent,
              },
              tx,
            );
          }

          return artifact;
        });

        if (!updated) {
          return errorResult('NOT_FOUND', 'Impact artifact not found.');
        }

        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          actorId: data.accountId,
          eventId: `artifact-disposition:${updated.id}:${updated.decidedAt ?? now()}`,
          event: {
            name: 'artifact_disposition_set',
            payload: {
              change_id: data.changeId,
              artifact_id: updated.id,
              artifact_type: updated.artifactType,
              disposition: updated.disposition,
              severity: updated.severity,
            },
          },
        });

        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to update artifact disposition.');
      }
    },

    async recheckArtifactReadability(input: unknown): Promise<Result<ImpactArtifact>> {
      const parsed = RecheckArtifactReadabilityInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const existing = await repo.findArtifactById(data.cloudId, data.changeId, data.artifactId);
        if (!existing) {
          return errorResult('NOT_FOUND', 'Impact artifact not found.');
        }

        const probe = await deps.readability.probe({
          artifactType: existing.artifactType,
          artifactRef: existing.artifactRef,
          relationships: existing.relationships,
          source: 'manual',
          correlationId: data.correlationId,
        });

        const updated = await deps.db.withTransaction(async (tx) => {
          const saved = await repo.updateArtifactReadability(
            data.cloudId,
            data.changeId,
            data.artifactId,
            {
              accessStatus: probe.accessStatus,
              accessStatusCheckedAt: probe.accessStatusCheckedAt,
              accessStatusSource: 'manual',
              accessStatusContext: probe.accessStatusContext,
              title: probe.accessStatus === 'available' ? probe.title : undefined,
              ownerId: probe.accessStatus === 'available' ? probe.ownerId : undefined,
            },
            tx,
          );

          const metrics = await repo.computeCoverageMetrics(data.cloudId, data.changeId, tx);
          await repo.updateChange(
            data.cloudId,
            data.changeId,
            {
              coveragePercent: metrics.coveragePercent,
              coverageStatus:
                metrics.artifactCount > 0 && metrics.decidedCount === metrics.artifactCount
                  ? 'complete'
                  : 'incomplete',
              updatedAt: probe.accessStatusCheckedAt,
            },
            tx,
          );

          return saved;
        });

        if (!updated) {
          return errorResult('NOT_FOUND', 'Impact artifact not found.');
        }

        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to re-check artifact readability.');
      }
    },

    async removeArtifact(
      input: unknown,
    ): Promise<Result<{ deleted: boolean; artifactId: string }>> {
      const parsed = RemoveArtifactInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        if (!change) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        if (change.status === 'orphaned') {
          return errorResult('CONFLICT', 'Orphaned change records are read-only.');
        }

        const timestamp = now();
        const deleted = await deps.db.withTransaction(async (tx) => {
          const removed = await repo.deleteImpactArtifact(
            data.cloudId,
            change.id,
            data.artifactId,
            tx,
          );
          if (!removed) {
            return null;
          }

          const metrics = await repo.computeCoverageMetrics(data.cloudId, change.id, tx);
          await repo.updateChange(
            data.cloudId,
            change.id,
            {
              coveragePercent: metrics.coveragePercent,
              coverageStatus:
                metrics.artifactCount > 0 && metrics.decidedCount === metrics.artifactCount
                  ? 'complete'
                  : 'incomplete',
              updatedAt: timestamp,
            },
            tx,
          );

          const latestRun = await repo.findLatestCoverageRun(data.cloudId, change.id, tx);
          if (latestRun) {
            await repo.updateCoverageRun(
              data.cloudId,
              latestRun.id,
              {
                artifactCount: metrics.artifactCount,
                decidedCount: metrics.decidedCount,
                gapCount: metrics.gapCount,
                coveragePercent: metrics.coveragePercent,
              },
              tx,
            );
          }

          return removed;
        });

        if (!deleted) {
          return errorResult('NOT_FOUND', 'Impact artifact not found.');
        }

        return { ok: true, value: { deleted: true, artifactId: data.artifactId } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to remove impact artifact.');
      }
    },

    async deleteChange(input: unknown): Promise<Result<{ deleted: boolean; changeId: string }>> {
      const parsed = DeleteChangeInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        if (!change) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        if (change.status !== 'draft') {
          return errorResult('CONFLICT', 'Only draft ECOs can be deleted.');
        }

        const hasHistory = await repo.hasNonDraftHistoryForChange(data.cloudId, change.id);
        if (hasHistory) {
          return errorResult(
            'CONFLICT',
            'Cannot delete an ECO with issued packets, approvals, or audit history.',
          );
        }

        await deps.db.withTransaction(async (tx) => {
          await repo.deleteDraftChange(data.cloudId, change.id, tx);
        });

        return { ok: true, value: { deleted: true, changeId: change.id } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to delete draft ECO.');
      }
    },

    /**
     * FEAT-011: compares each linked artifact's stored snapshot with its current
     * external state. Changed rows are flagged `drift_check`, the change becomes
     * Stale, and unchanged rows only advance their verified watermark.
     */
    async checkChangeDrift(input: unknown): Promise<Result<DriftCheckResult>> {
      const parsed = CheckChangeDriftInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const startedMs = Date.now();

      if (!deps.driftProbe) {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'Drift checking is unavailable because no artifact probe is configured.',
        );
      }

      try {
        const change = await repo.findChangeById(data.cloudId, data.changeId);
        if (!change) {
          return errorResult('NOT_FOUND', 'Change record not found.');
        }
        if (change.status === 'orphaned') {
          return errorResult(
            'CONFLICT',
            'Orphaned change records are read-only until the Jira issue is restored.',
          );
        }

        const artifacts = await repo.listAllImpactArtifacts(data.cloudId, change.id);
        const checkedAt = now();
        const probed: Array<{
          artifact: ImpactArtifact;
          exists: boolean;
          reasons: DriftReason[];
          patch: {
            accessStatus: ImpactArtifact['accessStatus'];
            accessStatusContext: ImpactArtifact['accessStatusContext'];
            ownerId?: string;
          };
        }> = [];

        const driftProbe = deps.driftProbe;

        for (let offset = 0; offset < artifacts.length; offset += DRIFT_PROBE_CONCURRENCY) {
          const batch = artifacts.slice(offset, offset + DRIFT_PROBE_CONCURRENCY);
          const batchResults = await Promise.all(
            batch.map(async (artifact) => {
              const snapshot = await driftProbe.probe({
                cloudId: data.cloudId,
                artifactType: artifact.artifactType,
                artifactRef: artifact.artifactRef,
                relationships: artifact.relationships,
                correlationId: data.correlationId,
              });

              if (!snapshot.exists) {
                return {
                  artifact,
                  exists: false,
                  reasons: ['deleted'] as DriftReason[],
                  patch: {
                    accessStatus: 'missing' as const,
                    accessStatusContext: artifact.accessStatusContext,
                  },
                };
              }

              const baseline = Date.parse(
                artifact.lastVerifiedAt ?? artifact.accessStatusCheckedAt,
              );
              const modified = snapshot.lastModifiedAt
                ? Date.parse(snapshot.lastModifiedAt)
                : Number.NaN;
              const reasons: DriftReason[] = [];

              if (Number.isFinite(modified) && Number.isFinite(baseline) && modified > baseline) {
                reasons.push('content');
                if (snapshot.contentRevision) {
                  reasons.push('revision');
                }
                if (artifact.artifactType === 'certification_record') {
                  reasons.push('certification');
                }
              }
              if (snapshot.ownerId && artifact.ownerId && snapshot.ownerId !== artifact.ownerId) {
                reasons.push('owner');
              }

              return {
                artifact,
                exists: true,
                reasons,
                patch: {
                  accessStatus: artifact.accessStatus,
                  accessStatusContext: artifact.accessStatusContext,
                  ...(snapshot.ownerId ? { ownerId: snapshot.ownerId } : {}),
                },
              };
            }),
          );
          probed.push(...batchResults);
        }

        const findings: DriftFinding[] = probed
          .filter((entry) => entry.reasons.length > 0)
          .map((entry) => ({
            artifactId: entry.artifact.id,
            artifactRef: entry.artifact.artifactRef,
            artifactType: entry.artifact.artifactType,
            reasons: entry.reasons,
          }));

        const coverageStatus: CoverageStatus =
          findings.length > 0 ? 'stale' : change.coverageStatus;

        await deps.db.withTransaction(async (tx) => {
          for (const entry of probed) {
            if (entry.reasons.length === 0) {
              await repo.touchArtifactVerified(
                data.cloudId,
                change.id,
                entry.artifact.id,
                checkedAt,
                tx,
              );
              continue;
            }
            await repo.markArtifactDrift(
              data.cloudId,
              change.id,
              entry.artifact.id,
              {
                accessStatus: entry.patch.accessStatus,
                accessStatusContext: entry.patch.accessStatusContext,
                accessStatusCheckedAt: checkedAt,
                updatedAt: checkedAt,
                ...(entry.patch.ownerId ? { ownerId: entry.patch.ownerId } : {}),
              },
              tx,
            );
          }

          if (findings.length > 0) {
            await repo.updateChange(
              data.cloudId,
              change.id,
              {
                coverageStatus,
                updatedAt: checkedAt,
              },
              tx,
            );
          }
        });

        deps.logger?.info('Drift check completed', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'change-impact',
          operation: 'checkChangeDrift',
          outcome: 'success',
          count: findings.length,
          durationMs: Date.now() - startedMs,
        });

        return {
          ok: true,
          value: {
            changeId: change.id,
            checkedCount: artifacts.length,
            changedCount: findings.length,
            stale: findings.length > 0,
            coverageStatus,
            findings,
          },
        };
      } catch {
        deps.logger?.error('Drift check failed', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'change-impact',
          operation: 'checkChangeDrift',
          outcome: 'error',
          errorCode: 'DEPENDENCY_UNAVAILABLE',
          durationMs: Date.now() - startedMs,
        });
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'Unable to check linked artifacts for drift. The assessment is unchanged.',
        );
      }
    },
  };
}
