import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DataTableToolbar } from './DataTableToolbar';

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
        filterOptions={[
          { value: 'all', label: 'All statuses' },
          { value: 'affected', label: 'Affected' },
        ]}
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

    const filterSelect = screen.getByLabelText('Filter by status');
    await user.selectOptions(filterSelect, 'affected');
    expect(onFilterChange).toHaveBeenCalledWith('affected');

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
});
