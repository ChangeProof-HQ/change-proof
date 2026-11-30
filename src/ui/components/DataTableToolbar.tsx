import { useId, type ReactNode } from 'react';
import './DataTableToolbar.css';

export interface DataTableFilterOption {
  value: string;
  label: string;
}

export interface DataTableToolbarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  filterOptions?: readonly DataTableFilterOption[];
  activeFilter?: string;
  onFilterChange?: (value: string) => void;
  filterLabel?: string;
  onExport?: () => void;
  exportLabel?: string;
  exportDisabled?: boolean;
  resultCountText?: string;
  extraControls?: ReactNode;
  className?: string;
}

/**
 * Shared data table toolbar with search input, filter menu, and export action (NFR-031).
 */
export function DataTableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search…',
  searchLabel = 'Search table',
  filterOptions,
  activeFilter = '',
  onFilterChange,
  filterLabel = 'Filter',
  onExport,
  exportLabel = 'Export',
  exportDisabled = false,
  resultCountText,
  extraControls,
  className,
}: DataTableToolbarProps) {
  const searchId = useId();
  const filterId = useId();
  const classes = ['cp-toolbar', className].filter(Boolean).join(' ');

  return (
    <div className={classes} role="region" aria-label="Table controls">
      <div className="cp-toolbar-controls">
        <div className="cp-toolbar-search-wrap">
          <label htmlFor={searchId} className="cp-sr-only">
            {searchLabel}
          </label>
          <input
            id={searchId}
            type="search"
            className="cp-toolbar-input"
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
          />
        </div>

        {filterOptions && filterOptions.length > 0 && onFilterChange ? (
          <div>
            <label htmlFor={filterId} className="cp-sr-only">
              {filterLabel}
            </label>
            <select
              id={filterId}
              className="cp-toolbar-select"
              value={activeFilter}
              onChange={(event) => onFilterChange(event.target.value)}
              aria-label={filterLabel}
            >
              {filterOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {extraControls}
      </div>

      <div className="cp-toolbar-actions">
        {resultCountText ? (
          <span className="cp-toolbar-count" aria-live="polite">
            {resultCountText}
          </span>
        ) : null}
        {onExport ? (
          <button
            type="button"
            className="cp-btn cp-btn-secondary"
            onClick={onExport}
            disabled={exportDisabled}
          >
            {exportLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
