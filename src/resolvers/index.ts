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
  // Phase 3: registry and certification watchlist (FEAT-009, FEAT-010).
  listParts?: ResolverFn;
  getPart?: ResolverFn;
  createPart?: ResolverFn;
  updatePart?: ResolverFn;
  deletePart?: ResolverFn;
  linkPartBacking?: ResolverFn;
  attachPartBacking?: ResolverFn;
  listSuppliers?: ResolverFn;
  getSupplier?: ResolverFn;
  createSupplier?: ResolverFn;
  updateSupplier?: ResolverFn;
  deleteSupplier?: ResolverFn;
  linkSupplier?: ResolverFn;
  linkSupplierBacking?: ResolverFn;
  unlinkSupplier?: ResolverFn;
  listCertifications?: ResolverFn;
  getCertification?: ResolverFn;
  createCertification?: ResolverFn;
  updateCertification?: ResolverFn;
  deleteCertification?: ResolverFn;
  renewCertification?: ResolverFn;
  revokeCertification?: ResolverFn;
  verifyCertification?: ResolverFn;
  flagCertificationDocument?: ResolverFn;
  clearCertificationDocument?: ResolverFn;
  getCertificationWatchlist?: ResolverFn;
  startCsvImport?: ResolverFn;
  getCsvImportStatus?: ResolverFn;
  // Phase 3: notification preference, feed, and acknowledgement (FEAT-012).
  getNotificationPreference?: ResolverFn;
  saveNotificationPreference?: ResolverFn;
  listNotifications?: ResolverFn;
  markNotificationsRead?: ResolverFn;
  // Product events (architecture.md Product Events, NFR-033).
  trackEvent?: ResolverFn;
  eraseSubjectAnalytics?: ResolverFn;
  // Model quality evaluation (NFR-025..NFR-027, ADR-004).
  runEvaluation?: ResolverFn;
  ingestEvaluationScores?: ResolverFn;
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

resolver.define('listParts', withErrorBoundary('listParts', dispatch('listParts')));
resolver.define('getPart', withErrorBoundary('getPart', dispatch('getPart')));
resolver.define('createPart', withErrorBoundary('createPart', dispatch('createPart')));
resolver.define('updatePart', withErrorBoundary('updatePart', dispatch('updatePart')));
resolver.define('deletePart', withErrorBoundary('deletePart', dispatch('deletePart')));
resolver.define(
  'linkPartBacking',
  withErrorBoundary('linkPartBacking', dispatch('linkPartBacking')),
);
resolver.define(
  'attachPartBacking',
  withErrorBoundary('attachPartBacking', dispatch('attachPartBacking')),
);
resolver.define('listSuppliers', withErrorBoundary('listSuppliers', dispatch('listSuppliers')));
resolver.define('getSupplier', withErrorBoundary('getSupplier', dispatch('getSupplier')));
resolver.define('createSupplier', withErrorBoundary('createSupplier', dispatch('createSupplier')));
resolver.define('updateSupplier', withErrorBoundary('updateSupplier', dispatch('updateSupplier')));
resolver.define('deleteSupplier', withErrorBoundary('deleteSupplier', dispatch('deleteSupplier')));
resolver.define('linkSupplier', withErrorBoundary('linkSupplier', dispatch('linkSupplier')));
resolver.define(
  'linkSupplierBacking',
  withErrorBoundary('linkSupplierBacking', dispatch('linkSupplierBacking')),
);
resolver.define('unlinkSupplier', withErrorBoundary('unlinkSupplier', dispatch('unlinkSupplier')));
resolver.define(
  'listCertifications',
  withErrorBoundary('listCertifications', dispatch('listCertifications')),
);
resolver.define(
  'getCertification',
  withErrorBoundary('getCertification', dispatch('getCertification')),
);
resolver.define(
  'createCertification',
  withErrorBoundary('createCertification', dispatch('createCertification')),
);
resolver.define(
  'updateCertification',
  withErrorBoundary('updateCertification', dispatch('updateCertification')),
);
resolver.define(
  'deleteCertification',
  withErrorBoundary('deleteCertification', dispatch('deleteCertification')),
);
resolver.define(
  'renewCertification',
  withErrorBoundary('renewCertification', dispatch('renewCertification')),
);
resolver.define(
  'revokeCertification',
  withErrorBoundary('revokeCertification', dispatch('revokeCertification')),
);
resolver.define(
  'verifyCertification',
  withErrorBoundary('verifyCertification', dispatch('verifyCertification')),
);
resolver.define(
  'flagCertificationDocument',
  withErrorBoundary('flagCertificationDocument', dispatch('flagCertificationDocument')),
);
resolver.define(
  'clearCertificationDocument',
  withErrorBoundary('clearCertificationDocument', dispatch('clearCertificationDocument')),
);
resolver.define(
  'getCertificationWatchlist',
  withErrorBoundary('getCertificationWatchlist', dispatch('getCertificationWatchlist')),
);
resolver.define('startCsvImport', withErrorBoundary('startCsvImport', dispatch('startCsvImport')));
resolver.define(
  'getCsvImportStatus',
  withErrorBoundary('getCsvImportStatus', dispatch('getCsvImportStatus')),
);

resolver.define(
  'getNotificationPreference',
  withErrorBoundary('getNotificationPreference', dispatch('getNotificationPreference')),
);
resolver.define(
  'saveNotificationPreference',
  withErrorBoundary('saveNotificationPreference', dispatch('saveNotificationPreference')),
);
resolver.define(
  'listNotifications',
  withErrorBoundary('listNotifications', dispatch('listNotifications')),
);
resolver.define(
  'markNotificationsRead',
  withErrorBoundary('markNotificationsRead', dispatch('markNotificationsRead')),
);

resolver.define('trackEvent', withErrorBoundary('trackEvent', dispatch('trackEvent')));
resolver.define(
  'eraseSubjectAnalytics',
  withErrorBoundary('eraseSubjectAnalytics', dispatch('eraseSubjectAnalytics')),
);
resolver.define('runEvaluation', withErrorBoundary('runEvaluation', dispatch('runEvaluation')));
resolver.define(
  'ingestEvaluationScores',
  withErrorBoundary('ingestEvaluationScores', dispatch('ingestEvaluationScores')),
);

export const handler = resolver.getDefinitions();
