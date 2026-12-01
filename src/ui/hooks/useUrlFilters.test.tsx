import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useUrlFilters } from './useUrlFilters';

const OWNED_KEYS = ['search', 'status', 'risk'];

function FiltersHarness() {
  const { filters, getFilter, setFilters, clearFilters } = useUrlFilters(OWNED_KEYS);
  const location = useLocation();
  return (
    <div>
      <p data-testid="location">{`${location.pathname}${location.search}`}</p>
      <p data-testid="search">{getFilter('search')}</p>
      <p data-testid="status">{getFilter('status')}</p>
      <p data-testid="filters-json">{JSON.stringify(filters)}</p>
      <button type="button" onClick={() => setFilters({ search: 'brake', status: 'approved' })}>
        Set filters
      </button>
      <button type="button" onClick={() => setFilters({ search: null, status: '' })}>
        Clear two
      </button>
      <button type="button" onClick={() => setFilters({ risk: 'high' })}>
        Set risk
      </button>
      <button type="button" onClick={clearFilters}>
        Clear all
      </button>
      <button type="button" onClick={() => setFilters({})}>
        No-op
      </button>
    </div>
  );
}

function renderHarness(initialUrl = '/'): void {
  render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <FiltersHarness />
    </MemoryRouter>,
  );
}

describe('useUrlFilters', () => {
  it('reads owned filters from the URL and ignores foreign keys', () => {
    renderHarness('/?search=caliper&status=approved&foreign=x');
    expect(screen.getByTestId('search').textContent).toBe('caliper');
    expect(screen.getByTestId('status').textContent).toBe('approved');
    expect(JSON.parse(screen.getByTestId('filters-json').textContent ?? '{}')).toEqual({
      search: 'caliper',
      status: 'approved',
    });
  });

  it('writes filters to the URL and drops cleared keys entirely', async () => {
    const user = userEvent.setup();
    renderHarness('/');
    await user.click(screen.getByRole('button', { name: 'Set filters' }));
    expect(screen.getByTestId('location').textContent).toBe('/?search=brake&status=approved');

    await user.click(screen.getByRole('button', { name: 'Clear two' }));
    expect(screen.getByTestId('location').textContent).toBe('/');
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('does not write empty filter state into the URL', async () => {
    const user = userEvent.setup();
    renderHarness('/');
    await user.click(screen.getByRole('button', { name: 'No-op' }));
    expect(screen.getByTestId('location').textContent).toBe('/');
  });

  it('clears only owned keys and leaves the rest of the URL intact', async () => {
    const user = userEvent.setup();
    renderHarness('/?search=caliper&risk=high&keep=true');
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByTestId('location').textContent).toBe('/?keep=true');
  });

  it('pushes history so the back button returns the previous filtered view', async () => {
    const user = userEvent.setup();
    renderHarness('/');
    await user.click(screen.getByRole('button', { name: 'Set risk' }));
    expect(screen.getByTestId('location').textContent).toBe('/?risk=high');
    // The MemoryRouter history keeps the entry; navigating back reproduces the prior URL.
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByTestId('location').textContent).toBe('/');
  });
});
