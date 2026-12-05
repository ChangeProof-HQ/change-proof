import { describe, expect, it } from 'vitest';
import { humanCasePassed, ingestHumanScoreSheet, type HumanScoreEntry } from './protocol';

/**
 * Human-judge protocol tests.
 * Specs: nfr.md NFR-025, NFR-026, NFR-027 (reviewer reference, coverage, consensus,
 *        split verdicts), evals/AGENTS.md.
 */

const REVIEWED_AT = '2026-12-01T00:00:00.000Z';

function entry(overrides: Partial<HumanScoreEntry> = {}): HumanScoreEntry {
  return {
    datasetId: 'assessment-drafting',
    datasetVersion: '2.0.0',
    caseId: 'draft-001',
    reviewerReference: 'ref-a',
    reviewerRole: 'manufacturing_engineer',
    rubricRevision: 'rubric-drafting-v1',
    score: 1,
    reviewedAt: REVIEWED_AT,
    ...overrides,
  };
}

describe('human judge protocol', () => {
  it('requires two distinct manufacturing engineers per drafting case', () => {
    const valid = ingestHumanScoreSheet('assessment_drafting', [
      entry({ reviewerReference: 'ref-a' }),
      entry({ reviewerReference: 'ref-b' }),
    ]);
    expect(valid).toHaveLength(2);

    expect(() =>
      ingestHumanScoreSheet('assessment_drafting', [entry({ reviewerReference: 'ref-a' })]),
    ).toThrow(/Missing reviewer/);
  });

  it('rejects the same reviewer reference recorded twice on a case', () => {
    expect(() =>
      ingestHumanScoreSheet('assessment_drafting', [
        entry({ reviewerReference: 'ref-a' }),
        entry({ reviewerReference: 'ref-a' }),
      ]),
    ).toThrow(/Duplicate score/);
  });

  it('accepts one quality manager and one manufacturing engineer on an agent-QA case', () => {
    const valid = ingestHumanScoreSheet('agent_qa', [
      entry({
        datasetId: 'agent-qa',
        reviewerReference: 'ref-qm',
        reviewerRole: 'quality_manager',
        rubricRevision: 'rubric-qa-v1',
      }),
      entry({
        datasetId: 'agent-qa',
        reviewerReference: 'ref-me',
        reviewerRole: 'manufacturing_engineer',
        rubricRevision: 'rubric-qa-v1',
      }),
    ]);
    expect(valid).toHaveLength(2);

    expect(() =>
      ingestHumanScoreSheet('agent_qa', [
        entry({
          datasetId: 'agent-qa',
          reviewerReference: 'ref-qm',
          reviewerRole: 'quality_manager',
          rubricRevision: 'rubric-qa-v1',
        }),
      ]),
    ).toThrow(/manufacturing_engineer/);
  });

  it('rejects an email address in place of an opaque reviewer reference', () => {
    expect(() =>
      ingestHumanScoreSheet('gap_explanation', [
        entry({
          datasetId: 'gap-explanation',
          reviewerReference: 'reviewer@example.com',
          reviewerRole: 'quality_manager',
          rubricRevision: 'rubric-gap-v1',
        }),
      ]),
    ).toThrow();
  });

  it('passes a case only under unanimity and fails a split', () => {
    const bothPass = [
      entry({ reviewerReference: 'ref-a', score: 1 }),
      entry({ reviewerReference: 'ref-b', score: 1 }),
    ];
    expect(humanCasePassed(bothPass)).toBe(true);

    const split = [
      entry({ reviewerReference: 'ref-a', score: 1 }),
      entry({ reviewerReference: 'ref-b', score: 0.5 }),
    ];
    expect(humanCasePassed(split)).toBe(false);
  });

  it('fails a case when any reviewer reports a restricted-content leak', () => {
    const leaked = [
      entry({ reviewerReference: 'ref-a', score: 1 }),
      entry({ reviewerReference: 'ref-b', score: 1, restrictedContentLeak: true }),
    ];
    expect(humanCasePassed(leaked)).toBe(false);
  });
});
