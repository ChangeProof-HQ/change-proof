import { SemanticIcon, type SemanticIconName } from './icons';
import './StatusBadge.css';

export type StatusBadgeVariant =
  | 'affected'
  | 'not-affected'
  | 'unknown'
  | 'deferred'
  | 'complete'
  | 'incomplete'
  | 'stale'
  | 'restricted'
  | 'missing'
  | 'unavailable'
  | 'unverified'
  | 'access-unknown';

interface StatusConfig {
  label: string;
  icon: SemanticIconName;
}

const STATUS_CONFIG: Record<StatusBadgeVariant, StatusConfig> = {
  affected: { label: 'Affected', icon: 'impact' },
  'not-affected': { label: 'Not affected', icon: 'disposition' },
  unknown: { label: 'Unknown', icon: 'disposition' },
  deferred: { label: 'Deferred', icon: 'disposition' },
  complete: { label: 'Complete', icon: 'coverage' },
  incomplete: { label: 'Incomplete', icon: 'gap' },
  stale: { label: 'Stale', icon: 'gap' },
  restricted: { label: 'Restricted', icon: 'gap' },
  missing: { label: 'Missing', icon: 'gap' },
  unavailable: { label: 'Unavailable', icon: 'gap' },
  unverified: { label: 'Unverified', icon: 'gap' },
  'access-unknown': { label: 'Access unknown', icon: 'gap' },
};

export interface StatusBadgeProps {
  status: StatusBadgeVariant;
  label?: string;
  className?: string;
}

/**
 * Semantic status badge combining tone, label, and icon (NFR-031; never color alone).
 */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const config = STATUS_CONFIG[status];
  const displayLabel = label ?? config.label;
  const classes = ['cp-status-badge', `cp-status-badge--${status}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes}>
      <SemanticIcon name={config.icon} size="sm" />
      <span>{displayLabel}</span>
    </span>
  );
}
