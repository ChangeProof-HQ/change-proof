/**
 * Resolves an artifact reference to a Jira or Confluence URL for the current site.
 *
 * Returns `null` for restricted or missing artifacts so no reference text can leak, and for
 * references the product does not link (FEAT-002, NFR-034).
 */
export function resolveArtifactHref(
  artifactType: string,
  artifactRef?: string | null,
  accessStatus?: string,
  siteUrl?: string | null,
): string | null {
  if (!artifactRef || !artifactRef.trim()) {
    return null;
  }
  if (accessStatus === 'restricted' || accessStatus === 'missing') {
    return null;
  }

  const trimmed = artifactRef.trim();
  const baseUrl = siteUrl ? siteUrl.replace(/\/+$/, '') : '';

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (
    artifactType === 'confluence_page' ||
    (/^\d+$/.test(trimmed) && artifactType !== 'external_link')
  ) {
    if (/^\d+$/.test(trimmed)) {
      return `${baseUrl}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(trimmed)}`;
    }
    const queryMatch = /[?&]pageId=(\d+)/i.exec(trimmed);
    if (queryMatch?.[1]) {
      return `${baseUrl}/wiki/pages/viewpage.action?pageId=${queryMatch[1]}`;
    }
    return `${baseUrl}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(trimmed)}`;
  }

  if (
    artifactType === 'part_record' ||
    artifactType === 'supplier_record' ||
    artifactType === 'certification_record'
  ) {
    return null;
  }

  if (artifactType === 'jira_work_item' || /^[A-Z][A-Z0-9]+-\d+$/i.test(trimmed)) {
    return `${baseUrl}/browse/${encodeURIComponent(trimmed.toUpperCase())}`;
  }

  if (artifactType === 'external_link') {
    return `https://${trimmed}`;
  }

  return null;
}
