import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../../App';

describe('ImpactWorkspace & routing (FEAT-001)', () => {
  it('renders AppShell and empty-workbench state at /', () => {
    render(<App initialEntries={['/']} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Impact Workspace' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'No engineering changes in scope' }),
    ).toBeInTheDocument();

    const illustration = screen.getByAltText(/clean workbench with a single unlinked tag/i);
    expect(illustration).toBeInTheDocument();
  });

  it('renders Not Found page for unrecognized paths', () => {
    render(<App initialEntries={['/does-not-exist']} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to Workspace' })).toHaveAttribute('href', '/');
  });
});
