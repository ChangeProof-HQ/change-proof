import { randomUUID } from 'node:crypto';
import Resolver from '@forge/resolver';
import { contextResolver } from './context/resolver';
import { healthResolver, type ResolverRequest } from './health/resolver';
import { AppError, ERROR_CODES, toErrorEnvelope, type ErrorEnvelope } from './lib/errors';
import { createLogger } from './lib/logger';

export type ResolverFn<T = unknown> = (req: ResolverRequest) => Promise<T>;

export function withErrorBoundary<T>(
  name: string,
  fn: ResolverFn<T>,
): (req: ResolverRequest) => Promise<T | ErrorEnvelope> {
  return async (req: ResolverRequest): Promise<T | ErrorEnvelope> => {
    const rawCtx = req.context as { correlationId?: string } | undefined;
    const correlationId =
      typeof rawCtx?.correlationId === 'string' && rawCtx.correlationId.length > 0
        ? rawCtx.correlationId
        : randomUUID();

    try {
      return await fn({
        payload: req.payload,
        context:
          req.context && typeof req.context === 'object'
            ? { ...(req.context as Record<string, unknown>), correlationId }
            : req.context,
      });
    } catch (err) {
      const envelope = toErrorEnvelope(err, correlationId);
      const logger = createLogger({ correlationId, resolver: name });
      logger.warn('Resolver invocation failed', {
        code: envelope.error.code,
        retryable: envelope.error.retryable,
      });
      return envelope;
    }
  };
}

export interface RegisteredResolvers {
  getSettings?: ResolverFn;
  saveSettings?: ResolverFn;
  exportSettings?: ResolverFn;
  listChanges?: ResolverFn;
  createChange?: ResolverFn;
  getChange?: ResolverFn;
  updateChange?: ResolverFn;
  deleteChange?: ResolverFn;
  startScan?: ResolverFn;
  getScanStatus?: ResolverFn;
  listImpactArtifacts?: ResolverFn;
  addManualArtifact?: ResolverFn;
  updateArtifactDisposition?: ResolverFn;
  recheckArtifactReadability?: ResolverFn;
  removeArtifact?: ResolverFn;
  getCoverageSummary?: ResolverFn;
  calculateCoverage?: ResolverFn;
  resolveCoverageGap?: ResolverFn;
  generatePacket?: ResolverFn;
  getPacket?: ResolverFn;
  listPackets?: ResolverFn;
  issuePacket?: ResolverFn;
  exportPacketPdf?: ResolverFn;
  recordApproval?: ResolverFn;
  listApprovals?: ResolverFn;
  attemptEditApproval?: ResolverFn;
  attemptDeleteApproval?: ResolverFn;
  listAuditEvents?: ResolverFn;
  exportAuditCsv?: ResolverFn;
  lookupJiraIssue?: ResolverFn;
  searchJiraIssues?: ResolverFn;
  resolveUsers?: ResolverFn;
  searchUsers?: ResolverFn;
  draftAssessment?: ResolverFn;
  askAgent?: ResolverFn;
  explainGap?: ResolverFn;
}

let activeResolvers: RegisteredResolvers = {};

export function registerResolvers(resolvers: RegisteredResolvers): void {
  activeResolvers = { ...activeResolvers, ...resolvers };
}

export function clearRegisteredResolvers(): void {
  activeResolvers = {};
}

function dispatch(name: keyof RegisteredResolvers): ResolverFn {
  return async (req: ResolverRequest) => {
    let fn = activeResolvers[name];
    if (!fn && !process.env.VITEST) {
      try {
        const { initializeProductionResolvers } = await import('./bootstrap');
        initializeProductionResolvers();
        fn = activeResolvers[name];
      } catch (err) {
        throw new AppError(
          ERROR_CODES.INTERNAL_ERROR,
          `Failed to initialize production resolvers: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    if (!fn) {
      throw new AppError(
        ERROR_CODES.INTERNAL_ERROR,
        `Resolver '${name}' is not configured in this environment.`,
      );
    }
    return await fn(req);
  };
}

const resolver = new Resolver();

resolver.define('health', withErrorBoundary('health', healthResolver));
resolver.define('context', withErrorBoundary('context', contextResolver));
resolver.define('getSettings', withErrorBoundary('getSettings', dispatch('getSettings')));
resolver.define('saveSettings', withErrorBoundary('saveSettings', dispatch('saveSettings')));
resolver.define('exportSettings', withErrorBoundary('exportSettings', dispatch('exportSettings')));
resolver.define('listChanges', withErrorBoundary('listChanges', dispatch('listChanges')));
resolver.define('createChange', withErrorBoundary('createChange', dispatch('createChange')));
resolver.define('getChange', withErrorBoundary('getChange', dispatch('getChange')));
resolver.define('updateChange', withErrorBoundary('updateChange', dispatch('updateChange')));
resolver.define('deleteChange', withErrorBoundary('deleteChange', dispatch('deleteChange')));
resolver.define('startScan', withErrorBoundary('startScan', dispatch('startScan')));
resolver.define('getScanStatus', withErrorBoundary('getScanStatus', dispatch('getScanStatus')));
resolver.define(
  'listImpactArtifacts',
  withErrorBoundary('listImpactArtifacts', dispatch('listImpactArtifacts')),
);
resolver.define(
  'addManualArtifact',
  withErrorBoundary('addManualArtifact', dispatch('addManualArtifact')),
);
resolver.define(
  'updateArtifactDisposition',
  withErrorBoundary('updateArtifactDisposition', dispatch('updateArtifactDisposition')),
);
resolver.define(
  'recheckArtifactReadability',
  withErrorBoundary('recheckArtifactReadability', dispatch('recheckArtifactReadability')),
);
resolver.define('removeArtifact', withErrorBoundary('removeArtifact', dispatch('removeArtifact')));
resolver.define(
  'getCoverageSummary',
  withErrorBoundary('getCoverageSummary', dispatch('getCoverageSummary')),
);
resolver.define(
  'calculateCoverage',
  withErrorBoundary('calculateCoverage', dispatch('calculateCoverage')),
);
resolver.define(
  'resolveCoverageGap',
  withErrorBoundary('resolveCoverageGap', dispatch('resolveCoverageGap')),
);
resolver.define('generatePacket', withErrorBoundary('generatePacket', dispatch('generatePacket')));
resolver.define('getPacket', withErrorBoundary('getPacket', dispatch('getPacket')));
resolver.define('listPackets', withErrorBoundary('listPackets', dispatch('listPackets')));
resolver.define('issuePacket', withErrorBoundary('issuePacket', dispatch('issuePacket')));
resolver.define(
  'exportPacketPdf',
  withErrorBoundary('exportPacketPdf', dispatch('exportPacketPdf')),
);
resolver.define('recordApproval', withErrorBoundary('recordApproval', dispatch('recordApproval')));
resolver.define('listApprovals', withErrorBoundary('listApprovals', dispatch('listApprovals')));
resolver.define(
  'attemptEditApproval',
  withErrorBoundary('attemptEditApproval', dispatch('attemptEditApproval')),
);
resolver.define(
  'attemptDeleteApproval',
  withErrorBoundary('attemptDeleteApproval', dispatch('attemptDeleteApproval')),
);
resolver.define(
  'listAuditEvents',
  withErrorBoundary('listAuditEvents', dispatch('listAuditEvents')),
);
resolver.define('exportAuditCsv', withErrorBoundary('exportAuditCsv', dispatch('exportAuditCsv')));
resolver.define(
  'lookupJiraIssue',
  withErrorBoundary('lookupJiraIssue', dispatch('lookupJiraIssue')),
);
resolver.define(
  'searchJiraIssues',
  withErrorBoundary('searchJiraIssues', dispatch('searchJiraIssues')),
);
resolver.define('resolveUsers', withErrorBoundary('resolveUsers', dispatch('resolveUsers')));
resolver.define('searchUsers', withErrorBoundary('searchUsers', dispatch('searchUsers')));
resolver.define(
  'draftAssessment',
  withErrorBoundary('draftAssessment', dispatch('draftAssessment')),
);
resolver.define('askAgent', withErrorBoundary('askAgent', dispatch('askAgent')));
resolver.define('explainGap', withErrorBoundary('explainGap', dispatch('explainGap')));

export const handler = resolver.getDefinitions();
