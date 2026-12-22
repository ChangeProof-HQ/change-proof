import { isForgeHost } from '../bootstrap/forge';

/**
 * Backing references attached while the UI runs standalone, so the drawer refetch after a
 * save shows what was stored instead of the seed fixture (FEAT-009).
 */
const standaloneSupplierBacking = new Map<
  string,
  { jiraIssueKey?: string; confluencePageId?: string }
>();

/**
 * Part backing references attached while the UI runs standalone, so the part drawer refetch
 * after a save shows what was stored instead of the seed fixture (FEAT-009).
 */
const standalonePartBacking = new Map<
  string,
  { jiraIssueKey?: string; confluencePageId?: string }
>();

/**
 * Standalone fixture key for a change whose linked artifacts drifted after its assessment
 * (FEAT-011). The Change Workspace and CCB Packet screens expose their stale states from it.
 */
const STANDALONE_STALE_CHANGE_KEY = 'ECO-104';

/**
 * Document review saved while the UI runs standalone, so the drawer refetch after flagging or
 * clearing shows the stored review instead of the seed fixture (FEAT-010).
 */
const standaloneDocumentReview = new Map<
  string,
  {
    documentStatus: 'accepted' | 'incorrect';
    documentIssue?: string;
    documentIssueNote?: string;
    documentFlaggedBy?: string;
    documentFlaggedAt?: string;
    evidenceUrl?: string;
    verifiedBy?: string;
    verifiedAt?: string;
    canClearGap?: boolean;
  }
>();

/**
 * Invokes a Forge bridge resolver function, or returns safe mock data in standalone mode.
 *
 * This is the only module in the Custom UI allowed to call `@forge/bridge` `invoke`
 * (Discipline 5: one door to the platform). Callers pass untyped payloads and receive the
 * raw response; `api/client.ts` validates every response with its Zod schema before use.
 *
 * Errors thrown mirror the resolver envelope: when the resolver answers with
 * `{ error: { message, code } }` the error message and code surface to the caller so screens
 * can render the failure inline instead of a generic message.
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
      const err = (
        response as {
          error: {
            message?: string;
            code?: string;
            details?: Array<{ path: string; message: string }>;
          };
        }
      ).error;
      const error = new Error(err.message || err.code || 'Resolver invocation failed') as Error & {
        code?: string;
        details?: Array<{ path: string; message: string }>;
      };
      if (err.code) {
        error.code = err.code;
      }
      // Field-level validation details let a form mark the offending input inline.
      if (Array.isArray(err.details) && err.details.length > 0) {
        error.details = err.details;
      }
      throw error;
    }
    return response as T;
  }
  return getStandaloneMockResponse<T>(functionKey, payload);
}

/**
 * Standalone-mode fixtures returned when the Custom UI runs outside a Forge host (Vite dev
 * preview). Shapes mirror the resolvers so screens render against plausible data without the
 * platform; nothing here reaches a real Atlassian API.
 */
export function getStandaloneMockResponse<T>(functionKey: string, payload?: unknown): T {
  const now = new Date().toISOString();
  const p = (payload as Record<string, unknown>) ?? {};
  const day = (offsetDays: number): string =>
    new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

  const mockSuppliers = [
    {
      id: 'sup-1',
      supplierCode: 'ACM-01',
      name: 'Acme Precision',
      status: 'approved',
      riskTier: 'medium',
      ownerId: 'acc-maya',
      jiraIssueKey: 'ACME-12',
      contactName: 'Dana Holt',
      contactEmail: 'dana@acme.example',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sup-2',
      supplierCode: 'ORB-07',
      name: 'Orbit Castings',
      status: 'conditional',
      riskTier: 'high',
      ownerId: 'acc-maya',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sup-3',
      supplierCode: 'NOV-03',
      name: 'Nova Fasteners',
      status: 'approved',
      riskTier: 'low',
      ownerId: 'acc-maya',
      jiraIssueKey: 'NOVA-9',
      confluencePageId: '98412',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const mockCertifications = [
    {
      id: 'cert-expiring',
      certificationType: 'iso_9001',
      certificateNumber: 'ISO-2025-14',
      scope: 'supplier',
      supplierId: 'sup-1',
      issuedAt: day(-300),
      expiresAt: day(20),
      status: 'valid',
      evidenceUrl: 'https://docs.example/cert-iso-2025-14.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: day(-299),
      createdAt: day(-299),
      updatedAt: day(-299),
      effectiveStatus: 'expiring',
      canClearGap: true,
      documentStatus: 'accepted',
      supplierName: 'Acme Precision',
    },
    {
      id: 'cert-expired',
      certificationType: 'iatf_16949',
      certificateNumber: 'IATF-2024-08',
      scope: 'supplier',
      supplierId: 'sup-2',
      issuedAt: day(-420),
      expiresAt: day(-12),
      status: 'valid',
      evidenceUrl: 'https://docs.example/cert-iatf-2024-08.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: day(-419),
      createdAt: day(-419),
      updatedAt: day(-419),
      effectiveStatus: 'expired',
      canClearGap: false,
      documentStatus: 'accepted',
      supplierName: 'Orbit Castings',
    },
    {
      id: 'cert-part-valid',
      certificationType: 'rohs',
      certificateNumber: 'ROHS-2026-02',
      scope: 'part',
      partId: 'part-1',
      issuedAt: day(-40),
      expiresAt: day(320),
      status: 'valid',
      evidenceUrl: 'https://docs.example/cert-rohs-2026-02.pdf',
      verifiedBy: 'acc-sam',
      verifiedAt: day(-39),
      createdAt: day(-39),
      updatedAt: day(-39),
      effectiveStatus: 'valid',
      canClearGap: false,
      documentStatus: 'incorrect',
      documentIssue: 'wrong_facility',
      documentIssueNote: 'The evidence names the Suzhou plant, not the recorded facility.',
      documentFlaggedBy: 'acc-sam',
      documentFlaggedAt: day(-2),
      partNumber: 'PN-100',
    },
  ];

  for (const cert of mockCertifications) {
    const review = standaloneDocumentReview.get(cert.id);
    if (review) {
      Object.assign(cert, review);
    }
  }

  const mockParts: Array<{
    id: string;
    partNumber: string;
    name: string;
    description?: string;
    lifecycleStatus: string;
    ownerId: string;
    jiraIssueKey?: string;
    confluencePageId?: string;
    createdAt: string;
    updatedAt: string;
  }> = [
    {
      id: 'part-1',
      partNumber: 'PN-100',
      name: 'Bracket assembly',
      description: 'Holds the actuator in place.',
      lifecycleStatus: 'active',
      ownerId: 'acc-maya',
      jiraIssueKey: 'PART-100',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'part-2',
      partNumber: 'PN-200',
      name: 'Housing',
      description: 'Machined housing for the pump.',
      lifecycleStatus: 'phase_out',
      ownerId: 'acc-maya',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'part-3',
      partNumber: 'PN-300',
      name: 'Seal kit',
      description: 'Elastomer seal kit.',
      lifecycleStatus: 'prototype',
      ownerId: 'acc-darius',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const links = [
    {
      id: 'link-1',
      partId: 'part-1',
      supplierId: 'sup-1',
      role: 'primary',
      status: 'active',
      approvedAt: day(-120),
      createdAt: day(-120),
      supplierCode: 'ACM-01',
      supplierName: 'Acme Precision',
      supplierStatus: 'approved',
      riskTier: 'medium',
    },
  ];

  const mockWatchlist = [
    {
      status: 'expiring',
      effectiveStatus: 'expiring',
      documentStatus: 'accepted',
      certification: mockCertifications[0],
      supplierId: 'sup-1',
      supplierCode: 'ACM-01',
      supplierName: 'Acme Precision',
      expiresAt: day(20),
      daysUntilExpiry: 20,
    },
    {
      status: 'expired',
      effectiveStatus: 'expired',
      documentStatus: 'accepted',
      certification: mockCertifications[1],
      supplierId: 'sup-2',
      supplierCode: 'ORB-07',
      supplierName: 'Orbit Castings',
      expiresAt: day(-12),
      daysUntilExpiry: -12,
    },
    {
      status: 'missing',
      effectiveStatus: null,
      documentStatus: 'accepted',
      supplierId: 'sup-3',
      supplierCode: 'NOV-03',
      supplierName: 'Nova Fasteners',
    },
    {
      status: 'valid',
      effectiveStatus: 'valid',
      documentStatus: 'incorrect',
      certification: mockCertifications[2],
      supplierId: 'sup-1',
      supplierCode: 'ACM-01',
      supplierName: 'Acme Precision',
      partId: 'part-1',
      partNumber: 'PN-100',
      expiresAt: day(320),
      daysUntilExpiry: 320,
    },
  ];

  // FEAT-011 stale fixtures: one change whose linked artifacts drifted after assessment, so
  // the Change Workspace stale banner and the CCB Packet override-with-reason dialog are
  // renderable in the standalone preview.
  const staleChange = {
    id: STANDALONE_STALE_CHANGE_KEY,
    jiraIssueKey: STANDALONE_STALE_CHANGE_KEY,
    projectId: '10001',
    title: 'Switch bracket material to 6061-T6',
    description:
      'Move the actuator bracket from 5052 to 6061-T6 so the mount meets the higher load case.',
    changeType: 'material',
    partId: 'part-1',
    reason: 'The current alloy no longer meets the actuator load case.',
    disposition: 'pending',
    status: 'in_review',
    ownerId: 'acc-maya',
    createdBy: 'acc-maya',
    implementationDate: day(24),
    riskLevel: 'high',
    coveragePercent: 50,
    coverageStatus: 'stale',
    lastScanAt: day(-5),
    createdAt: now,
    updatedAt: now,
  };

  const staleArtifacts = [
    {
      id: 'art-stale-1',
      changeId: STANDALONE_STALE_CHANGE_KEY,
      artifactType: 'confluence_page',
      artifactRef: 'PAGE-2201',
      title: 'Bracket assembly process sheet',
      relationships: ['documents'],
      accessStatus: 'available',
      accessStatusCheckedAt: now,
      accessStatusSource: 'drift_check',
      accessStatusContext: 'user',
      disposition: 'affected',
      severity: 'high',
      ownerId: 'acc-maya',
      source: 'link_scan',
      createdAt: day(-14),
      updatedAt: now,
    },
    {
      id: 'art-stale-2',
      changeId: STANDALONE_STALE_CHANGE_KEY,
      artifactType: 'jira_work_item',
      artifactRef: 'SUP-118',
      title: 'Aluminium stock certificate',
      relationships: ['supplies'],
      accessStatus: 'available',
      accessStatusCheckedAt: day(-5),
      accessStatusSource: 'scan',
      accessStatusContext: 'user',
      disposition: 'not_affected',
      severity: 'medium',
      ownerId: 'acc-darius',
      source: 'graph_scan',
      createdAt: day(-14),
      updatedAt: day(-5),
    },
  ];

  const staleCoverageSummary = {
    changeId: STANDALONE_STALE_CHANGE_KEY,
    artifactCount: 2,
    readableCount: 2,
    coveredCount: 2,
    undispositionedCount: 0,
    unreadableCount: 0,
    affectedCount: 1,
    notAffectedCount: 1,
    coveragePercent: 50,
    coverageThreshold: 80,
    meetsThreshold: false,
    openGapCount: 0,
    totalGapCount: 0,
    isComplete: false,
    coverageStatus: 'stale',
    packetBlocked: false,
    allNotAffectedWarning: false,
    certificateExpiryEvaluation: 'evaluated',
    isPartialCoverage: false,
    gaps: [],
    statementLines: [
      'Coverage was complete before the linked artifacts changed; re-scan to refresh it.',
    ],
  };

  const stalePacket = {
    packet: {
      id: 'pkt-stale-2',
      changeId: STANDALONE_STALE_CHANGE_KEY,
      version: 2,
      coverageRunId: 'run-stale-1',
      status: 'draft',
      generatedBy: 'acc-darius',
      generatedAt: day(-5),
      summary:
        'Board packet for the bracket material change. Linked artifacts changed after the assessment; the board may accept the stale register with a recorded reason.',
      requiredRoles: [
        { role: 'quality', required: true, assigneeId: 'acc-sam' },
        { role: 'engineering', required: true, assigneeId: 'acc-maya' },
        { role: 'manufacturing', required: true },
      ],
      approvalDueAt: `${day(7)}T23:59:59.000Z`,
      createdAt: day(-5),
    },
    change: {
      id: staleChange.id,
      jiraIssueKey: staleChange.jiraIssueKey,
      title: staleChange.title,
      changeType: staleChange.changeType,
      riskLevel: staleChange.riskLevel,
      disposition: staleChange.disposition,
      status: staleChange.status,
      ownerId: staleChange.ownerId,
      implementationDate: staleChange.implementationDate,
    },
    part: {
      id: 'part-1',
      partNumber: 'PN-100',
      name: 'Bracket assembly',
      status: 'present',
    },
    coverageSummary: staleCoverageSummary,
    coverageStatement: {
      headline: '2 of 2 artifacts checked, 1 affected',
      checkedSummary: '2 artifacts checked.',
      notCheckedSummary: '0 artifacts not checked.',
      unreadableSummary: '0 unreadable artifacts.',
      unreadableArtifacts: [],
      gaps: [],
      lines: ['Coverage is stale because linked artifacts changed after the assessment.'],
    },
    isConditional: false,
    conditionalReasons: [],
    isRetrospective: false,
    isSuperseded: false,
    supersededReasons: [],
    artifactSummary: staleArtifacts.map((artifact) => ({
      id: artifact.id,
      artifactType: artifact.artifactType,
      artifactRef: artifact.artifactRef,
      title: artifact.title,
      relationships: artifact.relationships,
      accessStatus: artifact.accessStatus,
      disposition: artifact.disposition,
      severity: artifact.severity,
      ownerId: artifact.ownerId,
    })),
    totalArtifactCount: staleArtifacts.length,
    registerTruncated: false,
    evidenceLinks: [],
    confluenceStatus: 'not_configured',
  };

  switch (functionKey) {
    case 'listParts': {
      const search = typeof p.search === 'string' ? p.search.toLowerCase() : '';
      const lifecycleStatus = typeof p.lifecycleStatus === 'string' ? p.lifecycleStatus : '';
      const items = mockParts.filter(
        (part) =>
          (!search || `${part.partNumber} ${part.name}`.toLowerCase().includes(search)) &&
          (!lifecycleStatus || part.lifecycleStatus === lifecycleStatus),
      );
      return {
        items,
        total: items.length,
        limit: (p.limit as number) ?? 25,
        offset: (p.offset as number) ?? 0,
      } as unknown as T;
    }

    case 'getPart': {
      const storedPart = mockParts.find((item) => item.id === p.partId) ?? mockParts[0];
      const override = storedPart ? standalonePartBacking.get(storedPart.id) : undefined;
      const part = storedPart && override ? { ...storedPart, ...override } : storedPart;
      const partSuppliers = links.filter((link) => link.partId === part?.id);
      return {
        part,
        suppliers: partSuppliers,
        openChanges: [
          {
            id: 'chg-1',
            jiraIssueKey: STANDALONE_STALE_CHANGE_KEY,
            title: 'Switch bracket material to 6061-T6',
            status: 'in_review',
          },
        ],
        certifications: mockCertifications.filter((cert) => cert.partId === part?.id),
        missingSupplier: partSuppliers.length === 0,
        backing: {
          references: [
            ...(part?.jiraIssueKey
              ? [{ target: 'jira', reference: part.jiraIssueKey, reachability: 'available' }]
              : []),
            ...(part?.confluencePageId
              ? [
                  {
                    target: 'confluence',
                    reference: part.confluencePageId,
                    reachability: 'available',
                  },
                ]
              : []),
          ],
        },
      } as unknown as T;
    }

    case 'createPart':
      return {
        id: `part-standalone-${mockParts.length + 1}`,
        partNumber: (p.partNumber as string) ?? 'PN-NEW',
        name: (p.name as string) ?? 'Standalone part',
        description: (p.description as string) ?? undefined,
        lifecycleStatus: (p.lifecycleStatus as string) ?? 'active',
        ownerId: (p.ownerId as string) ?? 'acc-maya',
        createdAt: now,
        updatedAt: now,
      } as unknown as T;

    case 'updatePart': {
      // FEAT-009: the attach-backing modal edits a part's Jira and Confluence references
      // through the part update, so the standalone drawer refetch shows them.
      const storedPart = mockParts.find((item) => item.id === p.partId) ?? mockParts[0];
      const current = (storedPart && standalonePartBacking.get(storedPart.id)) ?? {
        jiraIssueKey: storedPart?.jiraIssueKey,
        confluencePageId: storedPart?.confluencePageId,
      };
      const next = {
        jiraIssueKey:
          p.jiraIssueKey === null
            ? undefined
            : ((p.jiraIssueKey as string | undefined) ?? current.jiraIssueKey),
        confluencePageId:
          p.confluencePageId === null
            ? undefined
            : ((p.confluencePageId as string | undefined) ?? current.confluencePageId),
      };
      if (storedPart) {
        standalonePartBacking.set(storedPart.id, next);
      }
      return {
        ...storedPart,
        ...(next.jiraIssueKey ? { jiraIssueKey: next.jiraIssueKey } : {}),
        ...(next.confluencePageId ? { confluencePageId: next.confluencePageId } : {}),
        updatedAt: now,
      } as unknown as T;
    }

    case 'attachPartBacking': {
      // FEAT-009: the attach path resolves the reference before storing it. These fixture
      // references stand in for a deleted Jira issue and Confluence page so the standalone
      // app can show the "reference does not resolve" validation state.
      const jira = typeof p.jiraIssueKey === 'string' ? p.jiraIssueKey : undefined;
      const confluence = typeof p.confluencePageId === 'string' ? p.confluencePageId : undefined;
      if (jira === 'MISSING-404' || confluence === '404404') {
        const error = new Error('The backing record could not be resolved.') as Error & {
          code?: string;
          details?: Array<{ path: string; message: string }>;
        };
        error.code = 'VALIDATION_ERROR';
        error.details = [
          ...(jira === 'MISSING-404'
            ? [
                {
                  path: 'jiraIssueKey',
                  message: 'That Jira issue could not be found. Check the key and try again.',
                },
              ]
            : []),
          ...(confluence === '404404'
            ? [
                {
                  path: 'confluencePageId',
                  message:
                    'That Confluence page could not be found. Check the identifier and try again.',
                },
              ]
            : []),
        ];
        throw error;
      }
      const storedPart = mockParts.find((item) => item.id === p.partId) ?? mockParts[0];
      const current = (storedPart && standalonePartBacking.get(storedPart.id)) ?? {
        jiraIssueKey: storedPart?.jiraIssueKey,
        confluencePageId: storedPart?.confluencePageId,
      };
      const next = {
        jiraIssueKey:
          p.jiraIssueKey === null
            ? undefined
            : ((p.jiraIssueKey as string | undefined) ?? current.jiraIssueKey),
        confluencePageId:
          p.confluencePageId === null
            ? undefined
            : ((p.confluencePageId as string | undefined) ?? current.confluencePageId),
      };
      if (storedPart) {
        standalonePartBacking.set(storedPart.id, next);
      }
      return {
        ...storedPart,
        ...(next.jiraIssueKey ? { jiraIssueKey: next.jiraIssueKey } : {}),
        ...(next.confluencePageId ? { confluencePageId: next.confluencePageId } : {}),
        updatedAt: now,
      } as unknown as T;
    }

    case 'listSuppliers': {
      const search = typeof p.search === 'string' ? p.search.toLowerCase() : '';
      const status = typeof p.status === 'string' ? p.status : '';
      const items = mockSuppliers.filter(
        (supplier) =>
          (!search || `${supplier.supplierCode} ${supplier.name}`.toLowerCase().includes(search)) &&
          (!status || supplier.status === status),
      );
      return {
        items,
        total: items.length,
        limit: (p.limit as number) ?? 25,
        offset: (p.offset as number) ?? 0,
      } as unknown as T;
    }

    case 'getSupplier': {
      const supplier = mockSuppliers.find((item) => item.id === p.supplierId) ?? mockSuppliers[0];
      const override = supplier ? standaloneSupplierBacking.get(supplier.id) : undefined;
      const resolvedSupplier = supplier && override ? { ...supplier, ...override } : supplier;
      const backingReferences = [
        ...(resolvedSupplier?.jiraIssueKey
          ? [
              {
                target: 'jira',
                reference: resolvedSupplier.jiraIssueKey,
                reachability: resolvedSupplier.id === 'sup-3' ? 'missing' : 'available',
              },
            ]
          : []),
        ...(resolvedSupplier?.confluencePageId
          ? [
              {
                target: 'confluence',
                reference: resolvedSupplier.confluencePageId,
                reachability: resolvedSupplier.id === 'sup-3' ? 'restricted' : 'available',
              },
            ]
          : []),
      ];
      return {
        supplier: resolvedSupplier,
        parts:
          resolvedSupplier?.id === 'sup-1'
            ? [
                {
                  ...links[0],
                  partNumber: 'PN-100',
                  partName: 'Bracket assembly',
                  lifecycleStatus: 'active',
                },
              ]
            : [],
        certifications: mockCertifications.filter(
          (cert) => cert.supplierId === resolvedSupplier?.id,
        ),
        atRisk: resolvedSupplier?.id === 'sup-2',
        backing: { references: backingReferences },
      } as unknown as T;
    }

    case 'linkSupplierBacking': {
      const supplier = mockSuppliers.find((item) => item.id === p.supplierId) ?? mockSuppliers[0];
      const current = (supplier && standaloneSupplierBacking.get(supplier.id)) ?? {
        jiraIssueKey: supplier?.jiraIssueKey,
        confluencePageId: supplier?.confluencePageId,
      };
      const next = {
        jiraIssueKey:
          p.jiraIssueKey === null
            ? undefined
            : ((p.jiraIssueKey as string | undefined) ?? current.jiraIssueKey),
        confluencePageId:
          p.confluencePageId === null
            ? undefined
            : ((p.confluencePageId as string | undefined) ?? current.confluencePageId),
      };
      if (supplier) {
        standaloneSupplierBacking.set(supplier.id, next);
      }
      return {
        ...supplier,
        ...(next.jiraIssueKey ? { jiraIssueKey: next.jiraIssueKey } : {}),
        ...(next.confluencePageId ? { confluencePageId: next.confluencePageId } : {}),
        updatedAt: now,
      } as unknown as T;
    }

    case 'createSupplier':
      return {
        id: `sup-standalone-${mockSuppliers.length + 1}`,
        supplierCode: (p.supplierCode as string) ?? 'NEW-01',
        name: (p.name as string) ?? 'Standalone supplier',
        status: (p.status as string) ?? 'approved',
        riskTier: (p.riskTier as string) ?? 'medium',
        ownerId: (p.ownerId as string) ?? 'acc-maya',
        contactName: (p.contactName as string) ?? undefined,
        contactEmail: (p.contactEmail as string) ?? undefined,
        createdAt: now,
        updatedAt: now,
      } as unknown as T;

    case 'linkSupplier':
      return {
        id: `link-standalone-${links.length + 1}`,
        partId: (p.partId as string) ?? 'part-1',
        supplierId: (p.supplierId as string) ?? 'sup-1',
        role: (p.role as string) ?? 'secondary',
        status: (p.status as string) ?? 'active',
        approvedAt: (p.approvedAt as string) ?? day(0),
        createdAt: now,
      } as unknown as T;

    case 'getCertification':
      return {
        certification:
          mockCertifications.find((cert) => cert.id === p.certificationId) ?? mockCertifications[0],
        supplier:
          mockSuppliers.find(
            (supplier) =>
              supplier.id ===
              (
                mockCertifications.find((cert) => cert.id === p.certificationId) ??
                mockCertifications[0]
              )?.supplierId,
          ) ?? mockSuppliers[0],
        linkedChanges: [
          {
            id: 'chg-1',
            jiraIssueKey: 'ECO-104',
            title: 'Switch bracket material to 6061-T6',
            status: 'in_review',
          },
        ],
      } as unknown as T;

    case 'createCertification':
    case 'renewCertification':
      return {
        ...mockCertifications[0],
        id: `cert-standalone-${mockCertifications.length + 1}`,
        certificateNumber: (p.certificateNumber as string) ?? 'ISO-NEW',
        issuedAt: (p.issuedAt as string) ?? day(0),
        expiresAt: (p.expiresAt as string) ?? day(365),
        evidenceUrl: (p.evidenceUrl as string) ?? 'https://docs.example/cert-new.pdf',
        status: 'valid',
        effectiveStatus: 'valid',
        createdAt: now,
        updatedAt: now,
      } as unknown as T;

    case 'flagCertificationDocument': {
      const cert =
        mockCertifications.find((item) => item.id === p.certificationId) ?? mockCertifications[0];
      if (cert) {
        const review = {
          documentStatus: 'incorrect' as const,
          documentIssue: (p.documentIssue as string) ?? 'other',
          documentIssueNote:
            typeof p.documentIssueNote === 'string' ? p.documentIssueNote : undefined,
          documentFlaggedBy: 'acc-maya',
          documentFlaggedAt: now,
          canClearGap: false,
        };
        standaloneDocumentReview.set(cert.id, review);
        Object.assign(cert, review);
      }
      return { ...cert } as unknown as T;
    }

    case 'clearCertificationDocument': {
      const cert =
        mockCertifications.find((item) => item.id === p.certificationId) ?? mockCertifications[0];
      if (cert) {
        const review = {
          documentStatus: 'accepted' as const,
          documentIssue: undefined,
          documentIssueNote: undefined,
          documentFlaggedBy: undefined,
          documentFlaggedAt: undefined,
          evidenceUrl: (p.evidenceUrl as string) ?? cert.evidenceUrl,
          verifiedBy: 'acc-maya',
          verifiedAt: now,
          canClearGap: cert.effectiveStatus === 'valid' || cert.effectiveStatus === 'expiring',
        };
        standaloneDocumentReview.set(cert.id, review);
        Object.assign(cert, review);
      }
      return { ...cert } as unknown as T;
    }

    case 'verifyCertification': {
      const cert =
        mockCertifications.find((item) => item.id === p.certificationId) ?? mockCertifications[0];
      if (cert) {
        Object.assign(cert, {
          status: 'valid',
          effectiveStatus: 'valid',
          verifiedBy: 'acc-maya',
          verifiedAt: now,
          updatedAt: now,
          canClearGap: cert.documentStatus === 'accepted',
        });
      }
      return { ...cert } as unknown as T;
    }

    case 'getCertificationWatchlist':
      return { items: mockWatchlist, total: mockWatchlist.length } as unknown as T;

    case 'startCsvImport': {
      const entityType = (p.entityType as string) ?? 'part';
      return {
        jobId: 'job-standalone-1',
        entityType,
        background: false,
        stage: 'completed',
        totalRows: 2,
        processedRows: 2,
        created: 2,
        updated: 0,
        linked: 0,
        rejected: 0,
        errors: [],
      } as unknown as T;
    }

    case 'getCsvImportStatus':
      return {
        jobId: (p.jobId as string) ?? 'job-standalone-1',
        entityType: 'part',
        background: true,
        stage: 'completed',
        totalRows: 2,
        processedRows: 2,
        created: 2,
        updated: 0,
        linked: 0,
        rejected: 0,
        errors: [],
      } as unknown as T;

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

    case 'listChanges': {
      const search = typeof p.search === 'string' ? p.search.toLowerCase() : '';
      const status = typeof p.status === 'string' ? p.status : '';
      const riskLevel = typeof p.riskLevel === 'string' ? p.riskLevel : '';
      const items = [staleChange].filter(
        (change) =>
          (!search || `${change.jiraIssueKey} ${change.title}`.toLowerCase().includes(search)) &&
          (!status || change.status === status) &&
          (!riskLevel || change.riskLevel === riskLevel),
      );
      return {
        items,
        total: items.length,
        limit: (p.limit as number) ?? 25,
        offset: (p.offset as number) ?? 0,
      } as unknown as T;
    }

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
        createdAt: now,
        updatedAt: now,
      } as unknown as T;
    }

    case 'getChange': {
      const changeKey = (p.changeId as string) ?? 'ECO-1';
      if (changeKey === STANDALONE_STALE_CHANGE_KEY) {
        return staleChange as unknown as T;
      }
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
        createdAt: now,
        updatedAt: now,
      } as unknown as T;
    }

    case 'searchJiraIssues':
      return {
        issues: [],
      } as unknown as T;

    case 'deleteChange':
      return {
        deleted: true,
        changeId: (p.changeId as string) ?? 'ECO-1',
      } as unknown as T;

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
        ownerId: 'acc-maya',
        createdBy: 'acc-maya',
        implementationDate:
          p.implementationDate === null
            ? undefined
            : ((p.implementationDate as string) ?? '2026-12-15'),
        riskLevel: (p.riskLevel as string) ?? 'medium',
        coveragePercent: 0,
        coverageStatus: 'not_started',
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

    case 'listImpactArtifacts': {
      const changeId = (p.changeId as string) ?? '';
      const disposition = typeof p.disposition === 'string' ? p.disposition : '';
      const items =
        changeId === STANDALONE_STALE_CHANGE_KEY
          ? staleArtifacts.filter(
              (artifact) => !disposition || artifact.disposition === disposition,
            )
          : [];
      return {
        items,
        total: items.length,
        limit: (p.limit as number) ?? 50,
        offset: (p.offset as number) ?? 0,
      } as unknown as T;
    }

    case 'getCoverageSummary': {
      const changeId = (p.changeId as string) ?? 'ECO-1';
      if (changeId === STANDALONE_STALE_CHANGE_KEY) {
        return staleCoverageSummary as unknown as T;
      }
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
      // FEAT-011: the stale packet fixture exposes the override-with-reason issue dialog.
      if (functionKey === 'getPacket' && changeId === STANDALONE_STALE_CHANGE_KEY) {
        return stalePacket as unknown as T;
      }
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
