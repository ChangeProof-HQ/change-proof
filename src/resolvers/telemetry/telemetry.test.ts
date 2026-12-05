// @vitest-environment node
/**
 * Telemetry resolver boundary tests.
 * Specs: architecture.md (Product Events consent gate; Analytics and Evaluation
 *        Service), NFR-033, NFR-024, NFR-025..NFR-027, ADR-004.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsService } from '../../services/analytics';
import { ERROR_CODES } from '../lib/errors';
import { createTelemetryResolvers } from './resolver';

const CONTEXT = {
  accountId: 'acc-maya',
  cloudId: 'cloud-1',
  correlationId: 'corr-1',
};

function baseAnalyticsService(overrides: Partial<AnalyticsService> = {}): AnalyticsService {
  return {
    emit: vi.fn(),
    runRetention: vi.fn(),
    eraseSubject: vi.fn(),
    runEvaluation: vi.fn(),
    ingestEvaluationScores: vi.fn(),
    ...overrides,
  } as unknown as AnalyticsService;
}

function validPayload() {
  return {
    event: {
      name: 'change_created',
      payload: {
        change_id: 'change-1',
        project_id: 'project-1',
        change_type: 'design',
        risk_level: 'high',
        source: 'workspace',
      },
    },
  };
}

function runEvaluationPayload(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: 'eval-run-1',
    capability: 'assessment_drafting',
    ...overrides,
  };
}

function scoreSheetPayload(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: 'eval-ingest-1',
    capability: 'assessment_drafting',
    sheets: [
      {
        datasetId: 'assessment-drafting',
        datasetVersion: '2.0.0',
        rubricRevision: 'rubric-drafting-v1',
        scores: [
          {
            caseId: 'draft-001',
            reviewerReference: 'ref-a',
            reviewerRole: 'manufacturing_engineer',
            score: 1,
          },
          {
            caseId: 'draft-001',
            reviewerReference: 'ref-b',
            reviewerRole: 'manufacturing_engineer',
            score: 1,
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('telemetry resolvers', () => {
  it('derives the actor from the Forge context and accepts a catalog event', async () => {
    const emit = vi.fn(async () => ({
      ok: true as const,
      value: { accepted: true, duplicate: false },
    }));
    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({ emit }),
    });

    const result = await resolvers.trackEvent({ payload: validPayload(), context: CONTEXT });
    expect(result).toEqual({ accepted: true });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        cloudId: 'cloud-1',
        actorId: 'acc-maya',
        event: expect.objectContaining({ name: 'change_created' }),
      }),
    );
  });

  it('returns no error when consent is withdrawn', async () => {
    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({
        async emit() {
          return {
            ok: true as const,
            value: { accepted: false, duplicate: false, reason: 'consent_disabled' as const },
          };
        },
      }),
    });

    const result = await resolvers.trackEvent({ payload: validPayload(), context: CONTEXT });
    expect(result).toEqual({ accepted: false, reason: 'consent_disabled' });
  });

  it('rejects an undeclared payload field before the service is called', async () => {
    const emit = vi.fn();
    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({ emit }),
    });

    await expect(
      resolvers.trackEvent({
        payload: {
          event: {
            name: 'change_created',
            payload: {
              change_id: 'change-1',
              project_id: 'project-1',
              change_type: 'design',
              risk_level: 'high',
              source: 'workspace',
              title: 'Sensitive title',
            },
          },
        },
        context: CONTEXT,
      }),
    ).rejects.toBeInstanceOf(Error);

    expect(emit).not.toHaveBeenCalled();
  });

  it('requires an administrator for data-subject erasure', async () => {
    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService(),
      auth: {
        async isAdmin() {
          return false;
        },
      },
    });

    await expect(
      resolvers.eraseSubject({
        payload: { subjectAccountId: 'acc-subject' },
        context: CONTEXT,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });

  it('requires an administrator to run an evaluation', async () => {
    const runEvaluation = vi.fn();
    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({ runEvaluation }),
      auth: {
        async isAdmin() {
          return false;
        },
      },
    });

    await expect(
      resolvers.runEvaluation({ payload: runEvaluationPayload(), context: CONTEXT }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
    expect(runEvaluation).not.toHaveBeenCalled();
  });

  it('runs one capability suite and replays the same idempotency key', async () => {
    const runEvaluation = vi.fn(async () => ({
      ok: true as const,
      value: {
        runId: 'eval-run-1',
        capability: 'assessment_drafting' as const,
        datasetId: 'assessment-drafting',
        datasetVersion: '1.0.0',
        modelId: 'claude-sonnet-4-6',
        caseCount: 3,
        completedAt: '2026-12-05T09:00:00.000Z',
        duplicate: false,
      },
    }));
    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({ runEvaluation }),
      auth: {
        async isAdmin() {
          return true;
        },
      },
    });

    const first = await resolvers.runEvaluation({
      payload: runEvaluationPayload(),
      context: CONTEXT,
    });
    const second = await resolvers.runEvaluation({
      payload: runEvaluationPayload(),
      context: CONTEXT,
    });

    expect(first).toEqual(second);
    expect(first.runId).toBe('eval-run-1');
    expect(runEvaluation).toHaveBeenCalledTimes(1);
    expect(runEvaluation).toHaveBeenCalledWith(
      expect.objectContaining({
        cloudId: 'cloud-1',
        accountId: 'acc-maya',
        capability: 'assessment_drafting',
        idempotencyKey: 'eval-run-1',
      }),
    );
  });

  it('requires an administrator to ingest human scores and forwards the sheet', async () => {
    const ingestEvaluationScores = vi.fn(async () => ({
      ok: true as const,
      value: {
        evaluationGroupId: 'evalgroup-1',
        capability: 'assessment_drafting' as const,
        status: 'pass' as const,
        runs: [
          {
            evaluationRunId: 'evalrun-1',
            evaluationGroupId: 'evalgroup-1',
            capability: 'assessment_drafting' as const,
            datasetVersion: '2.0.0',
            metricName: 'grounded_claim_accuracy',
            caseCount: 3,
            passCount: 3,
            metricValue: 1,
            threshold: 0.95,
            status: 'pass' as const,
            failingCaseIds: [],
          },
        ],
        duplicate: false,
      },
    }));
    const denied = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({ ingestEvaluationScores }),
      auth: {
        async isAdmin() {
          return false;
        },
      },
    });
    await expect(
      denied.ingestEvaluationScores({ payload: scoreSheetPayload(), context: CONTEXT }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({ ingestEvaluationScores }),
      auth: {
        async isAdmin() {
          return true;
        },
      },
    });
    const result = await resolvers.ingestEvaluationScores({
      payload: scoreSheetPayload(),
      context: CONTEXT,
    });

    expect(result.status).toBe('pass');
    expect(result.evaluationGroupId).toBe('evalgroup-1');
    expect(result.runs[0]?.evaluationRunId).toBe('evalrun-1');
    expect(ingestEvaluationScores).toHaveBeenCalledWith(
      expect.objectContaining({
        cloudId: 'cloud-1',
        accountId: 'acc-maya',
        capability: 'assessment_drafting',
        sheets: scoreSheetPayload().sheets,
      }),
    );
    expect(JSON.stringify(result)).not.toContain('ref-a');
    expect(JSON.stringify(result)).not.toContain('ref-b');
  });

  it('rejects a client-supplied identity or installation field', async () => {
    const runEvaluation = vi.fn();
    const resolvers = createTelemetryResolvers({
      analyticsService: baseAnalyticsService({ runEvaluation }),
      auth: {
        async isAdmin() {
          return true;
        },
      },
    });

    await expect(
      resolvers.runEvaluation({
        payload: runEvaluationPayload({ cloudId: 'attacker-cloud', accountId: 'attacker' }),
        context: CONTEXT,
      }),
    ).rejects.toBeInstanceOf(Error);
    expect(runEvaluation).not.toHaveBeenCalled();
  });
});
