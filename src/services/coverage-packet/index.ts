import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { emitSafely } from '../analytics';
import {
  isPartRequiredForChangeType,
  type ChangeImpactService,
  type ChangeType,
} from '../change-impact';
import {
  DEFAULT_APPROVAL_POLICY,
  resolveRequiredRolesFromPolicy,
  type ConfigService,
} from '../config';
import type { RegistryService } from '../registry';
import { calculateCoverage, isArtifactCovered } from './coverage';
import { compareGapsCanonical, detectGaps, reconcileGaps } from './gaps';
import {
  buildPacketDocument,
  detectPacketSupersession,
  synthesizeCoverageStatement,
} from './packet';
import { generatePacketPdf } from './pdf';
import { createCoveragePacketRepository } from './repository';
import {
  CalculateCoverageInputSchema,
  ExportPacketPdfInputSchema,
  GeneratePacketInputSchema,
  GetCoverageSummaryInputSchema,
  GetPacketInputSchema,
  IssuePacketInputSchema,
  ListCoverageGapsInputSchema,
  ListPacketsInputSchema,
  ResolveCoverageGapInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
import type {
  CertificationExpiryPort,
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
  Packet,
  PacketConfluenceStatus,
  PacketDocument,
  PacketPartSummary,
  PacketPdfExportResult,
  PacketRequiredRole,
  RegistryCoveragePort,
  RegistryCoverageSnapshot,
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
export {
  buildPacketDocument,
  buildRegisterCsv,
  detectPacketSupersession,
  extractEvidenceLinks,
  isImplementationDateRetrospective,
  PACKET_REGISTER_INLINE_LIMIT,
  synthesizeCoverageStatement,
  toPacketArtifactItem,
} from './packet';
export { generatePacketPdf } from './pdf';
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
    async getApprovalPolicy({ cloudId, correlationId }) {
      const result = await configService.getConfig({ cloudId, correlationId });
      if (!result.ok) {
        return result;
      }
      return {
        ok: true,
        value: result.value?.approvalPolicy,
      };
    },
  };
}

/**
 * FEAT-009/FEAT-010: reads the linked part's suppliers and certifications through
 * the exported Registry service so coverage can report Missing supplier, Missing
 * cert, and expiry state without touching registry tables.
 */
export function createRegistryCoveragePort(
  registry: Pick<RegistryService, 'getPart' | 'getSupplier'>,
): RegistryCoveragePort {
  return {
    async getPartCoverage({ cloudId, correlationId, partId }) {
      const partResult = await registry.getPart({
        cloudId,
        ...(correlationId ? { correlationId } : {}),
        partId,
      });
      if (!partResult.ok) {
        if (partResult.error.code === 'NOT_FOUND') {
          return { ok: true, value: null };
        }
        return partResult;
      }

      const part = partResult.value;
      const activeSuppliers = part.suppliers.filter((supplier) => supplier.status === 'active');
      const certifications = new Map(
        part.certifications
          .filter((cert) => cert.effectiveStatus !== 'superseded')
          .map((cert) => [cert.id, cert]),
      );

      for (const supplier of activeSuppliers) {
        const supplierResult = await registry.getSupplier({
          cloudId,
          ...(correlationId ? { correlationId } : {}),
          supplierId: supplier.supplierId,
        });
        if (!supplierResult.ok) {
          continue;
        }
        for (const cert of supplierResult.value.certifications) {
          if (cert.effectiveStatus !== 'superseded') {
            certifications.set(cert.id, cert);
          }
        }
      }

      return {
        ok: true,
        value: {
          missingSupplier: activeSuppliers.length === 0,
          certifications: Array.from(certifications.values()).map((cert) => ({
            artifactRef: cert.id,
            expiresAt: cert.expiresAt,
            effectiveStatus: cert.effectiveStatus,
            documentStatus: cert.documentStatus,
            ...(cert.verifiedAt ? { verifiedAt: cert.verifiedAt } : {}),
            ...(cert.partId ? { partId: cert.partId } : {}),
            ...(cert.supplierId ? { supplierId: cert.supplierId } : {}),
          })),
        },
      };
    },
  };
}

/** Adapter that resolves certification expiry rows through the Registry service. */
export function createRegistryCertificationExpiryPort(
  registry: Pick<RegistryService, 'getCertification'>,
): CertificationExpiryPort {
  return {
    async listExpiriesForArtifacts({ cloudId, artifactRefs }) {
      const records: CertificationExpiryRecord[] = [];
      for (const artifactRef of artifactRefs) {
        const result = await registry.getCertification({
          cloudId,
          certificationId: artifactRef,
        });
        if (!result.ok) {
          continue;
        }
        const cert = result.value.certification;
        records.push({
          artifactRef,
          expiresAt: cert.expiresAt,
          effectiveStatus: cert.effectiveStatus,
          documentStatus: cert.documentStatus,
          ...(cert.verifiedAt ? { verifiedAt: cert.verifiedAt } : {}),
          ...(cert.partId ? { partId: cert.partId } : {}),
          ...(cert.supplierId ? { supplierId: cert.supplierId } : {}),
        });
      }
      return records;
    },
  };
}

/**
 * Coverage and Packet Service (`FEAT-003`, `NFR-006`, `NFR-024`, `NFR-034`).
 * Computes deterministic coverage, reconciles `CoverageGap` rows transactionally,
 * and supports gap listing and resolution/acceptance.
 */
async function resolvePacketPart(
  deps: CoveragePacketServiceDependencies,
  cloudId: string,
  correlationId: string,
  change: { changeType: ChangeType; partId?: string },
): Promise<PacketPartSummary> {
  if (!change.partId || change.partId.trim().length === 0) {
    if (isPartRequiredForChangeType(change.changeType)) {
      return {
        id: 'missing',
        partNumber: 'Missing',
        name: 'Missing',
        status: 'missing',
      };
    }
    return {
      id: 'not_applicable',
      partNumber: 'N/A',
      name: 'Not applicable',
      status: 'not_applicable',
    };
  }

  let part: PacketPartSummary = {
    id: change.partId,
    partNumber: change.partId,
    name: change.partId,
    status: 'present',
  };
  if (deps.partReadPort) {
    const partRes = await deps.partReadPort.getPart({
      cloudId,
      correlationId,
      partId: change.partId,
    });
    if (!partRes.ok || !partRes.value) {
      part = {
        id: change.partId,
        partNumber: 'Missing',
        name: 'Missing',
        status: 'missing',
      };
    } else {
      part = {
        id: partRes.value.id,
        partNumber: partRes.value.partNumber,
        name: partRes.value.name,
        status: 'present',
      };
    }
  }
  return part;
}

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

        let registryCoverage: RegistryCoverageSnapshot | null = null;
        if (change.partId && deps.registryCoveragePort) {
          const coverageResult = await deps.registryCoveragePort.getPartCoverage({
            cloudId: data.cloudId,
            correlationId,
            partId: change.partId,
          });
          if (!coverageResult.ok) {
            return coverageResult;
          }
          registryCoverage = coverageResult.value;
        }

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
        if (registryCoverage) {
          const seen = new Set(certificationExpiries.map((entry) => entry.artifactRef));
          for (const cert of registryCoverage.certifications) {
            if (!seen.has(cert.artifactRef)) {
              certificationExpiries.push(cert);
              seen.add(cert.artifactRef);
            }
          }
        }

        const referenceTime = now();
        const detected = detectGaps({
          change,
          artifacts,
          config,
          referenceTime,
          latestRunPartialReasons: latestRun?.partialReasons,
          certificationExpiries,
          ...(registryCoverage
            ? {
                registryCoverage: {
                  missingSupplier: registryCoverage.missingSupplier,
                },
              }
            : {}),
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

          await repo.updateChangeCoverageSnapshot(
            data.cloudId,
            data.changeId,
            computed.coveragePercent,
            computed.coverageStatus,
            tx,
          );

          return { runId: targetRunId, summary: computed };
        });

        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId,
          actorId: data.accountId,
          eventId: `coverage-calculated:${runId}:${referenceTime}`,
          event: {
            name: 'coverage_calculated',
            payload: {
              change_id: data.changeId,
              run_id: runId,
              coverage_percent: summary.coveragePercent,
              coverage_status: summary.coverageStatus,
              threshold_percent: summary.coverageThreshold,
              artifact_count: summary.artifactCount,
              decided_count: summary.coveredCount,
              gap_count: summary.openGapCount,
            },
          },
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
          await repo.supersedeActivePackets(data.cloudId, data.changeId, tx);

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

          await repo.updateChangeCoverageSnapshot(
            data.cloudId,
            updatedGap.changeId,
            summary.coveragePercent,
            summary.coverageStatus,
            tx,
          );

          return { found: true as const, gap: updatedGap, summary };
        });

        if (!txResult.found) {
          return errorResult('NOT_FOUND', 'Coverage gap not found.');
        }

        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId,
          actorId: data.accountId,
          eventId: `gap-resolved:${txResult.gap.id}:${txResult.gap.resolvedAt ?? resolvedAt}`,
          event: {
            name: 'gap_resolved',
            payload: {
              change_id: data.changeId,
              gap_id: txResult.gap.id,
              gap_type: txResult.gap.gapType,
              status: txResult.gap.status === 'accepted' ? 'accepted' : 'resolved',
              age_hours: Math.max(
                0,
                Math.floor(
                  (Date.parse(txResult.gap.resolvedAt ?? resolvedAt) -
                    Date.parse(txResult.gap.createdAt)) /
                    3_600_000,
                ),
              ),
            },
          },
        });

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

    async generatePacket(rawInput: unknown): Promise<Result<PacketDocument>> {
      const parsed = GeneratePacketInputSchema.safeParse(rawInput);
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

        if (!latestRun || (latestRun.status !== 'complete' && latestRun.status !== 'partial')) {
          return errorResult(
            'VALIDATION_ERROR',
            'Run an impact scan before generating a CCB packet.',
          );
        }

        if (!change.implementationDate || change.implementationDate.trim().length === 0) {
          return errorResult(
            'VALIDATION_ERROR',
            'Enter an implementation date before generating a CCB packet.',
          );
        }

        const part = await resolvePacketPart(deps, data.cloudId, correlationId, change);

        const referenceTime = now();

        const txResult = await deps.db.withTransaction(async (tx) => {
          const gaps = await repo.listGapsForChange(data.cloudId, data.changeId, {}, tx);
          const summary = calculateCoverage({
            change,
            artifacts,
            gaps,
            coverageThreshold: config.coverageThreshold,
            latestRunStatus: latestRun.status,
          });
          const statement = synthesizeCoverageStatement({
            summary,
            artifacts,
            gaps,
          });

          const latestPacket = await repo.findLatestPacket(data.cloudId, data.changeId, tx);
          if (latestPacket) {
            const supersession = detectPacketSupersession({
              packet: latestPacket,
              change,
              artifacts,
              gaps,
              latestRunId: latestRun.runId,
            });
            if (!supersession.isSuperseded) {
              const confluenceStatus: PacketConfluenceStatus = latestPacket.confluencePageId
                ? 'published'
                : 'not_configured';
              return {
                created: false,
                document: buildPacketDocument({
                  packet: latestPacket,
                  change,
                  part,
                  coverageSummary: summary,
                  artifacts,
                  gaps,
                  referenceTime,
                  supersededReasons: [],
                  confluenceStatus,
                }),
              };
            }
          }

          await repo.supersedeActivePackets(data.cloudId, data.changeId, tx);
          const nextVersion = await repo.getNextPacketVersion(data.cloudId, data.changeId, tx);
          const packet: Packet = {
            id: generateId(),
            changeId: data.changeId,
            version: nextVersion,
            coverageRunId: latestRun.runId,
            status: 'draft',
            generatedBy: data.accountId,
            generatedAt: referenceTime,
            summary: statement.headline,
            createdAt: referenceTime,
          };

          await repo.insertPacket(data.cloudId, packet, tx);

          if (deps.packetAuditPort) {
            const auditRes = await deps.packetAuditPort.recordPacketEvent({
              cloudId: data.cloudId,
              correlationId,
              actorId: data.accountId,
              changeId: data.changeId,
              packetId: packet.id,
              action: 'packet_generated',
              afterStatus: 'draft',
            });
            if (!auditRes.ok) {
              throw auditRes.error;
            }
          }

          return {
            created: true,
            document: buildPacketDocument({
              packet,
              change,
              part,
              coverageSummary: summary,
              artifacts,
              gaps,
              referenceTime,
              supersededReasons: [],
              confluenceStatus: 'not_configured',
            }),
          };
        });

        if (txResult.created) {
          await emitSafely(deps.analytics, {
            cloudId: data.cloudId,
            correlationId,
            actorId: data.accountId,
            eventId: `packet-generated:${txResult.document.packet.id}`,
            event: {
              name: 'packet_generated',
              payload: {
                change_id: data.changeId,
                packet_id: txResult.document.packet.id,
                version: txResult.document.packet.version,
                coverage_run_id: txResult.document.packet.coverageRunId,
                open_gap_count: txResult.document.coverageSummary.openGapCount,
              },
            },
          });
        }

        logSafely(deps.logger, 'info', 'CCB packet generated.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'generatePacket',
          outcome: 'success',
          count: txResult.document.packet.version,
          durationMs: Date.now() - startedMs,
        });

        return { ok: true, value: txResult.document };
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
          return { ok: false, error: err as ServiceError };
        }
        logSafely(deps.logger, 'error', 'Failed to generate CCB packet.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'generatePacket',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to generate CCB packet.');
      }
    },

    async getPacket(rawInput: unknown): Promise<Result<PacketDocument>> {
      const parsed = GetPacketInputSchema.safeParse(rawInput);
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

        const change = changeResult.value;
        const artifacts = artifactsResult.value;
        const latestRun = latestRunResult.value;

        let packet: Packet | null = null;
        if (data.packetId) {
          packet = await repo.findPacketById(data.cloudId, data.changeId, data.packetId);
        } else if (data.version !== undefined) {
          packet = await repo.findPacketByVersion(data.cloudId, data.changeId, data.version);
        } else {
          packet = await repo.findLatestPacket(data.cloudId, data.changeId);
        }

        if (!packet) {
          return errorResult('NOT_FOUND', 'CCB packet not found.');
        }

        const supersession = detectPacketSupersession({
          packet,
          change,
          artifacts,
          gaps,
          latestRunId: latestRun?.runId,
        });

        if (supersession.isSuperseded && packet.status !== 'superseded') {
          await deps.db.withTransaction(async (tx) => {
            await repo.updatePacketStatus(
              data.cloudId,
              data.changeId,
              packet!.id,
              'superseded',
              tx,
            );
          });
          packet = { ...packet, status: 'superseded' };
        }

        const part = await resolvePacketPart(deps, data.cloudId, correlationId, change);

        const summary = calculateCoverage({
          change,
          artifacts,
          gaps,
          coverageThreshold: thresholdResult.value.coverageThreshold,
          latestRunStatus: latestRun?.status,
        });

        const document = buildPacketDocument({
          packet,
          change,
          part,
          coverageSummary: summary,
          artifacts,
          gaps,
          referenceTime: now(),
          supersededReasons: supersession.reasons,
          confluenceStatus: packet.confluencePageId ? 'published' : 'not_configured',
        });

        logSafely(deps.logger, 'info', 'CCB packet retrieved.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'getPacket',
          outcome: 'success',
          count: packet.version,
          durationMs: Date.now() - startedMs,
        });

        return { ok: true, value: document };
      } catch {
        logSafely(deps.logger, 'error', 'Failed to retrieve CCB packet.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'getPacket',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to retrieve CCB packet.');
      }
    },

    async listPackets(rawInput: unknown): Promise<Result<Packet[]>> {
      const parsed = ListPacketsInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }

      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      const startedMs = Date.now();

      try {
        const [changeResult, artifactsResult, latestRunResult, gaps, packets] = await Promise.all([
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
          repo.listGapsForChange(data.cloudId, data.changeId),
          repo.listPacketsForChange(data.cloudId, data.changeId),
        ]);

        if (!changeResult.ok) return changeResult;
        if (!artifactsResult.ok) return artifactsResult;
        if (!latestRunResult.ok) return latestRunResult;

        const resolvedPackets: Packet[] = [];
        const toSupersede: string[] = [];

        for (const pkt of packets) {
          if (pkt.status !== 'superseded') {
            const supersession = detectPacketSupersession({
              packet: pkt,
              change: changeResult.value,
              artifacts: artifactsResult.value,
              gaps,
              latestRunId: latestRunResult.value?.runId,
            });
            if (supersession.isSuperseded) {
              toSupersede.push(pkt.id);
              resolvedPackets.push({ ...pkt, status: 'superseded' });
              continue;
            }
          }
          resolvedPackets.push(pkt);
        }

        if (toSupersede.length > 0) {
          await deps.db.withTransaction(async (tx) => {
            for (const id of toSupersede) {
              await repo.updatePacketStatus(data.cloudId, data.changeId, id, 'superseded', tx);
            }
          });
        }

        logSafely(deps.logger, 'info', 'CCB packets listed.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'listPackets',
          outcome: 'success',
          count: resolvedPackets.length,
          durationMs: Date.now() - startedMs,
        });

        return { ok: true, value: resolvedPackets };
      } catch {
        logSafely(deps.logger, 'error', 'Failed to list CCB packets.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'listPackets',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to list CCB packets.');
      }
    },

    async issuePacket(rawInput: unknown): Promise<Result<PacketDocument>> {
      const parsed = IssuePacketInputSchema.safeParse(rawInput);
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

        if (!latestRun || (latestRun.status !== 'complete' && latestRun.status !== 'partial')) {
          return errorResult('VALIDATION_ERROR', 'Run an impact scan before issuing a CCB packet.');
        }

        if (!change.implementationDate || change.implementationDate.trim().length === 0) {
          return errorResult(
            'VALIDATION_ERROR',
            'Enter an implementation date before issuing a CCB packet.',
          );
        }

        const part = await resolvePacketPart(deps, data.cloudId, correlationId, change);

        const referenceTime = now();

        const txResult = await deps.db.withTransaction(async (tx) => {
          const gaps = await repo.listGapsForChange(data.cloudId, data.changeId, {}, tx);
          const packet = data.packetId
            ? await repo.findPacketById(data.cloudId, data.changeId, data.packetId, tx)
            : await repo.findLatestPacket(data.cloudId, data.changeId, tx);

          if (!packet) {
            return { kind: 'not_found' as const };
          }

          const supersession = detectPacketSupersession({
            packet,
            change,
            artifacts,
            gaps,
            latestRunId: latestRun.runId,
          });

          // FEAT-011: staleness belongs to the change's coverage, not only to the
          // packet snapshot. A packet generated after drift already marked the change
          // stale is not superseded (its snapshot matches the latest run), so gate
          // issuance on the coverage status as well.
          const isStale = change.coverageStatus === 'stale';
          const overrideRequired = supersession.isSuperseded || isStale;
          const overrideApplied = overrideRequired && Boolean(data.staleOverrideReason?.trim());

          if (overrideRequired && !overrideApplied) {
            if (supersession.isSuperseded && packet.status !== 'superseded') {
              await repo.updatePacketStatus(
                data.cloudId,
                data.changeId,
                packet.id,
                'superseded',
                tx,
              );
            }
            return { kind: 'stale' as const };
          }

          let effectivePacket = packet;
          if (overrideApplied) {
            // A recorded override accepts the current register as the snapshot the
            // board is deciding on, so refresh the packet anchor before issuing.
            await repo.refreshPacketSnapshot(
              data.cloudId,
              data.changeId,
              packet.id,
              referenceTime,
              latestRun.runId,
              tx,
            );
            effectivePacket = {
              ...packet,
              generatedAt: referenceTime,
              coverageRunId: latestRun.runId,
              ...(packet.status === 'superseded' ? { status: 'draft' as const } : {}),
            };
          }

          const summary = calculateCoverage({
            change,
            artifacts,
            gaps,
            coverageThreshold: thresholdResult.value.coverageThreshold,
            latestRunStatus: latestRun.status,
          });

          if (effectivePacket.status === 'issued') {
            if (overrideApplied && deps.packetAuditPort) {
              const auditRes = await deps.packetAuditPort.recordPacketEvent({
                cloudId: data.cloudId,
                correlationId,
                actorId: data.accountId,
                changeId: data.changeId,
                packetId: effectivePacket.id,
                action: 'packet_issued',
                beforeStatus: 'issued',
                afterStatus: 'issued',
                reason: data.staleOverrideReason,
              });
              if (!auditRes.ok) {
                throw auditRes.error;
              }
            }
            return {
              kind: 'ok' as const,
              issuedNow: false,
              document: buildPacketDocument({
                packet: effectivePacket,
                change,
                part,
                coverageSummary: summary,
                artifacts,
                gaps,
                referenceTime,
                supersededReasons: [],
                confluenceStatus: effectivePacket.confluencePageId ? 'published' : 'not_configured',
              }),
            };
          }

          let policy = DEFAULT_APPROVAL_POLICY;
          if (deps.configPort.getApprovalPolicy) {
            const policyRes = await deps.configPort.getApprovalPolicy({
              cloudId: data.cloudId,
              correlationId,
            });
            if (policyRes.ok && policyRes.value) {
              policy = policyRes.value;
            }
          }

          const policyRoleNames = resolveRequiredRolesFromPolicy(
            policy,
            change.changeType,
            change.riskLevel,
          );
          const requestedByRole = new Map(
            (data.requiredRoles ?? []).map((entry) => [entry.role, entry]),
          );
          const resolvedRequiredRoles: PacketRequiredRole[] = policyRoleNames.map((role) => {
            const override = requestedByRole.get(role);
            const defaultAssignee = policy.roleAssignees?.[role]?.[0];
            const assigneeId = override?.assigneeId ?? defaultAssignee;
            return {
              role,
              required: true,
              ...(assigneeId ? { assigneeId } : {}),
            };
          });
          for (const extra of data.requiredRoles ?? []) {
            if (!policyRoleNames.includes(extra.role as never)) {
              resolvedRequiredRoles.push({
                role: extra.role,
                required: extra.required,
                ...(extra.assigneeId ? { assigneeId: extra.assigneeId } : {}),
              });
            }
          }

          const defaultDueMs =
            Date.parse(referenceTime) + (policy.defaultVotingDays ?? 3) * 86_400_000;
          const resolvedDueAt = data.approvalDueAt ?? new Date(defaultDueMs).toISOString();

          await repo.issuePacketWithPolicy(
            data.cloudId,
            data.changeId,
            packet.id,
            resolvedRequiredRoles,
            resolvedDueAt,
            tx,
          );
          const issuedPacket: Packet = {
            ...effectivePacket,
            status: 'issued',
            requiredRoles: resolvedRequiredRoles,
            approvalDueAt: resolvedDueAt,
          };

          if (deps.packetAuditPort) {
            const auditRes = await deps.packetAuditPort.recordPacketEvent({
              cloudId: data.cloudId,
              correlationId,
              actorId: data.accountId,
              changeId: data.changeId,
              packetId: issuedPacket.id,
              action: 'packet_issued',
              beforeStatus: overrideApplied ? packet.status : 'draft',
              afterStatus: 'issued',
              ...(overrideApplied && data.staleOverrideReason
                ? { reason: data.staleOverrideReason }
                : {}),
            });
            if (!auditRes.ok) {
              throw auditRes.error;
            }
          }

          return {
            kind: 'ok' as const,
            issuedNow: true,
            document: buildPacketDocument({
              packet: issuedPacket,
              change,
              part,
              coverageSummary: summary,
              artifacts,
              gaps,
              referenceTime,
              supersededReasons: [],
              confluenceStatus: issuedPacket.confluencePageId ? 'published' : 'not_configured',
            }),
          };
        });

        if (txResult.kind === 'not_found') {
          return errorResult('NOT_FOUND', 'CCB packet not found.');
        }
        if (txResult.kind === 'stale') {
          return errorResult(
            'CONFLICT',
            'This packet is out of date or its coverage is stale. Re-scan, or record an override reason to issue it.',
          );
        }

        let finalDoc = txResult.document;
        if (deps.confluencePacketPort && !finalDoc.packet.confluencePageId) {
          const publishRes = await deps.confluencePacketPort.publishPacketPage({
            cloudId: data.cloudId,
            correlationId,
            packet: finalDoc.packet,
            document: finalDoc,
          });
          if (publishRes.ok) {
            await deps.db.withTransaction(async (tx) => {
              await repo.updatePacketConfluencePageId(
                data.cloudId,
                data.changeId,
                finalDoc.packet.id,
                publishRes.value.confluencePageId,
                tx,
              );
            });
            finalDoc = {
              ...finalDoc,
              packet: {
                ...finalDoc.packet,
                confluencePageId: publishRes.value.confluencePageId,
              },
              confluenceStatus: 'published',
            };
          } else if (publishRes.error.code === 'DEPENDENCY_UNAVAILABLE') {
            finalDoc = {
              ...finalDoc,
              confluenceStatus: 'queued',
            };
          }
        }

        // FEAT-012: a packet that becomes Issued requests approval immediately.
        // Notification failure never rolls back or fails the issuance.
        if (txResult.issuedNow && deps.notifications) {
          const recipientIds = Array.from(
            new Set(
              (finalDoc.packet.requiredRoles ?? [])
                .map((entry) => entry.assigneeId)
                .filter((value): value is string => typeof value === 'string' && value.length > 0),
            ),
          );
          try {
            await deps.notifications.approvalRequested({
              cloudId: data.cloudId,
              correlationId,
              changeId: data.changeId,
              packetId: finalDoc.packet.id,
              recipientIds,
            });
          } catch {
            // The scheduled approval sweep remains the safety net.
          }
        }

        if (txResult.issuedNow) {
          await emitSafely(deps.analytics, {
            cloudId: data.cloudId,
            correlationId,
            actorId: data.accountId,
            eventId: `packet-issued:${finalDoc.packet.id}`,
            event: {
              name: 'packet_issued',
              payload: {
                change_id: data.changeId,
                packet_id: finalDoc.packet.id,
                version: finalDoc.packet.version,
                required_role_count: finalDoc.packet.requiredRoles?.length ?? 0,
                approval_due_set: Boolean(finalDoc.packet.approvalDueAt),
              },
            },
          });
        }

        logSafely(deps.logger, 'info', 'CCB packet issued.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'issuePacket',
          outcome: 'success',
          count: finalDoc.packet.version,
          durationMs: Date.now() - startedMs,
        });

        return { ok: true, value: finalDoc };
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
          return { ok: false, error: err as ServiceError };
        }
        logSafely(deps.logger, 'error', 'Failed to issue CCB packet.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'coverage-packet',
          operation: 'issuePacket',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedMs,
        });
        return errorResult('INTERNAL_ERROR', 'Failed to issue CCB packet.');
      }
    },

    async exportPacketPdf(rawInput: unknown): Promise<Result<PacketPdfExportResult>> {
      const parsed = ExportPacketPdfInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }

      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      const startedMs = Date.now();

      const packetRes = await this.getPacket({
        cloudId: data.cloudId,
        correlationId,
        changeId: data.changeId,
        ...(data.packetId !== undefined ? { packetId: data.packetId } : {}),
        ...(data.version !== undefined ? { version: data.version } : {}),
      });

      if (!packetRes.ok) {
        return packetRes;
      }

      const doc = packetRes.value;
      const pdf = generatePacketPdf(doc);

      if (deps.packetAuditPort) {
        const auditRes = await deps.packetAuditPort.recordPacketEvent({
          cloudId: data.cloudId,
          correlationId,
          actorId: data.accountId,
          changeId: data.changeId,
          packetId: doc.packet.id,
          action: 'export_generated',
        });
        if (!auditRes.ok) {
          return auditRes;
        }
      }

      await emitSafely(deps.analytics, {
        cloudId: data.cloudId,
        correlationId,
        actorId: data.accountId,
        eventId: `packet-exported:${doc.packet.id}:${Date.now()}`,
        event: {
          name: 'packet_exported',
          payload: {
            change_id: data.changeId,
            packet_id: doc.packet.id,
            version: doc.packet.version,
            size_bytes: pdf.byteLength,
          },
        },
      });

      logSafely(deps.logger, 'info', 'CCB packet PDF exported.', {
        correlationId,
        cloudId: data.cloudId,
        service: 'coverage-packet',
        operation: 'exportPacketPdf',
        outcome: 'success',
        count: pdf.linkCount,
        durationMs: Date.now() - startedMs,
      });

      return {
        ok: true,
        value: {
          packetId: doc.packet.id,
          version: doc.packet.version,
          fileName: pdf.fileName,
          mimeType: 'application/pdf',
          contentBase64: pdf.contentBase64,
          byteLength: pdf.byteLength,
          linkCount: pdf.linkCount,
          ...(doc.registerCsv !== undefined ? { registerCsv: doc.registerCsv } : {}),
        },
      };
    },
  };
}
