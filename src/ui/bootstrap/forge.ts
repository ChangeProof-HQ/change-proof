import type { FullContext } from '@forge/bridge';

export interface ForgeBootstrapResult {
  context: FullContext | null;
  isStandalone: boolean;
}

/**
 * Returns true when running inside an Atlassian Forge iframe (or under Vitest bridge mocks).
 */
export function isForgeHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env?.MODE === 'test') return true;
  return window.parent !== window;
}

/**
 * Opens an external or Atlassian site URL using @forge/bridge router.open when inside
 * an Atlassian Forge iframe, falling back to window.open in standalone mode.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (typeof window === 'undefined') return;

  if (window.parent !== window && import.meta.env?.MODE !== 'test') {
    try {
      const { router } = await import('@forge/bridge');
      await router.open(url);
      return;
    } catch {
      // Fall back to standard browser open if bridge router fails.
    }
  }

  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Initializes the @forge/bridge view context and signals readiness to the Atlassian host.
 * Falls back immediately when running standalone in Vite dev.
 */
export async function bootstrapForge(): Promise<ForgeBootstrapResult> {
  if (!isForgeHost()) {
    return { context: null, isStandalone: true };
  }

  try {
    const { view } = await import('@forge/bridge');
    await view.theme.enable().catch(() => undefined);
    const context = await view.getContext();
    await view.emitReadyEvent().catch(() => undefined);
    return { context, isStandalone: false };
  } catch {
    return { context: null, isStandalone: true };
  }
}

function getStandaloneMockResponse<T>(functionKey: string, payload?: unknown): T {
  const now = new Date().toISOString();
  const p = (payload as Record<string, unknown>) ?? {};

  switch (functionKey) {
    case 'getSettings':
      return {
        config: null,
        metadata: {
          isAdmin: true,
          requestedScopes: [
            'storage:app',
            'read:jira-work',
            'read:jira-user',
            'read:page:confluence',
            'read:label:confluence',
            'read:space:confluence',
          ],
          availableProjects: [{ id: '10001', key: 'ENG', name: 'Engineering' }],
          availableIssueTypes: [
            { id: '10101', name: 'Change' },
            { id: '10102', name: 'Part' },
            { id: '10103', name: 'Supplier' },
            { id: '10104', name: 'Certification' },
          ],
          availableRecipients: [{ accountId: 'acc-admin', displayName: 'Aisha Admin' }],
          integrationsAvailability: { agentAvailable: false, mcpAvailable: false },
        },
      } as unknown as T;

    case 'saveSettings':
      return {
        cloudId: 'cloud-standalone',
        id: 'cfg-standalone',
        projectIds: Array.isArray(p.projectIds) ? p.projectIds : ['10001'],
        changeIssueTypeId: (p.changeIssueTypeId as string) ?? '10101',
        partIssueTypeId: (p.partIssueTypeId as string) ?? '10102',
        supplierIssueTypeId: (p.supplierIssueTypeId as string) ?? '10103',
        certificationIssueTypeId: (p.certificationIssueTypeId as string) ?? '10104',
        coverageThreshold: (p.coverageThreshold as number) ?? 80,
        staleDocumentDays: (p.staleDocumentDays as number) ?? 90,
        notificationRecipients: Array.isArray(p.notificationRecipients)
          ? p.notificationRecipients
          : [],
        agentEnabled: Boolean(p.agentEnabled),
        mcpEnabled: Boolean(p.mcpEnabled),
        analyticsEnabled: p.analyticsEnabled !== false,
        dataRetentionDays: (p.dataRetentionDays as number) ?? 2555,
        updatedBy: 'standalone-user',
        createdAt: now,
        updatedAt: now,
      } as unknown as T;

    case 'listChanges':
      return {
        items: [],
        total: 0,
        limit: (p.limit as number) ?? 25,
        offset: (p.offset as number) ?? 0,
      } as unknown as T;

    case 'createChange': {
      const jiraKey = (p.jiraIssueKey as string) ?? 'ECO-1';
      return {
        id: 'chg-standalone-1',
        cloudId: 'cloud-standalone',
        jiraIssueKey: jiraKey,
        projectId: (p.projectId as string) ?? '10001',
        title: (p.title as string) ?? 'Standalone Change',
        description: (p.description as string) ?? '',
        changeType: (p.changeType as string) ?? 'design',
        partId: (p.partId as string) ?? 'PART-1',
        reason: (p.reason as string) ?? 'Standalone mode',
        disposition: 'pending',
        status: 'draft',
        ownerId: (p.ownerId as string) ?? 'acc-maya',
        createdBy: 'acc-maya',
        implementationDate: (p.implementationDate as string) ?? '2026-12-15',
        riskLevel: (p.riskLevel as string) ?? 'medium',
        coveragePercent: 0,
        coverageStatus: 'not_started',
        lastScanAt: null,
        createdAt: now,
        updatedAt: now,
      } as unknown as T;
    }

    case 'getChange': {
      const changeKey = (p.changeId as string) ?? 'ECO-1';
      return {
        id: changeKey,
        cloudId: 'cloud-standalone',
        jiraIssueKey: changeKey,
        projectId: '10001',
        title: `${changeKey} Change`,
        description: 'Standalone mock change description',
        changeType: 'design',
        partId: 'PART-1',
        reason: 'Standalone development preview',
        disposition: 'pending',
        status: 'draft',
        ownerId: 'acc-maya',
        createdBy: 'acc-maya',
        implementationDate: '2026-12-15',
        riskLevel: 'medium',
        coveragePercent: 0,
        coverageStatus: 'not_started',
        lastScanAt: null,
        createdAt: now,
        updatedAt: now,
      } as unknown as T;
    }

    case 'updateChange': {
      const changeKey = (p.changeId as string) ?? 'ECO-1';
      return {
        id: changeKey,
        cloudId: 'cloud-standalone',
        jiraIssueKey: changeKey,
        projectId: '10001',
        title: (p.title as string) ?? `${changeKey} Change`,
        description: (p.description as string) ?? 'Standalone mock change description',
        changeType: (p.changeType as string) ?? 'design',
        partId: (p.partId as string) ?? 'PART-1',
        reason: (p.reason as string) ?? 'Standalone development preview',
        disposition: 'pending',
        status: 'draft',
        ownerId: (p.ownerId as string) ?? 'acc-maya',
        createdBy: 'acc-maya',
        implementationDate:
          p.implementationDate === null
            ? undefined
            : ((p.implementationDate as string) ?? '2026-12-15'),
        riskLevel: (p.riskLevel as string) ?? 'medium',
        coveragePercent: 0,
        coverageStatus: 'not_started',
        lastScanAt: null,
        createdAt: now,
        updatedAt: now,
      } as unknown as T;
    }

    case 'getScanStatus': {
      const changeId = (p.changeId as string) ?? 'ECO-1';
      return {
        run: {
          id: 'run-standalone-1',
          changeId,
          status: 'complete',
          scannerVersion: '0.1.0',
          artifactCount: 0,
          decidedCount: 0,
          gapCount: 0,
          coveragePercent: 0,
          triggeredBy: 'acc-maya',
          createdAt: now,
        },
        progress: {
          cursor: 0,
          totalCandidates: 0,
          discoveredCount: 0,
          partialReasons: [],
        },
      } as unknown as T;
    }

    case 'startScan': {
      const changeId = (p.changeId as string) ?? 'ECO-1';
      return {
        run: {
          id: 'run-standalone-1',
          changeId,
          status: 'queued',
          scannerVersion: '0.1.0',
          artifactCount: 0,
          decidedCount: 0,
          gapCount: 0,
          coveragePercent: 0,
          triggeredBy: 'acc-maya',
          createdAt: now,
        },
        replayed: false,
      } as unknown as T;
    }

    case 'listImpactArtifacts':
      return {
        items: [],
        total: 0,
        limit: (p.limit as number) ?? 50,
        offset: (p.offset as number) ?? 0,
      } as unknown as T;

    case 'getCoverageSummary': {
      const changeId = (p.changeId as string) ?? 'ECO-1';
      return {
        changeId,
        artifactCount: 0,
        readableCount: 0,
        coveredCount: 0,
        undispositionedCount: 0,
        unreadableCount: 0,
        affectedCount: 0,
        notAffectedCount: 0,
        coveragePercent: 0,
        coverageThreshold: 80,
        meetsThreshold: false,
        openGapCount: 0,
        totalGapCount: 0,
        isComplete: false,
        coverageStatus: 'not_started',
        packetBlocked: true,
        allNotAffectedWarning: false,
        certificateExpiryEvaluation: 'not_evaluated',
        isPartialCoverage: false,
        gaps: [],
        statementLines: [],
      } as unknown as T;
    }

    case 'calculateCoverage': {
      const summary = getStandaloneMockResponse('getCoverageSummary', payload);
      return {
        runId: 'run-standalone-1',
        summary,
      } as unknown as T;
    }

    case 'resolveUsers': {
      const ids = Array.isArray(p.accountIds) ? (p.accountIds as string[]) : [];
      const users: Record<string, string> = {};
      for (const id of ids) {
        users[id] = id === 'acc-maya' ? 'Maya Lin' : id === 'acc-darius' ? 'Darius Chen' : id;
      }
      return { users } as unknown as T;
    }

    case 'removeArtifact':
      return {
        deleted: true,
        artifactId: (p.artifactId as string) ?? 'art-standalone-1',
      } as unknown as T;

    case 'addManualArtifact':
    case 'updateArtifactDisposition':
    case 'recheckArtifactReadability':
      return {
        id: (p.artifactId as string) ?? 'art-standalone-1',
        changeId: (p.changeId as string) ?? 'ECO-1',
        artifactType: (p.artifactType as string) ?? 'confluence_page',
        artifactRef: (p.artifactRef as string) ?? 'PAGE-1',
        title: 'Standalone Artifact',
        relationships: (p.relationships as string[]) ?? ['documents'],
        accessStatus: 'available',
        accessStatusCheckedAt: now,
        accessStatusSource: 'manual',
        accessStatusContext: 'user',
        disposition: (p.disposition as string) ?? 'affected',
        severity: (p.severity as string) ?? 'medium',
        ownerId: (p.ownerId as string) ?? 'acc-maya',
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      } as unknown as T;

    case 'resolveCoverageGap': {
      const summary = getStandaloneMockResponse('getCoverageSummary', payload);
      return {
        gap: {
          id: (p.gapId as string) ?? 'gap-1',
          runId: 'run-standalone-1',
          changeId: (p.changeId as string) ?? 'ECO-1',
          gapType: 'missing_disposition',
          description: 'Sample gap',
          severity: 'medium',
          status: 'resolved',
          createdAt: now,
        },
        summary,
      } as unknown as T;
    }

    case 'getPacket':
    case 'generatePacket':
    case 'issuePacket': {
      const changeId = (p.changeId as string) ?? 'ECO-1';
      return {
        packet: {
          id: 'pkt-standalone-1',
          changeId,
          version: 1,
          coverageRunId: 'run-standalone-1',
          status: functionKey === 'issuePacket' ? 'issued' : 'draft',
          generatedBy: 'acc-darius',
          generatedAt: now,
          summary: 'Standalone CCB packet summary.',
          createdAt: now,
        },
        change: {
          id: changeId,
          jiraIssueKey: changeId,
          title: `${changeId} Change`,
          changeType: 'design',
          riskLevel: 'medium',
          disposition: 'pending',
          status: 'in_review',
          ownerId: 'acc-maya',
          implementationDate: '2026-12-15',
        },
        part: {
          id: 'PART-1',
          partNumber: 'PART-1',
          name: 'Standalone Part',
          status: 'present',
        },
        coverageSummary: getStandaloneMockResponse('getCoverageSummary', payload),
        coverageStatement: {
          headline: '0 of 0 artifacts checked',
          checkedSummary: '0 artifacts checked.',
          notCheckedSummary: '0 artifacts not checked.',
          unreadableSummary: '0 unreadable artifacts.',
          unreadableArtifacts: [],
          gaps: [],
          lines: [],
        },
        isConditional: false,
        conditionalReasons: [],
        isRetrospective: false,
        isSuperseded: false,
        supersededReasons: [],
        artifactSummary: [],
        totalArtifactCount: 0,
        registerTruncated: false,
        evidenceLinks: [],
        confluenceStatus: 'not_configured',
      } as unknown as T;
    }

    case 'listPackets':
      return { items: [] } as unknown as T;

    case 'listApprovals':
      return { items: [], total: 0 } as unknown as T;

    case 'recordApproval':
      return {
        approval: {
          id: 'appr-standalone-1',
          changeId: (p.changeId as string) ?? 'ECO-1',
          packetId: (p.packetId as string) ?? 'pkt-standalone-1',
          approverId: 'acc-darius',
          role: (p.role as string) ?? 'quality',
          decision: (p.decision as string) ?? 'approved',
          comment: (p.comment as string) ?? 'Approved',
          decidedAt: now,
          packetVersion: (p.packetVersion as number) ?? 1,
          createdAt: now,
        },
        deduplicated: false,
        changeStatusUpdated: true,
        auditEventId: 'evt-standalone-1',
      } as unknown as T;

    case 'listAuditEvents':
      return {
        items: [],
        total: 0,
        limit: (p.limit as number) ?? 50,
        offset: (p.offset as number) ?? 0,
      } as unknown as T;

    case 'exportAuditCsv':
      return {
        csv: 'id,changeId,actorId,action,targetType,targetId,occurredAt,correlationId\n',
        filename: 'audit-trail.csv',
        rowCount: 0,
        auditEventId: 'evt-export-1',
      } as unknown as T;

    case 'draftAssessment':
    case 'askAgent':
    case 'explainGap':
      return {
        status: 'ok',
        summary: 'Standalone agent draft summary.',
        findings: [],
        openQuestions: [],
        recommendedActions: [],
        modelId: 'claude-sonnet-4-6',
        promptVersion: 'v1',
      } as unknown as T;

    default:
      return {} as T;
  }
}

/**
 * Invokes a Forge bridge resolver function, or returns safe mock data in standalone mode.
 */
export async function invokeBridge<T>(functionKey: string, payload?: unknown): Promise<T> {
  if (isForgeHost()) {
    const { invoke } = await import('@forge/bridge');
    const response = (await invoke<T>(functionKey, payload as never)) as unknown;
    if (
      response &&
      typeof response === 'object' &&
      'error' in response &&
      (response as { error?: { message?: string; code?: string } }).error
    ) {
      const err = (response as { error: { message?: string; code?: string } }).error;
      const error = new Error(err.message || err.code || 'Resolver invocation failed') as Error & {
        code?: string;
      };
      if (err.code) {
        error.code = err.code;
      }
      throw error;
    }
    return response as T;
  }
  return getStandaloneMockResponse<T>(functionKey, payload);
}
