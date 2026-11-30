import type {
  RawConfluenceChildPage,
  RawConfluenceLabel,
  RawConfluenceMetadataProbe,
  RawConfluencePage,
} from './schemas';

/**
 * Domain models mapped from validated Confluence Cloud REST v2 payloads.
 */

export interface ConfluenceVersionMetadata {
  number: number;
  createdAt: string;
  message?: string;
  authorId?: string;
}

export interface ConfluencePage {
  id: string;
  status: string;
  title: string;
  spaceId: string;
  parentId?: string;
  version: ConfluenceVersionMetadata;
  bodyStorage?: string;
  webUrlPath?: string;
}

export interface ConfluenceChildPage {
  id: string;
  status: string;
  title: string;
  spaceId?: string;
}

export interface ConfluenceLabel {
  id: string;
  name: string;
  prefix: string;
}

export interface ConfluenceMetadataProbe {
  id: string;
  status: string;
  spaceId?: string;
  versionNumber?: number;
  versionCreatedAt?: string;
}

export function mapConfluencePage(raw: RawConfluencePage): ConfluencePage {
  return {
    id: raw.id,
    status: raw.status,
    title: raw.title,
    spaceId: raw.spaceId,
    ...(raw.parentId ? { parentId: raw.parentId } : {}),
    version: {
      number: raw.version.number,
      createdAt: raw.version.createdAt,
      ...(raw.version.message ? { message: raw.version.message } : {}),
      ...(raw.version.authorId ? { authorId: raw.version.authorId } : {}),
    },
    ...(raw.body?.storage?.value !== undefined ? { bodyStorage: raw.body.storage.value } : {}),
    ...(raw._links?.webui ? { webUrlPath: raw._links.webui } : {}),
  };
}

export function mapConfluenceChildPage(raw: RawConfluenceChildPage): ConfluenceChildPage {
  return {
    id: raw.id,
    status: raw.status,
    title: raw.title,
    ...(raw.spaceId ? { spaceId: raw.spaceId } : {}),
  };
}

export function mapConfluenceLabel(raw: RawConfluenceLabel): ConfluenceLabel {
  return {
    id: raw.id,
    name: raw.name,
    prefix: raw.prefix ?? 'global',
  };
}

export function mapConfluenceMetadataProbe(
  raw: RawConfluenceMetadataProbe,
): ConfluenceMetadataProbe {
  return {
    id: raw.id,
    status: raw.status,
    ...(raw.spaceId ? { spaceId: raw.spaceId } : {}),
    ...(raw.version?.number !== undefined ? { versionNumber: raw.version.number } : {}),
    ...(raw.version?.createdAt ? { versionCreatedAt: raw.version.createdAt } : {}),
  };
}
