import impactIconUrl from '../../../.assets/icons/impact.svg';
import dispositionIconUrl from '../../../.assets/icons/disposition.svg';
import coverageIconUrl from '../../../.assets/icons/coverage.svg';
import gapIconUrl from '../../../.assets/icons/gap.svg';

export type SemanticIconName = 'impact' | 'disposition' | 'coverage' | 'gap';

const ICON_URLS: Record<SemanticIconName, string> = {
  impact: impactIconUrl,
  disposition: dispositionIconUrl,
  coverage: coverageIconUrl,
  gap: gapIconUrl,
};

export interface SemanticIconProps {
  name: SemanticIconName;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Renders a semantic ChangeProof icon from .assets/icons/ using token-defined sizing.
 */
export function SemanticIcon({ name, size = 'sm', className }: SemanticIconProps) {
  const dimension = size === 'md' ? 'var(--icon-md)' : 'var(--icon-sm)';
  return (
    <img
      src={ICON_URLS[name]}
      alt=""
      aria-hidden="true"
      className={className}
      style={{ width: dimension, height: dimension, display: 'inline-block', flexShrink: 0 }}
    />
  );
}
