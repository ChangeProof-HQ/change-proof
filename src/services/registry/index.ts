import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { emitSafely } from '../analytics';
import { normalizeHeader, parseCsv, readMappedValue } from './csv';
import { createRegistryRepository } from './repository';
import {
  AttachPartBackingInputSchema,
  ClearCertificationDocumentInputSchema,
  CreateCertificationInputSchema,
  CreatePartInputSchema,
  CreateSupplierInputSchema,
  CsvImportBatchPayloadSchema,
  DeleteCertificationInputSchema,
  DeletePartInputSchema,
  DeleteSupplierInputSchema,
  DuplicateStrategySchema,
  FlagCertificationDocumentInputSchema,
  GetCertificationInputSchema,
  GetCsvImportStatusInputSchema,
  GetPartInputSchema,
  GetSupplierInputSchema,
  GetWatchlistInputSchema,
  LinkPartBackingInputSchema,
  LinkSupplierBackingInputSchema,
  LinkSupplierInputSchema,
  ListCertificationsInputSchema,
  ListPartsInputSchema,
  ListSuppliersInputSchema,
  RenewCertificationInputSchema,
  RevokeCertificationInputSchema,
  ServiceLogFieldsSchema,
  StartCsvImportInputSchema,
  UnlinkSupplierInputSchema,
  UpdateCertificationInputSchema,
  UpdatePartInputSchema,
  UpdateSupplierInputSchema,
  VerifyCertificationInputSchema,
} from './schemas';
import {
  canClearCertificationGap,
  computeEffectiveCertificationStatus,
  daysBetween,
} from './status';
import type {
  BackingReferenceView,
  BackingReachability,
  BackingView,
  CertificationRecord,
  CertificationView,
  CertificationStatus,
  CsvImportJobState,
  CsvImportRawRow,
  CsvImportSummary,
  DuplicateStrategy,
  PartDetail,
  PartRecord,
  RegistryEntityType,
  RegistryService,
  RegistryServiceDependencies,
  Result,
  ServiceError,
  ServiceErrorCode,
  ServiceLogFields,
  ServiceLogger,
  SqlExecutor,
  SupplierDetail,
  SupplierRecord,
  WatchlistItem,
  WatchlistStatus,
} from './types';

export * from './types';
export * from './schemas';
export { createRegistryRepository } from './repository';
export { normalizeHeader, parseCsv, readMappedValue } from './csv';
export {
  addDays,
  canClearCertificationGap,
  computeEffectiveCertificationStatus,
  daysBetween,
  isIncorrectDocument,
} from './status';

const DEFAULT_WARNING_WINDOW_DAYS = 30;
const DEFAULT_IMPORT_THRESHOLD = 1000;
const DEFAULT_IMPORT_BATCH_SIZE = 100;
const MAX_REPORTED_ROW_ERRORS = 500;

function toValidationError(err: ZodError): ServiceError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'Registry input failed validation.',
    details: err.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '$',
      message: issue.message,
    })),
  };
}

function errorResult(
  code: ServiceErrorCode,
  message: string,
  extra?: Partial<ServiceError>,
): Result<never> {
  return { ok: false, error: { code, message, ...extra } };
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

function todayOf(nowIso: string): string {
  return nowIso.slice(0, 10);
}

function importJobKey(cloudId: string, jobId: string): string {
  return `registry:import:${cloudId}:${jobId}`;
}

interface ImportOutcome {
  kind: 'created' | 'updated' | 'linked' | 'rejected';
  message?: string;
}

interface CsvHeaderPlan {
  headers: Set<string>;
  mapping: Record<string, string>;
}

/** Resolves the canonical-field mapping and verifies every required header exists. */
function planCsvHeaders(
  entityType: RegistryEntityType,
  headers: string[],
  columnMapping: Record<string, string> | undefined,
  required: string[],
): CsvHeaderPlan | ServiceError {
  const available = new Set(headers);
  const mapping: Record<string, string> = {};
  if (columnMapping) {
    for (const [canonical, header] of Object.entries(columnMapping)) {
      const normalized = normalizeHeader(header);
      if (!available.has(normalized)) {
        return {
          code: 'VALIDATION_ERROR',
          message: `CSV column mapping references "${header}", which is not in the file.`,
          details: [{ path: canonical, message: 'Mapped column was not found in the CSV header.' }],
        };
      }
      mapping[canonical] = normalized;
    }
  }

  const details = required
    .filter((field) => {
      const header = mapping[field] ?? field;
      return !available.has(header);
    })
    .map((field) => ({
      path: field,
      message: `The ${field} column is required for a ${entityType} import.`,
    }));

  if (details.length > 0) {
    return {
      code: 'VALIDATION_ERROR',
      message: 'The CSV is missing required columns.',
      details,
    };
  }

  return { headers: available, mapping };
}

function formatRowRejection(err: ZodError): string {
  const first = err.issues[0];
  if (!first) {
    return 'Row failed validation.';
  }
  const path = first.path.length > 0 ? first.path.join('.') : 'row';
  return `${path}: ${first.message}`;
}

/**
 * Part, Supplier, and Certification Registry Service.
 * Owns registry CRUD and queries, supplier links, Jira/Confluence backing links,
 * CSV import (row validation, duplicate strategy, background progress), and
 * certification watchlist rules.
 * Specs: FEAT-009, FEAT-010, schema.md, NFR-020, NFR-024, NFR-033.
 */
export function createRegistryService(deps: RegistryServiceDependencies): RegistryService {
  const repo = createRegistryRepository(deps.db);
  const now = deps.now ?? (() => new Date().toISOString());
  const generateId = deps.generateId ?? (() => randomUUID());
  const warningWindowDays = deps.certificationWarningWindowDays ?? DEFAULT_WARNING_WINDOW_DAYS;
  const backgroundThreshold = deps.backgroundImportThreshold ?? DEFAULT_IMPORT_THRESHOLD;
  const importBatchSize = deps.importBatchSize ?? DEFAULT_IMPORT_BATCH_SIZE;

  function certificationView(certification: CertificationRecord, today: string): CertificationView {
    const effectiveStatus = computeEffectiveCertificationStatus(
      certification,
      today,
      warningWindowDays,
    );
    return {
      ...certification,
      effectiveStatus,
      canClearGap:
        certification.documentStatus === 'accepted' && canClearCertificationGap(effectiveStatus),
    };
  }

  async function buildCertificationViews(
    certifications: CertificationRecord[],
    today: string,
  ): Promise<CertificationView[]> {
    return certifications.map((certification) => certificationView(certification, today));
  }

  /**
   * Resolves one backing reference through the integration port (FEAT-009). A probe failure
   * never fails the record read: the reference keeps its stored value and reports Unknown.
   */
  async function backingReference(
    target: 'jira' | 'confluence',
    reference: string,
    cloudId: string,
    correlationId: string,
  ): Promise<BackingReferenceView> {
    if (!deps.backingLinks) {
      return { target, reference, reachability: 'unknown' };
    }
    try {
      const resolved = await deps.backingLinks.resolveBackingReference({
        cloudId,
        correlationId,
        target,
        reference,
      });
      return { target, reference, reachability: resolved.reachability };
    } catch {
      return { target, reference, reachability: 'unknown' };
    }
  }

  /** Builds the backing panel view for a part or supplier record (FEAT-009, 04-registry.md). */
  async function buildBackingView(
    record: { jiraIssueKey?: string; confluencePageId?: string },
    cloudId: string,
    correlationId: string,
  ): Promise<BackingView> {
    const references: BackingReferenceView[] = [];
    if (record.jiraIssueKey) {
      references.push(await backingReference('jira', record.jiraIssueKey, cloudId, correlationId));
    }
    if (record.confluencePageId) {
      references.push(
        await backingReference('confluence', record.confluencePageId, cloudId, correlationId),
      );
    }
    return { references };
  }

  function importSummary(state: CsvImportJobState): CsvImportSummary {
    return {
      jobId: state.jobId,
      entityType: state.entityType,
      background: true,
      stage: state.stage,
      totalRows: state.totalRows,
      processedRows: state.processedRows,
      created: state.created,
      updated: state.updated,
      linked: state.linked,
      rejected: state.rejected,
      errors: state.errors,
    };
  }

  function valueOf(row: CsvImportRawRow, field: string, mapping: Record<string, string>): string {
    return readMappedValue(row, field, mapping);
  }

  async function importPartRow(
    cloudId: string,
    accountId: string,
    row: CsvImportRawRow,
    mapping: Record<string, string>,
    strategy: DuplicateStrategy,
    timestamp: string,
    executor: SqlExecutor,
  ): Promise<ImportOutcome> {
    const lifecycleRaw = valueOf(row, 'lifecycleStatus', mapping);
    const parsed = CreatePartInputSchema.safeParse({
      cloudId,
      accountId,
      partNumber: valueOf(row, 'partNumber', mapping),
      name: valueOf(row, 'name', mapping),
      ...(valueOf(row, 'description', mapping)
        ? { description: valueOf(row, 'description', mapping) }
        : {}),
      ...(lifecycleRaw ? { lifecycleStatus: lifecycleRaw } : {}),
      ownerId: valueOf(row, 'ownerId', mapping),
      ...(valueOf(row, 'jiraIssueKey', mapping)
        ? { jiraIssueKey: valueOf(row, 'jiraIssueKey', mapping) }
        : {}),
      ...(valueOf(row, 'confluencePageId', mapping)
        ? { confluencePageId: valueOf(row, 'confluencePageId', mapping) }
        : {}),
    });
    if (!parsed.success) {
      return { kind: 'rejected', message: formatRowRejection(parsed.error) };
    }
    const data = parsed.data;
    const existing = await repo.findPartByNumber(cloudId, data.partNumber, executor);
    if (existing) {
      if (strategy === 'reject') {
        return {
          kind: 'rejected',
          message: `Part number ${data.partNumber} already exists. Choose merge or link to continue.`,
        };
      }
      if (strategy === 'link') {
        return { kind: 'linked' };
      }
      await repo.updatePart(
        cloudId,
        existing.id,
        {
          name: data.name,
          ...(data.description !== undefined ? { description: data.description } : {}),
          lifecycleStatus: data.lifecycleStatus,
          ownerId: data.ownerId,
          ...(data.jiraIssueKey !== undefined ? { jiraIssueKey: data.jiraIssueKey } : {}),
          ...(data.confluencePageId !== undefined
            ? { confluencePageId: data.confluencePageId }
            : {}),
          updatedAt: timestamp,
        },
        executor,
      );
      return { kind: 'updated' };
    }
    await repo.insertPart(
      cloudId,
      {
        id: generateId(),
        partNumber: data.partNumber,
        name: data.name,
        ...(data.description !== undefined ? { description: data.description } : {}),
        lifecycleStatus: data.lifecycleStatus,
        ownerId: data.ownerId,
        ...(data.jiraIssueKey !== undefined ? { jiraIssueKey: data.jiraIssueKey } : {}),
        ...(data.confluencePageId !== undefined ? { confluencePageId: data.confluencePageId } : {}),
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      executor,
    );
    return { kind: 'created' };
  }

  async function importSupplierRow(
    cloudId: string,
    accountId: string,
    row: CsvImportRawRow,
    mapping: Record<string, string>,
    strategy: DuplicateStrategy,
    timestamp: string,
    executor: SqlExecutor,
  ): Promise<ImportOutcome> {
    const statusRaw = valueOf(row, 'status', mapping);
    const riskRaw = valueOf(row, 'riskTier', mapping);
    const parsed = CreateSupplierInputSchema.safeParse({
      cloudId,
      accountId,
      supplierCode: valueOf(row, 'supplierCode', mapping),
      name: valueOf(row, 'name', mapping),
      ...(statusRaw ? { status: statusRaw } : {}),
      ...(riskRaw ? { riskTier: riskRaw } : {}),
      ownerId: valueOf(row, 'ownerId', mapping),
      ...(valueOf(row, 'contactName', mapping)
        ? { contactName: valueOf(row, 'contactName', mapping) }
        : {}),
      ...(valueOf(row, 'contactEmail', mapping)
        ? { contactEmail: valueOf(row, 'contactEmail', mapping) }
        : {}),
    });
    if (!parsed.success) {
      return { kind: 'rejected', message: formatRowRejection(parsed.error) };
    }
    const data = parsed.data;
    const existing = await repo.findSupplierByCode(cloudId, data.supplierCode, executor);
    if (existing) {
      if (strategy === 'reject') {
        return {
          kind: 'rejected',
          message: `Supplier code ${data.supplierCode} already exists. Choose merge or link to continue.`,
        };
      }
      if (strategy === 'link') {
        return { kind: 'linked' };
      }
      await repo.updateSupplier(
        cloudId,
        existing.id,
        {
          name: data.name,
          status: data.status,
          riskTier: data.riskTier,
          ownerId: data.ownerId,
          ...(data.contactName !== undefined ? { contactName: data.contactName } : {}),
          ...(data.contactEmail !== undefined ? { contactEmail: data.contactEmail } : {}),
          updatedAt: timestamp,
        },
        executor,
      );
      return { kind: 'updated' };
    }
    await repo.insertSupplier(
      cloudId,
      {
        id: generateId(),
        supplierCode: data.supplierCode,
        name: data.name,
        status: data.status,
        riskTier: data.riskTier,
        ownerId: data.ownerId,
        ...(data.contactName !== undefined ? { contactName: data.contactName } : {}),
        ...(data.contactEmail !== undefined ? { contactEmail: data.contactEmail } : {}),
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      executor,
    );
    return { kind: 'created' };
  }

  async function resolveCsvTarget(
    cloudId: string,
    row: CsvImportRawRow,
    mapping: Record<string, string>,
    scope: 'part' | 'supplier' | 'process',
    executor: SqlExecutor,
  ): Promise<{ partId?: string; supplierId?: string } | string> {
    if (scope === 'process') {
      return {};
    }
    if (scope === 'part') {
      const direct = valueOf(row, 'partId', mapping);
      if (direct) {
        return { partId: direct };
      }
      const partNumber = valueOf(row, 'partNumber', mapping);
      if (!partNumber) {
        return 'A part-scoped certificate needs a partId or partNumber column.';
      }
      const part = await repo.findPartByNumber(cloudId, partNumber, executor);
      return part ? { partId: part.id } : `Part ${partNumber} was not found.`;
    }
    const direct = valueOf(row, 'supplierId', mapping);
    if (direct) {
      return { supplierId: direct };
    }
    const supplierCode = valueOf(row, 'supplierCode', mapping);
    if (!supplierCode) {
      return 'A supplier-scoped certificate needs a supplierId or supplierCode column.';
    }
    const supplier = await repo.findSupplierByCode(cloudId, supplierCode, executor);
    return supplier ? { supplierId: supplier.id } : `Supplier ${supplierCode} was not found.`;
  }

  async function importCertificationRow(
    cloudId: string,
    accountId: string,
    row: CsvImportRawRow,
    mapping: Record<string, string>,
    strategy: DuplicateStrategy,
    timestamp: string,
    executor: SqlExecutor,
  ): Promise<ImportOutcome> {
    const scopeRaw = valueOf(row, 'scope', mapping);
    if (scopeRaw !== 'part' && scopeRaw !== 'supplier' && scopeRaw !== 'process') {
      return { kind: 'rejected', message: 'scope: Use part, supplier, or process.' };
    }
    const target = await resolveCsvTarget(cloudId, row, mapping, scopeRaw, executor);
    if (typeof target === 'string') {
      return { kind: 'rejected', message: `target: ${target}` };
    }
    const verifiedAtRaw = valueOf(row, 'verifiedAt', mapping);
    const parsed = CreateCertificationInputSchema.safeParse({
      cloudId,
      accountId,
      certificationType: valueOf(row, 'certificationType', mapping),
      certificateNumber: valueOf(row, 'certificateNumber', mapping),
      scope: scopeRaw,
      ...(target.partId ? { partId: target.partId } : {}),
      ...(target.supplierId ? { supplierId: target.supplierId } : {}),
      issuedAt: valueOf(row, 'issuedAt', mapping),
      expiresAt: valueOf(row, 'expiresAt', mapping),
      ...(valueOf(row, 'evidenceUrl', mapping)
        ? { evidenceUrl: valueOf(row, 'evidenceUrl', mapping) }
        : {}),
      ...(verifiedAtRaw
        ? {
            verifiedAt: `${verifiedAtRaw.length === 10 ? `${verifiedAtRaw}T00:00:00.000Z` : verifiedAtRaw}`,
            verifiedBy: valueOf(row, 'verifiedBy', mapping) || accountId,
          }
        : {}),
    });
    if (!parsed.success) {
      return { kind: 'rejected', message: formatRowRejection(parsed.error) };
    }
    const data = parsed.data;
    const targetId = data.scope === 'part' ? data.partId : data.supplierId;
    if (data.scope !== 'process' && !targetId) {
      return { kind: 'rejected', message: 'target: The certificate target could not be resolved.' };
    }
    const status = computeEffectiveCertificationStatus(
      {
        status: 'valid',
        expiresAt: data.expiresAt,
        ...(data.verifiedAt ? { verifiedAt: data.verifiedAt } : {}),
      },
      todayOf(timestamp),
      warningWindowDays,
    );
    const existing = targetId
      ? await repo.findCertificationByNumber(
          cloudId,
          data.certificateNumber,
          data.scope,
          targetId,
          executor,
        )
      : null;
    if (existing) {
      if (strategy === 'reject') {
        return {
          kind: 'rejected',
          message: `Certificate ${data.certificateNumber} already exists for this target. Choose merge or link to continue.`,
        };
      }
      if (strategy === 'link') {
        return { kind: 'linked' };
      }
      await repo.updateCertification(
        cloudId,
        existing.id,
        {
          certificationType: data.certificationType,
          issuedAt: data.issuedAt,
          expiresAt: data.expiresAt,
          status: existing.status === 'revoked' ? 'revoked' : status,
          ...(data.evidenceUrl !== undefined ? { evidenceUrl: data.evidenceUrl } : {}),
          ...(data.verifiedBy !== undefined ? { verifiedBy: data.verifiedBy } : {}),
          ...(data.verifiedAt !== undefined ? { verifiedAt: data.verifiedAt } : {}),
          updatedAt: timestamp,
        },
        executor,
      );
      return { kind: 'updated' };
    }
    await repo.insertCertification(
      cloudId,
      {
        id: generateId(),
        certificationType: data.certificationType,
        certificateNumber: data.certificateNumber,
        scope: data.scope,
        ...(data.partId ? { partId: data.partId } : {}),
        ...(data.supplierId ? { supplierId: data.supplierId } : {}),
        issuedAt: data.issuedAt,
        expiresAt: data.expiresAt,
        status,
        documentStatus: 'accepted',
        ...(data.evidenceUrl !== undefined ? { evidenceUrl: data.evidenceUrl } : {}),
        ...(data.verifiedBy !== undefined ? { verifiedBy: data.verifiedBy } : {}),
        ...(data.verifiedAt !== undefined ? { verifiedAt: data.verifiedAt } : {}),
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      executor,
    );
    return { kind: 'created' };
  }

  async function applyRows(
    cloudId: string,
    accountId: string,
    entityType: RegistryEntityType,
    rows: CsvImportRawRow[],
    mapping: Record<string, string>,
    strategy: DuplicateStrategy,
    timestamp: string,
    executor: SqlExecutor,
  ): Promise<{
    created: number;
    updated: number;
    linked: number;
    rejected: number;
    errors: Array<{ row: number; message: string }>;
  }> {
    let created = 0;
    let updated = 0;
    let linked = 0;
    let rejected = 0;
    const errors: Array<{ row: number; message: string }> = [];

    for (const row of rows) {
      const outcome =
        entityType === 'part'
          ? await importPartRow(cloudId, accountId, row, mapping, strategy, timestamp, executor)
          : entityType === 'supplier'
            ? await importSupplierRow(
                cloudId,
                accountId,
                row,
                mapping,
                strategy,
                timestamp,
                executor,
              )
            : await importCertificationRow(
                cloudId,
                accountId,
                row,
                mapping,
                strategy,
                timestamp,
                executor,
              );

      if (outcome.kind === 'created') created += 1;
      else if (outcome.kind === 'updated') updated += 1;
      else if (outcome.kind === 'linked') linked += 1;
      else {
        rejected += 1;
        if (errors.length < MAX_REPORTED_ROW_ERRORS) {
          errors.push({ row: row.row, message: outcome.message ?? 'Row was rejected.' });
        }
      }
    }

    return { created, updated, linked, rejected, errors };
  }

  return {
    async createPart(rawInput): Promise<Result<PartRecord>> {
      const started = Date.now();
      const parsed = CreatePartInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();

      try {
        const existing = await repo.findPartByNumber(data.cloudId, data.partNumber);
        if (existing) {
          return errorResult(
            'CONFLICT',
            `Part number ${data.partNumber} already exists. Open the existing part or change the number.`,
            { details: [{ path: 'partNumber', message: 'Duplicate part number.' }] },
          );
        }
        const timestamp = now();
        const part: PartRecord = {
          id: generateId(),
          partNumber: data.partNumber,
          name: data.name,
          ...(data.description !== undefined ? { description: data.description } : {}),
          lifecycleStatus: data.lifecycleStatus,
          ownerId: data.ownerId,
          ...(data.jiraIssueKey !== undefined ? { jiraIssueKey: data.jiraIssueKey } : {}),
          ...(data.confluencePageId !== undefined
            ? { confluencePageId: data.confluencePageId }
            : {}),
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await deps.db.withTransaction(async (tx) => {
          await repo.insertPart(data.cloudId, part, tx);
        });
        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId,
          actorId: data.accountId,
          eventId: `registry-record-created:part:${part.id}`,
          event: {
            name: 'registry_record_created',
            payload: { record_id: part.id, record_type: 'part', source: 'manual' },
          },
        });
        logSafely(deps.logger, 'info', 'Part record created.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'registry',
          operation: 'createPart',
          outcome: 'success',
          durationMs: Date.now() - started,
        });
        return { ok: true, value: part };
      } catch {
        logSafely(deps.logger, 'error', 'Part record creation failed.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'registry',
          operation: 'createPart',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - started,
        });
        return errorResult('INTERNAL_ERROR', 'Unable to create the part record.');
      }
    },

    async getPart(rawInput): Promise<Result<PartDetail>> {
      const parsed = GetPartInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, partId, correlationId } = parsed.data;

      try {
        const part =
          (await repo.findPartById(cloudId, partId)) ??
          (await repo.findPartByNumber(cloudId, partId));
        if (!part) return errorResult('NOT_FOUND', 'Part record not found.');
        const [suppliers, openChanges, certifications] = await Promise.all([
          repo.listPartSuppliers(cloudId, part.id),
          repo.listOpenChangesForPart(cloudId, part.id),
          repo.listCertificationsForPart(cloudId, part.id),
        ]);
        const certificationViews = await buildCertificationViews(certifications, todayOf(now()));
        const backing = await buildBackingView(part, cloudId, correlationId ?? generateId());
        return {
          ok: true,
          value: {
            part,
            suppliers,
            openChanges,
            certifications: certificationViews,
            missingSupplier: !suppliers.some((link) => link.status === 'active'),
            backing,
          },
        };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to load the part record.');
      }
    },

    async listParts(rawInput) {
      const parsed = ListPartsInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const result = await repo.listParts(data.cloudId, data);
        const summaries = await repo.listPartSupplierSummaries(
          data.cloudId,
          result.items.map((item) => item.id),
        );
        return {
          ok: true,
          value: {
            items: result.items.map((item) => {
              const summary = summaries.get(item.id);
              return {
                ...item,
                linkedSuppliers: summary?.items ?? [],
                linkedSupplierCount: summary?.total ?? 0,
              };
            }),
            total: result.total,
            limit: data.limit,
            offset: data.offset,
          },
        };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to list part records.');
      }
    },

    async updatePart(rawInput) {
      const parsed = UpdatePartInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findPartById(data.cloudId, data.partId);
        if (!existing) return errorResult('NOT_FOUND', 'Part record not found.');
        if (data.partNumber && data.partNumber !== existing.partNumber) {
          const duplicate = await repo.findPartByNumber(data.cloudId, data.partNumber);
          if (duplicate) {
            return errorResult('CONFLICT', 'Another part already uses that part number.', {
              details: [{ path: 'partNumber', message: 'Duplicate part number.' }],
            });
          }
        }
        const timestamp = now();
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updatePart(
            data.cloudId,
            data.partId,
            {
              ...(data.partNumber !== undefined ? { partNumber: data.partNumber } : {}),
              ...(data.name !== undefined ? { name: data.name } : {}),
              ...(data.description !== undefined ? { description: data.description } : {}),
              ...(data.lifecycleStatus !== undefined
                ? { lifecycleStatus: data.lifecycleStatus }
                : {}),
              ...(data.ownerId !== undefined ? { ownerId: data.ownerId } : {}),
              ...(data.jiraIssueKey !== undefined ? { jiraIssueKey: data.jiraIssueKey } : {}),
              ...(data.confluencePageId !== undefined
                ? { confluencePageId: data.confluencePageId }
                : {}),
              updatedAt: timestamp,
            },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Part record not found.');
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to update the part record.');
      }
    },

    async deletePart(rawInput) {
      const parsed = DeletePartInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findPartById(data.cloudId, data.partId);
        if (!existing) return errorResult('NOT_FOUND', 'Part record not found.');
        if ((await repo.countChangesForPart(data.cloudId, data.partId)) > 0) {
          return errorResult(
            'CONFLICT',
            'This part is referenced by change records. Mark it obsolete instead of deleting it.',
          );
        }
        if ((await repo.countCertificationsForPart(data.cloudId, data.partId)) > 0) {
          return errorResult(
            'CONFLICT',
            'Remove or reassign this part’s certifications before deleting it.',
          );
        }
        await deps.db.withTransaction(async (tx) => {
          await repo.deleteLinksForPart(data.cloudId, data.partId, tx);
          await repo.deletePart(data.cloudId, data.partId, tx);
        });
        return { ok: true, value: { deleted: true, partId: data.partId } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to delete the part record.');
      }
    },

    async linkPartBacking(rawInput) {
      const parsed = LinkPartBackingInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      if (!deps.backingLinks) {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'Jira and Confluence record creation is not available right now.',
        );
      }
      try {
        const existing = await repo.findPartById(data.cloudId, data.partId);
        if (!existing) return errorResult('NOT_FOUND', 'Part record not found.');
        const link = await deps.backingLinks.createBackingLink({
          cloudId: data.cloudId,
          accountId: data.accountId,
          correlationId: data.correlationId ?? generateId(),
          target: data.target,
          recordType: 'part',
          recordId: existing.id,
          displayName: `${existing.partNumber} ${existing.name}`.trim(),
          ...(existing.description ? { description: existing.description } : {}),
        });
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updatePart(
            data.cloudId,
            data.partId,
            {
              ...(link.jiraIssueKey !== undefined ? { jiraIssueKey: link.jiraIssueKey } : {}),
              ...(link.confluencePageId !== undefined
                ? { confluencePageId: link.confluencePageId }
                : {}),
              updatedAt: now(),
            },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Part record not found.');
        return { ok: true, value: updated };
      } catch {
        return errorResult('DEPENDENCY_UNAVAILABLE', 'Unable to create the backing record.');
      }
    },

    async attachPartBacking(rawInput) {
      const started = Date.now();
      const parsed = AttachPartBackingInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      if (!deps.backingLinks) {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'Jira and Confluence backing records are not available right now.',
        );
      }
      try {
        const existing = await repo.findPartById(data.cloudId, data.partId);
        if (!existing) return errorResult('NOT_FOUND', 'Part record not found.');

        const details: Array<{ path: string; message: string }> = [];
        const patch: {
          jiraIssueKey?: string | null;
          confluencePageId?: string | null;
          updatedAt: string;
        } = { updatedAt: now() };

        // FEAT-009: an entered reference must resolve; a deleted backing item is rejected
        // instead of being stored as if it existed.
        if (data.jiraIssueKey !== undefined) {
          if (data.jiraIssueKey === null) {
            patch.jiraIssueKey = null;
          } else {
            let reachability: BackingReachability;
            try {
              ({ reachability } = await deps.backingLinks.resolveBackingReference({
                cloudId: data.cloudId,
                correlationId,
                target: 'jira',
                reference: data.jiraIssueKey,
              }));
            } catch {
              return errorResult(
                'DEPENDENCY_UNAVAILABLE',
                'Unable to verify the Jira issue right now.',
              );
            }
            if (reachability === 'missing') {
              details.push({
                path: 'jiraIssueKey',
                message: 'That Jira issue could not be found. Check the key and try again.',
              });
            } else {
              patch.jiraIssueKey = data.jiraIssueKey;
            }
          }
        }

        if (data.confluencePageId !== undefined) {
          if (data.confluencePageId === null) {
            patch.confluencePageId = null;
          } else {
            let reachability: BackingReachability;
            try {
              ({ reachability } = await deps.backingLinks.resolveBackingReference({
                cloudId: data.cloudId,
                correlationId,
                target: 'confluence',
                reference: data.confluencePageId,
              }));
            } catch {
              return errorResult(
                'DEPENDENCY_UNAVAILABLE',
                'Unable to verify the Confluence page right now.',
              );
            }
            if (reachability === 'missing') {
              details.push({
                path: 'confluencePageId',
                message:
                  'That Confluence page could not be found. Check the identifier and try again.',
              });
            } else {
              patch.confluencePageId = data.confluencePageId;
            }
          }
        }

        if (details.length > 0) {
          return errorResult('VALIDATION_ERROR', 'The backing record could not be resolved.', {
            details,
          });
        }

        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updatePart(data.cloudId, data.partId, patch, tx),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Part record not found.');
        logSafely(deps.logger, 'info', 'Part backing record attached.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'registry',
          operation: 'attachPartBacking',
          outcome: 'success',
          durationMs: Date.now() - started,
        });
        return { ok: true, value: updated };
      } catch {
        logSafely(deps.logger, 'error', 'Part backing record attachment failed.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'registry',
          operation: 'attachPartBacking',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - started,
        });
        return errorResult('INTERNAL_ERROR', 'Unable to attach the backing record.');
      }
    },

    async createSupplier(rawInput) {
      const parsed = CreateSupplierInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findSupplierByCode(data.cloudId, data.supplierCode);
        if (existing) {
          return errorResult(
            'CONFLICT',
            `Supplier code ${data.supplierCode} already exists. Open the existing supplier or change the code.`,
            { details: [{ path: 'supplierCode', message: 'Duplicate supplier code.' }] },
          );
        }
        const timestamp = now();
        const supplier: SupplierRecord = {
          id: generateId(),
          supplierCode: data.supplierCode,
          name: data.name,
          status: data.status,
          riskTier: data.riskTier,
          ownerId: data.ownerId,
          ...(data.jiraIssueKey !== undefined ? { jiraIssueKey: data.jiraIssueKey } : {}),
          ...(data.confluencePageId !== undefined
            ? { confluencePageId: data.confluencePageId }
            : {}),
          ...(data.contactName !== undefined ? { contactName: data.contactName } : {}),
          ...(data.contactEmail !== undefined ? { contactEmail: data.contactEmail } : {}),
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await deps.db.withTransaction(async (tx) => {
          await repo.insertSupplier(data.cloudId, supplier, tx);
        });
        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId: data.correlationId ?? generateId(),
          actorId: data.accountId,
          eventId: `registry-record-created:supplier:${supplier.id}`,
          event: {
            name: 'registry_record_created',
            payload: { record_id: supplier.id, record_type: 'supplier', source: 'manual' },
          },
        });
        return { ok: true, value: supplier };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to create the supplier record.');
      }
    },

    async getSupplier(rawInput): Promise<Result<SupplierDetail>> {
      const parsed = GetSupplierInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, supplierId, correlationId } = parsed.data;
      try {
        const supplier = await repo.findSupplierById(cloudId, supplierId);
        if (!supplier) return errorResult('NOT_FOUND', 'Supplier record not found.');
        const [parts, certifications] = await Promise.all([
          repo.listSupplierParts(cloudId, supplierId),
          repo.listCertificationsForSupplier(cloudId, supplierId),
        ]);
        const today = todayOf(now());
        const certificationViews = await buildCertificationViews(certifications, today);
        const backing = await buildBackingView(supplier, cloudId, correlationId ?? generateId());
        return {
          ok: true,
          value: {
            supplier,
            parts,
            certifications: certificationViews,
            // FEAT-010: Expired and Incorrect document each make the supplier At risk;
            // a Superseded certificate keeps its flag for the record but never sets risk.
            atRisk: certificationViews.some(
              (certification) =>
                certification.effectiveStatus !== 'superseded' &&
                (certification.effectiveStatus === 'expired' ||
                  certification.documentStatus === 'incorrect'),
            ),
            backing,
          },
        };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to load the supplier record.');
      }
    },

    async listSuppliers(rawInput) {
      const parsed = ListSuppliersInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const result = await repo.listSuppliers(data.cloudId, data);
        const summaries = await repo.listSupplierPartSummaries(
          data.cloudId,
          result.items.map((item) => item.id),
        );
        return {
          ok: true,
          value: {
            items: result.items.map((item) => {
              const summary = summaries.get(item.id);
              return {
                ...item,
                linkedParts: summary?.items ?? [],
                linkedPartCount: summary?.total ?? 0,
              };
            }),
            total: result.total,
            limit: data.limit,
            offset: data.offset,
          },
        };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to list supplier records.');
      }
    },

    async updateSupplier(rawInput) {
      const parsed = UpdateSupplierInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findSupplierById(data.cloudId, data.supplierId);
        if (!existing) return errorResult('NOT_FOUND', 'Supplier record not found.');
        if (data.supplierCode && data.supplierCode !== existing.supplierCode) {
          const duplicate = await repo.findSupplierByCode(data.cloudId, data.supplierCode);
          if (duplicate) {
            return errorResult('CONFLICT', 'Another supplier already uses that supplier code.', {
              details: [{ path: 'supplierCode', message: 'Duplicate supplier code.' }],
            });
          }
        }
        const timestamp = now();
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updateSupplier(
            data.cloudId,
            data.supplierId,
            {
              ...(data.supplierCode !== undefined ? { supplierCode: data.supplierCode } : {}),
              ...(data.name !== undefined ? { name: data.name } : {}),
              ...(data.status !== undefined ? { status: data.status } : {}),
              ...(data.riskTier !== undefined ? { riskTier: data.riskTier } : {}),
              ...(data.ownerId !== undefined ? { ownerId: data.ownerId } : {}),
              ...(data.jiraIssueKey !== undefined ? { jiraIssueKey: data.jiraIssueKey } : {}),
              ...(data.confluencePageId !== undefined
                ? { confluencePageId: data.confluencePageId }
                : {}),
              ...(data.contactName !== undefined ? { contactName: data.contactName } : {}),
              ...(data.contactEmail !== undefined ? { contactEmail: data.contactEmail } : {}),
              updatedAt: timestamp,
            },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Supplier record not found.');
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to update the supplier record.');
      }
    },

    async deleteSupplier(rawInput) {
      const parsed = DeleteSupplierInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findSupplierById(data.cloudId, data.supplierId);
        if (!existing) return errorResult('NOT_FOUND', 'Supplier record not found.');
        if ((await repo.countCertificationsForSupplier(data.cloudId, data.supplierId)) > 0) {
          return errorResult(
            'CONFLICT',
            'Remove or reassign this supplier’s certifications before deleting it.',
          );
        }
        // FEAT-009: removing the supplier removes its links, leaving parts Missing supplier.
        await deps.db.withTransaction(async (tx) => {
          await repo.deleteLinksForSupplier(data.cloudId, data.supplierId, tx);
          await repo.deleteSupplier(data.cloudId, data.supplierId, tx);
        });
        return { ok: true, value: { deleted: true, supplierId: data.supplierId } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to delete the supplier record.');
      }
    },

    async linkSupplierBacking(rawInput) {
      const started = Date.now();
      const parsed = LinkSupplierBackingInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      if (!deps.backingLinks) {
        return errorResult(
          'DEPENDENCY_UNAVAILABLE',
          'Jira and Confluence backing records are not available right now.',
        );
      }
      try {
        const existing = await repo.findSupplierById(data.cloudId, data.supplierId);
        if (!existing) return errorResult('NOT_FOUND', 'Supplier record not found.');

        const details: Array<{ path: string; message: string }> = [];
        const patch: {
          jiraIssueKey?: string | null;
          confluencePageId?: string | null;
          updatedAt: string;
        } = { updatedAt: now() };

        // FEAT-009: an entered reference must resolve; a deleted backing item is rejected
        // instead of being stored as if it existed.
        if (data.jiraIssueKey !== undefined) {
          if (data.jiraIssueKey === null) {
            patch.jiraIssueKey = null;
          } else {
            let reachability: BackingReachability;
            try {
              ({ reachability } = await deps.backingLinks.resolveBackingReference({
                cloudId: data.cloudId,
                correlationId,
                target: 'jira',
                reference: data.jiraIssueKey,
              }));
            } catch {
              return errorResult(
                'DEPENDENCY_UNAVAILABLE',
                'Unable to verify the Jira issue right now.',
              );
            }
            if (reachability === 'missing') {
              details.push({
                path: 'jiraIssueKey',
                message: 'That Jira issue could not be found. Check the key and try again.',
              });
            } else {
              patch.jiraIssueKey = data.jiraIssueKey;
            }
          }
        }

        if (data.confluencePageId !== undefined) {
          if (data.confluencePageId === null) {
            patch.confluencePageId = null;
          } else {
            let reachability: BackingReachability;
            try {
              ({ reachability } = await deps.backingLinks.resolveBackingReference({
                cloudId: data.cloudId,
                correlationId,
                target: 'confluence',
                reference: data.confluencePageId,
              }));
            } catch {
              return errorResult(
                'DEPENDENCY_UNAVAILABLE',
                'Unable to verify the Confluence page right now.',
              );
            }
            if (reachability === 'missing') {
              details.push({
                path: 'confluencePageId',
                message:
                  'That Confluence page could not be found. Check the identifier and try again.',
              });
            } else {
              patch.confluencePageId = data.confluencePageId;
            }
          }
        }

        if (details.length > 0) {
          return errorResult('VALIDATION_ERROR', 'The backing record could not be resolved.', {
            details,
          });
        }

        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updateSupplier(data.cloudId, data.supplierId, patch, tx),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Supplier record not found.');
        logSafely(deps.logger, 'info', 'Supplier backing record attached.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'registry',
          operation: 'linkSupplierBacking',
          outcome: 'success',
          durationMs: Date.now() - started,
        });
        return { ok: true, value: updated };
      } catch {
        logSafely(deps.logger, 'error', 'Supplier backing record attachment failed.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'registry',
          operation: 'linkSupplierBacking',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - started,
        });
        return errorResult('INTERNAL_ERROR', 'Unable to attach the backing record.');
      }
    },

    async linkSupplier(rawInput) {
      const parsed = LinkSupplierInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const part = await repo.findPartById(data.cloudId, data.partId);
        if (!part) return errorResult('NOT_FOUND', 'Part record not found.');

        const linkResult = await deps.db.withTransaction(async (tx) => {
          let supplierId = data.supplierId;
          if (data.supplier) {
            const duplicate = await repo.findSupplierByCode(
              data.cloudId,
              data.supplier.supplierCode,
              tx,
            );
            if (duplicate) {
              return errorResult(
                'CONFLICT',
                `Supplier code ${data.supplier.supplierCode} already exists. Select the existing supplier instead.`,
                { details: [{ path: 'supplier', message: 'Duplicate supplier code.' }] },
              );
            }
            const timestamp = now();
            supplierId = generateId();
            await repo.insertSupplier(
              data.cloudId,
              {
                id: supplierId,
                supplierCode: data.supplier.supplierCode,
                name: data.supplier.name,
                status: data.supplier.status,
                riskTier: data.supplier.riskTier,
                ownerId: data.supplier.ownerId,
                ...(data.supplier.contactName !== undefined
                  ? { contactName: data.supplier.contactName }
                  : {}),
                ...(data.supplier.contactEmail !== undefined
                  ? { contactEmail: data.supplier.contactEmail }
                  : {}),
                createdAt: timestamp,
                updatedAt: timestamp,
              },
              tx,
            );
          } else if (supplierId) {
            const supplier = await repo.findSupplierById(data.cloudId, supplierId, tx);
            if (!supplier) {
              return errorResult('NOT_FOUND', 'Supplier record not found.');
            }
          } else {
            return errorResult('VALIDATION_ERROR', 'Select or create a supplier first.');
          }

          const existingLink = await repo.findLinkByPair(data.cloudId, data.partId, supplierId, tx);
          if (existingLink) {
            if (data.status === 'active' && existingLink.status === 'inactive') {
              const updated = await repo.updateLink(
                data.cloudId,
                existingLink.id,
                {
                  role: data.role,
                  status: 'active',
                  ...(data.approvedAt !== undefined ? { approvedAt: data.approvedAt } : {}),
                },
                tx,
              );
              return updated
                ? { ok: true as const, value: updated }
                : errorResult('NOT_FOUND', 'Supplier link not found.');
            }
            return errorResult('CONFLICT', 'That supplier is already linked to this part.');
          }

          const link = {
            id: generateId(),
            partId: data.partId,
            supplierId,
            role: data.role,
            status: data.status,
            ...(data.approvedAt !== undefined ? { approvedAt: data.approvedAt } : {}),
            createdAt: now(),
          };
          await repo.insertLink(data.cloudId, link, tx);
          return { ok: true as const, value: link };
        });
        if (linkResult.ok) {
          await emitSafely(deps.analytics, {
            cloudId: data.cloudId,
            correlationId: data.correlationId ?? generateId(),
            actorId: data.accountId,
            eventId: `registry-record-created:link:${linkResult.value.id}`,
            event: {
              name: 'registry_record_created',
              payload: {
                record_id: linkResult.value.id,
                record_type: 'part_supplier_link',
                source: 'manual',
              },
            },
          });
        }
        return linkResult;
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to link the supplier.');
      }
    },

    async unlinkSupplier(rawInput) {
      const parsed = UnlinkSupplierInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const link = await repo.findLinkById(data.cloudId, data.linkId);
        if (!link) return errorResult('NOT_FOUND', 'Supplier link not found.');
        await deps.db.withTransaction(async (tx) => {
          await repo.deleteLink(data.cloudId, data.linkId, tx);
        });
        return { ok: true, value: { deleted: true, linkId: data.linkId } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to remove the supplier link.');
      }
    },

    async createCertification(rawInput) {
      const parsed = CreateCertificationInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        if (data.partId && !(await repo.findPartById(data.cloudId, data.partId))) {
          return errorResult('VALIDATION_ERROR', 'The certificate’s part does not exist.', {
            details: [{ path: 'partId', message: 'Part not found for this installation.' }],
          });
        }
        if (data.supplierId && !(await repo.findSupplierById(data.cloudId, data.supplierId))) {
          return errorResult('VALIDATION_ERROR', 'The certificate’s supplier does not exist.', {
            details: [{ path: 'supplierId', message: 'Supplier not found for this installation.' }],
          });
        }
        const targetId = data.scope === 'part' ? data.partId : data.supplierId;
        if (targetId) {
          const duplicate = await repo.findCertificationByNumber(
            data.cloudId,
            data.certificateNumber,
            data.scope,
            targetId,
          );
          if (duplicate) {
            return errorResult(
              'CONFLICT',
              `Certificate ${data.certificateNumber} already exists for this ${data.scope}.`,
              { details: [{ path: 'certificateNumber', message: 'Duplicate certificate.' }] },
            );
          }
        }
        const timestamp = now();
        const requested = data.status;
        const status: CertificationStatus =
          requested === 'revoked' || requested === 'unverified'
            ? requested
            : computeEffectiveCertificationStatus(
                {
                  status: 'valid',
                  expiresAt: data.expiresAt,
                  ...(data.verifiedAt ? { verifiedAt: data.verifiedAt } : {}),
                },
                todayOf(timestamp),
                warningWindowDays,
              );
        const certification: CertificationRecord = {
          id: generateId(),
          certificationType: data.certificationType,
          certificateNumber: data.certificateNumber,
          scope: data.scope,
          ...(data.partId ? { partId: data.partId } : {}),
          ...(data.supplierId ? { supplierId: data.supplierId } : {}),
          issuedAt: data.issuedAt,
          expiresAt: data.expiresAt,
          status,
          documentStatus: 'accepted',
          ...(data.evidenceUrl !== undefined ? { evidenceUrl: data.evidenceUrl } : {}),
          ...(data.verifiedBy !== undefined ? { verifiedBy: data.verifiedBy } : {}),
          ...(data.verifiedAt !== undefined ? { verifiedAt: data.verifiedAt } : {}),
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await deps.db.withTransaction(async (tx) => {
          await repo.insertCertification(data.cloudId, certification, tx);
        });
        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId: data.correlationId ?? generateId(),
          actorId: data.accountId,
          eventId: `registry-record-created:certification:${certification.id}`,
          event: {
            name: 'registry_record_created',
            payload: {
              record_id: certification.id,
              record_type: 'certification',
              source: 'manual',
            },
          },
        });
        return { ok: true, value: certification };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to create the certificate record.');
      }
    },

    async getCertification(rawInput) {
      const parsed = GetCertificationInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const { cloudId, certificationId } = parsed.data;
      try {
        const certification = await repo.findCertificationById(cloudId, certificationId);
        if (!certification) return errorResult('NOT_FOUND', 'Certificate record not found.');
        const [supplier, part, linkedChanges] = await Promise.all([
          certification.supplierId
            ? repo.findSupplierById(cloudId, certification.supplierId)
            : Promise.resolve(null),
          certification.partId
            ? repo.findPartById(cloudId, certification.partId)
            : Promise.resolve(null),
          certification.scope === 'part' && certification.partId
            ? repo.listOpenChangesForPart(cloudId, certification.partId)
            : certification.scope === 'supplier' && certification.supplierId
              ? repo.listOpenChangesForSupplier(cloudId, certification.supplierId)
              : Promise.resolve([]),
        ]);
        return {
          ok: true,
          value: {
            certification: certificationView(certification, todayOf(now())),
            ...(supplier ? { supplier } : {}),
            ...(part ? { part } : {}),
            linkedChanges,
          },
        };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to load the certificate record.');
      }
    },

    async listCertifications(rawInput) {
      const parsed = ListCertificationsInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const today = todayOf(now());
        const warningUntil = new Date(
          new Date(`${today}T00:00:00.000Z`).valueOf() + warningWindowDays * 86_400_000,
        )
          .toISOString()
          .slice(0, 10);
        const result = await repo.listCertifications(data.cloudId, {
          ...data,
          today,
          warningUntil,
          ...(data.expiringWithinDays !== undefined
            ? {
                expiresFrom: today,
                expiresTo: new Date(
                  new Date(`${today}T00:00:00.000Z`).valueOf() +
                    data.expiringWithinDays * 86_400_000,
                )
                  .toISOString()
                  .slice(0, 10),
              }
            : {}),
        });
        const views = await buildCertificationViews(result.items, today);
        return {
          ok: true,
          value: { items: views, total: result.total, limit: data.limit, offset: data.offset },
        };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to list certificates.');
      }
    },

    async updateCertification(rawInput) {
      const parsed = UpdateCertificationInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findCertificationById(data.cloudId, data.certificationId);
        if (!existing) return errorResult('NOT_FOUND', 'Certificate record not found.');
        if (existing.status === 'superseded') {
          return errorResult(
            'CONFLICT',
            'A superseded certificate is read-only. Renew the current certificate instead.',
          );
        }
        const nextStatus = data.status ?? existing.status;
        if (existing.status === 'revoked' && nextStatus !== 'revoked' && !data.evidenceUrl) {
          return errorResult(
            'CONFLICT',
            'A revoked certificate cannot return to Valid without a new evidence record.',
            { details: [{ path: 'evidenceUrl', message: 'Provide replacement evidence.' }] },
          );
        }
        const scope = data.scope ?? existing.scope;
        const partId = data.partId !== undefined ? (data.partId ?? undefined) : existing.partId;
        const supplierId =
          data.supplierId !== undefined ? (data.supplierId ?? undefined) : existing.supplierId;
        if (scope === 'part' && !partId) {
          return errorResult(
            'VALIDATION_ERROR',
            'A part-scoped certificate must reference a part.',
            {
              details: [{ path: 'partId', message: 'A part is required.' }],
            },
          );
        }
        if (scope === 'supplier' && !supplierId) {
          return errorResult(
            'VALIDATION_ERROR',
            'A supplier-scoped certificate must reference a supplier.',
            { details: [{ path: 'supplierId', message: 'A supplier is required.' }] },
          );
        }
        if (partId && !(await repo.findPartById(data.cloudId, partId))) {
          return errorResult('VALIDATION_ERROR', 'The certificate’s part does not exist.', {
            details: [{ path: 'partId', message: 'Part not found.' }],
          });
        }
        if (supplierId && !(await repo.findSupplierById(data.cloudId, supplierId))) {
          return errorResult('VALIDATION_ERROR', 'The certificate’s supplier does not exist.', {
            details: [{ path: 'supplierId', message: 'Supplier not found.' }],
          });
        }
        const issuedAt = data.issuedAt ?? existing.issuedAt;
        const expiresAt = data.expiresAt ?? existing.expiresAt;
        if (issuedAt > expiresAt) {
          return errorResult(
            'VALIDATION_ERROR',
            'Expiry date must be on or after the issue date.',
            {
              details: [{ path: 'expiresAt', message: 'Expiry must follow the issue date.' }],
            },
          );
        }
        const verifiedBy =
          data.verifiedBy !== undefined ? (data.verifiedBy ?? undefined) : existing.verifiedBy;
        const verifiedAt =
          data.verifiedAt !== undefined ? (data.verifiedAt ?? undefined) : existing.verifiedAt;
        const timestamp = now();
        const status: CertificationStatus =
          data.status !== undefined && data.status !== 'unverified'
            ? data.status
            : computeEffectiveCertificationStatus(
                {
                  status: data.status ?? existing.status,
                  expiresAt,
                  ...(verifiedAt ? { verifiedAt } : {}),
                },
                todayOf(timestamp),
                warningWindowDays,
              );
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updateCertification(
            data.cloudId,
            data.certificationId,
            {
              ...(data.certificationType !== undefined
                ? { certificationType: data.certificationType }
                : {}),
              ...(data.certificateNumber !== undefined
                ? { certificateNumber: data.certificateNumber }
                : {}),
              scope,
              partId: partId ?? null,
              supplierId: supplierId ?? null,
              issuedAt,
              expiresAt,
              status,
              ...(data.evidenceUrl !== undefined ? { evidenceUrl: data.evidenceUrl } : {}),
              ...(verifiedBy !== undefined ? { verifiedBy } : {}),
              ...(verifiedAt !== undefined ? { verifiedAt } : {}),
              updatedAt: timestamp,
            },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Certificate record not found.');
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to update the certificate record.');
      }
    },

    async deleteCertification(rawInput) {
      const parsed = DeleteCertificationInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findCertificationById(data.cloudId, data.certificationId);
        if (!existing) return errorResult('NOT_FOUND', 'Certificate record not found.');
        if (existing.status === 'superseded') {
          return errorResult('CONFLICT', 'A superseded certificate is retained for history.');
        }
        await deps.db.withTransaction(async (tx) => {
          await repo.deleteCertification(data.cloudId, data.certificationId, tx);
        });
        return { ok: true, value: { deleted: true, certificationId: data.certificationId } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to delete the certificate record.');
      }
    },

    async renewCertification(rawInput) {
      const parsed = RenewCertificationInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const prior = await repo.findCertificationById(data.cloudId, data.certificationId);
        if (!prior) return errorResult('NOT_FOUND', 'Certificate record not found.');
        if (prior.status === 'superseded') {
          return errorResult('CONFLICT', 'This certificate has already been renewed.');
        }
        const scope = data.scope ?? prior.scope;
        const certificationType = data.certificationType ?? prior.certificationType;
        const partId = data.partId !== undefined ? (data.partId ?? undefined) : prior.partId;
        const supplierId =
          data.supplierId !== undefined ? (data.supplierId ?? undefined) : prior.supplierId;

        // FEAT-010: a certificate for the wrong facility or supplier is Incorrect document
        // and the prior certificate must not be superseded.
        const typeMismatch = certificationType !== prior.certificationType;
        const scopeMismatch = scope !== prior.scope;
        const targetMismatch =
          (prior.scope === 'part' && partId !== prior.partId) ||
          (prior.scope === 'supplier' && supplierId !== prior.supplierId);
        if (typeMismatch || scopeMismatch || targetMismatch) {
          return errorResult(
            'VALIDATION_ERROR',
            'Incorrect document. The renewed certificate must match the certificate type and the same supplier or part it replaces.',
            {
              details: [
                {
                  path: 'certificationType',
                  message: 'The certificate does not match the record it replaces.',
                },
              ],
            },
          );
        }
        if (partId && !(await repo.findPartById(data.cloudId, partId))) {
          return errorResult('VALIDATION_ERROR', 'The certificate’s part does not exist.', {
            details: [{ path: 'partId', message: 'Part not found.' }],
          });
        }
        if (supplierId && !(await repo.findSupplierById(data.cloudId, supplierId))) {
          return errorResult('VALIDATION_ERROR', 'The certificate’s supplier does not exist.', {
            details: [{ path: 'supplierId', message: 'Supplier not found.' }],
          });
        }
        const timestamp = now();
        const verifiedBy = data.verifiedBy ?? data.accountId;
        const verifiedAt = data.verifiedAt ?? timestamp;
        const status = computeEffectiveCertificationStatus(
          { status: 'valid', expiresAt: data.expiresAt, verifiedAt },
          todayOf(timestamp),
          warningWindowDays,
        );
        const renewed: CertificationRecord = {
          id: generateId(),
          certificationType,
          certificateNumber: data.certificateNumber,
          scope,
          ...(partId ? { partId } : {}),
          ...(supplierId ? { supplierId } : {}),
          issuedAt: data.issuedAt,
          expiresAt: data.expiresAt,
          status,
          documentStatus: 'accepted',
          evidenceUrl: data.evidenceUrl,
          verifiedBy,
          verifiedAt,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await deps.db.withTransaction(async (tx) => {
          await repo.insertCertification(data.cloudId, renewed, tx);
          await repo.updateCertification(
            data.cloudId,
            prior.id,
            { status: 'superseded', updatedAt: timestamp },
            tx,
          );
        });
        // FEAT-012: a renewal notifies at the moment it happens, not on the next sweep.
        // Notification failure never reverses the committed renewal.
        if (deps.notifications) {
          try {
            await deps.notifications.certificationRenewed({
              cloudId: data.cloudId,
              correlationId: data.correlationId ?? generateId(),
              certificationId: renewed.id,
            });
          } catch {
            // The renewal and its supersession are already committed.
          }
        }
        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId: data.correlationId ?? generateId(),
          actorId: data.accountId,
          eventId: `certification-renewed:${renewed.id}`,
          event: {
            name: 'certification_renewed',
            payload: {
              certification_id: renewed.id,
              certification_type: renewed.certificationType,
              scope: renewed.scope,
              previous_status: prior.status,
              renewed_before_expiry: Date.parse(prior.expiresAt) > Date.parse(timestamp),
            },
          },
        });
        return { ok: true, value: renewed };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to renew the certificate.');
      }
    },

    async revokeCertification(rawInput) {
      const parsed = RevokeCertificationInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findCertificationById(data.cloudId, data.certificationId);
        if (!existing) return errorResult('NOT_FOUND', 'Certificate record not found.');
        if (existing.status === 'superseded') {
          return errorResult('CONFLICT', 'A superseded certificate cannot be revoked.');
        }
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updateCertification(
            data.cloudId,
            data.certificationId,
            { status: 'revoked', updatedAt: now() },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Certificate record not found.');
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to revoke the certificate.');
      }
    },

    async verifyCertification(rawInput) {
      const parsed = VerifyCertificationInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findCertificationById(data.cloudId, data.certificationId);
        if (!existing) return errorResult('NOT_FOUND', 'Certificate record not found.');
        if (existing.status === 'revoked' || existing.status === 'superseded') {
          return errorResult('CONFLICT', 'A revoked or superseded certificate cannot be verified.');
        }
        const timestamp = now();
        const verifiedAt = timestamp;
        const status = computeEffectiveCertificationStatus(
          { status: 'valid', expiresAt: existing.expiresAt, verifiedAt },
          todayOf(timestamp),
          warningWindowDays,
        );
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updateCertification(
            data.cloudId,
            data.certificationId,
            {
              status,
              verifiedBy: data.accountId,
              verifiedAt,
              ...(data.evidenceUrl !== undefined ? { evidenceUrl: data.evidenceUrl } : {}),
              updatedAt: timestamp,
            },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Certificate record not found.');
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to verify the certificate.');
      }
    },

    async flagCertificationDocument(rawInput) {
      const parsed = FlagCertificationDocumentInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findCertificationById(data.cloudId, data.certificationId);
        if (!existing) return errorResult('NOT_FOUND', 'Certificate record not found.');
        if (existing.status === 'superseded') {
          return errorResult(
            'CONFLICT',
            'A superseded certificate is read-only. Flag the current certificate instead.',
          );
        }
        if (
          deps.certificationAccess &&
          !(await deps.certificationAccess.canEditCertification({
            cloudId: data.cloudId,
            accountId: data.accountId,
            certificationId: data.certificationId,
          }))
        ) {
          return errorResult('FORBIDDEN', 'You do not have permission to review this certificate.');
        }
        const timestamp = now();
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updateCertification(
            data.cloudId,
            data.certificationId,
            {
              documentStatus: 'incorrect',
              documentIssue: data.documentIssue,
              documentIssueNote: data.documentIssueNote ?? null,
              documentFlaggedBy: data.accountId,
              documentFlaggedAt: timestamp,
              updatedAt: timestamp,
            },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Certificate record not found.');
        await emitSafely(deps.analytics, {
          cloudId: data.cloudId,
          correlationId: data.correlationId ?? generateId(),
          actorId: data.accountId,
          eventId: `certification-flagged:${updated.id}:${updated.documentFlaggedAt ?? timestamp}`,
          event: {
            name: 'certification_flagged',
            payload: {
              certification_id: updated.id,
              certification_type: updated.certificationType,
              scope: updated.scope,
              document_issue: data.documentIssue,
            },
          },
        });
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to flag the certificate document.');
      }
    },

    async clearCertificationDocument(rawInput) {
      const parsed = ClearCertificationDocumentInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const existing = await repo.findCertificationById(data.cloudId, data.certificationId);
        if (!existing) return errorResult('NOT_FOUND', 'Certificate record not found.');
        if (existing.documentStatus !== 'incorrect') {
          return errorResult(
            'CONFLICT',
            'This certificate is not flagged as an incorrect document.',
          );
        }
        if (
          deps.certificationAccess &&
          !(await deps.certificationAccess.canEditCertification({
            cloudId: data.cloudId,
            accountId: data.accountId,
            certificationId: data.certificationId,
          }))
        ) {
          return errorResult('FORBIDDEN', 'You do not have permission to review this certificate.');
        }
        // FEAT-010: clearing needs replacement evidence plus a new verification; editing the
        // reason or removing evidence never clears the flag.
        if (existing.evidenceUrl && existing.evidenceUrl === data.evidenceUrl) {
          return errorResult('VALIDATION_ERROR', 'Attach replacement evidence to clear the flag.', {
            details: [
              {
                path: 'evidenceUrl',
                message: 'The replacement evidence must differ from the flagged evidence.',
              },
            ],
          });
        }
        const timestamp = now();
        const updated = await deps.db.withTransaction(async (tx) =>
          repo.updateCertification(
            data.cloudId,
            data.certificationId,
            {
              evidenceUrl: data.evidenceUrl,
              verifiedBy: data.accountId,
              verifiedAt: timestamp,
              documentStatus: 'accepted',
              documentIssue: null,
              documentIssueNote: null,
              documentFlaggedBy: null,
              documentFlaggedAt: null,
              updatedAt: timestamp,
            },
            tx,
          ),
        );
        if (!updated) return errorResult('NOT_FOUND', 'Certificate record not found.');
        return { ok: true, value: updated };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to clear the incorrect-document flag.');
      }
    },

    async getWatchlist(rawInput) {
      const parsed = GetWatchlistInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      try {
        const today = todayOf(now());
        const listed = await repo.listCertifications(data.cloudId, {
          ...(data.certificationType ? { certificationType: data.certificationType } : {}),
          ...(data.scope ? { scope: data.scope } : {}),
          ...(data.expiresFrom ? { expiresFrom: data.expiresFrom } : {}),
          ...(data.expiresTo ? { expiresTo: data.expiresTo } : {}),
          limit: 5000,
          offset: 0,
        });
        const views = await buildCertificationViews(listed.items, today);
        const supplierCache = new Map<string, SupplierRecord | null>();
        const partCache = new Map<string, PartRecord | null>();

        const items: WatchlistItem[] = [];
        for (const certification of views) {
          if (data.status && data.status !== certification.effectiveStatus) {
            continue;
          }
          // FEAT-010: an incorrect certificate keeps its expiry state but never counts as Valid.
          if (data.status === 'valid' && certification.documentStatus === 'incorrect') {
            continue;
          }
          if (data.documentStatus && data.documentStatus !== certification.documentStatus) {
            continue;
          }
          let supplierName: string | undefined;
          let supplierCode: string | undefined;
          if (certification.supplierId) {
            if (!supplierCache.has(certification.supplierId)) {
              supplierCache.set(
                certification.supplierId,
                await repo.findSupplierById(data.cloudId, certification.supplierId),
              );
            }
            const supplier = supplierCache.get(certification.supplierId);
            supplierName = supplier?.name;
            supplierCode = supplier?.supplierCode;
          }
          let partNumber: string | undefined;
          if (certification.partId) {
            if (!partCache.has(certification.partId)) {
              partCache.set(
                certification.partId,
                await repo.findPartById(data.cloudId, certification.partId),
              );
            }
            partNumber = partCache.get(certification.partId)?.partNumber;
          }
          items.push({
            status: certification.effectiveStatus,
            effectiveStatus: certification.effectiveStatus,
            documentStatus: certification.documentStatus,
            certification,
            supplierId: certification.supplierId ?? '',
            ...(supplierCode ? { supplierCode } : {}),
            ...(supplierName ? { supplierName } : {}),
            ...(certification.partId ? { partId: certification.partId } : {}),
            ...(partNumber ? { partNumber } : {}),
            expiresAt: certification.expiresAt,
            daysUntilExpiry: daysBetween(today, certification.expiresAt),
          });
        }

        // FEAT-010: one Missing row per eligible supplier with no current supplier-scoped
        // certificate. Missing has no certificate, expiry, or document state, so it is returned
        // only for the unfiltered watchlist and the Missing filter — never alongside a certificate
        // status, document-review, type, scope, or expiry filter.
        const certificateFilterActive = Boolean(
          data.certificationType || data.scope || data.expiresFrom || data.expiresTo,
        );
        if (
          (!data.status || data.status === 'missing') &&
          !data.documentStatus &&
          !certificateFilterActive
        ) {
          const missingSuppliers = await repo.listSuppliersWithoutCertifications(data.cloudId);
          for (const supplier of missingSuppliers) {
            items.push({
              status: 'missing' satisfies WatchlistStatus,
              effectiveStatus: null,
              documentStatus: 'accepted',
              supplierId: supplier.id,
              supplierCode: supplier.supplierCode,
              supplierName: supplier.name,
            });
          }
        }

        const order: Record<WatchlistStatus, number> = {
          expired: 0,
          expiring: 1,
          unverified: 2,
          missing: 3,
          revoked: 4,
          valid: 5,
          superseded: 6,
        };
        items.sort((left, right) => {
          const byStatus = order[left.status] - order[right.status];
          if (byStatus !== 0) return byStatus;
          return (left.expiresAt ?? '9999-12-31').localeCompare(right.expiresAt ?? '9999-12-31');
        });

        return { ok: true, value: { items: items.slice(0, data.limit), total: items.length } };
      } catch {
        return errorResult('INTERNAL_ERROR', 'Unable to load the certification watchlist.');
      }
    },

    async startCsvImport(rawInput) {
      const parsed = StartCsvImportInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      const correlationId = data.correlationId ?? generateId();
      try {
        const parsedCsv = parseCsv(data.csvText);
        if (parsedCsv.rows.length === 0) {
          return errorResult('VALIDATION_ERROR', 'The CSV has a header but no data rows.');
        }
        const required =
          data.entityType === 'part'
            ? ['partNumber', 'name', 'ownerId']
            : data.entityType === 'supplier'
              ? ['supplierCode', 'name', 'ownerId']
              : ['certificationType', 'certificateNumber', 'scope', 'issuedAt', 'expiresAt'];
        const plan = planCsvHeaders(
          data.entityType,
          parsedCsv.headers,
          data.columnMapping,
          required,
        );
        if ('code' in plan) {
          return { ok: false, error: plan };
        }
        const strategy = DuplicateStrategySchema.parse(data.duplicateStrategy);
        const jobId = generateId();
        const timestamp = now();
        const background = parsedCsv.rows.length > backgroundThreshold;

        if (background) {
          if (!deps.importJobs || !deps.asyncDispatcher) {
            return errorResult(
              'DEPENDENCY_UNAVAILABLE',
              'Background import is not available right now. Try a file of 1,000 rows or fewer.',
            );
          }
          const state: CsvImportJobState = {
            jobId,
            cloudId: data.cloudId,
            entityType: data.entityType,
            stage: 'queued',
            totalRows: parsedCsv.rows.length,
            processedRows: 0,
            created: 0,
            updated: 0,
            linked: 0,
            rejected: 0,
            errors: [],
            rows: parsedCsv.rows,
            columnMapping: plan.mapping,
            duplicateStrategy: strategy,
            startedAt: timestamp,
            updatedAt: timestamp,
          };
          await deps.importJobs.set(importJobKey(data.cloudId, jobId), state, 60 * 60);
          await deps.asyncDispatcher.enqueueCsvImportBatch({
            cloudId: data.cloudId,
            accountId: data.accountId,
            correlationId,
            jobId,
            cursor: 0,
          });
          return { ok: true, value: importSummary(state) };
        }

        const result = await deps.db.withTransaction(async (tx) =>
          applyRows(
            data.cloudId,
            data.accountId,
            data.entityType,
            parsedCsv.rows,
            plan.mapping,
            strategy,
            timestamp,
            tx,
          ),
        );
        if (data.entityType !== 'certification') {
          await emitSafely(deps.analytics, {
            cloudId: data.cloudId,
            correlationId,
            actorId: data.accountId,
            eventId: `registry-imported:${jobId}`,
            event: {
              name: 'registry_imported',
              payload: {
                record_type: data.entityType,
                row_count: parsedCsv.rows.length,
                created_count: result.created,
                updated_count: result.updated,
                rejected_count: result.rejected,
                duration_ms: Math.max(0, Date.now() - Date.parse(timestamp)),
              },
            },
          });
        }
        logSafely(deps.logger, 'info', 'Registry CSV import completed.', {
          correlationId,
          cloudId: data.cloudId,
          service: 'registry',
          operation: 'startCsvImport',
          outcome: result.rejected > 0 ? 'error' : 'success',
          count: result.created + result.updated + result.linked,
        });
        return {
          ok: true,
          value: {
            jobId,
            entityType: data.entityType,
            background: false,
            stage: 'completed',
            totalRows: parsedCsv.rows.length,
            processedRows: parsedCsv.rows.length,
            created: result.created,
            updated: result.updated,
            linked: result.linked,
            rejected: result.rejected,
            errors: result.errors,
          },
        };
      } catch (err) {
        if (err instanceof ZodError) {
          return { ok: false, error: toValidationError(err) };
        }
        const message = err instanceof Error ? err.message : 'The CSV could not be read.';
        return errorResult('VALIDATION_ERROR', message);
      }
    },

    async getCsvImportStatus(rawInput) {
      const parsed = GetCsvImportStatusInputSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      if (!deps.importJobs) {
        return errorResult('DEPENDENCY_UNAVAILABLE', 'Import progress is not available right now.');
      }
      const state = await deps.importJobs.get(importJobKey(parsed.data.cloudId, parsed.data.jobId));
      if (!state) return errorResult('NOT_FOUND', 'CSV import job not found.');
      return { ok: true, value: importSummary(state) };
    },

    async processCsvImportBatch(rawInput) {
      const parsed = CsvImportBatchPayloadSchema.safeParse(rawInput);
      if (!parsed.success) return { ok: false, error: toValidationError(parsed.error) };
      const data = parsed.data;
      if (!deps.importJobs) {
        return errorResult('DEPENDENCY_UNAVAILABLE', 'Import progress is not available right now.');
      }
      const key = importJobKey(data.cloudId, data.jobId);
      const state = await deps.importJobs.get(key);
      if (!state) return errorResult('NOT_FOUND', 'CSV import job not found.');
      if (state.stage === 'completed' || state.stage === 'failed') {
        return { ok: true, value: importSummary(state) };
      }
      if (data.cursor > state.processedRows) {
        return errorResult('CONFLICT', 'CSV import cursor is ahead of the recorded progress.');
      }

      const timestamp = now();
      const batch = state.rows.slice(data.cursor, data.cursor + importBatchSize);
      try {
        const result = await deps.db.withTransaction(async (tx) =>
          applyRows(
            data.cloudId,
            data.accountId,
            state.entityType,
            batch,
            state.columnMapping,
            state.duplicateStrategy,
            timestamp,
            tx,
          ),
        );
        const next: CsvImportJobState = {
          ...state,
          processedRows: data.cursor + batch.length,
          created: state.created + result.created,
          updated: state.updated + result.updated,
          linked: state.linked + result.linked,
          rejected: state.rejected + result.rejected,
          errors: [...state.errors, ...result.errors].slice(0, MAX_REPORTED_ROW_ERRORS),
          stage: data.cursor + batch.length >= state.totalRows ? 'completed' : 'running',
          updatedAt: timestamp,
        };
        await deps.importJobs.set(key, next, 60 * 60);

        if (next.stage === 'completed' && next.entityType !== 'certification') {
          await emitSafely(deps.analytics, {
            cloudId: data.cloudId,
            correlationId: data.correlationId,
            actorId: data.accountId,
            eventId: `registry-imported:${data.jobId}`,
            event: {
              name: 'registry_imported',
              payload: {
                record_type: next.entityType,
                row_count: next.totalRows,
                created_count: next.created,
                updated_count: next.updated,
                rejected_count: next.rejected,
                duration_ms: Math.max(0, Date.parse(next.updatedAt) - Date.parse(next.startedAt)),
              },
            },
          });
        }

        if (next.stage === 'running' && deps.asyncDispatcher) {
          try {
            await deps.asyncDispatcher.enqueueCsvImportBatch({
              cloudId: data.cloudId,
              accountId: data.accountId,
              correlationId: data.correlationId,
              jobId: data.jobId,
              cursor: next.processedRows,
            });
          } catch {
            const failed: CsvImportJobState = {
              ...next,
              stage: 'failed',
              failureMessage: 'The next import batch could not be queued.',
              updatedAt: now(),
            };
            await deps.importJobs.set(key, failed, 60 * 60);
            return { ok: true, value: importSummary(failed) };
          }
        }
        return { ok: true, value: importSummary(next) };
      } catch {
        const failed: CsvImportJobState = {
          ...state,
          stage: 'failed',
          failureMessage: 'The import batch could not be written.',
          updatedAt: now(),
        };
        await deps.importJobs.set(key, failed, 60 * 60);
        return { ok: true, value: importSummary(failed) };
      }
    },
  };
}
