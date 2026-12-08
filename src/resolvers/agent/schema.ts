import { z } from 'zod';

/**
 * Zod input and output schemas for Rovo Impact Agent resolvers (`FEAT-006`).
 * Unknown keys and client-supplied identity fields are strictly rejected (NFR-016, NFR-020).
 */

export const DraftAssessmentRequestSchema = z
  .object({
    changeId: z.string().min(1).max(128),
  })
  .strict();

export type DraftAssessmentRequest = z.infer<typeof DraftAssessmentRequestSchema>;

export const ChatHistoryTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(1500),
});

export type ChatHistoryTurn = z.infer<typeof ChatHistoryTurnSchema>;

export const AskAgentRequestSchema = z
  .object({
    changeId: z.string().min(1).max(128),
    question: z.string().trim().min(1).max(2000),
    history: z.array(ChatHistoryTurnSchema).max(10).optional(),
  })
  .strict();

export type AskAgentRequest = z.infer<typeof AskAgentRequestSchema>;

export const ExplainGapRequestSchema = z
  .object({
    changeId: z.string().min(1).max(128),
    gapId: z.string().min(1).max(128).optional(),
  })
  .strict();

export type ExplainGapRequest = z.infer<typeof ExplainGapRequestSchema>;

export const AgentFindingOutputSchema = z.object({
  id: z.string().min(1),
  artifactId: z.string().min(1),
  artifactRef: z.string().min(1),
  artifactType: z.enum([
    'jira_work_item',
    'confluence_page',
    'part_record',
    'supplier_record',
    'certification_record',
    'external_link',
  ]),
  citation: z.string().min(1),
  proposedDisposition: z.enum(['affected', 'not_affected', 'unknown', 'deferred']),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  rationale: z.string().min(1),
  accessStatus: z.enum([
    'available',
    'restricted',
    'missing',
    'unavailable',
    'unverified',
    'unknown',
  ]),
  accessBlocked: z.boolean(),
  redactionNotice: z.string().optional(),
});

export const AgentOpenQuestionOutputSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  relatedArtifactRefs: z.array(z.string().min(1)),
  blocking: z.boolean(),
});

export const AgentRecommendedActionOutputSchema = z.object({
  id: z.string().min(1),
  action: z.string().min(1),
  targetArtifactRef: z.string().min(1).optional(),
  priority: z.enum(['low', 'medium', 'high']),
});

export const AgentConflictOutputSchema = z.object({
  artifactRefs: z.array(z.string().min(1)).min(2),
  description: z.string().min(1),
});

export const AgentResponseOutputSchema = z.object({
  status: z.enum(['ok', 'fallback']),
  fallbackReason: z
    .enum([
      'refusal',
      'timeout',
      'rate_limited',
      'invalid_output',
      'provider_unavailable',
      'disabled',
    ])
    .optional(),
  summary: z.string().min(1),
  findings: z.array(AgentFindingOutputSchema),
  openQuestions: z.array(AgentOpenQuestionOutputSchema),
  recommendedActions: z.array(AgentRecommendedActionOutputSchema),
  conflicts: z.array(AgentConflictOutputSchema).optional(),
  truncated: z.boolean().optional(),
  totalArtifactCount: z.number().int().nonnegative().optional(),
  modelId: z.string().min(1),
  promptVersion: z.string().min(1),
});

export type AgentResponseOutput = z.infer<typeof AgentResponseOutputSchema>;
