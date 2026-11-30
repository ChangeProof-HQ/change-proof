import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import type { ChangeImpactService } from '../change-impact';
import type { ConfigService } from '../config';
import { calculateCoverage, isArtifactCovered } from './coverage';
import { compareGapsCanonical, detectGaps, reconcileGaps } from './gaps';
import { createCoveragePacketRepository } from './repository';
import {
  CalculateCoverageInputSchema,
  GetCoverageSummaryInputSchema,
  ListCoverageGapsInputSchema,
  ResolveCoverageGapInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
import type {
  CertificationExpiryRecord,
  ChangeCoverageReadPort,
  CoverageConfigPort,
  CoverageGap,
  CoverageGapListResult,
  CoveragePacketService,
  CoveragePacketServiceDependencies,
  CoverageRun,
  CoverageSummary,
  ImpactArtifact,
  Result,
  ServiceError,
  ServiceErrorCode,
  ServiceLogFields,
  ServiceLogger,
} from './types';

export * from './types';
export * from './schemas';
export { calculateCoverage, isArtifactCovered } from './coverage';
export {
  compareArtifactsCanonical,
  compareGapsCanonical,
  compareStringsCanonical,
  detectGaps,
  gapIdentityKey,
  reconcileGaps,
} from './gaps';
export { createCoveragePacketRepository } from './repository';

const COVERAGE_CALCULATOR_VERSION = '1.0.0';
const ARTIFACT_PAGE_SIZE = 200;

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

function logSafely(
  logger: ServiceLogger | undefined,
  level: 'info' | 'warn' | 'error',
  message: string,
  fields: ServiceLogFields,
): void {
  if (!logger) {
    return;
  }
  const parsed = ServiceLogFieldsSchema.safeParse(fields);
  if (parsed.success) {
    logger[level](message, parsed.data);
  }
}

/**
 * Adapter reading `ChangeRecord`, `ImpactArtifact[]`, and `CoverageRun` strictly through
 * the exported `ChangeImpactService` interface (never reaching into its repository).
 */
export function createChangeImpactReadPort(
  changeImpactService: ChangeImpactService,
): ChangeCoverageReadPort {
  return {
    async getChange({ cloudId, correlationId, changeId }) {
      return changeImpactService.getChange({ cloudId, correlationId, changeId });
    },

    async listAllArtifacts({ cloudId, correlationId, changeId }) {
      const all: ImpactArtifact[] = [];
      let offset = 0;
      let total = 0;

      do {
        const page = await changeImpactService.listImpactArtifacts({
          cloudId,
          correlationId,
          changeId,
          limit: ARTIFACT_PAGE_SIZE,
          offset,
        });
        if (!page.ok) {
          return page;
        }
        all.push(...page.value.items);
        total = page.value.total;
        offset += page.value.items.length;
        if (page.value.items.length === 0) {
          break;
        }
      } while (offset < total);

      return { ok: true, value: all };
    },

    async getLatestRunStatus({ cloudId, correlationId, changeId }) {
      const scanStatus = await changeImpactService.getScanStatus({
        cloudId,
        correlationId,
        changeId,
      });
      if (!scanStatus.ok) {
        if (scanStatus.error.code === 'NOT_FOUND') {
          return { ok: true, value: null };
        }
        return scanStatus;
      }
      return {
        ok: true,
        value: {
          runId: scanStatus.value.run.id,
          status: scanStatus.value.run.status,
          partialReasons: scanStatus.value.progress?.partialReasons ?? [],
        },
      };
    },
  };
}

/**
 * Adapter reading `coverageThreshold` and `staleDocumentDays` strictly through
 * the exported `ConfigService` interface (never reaching into its repository).
 */
export function createConfigThresholdPort(configService: ConfigService): CoverageConfigPort {
  return {
    async getThresholds({ cloudId, correlationId }) {
      const result = await configService.getConfig({ cloudId, correlationId });
      if (!result.ok) {
        return result;
      }
      if (!result.value) {
        return errorResult(
          'VALIDATION_ERROR',
          'ChangeProof configuration is required before evaluating coverage.',
        );
      }
      return {
        ok: true,
        value: {
          coverageThreshold: result.value.coverageThreshold,
          staleDocumentDays: result.value.staleDocumentDays,
        },
      };
    },
  };
}

/**
 * Coverage and Packet Service (`FEAT-003`, `NFR-006`, `NFR-024`, `NFR-034`).
 * Computes deterministic coverage, reconciles `CoverageGap` rows transactionally,
 * and supports gap listing and resolution/acceptance.
 */
export function createCoveragePacketService(
  deps: CoveragePacketServiceDependencies,
): CoveragePacketService {
  const repo = createCoveragePacketRepository(deps.db);
  const now = deps.now ?? (() => new Date().toISOString());
  const generateId = deps.generateId ?? (() => randomUUID());

  return {
    async calculateCoverageForChange(rawInput: unknown) {
      const parsed = CalculateCoverageInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }

      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      const startedMs = Date.now();

      try {
        const [changeResult, artifactsResult, latestRunResult, thresholdResult] = await Promise.all(
          [
            deps.changeReadPort.getChange({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.changeReadPort.listAllArtifacts({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.changeReadPort.getLatestRunStatus({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.configPort.getThresholds({
              cloudId: data.cloudId,
              correlationId,
            }),
          ],
        );

        if (!changeResult.ok) return changeResult;
        if (!artifactsResult.ok) return artifactsResult;
        if (!latestRunResult.ok) return latestRunResult;
        if (!thresholdResult.ok) return thresholdResult;

        const change = changeResult.value;
        const artifacts = artifactsResult.value;
        const latestRun = latestRunResult.value;
        const config = thresholdResult.value;

        const certRefs = artifacts
          .filter(
            (a) => a.artifactType === 'certification_record' && a.accessStatus === 'available',
          )
          .map((a) => a.artifactRef);

        let certificationExpiries: CertificationExpiryRecord[] = [];
        if (certRefs.length > 0 && deps.certificationExpiryPort) {
          certificationExpiries = await deps.certificationExpiryPort.listExpiriesForArtifacts({
            cloudId: data.cloudId,
            artifactRefs: certRefs,
          });
        }

        const referenceTime = now();
        const detected = detectGaps({
          change,
          artifacts,
          config,
          referenceTime,
          latestRunPartialReasons: latestRun?.partialReasons,
          certificationExpiries,
        });

        const { runId, summary } = await deps.db.withTransaction(async (tx) => {
          let targetRunId = data.runId ?? latestRun?.runId;
          const runExists = targetRunId
            ? await repo.coverageRunExists(data.cloudId, targetRunId, tx)
            : false;

          if (!runExists || !targetRunId) {
            targetRunId = targetRunId ?? generateId();
            const newRun: CoverageRun = {
              id: targetRunId,
              changeId: data.changeId,
              status: latestRun?.status === 'partial' ? 'partial' : 'complete',
              startedAt: referenceTime,
              completedAt: referenceTime,
              scannerVersion: COVERAGE_CALCULATOR_VERSION,
              artifactCount: artifacts.length,
              decidedCount: artifacts.filter(isArtifactCovered).length,
              gapCount: 0,
              coveragePercent: 0,
              triggeredBy: data.accountId,
              createdAt: referenceTime,
            };
            await repo.insertCoverageRun(data.cloudId, newRun, tx);
          }

          const existing = await repo.listGapsForChange(data.cloudId, data.changeId, {}, tx);
          const reconciled = reconcileGaps({
            changeId: data.changeId,
            runId: targetRunId,
            detected,
            existing,
            now: referenceTime,
            resolvedBy: data.accountId,
            generateId,
          });

          for (const gap of reconciled.toInsert) {
            await repo.insertGap(data.cloudId, gap, tx);
          }
          for (const gap of reconciled.toUpdate) {
            await repo.updateGap(data.cloudId, gap, tx);
          }

          const computed = calculateCoverage({
            change,
            artifacts,
            gaps: reconciled.allGaps,
            coverageThreshold: config.coverageThreshold,
            latestRunStatus: latestRun?.status,
          });

          await repo.updateCoverageRunMetrics(
            data.cloudId,
            targetRunId,
            {
              artifactCount: computed.artifactCount,
              decidedCount: computed.coveredCount,
              gapCount: computed.openGapCount,
              coveragePercent: computed.coveragePercent,
              summary: computed.statementLines[0],
            },
            tx,
          );

          return { runId: targetRunId, summary: computed };
        });

        logSafely(deps.logger, 'info', 'Coverage calculated and gaps reconciled.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'calculateCoverageForChange',
          outcome: 'success',
          count: summary.openGapCount,
          durationMs: Date.now() - startedMs,
        });

        return { ok: true, value: { runId, summary } };
      } catch {
        logSafely(deps.logger, 'error', 'Failed to calculate coverage.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'calculateCoverageForChange',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to calculate coverage for this change.');
      }
    },

    async getCoverageSummary(rawInput: unknown): Promise<Result<CoverageSummary>> {
      const parsed = GetCoverageSummaryInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }

      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      const startedMs = Date.now();

      try {
        const [changeResult, artifactsResult, latestRunResult, thresholdResult, gaps] =
          await Promise.all([
            deps.changeReadPort.getChange({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.changeReadPort.listAllArtifacts({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.changeReadPort.getLatestRunStatus({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.configPort.getThresholds({
              cloudId: data.cloudId,
              correlationId,
            }),
            repo.listGapsForChange(data.cloudId, data.changeId),
          ]);

        if (!changeResult.ok) return changeResult;
        if (!artifactsResult.ok) return artifactsResult;
        if (!latestRunResult.ok) return latestRunResult;
        if (!thresholdResult.ok) return thresholdResult;

        const summary = calculateCoverage({
          change: changeResult.value,
          artifacts: artifactsResult.value,
          gaps,
          coverageThreshold: thresholdResult.value.coverageThreshold,
          latestRunStatus: latestRunResult.value?.status,
        });

        logSafely(deps.logger, 'info', 'Coverage summary computed.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'getCoverageSummary',
          outcome: 'success',
          count: summary.openGapCount,
          durationMs: Date.now() - startedMs,
        });

        return { ok: true, value: summary };
      } catch {
        logSafely(deps.logger, 'error', 'Failed to load coverage summary.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'getCoverageSummary',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to retrieve coverage summary.');
      }
    },

    async listCoverageGaps(rawInput: unknown): Promise<Result<CoverageGapListResult>> {
      const parsed = ListCoverageGapsInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }

      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      const startedMs = Date.now();
      const limit = data.limit ?? 50;
      const offset = data.offset ?? 0;

      try {
        const changeResult = await deps.changeReadPort.getChange({
          cloudId: data.cloudId,
          correlationId,
          changeId: data.changeId,
        });
        if (!changeResult.ok) return changeResult;

        const allFiltered = await repo.listGapsForChange(data.cloudId, data.changeId, {
          status: data.status,
          gapType: data.gapType,
          severity: data.severity,
        });

        const sorted = [...allFiltered].sort(compareGapsCanonical);
        const items = sorted.slice(offset, offset + limit);

        logSafely(deps.logger, 'info', 'Coverage gaps listed.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'listCoverageGaps',
          outcome: 'success',
          count: items.length,
          durationMs: Date.now() - startedMs,
        });

        return {
          ok: true,
          value: {
            items,
            total: sorted.length,
            limit,
            offset,
          },
        };
      } catch {
        logSafely(deps.logger, 'error', 'Failed to list coverage gaps.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'listCoverageGaps',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to list coverage gaps.');
      }
    },

    async resolveCoverageGap(rawInput: unknown) {
      const parsed = ResolveCoverageGapInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }

      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      const startedMs = Date.now();

      try {
        const [changeResult, artifactsResult, latestRunResult, thresholdResult] = await Promise.all(
          [
            deps.changeReadPort.getChange({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.changeReadPort.listAllArtifacts({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.changeReadPort.getLatestRunStatus({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
            }),
            deps.configPort.getThresholds({
              cloudId: data.cloudId,
              correlationId,
            }),
          ],
        );

        if (!changeResult.ok) return changeResult;
        if (!artifactsResult.ok) return artifactsResult;
        if (!latestRunResult.ok) return latestRunResult;
        if (!thresholdResult.ok) return thresholdResult;

        const resolvedAt = now();

        const txResult = await deps.db.withTransaction(async (tx) => {
          const existing = await repo.findGapById(data.cloudId, data.changeId, data.gapId, tx);
          if (!existing) {
            return { found: false as const };
          }

          const updatedGap: CoverageGap = {
            ...existing,
            status: data.action === 'resolve' ? 'resolved' : 'accepted',
            resolvedBy: data.accountId,
            resolvedAt,
            resolutionNote: data.resolutionNote,
          };

          await repo.updateGap(data.cloudId, updatedGap, tx);

          const allGaps = await repo.listGapsForChange(data.cloudId, data.changeId, {}, tx);
          const summary = calculateCoverage({
            change: changeResult.value,
            artifacts: artifactsResult.value,
            gaps: allGaps,
            coverageThreshold: thresholdResult.value.coverageThreshold,
            latestRunStatus: latestRunResult.value?.status,
          });

          const runExists = await repo.coverageRunExists(data.cloudId, updatedGap.runId, tx);
          if (runExists) {
            await repo.updateCoverageRunMetrics(
              data.cloudId,
              updatedGap.runId,
              {
                artifactCount: summary.artifactCount,
                decidedCount: summary.coveredCount,
                gapCount: summary.openGapCount,
                coveragePercent: summary.coveragePercent,
                summary: summary.statementLines[0],
              },
              tx,
            );
          }

          return { found: true as const, gap: updatedGap, summary };
        });

        if (!txResult.found) {
          return errorResult('NOT_FOUND', 'Coverage gap not found.');
        }

        logSafely(deps.logger, 'info', 'Coverage gap updated.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'resolveCoverageGap',
          outcome: 'success',
          count: txResult.summary.openGapCount,
          durationMs: Date.now() - startedMs,
        });

        return {
          ok: true,
          value: {
            gap: txResult.gap,
            summary: txResult.summary,
          },
        };
      } catch {
        logSafely(deps.logger, 'error', 'Failed to resolve coverage gap.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'resolveCoverageGap',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to resolve coverage gap.');
      }
    },
  };
}
