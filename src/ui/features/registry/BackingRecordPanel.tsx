import { useId } from 'react';
import type { Backing, BackingReference } from '../../api/schemas';
import { StatusBadge } from '../../components/StatusBadge';
import { SemanticIcon } from '../../components/icons';
import { resolveArtifactHref } from '../../lib/artifact-href';
import {
  backingReachabilityBadge,
  backingReachabilityLabel,
  backingTargetLabel,
} from './registry-model';

export interface BackingRecordPanelProps {
  backing: Backing;
  /** Site URL used to link an available backing item; without it the reference is text. */
  siteUrl?: string | null;
  /** Opens the attach/replace modal; omitted on read-only detail drawers. */
  onAttach?: () => void;
}

function referenceHref(reference: BackingReference, siteUrl?: string | null): string | null {
  if (reference.reachability !== 'available' || !siteUrl) {
    return null;
  }
  return resolveArtifactHref(
    reference.target === 'jira' ? 'jira_work_item' : 'confluence_page',
    reference.reference,
    reference.reachability,
    siteUrl,
  );
}

function referenceGuidance(reference: BackingReference): string | null {
  switch (reference.reachability) {
    case 'missing':
      return 'This backing item was deleted. The record and its part-supplier links are intact; restore it or attach a replacement.';
    case 'restricted':
      return 'You do not have access to read this item. The record and its links stay usable.';
    case 'unknown':
      return 'Reachability has not been checked. The record stays usable either way.';
    case 'available':
    default:
      return null;
  }
}

/**
 * Backing record panel shared by the part and supplier detail drawers (FEAT-009,
 * 04-registry.md). Renders the no-backing, missing, restricted, and available states;
 * a missing or restricted item never hides the record or its links.
 */
export function BackingRecordPanel({ backing, siteUrl, onAttach }: BackingRecordPanelProps) {
  const headingId = useId();
  const references = backing.references;
  const hasReferences = references.length > 0;

  return (
    <section className="cp-registry-detail-section" aria-labelledby={headingId}>
      <div className="cp-registry-section-heading-row">
        <h3 id={headingId} className="cp-registry-section-heading">
          Backing record
        </h3>
        {onAttach ? (
          <button type="button" className="cp-btn cp-btn-secondary" onClick={onAttach}>
            {hasReferences ? 'Replace backing' : 'Attach backing'}
          </button>
        ) : null}
      </div>

      {hasReferences ? (
        <ul className="cp-registry-link-list">
          {references.map((reference) => {
            const href = referenceHref(reference, siteUrl);
            const guidance = referenceGuidance(reference);
            return (
              <li
                key={`${reference.target}:${reference.reference}`}
                className="cp-registry-backing-row"
              >
                <div className="cp-registry-backing-main">
                  <p className="cp-registry-backing-meta">
                    <span className="cp-registry-backing-target">
                      {backingTargetLabel(reference.target)}
                    </span>
                    {href ? (
                      <a
                        className="cp-registry-external-link cp-registry-mono"
                        href={href}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        {reference.reference}
                        <SemanticIcon name="external-link" size="sm" />
                      </a>
                    ) : (
                      <span className="cp-registry-mono">{reference.reference}</span>
                    )}
                  </p>
                  {guidance ? <p className="cp-registry-backing-copy">{guidance}</p> : null}
                </div>
                <StatusBadge
                  status={backingReachabilityBadge(reference.reachability)}
                  label={backingReachabilityLabel(reference.reachability)}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="cp-registry-missing">
          <StatusBadge status="unknown" label="No backing" />
          <p className="cp-registry-detail-copy">
            This record has no Jira issue or Confluence page. It stays valid without one; attach a
            backing record when its documentation exists.
          </p>
        </div>
      )}
    </section>
  );
}
