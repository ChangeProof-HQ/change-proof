import { z } from 'zod';

/**
 * Zod boundary schemas for Impact Workspace (FEAT-001, FEAT-003, NFR-034).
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

export const JiraIssueKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]*-[0-9]+$/, 'Enter a valid Jira issue key (for example, ENG-101).')
  .max(50);

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date in YYYY-MM-DD format.');

export const PART_REQUIRED_CHANGE_TYPES: readonly ChangeType[] = ['design', 'material', 'supplier'];

export function isPartRequiredForChangeType(changeType: ChangeType): boolean {
  return PART_REQUIRED_CHANGE_TYPES.includes(changeType);
}

export const ChangeRecordSchema = z.object({
  id: z.string().min(1),
  jiraIssueKey: JiraIssueKeySchema,
  projectId: z.string().min(1),
  title: z.string(),
  description: z.string(),
  changeType: ChangeTypeSchema,
  partId: z.string().min(1).optional(),
  reason: z.string(),
  disposition: ChangeDispositionSchema,
  status: ChangeStatusSchema,
  ownerId: z.string().min(1),
  createdBy: z.string().min(1),
  implementationDate: IsoDateSchema.optional(),
  riskLevel: RiskLevelSchema,
  coveragePercent: z.number().min(0).max(100).optional(),
  coverageStatus: CoverageStatusSchema,
  lastScanAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ChangeRecord = z.infer<typeof ChangeRecordSchema>;
export type ChangeType = z.infer<typeof ChangeTypeSchema>;
export type ChangeStatus = z.infer<typeof ChangeStatusSchema>;
export type RiskLevel = z.infer<typeof RiskLevelSchema>;
export type CoverageStatus = z.infer<typeof CoverageStatusSchema>;

export const ListChangesParamsSchema = z.object({
  status: ChangeStatusSchema.optional(),
  riskLevel: RiskLevelSchema.optional(),
  partId: z.string().min(1).optional(),
  ownerId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
});

export type ListChangesParams = z.infer<typeof ListChangesParamsSchema>;

export const ListChangesResponseSchema = z.object({
  items: z.array(ChangeRecordSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export type ListChangesResponse = z.infer<typeof ListChangesResponseSchema>;

export const CreateChangeInputSchema = z
  .object({
    idempotencyKey: z.string().min(1).optional(),
    jiraIssueKey: JiraIssueKeySchema,
    projectId: z.string().trim().min(1, 'Select or enter a project ID.').max(100),
    issueTypeId: z.string().trim().min(1, 'Issue type ID is required.').max(100),
    title: z.string().trim().min(1, 'Title is required.').max(200),
    description: z.string().max(10000),
    changeType: ChangeTypeSchema,
    partId: z.string().trim().max(100).nullable().optional(),
    reason: z.string().trim().min(1, 'Reason for change is required.').max(2000),
    ownerId: z.string().trim().min(1, 'Owner is required.'),
    implementationDate: IsoDateSchema.optional(),
    riskLevel: RiskLevelSchema,
  })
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

export type CreateChangeInput = z.infer<typeof CreateChangeInputSchema>;

export interface ChangeIntakeDraft {
  jiraIssueKey: string;
  projectId: string;
  issueTypeId: string;
  title: string;
  description: string;
  changeType: ChangeType;
  partId: string;
  reason: string;
  ownerId: string;
  implementationDate: string;
  riskLevel: RiskLevel;
}

export const DEFAULT_CHANGE_INTAKE_DRAFT: ChangeIntakeDraft = {
  jiraIssueKey: '',
  projectId: 'proj-1',
  issueTypeId: 'it-change',
  title: '',
  description: '',
  changeType: 'design',
  partId: '',
  reason: '',
  ownerId: '',
  implementationDate: '',
  riskLevel: 'medium',
};

/**
 * Validates change intake form fields and returns field-keyed error messages (FEAT-001).
 */
export function validateChangeIntakeDraft(draft: ChangeIntakeDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const payload = {
    ...draft,
    partId: draft.partId.trim() || undefined,
    implementationDate: draft.implementationDate.trim() || undefined,
  };
  const parsed = CreateChangeInputSchema.safeParse(payload);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!errors[key]) {
        errors[key] = issue.message;
      }
    }
  }
  return errors;
}

export function isPastIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const today = new Date().toISOString().slice(0, 10);
  return dateStr < today;
}

export const LookupJiraIssueResponseSchema = z.object({
  id: z.string(),
  key: z.string(),
  title: z.string(),
  description: z.string(),
  assigneeAccountId: z.string().optional(),
});
export type LookupJiraIssueResponse = z.infer<typeof LookupJiraIssueResponseSchema>;

export function mapCoverageStatusToBadge(
  status: CoverageStatus,
): 'complete' | 'incomplete' | 'stale' | 'unknown' {
  switch (status) {
    case 'complete':
      return 'complete';
    case 'incomplete':
      return 'incomplete';
    case 'stale':
      return 'stale';
    case 'not_started':
    default:
      return 'unknown';
  }
}
