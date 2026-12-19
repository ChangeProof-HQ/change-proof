import {
  INTEGRATION_ERROR_CODES,
  IntegrationError,
  extractConfluencePageId,
  redactNonAvailableArtifact,
  type IntegrationAdapter,
  type JiraHierarchyKind,
} from '../../integrations';
import type { RegistryService } from '../registry';
import type {
  ArtifactRelationship,
  ChangeDiscoveryPort,
  ConfigRulePort,
  ConfigRuleSnapshot,
  DiscoveredCandidate,
  DriftProbePort,
  GraphDiscoveryResult,
  ReadabilityProbePort,
  RegistryDiscoveryPort,
  RegistryDiscoveryResult,
  SqlDatabase,
} from './types';

/**
 * Adapters bridging `src/integrations` and SQL config lookups to `change-impact` ports.
 * Specs: FEAT-001, FEAT-002, architecture.md, NFR-017, NFR-034.
 */

function mapRelationLabel(label: string): ArtifactRelationship {
  const normalized = label.trim().toLowerCase();
  if (normalized.includes('implement') || normalized.includes('block')) {
    return 'implements';
  }
  if (normalized.includes('test') || normalized.includes('verif')) {
    return 'tests';
  }
  if (normalized.includes('doc')) {
    return 'documents';
  }
  if (normalized.includes('spec')) {
    return 'specifies';
  }
  if (normalized.includes('suppl')) {
    return 'supplies';
  }
  if (normalized.includes('certif')) {
    return 'certifies';
  }
  if (
    normalized.includes('relat') ||
    normalized.includes('refer') ||
    normalized.includes('mention')
  ) {
    return 'references';
  }
  return 'unknown';
}

function parseConfluencePageIdFromUrl(url: string): string | null {
  const pagesMatch = /\/wiki\/spaces\/[^/]+\/pages\/(\d+)/i.exec(url);
  if (pagesMatch?.[1]) {
    return pagesMatch[1];
  }
  const queryMatch = /[?&]pageId=(\d+)/i.exec(url);
  return queryMatch?.[1] ?? null;
}

function certificationArtifactTitle(certification: {
  certificationType: string;
  scope: string;
}): string {
  return `${certification.certificationType} certification (${certification.scope})`;
}

/**
 * FEAT-009/FEAT-010: proposes the linked part's active suppliers and its
 * certifications as impact artifacts during a scan. Registry records are the
 * authoritative store, so the candidate carries its own readability snapshot.
 */
export function createRegistryDiscoveryPort(
  registry: Pick<RegistryService, 'getPart' | 'getSupplier' | 'getCertification'>,
): RegistryDiscoveryPort {
  return {
    async discoverForPart(ctx, params): Promise<RegistryDiscoveryResult> {
      const partResult = await registry.getPart({
        cloudId: ctx.cloudId,
        correlationId: ctx.correlationId,
        partId: params.partId,
      });
      if (!partResult.ok) {
        // A missing registry part is still a scan result: the part was linked on
        // the change but cannot be resolved to supplier/certification records.
        return {
          candidates: [],
          missingSupplier: true,
          missingCertification: true,
        };
      }

      const checkedAt = new Date().toISOString();
      const candidates: DiscoveredCandidate[] = [
        {
          artifactType: 'part_record',
          artifactRef: partResult.value.part.id,
          relationships: ['specifies'],
          source: 'link_scan',
          preclassified: {
            accessStatus: 'available',
            accessStatusCheckedAt: checkedAt,
            accessStatusContext: 'app',
            title: partResult.value.part.name,
            ownerId: partResult.value.part.ownerId,
          },
        },
      ];
      const activeSuppliers = partResult.value.suppliers.filter(
        (supplier) => supplier.status === 'active',
      );

      for (const supplier of activeSuppliers) {
        candidates.push({
          artifactType: 'supplier_record',
          artifactRef: supplier.supplierId,
          relationships: ['supplies'],
          source: 'link_scan',
          preclassified: {
            accessStatus: 'available',
            accessStatusCheckedAt: checkedAt,
            accessStatusContext: 'app',
            title: supplier.supplierName,
          },
        });
      }

      const certifications = new Map(
        partResult.value.certifications
          .filter((cert) => cert.effectiveStatus !== 'superseded')
          .map((cert) => [cert.id, cert]),
      );

      for (const supplier of activeSuppliers) {
        const supplierResult = await registry.getSupplier({
          cloudId: ctx.cloudId,
          correlationId: ctx.correlationId,
          supplierId: supplier.supplierId,
        });
        if (!supplierResult.ok) {
          continue;
        }
        for (const cert of supplierResult.value.certifications) {
          if (cert.effectiveStatus === 'superseded') {
            continue;
          }
          certifications.set(cert.id, cert);
        }
      }

      for (const cert of certifications.values()) {
        candidates.push({
          artifactType: 'certification_record',
          artifactRef: cert.id,
          relationships: ['certifies'],
          source: 'link_scan',
          preclassified: {
            accessStatus: 'available',
            accessStatusCheckedAt: checkedAt,
            accessStatusContext: 'app',
            title: certificationArtifactTitle(cert),
            ownerId: partResult.value.part.ownerId,
          },
        });
      }

      return {
        candidates,
        missingSupplier: activeSuppliers.length === 0,
        missingCertification: certifications.size === 0,
      };
    },
  };
}

function isNotFound(error: unknown): boolean {
  return error instanceof IntegrationError && error.code === INTEGRATION_ERROR_CODES.NOT_FOUND;
}

/**
 * FEAT-011: reads the current external fingerprint (last modification, revision,
 * owner, certification state) for one artifact. Registry records are read through
 * the registry service; Jira and Confluence through the integration adapter.
 */
export function createDriftProbePort(options: {
  integration: Pick<IntegrationAdapter, 'jira' | 'confluence'>;
  registry?: Pick<RegistryService, 'getPart' | 'getSupplier' | 'getCertification'>;
}): DriftProbePort {
  const { integration, registry } = options;

  return {
    async probe(input) {
      const requestContext = {
        correlationId: input.correlationId,
        authContext: 'user' as const,
      };

      if (registry) {
        if (input.artifactType === 'part_record') {
          const result = await registry.getPart({
            cloudId: input.cloudId,
            correlationId: input.correlationId,
            partId: input.artifactRef,
          });
          if (!result.ok) {
            return { exists: false };
          }
          return {
            exists: true,
            lastModifiedAt: result.value.part.updatedAt,
            ownerId: result.value.part.ownerId,
          };
        }

        if (input.artifactType === 'supplier_record') {
          const result = await registry.getSupplier({
            cloudId: input.cloudId,
            correlationId: input.correlationId,
            supplierId: input.artifactRef,
          });
          if (!result.ok) {
            return { exists: false };
          }
          return {
            exists: true,
            lastModifiedAt: result.value.supplier.updatedAt,
            ownerId: result.value.supplier.ownerId,
          };
        }

        if (input.artifactType === 'certification_record') {
          const result = await registry.getCertification({
            cloudId: input.cloudId,
            correlationId: input.correlationId,
            certificationId: input.artifactRef,
          });
          if (!result.ok) {
            return { exists: false };
          }
          return {
            exists: true,
            lastModifiedAt: result.value.certification.updatedAt,
            certificationStatus: result.value.certification.effectiveStatus,
          };
        }
      }

      if (input.artifactType === 'jira_work_item') {
        try {
          const issue = await integration.jira.getIssue(requestContext, input.artifactRef);
          return {
            exists: true,
            ...(issue.updatedAt ? { lastModifiedAt: issue.updatedAt } : {}),
            ...(issue.assigneeAccountId ? { ownerId: issue.assigneeAccountId } : {}),
          };
        } catch (error) {
          if (isNotFound(error)) {
            return { exists: false };
          }
          throw error;
        }
      }

      if (input.artifactType === 'confluence_page') {
        try {
          const pageId = extractConfluencePageId(input.artifactRef);
          const page = await integration.confluence.getPage(requestContext, pageId);
          return {
            exists: true,
            lastModifiedAt: page.version.createdAt,
            contentRevision: String(page.version.number),
            ...(page.version.authorId ? { ownerId: page.version.authorId } : {}),
          };
        } catch (error) {
          if (isNotFound(error)) {
            return { exists: false };
          }
          throw error;
        }
      }

      // External links expose no metadata surface; they cannot drift on their own.
      return { exists: true };
    },
  };
}

const MAX_CONFLUENCE_GRAPH_SEEDS = 10;

function mapHierarchyKindToRelationship(kind: JiraHierarchyKind): ArtifactRelationship {
  switch (kind) {
    case 'CHILD':
      return 'implements';
    case 'PARENT':
      return 'specifies';
    case 'BLOCKS':
    case 'BLOCKED_BY':
    case 'LINKED':
    default:
      return 'references';
  }
}

function mapDevTypenameToRelationship(typename: string): ArtifactRelationship {
  if (typename === 'ExternalDesign') {
    return 'specifies';
  }
  return 'implements';
}

function buildJiraIssueAri(cloudId: string | undefined, issueId: string): string {
  return `ari:cloud:jira:${cloudId ?? ''}:issue/${issueId}`;
}

function buildConfluencePageAri(cloudId: string | undefined, pageId: string): string {
  return `ari:cloud:confluence:${cloudId ?? ''}:page/${pageId}`;
}

export function createIntegrationDiscoveryPort(
  integration: Pick<IntegrationAdapter, 'jira' | 'teamworkGraph'>,
  options: { defaultCloudId?: string } = {},
): ChangeDiscoveryPort {
  return {
    async discoverDirectLinks(ctx, params): Promise<DiscoveredCandidate[]> {
      const candidates: DiscoveredCandidate[] = [];

      const [issue, remoteLinks] = await Promise.all([
        integration.jira.getIssue(
          { correlationId: ctx.correlationId, authContext: 'user' },
          params.jiraIssueKey,
        ),
        integration.jira.getRemoteLinks(
          { correlationId: ctx.correlationId, authContext: 'user' },
          params.jiraIssueKey,
        ),
      ]);

      for (const link of issue.links) {
        candidates.push({
          artifactType: 'jira_work_item',
          artifactRef: link.targetIssueKey,
          relationships: [mapRelationLabel(link.relationLabel || link.linkTypeName)],
          source: 'link_scan',
        });
      }

      for (const remote of remoteLinks) {
        const pageId = parseConfluencePageIdFromUrl(remote.url);
        if (pageId) {
          candidates.push({
            artifactType: 'confluence_page',
            artifactRef: pageId,
            relationships: [mapRelationLabel(remote.relationship)],
            source: 'link_scan',
          });
        } else {
          candidates.push({
            artifactType: 'external_link',
            artifactRef: remote.url,
            relationships: [mapRelationLabel(remote.relationship)],
            source: 'link_scan',
          });
        }
      }

      if (params.partId) {
        candidates.push({
          artifactType: 'part_record',
          artifactRef: params.partId,
          relationships: ['specifies'],
          source: 'link_scan',
        });
      }

      return candidates;
    },

    async discoverGraphLinks(ctx, params): Promise<GraphDiscoveryResult> {
      try {
        let reqCtx: { correlationId: string; authContext: 'user' | 'app' } = {
          correlationId: ctx.correlationId,
          authContext: 'user',
        };
        const cloudId = ctx.cloudId ?? options.defaultCloudId;

        let issue;
        try {
          issue = await integration.jira.getIssue(reqCtx, params.jiraIssueKey);
        } catch {
          // Async @forge/events workers lack a user context; fall back to app context.
          reqCtx = { correlationId: ctx.correlationId, authContext: 'app' };
          issue = await integration.jira.getIssue(reqCtx, params.jiraIssueKey);
        }
        const remoteLinks = await integration.jira
          .getRemoteLinks(reqCtx, params.jiraIssueKey)
          .catch(() => []);

        const graphReqCtx = { correlationId: ctx.correlationId, authContext: 'user' as const };
        const issueAri = buildJiraIssueAri(cloudId, issue.id);
        const seedPageIds = Array.from(
          new Set(
            remoteLinks
              .map((remote) => parseConfluencePageIdFromUrl(remote.url))
              .filter((id): id is string => Boolean(id)),
          ),
        ).slice(0, MAX_CONFLUENCE_GRAPH_SEEDS);

        const [issueContext, confluenceContexts] = await Promise.all([
          integration.teamworkGraph.discoverIssueContext(graphReqCtx, { issueAri }),
          Promise.all(
            seedPageIds.map(async (pageId) => ({
              seedPageId: pageId,
              result: await integration.teamworkGraph.discoverConfluencePageContext(graphReqCtx, {
                pageAri: buildConfluencePageAri(cloudId, pageId),
              }),
            })),
          ),
        ]);

        const candidates: DiscoveredCandidate[] = [];
        const checkedAt = new Date().toISOString();
        const missingScopes = new Set<string>(issueContext.coverageGaps.map((g) => g.missingScope));
        const gapReasons: string[] = issueContext.coverageGaps.map((g) => g.reason);

        // 1. Jira hierarchy & issue links discovered via Teamwork Graph.
        for (const item of issueContext.jiraIssues) {
          const ref = item.key ?? item.issueId ?? item.ari;
          if (ref === params.jiraIssueKey) {
            continue;
          }
          candidates.push({
            artifactType: 'jira_work_item',
            artifactRef: ref,
            relationships: [mapHierarchyKindToRelationship(item.kind)],
            source: 'graph_scan',
            ...(item.assigneeAccountId ? { graphOwnerId: item.assigneeAccountId } : {}),
          });
        }

        // 2. Linked Atlassian Goals (authenticated in user TWG context).
        for (const goal of issueContext.goals) {
          const ref = goal.url ?? goal.key ?? goal.ari;
          const title =
            goal.key && goal.name
              ? `Goal (${goal.key}): ${goal.name}`
              : goal.name
                ? `Goal: ${goal.name}`
                : (goal.key ?? goal.ari);
          candidates.push({
            artifactType: 'external_link',
            artifactRef: ref,
            relationships: ['references'],
            source: 'graph_scan',
            ...(goal.ownerAccountId ? { graphOwnerId: goal.ownerAccountId } : {}),
            preclassified: {
              accessStatus: 'available',
              accessStatusCheckedAt: checkedAt,
              accessStatusContext: 'user',
              title,
              ...(goal.ownerAccountId ? { ownerId: goal.ownerAccountId } : {}),
            },
          });
        }

        // 3. Linked PRs, Designs, Deployments, Builds, Branches, Commits, Repositories.
        for (const dev of issueContext.devArtifacts) {
          candidates.push({
            artifactType: 'external_link',
            artifactRef: dev.url ?? dev.ari,
            relationships: [mapDevTypenameToRelationship(dev.typename)],
            source: 'graph_scan',
            ...(dev.ownerAccountId ? { graphOwnerId: dev.ownerAccountId } : {}),
            preclassified: {
              accessStatus: 'available',
              accessStatusCheckedAt: checkedAt,
              accessStatusContext: 'user',
              title: dev.title,
              ...(dev.ownerAccountId ? { ownerId: dev.ownerAccountId } : {}),
            },
          });
        }

        // 4. Multi-hop Confluence pages & true Confluence page owners.
        for (const { seedPageId, result } of confluenceContexts) {
          for (const gap of result.coverageGaps) {
            missingScopes.add(gap.missingScope);
            gapReasons.push(gap.reason);
          }

          const seedOwnerId = result.owners[0]?.accountId;
          if (seedOwnerId) {
            candidates.push({
              artifactType: 'confluence_page',
              artifactRef: seedPageId,
              relationships: ['references'],
              source: 'graph_scan',
              graphOwnerId: seedOwnerId,
            });
          }

          for (const linkedPage of result.linkedPages) {
            if (seedPageIds.includes(linkedPage.pageId)) {
              continue;
            }
            const resolvedOwner = linkedPage.ownerAccountId ?? linkedPage.authorAccountId;
            candidates.push({
              artifactType: 'confluence_page',
              artifactRef: linkedPage.pageId,
              relationships: ['documents'],
              source: 'graph_scan',
              ...(resolvedOwner ? { graphOwnerId: resolvedOwner } : {}),
            });
          }
        }

        const scopeList = Array.from(missingScopes);
        const partial =
          issueContext.status === 'partial' ||
          confluenceContexts.some((c) => c.result.status === 'partial') ||
          scopeList.length > 0;

        return {
          candidates,
          partial,
          missingScopes: scopeList,
          ...(gapReasons[0] ? { errorReason: gapReasons[0] } : {}),
        };
      } catch (err) {
        const safeCode = err instanceof IntegrationError ? err.code : 'UNKNOWN_ERROR';
        const safeMessage =
          err instanceof Error ? err.message : 'Teamwork Graph API unavailable during scan.';
        console.warn(`[TeamworkGraphDiscovery] (${ctx.correlationId}) ${safeCode}: ${safeMessage}`);
        // NFR: Teamwork Graph failure must degrade to Partial rather than failing direct-link discovery.
        return {
          candidates: [],
          partial: true,
          missingScopes: ['teamwork_graph_unavailable'],
          errorReason: safeMessage,
        };
      }
    },
  };
}

export function createIntegrationReadabilityPort(
  integration: Pick<IntegrationAdapter, 'readability'>,
): ReadabilityProbePort {
  return {
    async probe(input) {
      const result = await integration.readability.probe({
        artifactType: input.artifactType,
        artifactRef: input.artifactRef,
        relationships: input.relationships,
        source: input.source,
        correlationId: input.correlationId,
        includeContent: false,
      });

      const sanitized = redactNonAvailableArtifact(result);
      return {
        accessStatus: sanitized.accessStatus,
        accessStatusCheckedAt: sanitized.accessStatusCheckedAt,
        accessStatusSource: sanitized.accessStatusSource,
        accessStatusContext: sanitized.accessStatusContext,
        ...(sanitized.accessStatus === 'available' && sanitized.title
          ? { title: sanitized.title }
          : {}),
        ...(sanitized.accessStatus === 'available' && sanitized.ownerAccountId
          ? { ownerId: sanitized.ownerAccountId }
          : {}),
      };
    },
  };
}

export function createSqlConfigRulePort(db: SqlDatabase): ConfigRulePort {
  return {
    async getRules(cloudId: string): Promise<ConfigRuleSnapshot | null> {
      const res = await db.query<{ project_ids: string; change_issue_type_id: string }>(
        'SELECT project_ids, change_issue_type_id FROM app_config WHERE cloud_id = ? LIMIT 1',
        [cloudId],
      );
      const row = res.rows[0];
      if (!row) {
        return null;
      }

      const parsedProjects = JSON.parse(row.project_ids) as unknown;
      return {
        projectIds: Array.isArray(parsedProjects)
          ? parsedProjects.filter((id): id is string => typeof id === 'string')
          : [],
        changeIssueTypeId: row.change_issue_type_id,
      };
    },
  };
}
