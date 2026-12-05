import type { AnalyticsService, ServiceError } from '../../services/analytics';
import type { ResolverRequest } from '../health/resolver';
import { extractRequestContext, type RequestContext } from '../lib/context';
import { AppError, ERROR_CODES } from '../lib/errors';
import { createLogger } from '../lib/logger';
import {
  EraseSubjectOutputSchema,
  EraseSubjectRequestSchema,
  TrackEventOutputSchema,
  TrackEventRequestSchema,
  type EraseSubjectOutput,
  type TrackEventOutput,
} from './schema';

/**
 * Telemetry resolvers for client-originated product events and data-subject erasure.
 * The function layer refuses an event while consent is withdrawn without writing,
 * retrying, or logging its payload, and returns no error to the user
 * (architecture.md Product Events, NFR-033, NFR-024).
 */

export interface TelemetryAuthorizationPort {
  isAdmin(ctx: RequestContext): Promise<boolean>;
}

export interface TelemetryResolverDependencies {
  analyticsService: AnalyticsService;
  auth?: TelemetryAuthorizationPort;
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
    case 'DEPENDENCY_UNAVAILABLE':
      return new AppError(ERROR_CODES.DEPENDENCY_UNAVAILABLE, error.message);
    case 'INTERNAL_ERROR':
    default:
      return new AppError(ERROR_CODES.INTERNAL_ERROR, error.message);
  }
}

export function createTelemetryResolvers(deps: TelemetryResolverDependencies) {
  return {
    async trackEvent(req: ResolverRequest): Promise<TrackEventOutput> {
      const parsed = TrackEventRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);
      const logger = createLogger({ correlationId: ctx.correlationId, resolver: 'trackEvent' });

      const result = await deps.analyticsService.emit({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        actorId: ctx.accountId,
        platform: ctx.product === 'confluence' ? 'confluence' : 'jira',
        ...(parsed.eventId ? { eventId: parsed.eventId } : {}),
        event: parsed.event,
      });

      if (!result.ok) {
        throw mapServiceError(result.error);
      }

      // Consent-off is deliberately not an error: product behavior is unchanged.
      if (result.value.reason) {
        return TrackEventOutputSchema.parse({
          accepted: result.value.accepted,
          reason: result.value.reason,
        });
      }

      logger.info('Product event accepted', {
        eventName: parsed.event.name,
        accepted: result.value.accepted,
        duplicate: result.value.duplicate,
      });
      return TrackEventOutputSchema.parse({ accepted: result.value.accepted });
    },

    async eraseSubject(req: ResolverRequest): Promise<EraseSubjectOutput> {
      const parsed = EraseSubjectRequestSchema.parse(req.payload ?? {});
      const ctx = extractRequestContext(req.context);

      if (!deps.auth || !(await deps.auth.isAdmin(ctx))) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Only an organization administrator can erase a subject from product analytics.',
        );
      }

      const result = await deps.analyticsService.eraseSubject({
        cloudId: ctx.cloudId,
        accountId: parsed.subjectAccountId,
        correlationId: ctx.correlationId,
      });
      if (!result.ok) {
        throw mapServiceError(result.error);
      }

      return EraseSubjectOutputSchema.parse({ strippedRows: result.value.strippedRows });
    },
  };
}
