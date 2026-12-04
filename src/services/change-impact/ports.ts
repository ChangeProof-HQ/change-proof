import {
  INTEGRATION_ERROR_CODES,
  IntegrationError,
  extractConfluencePageId,
  redactNonAvailableArtifact,
  type IntegrationAdapter,
} from '../../integrations';
import type { RegistryService } from '../registry';
import type {
  ArtifactRelationship,
  ArtifactType,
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
  return (
    error instanceof IntegrationError && error.code === INTEGRATION_ERROR_CODES.NOT_FOUND
  );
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

function mapGraphObjectType(objectType: string): ArtifactType {
  const normalized = objectType.trim().toLowerCase();
  if (normalized.includes('jira') || normalized.includes('issue')) {
    return 'jira_work_item';
  }
  if (normalized.includes('confluence') || normalized.includes('page')) {
    return 'confluence_page';
  }
  return 'external_link';
}

function extractRefFromAri(ari: string, artifactType: ArtifactType): string {
  const parts = ari.split('/');
  const last = parts[parts.length - 1];
  if ((artifactType === 'jira_work_item' || artifactType === 'confluence_page') && last) {
    return last;
  }
  return ari;
}

export function createIntegrationDiscoveryPort(
  integration: Pick<IntegrationAdapter, 'jira' | 'teamworkGraph'>,
  options: { graphRootAriPrefix?: string; graphObjectTypes?: string[] } = {},
): ChangeDiscoveryPort {
  const graphRootAriPrefix = options.graphRootAriPrefix ?? 'ari:cloud:jira::issue/';
  const graphObjectTypes = options.graphObjectTypes ?? ['jira:issue', 'confluence:page'];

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
        const graphResult = await integration.teamworkGraph.queryRelationships(
          { correlationId: ctx.correlationId, authContext: 'user' },
          {
            rootAri: `${graphRootAriPrefix}${params.jiraIssueKey}`,
            objectTypes: graphObjectTypes,
          },
        );

        const candidates: DiscoveredCandidate[] = graphResult.relationships.map((rel) => {
          const artifactType = mapGraphObjectType(rel.targetType);
          return {
            artifactType,
            artifactRef: extractRefFromAri(rel.targetAri, artifactType),
            relationships: [mapRelationLabel(rel.relationshipType)],
            source: 'graph_scan',
          };
        });

        const missingScopes = graphResult.coverageGaps.map((g) => g.missingScope);
        return {
          candidates,
          partial: graphResult.status === 'partial' || missingScopes.length > 0,
          missingScopes,
          ...(graphResult.coverageGaps[0]?.reason
            ? { errorReason: graphResult.coverageGaps[0].reason }
            : {}),
        };
      } catch {
        // NFR: Teamwork Graph failure must degrade to Partial rather than failing direct-link discovery.
        return {
          candidates: [],
          partial: true,
          missingScopes: ['teamwork_graph_unavailable'],
          errorReason: 'Teamwork Graph API unavailable during scan.',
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
