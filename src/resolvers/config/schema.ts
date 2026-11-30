import { z } from 'zod';
import { AppConfigInputSchema, AppConfigSchema, ConfigExportSchema } from '../../services/config';
import { IdempotencyKeySchema } from '../lib/idempotency';

/**
 * Zod input/output schemas for Configuration resolvers.
 * Specs: FEAT-008, schema.md (AppConfig), NFR-017, NFR-020, NFR-024.
 */

export const GetSettingsInputSchema = z.object({}).strict();

export const ProjectOptionSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  name: z.string().min(1),
});

export const IssueTypeOptionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

export const RecipientOptionSchema = z.object({
  accountId: z.string().min(1),
  displayName: z.string().min(1),
});

export const IntegrationsAvailabilitySchema = z.object({
  agentAvailable: z.boolean(),
  agentUnavailableReason: z.string().optional(),
  mcpAvailable: z.boolean(),
  mcpUnavailableReason: z.string().optional(),
});

export const SettingsMetadataSchema = z.object({
  isAdmin: z.boolean(),
  requestedScopes: z.array(z.string()),
  availableProjects: z.array(ProjectOptionSchema),
  availableIssueTypes: z.array(IssueTypeOptionSchema),
  availableRecipients: z.array(RecipientOptionSchema),
  integrationsAvailability: IntegrationsAvailabilitySchema,
});

export const SettingsLoadResultSchema = z.object({
  config: AppConfigSchema.nullable(),
  metadata: SettingsMetadataSchema,
});

export const SaveSettingsInputSchema = AppConfigInputSchema.extend({
  idempotencyKey: IdempotencyKeySchema.optional(),
}).strict();

export const SaveSettingsOutputSchema = AppConfigSchema;

export const ExportSettingsInputSchema = z.object({}).strict();

export const ExportSettingsOutputSchema = ConfigExportSchema;

export type GetSettingsInput = z.infer<typeof GetSettingsInputSchema>;
export type SettingsMetadata = z.infer<typeof SettingsMetadataSchema>;
export type SettingsLoadResult = z.infer<typeof SettingsLoadResultSchema>;
export type SaveSettingsInput = z.infer<typeof SaveSettingsInputSchema>;
export type SaveSettingsOutput = z.infer<typeof SaveSettingsOutputSchema>;
export type ExportSettingsInput = z.infer<typeof ExportSettingsInputSchema>;
export type ExportSettingsOutput = z.infer<typeof ExportSettingsOutputSchema>;
