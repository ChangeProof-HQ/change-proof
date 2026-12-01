// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearRegisteredResolvers, handler, registerResolvers } from '../index';
import { ERROR_CODES } from '../lib/errors';
import { createAgentResolvers } from './resolver';
import type { AgentResponseOutput } from './schema';

const SAMPLE_OUTPUT: AgentResponseOutput = {
  status: 'ok',
  summary: 'ECO-1042 touches CONF-101.',
  findings: [
    {
      id: 'finding-1',
      artifactId: 'art-1',
      artifactRef: 'CONF-101',
      artifactType: 'confluence_page',
      citation: 'CONF-101: Titanium Housing Assembly SOP',
      proposedDisposition: 'affected',
      severity: 'high',
      rationale: 'Assembly SOP references flange thickness.',
      accessStatus: 'available',
      accessBlocked: false,
    },
  ],
  openQuestions: [],
  recommendedActions: [],
  modelId: 'claude-sonnet-4-6',
  promptVersion: 'assessment-drafting-v1',
};

describe('src/resolvers/agent', () => {
  afterEach(() => {
    clearRegisteredResolvers();
  });

  it('rejects unknown/spoofed payload fields and missing auth context', async () => {
    const resolvers = createAgentResolvers({
      agentService: {
        draftAssessment: vi.fn(async () => SAMPLE_OUTPUT),
        askQuestion: vi.fn(async () => SAMPLE_OUTPUT),
        explainGap: vi.fn(async () => SAMPLE_OUTPUT),
      },
      changeImpactService: {
        getChange: vi.fn(async () => ({
          ok: true as const,
          value: {
            id: 'chg-1',
            jiraIssueKey: 'ECO-1042',
            projectId: 'proj-1',
            title: 'Change',
            description: 'Desc',
            changeType: 'design' as const,
            partId: 'P-1',
            reason: 'Reason',
            disposition: 'pending' as const,
            status: 'assessing' as const,
            ownerId: 'acc-1',
            createdBy: 'acc-1',
            riskLevel: 'high' as const,
            coverageStatus: 'incomplete' as const,
            createdAt: '2026-11-01T00:00:00.000Z',
            updatedAt: '2026-11-01T00:00:00.000Z',
          },
        })),
      },
      auth: {
        canAccessProject: vi.fn(async () => true),
      },
    });

    registerResolvers(resolvers);

    const spoofedRes = await handler(
      {
        call: {
          functionKey: 'draftAssessment',
          payload: { changeId: 'chg-1', accountId: 'attacker' },
        },
        context: { accountId: 'acc-1', cloudId: 'cloud-1', correlationId: 'c-1' },
      },
      {} as never,
    );
    expect(spoofedRes).toMatchObject({
      ok: false,
      error: { code: ERROR_CODES.VALIDATION_ERROR, correlationId: 'c-1' },
    });

    const unauthRes = await handler(
      {
        call: {
          functionKey: 'askAgent',
          payload: { changeId: 'chg-1', question: 'What does this touch?' },
        },
        context: { correlationId: 'c-2' },
      },
      {} as never,
    );
    expect(unauthRes).toMatchObject({
      ok: false,
      error: { code: ERROR_CODES.UNAUTHORIZED, correlationId: 'c-2' },
    });
  });

  it('denies access when user lacks project permission and succeeds when authorized', async () => {
    const canAccessProject = vi.fn(async () => false);
    const draftAssessment = vi.fn(async () => SAMPLE_OUTPUT);

    const resolvers = createAgentResolvers({
      agentService: {
        draftAssessment,
        askQuestion: vi.fn(async () => SAMPLE_OUTPUT),
        explainGap: vi.fn(async () => SAMPLE_OUTPUT),
      },
      changeImpactService: {
        getChange: vi.fn(async () => ({
          ok: true as const,
          value: {
            id: 'chg-1',
            jiraIssueKey: 'ECO-1042',
            projectId: 'proj-secret',
            title: 'Change',
            description: 'Desc',
            changeType: 'design' as const,
            partId: 'P-1',
            reason: 'Reason',
            disposition: 'pending' as const,
            status: 'assessing' as const,
            ownerId: 'acc-1',
            createdBy: 'acc-1',
            riskLevel: 'high' as const,
            coverageStatus: 'incomplete' as const,
            createdAt: '2026-11-01T00:00:00.000Z',
            updatedAt: '2026-11-01T00:00:00.000Z',
          },
        })),
      },
      auth: { canAccessProject },
    });

    registerResolvers(resolvers);

    const forbiddenErr = await resolvers
      .draftAssessment({
        payload: { changeId: 'chg-1' },
        context: { accountId: 'acc-1', cloudId: 'cloud-1', correlationId: 'c-3' },
      })
      .catch((e: unknown) => e);
    expect(forbiddenErr).toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });
    expect(draftAssessment).not.toHaveBeenCalled();

    canAccessProject.mockResolvedValue(true);
    const okRes = await resolvers.draftAssessment({
      payload: { changeId: 'chg-1' },
      context: { accountId: 'acc-1', cloudId: 'cloud-1', correlationId: 'c-4' },
    });
    expect(okRes).toMatchObject({
      status: 'ok',
      modelId: 'claude-sonnet-4-6',
    });

    const explainRes = await resolvers.explainGap({
      payload: { changeId: 'chg-1', gapId: 'gap-1' },
      context: { accountId: 'acc-1', cloudId: 'cloud-1', correlationId: 'c-5' },
    });
    expect(explainRes).toMatchObject({
      status: 'ok',
      modelId: 'claude-sonnet-4-6',
    });
  });
});
