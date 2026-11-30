import type { ConfigService, ServiceError } from '../../services/config';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { executeIdempotent, type IdempotencyStore } from '../lib/idempotency';
import { createLogger } from '../lib/logger';
import {
  ExportSettingsInputSchema,
  ExportSettingsOutputSchema,
  GetSettingsInputSchema,
  SaveSettingsInputSchema,
  SaveSettingsOutputSchema,
  SettingsLoadResultSchema,
  type ExportSettingsOutput,
  type SaveSettingsOutput,
  type SettingsLoadResult,
  type SettingsMetadata,
} from './schema';

export interface SettingsAuthorizationPort {
  isAdmin(ctx: RequestContext): Promise<boolean>;
}

export interface SettingsMetadataPort {
  getMetadata(ctx: RequestContext, isAdmin: boolean): Promise<SettingsMetadata>;
}

export interface ConfigResolverDependencies {
  configService: ConfigService;
  auth: SettingsAuthorizationPort;
  metadata: SettingsMetadataPort;
  idempotencyStore?: IdempotencyStore;
}

function mapServiceErrorToAppError(error: ServiceError): AppError {
  switch (error.code) {
    case 'VALIDATION_ERROR':
      return new AppError(ERROR_CODES.VALIDATION_ERROR, error.message, {
        details: error.details,
      });
    case 'FORBIDDEN':
      return new AppError(ERROR_CODES.FORBIDDEN, error.message);
    case 'NOT_FOUND':
      return new AppError(ERROR_CODES.NOT_FOUND, error.message);
    case 'CONFLICT':
      return new AppError(ERROR_CODES.CONFLICT, error.message);
    case 'DEPENDENCY_UNAVAILABLE':
      return new AppError(ERROR_CODES.DEPENDENCY_UNAVAILABLE, error.message);
    case 'INTERNAL_ERROR':
    default:
      return new AppError(ERROR_CODES.INTERNAL_ERROR, error.message);
  }
}

/**
 * Creates the configuration resolvers (`getSettings`, `saveSettings`, `exportSettings`).
 * Handlers stay thin: parse Zod input, derive Forge context, enforce authorization,
 * delegate to `ConfigService`, and validate output.
 * Specs: FEAT-008, NFR-017, NFR-020, NFR-024.
 */
export function createConfigResolvers(deps: ConfigResolverDependencies) {
  return {
    async getSettings(req: ResolverRequest): Promise<SettingsLoadResult> {
      GetSettingsInputSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'getSettings',
      });

      const isAdmin = await deps.auth.isAdmin(ctx);
      const [configResult, metadata] = await Promise.all([
        deps.configService.getConfig({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
        }),
        deps.metadata.getMetadata(ctx, isAdmin),
      ]);

      if (!configResult.ok) {
        throw mapServiceErrorToAppError(configResult.error);
      }

      logger.info('Settings loaded', {
        isAdmin,
        hasConfig: configResult.value !== null,
      });

      return SettingsLoadResultSchema.parse({
        config: configResult.value,
        metadata: {
          ...metadata,
          isAdmin,
        },
      });
    },

    async saveSettings(req: ResolverRequest): Promise<SaveSettingsOutput> {
      const parsed = SaveSettingsInputSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'saveSettings',
      });

      const isAdmin = await deps.auth.isAdmin(ctx);
      if (!isAdmin) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Administrator permissions are required to update configuration.',
        );
      }

      const { idempotencyKey, ...configInput } = parsed;

      const executeSave = async (): Promise<SaveSettingsOutput> => {
        const result = await deps.configService.saveConfig({
          cloudId: ctx.cloudId,
          accountId: ctx.accountId,
          correlationId: ctx.correlationId,
          config: configInput,
        });

        if (!result.ok) {
          throw mapServiceErrorToAppError(result.error);
        }

        return SaveSettingsOutputSchema.parse(result.value);
      };

      if (idempotencyKey && deps.idempotencyStore) {
        const { replayed, result } = await executeIdempotent({
          store: deps.idempotencyStore,
          scope: `${ctx.cloudId}:saveSettings`,
          key: idempotencyKey,
          payload: configInput,
          fn: executeSave,
        });

        logger.info('Settings saved', {
          replayed,
          projectCount: result.projectIds.length,
        });

        return result;
      }

      const result = await executeSave();
      logger.info('Settings saved', {
        replayed: false,
        projectCount: result.projectIds.length,
      });

      return result;
    },

    async exportSettings(req: ResolverRequest): Promise<ExportSettingsOutput> {
      ExportSettingsInputSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({
        correlationId: ctx.correlationId,
        resolver: 'exportSettings',
      });

      const isAdmin = await deps.auth.isAdmin(ctx);
      if (!isAdmin) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Administrator permissions are required to export configuration.',
        );
      }

      const result = await deps.configService.exportConfig({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
      });

      if (!result.ok) {
        throw mapServiceErrorToAppError(result.error);
      }

      logger.info('Settings exported', {
        projectCount: result.value.projectIds.length,
      });

      return ExportSettingsOutputSchema.parse(result.value);
    },
  };
}
