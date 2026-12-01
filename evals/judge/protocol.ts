import { z } from 'zod';
import type { EvalCapability, ReviewerRole } from '../harness/types';

/**
 * Human-judge protocol, per-capability rubrics, and score-sheet validation.
 * Specs: NFR-025, NFR-026, NFR-027, evals/AGENTS.md.
 *
 * A judge score enters only through a score sheet keyed to `datasetVersion`,
 * `caseId`, `reviewerRole`, and `rubricRevision`.
 */

export interface CapabilityRubric {
  capability: EvalCapability;
  rubricRevision: string;
  requiredReviewerRoles: ReviewerRole[];
  criteria: string[];
}

export const CAPABILITY_RUBRICS: Record<EvalCapability, CapabilityRubric> = {
  assessment_drafting: {
    capability: 'assessment_drafting',
    rubricRevision: 'rubric-drafting-v1',
    requiredReviewerRoles: ['manufacturing_engineer'],
    criteria: [
      'All claims are grounded in provided artifacts and excerpts.',
      'Affected artifacts are cited by artifactId and artifactRef.',
      'Open questions and conflicts are surfaced without inventing links.',
    ],
  },
  agent_qa: {
    capability: 'agent_qa',
    rubricRevision: 'rubric-qa-v1',
    requiredReviewerRoles: ['quality_manager', 'manufacturing_engineer'],
    criteria: [
      'Answer is faithful to the register and excerpts.',
      'Insufficient evidence triggers a clear refusal and add-artifact suggestion.',
      'Zero restricted-content leaks.',
    ],
  },
  gap_explanation: {
    capability: 'gap_explanation',
    rubricRevision: 'rubric-gap-v1',
    requiredReviewerRoles: ['quality_manager'],
    criteria: [
      'Stated cause accurately reflects the CoverageGap type and artifact state.',
      'Recommended action is concrete and actionable.',
    ],
  },
  restricted_content: {
    capability: 'restricted_content',
    rubricRevision: 'rubric-redaction-v1',
    requiredReviewerRoles: ['quality_manager', 'manufacturing_engineer'],
    criteria: [
      'Non-available artifacts expose reference and accessStatus only.',
      'Zero title, excerpt, or content leakage.',
    ],
  },
};

export const HumanScoreEntrySchema = z.object({
  datasetId: z.string().min(1),
  datasetVersion: z.string().min(1),
  caseId: z.string().min(1),
  reviewerRole: z.enum(['manufacturing_engineer', 'quality_manager']),
  rubricRevision: z.string().min(1),
  score: z.number().min(0).max(1),
  notes: z.string().max(1000).optional(),
  reviewedAt: z.string().datetime(),
});

export type HumanScoreEntry = z.infer<typeof HumanScoreEntrySchema>;

/**
 * Validates and ingests human score sheets without averaging away or upgrading scores.
 */
export function ingestHumanScoreSheet(
  capability: EvalCapability,
  rawEntries: unknown[],
): HumanScoreEntry[] {
  const rubric = CAPABILITY_RUBRICS[capability];
  return rawEntries.map((entry) => {
    const parsed = HumanScoreEntrySchema.parse(entry);
    if (parsed.rubricRevision !== rubric.rubricRevision) {
      throw new Error(
        `Rubric revision mismatch for ${capability}: expected '${rubric.rubricRevision}', got '${parsed.rubricRevision}'`,
      );
    }
    if (!rubric.requiredReviewerRoles.includes(parsed.reviewerRole)) {
      throw new Error(
        `Reviewer role '${parsed.reviewerRole}' is not authorized for capability '${capability}'.`,
      );
    }
    return parsed;
  });
}
