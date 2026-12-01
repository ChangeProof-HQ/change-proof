import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { createConfigRepository } from './repository';
import {
  AppConfigSchema,
  CanScanProjectInputSchema,
  ConfigExportSchema,
  ExportConfigInputSchema,
  GetConfigInputSchema,
  SaveConfigInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
import type {
  AppConfig,
  CanScanProjectResult,
  ConfigExport,
  ConfigService,
  ConfigServiceDependencies,
  Result,
  ServiceError,
  ServiceErrorDetail,
  ServiceLogFields,
  ServiceLogger,
} from './types';

export type {
  AppConfig,
  AppConfigInput,
  ApprovalPolicy,
  ApprovalPolicyRole,
  CanScanProjectResult,
  ConfigCacheStore,
  ConfigExport,
  ConfigService,
  ConfigServiceDependencies,
  ConfigValidationPort,
  IssueTypeValidationSummary,
  ProjectValidationSummary,
  Result,
  ServiceError,
  ServiceErrorCode,
  ServiceErrorDetail,
  ServiceLogFields,
  ServiceLogger,
  SqlDatabase,
  SqlExecutor,
  SqlParameter,
  SqlQueryResult,
} from './types';

export {
  AppConfigInputSchema,
  AppConfigSchema,
  CanScanProjectInputSchema,
  ConfigExportSchema,
  ExportConfigInputSchema,
  GetConfigInputSchema,
  SaveConfigInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
export {
  ApprovalPolicyRoleSchema,
  ApprovalPolicySchema,
  DEFAULT_APPROVAL_POLICY,
  resolveRequiredRolesFromPolicy,
} from './schemas';

export { createJiraConfigValidationPort } from './ports';

export const CONFIG_CACHE_VERSION = 'v1';

export function getConfigCacheKey(cloudId: string): string {
  return `config:${cloudId}:${CONFIG_CACHE_VERSION}`;
}

function toValidationError(err: ZodError): ServiceError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'Configuration input failed validation.',
    details: err.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '$',
      message: issue.message,
    })),
  };
}

function logSafely(
  logger: ServiceLogger | undefined,
  level: 'info' | 'warn' | 'error',
  message: string,
  fields: ServiceLogFields,
): void {
  if (!logger) {
    return;
  }
  const parsed = ServiceLogFieldsSchema.safeParse(fields);
  if (parsed.success) {
    logger[level](message, parsed.data);
  }
}

/**
 * Configuration Service managing singleton per-installation AppConfig in Forge SQL
 * with Forge KVS caching, Jira validation, transactional saves, and tenant isolation.
 * Specs: FEAT-008, schema.md, architecture.md, NFR-017, NFR-020, NFR-024.
 */
export function createConfigService(deps: ConfigServiceDependencies): ConfigService {
  const repo = createConfigRepository(deps.db);
  const now = deps.now ?? (() => new Date().toISOString());
  const generateId = deps.generateId ?? (() => randomUUID());

  async function readConfigFromCache(cloudId: string): Promise<AppConfig | null> {
    try {
      const cached = await deps.cache.get(getConfigCacheKey(cloudId));
      if (cached === null || cached === undefined) {
        return null;
      }
      const parsed = AppConfigSchema.safeParse(cached);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async function writeConfigToCache(
    cloudId: string,
    config: AppConfig,
    correlationId: string,
  ): Promise<void> {
    try {
      await deps.cache.set(getConfigCacheKey(cloudId), config);
    } catch {
      logSafely(deps.logger, 'warn', 'Configuration cache refresh failed after commit.', {
        correlationId,
        cloudId,
        service: 'config',
        operation: 'saveConfig',
        outcome: 'error',
        errorCode: 'DEPENDENCY_UNAVAILABLE',
      });
    }
  }

  return {
    async getConfig(rawInput: unknown): Promise<Result<AppConfig | null>> {
      const startedAt = Date.now();
      const parsed = GetConfigInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }

      const { cloudId } = parsed.data;
      const correlationId = parsed.data.correlationId ?? generateId();

      const cached = await readConfigFromCache(cloudId);
      if (cached) {
        logSafely(deps.logger, 'info', 'Configuration loaded from cache.', {
          correlationId,
          cloudId,
          service: 'config',
          operation: 'getConfig',
          outcome: 'success',
          count: cached.projectIds.length,
          durationMs: Date.now() - startedAt,
        });
        return { ok: true, value: cached };
      }

      try {
        const stored = await repo.findByCloudId(cloudId);
        if (stored) {
          await writeConfigToCache(cloudId, stored, correlationId);
        }

        logSafely(deps.logger, 'info', 'Configuration loaded from SQL.', {
          correlationId,
          cloudId,
          service: 'config',
          operation: 'getConfig',
          outcome: 'success',
          count: stored ? stored.projectIds.length : 0,
          durationMs: Date.now() - startedAt,
        });

        return { ok: true, value: stored };
      } catch {
        logSafely(deps.logger, 'error', 'Failed to load configuration from SQL.', {
          correlationId,
          cloudId,
          service: 'config',
          operation: 'getConfig',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedAt,
        });
        return {
          ok: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Unable to load installation configuration.',
          },
        };
      }
    },

    async saveConfig(rawInput: unknown): Promise<Result<AppConfig>> {
      const startedAt = Date.now();
      const parsed = SaveConfigInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }

      const { cloudId, accountId, config } = parsed.data;
      const correlationId = parsed.data.correlationId ?? generateId();
      const uniqueProjectIds = Array.from(new Set(config.projectIds));
      const normalizedConfig = {
        ...config,
        projectIds: uniqueProjectIds,
      };

      const issueTypeFields: Array<{
        field:
          | 'changeIssueTypeId'
          | 'partIssueTypeId'
          | 'supplierIssueTypeId'
          | 'certificationIssueTypeId';
        value: string;
      }> = [
        { field: 'changeIssueTypeId', value: normalizedConfig.changeIssueTypeId },
        { field: 'partIssueTypeId', value: normalizedConfig.partIssueTypeId },
        { field: 'supplierIssueTypeId', value: normalizedConfig.supplierIssueTypeId },
        { field: 'certificationIssueTypeId', value: normalizedConfig.certificationIssueTypeId },
      ];
      const uniqueIssueTypeIds = Array.from(new Set(issueTypeFields.map((item) => item.value)));

      let projectValidation;
      let issueTypeValidation;
      try {
        [projectValidation, issueTypeValidation] = await Promise.all([
          deps.validator.validateProjects({ correlationId }, uniqueProjectIds),
          deps.validator.validateIssueTypes({ correlationId }, uniqueIssueTypeIds),
        ]);
      } catch {
        logSafely(deps.logger, 'warn', 'Jira validation failed during configuration save.', {
          correlationId,
          cloudId,
          service: 'config',
          operation: 'saveConfig',
          outcome: 'error',
          errorCode: 'DEPENDENCY_UNAVAILABLE',
          durationMs: Date.now() - startedAt,
        });
        return {
          ok: false,
          error: {
            code: 'DEPENDENCY_UNAVAILABLE',
            message: 'Unable to validate Jira projects and issue types.',
          },
        };
      }

      const validationDetails: ServiceErrorDetail[] = [];
      if (projectValidation.missingIds.length > 0) {
        validationDetails.push({
          path: 'projectIds',
          message: 'One or more selected Jira projects do not exist or are inaccessible.',
        });
      }

      const missingIssueTypeSet = new Set(issueTypeValidation.missingIds);
      for (const item of issueTypeFields) {
        if (missingIssueTypeSet.has(item.value)) {
          validationDetails.push({
            path: item.field,
            message: 'Selected Jira issue type does not exist.',
          });
        }
      }

      if (validationDetails.length > 0) {
        logSafely(
          deps.logger,
          'warn',
          'Configuration save rejected due to invalid Jira mappings.',
          {
            correlationId,
            cloudId,
            service: 'config',
            operation: 'saveConfig',
            outcome: 'error',
            errorCode: 'VALIDATION_ERROR',
            count: validationDetails.length,
            durationMs: Date.now() - startedAt,
          },
        );
        return {
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Selected Jira projects or issue types are invalid.',
            details: validationDetails,
          },
        };
      }

      try {
        const saved = await repo.saveForCloudId({
          cloudId,
          accountId,
          input: normalizedConfig,
          nowIso: now(),
          generateId,
        });

        await writeConfigToCache(cloudId, saved, correlationId);

        logSafely(deps.logger, 'info', 'Configuration saved.', {
          correlationId,
          cloudId,
          service: 'config',
          operation: 'saveConfig',
          outcome: 'success',
          count: saved.projectIds.length,
          durationMs: Date.now() - startedAt,
        });

        return { ok: true, value: saved };
      } catch {
        logSafely(deps.logger, 'error', 'Transactional configuration save failed.', {
          correlationId,
          cloudId,
          service: 'config',
          operation: 'saveConfig',
          outcome: 'error',
          errorCode: 'INTERNAL_ERROR',
          durationMs: Date.now() - startedAt,
        });
        return {
          ok: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Failed to save configuration. Previous configuration remains intact.',
          },
        };
      }
    },

    async canScanProject(rawInput: unknown): Promise<Result<CanScanProjectResult>> {
      const parsed = CanScanProjectInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }

      const { cloudId, projectId, correlationId } = parsed.data;
      const configResult = await this.getConfig({ cloudId, correlationId });
      if (!configResult.ok) {
        return configResult;
      }

      if (!configResult.value) {
        return {
          ok: true,
          value: {
            allowed: false,
            reason: 'Application configuration is not set up for this installation.',
          },
        };
      }

      const inScope = configResult.value.projectIds.includes(projectId);
      return {
        ok: true,
        value: inScope
          ? { allowed: true }
          : {
              allowed: false,
              reason: 'Project is not in the configured ChangeProof scope.',
            },
      };
    },

    async exportConfig(rawInput: unknown): Promise<Result<ConfigExport>> {
      const parsed = ExportConfigInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return { ok: false, error: toValidationError(parsed.error) };
      }

      const { cloudId, correlationId } = parsed.data;
      const configResult = await this.getConfig({ cloudId, correlationId });
      if (!configResult.ok) {
        return configResult;
      }

      if (!configResult.value) {
        return {
          ok: false,
          error: {
            code: 'NOT_FOUND',
            message: 'No configuration found for this installation.',
          },
        };
      }

      const config = configResult.value;
      const exported = ConfigExportSchema.parse({
        id: config.id,
        projectIds: config.projectIds,
        changeIssueTypeId: config.changeIssueTypeId,
        partIssueTypeId: config.partIssueTypeId,
        supplierIssueTypeId: config.supplierIssueTypeId,
        certificationIssueTypeId: config.certificationIssueTypeId,
        coverageThreshold: config.coverageThreshold,
        staleDocumentDays: config.staleDocumentDays,
        notificationRecipients: config.notificationRecipients,
        agentEnabled: config.agentEnabled,
        mcpEnabled: config.mcpEnabled,
        analyticsEnabled: config.analyticsEnabled,
        dataRetentionDays: config.dataRetentionDays,
        updatedAt: config.updatedAt,
        createdAt: config.createdAt,
      });

      return { ok: true, value: exported };
    },
  };
}
