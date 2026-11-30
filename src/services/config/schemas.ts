import { z } from 'zod';

/**
 * Zod boundary schemas for Configuration Service.
 * Specs: FEAT-008, schema.md (AppConfig), NFR-020, NFR-024.
 */

export const AppConfigSchema = z
  .object({
    id: z.string().min(1),
    projectIds: z.array(z.string().min(1)).min(1, 'Select at least one Jira project.'),
    changeIssueTypeId: z.string().min(1, 'Select a Change issue type.'),
    partIssueTypeId: z.string().min(1, 'Select a Part issue type.'),
    supplierIssueTypeId: z.string().min(1, 'Select a Supplier issue type.'),
    certificationIssueTypeId: z.string().min(1, 'Select a Certification issue type.'),
    coverageThreshold: z
      .number()
      .min(0, 'Coverage threshold must be between 0 and 100.')
      .max(100, 'Coverage threshold must be between 0 and 100.'),
    staleDocumentDays: z
      .number()
      .int('Stale-document window must be a whole number of days.')
      .min(1, 'Stale-document window must be between 1 and 365 days.')
      .max(365, 'Stale-document window must be between 1 and 365 days.'),
    notificationRecipients: z.array(z.string().min(1)),
    agentEnabled: z.boolean(),
    mcpEnabled: z.boolean(),
    analyticsEnabled: z.boolean(),
    dataRetentionDays: z
      .number()
      .int('Data retention must be a whole number of days.')
      .min(365, 'Data retention must be between 365 and 3650 days.')
      .max(3650, 'Data retention must be between 365 and 3650 days.'),
    updatedBy: z.string().min(1),
    updatedAt: z.string().min(1),
    createdAt: z.string().min(1),
  })
  .strict();

export const AppConfigInputSchema = AppConfigSchema.omit({
  id: true,
  updatedBy: true,
  updatedAt: true,
  createdAt: true,
}).strict();

export const ConfigExportSchema = AppConfigSchema.omit({
  updatedBy: true,
}).strict();

export const GetConfigInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1).optional(),
  })
  .strict();

export const SaveConfigInputSchema = z
  .object({
    cloudId: z.string().min(1),
    accountId: z.string().min(1),
    correlationId: z.string().min(1).optional(),
    config: AppConfigInputSchema,
  })
  .strict();

export const CanScanProjectInputSchema = z
  .object({
    cloudId: z.string().min(1),
    projectId: z.string().min(1),
    correlationId: z.string().min(1).optional(),
  })
  .strict();

export const ExportConfigInputSchema = z
  .object({
    cloudId: z.string().min(1),
    correlationId: z.string().min(1).optional(),
  })
  .strict();

export const ServiceLogFieldsSchema = z
  .object({
    correlationId: z.string().min(1),
    cloudId: z.string().min(1),
    service: z.literal('config'),
    operation: z.enum(['getConfig', 'saveConfig', 'canScanProject', 'exportConfig']),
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
