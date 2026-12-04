import type { NotificationService, Result, ServiceError } from '../../services/notification';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { executeIdempotent, type IdempotencyStore } from '../lib/idempotency';
import {
  GetNotificationPreferenceRequestSchema,
  ListNotificationsOutputSchema,
  ListNotificationsRequestSchema,
  MarkNotificationsReadOutputSchema,
  MarkNotificationsReadRequestSchema,
  NotificationOutputSchema,
  NotificationPreferenceOutputSchema,
  SaveNotificationPreferenceRequestSchema,
  type NotificationOutput,
} from './schema';

export interface NotificationAuthorizationPort {
  canUseNotifications(ctx: RequestContext): Promise<boolean>;
}

export interface NotificationResolverDependencies {
  notificationService: NotificationService;
  auth: NotificationAuthorizationPort;
  idempotencyStore?: IdempotencyStore;
}

function mapServiceError(error: ServiceError): AppError {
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

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) {
    throw mapServiceError(result.error);
  }
  return result.value;
}

/**
 * Resolvers for notification preferences, the in-app feed, and acknowledgement.
 * The recipient is always the authenticated user from the Forge context, never a
 * client-supplied account id (NFR-016, NFR-017).
 * Specs: FEAT-012.
 */
export function createNotificationResolvers(deps: NotificationResolverDependencies) {
  async function authorize(ctx: RequestContext): Promise<void> {
    const allowed = await deps.auth.canUseNotifications(ctx);
    if (!allowed) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'You do not have permission to use ChangeProof notifications.',
      );
    }
  }

  async function withIdempotency<T>(
    ctx: RequestContext,
    idempotencyKey: string | undefined,
    scope: string,
    payload: unknown,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (idempotencyKey && deps.idempotencyStore) {
      const { result } = await executeIdempotent({
        store: deps.idempotencyStore,
        scope: `${ctx.cloudId}:notifications:${scope}`,
        key: idempotencyKey,
        payload,
        fn,
      });
      return result;
    }
    return fn();
  }

  return {
    async getNotificationPreference(req: ResolverRequest) {
      GetNotificationPreferenceRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.notificationService.getPreference({
          cloudId: ctx.cloudId,
          userId: ctx.accountId,
          correlationId: ctx.correlationId,
        }),
      );
      return NotificationPreferenceOutputSchema.parse(result);
    },

    async saveNotificationPreference(req: ResolverRequest) {
      const parsed = SaveNotificationPreferenceRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, channel } = parsed;
      return await withIdempotency(
        ctx,
        idempotencyKey,
        'saveNotificationPreference',
        { channel },
        async () => {
          const result = unwrap(
            await deps.notificationService.savePreference({
              cloudId: ctx.cloudId,
              userId: ctx.accountId,
              correlationId: ctx.correlationId,
              channel,
            }),
          );
          return NotificationPreferenceOutputSchema.parse(result);
        },
      );
    },

    async listNotifications(req: ResolverRequest) {
      const parsed = ListNotificationsRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const result = unwrap(
        await deps.notificationService.listNotifications({
          cloudId: ctx.cloudId,
          recipientId: ctx.accountId,
          correlationId: ctx.correlationId,
          ...parsed,
        }),
      );
      return ListNotificationsOutputSchema.parse({
        ...result,
        items: result.items.map((item): NotificationOutput => NotificationOutputSchema.parse(item)),
      });
    },

    async markNotificationsRead(req: ResolverRequest) {
      const parsed = MarkNotificationsReadRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      await authorize(ctx);
      const { idempotencyKey, notificationIds } = parsed;
      return await withIdempotency(
        ctx,
        idempotencyKey,
        'markNotificationsRead',
        { notificationIds },
        async () => {
          const result = unwrap(
            await deps.notificationService.markRead({
              cloudId: ctx.cloudId,
              recipientId: ctx.accountId,
              correlationId: ctx.correlationId,
              notificationIds,
            }),
          );
          return MarkNotificationsReadOutputSchema.parse(result);
        },
      );
    },
  };
}
