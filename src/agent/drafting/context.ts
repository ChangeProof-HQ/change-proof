import { extractConfluencePageId, type IntegrationAdapter } from '../../integrations';
import type {
  ChangeImpactService,
  ChangeRecord,
  ImpactArtifact,
  RiskLevel,
} from '../../services/change-impact';
import type { CoverageGap, CoveragePacketService } from '../../services/coverage-packet';
import { filterArtifactForPrompt, type PromptArtifactView } from '../redaction/filter';

/**
 * Context assembly for Rovo impact agent capabilities.
 * Reads strictly from domain service read APIs and the public IntegrationAdapter surface.
 * Specs: FEAT-006, architecture.md, NFR-034, src/agent/AGENTS.md.
 */

export const MAX_PROMPT_ARTIFACTS = 200;
const MAX_EXCERPT_CHARS = 900;
const MAX_EXCERPT_PAGES = 10;

const SEVERITY_RANK: Record<RiskLevel, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export interface AssembledAgentContext {
  change: {
    id: string;
    jiraIssueKey: string;
    projectId: string;
    title: string;
    description: string;
    changeType: ChangeRecord['changeType'];
    partId?: string;
    reason: string;
    status: ChangeRecord['status'];
    riskLevel: ChangeRecord['riskLevel'];
    coverageStatus: ChangeRecord['coverageStatus'];
    coveragePercent?: number;
    implementationDate?: string;
  };
  artifacts: PromptArtifactView[];
  totalArtifactCount: number;
  truncated: boolean;
  coverageGaps: Array<{
    id: string;
    gapType: CoverageGap['gapType'];
    artifactRef?: string;
    description: string;
    severity: CoverageGap['severity'];
    status: CoverageGap['status'];
  }>;
  rawArtifacts: ImpactArtifact[];
}

export interface ContextAssemblyDeps {
  changeImpactService: Pick<ChangeImpactService, 'getChange' | 'listImpactArtifacts'>;
  coveragePacketService: Pick<CoveragePacketService, 'getCoverageSummary'>;
  integration?: Pick<IntegrationAdapter, 'confluence'>;
}

async function listAllArtifactsForChange(
  changeImpactService: Pick<ChangeImpactService, 'listImpactArtifacts'>,
  params: { cloudId: string; correlationId: string; changeId: string },
): Promise<ImpactArtifact[]> {
  const all: ImpactArtifact[] = [];
  let offset = 0;
  const limit = 200;

  while (true) {
    const res = await changeImpactService.listImpactArtifacts({
      cloudId: params.cloudId,
      correlationId: params.correlationId,
      changeId: params.changeId,
      limit,
      offset,
    });
    if (!res.ok) {
      throw new Error(`Failed to list impact artifacts: ${res.error.code} ${res.error.message}`);
    }
    all.push(...res.value.items);
    if (all.length >= res.value.total || res.value.items.length === 0) {
      break;
    }
    offset += res.value.items.length;
  }

  return all;
}

/**
 * Strips HTML tags from Confluence storage/body text and truncates safely for prompt context.
 */
function toPlainExcerpt(rawBody: string | undefined): string | undefined {
  if (!rawBody) {
    return undefined;
  }
  const stripped = rawBody
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) {
    return undefined;
  }
  return stripped.length > MAX_EXCERPT_CHARS
    ? `${stripped.slice(0, MAX_EXCERPT_CHARS)}...`
    : stripped;
}

/**
 * Assembles the redaction-safe context payload for the LLM.
 * - Registers > 200 artifacts are sorted by severity and truncated to 200 (FEAT-006 edge case).
 * - Non-available artifacts never have titles or excerpts included (NFR-034).
 */
export async function assembleAgentContext(
  deps: ContextAssemblyDeps,
  params: {
    cloudId: string;
    correlationId: string;
    changeId: string;
  },
): Promise<AssembledAgentContext> {
  const changeResult = await deps.changeImpactService.getChange({
    cloudId: params.cloudId,
    correlationId: params.correlationId,
    changeId: params.changeId,
  });
  if (!changeResult.ok) {
    throw new Error(
      `Change lookup failed: ${changeResult.error.code} ${changeResult.error.message}`,
    );
  }
  const change = changeResult.value;

  const rawArtifacts = await listAllArtifactsForChange(deps.changeImpactService, params);

  const coverageResult = await deps.coveragePacketService.getCoverageSummary({
    cloudId: params.cloudId,
    correlationId: params.correlationId,
    changeId: params.changeId,
  });
  const gaps: CoverageGap[] = coverageResult.ok ? coverageResult.value.gaps : [];

  const totalArtifactCount = rawArtifacts.length;
  const truncated = totalArtifactCount > MAX_PROMPT_ARTIFACTS;

  const prioritized = [...rawArtifacts].sort((a, b) => {
    const aUnreviewed = a.disposition === 'unknown' || a.disposition === 'deferred' ? 0 : 1;
    const bUnreviewed = b.disposition === 'unknown' || b.disposition === 'deferred' ? 0 : 1;
    if (aUnreviewed !== bUnreviewed) {
      return aUnreviewed - bUnreviewed;
    }
    const rankDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rankDiff !== 0) {
      return rankDiff;
    }
    return a.artifactRef.localeCompare(b.artifactRef);
  });

  const selected = prioritized.slice(0, MAX_PROMPT_ARTIFACTS);

  // Fetch optional Confluence excerpts in parallel strictly for `available` Confluence pages.
  const excerptsById = new Map<string, string>();
  if (deps.integration?.confluence) {
    const confluenceClient = deps.integration.confluence;
    const availablePages = selected
      .filter((a) => a.accessStatus === 'available' && a.artifactType === 'confluence_page')
      .slice(0, MAX_EXCERPT_PAGES);

    await Promise.all(
      availablePages.map(async (pageArtifact) => {
        try {
          const pageId = extractConfluencePageId(pageArtifact.artifactRef);
          const page = await confluenceClient.getPage(
            { correlationId: params.correlationId, authContext: 'user' },
            pageId,
            { includeBody: true },
          );
          const excerpt = toPlainExcerpt(page.bodyStorage);
          if (excerpt) {
            excerptsById.set(pageArtifact.id, excerpt);
          }
        } catch {
          // Excerpt enrichment is best-effort; readability snapshot still governs access.
        }
      }),
    );
  }

  const promptArtifacts = selected.map((artifact) =>
    filterArtifactForPrompt(
      artifact,
      artifact.accessStatus === 'available' ? excerptsById.get(artifact.id) : undefined,
    ),
  );

  return {
    change: {
      id: change.id,
      jiraIssueKey: change.jiraIssueKey,
      projectId: change.projectId,
      title: change.title,
      description: change.description,
      changeType: change.changeType,
      ...(change.partId ? { partId: change.partId } : {}),
      reason: change.reason,
      status: change.status,
      riskLevel: change.riskLevel,
      coverageStatus: change.coverageStatus,
      ...(change.coveragePercent !== undefined ? { coveragePercent: change.coveragePercent } : {}),
      ...(change.implementationDate ? { implementationDate: change.implementationDate } : {}),
    },
    artifacts: promptArtifacts,
    totalArtifactCount,
    truncated,
    coverageGaps: gaps.map((gap) => ({
      id: gap.id,
      gapType: gap.gapType,
      ...(gap.artifactRef ? { artifactRef: gap.artifactRef } : {}),
      description: gap.description,
      severity: gap.severity,
      status: gap.status,
    })),
    rawArtifacts,
  };
}
