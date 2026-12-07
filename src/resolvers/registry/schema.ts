import { z } from 'zod';
import {
  AttachPartBackingBaseSchema,
  ClearCertificationDocumentInputSchema,
  CreateCertificationBaseSchema,
  CreatePartInputSchema,
  CreateSupplierInputSchema,
  DeleteCertificationInputSchema,
  DeletePartInputSchema,
  DeleteSupplierInputSchema,
  FlagCertificationDocumentInputSchema,
  GetCertificationInputSchema,
  GetCsvImportStatusInputSchema,
  GetPartInputSchema,
  GetSupplierInputSchema,
  GetWatchlistInputSchema,
  LinkPartBackingInputSchema,
  LinkSupplierBackingBaseSchema,
  LinkSupplierBaseSchema,
  ListCertificationsInputSchema,
  ListPartsInputSchema,
  ListSuppliersInputSchema,
  RenewCertificationBaseSchema,
  RevokeCertificationInputSchema,
  StartCsvImportInputSchema,
  UnlinkSupplierInputSchema,
  UpdateCertificationInputSchema,
  UpdatePartInputSchema,
  UpdateSupplierInputSchema,
  VerifyCertificationInputSchema,
} from '../../services/registry';
import { IdempotencyKeySchema } from '../lib/idempotency';

/**
 * Zod request and response schemas for the Registry capability.
 * Requests never accept cloudId or accountId: both come from the Forge
 * invocation context (NFR-016, NFR-017).
 * Specs: FEAT-009, FEAT-010.
 */

const ContextFields = {
  cloudId: true,
  accountId: true,
  correlationId: true,
} as const;

const ReadContextFields = { cloudId: true, correlationId: true } as const;
const Idempotency = { idempotencyKey: IdempotencyKeySchema.optional() } as const;

export const CreatePartRequestSchema = CreatePartInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const GetPartRequestSchema = GetPartInputSchema.omit(ReadContextFields).strict();
export const ListPartsRequestSchema = ListPartsInputSchema.omit(ReadContextFields).strict();
export const UpdatePartRequestSchema = UpdatePartInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const DeletePartRequestSchema = DeletePartInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const LinkPartBackingRequestSchema = LinkPartBackingInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const AttachPartBackingRequestSchema = AttachPartBackingBaseSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict()
  .superRefine((value, ctx) => {
    if (!value.jiraIssueKey && !value.confluencePageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jiraIssueKey'],
        message: 'Enter a Jira issue key, a Confluence page identifier, or both.',
      });
    }
  });

export const CreateSupplierRequestSchema = CreateSupplierInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const GetSupplierRequestSchema = GetSupplierInputSchema.omit(ReadContextFields).strict();
export const ListSuppliersRequestSchema = ListSuppliersInputSchema.omit(ReadContextFields).strict();
export const UpdateSupplierRequestSchema = UpdateSupplierInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const DeleteSupplierRequestSchema = DeleteSupplierInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();

export const LinkSupplierBackingRequestSchema = LinkSupplierBackingBaseSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict()
  .superRefine((value, ctx) => {
    if (!value.jiraIssueKey && !value.confluencePageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jiraIssueKey'],
        message: 'Enter a Jira issue key, a Confluence page identifier, or both.',
      });
    }
  });

export const LinkSupplierRequestSchema = LinkSupplierBaseSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const UnlinkSupplierRequestSchema = UnlinkSupplierInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();

export const CreateCertificationRequestSchema = CreateCertificationBaseSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const GetCertificationRequestSchema =
  GetCertificationInputSchema.omit(ReadContextFields).strict();
export const ListCertificationsRequestSchema =
  ListCertificationsInputSchema.omit(ReadContextFields).strict();
export const UpdateCertificationRequestSchema = UpdateCertificationInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const DeleteCertificationRequestSchema = DeleteCertificationInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const RenewCertificationRequestSchema = RenewCertificationBaseSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const RevokeCertificationRequestSchema = RevokeCertificationInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const VerifyCertificationRequestSchema = VerifyCertificationInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const FlagCertificationDocumentRequestSchema = FlagCertificationDocumentInputSchema.omit(
  ContextFields,
)
  .extend(Idempotency)
  .strict();
export const ClearCertificationDocumentRequestSchema = ClearCertificationDocumentInputSchema.omit(
  ContextFields,
)
  .extend(Idempotency)
  .strict();

export const GetWatchlistRequestSchema = GetWatchlistInputSchema.omit(ReadContextFields).strict();

export const StartCsvImportRequestSchema = StartCsvImportInputSchema.omit(ContextFields)
  .extend(Idempotency)
  .strict();
export const GetCsvImportStatusRequestSchema =
  GetCsvImportStatusInputSchema.omit(ReadContextFields).strict();

export const LinkedSupplierSummaryOutputSchema = z.object({
  id: z.string().min(1),
  supplierId: z.string().min(1),
  supplierCode: z.string().min(1),
  supplierName: z.string().min(1),
  role: z.enum(['primary', 'secondary', 'alternate']),
  status: z.enum(['active', 'inactive']),
});

export const LinkedPartSummaryOutputSchema = z.object({
  id: z.string().min(1),
  partId: z.string().min(1),
  partNumber: z.string().min(1),
  partName: z.string().min(1),
  role: z.enum(['primary', 'secondary', 'alternate']),
  status: z.enum(['active', 'inactive']),
});

export const PartRecordOutputSchema = z.object({
  id: z.string().min(1),
  partNumber: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  lifecycleStatus: z.enum(['active', 'phase_out', 'obsolete', 'prototype']),
  ownerId: z.string().min(1),
  jiraIssueKey: z.string().optional(),
  confluencePageId: z.string().optional(),
  linkedSuppliers: z.array(LinkedSupplierSummaryOutputSchema).optional(),
  linkedSupplierCount: z.number().int().min(0).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const SupplierRecordOutputSchema = z.object({
  id: z.string().min(1),
  supplierCode: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(['approved', 'conditional', 'suspended', 'disqualified']),
  riskTier: z.enum(['low', 'medium', 'high']),
  ownerId: z.string().min(1),
  jiraIssueKey: z.string().optional(),
  confluencePageId: z.string().optional(),
  contactName: z.string().optional(),
  contactEmail: z.string().optional(),
  linkedParts: z.array(LinkedPartSummaryOutputSchema).optional(),
  linkedPartCount: z.number().int().min(0).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** One Jira/Confluence backing reference and whether the viewer can reach it (FEAT-009). */
export const BackingReferenceOutputSchema = z.object({
  target: z.enum(['jira', 'confluence']),
  reference: z.string().min(1),
  reachability: z.enum(['available', 'missing', 'restricted', 'unknown']),
});

export const BackingOutputSchema = z.object({
  references: z.array(BackingReferenceOutputSchema),
});

export const PartSupplierLinkOutputSchema = z.object({
  id: z.string().min(1),
  partId: z.string().min(1),
  supplierId: z.string().min(1),
  role: z.enum(['primary', 'secondary', 'alternate']),
  status: z.enum(['active', 'inactive']),
  approvedAt: z.string().optional(),
  createdAt: z.string(),
});

export const LinkedSupplierOutputSchema = PartSupplierLinkOutputSchema.extend({
  supplierCode: z.string(),
  supplierName: z.string(),
  supplierStatus: z.enum(['approved', 'conditional', 'suspended', 'disqualified']),
  riskTier: z.enum(['low', 'medium', 'high']),
});

export const LinkedPartOutputSchema = PartSupplierLinkOutputSchema.extend({
  partNumber: z.string(),
  partName: z.string(),
  lifecycleStatus: z.enum(['active', 'phase_out', 'obsolete', 'prototype']),
});

export const OpenChangeOutputSchema = z.object({
  id: z.string(),
  jiraIssueKey: z.string(),
  title: z.string(),
  status: z.string(),
});

export const CertificationOutputSchema = z.object({
  id: z.string().min(1),
  certificationType: z.enum([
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
  ]),
  certificateNumber: z.string().min(1),
  scope: z.enum(['part', 'supplier', 'process']),
  partId: z.string().optional(),
  supplierId: z.string().optional(),
  issuedAt: z.string(),
  expiresAt: z.string(),
  status: z.enum(['valid', 'expiring', 'expired', 'revoked', 'unverified', 'superseded']),
  documentStatus: z.enum(['accepted', 'incorrect']),
  documentIssue: z
    .enum([
      'wrong_supplier',
      'wrong_part',
      'wrong_facility',
      'wrong_certification_type',
      'unreadable_evidence',
      'other',
    ])
    .optional(),
  documentIssueNote: z.string().optional(),
  documentFlaggedBy: z.string().optional(),
  documentFlaggedAt: z.string().optional(),
  evidenceUrl: z.string().optional(),
  verifiedBy: z.string().optional(),
  verifiedAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  effectiveStatus: z.enum(['valid', 'expiring', 'expired', 'revoked', 'unverified', 'superseded']),
  canClearGap: z.boolean(),
  supplierName: z.string().optional(),
  partNumber: z.string().optional(),
});

export const PartDetailOutputSchema = z.object({
  part: PartRecordOutputSchema,
  suppliers: z.array(LinkedSupplierOutputSchema),
  openChanges: z.array(OpenChangeOutputSchema),
  certifications: z.array(CertificationOutputSchema),
  missingSupplier: z.boolean(),
  backing: BackingOutputSchema,
});

export const SupplierDetailOutputSchema = z.object({
  supplier: SupplierRecordOutputSchema,
  parts: z.array(LinkedPartOutputSchema),
  certifications: z.array(CertificationOutputSchema),
  atRisk: z.boolean(),
  backing: BackingOutputSchema,
});

export const CertificationDetailOutputSchema = z.object({
  certification: CertificationOutputSchema,
  supplier: SupplierRecordOutputSchema.optional(),
  part: PartRecordOutputSchema.optional(),
  linkedChanges: z.array(OpenChangeOutputSchema),
});

export const WatchlistItemOutputSchema = z.object({
  status: z.enum([
    'valid',
    'expiring',
    'expired',
    'revoked',
    'unverified',
    'superseded',
    'missing',
  ]),
  effectiveStatus: z
    .enum(['valid', 'expiring', 'expired', 'revoked', 'unverified', 'superseded'])
    .nullable(),
  documentStatus: z.enum(['accepted', 'incorrect']),
  certification: CertificationOutputSchema.optional(),
  supplierId: z.string(),
  supplierCode: z.string().optional(),
  supplierName: z.string().optional(),
  partId: z.string().optional(),
  partNumber: z.string().optional(),
  expiresAt: z.string().optional(),
  daysUntilExpiry: z.number().int().optional(),
});

export const WatchlistOutputSchema = z.object({
  items: z.array(WatchlistItemOutputSchema),
  total: z.number().int().min(0),
});

export const CsvImportSummaryOutputSchema = z.object({
  jobId: z.string().min(1),
  entityType: z.enum(['part', 'supplier', 'certification']),
  background: z.boolean(),
  stage: z.enum(['queued', 'running', 'completed', 'failed']),
  totalRows: z.number().int().min(0),
  processedRows: z.number().int().min(0),
  created: z.number().int().min(0),
  updated: z.number().int().min(0),
  linked: z.number().int().min(0),
  rejected: z.number().int().min(0),
  errors: z.array(z.object({ row: z.number().int().min(0), message: z.string() })),
});

export const DeleteOutputSchema = z.object({
  deleted: z.boolean(),
  entityId: z.string(),
});

export type PartRecordOutput = z.infer<typeof PartRecordOutputSchema>;
export type PartDetailOutput = z.infer<typeof PartDetailOutputSchema>;
export type SupplierRecordOutput = z.infer<typeof SupplierRecordOutputSchema>;
export type SupplierDetailOutput = z.infer<typeof SupplierDetailOutputSchema>;
export type PartSupplierLinkOutput = z.infer<typeof PartSupplierLinkOutputSchema>;
export type CertificationDetailOutput = z.infer<typeof CertificationDetailOutputSchema>;
export type WatchlistOutput = z.infer<typeof WatchlistOutputSchema>;
export type CsvImportSummaryOutput = z.infer<typeof CsvImportSummaryOutputSchema>;
