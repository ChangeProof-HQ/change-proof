import { z } from 'zod';

/**
 * Zod boundary schemas for the Part, Supplier, and Certification Registry Service.
 * Every input object is strict so spoofed identity or tenant fields are rejected
 * at the service boundary (NFR-017, NFR-020, NFR-024).
 * Specs: FEAT-009, FEAT-010, schema.md.
 */

export const PartLifecycleStatusSchema = z.enum(['active', 'phase_out', 'obsolete', 'prototype']);

export const SupplierStatusSchema = z.enum([
  'approved',
  'conditional',
  'suspended',
  'disqualified',
]);

export const SupplierRiskTierSchema = z.enum(['low', 'medium', 'high']);

export const PartSupplierRoleSchema = z.enum(['primary', 'secondary', 'alternate']);

export const PartSupplierLinkStatusSchema = z.enum(['active', 'inactive']);

export const CertificationTypeSchema = z.enum([
  'iso_9001',
  'iatf_16949',
  'as9100',
  'iso_13485',
  'ul',
  'ce',
  'rohs',
  'reach',
  'insurance',
  'cybersecurity',
  'other',
]);

export const CertificationScopeSchema = z.enum(['part', 'supplier', 'process']);

export const CertificationStatusSchema = z.enum([
  'valid',
  'expiring',
  'expired',
  'revoked',
  'unverified',
  'superseded',
]);

export const WatchlistStatusSchema = CertificationStatusSchema.or(z.literal('missing'));

/** Persisted evidence review state, independent of the expiry state (FEAT-010). */
export const DocumentStatusSchema = z.enum(['accepted', 'incorrect']);

export const DocumentIssueSchema = z.enum([
  'wrong_supplier',
  'wrong_part',
  'wrong_facility',
  'wrong_certification_type',
  'unreadable_evidence',
  'other',
]);

export const RegistryEntityTypeSchema = z.enum(['part', 'supplier', 'certification']);

export const DuplicateStrategySchema = z.enum(['merge', 'link', 'reject']);

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Date-only field stored UTC; rejects impossible calendar dates (FEAT-010). */
export const DateOnlySchema = z
  .string()
  .regex(DATE_ONLY_PATTERN, 'Use a date in YYYY-MM-DD format.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Enter a valid calendar date.');

export const CloudScopedInputSchema = z
  .object({
    cloudId: z.string().min(1).max(64),
    correlationId: z.string().min(1).max(128).optional(),
  })
  .strict();

const MutationScopeSchema = z
  .object({
    cloudId: z.string().min(1).max(64),
    accountId: z.string().min(1).max(128),
    correlationId: z.string().min(1).max(128).optional(),
  })
  .strict();

/** Jira issue key stored as a supplier backing reference (schema.md, FEAT-009). */
export const SupplierJiraIssueKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[A-Z][A-Z0-9_]*-[0-9]+$/, 'Use a Jira issue key such as ECO-104.');

export const SupplierConfluencePageIdSchema = z.string().trim().min(1).max(100);

export const CreatePartInputSchema = MutationScopeSchema.extend({
  partNumber: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional(),
  lifecycleStatus: PartLifecycleStatusSchema.default('active'),
  ownerId: z.string().trim().min(1).max(128),
  jiraIssueKey: z.string().trim().max(50).optional(),
  confluencePageId: z.string().trim().max(100).optional(),
}).strict();

export const GetPartInputSchema = CloudScopedInputSchema.extend({
  partId: z.string().min(1).max(64),
}).strict();

export const ListPartsInputSchema = CloudScopedInputSchema.extend({
  search: z.string().trim().max(200).optional(),
  lifecycleStatus: PartLifecycleStatusSchema.optional(),
  ownerId: z.string().trim().max(128).optional(),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
}).strict();

export const UpdatePartInputSchema = MutationScopeSchema.extend({
  partId: z.string().min(1).max(64),
  partNumber: z.string().trim().min(1).max(100).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(5000).nullable().optional(),
  lifecycleStatus: PartLifecycleStatusSchema.optional(),
  ownerId: z.string().trim().min(1).max(128).optional(),
  jiraIssueKey: z.string().trim().max(50).nullable().optional(),
  confluencePageId: z.string().trim().max(100).nullable().optional(),
}).strict();

export const DeletePartInputSchema = MutationScopeSchema.extend({
  partId: z.string().min(1).max(64),
}).strict();

export const LinkPartBackingInputSchema = MutationScopeSchema.extend({
  partId: z.string().min(1).max(64),
  target: z.enum(['jira', 'confluence']),
}).strict();

export const CreateSupplierInputSchema = MutationScopeSchema.extend({
  supplierCode: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(200),
  status: SupplierStatusSchema.default('approved'),
  riskTier: SupplierRiskTierSchema.default('medium'),
  ownerId: z.string().trim().min(1).max(128),
  jiraIssueKey: SupplierJiraIssueKeySchema.optional(),
  confluencePageId: SupplierConfluencePageIdSchema.optional(),
  contactName: z.string().trim().max(200).optional(),
  contactEmail: z.string().trim().email().max(254).optional(),
}).strict();

export const GetSupplierInputSchema = CloudScopedInputSchema.extend({
  supplierId: z.string().min(1).max(64),
}).strict();

export const ListSuppliersInputSchema = CloudScopedInputSchema.extend({
  search: z.string().trim().max(200).optional(),
  status: SupplierStatusSchema.optional(),
  riskTier: SupplierRiskTierSchema.optional(),
  ownerId: z.string().trim().max(128).optional(),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
}).strict();

export const UpdateSupplierInputSchema = MutationScopeSchema.extend({
  supplierId: z.string().min(1).max(64),
  supplierCode: z.string().trim().min(1).max(50).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  status: SupplierStatusSchema.optional(),
  riskTier: SupplierRiskTierSchema.optional(),
  ownerId: z.string().trim().min(1).max(128).optional(),
  jiraIssueKey: SupplierJiraIssueKeySchema.nullable().optional(),
  confluencePageId: SupplierConfluencePageIdSchema.nullable().optional(),
  contactName: z.string().trim().max(200).nullable().optional(),
  contactEmail: z.string().trim().email().max(254).nullable().optional(),
}).strict();

export const DeleteSupplierInputSchema = MutationScopeSchema.extend({
  supplierId: z.string().min(1).max(64),
}).strict();

/**
 * Attaches an existing Jira issue, Confluence page, or both to a supplier (FEAT-009).
 * A null clears that reference; at least one reference must remain.
 */
export const LinkSupplierBackingBaseSchema = MutationScopeSchema.extend({
  supplierId: z.string().min(1).max(64),
  jiraIssueKey: SupplierJiraIssueKeySchema.nullable().optional(),
  confluencePageId: SupplierConfluencePageIdSchema.nullable().optional(),
}).strict();

export const LinkSupplierBackingInputSchema = LinkSupplierBackingBaseSchema.superRefine(
  (value, ctx) => {
    const references = [value.jiraIssueKey, value.confluencePageId];
    if (references.every((reference) => reference === undefined || reference === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jiraIssueKey'],
        message: 'Enter a Jira issue key, a Confluence page identifier, or both.',
      });
    }
  },
);

/**
 * Attaches an existing Jira issue, Confluence page, or both to a part (FEAT-009).
 * A null clears that reference; at least one reference must remain.
 */
export const AttachPartBackingBaseSchema = MutationScopeSchema.extend({
  partId: z.string().min(1).max(64),
  jiraIssueKey: SupplierJiraIssueKeySchema.nullable().optional(),
  confluencePageId: SupplierConfluencePageIdSchema.nullable().optional(),
}).strict();

export const AttachPartBackingInputSchema = AttachPartBackingBaseSchema.superRefine(
  (value, ctx) => {
    const references = [value.jiraIssueKey, value.confluencePageId];
    if (references.every((reference) => reference === undefined || reference === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jiraIssueKey'],
        message: 'Enter a Jira issue key, a Confluence page identifier, or both.',
      });
    }
  },
);

const InlineSupplierSchema = z
  .object({
    supplierCode: z.string().trim().min(1).max(50),
    name: z.string().trim().min(1).max(200),
    status: SupplierStatusSchema.default('approved'),
    riskTier: SupplierRiskTierSchema.default('medium'),
    ownerId: z.string().trim().min(1).max(128),
    contactName: z.string().trim().max(200).optional(),
    contactEmail: z.string().trim().email().max(254).optional(),
  })
  .strict();

export const LinkSupplierBaseSchema = MutationScopeSchema.extend({
  partId: z.string().min(1).max(64),
  supplierId: z.string().min(1).max(64).optional(),
  supplier: InlineSupplierSchema.optional(),
  role: PartSupplierRoleSchema.default('secondary'),
  status: PartSupplierLinkStatusSchema.default('active'),
  approvedAt: DateOnlySchema.optional(),
}).strict();

export const LinkSupplierInputSchema = LinkSupplierBaseSchema.superRefine((value, ctx) => {
  if ((value.supplierId ? 1 : 0) + (value.supplier ? 1 : 0) !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['supplierId'],
      message: 'Provide either an existing supplier or the details for a new supplier.',
    });
  }
});

export const UnlinkSupplierInputSchema = MutationScopeSchema.extend({
  linkId: z.string().min(1).max(64),
}).strict();

const CertificationTargetSchema = z
  .object({
    partId: z.string().min(1).max(64).optional(),
    supplierId: z.string().min(1).max(64).optional(),
  })
  .strict();

function validateScopeTarget(
  value: { scope: 'part' | 'supplier' | 'process'; partId?: string; supplierId?: string },
  ctx: z.RefinementCtx,
): void {
  if (value.scope === 'part' && !value.partId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['partId'],
      message: 'A part-scoped certificate must reference a part.',
    });
  }
  if (value.scope === 'supplier' && !value.supplierId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['supplierId'],
      message: 'A supplier-scoped certificate must reference a supplier.',
    });
  }
}

export const CreateCertificationBaseSchema = MutationScopeSchema.merge(CertificationTargetSchema)
  .extend({
    certificationType: CertificationTypeSchema,
    certificateNumber: z.string().trim().min(1).max(100),
    scope: CertificationScopeSchema,
    issuedAt: DateOnlySchema,
    expiresAt: DateOnlySchema,
    evidenceUrl: z.string().trim().url().max(2048).optional(),
    verifiedBy: z.string().trim().min(1).max(128).optional(),
    verifiedAt: z.string().datetime().optional(),
    status: CertificationStatusSchema.exclude(['superseded']).optional(),
  })
  .strict();

export const CreateCertificationInputSchema = CreateCertificationBaseSchema.superRefine(
  (value, ctx) => {
    validateScopeTarget(value, ctx);
    if (value.issuedAt > value.expiresAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry date must be on or after the issue date.',
      });
    }
    if (value.verifiedAt && !value.verifiedBy) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['verifiedBy'],
        message: 'A verification time requires the verifier.',
      });
    }
  },
);

export const GetCertificationInputSchema = CloudScopedInputSchema.extend({
  certificationId: z.string().min(1).max(64),
}).strict();

export const ListCertificationsInputSchema = CloudScopedInputSchema.extend({
  status: CertificationStatusSchema.optional(),
  certificationType: CertificationTypeSchema.optional(),
  scope: CertificationScopeSchema.optional(),
  partId: z.string().min(1).max(64).optional(),
  supplierId: z.string().min(1).max(64).optional(),
  documentStatus: DocumentStatusSchema.optional(),
  expiringWithinDays: z.number().int().min(0).max(3650).optional(),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0),
}).strict();

export const UpdateCertificationInputSchema = MutationScopeSchema.extend({
  certificationId: z.string().min(1).max(64),
  certificationType: CertificationTypeSchema.optional(),
  certificateNumber: z.string().trim().min(1).max(100).optional(),
  scope: CertificationScopeSchema.optional(),
  partId: z.string().min(1).max(64).nullable().optional(),
  supplierId: z.string().min(1).max(64).nullable().optional(),
  issuedAt: DateOnlySchema.optional(),
  expiresAt: DateOnlySchema.optional(),
  status: CertificationStatusSchema.exclude(['superseded']).optional(),
  evidenceUrl: z.string().trim().url().max(2048).nullable().optional(),
  verifiedBy: z.string().trim().min(1).max(128).nullable().optional(),
  verifiedAt: z.string().datetime().nullable().optional(),
}).strict();

export const DeleteCertificationInputSchema = MutationScopeSchema.extend({
  certificationId: z.string().min(1).max(64),
}).strict();

export const RenewCertificationBaseSchema = MutationScopeSchema.extend({
  certificationId: z.string().min(1).max(64),
  certificationType: CertificationTypeSchema.optional(),
  certificateNumber: z.string().trim().min(1).max(100),
  scope: CertificationScopeSchema.optional(),
  partId: z.string().min(1).max(64).nullable().optional(),
  supplierId: z.string().min(1).max(64).nullable().optional(),
  issuedAt: DateOnlySchema,
  expiresAt: DateOnlySchema,
  evidenceUrl: z.string().trim().url().max(2048),
  verifiedBy: z.string().trim().min(1).max(128).optional(),
  verifiedAt: z.string().datetime().optional(),
}).strict();

export const RenewCertificationInputSchema = RenewCertificationBaseSchema.superRefine(
  (value, ctx) => {
    if (value.issuedAt > value.expiresAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry date must be on or after the issue date.',
      });
    }
  },
);

export const RevokeCertificationInputSchema = MutationScopeSchema.extend({
  certificationId: z.string().min(1).max(64),
  reason: z.string().trim().max(500).optional(),
}).strict();

export const VerifyCertificationInputSchema = MutationScopeSchema.extend({
  certificationId: z.string().min(1).max(64),
  evidenceUrl: z.string().trim().url().max(2048).optional(),
}).strict();

/** Flags the evidence attached to a certificate as not covering its recorded target (FEAT-010). */
export const FlagCertificationDocumentInputSchema = MutationScopeSchema.extend({
  certificationId: z.string().min(1).max(64),
  documentIssue: DocumentIssueSchema,
  documentIssueNote: z.string().trim().max(1000).optional(),
}).strict();

/**
 * Clears an Incorrect document flag only with replacement evidence and a fresh
 * verification (FEAT-010). The server records the verifier and verification time.
 */
export const ClearCertificationDocumentInputSchema = MutationScopeSchema.extend({
  certificationId: z.string().min(1).max(64),
  evidenceUrl: z.string().trim().url().max(2048),
}).strict();

export const GetWatchlistInputSchema = CloudScopedInputSchema.extend({
  status: WatchlistStatusSchema.optional(),
  documentStatus: DocumentStatusSchema.optional(),
  certificationType: CertificationTypeSchema.optional(),
  scope: CertificationScopeSchema.optional(),
  expiresFrom: DateOnlySchema.optional(),
  expiresTo: DateOnlySchema.optional(),
  limit: z.number().int().min(1).max(500).default(200),
}).strict();

export const StartCsvImportInputSchema = MutationScopeSchema.extend({
  entityType: RegistryEntityTypeSchema,
  csvText: z.string().min(1).max(5_000_000),
  columnMapping: z.record(z.string().min(1).max(100), z.string().min(1).max(100)).optional(),
  duplicateStrategy: DuplicateStrategySchema.default('reject'),
}).strict();

export const GetCsvImportStatusInputSchema = CloudScopedInputSchema.extend({
  jobId: z.string().min(1).max(64),
}).strict();

export const CsvImportBatchPayloadSchema = z
  .object({
    cloudId: z.string().min(1).max(64),
    accountId: z.string().min(1).max(128),
    correlationId: z.string().min(1).max(128),
    jobId: z.string().min(1).max(64),
    cursor: z.number().int().min(0),
  })
  .strict();

export const ServiceLogFieldsSchema = z
  .object({
    correlationId: z.string().min(1),
    cloudId: z.string().min(1),
    service: z.literal('registry'),
    operation: z.enum([
      'createPart',
      'getPart',
      'listParts',
      'updatePart',
      'deletePart',
      'linkPartBacking',
      'attachPartBacking',
      'createSupplier',
      'getSupplier',
      'listSuppliers',
      'updateSupplier',
      'deleteSupplier',
      'linkSupplierBacking',
      'linkSupplier',
      'unlinkSupplier',
      'createCertification',
      'getCertification',
      'listCertifications',
      'updateCertification',
      'deleteCertification',
      'renewCertification',
      'revokeCertification',
      'verifyCertification',
      'flagCertificationDocument',
      'clearCertificationDocument',
      'getWatchlist',
      'startCsvImport',
      'getCsvImportStatus',
      'processCsvImportBatch',
    ]),
    outcome: z.enum(['success', 'error']),
    errorCode: z
      .enum([
        'VALIDATION_ERROR',
        'FORBIDDEN',
        'NOT_FOUND',
        'CONFLICT',
        'DEPENDENCY_UNAVAILABLE',
        'INTERNAL_ERROR',
      ])
      .optional(),
    count: z.number().int().nonnegative().optional(),
    durationMs: z.number().nonnegative().optional(),
  })
  .strict();

export type CreatePartInput = z.infer<typeof CreatePartInputSchema>;
export type ListPartsInput = z.infer<typeof ListPartsInputSchema>;
export type UpdatePartInput = z.infer<typeof UpdatePartInputSchema>;
export type CreateSupplierInput = z.infer<typeof CreateSupplierInputSchema>;
export type ListSuppliersInput = z.infer<typeof ListSuppliersInputSchema>;
export type UpdateSupplierInput = z.infer<typeof UpdateSupplierInputSchema>;
export type LinkSupplierBackingInput = z.infer<typeof LinkSupplierBackingInputSchema>;
export type AttachPartBackingInput = z.infer<typeof AttachPartBackingInputSchema>;
export type LinkSupplierInput = z.infer<typeof LinkSupplierInputSchema>;
export type CreateCertificationInput = z.infer<typeof CreateCertificationInputSchema>;
export type ListCertificationsInput = z.infer<typeof ListCertificationsInputSchema>;
export type UpdateCertificationInput = z.infer<typeof UpdateCertificationInputSchema>;
export type RenewCertificationInput = z.infer<typeof RenewCertificationInputSchema>;
export type FlagCertificationDocumentInput = z.infer<typeof FlagCertificationDocumentInputSchema>;
export type ClearCertificationDocumentInput = z.infer<typeof ClearCertificationDocumentInputSchema>;
export type StartCsvImportInput = z.infer<typeof StartCsvImportInputSchema>;
