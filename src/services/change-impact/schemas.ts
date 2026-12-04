import { z } from 'zod';
import { isPartRequiredForChangeType } from './types';

/**
 * Zod boundary schemas for Change and Impact Service.
 * Specs: FEAT-001, FEAT-002, schema.md, NFR-020, NFR-034.
 */

export const ChangeTypeSchema = z.enum([
  'design',
  'material',
  'process',
  'supplier',
  'software',
  'documentation',
  'other',
]);

export const ChangeDispositionSchema = z.enum(['pending', 'approved', 'rejected', 'on_hold']);

export const ChangeStatusSchema = z.enum([
  'draft',
  'scanning',
  'assessing',
  'in_review',
  'approved',
  'implementing',
  'closed',
  'orphaned',
]);

export const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);

export const CoverageStatusSchema = z.enum(['not_started', 'incomplete', 'complete', 'stale']);

export const ArtifactTypeSchema = z.enum([
  'jira_work_item',
  'confluence_page',
  'part_record',
  'supplier_record',
  'certification_record',
  'external_link',
]);

export const ArtifactRelationshipSchema = z.enum([
  'implements',
  'tests',
  'documents',
  'specifies',
  'supplies',
  'certifies',
  'references',
  'unknown',
]);

export const AccessStatusSchema = z.enum([
  'available',
  'restricted',
  'missing',
  'unavailable',
  'unverified',
  'unknown',
]);

export const AccessStatusSourceSchema = z.enum(['scan', 'drift_check', 'manual']);

export const AccessStatusContextSchema = z.enum(['user', 'app']);

export const ArtifactDispositionSchema = z.enum([
  'affected',
  'not_affected',
  'unknown',
  'deferred',
]);

export const ArtifactSourceSchema = z.enum(['manual', 'graph_scan', 'link_scan', 'imported']);

export const CoverageRunStatusSchema = z.enum([
  'queued',
  'running',
  'complete',
  'partial',
  'failed',
]);

export const JiraIssueKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]*-[0-9]+$/, 'Invalid Jira issue key format.')
  .max(50);

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.');

export const CreateChangeInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    jiraIssueKey: JiraIssueKeySchema,
    projectId: z.string().trim().min(1).max(100),
    issueTypeId: z.string().trim().min(1).max(100),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10000),
    changeType: ChangeTypeSchema,
    partId: z.string().trim().max(100).nullable().optional(),
    reason: z.string().trim().min(1).max(2000),
    ownerId: z.string().trim().min(1),
    implementationDate: IsoDateSchema.optional(),
    riskLevel: RiskLevelSchema,
    disposition: ChangeDispositionSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      isPartRequiredForChangeType(data.changeType) &&
      (!data.partId || data.partId.length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['partId'],
        message: 'A linked part is required for design, material, and supplier changes.',
      });
    }
  });

export const ListChangesInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1),
    status: ChangeStatusSchema.optional(),
    riskLevel: RiskLevelSchema.optional(),
    partId: z.string().min(1).optional(),
    ownerId: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
    search: z.string().trim().max(200).optional(),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

export const GetChangeInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
  })
  .strict();

export const UpdateChangeInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10000).optional(),
    changeType: ChangeTypeSchema.optional(),
    partId: z.string().trim().max(100).nullable().optional(),
    reason: z.string().trim().min(1).max(2000).optional(),
    ownerId: z.string().trim().min(1).optional(),
    implementationDate: IsoDateSchema.nullable().optional(),
    riskLevel: RiskLevelSchema.optional(),
  })
  .strict();

export const MarkChangeOrphanedInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
  })
  .strict();

export const StartScanInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    mode: z.enum(['full', 'changed']).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const ScanBatchEventPayloadSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    runId: z.string().min(1),
    cursor: z.number().int().min(0),
    scannerVersion: z.string().min(1).max(50),
    mode: z.enum(['full', 'changed']).optional(),
  })
  .strict();

export const GetScanStatusInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    runId: z.string().min(1).optional(),
  })
  .strict();

export const ListImpactArtifactsInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    disposition: ArtifactDispositionSchema.optional(),
    accessStatus: AccessStatusSchema.optional(),
    limit: z.number().int().min(1).max(500).default(100),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

export const AddManualArtifactInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    artifactType: ArtifactTypeSchema,
    artifactRef: z.string().trim().min(1).max(2048),
    relationships: z.array(ArtifactRelationshipSchema).min(1),
    severity: RiskLevelSchema.default('medium'),
    ownerId: z.string().trim().min(1).optional(),
    requiredAction: z.string().trim().max(2000).optional(),
    evidenceUrl: z.string().url().max(2048).optional(),
    rationale: z.string().trim().max(2000).optional(),
  })
  .strict();

export const UpdateArtifactDispositionInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    artifactId: z.string().min(1),
    disposition: ArtifactDispositionSchema,
    severity: RiskLevelSchema.optional(),
    ownerId: z.string().trim().min(1).optional(),
    requiredAction: z.string().trim().max(2000).optional(),
    evidenceUrl: z.string().url().max(2048).optional(),
    rationale: z.string().trim().max(2000).optional(),
  })
  .strict();

export const RecheckArtifactReadabilityInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    artifactId: z.string().min(1),
  })
  .strict();

export const RemoveArtifactInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
    artifactId: z.string().min(1),
  })
  .strict();

export const DeleteChangeInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
  })
  .strict();

export const CheckChangeDriftInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1),
    changeId: z.string().min(1),
  })
  .strict();
