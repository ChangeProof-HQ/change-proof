import { AppConfigSchema } from './schemas';
import type { AppConfig, AppConfigInput, SqlDatabase, SqlExecutor } from './types';

/**
 * Closed allowlist of columns for the `app_config` table (migrations/0001_initial_schema.sql).
 */
export const APP_CONFIG_COLUMNS = [
  'cloud_id',
  'id',
  'project_ids',
  'change_issue_type_id',
  'part_issue_type_id',
  'supplier_issue_type_id',
  'certification_issue_type_id',
  'coverage_threshold',
  'stale_document_days',
  'notification_recipients',
  'agent_enabled',
  'mcp_enabled',
  'analytics_enabled',
  'data_retention_days',
  'approval_policy',
  'updated_by',
  'updated_at',
  'created_at',
] as const;

export interface AppConfigRow {
  cloud_id: string;
  id: string;
  project_ids: string;
  change_issue_type_id: string;
  part_issue_type_id: string;
  supplier_issue_type_id: string;
  certification_issue_type_id: string;
  coverage_threshold: number;
  stale_document_days: number;
  notification_recipients: string;
  agent_enabled: number | boolean;
  mcp_enabled: number | boolean;
  analytics_enabled: number | boolean;
  data_retention_days: number;
  approval_policy: string | null;
  updated_by: string;
  updated_at: string;
  created_at: string;
}

const SELECT_COLUMNS = APP_CONFIG_COLUMNS.join(', ');

const SELECT_BY_CLOUD_ID_SQL = `SELECT ${SELECT_COLUMNS} FROM app_config WHERE cloud_id = ? LIMIT 1`;

const INSERT_CONFIG_SQL = `INSERT INTO app_config (
  cloud_id,
  id,
  project_ids,
  change_issue_type_id,
  part_issue_type_id,
  supplier_issue_type_id,
  certification_issue_type_id,
  coverage_threshold,
  stale_document_days,
  notification_recipients,
  agent_enabled,
  mcp_enabled,
  analytics_enabled,
  data_retention_days,
  approval_policy,
  updated_by,
  updated_at,
  created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const UPDATE_CONFIG_SQL = `UPDATE app_config SET
  project_ids = ?,
  change_issue_type_id = ?,
  part_issue_type_id = ?,
  supplier_issue_type_id = ?,
  certification_issue_type_id = ?,
  coverage_threshold = ?,
  stale_document_days = ?,
  notification_recipients = ?,
  agent_enabled = ?,
  mcp_enabled = ?,
  analytics_enabled = ?,
  data_retention_days = ?,
  approval_policy = ?,
  updated_by = ?,
  updated_at = ?
WHERE cloud_id = ? AND id = ?`;

function toBoolean(value: number | boolean): boolean {
  return typeof value === 'boolean' ? value : value === 1;
}

function parseJsonStringArray(raw: string): string[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
    throw new Error('Invalid JSON string array in app_config row.');
  }
  return parsed;
}

export function mapRowToAppConfig(row: AppConfigRow): AppConfig {
  return AppConfigSchema.parse({
    id: row.id,
    projectIds: parseJsonStringArray(row.project_ids),
    changeIssueTypeId: row.change_issue_type_id,
    partIssueTypeId: row.part_issue_type_id,
    supplierIssueTypeId: row.supplier_issue_type_id,
    certificationIssueTypeId: row.certification_issue_type_id,
    coverageThreshold: Number(row.coverage_threshold),
    staleDocumentDays: Number(row.stale_document_days),
    notificationRecipients: parseJsonStringArray(row.notification_recipients),
    agentEnabled: toBoolean(row.agent_enabled),
    mcpEnabled: toBoolean(row.mcp_enabled),
    analyticsEnabled: toBoolean(row.analytics_enabled),
    dataRetentionDays: Number(row.data_retention_days),
    ...(row.approval_policy ? { approvalPolicy: JSON.parse(row.approval_policy) } : {}),
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  });
}

export interface ConfigRepository {
  findByCloudId(cloudId: string, executor?: SqlExecutor): Promise<AppConfig | null>;
  saveForCloudId(params: {
    cloudId: string;
    accountId: string;
    input: AppConfigInput;
    nowIso: string;
    generateId: () => string;
  }): Promise<AppConfig>;
}

/**
 * Forge SQL repository for `app_config`, strictly scoped by `cloud_id` (NFR-020, NFR-024).
 */
export function createConfigRepository(db: SqlDatabase): ConfigRepository {
  return {
    async findByCloudId(cloudId: string, executor: SqlExecutor = db): Promise<AppConfig | null> {
      const result = await executor.query<AppConfigRow>(SELECT_BY_CLOUD_ID_SQL, [cloudId]);
      const row = result.rows[0];
      if (!row) {
        return null;
      }
      return mapRowToAppConfig(row);
    },

    async saveForCloudId({ cloudId, accountId, input, nowIso, generateId }): Promise<AppConfig> {
      return db.withTransaction(async (tx) => {
        const existing = await this.findByCloudId(cloudId, tx);
        const projectIdsJson = JSON.stringify(input.projectIds);
        const recipientsJson = JSON.stringify(input.notificationRecipients);
        const approvalPolicyJson = input.approvalPolicy
          ? JSON.stringify(input.approvalPolicy)
          : null;

        if (existing) {
          await tx.execute(UPDATE_CONFIG_SQL, [
            projectIdsJson,
            input.changeIssueTypeId,
            input.partIssueTypeId,
            input.supplierIssueTypeId,
            input.certificationIssueTypeId,
            input.coverageThreshold,
            input.staleDocumentDays,
            recipientsJson,
            input.agentEnabled ? 1 : 0,
            input.mcpEnabled ? 1 : 0,
            input.analyticsEnabled ? 1 : 0,
            input.dataRetentionDays,
            approvalPolicyJson,
            accountId,
            nowIso,
            cloudId,
            existing.id,
          ]);

          return AppConfigSchema.parse({
            ...input,
            id: existing.id,
            updatedBy: accountId,
            updatedAt: nowIso,
            createdAt: existing.createdAt,
          });
        }

        const newId = generateId();
        await tx.execute(INSERT_CONFIG_SQL, [
          cloudId,
          newId,
          projectIdsJson,
          input.changeIssueTypeId,
          input.partIssueTypeId,
          input.supplierIssueTypeId,
          input.certificationIssueTypeId,
          input.coverageThreshold,
          input.staleDocumentDays,
          recipientsJson,
          input.agentEnabled ? 1 : 0,
          input.mcpEnabled ? 1 : 0,
          input.analyticsEnabled ? 1 : 0,
          input.dataRetentionDays,
          approvalPolicyJson,
          accountId,
          nowIso,
          nowIso,
        ]);

        return AppConfigSchema.parse({
          ...input,
          id: newId,
          updatedBy: accountId,
          updatedAt: nowIso,
          createdAt: nowIso,
        });
      });
    },
  };
}
