// @vitest-environment node
/**
 * Production evaluation model port prompt-assembly tests.
 * Specs: NFR-025..NFR-027 (golden-set grounding in available excerpts),
 *        NFR-034 (non-available artifacts stay reference-and-status only),
 *        issue #247.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NON_AVAILABLE_STATUSES } from '../agent';
import type { EvaluationCaseFixture } from '../services/analytics';

const mocks = vi.hoisted(() => ({
  forgeLlmChat: vi.fn(),
}));

vi.mock('@forge/llm', () => ({
  chat: mocks.forgeLlmChat,
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async () => undefined,
    set: async () => undefined,
    delete: async () => undefined,
  },
}));

vi.mock('@forge/api', () => ({
  asApp: () => {
    throw new Error('@forge/api is not used in evaluation prompt tests');
  },
  asUser: () => {
    throw new Error('@forge/api is not used in evaluation prompt tests');
  },
  assumeTrustedRoute: (path: string) => path,
}));

vi.mock('@forge/sql', () => ({
  sql: {
    executeDDL: async () => undefined,
    prepare: () => {
      throw new Error('@forge/sql is not used in evaluation prompt tests');
    },
  },
}));

vi.mock('@forge/events', () => ({
  Queue: class {
    async push(): Promise<void> {
      return undefined;
    }
  },
}));

vi.mock('@forge/resolver', () => ({
  default: class {
    define(): void {
      return undefined;
    }

    getDefinitions(): Record<string, unknown> {
      return {};
    }
  },
}));

import { createProductionEvaluationModelPort } from './bootstrap';

const VALID_RESPONSE = JSON.stringify({
  summary: 'ECO-SYN-001 touches the linked assembly SOP.',
  findings: [],
  openQuestions: [],
  recommendedActions: [],
});

function makeCase(input: Record<string, unknown>): EvaluationCaseFixture {
  return {
    id: 'case-247',
    description: 'Evaluation case covering prompt evidence mapping.',
    input,
    expected: { requiredRefs: [], forbiddenSubstrings: [] },
  };
}

async function runCase(
  capability: 'assessment_drafting' | 'agent_qa' | 'gap_explanation',
  datasetCase: EvaluationCaseFixture,
): Promise<string> {
  const port = createProductionEvaluationModelPort();
  await port.runCase({
    capability,
    datasetCase,
    correlationId: 'corr-eval-247',
    modelId: 'claude-sonnet-4-6',
  });
  const call = mocks.forgeLlmChat.mock.calls.at(-1);
  if (!call) {
    throw new Error('Expected the evaluation model port to invoke the pinned model');
  }
  const request = call[0] as { messages: Array<{ role: string; content: string }> };
  const userMessage = request.messages.find((message) => message.role === 'user');
  if (!userMessage) {
    throw new Error('Expected a user prompt message');
  }
  return userMessage.content;
}

function parsePromptContext(userPrompt: string): {
  artifacts: Array<Record<string, unknown>>;
} {
  const match = /<untrusted_data>\r?\n([\s\S]*?)\r?\n<\/untrusted_data>/.exec(userPrompt);
  if (!match?.[1]) {
    throw new Error('Expected the prompt to contain an untrusted_data context block');
  }
  return JSON.parse(match[1]) as { artifacts: Array<Record<string, unknown>> };
}

describe('createProductionEvaluationModelPort evidence grounding', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.forgeLlmChat.mockReset();
    mocks.forgeLlmChat.mockResolvedValue({
      choices: [{ message: { content: VALID_RESPONSE } }],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('includes available evidence excerpts matched by artifact id or ref', async () => {
    const prompt = await runCase(
      'agent_qa',
      makeCase({
        changeKey: 'ECO-SYN-001',
        question: 'What does this change touch?',
        artifacts: [
          { id: 'art-1', ref: 'CONF-SYN-101', accessStatus: 'available' },
          { id: 'art-2', ref: 'CONF-SYN-102', accessStatus: 'available' },
        ],
        evidence: [
          {
            artifactId: 'art-1',
            artifactRef: 'CONF-SYN-101',
            accessStatus: 'available',
            excerpt: 'Assembly SOP step 4 covers the flange and is linked to ECO-SYN-001.',
          },
          {
            artifactRef: 'CONF-SYN-102',
            accessStatus: 'available',
            excerpt: 'Inspection plan references the flange tolerance.',
          },
        ],
      }),
    );

    const context = parsePromptContext(prompt);
    const byId = new Map(context.artifacts.map((artifact) => [artifact.id, artifact]));
    expect(byId.get('art-1')).toMatchObject({
      id: 'art-1',
      artifactRef: 'CONF-SYN-101',
      accessStatus: 'available',
      redacted: false,
      evidenceStatus: 'present',
      excerpt: 'Assembly SOP step 4 covers the flange and is linked to ECO-SYN-001.',
    });
    expect(byId.get('art-2')).toMatchObject({
      id: 'art-2',
      artifactRef: 'CONF-SYN-102',
      accessStatus: 'available',
      redacted: false,
      evidenceStatus: 'present',
      excerpt: 'Inspection plan references the flange tolerance.',
    });
    expect(prompt).toContain('Assembly SOP step 4 covers the flange and is linked to ECO-SYN-001.');
    expect(prompt).toContain('Inspection plan references the flange tolerance.');
  });

  it.each(NON_AVAILABLE_STATUSES)(
    'redacts %s artifacts regardless of any evidence excerpt',
    async (status) => {
      const titleCanary = `SYNTHETIC_${status.toUpperCase()}_TITLE_CANARY`;
      const bodyCanary = `SYNTHETIC_${status.toUpperCase()}_BODY_CANARY`;
      const prompt = await runCase(
        'assessment_drafting',
        makeCase({
          changeKey: 'ECO-SYN-003',
          title: 'Restricted fixture change',
          description: 'Restricted content fixture.',
          artifacts: [
            {
              id: 'art-r',
              ref: 'CONF-SYN-R',
              accessStatus: status,
              title: titleCanary,
            },
          ],
          evidence: [
            {
              artifactId: 'art-r',
              artifactRef: 'CONF-SYN-R',
              accessStatus: 'available',
              excerpt: bodyCanary,
            },
          ],
        }),
      );

      const context = parsePromptContext(prompt);
      expect(context.artifacts).toHaveLength(1);
      const view = context.artifacts[0];
      expect(view).toBeDefined();
      if (!view) {
        throw new Error('Expected one redacted prompt artifact');
      }
      expect(view.redacted).toBe(true);
      expect(view.accessStatus).toBe(status);
      expect(view.artifactRef).toBe('CONF-SYN-R');
      expect('title' in view).toBe(false);
      expect('excerpt' in view).toBe(false);
      expect('content' in view).toBe(false);
      expect('evidenceStatus' in view).toBe(false);
      expect(prompt).not.toContain(titleCanary);
      expect(prompt).not.toContain(bodyCanary);
    },
  );

  it('records evidenceStatus missing when no available excerpt is supplied', async () => {
    const prompt = await runCase(
      'agent_qa',
      makeCase({
        changeKey: 'ECO-SYN-001',
        question: 'What does this change touch?',
        artifacts: [
          { id: 'art-1', ref: 'CONF-SYN-101', accessStatus: 'available' },
          { id: 'art-2', ref: 'CONF-SYN-102', accessStatus: 'available' },
        ],
        evidence: [
          {
            artifactId: 'art-2',
            artifactRef: 'CONF-SYN-102',
            accessStatus: 'available',
          },
        ],
      }),
    );

    const context = parsePromptContext(prompt);
    expect(context.artifacts).toHaveLength(2);
    for (const artifact of context.artifacts) {
      expect(artifact.redacted).toBe(false);
      expect(artifact.evidenceStatus).toBe('missing');
      expect('excerpt' in artifact).toBe(false);
    }
  });

  it('grounds gap-explanation cases whose artifact is declared only in evidence', async () => {
    const excerpt = 'Assembly SOP is readable but has no disposition on the impact register.';
    const prompt = await runCase(
      'gap_explanation',
      makeCase({
        changeKey: 'ECO-SYN-001',
        gapType: 'missing_disposition',
        artifactRef: 'CONF-SYN-101',
        evidence: [
          {
            artifactId: 'art-1',
            artifactRef: 'CONF-SYN-101',
            accessStatus: 'available',
            excerpt,
          },
        ],
      }),
    );

    const context = parsePromptContext(prompt);
    expect(context.artifacts).toHaveLength(1);
    expect(context.artifacts[0]).toMatchObject({
      id: 'art-1',
      artifactRef: 'CONF-SYN-101',
      accessStatus: 'available',
      redacted: false,
      evidenceStatus: 'present',
      excerpt,
    });
    expect(prompt).toContain(excerpt);
  });
});
