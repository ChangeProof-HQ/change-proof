import type {
  RawJiraIssue,
  RawJiraIssueLink,
  RawJiraIssueType,
  RawJiraMetadataProbe,
  RawJiraProject,
  RawJiraRemoteLink,
} from './schemas';

/**
 * Domain models mapped from validated Jira Cloud REST v3 payloads.
 */

export interface JiraProject {
  id: string;
  key: string;
  name: string;
  projectType: string;
}

export interface JiraIssueType {
  id: string;
  name: string;
  isSubtask: boolean;
}

export interface JiraIssueLink {
  id: string;
  direction: 'inward' | 'outward';
  linkTypeName: string;
  relationLabel: string;
  targetIssueId: string;
  targetIssueKey: string;
  targetTitle?: string;
  targetIssueType?: string;
  targetStatus?: string;
}

export interface JiraIssue {
  id: string;
  key: string;
  title: string;
  description?: string;
  issueTypeId: string;
  issueTypeName: string;
  projectId: string;
  projectKey: string;
  statusName?: string;
  assigneeAccountId?: string;
  updatedAt?: string;
  links: JiraIssueLink[];
}

export interface JiraMetadataProbe {
  id: string;
  key: string;
}

export interface JiraRemoteLink {
  id: string;
  globalId?: string;
  relationship: string;
  url: string;
  title?: string;
}

export function mapJiraProject(raw: RawJiraProject): JiraProject {
  return {
    id: raw.id,
    key: raw.key,
    name: raw.name,
    projectType: raw.projectTypeKey ?? 'software',
  };
}

export function mapJiraIssueType(raw: RawJiraIssueType): JiraIssueType {
  return {
    id: raw.id,
    name: raw.name,
    isSubtask: raw.subtask ?? false,
  };
}

export function mapJiraIssueLink(raw: RawJiraIssueLink): JiraIssueLink | null {
  if (raw.outwardIssue) {
    return {
      id: raw.id,
      direction: 'outward',
      linkTypeName: raw.type.name,
      relationLabel: raw.type.outward,
      targetIssueId: raw.outwardIssue.id,
      targetIssueKey: raw.outwardIssue.key,
      ...(raw.outwardIssue.fields?.summary ? { targetTitle: raw.outwardIssue.fields.summary } : {}),
      ...(raw.outwardIssue.fields?.issuetype?.name
        ? { targetIssueType: raw.outwardIssue.fields.issuetype.name }
        : {}),
      ...(raw.outwardIssue.fields?.status?.name
        ? { targetStatus: raw.outwardIssue.fields.status.name }
        : {}),
    };
  }

  if (raw.inwardIssue) {
    return {
      id: raw.id,
      direction: 'inward',
      linkTypeName: raw.type.name,
      relationLabel: raw.type.inward,
      targetIssueId: raw.inwardIssue.id,
      targetIssueKey: raw.inwardIssue.key,
      ...(raw.inwardIssue.fields?.summary ? { targetTitle: raw.inwardIssue.fields.summary } : {}),
      ...(raw.inwardIssue.fields?.issuetype?.name
        ? { targetIssueType: raw.inwardIssue.fields.issuetype.name }
        : {}),
      ...(raw.inwardIssue.fields?.status?.name
        ? { targetStatus: raw.inwardIssue.fields.status.name }
        : {}),
    };
  }

  return null;
}

function collectAdfText(node: unknown, chunks: string[]): void {
  if (!node || typeof node !== 'object') {
    return;
  }
  const record = node as {
    type?: unknown;
    text?: unknown;
    attrs?: { text?: unknown; url?: unknown };
    content?: unknown;
  };
  if (typeof record.text === 'string') {
    chunks.push(record.text);
  } else if (record.type === 'hardBreak') {
    chunks.push('\n');
  } else if (record.type === 'mention' && typeof record.attrs?.text === 'string') {
    chunks.push(record.attrs.text);
  } else if (record.type === 'inlineCard' && typeof record.attrs?.url === 'string') {
    chunks.push(record.attrs.url);
  }

  if (Array.isArray(record.content)) {
    for (const child of record.content) {
      collectAdfText(child, chunks);
    }
  }

  if (
    record.type === 'paragraph' ||
    record.type === 'heading' ||
    record.type === 'listItem' ||
    record.type === 'blockquote' ||
    record.type === 'codeBlock'
  ) {
    chunks.push('\n');
  }
}

export function extractJiraDescriptionText(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const chunks: string[] = [];
  collectAdfText(raw, chunks);
  const text = chunks
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > 0 ? text : undefined;
}

export function mapJiraIssue(raw: RawJiraIssue): JiraIssue {
  const links = (raw.fields.issuelinks ?? [])
    .map(mapJiraIssueLink)
    .filter((link): link is JiraIssueLink => link !== null);
  const description = extractJiraDescriptionText(raw.fields.description);

  return {
    id: raw.id,
    key: raw.key,
    title: raw.fields.summary,
    ...(description ? { description } : {}),
    issueTypeId: raw.fields.issuetype.id,
    issueTypeName: raw.fields.issuetype.name,
    projectId: raw.fields.project.id,
    projectKey: raw.fields.project.key,
    ...(raw.fields.status?.name ? { statusName: raw.fields.status.name } : {}),
    ...(raw.fields.assignee?.accountId ? { assigneeAccountId: raw.fields.assignee.accountId } : {}),
    ...(raw.fields.updated ? { updatedAt: raw.fields.updated } : {}),
    links,
  };
}

export function mapJiraMetadataProbe(raw: RawJiraMetadataProbe): JiraMetadataProbe {
  return {
    id: raw.id,
    key: raw.key,
  };
}

export function mapJiraRemoteLink(raw: RawJiraRemoteLink): JiraRemoteLink {
  return {
    id: String(raw.id),
    ...(raw.globalId ? { globalId: raw.globalId } : {}),
    relationship: raw.relationship ?? 'references',
    url: raw.object.url,
    ...(raw.object.title ? { title: raw.object.title } : {}),
  };
}
