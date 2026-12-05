import type { RegistryService, Result, ServiceError } from '../../services/registry';
import { CsvImportBatchPayloadSchema } from '../../services/registry';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { executeIdempotent, type IdempotencyStore } from '../lib/idempotency';
import { createLogger } from '../lib/logger';
import {
  AttachPartBackingRequestSchema,
  CertificationDetailOutputSchema,
  CertificationOutputSchema,
  ClearCertificationDocumentRequestSchema,
  CsvImportSummaryOutputSchema,
  CreateCertificationRequestSchema,
  CreatePartRequestSchema,
  CreateSupplierRequestSchema,
  DeleteCertificationRequestSchema,
  DeletePartRequestSchema,
  DeleteSupplierRequestSchema,
  FlagCertificationDocumentRequestSchema,
  GetCertificationRequestSchema,
  GetCsvImportStatusRequestSchema,
  GetPartRequestSchema,
  GetSupplierRequestSchema,
  GetWatchlistRequestSchema,
  LinkPartBackingRequestSchema,
  LinkSupplierBackingRequestSchema,
  LinkSupplierRequestSchema,
  ListCertificationsRequestSchema,
  ListPartsRequestSchema,
  ListSuppliersRequestSchema,
  PartDetailOutputSchema,
  PartRecordOutputSchema,
  PartSupplierLinkOutputSchema,
  RenewCertificationRequestSchema,
  RevokeCertificationRequestSchema,
  StartCsvImportRequestSchema,
  SupplierDetailOutputSchema,
  SupplierRecordOutputSchema,
  UnlinkSupplierRequestSchema,
  UpdateCertificationRequestSchema,
  UpdatePartRequestSchema,
  UpdateSupplierRequestSchema,
  VerifyCertificationRequestSchema,
  WatchlistOutputSchema,
  type PartDetailOutput,
  type PartRecordOutput,
  type PartSupplierLinkOutput,
  type SupplierDetailOutput,
  type SupplierRecordOutput,
  type WatchlistOutput,
} from './schema';

export interface RegistryAuthorizationPort {
  canAccessRegistry(ctx: RequestContext): Promise<boolean>;
  /** True when the user may flag or clear a certificate's document review (FEAT-010). */
  canEditCertification?(ctx: RequestContext, certificationId: string): Promise<boolean>;
}

export interface RegistryResolverDependencies {
  registryService: RegistryService;
  auth: RegistryAuthorizationPort;
  idempotencyStore?: IdempotencyStore;
}

function mapServiceError(error: ServiceError): AppError {
  switch (error.code) {
    case 'VALIDATION_ERROR':
      return new AppError(ERROR_CODES.VALIDATION_ERROR, error.message, {
        details: error.details,
      });
    case 'FORBIDDEN':
      return new AppError(ERROR_CODES.FORBIDDEN, error.message);
    case 'NOT_FOUND':
      return new AppError(ERROR_CODES.NOT_FOUND, error.message);
    case 'CONFLICT':
      return new AppError(ERROR_CODES.CONFLICT, error.message);
    case 'DEPENDENCY_UNAVAILABLE':
      return new AppError(ERROR_CODES.DEPENDENCY_UNAVAILABLE, error.message);
    case 'INTERNAL_ERROR':
    default:
      return new AppError(ERROR_CODES.INTERNAL_ERROR, error.message);
  }
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) {
    throw mapServiceError(result.error);
  }
  return result.value;
}

/** Adds the derived view fields the client schema expects to a persisted record (FEAT-010). */
function toCertificationOutput<
  T extends { status: string; documentStatus: 'accepted' | 'incorrect' },
>(record: T): T & { effectiveStatus: string; canClearGap: boolean } {
  return {
    ...record,
    effectiveStatus: record.status,
    canClearGap:
      record.documentStatus === 'accepted' &&
      (record.status === 'valid' || record.status === 'expiring'),
  };
}

/**
 * Resolvers for parts, suppliers, certifications, supplier links, and CSV import.
 * Handlers parse, authorize, call one registry service entry, and map the result.
 * Specs: FEAT-009, FEAT-010, NFR-016, NFR-017, NFR-020, NFR-024.
 */
export function createRegistryResolvers(deps: RegistryResolverDependencies) {
  async function authorize(ctx: RequestContext): Promise<void> {
    const allowed = await deps.auth.canAccessRegistry(ctx);
    if (!allowed) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'You do not have permission to use the ChangeProof registry.',
      );
    }
  }

  async function authorizeCertificationEdit(
    ctx: RequestContext,
    certificationId: string,
  ): Promise<void> {
    await authorize(ctx);
    if (deps.auth.canEditCertification) {
      const allowed = await deps.auth.canEditCertification(ctx, certificationId);
      if (!allowed) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'You do not have permission to review this certificate.',
        );
      }
    }
  }

  async function withIdempotency<T>(
    ctx: RequestContext,
    idempotencyKey: string | undefined,
    scope: string,
    payload: unknown,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (idempotencyKey && deps.idempotencyStore) {
      const { result } = await executeIdempotent({
        store: deps.idempotencyStore,
        scope: `${ctx.cloudId}:registry:${scope}`,
        key: idempotencyKey,
        payload,
        fn,
      });
      return result;
    }
    return fn();
  }

  return {
    async listParts(req: ResolverRequest) {
      const parsed = ListPartsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.listParts({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          ...parsed,
        }),
      );
      return {
        ...result,
        items: result.items.map((item) => PartRecordOutputSchema.parse(item)),
      };
    },

    async getPart(req: ResolverRequest): Promise<PartDetailOutput> {
      const parsed = GetPartRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.getPart({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          partId: parsed.partId,
        }),
      );
      return PartDetailOutputSchema.parse(result);
    },

    async createPart(req: ResolverRequest): Promise<PartRecordOutput> {
      const parsed = CreatePartRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const logger = createLogger({ correlationId: ctx.correlationId, resolver: 'createPart' });
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'createPart', input, async () =>
        unwrap(
          await deps.registryService.createPart({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            ...input,
          }),
        ),
      );
      logger.info('Part record created', { partId: result.id });
      return PartRecordOutputSchema.parse(result);
    },

    async updatePart(req: ResolverRequest): Promise<PartRecordOutput> {
      const parsed = UpdatePartRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'updatePart', input, async () =>
        unwrap(
          await deps.registryService.updatePart({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            ...input,
          }),
        ),
      );
      return PartRecordOutputSchema.parse(result);
    },

    async deletePart(req: ResolverRequest) {
      const parsed = DeletePartRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'deletePart', input, async () =>
        unwrap(
          await deps.registryService.deletePart({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            partId: input.partId,
          }),
        ),
      );
      return { deleted: result.deleted, entityId: result.partId };
    },

    async linkPartBacking(req: ResolverRequest): Promise<PartRecordOutput> {
      const parsed = LinkPartBackingRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        `linkPartBacking:${input.target}`,
        input,
        async () =>
          unwrap(
            await deps.registryService.linkPartBacking({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return PartRecordOutputSchema.parse(result);
    },

    async attachPartBacking(req: ResolverRequest): Promise<PartRecordOutput> {
      const parsed = AttachPartBackingRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'attachPartBacking',
        input,
        async () =>
          unwrap(
            await deps.registryService.attachPartBacking({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return PartRecordOutputSchema.parse(result);
    },

    async listSuppliers(req: ResolverRequest) {
      const parsed = ListSuppliersRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.listSuppliers({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          ...parsed,
        }),
      );
      return {
        ...result,
        items: result.items.map((item) => SupplierRecordOutputSchema.parse(item)),
      };
    },

    async getSupplier(req: ResolverRequest): Promise<SupplierDetailOutput> {
      const parsed = GetSupplierRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.getSupplier({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          supplierId: parsed.supplierId,
        }),
      );
      return SupplierDetailOutputSchema.parse(result);
    },

    async createSupplier(req: ResolverRequest) {
      const parsed = CreateSupplierRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'createSupplier', input, async () =>
        unwrap(
          await deps.registryService.createSupplier({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            ...input,
          }),
        ),
      );
      return SupplierRecordOutputSchema.parse(result);
    },

    async updateSupplier(req: ResolverRequest) {
      const parsed = UpdateSupplierRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'updateSupplier', input, async () =>
        unwrap(
          await deps.registryService.updateSupplier({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            ...input,
          }),
        ),
      );
      return SupplierRecordOutputSchema.parse(result);
    },

    async deleteSupplier(req: ResolverRequest) {
      const parsed = DeleteSupplierRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'deleteSupplier', input, async () =>
        unwrap(
          await deps.registryService.deleteSupplier({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            supplierId: input.supplierId,
          }),
        ),
      );
      return { deleted: result.deleted, entityId: result.supplierId };
    },

    async linkSupplierBacking(req: ResolverRequest): Promise<SupplierRecordOutput> {
      const parsed = LinkSupplierBackingRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'linkSupplierBacking',
        input,
        async () =>
          unwrap(
            await deps.registryService.linkSupplierBacking({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return SupplierRecordOutputSchema.parse(result);
    },

    async linkSupplier(req: ResolverRequest): Promise<PartSupplierLinkOutput> {
      const parsed = LinkSupplierRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'linkSupplier', input, async () =>
        unwrap(
          await deps.registryService.linkSupplier({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            ...input,
          }),
        ),
      );
      return PartSupplierLinkOutputSchema.parse(result);
    },

    async unlinkSupplier(req: ResolverRequest) {
      const parsed = UnlinkSupplierRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'unlinkSupplier', input, async () =>
        unwrap(
          await deps.registryService.unlinkSupplier({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            linkId: input.linkId,
          }),
        ),
      );
      return { deleted: result.deleted, entityId: result.linkId };
    },

    async listCertifications(req: ResolverRequest) {
      const parsed = ListCertificationsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.listCertifications({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          ...parsed,
        }),
      );
      return {
        ...result,
        items: result.items.map((item) => CertificationOutputSchema.parse(item)),
      };
    },

    async getCertification(req: ResolverRequest) {
      const parsed = GetCertificationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.getCertification({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          certificationId: parsed.certificationId,
        }),
      );
      return CertificationDetailOutputSchema.parse(result);
    },

    async createCertification(req: ResolverRequest) {
      const parsed = CreateCertificationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'createCertification',
        input,
        async () =>
          unwrap(
            await deps.registryService.createCertification({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return CertificationOutputSchema.parse(toCertificationOutput(result));
    },

    async updateCertification(req: ResolverRequest) {
      const parsed = UpdateCertificationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'updateCertification',
        input,
        async () =>
          unwrap(
            await deps.registryService.updateCertification({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return CertificationOutputSchema.parse(toCertificationOutput(result));
    },

    async deleteCertification(req: ResolverRequest) {
      const parsed = DeleteCertificationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'deleteCertification',
        input,
        async () =>
          unwrap(
            await deps.registryService.deleteCertification({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              certificationId: input.certificationId,
            }),
          ),
      );
      return { deleted: result.deleted, entityId: result.certificationId };
    },

    async renewCertification(req: ResolverRequest) {
      const parsed = RenewCertificationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'renewCertification',
        input,
        async () =>
          unwrap(
            await deps.registryService.renewCertification({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return CertificationOutputSchema.parse(toCertificationOutput(result));
    },

    async revokeCertification(req: ResolverRequest) {
      const parsed = RevokeCertificationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'revokeCertification',
        input,
        async () =>
          unwrap(
            await deps.registryService.revokeCertification({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return CertificationOutputSchema.parse(toCertificationOutput(result));
    },

    async verifyCertification(req: ResolverRequest) {
      const parsed = VerifyCertificationRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'verifyCertification',
        input,
        async () =>
          unwrap(
            await deps.registryService.verifyCertification({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return CertificationOutputSchema.parse(toCertificationOutput(result));
    },

    async flagCertificationDocument(req: ResolverRequest) {
      const parsed = FlagCertificationDocumentRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorizeCertificationEdit(ctx, parsed.certificationId);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'flagCertificationDocument',
        input,
        async () =>
          unwrap(
            await deps.registryService.flagCertificationDocument({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return CertificationOutputSchema.parse(toCertificationOutput(result));
    },

    async clearCertificationDocument(req: ResolverRequest) {
      const parsed = ClearCertificationDocumentRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorizeCertificationEdit(ctx, parsed.certificationId);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(
        ctx,
        idempotencyKey,
        'clearCertificationDocument',
        input,
        async () =>
          unwrap(
            await deps.registryService.clearCertificationDocument({
              cloudId: ctx.cloudId,
              accountId: ctx.accountId,
              correlationId: ctx.correlationId,
              ...input,
            }),
          ),
      );
      return CertificationOutputSchema.parse(toCertificationOutput(result));
    },

    async getCertificationWatchlist(req: ResolverRequest): Promise<WatchlistOutput> {
      const parsed = GetWatchlistRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.getWatchlist({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          ...parsed,
        }),
      );
      return WatchlistOutputSchema.parse(result);
    },

    async startCsvImport(req: ResolverRequest) {
      const parsed = StartCsvImportRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, ...input } = parsed;
      const result = await withIdempotency(ctx, idempotencyKey, 'startCsvImport', input, async () =>
        unwrap(
          await deps.registryService.startCsvImport({
            cloudId: ctx.cloudId,
            accountId: ctx.accountId,
            correlationId: ctx.correlationId,
            ...input,
          }),
        ),
      );
      return CsvImportSummaryOutputSchema.parse(result);
    },

    async getCsvImportStatus(req: ResolverRequest) {
      const parsed = GetCsvImportStatusRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.registryService.getCsvImportStatus({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          jobId: parsed.jobId,
        }),
      );
      return CsvImportSummaryOutputSchema.parse(result);
    },

    /** Exposed for the async import worker; not a client-facing resolver. */
    async processCsvImportBatch(req: ResolverRequest) {
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const parsed = CsvImportBatchPayloadSchema.parse({
        cloudId: ctx.cloudId,
        accountId: ctx.accountId,
        correlationId: ctx.correlationId,
        ...(req.payload as Record<string, unknown>),
      });
      return unwrap(
        await deps.registryService.processCsvImportBatch({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          jobId: parsed.jobId,
          cursor: parsed.cursor,
        }),
      );
    },
  };
}
