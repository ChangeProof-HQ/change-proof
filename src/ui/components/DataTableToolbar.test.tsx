import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DataTableToolbar } from './DataTableToolbar';

const FILTER_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'affected', label: 'Affected' },
] as const;

describe('DataTableToolbar (screens.md, NFR-031)', () => {
  it('calls onSearchChange, onFilterChange, and onExport', async () => {
    const user = userEvent.setup();
    const onSearchChange = vi.fn();
    const onFilterChange = vi.fn();
    const onExport = vi.fn();

    render(
      <DataTableToolbar
        searchValue=""
        onSearchChange={onSearchChange}
        searchLabel="Search artifacts"
        filterOptions={FILTER_OPTIONS}
        activeFilter="all"
        onFilterChange={onFilterChange}
        filterLabel="Filter by status"
        onExport={onExport}
        exportLabel="Export CSV"
        resultCountText="12 items"
      />,
    );

    const searchInput = screen.getByLabelText('Search artifacts');
    await user.type(searchInput, 'brake');
    expect(onSearchChange).toHaveBeenCalled();

    const filterTrigger = screen.getByRole('button', { name: 'Filter by status' });
    await user.click(filterTrigger);
    await user.click(screen.getByRole('menuitemradio', { name: 'Affected' }));
    expect(onFilterChange).toHaveBeenCalledWith('affected');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    const exportBtn = screen.getByRole('button', { name: 'Export CSV' });
    await user.click(exportBtn);
    expect(onExport).toHaveBeenCalledTimes(1);

    expect(screen.getByText('12 items')).toBeInTheDocument();
  });

  it('disables export button when exportDisabled is true', () => {
    render(
      <DataTableToolbar
        searchValue=""
        onSearchChange={() => {}}
        onExport={() => {}}
        exportDisabled
      />,
    );

    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('marks the active option and shows it as the trigger value', () => {
    render(
      <DataTableToolbar
        searchValue=""
        onSearchChange={() => {}}
        filterOptions={FILTER_OPTIONS}
        activeFilter="affected"
        onFilterChange={() => {}}
        filterLabel="Filter by status"
      />,
    );

    expect(screen.getByRole('button', { name: 'Filter by status' })).toHaveTextContent('Affected');
    expect(screen.getByRole('button', { name: 'Filter by status' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('supports the declared menu keyboard model: ArrowDown moves, Enter selects, Escape closes and restores the trigger', async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();

    render(
      <DataTableToolbar
        searchValue=""
        onSearchChange={() => {}}
        filterOptions={FILTER_OPTIONS}
        activeFilter="all"
        onFilterChange={onFilterChange}
        filterLabel="Filter by status"
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Filter by status' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');

    const menu = screen.getByRole('menu', { name: 'Filter by status' });
    expect(menu).toBeInTheDocument();

    // Opening with ArrowDown focuses the active option ("All statuses").
    const activeOption = screen.getByRole('menuitemradio', { name: 'All statuses' });
    expect(activeOption).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'Affected' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onFilterChange).toHaveBeenCalledWith('affected');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes the menu on Escape without changing the filter and restores focus', async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();

    render(
      <DataTableToolbar
        searchValue=""
        onSearchChange={() => {}}
        filterOptions={FILTER_OPTIONS}
        activeFilter="all"
        onFilterChange={onFilterChange}
        filterLabel="Filter by status"
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Filter by status' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onFilterChange).not.toHaveBeenCalled();
  });

  it('omits the filter menu when no filter options are declared', () => {
    render(<DataTableToolbar searchValue="" onSearchChange={() => {}} onExport={() => {}} />);

    expect(screen.queryByRole('button', { name: 'Filter' })).not.toBeInTheDocument();
  });
});
