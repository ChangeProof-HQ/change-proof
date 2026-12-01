import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CoverageBar } from './CoverageBar';

describe('CoverageBar (screens.md, NFR-031)', () => {
  it('renders progressbar with value, threshold label, and threshold marker', () => {
    const { container } = render(<CoverageBar value={85} threshold={80} />);

    const bar = screen.getByRole('progressbar', { name: 'Coverage' });
    expect(bar).toHaveAttribute('aria-valuenow', '85');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(screen.getByText('85% covered')).toBeInTheDocument();
    expect(screen.getByText('Threshold 80%')).toBeInTheDocument();

    const fill = container.querySelector('.cp-coverage-fill');
    expect(fill).not.toHaveClass('cp-coverage-fill--below');
    expect(fill?.parentElement).toHaveStyle({ '--coverage-value': '85%' });

    const marker = container.querySelector('.cp-coverage-threshold-marker');
    expect(marker?.parentElement).toHaveStyle({ '--coverage-threshold': '80%' });
  });

  it('marks fill as below threshold when value is less than threshold', () => {
    const { container } = render(<CoverageBar value={60} threshold={80} />);
    const fill = container.querySelector('.cp-coverage-fill');
    expect(fill).toHaveClass('cp-coverage-fill--below');
  });

  it('clamps out-of-range percentages to 0..100', () => {
    render(<CoverageBar value={120} threshold={-10} />);
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('100% covered')).toBeInTheDocument();
    expect(screen.getByText('Threshold 0%')).toBeInTheDocument();
  });
});
