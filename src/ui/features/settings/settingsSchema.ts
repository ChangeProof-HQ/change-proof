import { z } from 'zod';

/**
 * Zod schema for AppConfig matching docs/ChangeProof/schema.md (FEAT-008).
 */
export const AppConfigSchema = z.object({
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
  dataRetentionDays: z.number().int().min(365).max(3650),
  updatedBy: z.string().min(1),
  updatedAt: z.string().min(1),
  createdAt: z.string().min(1),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export const AppConfigInputSchema = AppConfigSchema.omit({
  id: true,
  updatedBy: true,
  updatedAt: true,
  createdAt: true,
});

export type AppConfigInput = z.infer<typeof AppConfigInputSchema>;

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

export type SettingsMetadata = z.infer<typeof SettingsMetadataSchema>;

export const SettingsLoadResultSchema = z.object({
  config: AppConfigSchema.nullable(),
  metadata: SettingsMetadataSchema,
});

export type SettingsLoadResult = z.infer<typeof SettingsLoadResultSchema>;

export interface SettingsDraft {
  projectIds: string[];
  changeIssueTypeId: string;
  partIssueTypeId: string;
  supplierIssueTypeId: string;
  certificationIssueTypeId: string;
  coverageThreshold: number;
  staleDocumentDays: number;
  notificationRecipients: string[];
  agentEnabled: boolean;
  mcpEnabled: boolean;
  analyticsEnabled: boolean;
  dataRetentionDays: number;
}

export const DEFAULT_SETTINGS_DRAFT: SettingsDraft = {
  projectIds: [],
  changeIssueTypeId: '',
  partIssueTypeId: '',
  supplierIssueTypeId: '',
  certificationIssueTypeId: '',
  coverageThreshold: 80,
  staleDocumentDays: 90,
  notificationRecipients: [],
  agentEnabled: true,
  mcpEnabled: true,
  analyticsEnabled: true,
  dataRetentionDays: 2555,
};

export type IssueTypeMappingField =
  'changeIssueTypeId' | 'partIssueTypeId' | 'supplierIssueTypeId' | 'certificationIssueTypeId';

export const ISSUE_TYPE_MAPPING_FIELDS: ReadonlyArray<{
  field: IssueTypeMappingField;
  label: string;
}> = [
  { field: 'changeIssueTypeId', label: 'Change issue type' },
  { field: 'partIssueTypeId', label: 'Part issue type' },
  { field: 'supplierIssueTypeId', label: 'Supplier issue type' },
  { field: 'certificationIssueTypeId', label: 'Certification issue type' },
];

/**
 * Returns issue-type mapping fields whose configured ID no longer exists in Jira.
 */
export function getBrokenIssueTypeFields(
  draft: Pick<SettingsDraft, IssueTypeMappingField>,
  availableIssueTypes: ReadonlyArray<{ id: string }>,
): IssueTypeMappingField[] {
  const validIds = new Set(availableIssueTypes.map((item) => item.id));
  return ISSUE_TYPE_MAPPING_FIELDS.map((item) => item.field).filter((field) => {
    const value = draft[field];
    return value.length > 0 && !validIds.has(value);
  });
}

/**
 * Validates settings fields and returns field-keyed error messages.
 */
export function validateSettingsDraft(
  draft: SettingsDraft,
  availableIssueTypes: ReadonlyArray<{ id: string }>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const parsed = AppConfigInputSchema.safeParse(draft);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!errors[key]) {
        errors[key] = issue.message;
      }
    }
  }

  for (const brokenField of getBrokenIssueTypeFields(draft, availableIssueTypes)) {
    if (!errors[brokenField]) {
      errors[brokenField] = 'Configured issue type no longer exists. Repair this mapping.';
    }
  }

  return errors;
}

/**
 * Produces a secret-free JSON string for exporting saved configuration (FEAT-008).
 */
export function serializeConfigForExport(config: AppConfig): string {
  const exportPayload = {
    id: config.id,
    projectIds: config.projectIds,
    changeIssueTypeId: config.changeIssueTypeId,
    partIssueTypeId: config.partIssueTypeId,
    supplierIssueTypeId: config.supplierIssueTypeId,
    certificationIssueTypeId: config.certificationIssueTypeId,
    coverageThreshold: config.coverageThreshold,
    staleDocumentDays: config.staleDocumentDays,
    notificationRecipients: config.notificationRecipients,
    agentEnabled: config.agentEnabled,
    mcpEnabled: config.mcpEnabled,
    analyticsEnabled: config.analyticsEnabled,
    dataRetentionDays: config.dataRetentionDays,
    updatedAt: config.updatedAt,
    createdAt: config.createdAt,
  };
  return JSON.stringify(exportPayload, null, 2);
}
