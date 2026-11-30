import './CoverageBar.css';

export interface CoverageBarProps {
  /** Coverage percentage between 0 and 100. */
  value: number;
  /** Required coverage threshold percentage between 0 and 100. */
  threshold: number;
  /** Optional accessible label for the progressbar. */
  ariaLabel?: string;
  className?: string;
}

function clampPercentage(raw: number): number {
  if (!Number.isFinite(raw)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(raw * 10) / 10));
}

/**
 * Coverage bar displaying the covered share, required threshold marker, and percentage label (NFR-031).
 */
export function CoverageBar({
  value,
  threshold,
  ariaLabel = 'Coverage',
  className,
}: CoverageBarProps) {
  const clampedValue = clampPercentage(value);
  const clampedThreshold = clampPercentage(threshold);
  const isBelowThreshold = clampedValue < clampedThreshold;
  const classes = ['cp-coverage-bar', className].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <div className="cp-coverage-bar-header">
        <span className="cp-coverage-label">{clampedValue}% covered</span>
        <span className="cp-coverage-threshold-text">Threshold {clampedThreshold}%</span>
      </div>
      <div
        className="cp-coverage-track"
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampedValue}
        aria-valuetext={`${clampedValue}% covered, required threshold ${clampedThreshold}%`}
      >
        <div
          className={
            isBelowThreshold ? 'cp-coverage-fill cp-coverage-fill--below' : 'cp-coverage-fill'
          }
          style={{ width: `${clampedValue}%` }}
        />
        <div
          className="cp-coverage-threshold-marker"
          style={{ left: `${clampedThreshold}%` }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
