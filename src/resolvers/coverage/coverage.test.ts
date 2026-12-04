// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { ChangeRecord } from '../../services/change-impact';
import type {
  CoverageGap,
  CoveragePacketService,
  CoverageSummary,
  Packet,
  PacketDocument,
  PacketPdfExportResult,
} from '../../services/coverage-packet';
import { ERROR_CODES } from '../lib/errors';
import { createInMemoryIdempotencyStore } from '../lib/idempotency';
import { createCoverageResolvers } from './resolver';

function makeChange(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: 'chg-1',
    jiraIssueKey: 'ECO-1',
    projectId: '10001',
    title: 'Bracket Update',
    description: 'Updated thickness',
    changeType: 'design',
    partId: 'part-1',
    reason: 'Fatigue fix',
    disposition: 'pending',
    status: 'assessing',
    ownerId: 'acc-darius',
    createdBy: 'acc-maya',
    riskLevel: 'high',
    coverageStatus: 'incomplete',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeGap(overrides: Partial<CoverageGap> = {}): CoverageGap {
  return {
    id: 'gap-1',
    runId: 'run-1',
    changeId: 'chg-1',
    gapType: 'unreadable_artifact',
    artifactRef: 'page-9001',
    description: 'Artifact confluence_page (page-9001) has access status "restricted" and cannot be read.',
    severity: 'high',
    status: 'open',
    createdAt: '2026-01-15T00:00:00.000Z',
    ...overrides,
  };
}

function makeSummary(overrides: Partial<CoverageSummary> = {}): CoverageSummary {
  const gaps = overrides.gaps ?? [makeGap()];
  return {
    changeId: 'chg-1',
    artifactCount: 40,
    readableCount: 38,
    coveredCount: 38,
    undispositionedCount: 0,
    unreadableCount: 2,
    affectedCount: 20,
    notAffectedCount: 18,
    coveragePercent: 95,
    coverageThreshold: 90,
    meetsThreshold: true,
    openGapCount: gaps.filter((g) => g.status === 'open').length,
    totalGapCount: gaps.length,
    isComplete: false,
    coverageStatus: 'incomplete',
    packetBlocked: true,
    allNotAffectedWarning: false,
    certificateExpiryEvaluation: 'evaluated',
    isPartialCoverage: false,
    gaps,
    statementLines: ['Coverage: 95% (38/40 artifacts covered; threshold 90%).'],
    ...overrides,
  };
}

function makePacket(overrides: Partial<Packet> = {}): Packet {
  return {
    id: 'pkt-1',
    changeId: 'chg-1',
    version: 1,
    coverageRunId: 'run-1',
    status: 'draft',
    generatedBy: 'acc-darius',
    generatedAt: '2026-01-15T12:00:00.000Z',
    summary: 'Coverage 95% (38/40 artifacts covered; threshold 90%).',
    createdAt: '2026-01-15T12:00:00.000Z',
    ...overrides,
  };
}

function makePacketDocument(overrides: Partial<PacketDocument> = {}): PacketDocument {
  const packet = overrides.packet ?? makePacket();
  const summary = overrides.coverageSummary ?? makeSummary();
  return {
    packet,
    change: {
      id: 'chg-1',
      jiraIssueKey: 'ECO-1',
      title: 'Bracket Update',
      changeType: 'design',
      riskLevel: 'high',
      disposition: 'pending',
      status: 'assessing',
      ownerId: 'acc-darius',
      implementationDate: '2026-06-01',
    },
    part: { id: 'part-1', partNumber: 'PN-100', name: 'Bracket', status: 'present' },
    coverageSummary: summary,
    coverageStatement: {
      headline: summary.statementLines[0] ?? 'Coverage 95%',
      checkedSummary: 'Checked 38 readable artifact(s).',
      notCheckedSummary: 'All readable artifacts dispositioned.',
      unreadableSummary: '2 unreadable artifact(s).',
      unreadableArtifacts: [],
      gaps: summary.gaps,
      lines: summary.statementLines,
    },
    isConditional: true,
    conditionalReasons: ['1 open coverage gap'],
    isRetrospective: false,
    isSuperseded: false,
    supersededReasons: [],
    isStale: false,
    staleReasons: [],
    artifactSummary: [],
    totalArtifactCount: 40,
    registerTruncated: false,
    evidenceLinks: [],
    confluenceStatus: 'not_configured',
    ...overrides,
  };
}

function makeMockServices() {
  const coverageService: CoveragePacketService = {
    calculateCoverageForChange: vi.fn(async () => ({
      ok: true as const,
      value: { runId: 'run-1', summary: makeSummary() },
    })),
    getCoverageSummary: vi.fn(async () => ({
      ok: true as const,
      value: makeSummary(),
    })),
    listCoverageGaps: vi.fn(async () => ({
      ok: true as const,
      value: {
        items: [makeGap()],
        total: 1,
        limit: 50,
        offset: 0,
      },
    })),
    resolveCoverageGap: vi.fn(async () => ({
      ok: true as const,
      value: {
        gap: makeGap({
          status: 'accepted',
          resolvedBy: 'acc-darius',
          resolvedAt: '2026-01-15T12:00:00.000Z',
          resolutionNote: 'Confirmed with space admin.',
        }),
        summary: makeSummary({
          gaps: [
            makeGap({
              status: 'accepted',
              resolvedBy: 'acc-darius',
              resolvedAt: '2026-01-15T12:00:00.000Z',
              resolutionNote: 'Confirmed with space admin.',
            }),
          ],
          openGapCount: 0,
          isComplete: true,
          coverageStatus: 'complete',
          packetBlocked: false,
        }),
      },
    })),
    generatePacket: vi.fn(async () => ({
      ok: true as const,
      value: makePacketDocument(),
    })),
    getPacket: vi.fn(async () => ({
      ok: true as const,
      value: makePacketDocument(),
    })),
    listPackets: vi.fn(async () => ({
      ok: true as const,
      value: [makePacket()],
    })),
    issuePacket: vi.fn(async () => ({
      ok: true as const,
      value: makePacketDocument({ packet: makePacket({ status: 'issued' }) }),
    })),
    exportPacketPdf: vi.fn(async (): Promise<{ ok: true; value: PacketPdfExportResult }> => ({
      ok: true as const,
      value: {
        packetId: 'pkt-1',
        version: 1,
        fileName: 'ECO-1-packet-v1.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'),
        byteLength: 16,
        linkCount: 0,
      },
    })),
  };

  const changeImpactService = {
    getChange: vi.fn(async () => ({
      ok: true as const,
      value: makeChange(),
    })),
  };

  return { coverageService, changeImpactService };
}

const VALID_CTX = {
  accountId: 'acc-darius',
  cloudId: 'cloud-1',
  correlationId: 'corr-cov-1',
  extension: { type: 'jira:projectPage', project: { id: '10001', key: 'ECO' } },
};

describe('createCoverageResolvers (FEAT-003, NFR-017, NFR-024, NFR-034)', () => {
  it('returns coverage summary, calculates coverage, lists gaps, and resolves gaps', async () => {
    const { coverageService, changeImpactService } = makeMockServices();
    const resolvers = createCoverageResolvers({
      coverageService,
      changeImpactService,
      auth: { canAccessProject: vi.fn(async () => true) },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    const summary = await resolvers.getCoverageSummary({
      payload: { changeId: 'chg-1' },
      context: VALID_CTX,
    });
    expect(summary.coveragePercent).toBe(95);
    expect(summary.packetBlocked).toBe(true);

    const calc = await resolvers.calculateCoverage({
      payload: { changeId: 'chg-1', idempotencyKey: 'calc-key-1' },
      context: VALID_CTX,
    });
    expect(calc.runId).toBe('run-1');

    const gaps = await resolvers.listCoverageGaps({
      payload: { changeId: 'chg-1', status: 'open' },
      context: VALID_CTX,
    });
    expect(gaps.items).toHaveLength(1);

    const resolved = await resolvers.resolveCoverageGap({
      payload: {
        changeId: 'chg-1',
        gapId: 'gap-1',
        action: 'accept',
        resolutionNote: 'Confirmed with space admin.',
        idempotencyKey: 'res-key-1',
      },
      context: VALID_CTX,
    });
    expect(resolved.gap.status).toBe('accepted');
    expect(resolved.summary.isComplete).toBe(true);
  });

  it('rejects client-supplied identity fields and missing idempotency/note fields', async () => {
    const { coverageService, changeImpactService } = makeMockServices();
    const resolvers = createCoverageResolvers({
      coverageService,
      changeImpactService,
      auth: { canAccessProject: vi.fn(async () => true) },
    });

    await expect(
      resolvers.getCoverageSummary({
        payload: { changeId: 'chg-1', accountId: 'spoofed', cloudId: 'spoofed' },
        context: VALID_CTX,
      }),
    ).rejects.toThrow();

    await expect(
      resolvers.resolveCoverageGap({
        payload: {
          changeId: 'chg-1',
          gapId: 'gap-1',
          action: 'resolve',
          resolutionNote: '   ',
          idempotencyKey: 'res-key-2',
        },
        context: VALID_CTX,
      }),
    ).rejects.toThrow();
  });

  it('fails closed on missing auth context or denied project access', async () => {
    const { coverageService, changeImpactService } = makeMockServices();
    const resolvers = createCoverageResolvers({
      coverageService,
      changeImpactService,
      auth: { canAccessProject: vi.fn(async () => false) },
    });

    await expect(
      resolvers.getCoverageSummary({
        payload: { changeId: 'chg-1' },
        context: {},
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.UNAUTHORIZED });

    await expect(
      resolvers.listCoverageGaps({
        payload: { changeId: 'chg-1' },
        context: VALID_CTX,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });

  it('replays idempotent gap resolution and rejects key reuse with a different payload', async () => {
    const { coverageService, changeImpactService } = makeMockServices();
    const resolvers = createCoverageResolvers({
      coverageService,
      changeImpactService,
      auth: { canAccessProject: vi.fn(async () => true) },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    const first = await resolvers.resolveCoverageGap({
      payload: {
        changeId: 'chg-1',
        gapId: 'gap-1',
        action: 'accept',
        resolutionNote: 'Confirmed with space admin.',
        idempotencyKey: 'idem-gap-1',
      },
      context: VALID_CTX,
    });

    const replay = await resolvers.resolveCoverageGap({
      payload: {
        changeId: 'chg-1',
        gapId: 'gap-1',
        action: 'accept',
        resolutionNote: 'Confirmed with space admin.',
        idempotencyKey: 'idem-gap-1',
      },
      context: VALID_CTX,
    });

    expect(replay).toEqual(first);
    expect(coverageService.resolveCoverageGap).toHaveBeenCalledTimes(1);

    await expect(
      resolvers.resolveCoverageGap({
        payload: {
          changeId: 'chg-1',
          gapId: 'gap-1',
          action: 'resolve',
          resolutionNote: 'Different payload',
          idempotencyKey: 'idem-gap-1',
        },
        context: VALID_CTX,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.CONFLICT });
  });

  it('generates, retrieves, lists, issues, and exports CCB packets with authorization and idempotency (FEAT-004)', async () => {
    const { coverageService, changeImpactService } = makeMockServices();
    const resolvers = createCoverageResolvers({
      coverageService,
      changeImpactService,
      auth: { canAccessProject: vi.fn(async () => true) },
      idempotencyStore: createInMemoryIdempotencyStore(),
    });

    const generated = await resolvers.generatePacket({
      payload: { changeId: 'chg-1', idempotencyKey: 'pkt-gen-1' },
      context: VALID_CTX,
    });
    expect(generated.packet.version).toBe(1);
    expect(generated.isConditional).toBe(true);

    // Idempotent replay
    const replayed = await resolvers.generatePacket({
      payload: { changeId: 'chg-1', idempotencyKey: 'pkt-gen-1' },
      context: VALID_CTX,
    });
    expect(replayed).toEqual(generated);
    expect(coverageService.generatePacket).toHaveBeenCalledTimes(1);

    const fetched = await resolvers.getPacket({
      payload: { changeId: 'chg-1', version: 1 },
      context: VALID_CTX,
    });
    expect(fetched.packet.id).toBe('pkt-1');

    const listed = await resolvers.listPackets({
      payload: { changeId: 'chg-1' },
      context: VALID_CTX,
    });
    expect(listed.items).toHaveLength(1);

    const issued = await resolvers.issuePacket({
      payload: { changeId: 'chg-1', packetId: 'pkt-1', idempotencyKey: 'pkt-issue-1' },
      context: VALID_CTX,
    });
    expect(issued.packet.status).toBe('issued');

    const overridden = await resolvers.issuePacket({
      payload: {
        changeId: 'chg-1',
        packetId: 'pkt-1',
        staleOverrideReason: 'Board accepted the stale register at the 2026-03-02 meeting.',
        idempotencyKey: 'pkt-issue-override-1',
      },
      context: VALID_CTX,
    });
    expect(overridden.packet.status).toBe('issued');
    expect(coverageService.issuePacket).toHaveBeenCalledWith(
      expect.objectContaining({
        staleOverrideReason: 'Board accepted the stale register at the 2026-03-02 meeting.',
      }),
    );

    const exported = await resolvers.exportPacketPdf({
      payload: { changeId: 'chg-1', packetId: 'pkt-1' },
      context: VALID_CTX,
    });
    expect(exported.mimeType).toBe('application/pdf');
    expect(exported.fileName).toBe('ECO-1-packet-v1.pdf');

    // Denied user sees FORBIDDEN and no packet content
    const deniedResolvers = createCoverageResolvers({
      coverageService,
      changeImpactService,
      auth: { canAccessProject: vi.fn(async () => false) },
    });
    await expect(
      deniedResolvers.getPacket({
        payload: { changeId: 'chg-1' },
        context: VALID_CTX,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });
});
