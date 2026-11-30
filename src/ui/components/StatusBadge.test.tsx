import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge, type StatusBadgeVariant } from './StatusBadge';

const ALL_VARIANTS: StatusBadgeVariant[] = [
  'affected',
  'not-affected',
  'unknown',
  'deferred',
  'complete',
  'incomplete',
  'stale',
  'restricted',
  'missing',
  'unavailable',
  'unverified',
  'access-unknown',
];

describe('StatusBadge (screens.md, NFR-031)', () => {
  it.each(ALL_VARIANTS)('renders %s variant with semantic icon and text label', (variant) => {
    const { container } = render(<StatusBadge status={variant} />);
    const badge = container.querySelector(`.cp-status-badge--${variant}`);
    expect(badge).toBeInTheDocument();

    const icon = badge?.querySelector('img[aria-hidden="true"]');
    expect(icon).toBeInTheDocument();
    expect(badge?.textContent?.trim().length).toBeGreaterThan(0);
  });

  it('supports a custom label override', () => {
    render(<StatusBadge status="restricted" label="Restricted artifact" />);
    expect(screen.getByText('Restricted artifact')).toBeInTheDocument();
  });
});
