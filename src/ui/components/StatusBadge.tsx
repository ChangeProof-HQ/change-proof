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
  affected: { label: 'Affected', icon: 'warning' },
  'not-affected': { label: 'Not affected', icon: 'disposition' },
  unknown: { label: 'Unknown', icon: 'question' },
  deferred: { label: 'Deferred', icon: 'clock' },
  complete: { label: 'Complete', icon: 'disposition' },
  incomplete: { label: 'Incomplete', icon: 'warning' },
  stale: { label: 'Stale', icon: 'clock' },
  restricted: { label: 'Restricted', icon: 'lock' },
  missing: { label: 'Missing', icon: 'cross-circle' },
  unavailable: { label: 'Unavailable', icon: 'warning' },
  unverified: { label: 'Unverified', icon: 'question' },
  'access-unknown': { label: 'Access unknown', icon: 'question' },
};

export interface StatusBadgeProps {
  status: StatusBadgeVariant;
  label?: string;
  icon?: SemanticIconName;
  showIcon?: boolean;
  className?: string;
}

/**
 * Semantic status badge combining tone, label, and icon (NFR-031; never color alone).
 */
export function StatusBadge({ status, label, icon, showIcon = true, className }: StatusBadgeProps) {
  const config = STATUS_CONFIG[status];
  const displayLabel = label ?? config.label;
  const resolvedIcon = icon ?? config.icon;
  const classes = ['cp-status-badge', `cp-status-badge--${status}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes}>
      {showIcon ? <SemanticIcon name={resolvedIcon} size="sm" /> : null}
      <span>{displayLabel}</span>
    </span>
  );
}
