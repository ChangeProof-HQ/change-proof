import { z } from 'zod';
import {
  AccessStatusContextSchema,
  AccessStatusSchema,
  AccessStatusSourceSchema,
  ArtifactDispositionSchema,
  ArtifactRelationshipSchema,
  ArtifactSourceSchema,
  ArtifactTypeSchema,
  ChangeDispositionSchema,
  ChangeStatusSchema,
  ChangeTypeSchema,
  CoverageRunStatusSchema,
  CoverageStatusSchema,
  isPartRequiredForChangeType,
  IsoDateSchema,
  JiraIssueKeySchema,
  RiskLevelSchema,
} from '../../services/change-impact';
import { IdempotencyKeySchema } from '../lib/idempotency';

/**
 * Zod input and output schemas for `src/resolvers/changes/`.
 * Every input schema is `.strict()` to reject unknown or spoofed identity fields (NFR-017, NFR-020).
 */

export const ChangeRecordOutputSchema = z.object({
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

export const ImpactArtifactOutputSchema = z
  .object({
    id: z.string().min(1),
    changeId: z.string().min(1),
    artifactType: ArtifactTypeSchema,
    artifactRef: z.string().min(1),
    title: z.string().optional(),
    relationships: z.array(ArtifactRelationshipSchema).min(1),
    accessStatus: AccessStatusSchema,
    accessStatusCheckedAt: z.string(),
    accessStatusSource: AccessStatusSourceSchema,
    accessStatusContext: AccessStatusContextSchema,
    disposition: ArtifactDispositionSchema,
    severity: RiskLevelSchema,
    ownerId: z.string().optional(),
    requiredAction: z.string().optional(),
    evidenceUrl: z.string().optional(),
    rationale: z.string().optional(),
    decidedBy: z.string().optional(),
    decidedAt: z.string().optional(),
    lastVerifiedAt: z.string().optional(),
    source: ArtifactSourceSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .transform((artifact) => {
    if (artifact.accessStatus !== 'available') {
      const sanitized = { ...artifact };
      delete sanitized.title;
      return sanitized;
    }
    return artifact;
  });

export const CoverageRunOutputSchema = z.object({
  id: z.string().min(1),
  changeId: z.string().min(1),
  status: CoverageRunStatusSchema,
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
  scannerVersion: z.string(),
  artifactCount: z.number().int().min(0),
  decidedCount: z.number().int().min(0),
  gapCount: z.number().int().min(0),
  coveragePercent: z.number().min(0).max(100),
  summary: z.string().optional(),
  errorCode: z.string().optional(),
  errorMessage: z.string().optional(),
  triggeredBy: z.string().min(1),
  createdAt: z.string(),
});

export const CreateChangeRequestSchema = z
  .object({
    idempotencyKey: IdempotencyKeySchema.optional(),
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

export const ListChangesRequestSchema = z
  .object({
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

export const ListChangesOutputSchema = z.object({
  items: z.array(ChangeRecordOutputSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const GetChangeRequestSchema = z
  .object({
    changeId: z.string().min(1),
  })
  .strict();

export const UpdateChangeRequestSchema = z
  .object({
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

export const StartScanRequestSchema = z
  .object({
    idempotencyKey: IdempotencyKeySchema.optional(),
    changeId: z.string().min(1),
    mode: z.enum(['full', 'changed']).optional(),
  })
  .strict();

export const StartScanOutputSchema = z.object({
  run: CoverageRunOutputSchema,
  replayed: z.boolean(),
  mode: z.enum(['full', 'changed']).optional(),
});

export const DriftReasonSchema = z.enum([
  'content',
  'revision',
  'owner',
  'certification',
  'deleted',
]);

export const DriftFindingOutputSchema = z.object({
  artifactId: z.string().min(1),
  artifactRef: z.string().min(1),
  artifactType: ArtifactTypeSchema,
  reasons: z.array(DriftReasonSchema).min(1),
});

export const CheckChangeDriftRequestSchema = z
  .object({
    changeId: z.string().min(1),
  })
  .strict();

export const CheckChangeDriftOutputSchema = z.object({
  changeId: z.string().min(1),
  checkedCount: z.number().int().min(0),
  changedCount: z.number().int().min(0),
  stale: z.boolean(),
  coverageStatus: CoverageStatusSchema,
  findings: z.array(DriftFindingOutputSchema),
});

export const GetScanStatusRequestSchema = z
  .object({
    changeId: z.string().min(1),
    runId: z.string().min(1).optional(),
  })
  .strict();

export const ScanStepProgressSchema = z.object({
  key: z.enum(['direct', 'graph', 'registry', 'probing']),
  label: z.string(),
  status: z.enum(['pending', 'running', 'completed', 'warning', 'skipped']),
  detail: z.string().optional(),
  count: z.number().int().min(0).optional(),
});

export const GetScanStatusOutputSchema = z.object({
  run: CoverageRunOutputSchema,
  progress: z
    .object({
      cursor: z.number().int().min(0),
      totalCandidates: z.number().int().min(0),
      discoveredCount: z.number().int().min(0),
      partialReasons: z.array(z.string()),
      stage: z.enum(['discovering', 'probing', 'computing']).optional(),
      etaSeconds: z.number().nonnegative().nullable().optional(),
      steps: z.array(ScanStepProgressSchema).optional(),
    })
    .optional(),
});

export const ListImpactArtifactsRequestSchema = z
  .object({
    changeId: z.string().min(1),
    disposition: ArtifactDispositionSchema.optional(),
    accessStatus: AccessStatusSchema.optional(),
    limit: z.number().int().min(1).max(500).default(100),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

export const ListImpactArtifactsOutputSchema = z.object({
  items: z.array(ImpactArtifactOutputSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const AddManualArtifactRequestSchema = z
  .object({
    idempotencyKey: IdempotencyKeySchema.optional(),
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

export const UpdateArtifactDispositionRequestSchema = z
  .object({
    idempotencyKey: IdempotencyKeySchema.optional(),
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

export const RecheckArtifactReadabilityRequestSchema = z
  .object({
    changeId: z.string().min(1),
    artifactId: z.string().min(1),
  })
  .strict();

export const RemoveArtifactRequestSchema = z
  .object({
    changeId: z.string().min(1),
    artifactId: z.string().min(1),
  })
  .strict();

export const RemoveArtifactOutputSchema = z.object({
  deleted: z.boolean(),
  artifactId: z.string(),
});

export const DeleteChangeRequestSchema = z
  .object({
    changeId: z.string().min(1),
  })
  .strict();

export const DeleteChangeOutputSchema = z.object({
  deleted: z.boolean(),
  changeId: z.string(),
});

export const LookupJiraIssueRequestSchema = z
  .object({
    jiraIssueKey: z.string().trim().min(1),
  })
  .strict();

export const LookupJiraIssueOutputSchema = z.object({
  id: z.string(),
  key: z.string(),
  title: z.string(),
  description: z.string(),
  assigneeAccountId: z.string().optional(),
});

export const ResolveUsersRequestSchema = z
  .object({
    accountIds: z.array(z.string().trim().min(1)).max(50),
  })
  .strict();

export const ResolveUsersOutputSchema = z.object({
  users: z.record(z.string(), z.string()),
});

export const SearchUsersRequestSchema = z
  .object({
    query: z.string().trim().max(100),
  })
  .strict();

export const SearchUsersOutputSchema = z.object({
  users: z.array(
    z.object({
      accountId: z.string().min(1),
      displayName: z.string().min(1),
    }),
  ),
});

export const SearchJiraIssuesRequestSchema = z
  .object({
    query: z.string().trim().max(100).default(''),
  })
  .strict();

export const SearchJiraIssuesOutputSchema = z.object({
  issues: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      summary: z.string(),
    }),
  ),
});

export type ChangeRecordOutput = z.infer<typeof ChangeRecordOutputSchema>;
export type ImpactArtifactOutput = z.infer<typeof ImpactArtifactOutputSchema>;
export type CoverageRunOutput = z.infer<typeof CoverageRunOutputSchema>;
export type ListChangesOutput = z.infer<typeof ListChangesOutputSchema>;
export type StartScanOutput = z.infer<typeof StartScanOutputSchema>;
export type CheckChangeDriftOutput = z.infer<typeof CheckChangeDriftOutputSchema>;
export type GetScanStatusOutput = z.infer<typeof GetScanStatusOutputSchema>;
export type ListImpactArtifactsOutput = z.infer<typeof ListImpactArtifactsOutputSchema>;
export type LookupJiraIssueOutput = z.infer<typeof LookupJiraIssueOutputSchema>;
