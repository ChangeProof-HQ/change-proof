// @vitest-environment node
/**
 * Production evaluation model port prompt-assembly tests.
 * Specs: NFR-025..NFR-027 (golden-set grounding in available excerpts),
 *        NFR-034 (non-available artifacts stay reference-and-status only),
 *        issue #247.
 */
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NON_AVAILABLE_STATUSES } from '../agent';
import type { EvaluationCaseFixture } from '../services/analytics';

const mocks = vi.hoisted(() => ({
  forgeLlmChat: vi.fn(),
  kvsStore: new Map<string, unknown>(),
  sqlite: null as { exec(sql: string): void } | null,
  executeDdlHandler: null as ((statement: string) => Promise<void>) | null,
  statementErrors: [] as string[],
  ddlCalls: 0,
}));

vi.mock('@forge/llm', () => ({
  chat: mocks.forgeLlmChat,
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key: string) => mocks.kvsStore.get(key),
    set: async (key: string, value: unknown) => {
      mocks.kvsStore.set(key, value);
    },
    delete: async (key: string) => {
      mocks.kvsStore.delete(key);
    },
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
    executeDDL: async (statement: string) => {
      mocks.ddlCalls += 1;
      if (mocks.executeDdlHandler) {
        await mocks.executeDdlHandler(statement);
      }
      return undefined;
    },
    prepare: () => {
      if (!mocks.sqlite) {
        throw new Error('@forge/sql is not used in evaluation prompt tests');
      }
      return {
        bindParams: () => undefined,
        execute: async () => ({ rows: [] }),
      };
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

import { createProductionEvaluationModelPort, createProductionSqlDatabase } from './bootstrap';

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

/**
 * Runtime schema initializer tests (NFR-021, issue #251).
 *
 * The app upgrades existing installations by re-running DDL_STATEMENTS and MIGRATION_STATEMENTS
 * once behind SCHEMA_KVS_KEY. These tests seed SQLite with the pre-Phase-3 shape and drive the
 * real production initializer to prove the bumped key re-runs it, missing tables/columns are
 * created, and a second pass ignores already-existing objects.
 */
const PRE_PHASE_3_SCHEMA = [
  'CREATE TABLE app_config (cloud_id TEXT, id TEXT, project_ids TEXT, change_issue_type_id TEXT, part_issue_type_id TEXT, supplier_issue_type_id TEXT, certification_issue_type_id TEXT, coverage_threshold DOUBLE, stale_document_days INT, notification_recipients TEXT, agent_enabled INT, mcp_enabled INT, analytics_enabled INT, data_retention_days INT, approval_policy TEXT, updated_by TEXT, updated_at TEXT, created_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE part_record (cloud_id TEXT, id TEXT, part_number TEXT, name TEXT, description TEXT, lifecycle_status TEXT, owner_id TEXT, jira_issue_key TEXT, confluence_page_id TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE supplier_record (cloud_id TEXT, id TEXT, supplier_code TEXT, name TEXT, status TEXT, risk_tier TEXT, owner_id TEXT, contact_name TEXT, contact_email TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE part_supplier_link (cloud_id TEXT, id TEXT, part_id TEXT, supplier_id TEXT, role TEXT, status TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE certification_record (cloud_id TEXT, id TEXT, name TEXT, certification_type TEXT, scope TEXT, part_id TEXT, supplier_id TEXT, issuing_body TEXT, certificate_number TEXT, status TEXT, effective_date TEXT, expires_at TEXT, evidence_url TEXT, verified_by TEXT, verified_at TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE change_record (cloud_id TEXT, id TEXT, jira_issue_key TEXT, project_id TEXT, title TEXT, description TEXT, change_type TEXT, part_id TEXT, reason TEXT, disposition TEXT, status TEXT, owner_id TEXT, created_by TEXT, implementation_date TEXT, risk_level TEXT, coverage_percent DOUBLE, coverage_status TEXT, last_scan_at TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE impact_artifact (cloud_id TEXT, id TEXT, change_id TEXT, artifact_type TEXT, artifact_ref TEXT, title TEXT, relationships TEXT, access_status TEXT, access_status_checked_at TEXT, access_status_source TEXT, access_status_context TEXT, disposition TEXT, severity TEXT, owner_id TEXT, required_action TEXT, evidence_url TEXT, rationale TEXT, decided_by TEXT, decided_at TEXT, last_verified_at TEXT, source TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE coverage_run (cloud_id TEXT, id TEXT, change_id TEXT, status TEXT, started_at TEXT, completed_at TEXT, scanner_version TEXT, artifact_count INT, decided_count INT, gap_count INT, coverage_percent DOUBLE, summary TEXT, error_code TEXT, error_message TEXT, triggered_by TEXT, created_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE coverage_gap (cloud_id TEXT, id TEXT, run_id TEXT, change_id TEXT, artifact_ref TEXT, gap_type TEXT, description TEXT, severity TEXT, status TEXT, resolution_note TEXT, resolved_by TEXT, resolved_at TEXT, created_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE packet (cloud_id TEXT, id TEXT, change_id TEXT, version INT, confluence_page_id TEXT, coverage_run_id TEXT, status TEXT, generated_by TEXT, generated_at TEXT, summary TEXT, required_roles TEXT, approval_due_at TEXT, created_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE approval_record (cloud_id TEXT, id TEXT, change_id TEXT, packet_id TEXT, approver_id TEXT, role TEXT, decision TEXT, comment TEXT, decided_at TEXT, packet_version INT, created_at TEXT, PRIMARY KEY (cloud_id, id))',
  'CREATE TABLE audit_event (cloud_id TEXT, id TEXT, change_id TEXT, actor_id TEXT, action TEXT, target_type TEXT, target_id TEXT, before_value TEXT, after_value TEXT, reason TEXT, correlation_id TEXT, occurred_at TEXT, PRIMARY KEY (cloud_id, id))',
];

const PRE_GROUP_EVALUATION_RUN_SCHEMA =
  'CREATE TABLE evaluation_run (cloud_id TEXT, id TEXT, model_id TEXT, capability TEXT, dataset_version TEXT, case_count INT, pass_count INT, metric_value DOUBLE, metric_name TEXT, threshold DOUBLE, status TEXT, run_by TEXT, run_at TEXT, notes TEXT, PRIMARY KEY (cloud_id, id))';

const EXPECTED_DUPLICATE_ERROR = /duplicate column name|already exists/i;

/**
 * Translates the MySQL-flavored runtime DDL into SQLite syntax for the test database:
 * inline KEY declarations are stripped and MODIFY COLUMN is skipped because SQLite cannot
 * widen constraints in place. Everything that adds tables or columns runs verbatim.
 */
function translateRuntimeStatement(statement: string): string | null {
  if (/^\s*ALTER\s+TABLE\s+\w+\s+MODIFY\s+COLUMN\b/i.test(statement)) {
    return null;
  }
  if (/^\s*CREATE\s+TABLE\b/i.test(statement)) {
    return statement
      .replace(/^\s*(?:UNIQUE\s+)?KEY\s+\w+\s*\([^)]*\),?\s*$/gm, '')
      .replace(/,\s*\)/g, '\n)');
  }
  return statement;
}

function columnNames(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).map(
    (column) => column.name,
  );
}

function tableExists(db: DatabaseSync, table: string): boolean {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
    undefined
  );
}

function expectUpgradedSchema(db: DatabaseSync): void {
  for (const table of [
    'notification_preference',
    'notification',
    'product_event',
    'evaluation_run',
  ]) {
    expect(tableExists(db, table), `Missing table ${table}`).toBe(true);
  }
  expect(columnNames(db, 'impact_artifact')).toContain('disposition_due_at');
  expect(columnNames(db, 'supplier_record')).toEqual(
    expect.arrayContaining(['jira_issue_key', 'confluence_page_id']),
  );
  expect(columnNames(db, 'certification_record')).toEqual(
    expect.arrayContaining([
      'issued_at',
      'document_status',
      'document_issue',
      'document_issue_note',
      'document_flagged_by',
      'document_flagged_at',
    ]),
  );
  expect(columnNames(db, 'part_supplier_link')).toContain('approved_at');
  expect(columnNames(db, 'evaluation_run')).toContain('evaluation_group_id');
}

function seedPrePhase3(db: DatabaseSync): void {
  for (const statement of PRE_PHASE_3_SCHEMA) {
    db.exec(statement);
  }
}

describe('createProductionSqlDatabase runtime schema upgrade', () => {
  let sqlite: DatabaseSync;

  beforeEach(() => {
    sqlite = new DatabaseSync(':memory:');
    mocks.kvsStore.clear();
    mocks.statementErrors.length = 0;
    mocks.ddlCalls = 0;
    mocks.sqlite = sqlite;
    mocks.executeDdlHandler = async (statement: string) => {
      const translated = translateRuntimeStatement(statement);
      if (translated === null) return;
      try {
        sqlite.exec(translated);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!EXPECTED_DUPLICATE_ERROR.test(message)) {
          mocks.statementErrors.push(`${translated.slice(0, 80)} :: ${message}`);
          throw err;
        }
      }
    };
  });

  afterEach(() => {
    sqlite.close();
    mocks.sqlite = null;
    mocks.executeDdlHandler = null;
  });

  it('upgrades a pre-Phase-3 install and re-applies the runtime DDL+ALTER path twice', async () => {
    seedPrePhase3(sqlite);
    // An installation initialized by the old build still has the previous KVS key set.
    mocks.kvsStore.set('schema_initialized_v4_4', true);

    const first = createProductionSqlDatabase();
    await first.query('SELECT 1', []);

    expect(mocks.ddlCalls).toBeGreaterThan(0);
    expect(mocks.statementErrors).toEqual([]);
    expectUpgradedSchema(sqlite);

    const bumpedKeys = [...mocks.kvsStore.entries()].filter(
      ([key, value]) =>
        key.startsWith('schema_initialized') && key !== 'schema_initialized_v4_4' && value === true,
    );
    expect(
      bumpedKeys,
      'SCHEMA_KVS_KEY must be bumped so an initialized install re-runs the initializer once',
    ).not.toHaveLength(0);

    // Force the initializer to run a second time against the already-upgraded database:
    // duplicate columns and indexes are ignored while nothing throws.
    mocks.kvsStore.clear();
    const callsBeforeSecondPass = mocks.ddlCalls;
    const second = createProductionSqlDatabase();
    await second.query('SELECT 1', []);

    expect(mocks.ddlCalls).toBeGreaterThan(callsBeforeSecondPass);
    expect(mocks.statementErrors).toEqual([]);
    expectUpgradedSchema(sqlite);
  });

  it('adds evaluation_group_id to an existing evaluation_run table', async () => {
    seedPrePhase3(sqlite);
    sqlite.exec(PRE_GROUP_EVALUATION_RUN_SCHEMA);
    expect(columnNames(sqlite, 'evaluation_run')).not.toContain('evaluation_group_id');

    const db = createProductionSqlDatabase();
    await db.query('SELECT 1', []);

    expect(mocks.statementErrors).toEqual([]);
    expect(columnNames(sqlite, 'evaluation_run')).toContain('evaluation_group_id');
  });
});
