import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { SemanticIcon } from './icons';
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
  extraActions?: ReactNode;
  className?: string;
}

interface ToolbarActionsProps {
  resultCountText?: string;
  onExport?: () => void;
  exportLabel?: string;
  exportDisabled?: boolean;
  extraActions?: ReactNode;
}

function ToolbarActions({
  resultCountText,
  onExport,
  exportLabel = 'Export',
  exportDisabled = false,
  extraActions,
}: ToolbarActionsProps) {
  return (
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
      {extraActions}
    </div>
  );
}

/**
 * Shared data table toolbar with search input, filter menu, and export action (NFR-031).
 *
 * The filter is a dropdown menu (screens.md Component Library), not a bare select: a menu button
 * opening `menuitemradio` options with full keyboard support — ArrowDown/ArrowUp move the focus,
 * Enter/Space select, Escape closes and restores the trigger, and focus returns to the trigger
 * after selection.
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
  extraActions,
  className,
}: DataTableToolbarProps) {
  const searchId = useId();
  const filterTriggerId = useId();
  const filterMenuId = useId();
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const classes = ['cp-toolbar', className].filter(Boolean).join(' ');

  const hasFilter = Boolean(filterOptions && filterOptions.length > 0 && onFilterChange);
  const activeOption = filterOptions?.find((option) => option.value === activeFilter);

  // Roving focus lands on the checked option (or the first one) when the menu opens. Moving DOM
  // focus is an external-system update, so the effect sets no component state; the roving index
  // itself is set by the event handlers that open the menu.
  useEffect(() => {
    if (!isFilterOpen) return;
    const target =
      menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      menuRef.current?.querySelector<HTMLElement>('[data-menu-index="0"]');
    target?.focus();
  }, [isFilterOpen]);

  useEffect(() => {
    if (!isFilterOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (filterWrapRef.current && !filterWrapRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isFilterOpen]);

  function focusMenuItem(index: number) {
    menuRef.current?.querySelector<HTMLElement>(`[data-menu-index="${index}"]`)?.focus();
  }

  function openFilterMenu() {
    const index = Math.max(
      0,
      filterOptions?.findIndex((option) => option.value === activeFilter) ?? 0,
    );
    setActiveIndex(index);
    setIsFilterOpen(true);
  }

  function selectFilter(index: number) {
    const option = filterOptions?.[index];
    if (!option || !onFilterChange) return;
    onFilterChange(option.value);
    setIsFilterOpen(false);
    triggerRef.current?.focus();
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!filterOptions) return;
    const count = filterOptions.length;
    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        const next = (activeIndex + 1) % count;
        setActiveIndex(next);
        focusMenuItem(next);
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        const next = (activeIndex - 1 + count) % count;
        setActiveIndex(next);
        focusMenuItem(next);
        break;
      }
      case 'Home':
        event.preventDefault();
        setActiveIndex(0);
        focusMenuItem(0);
        break;
      case 'End':
        event.preventDefault();
        setActiveIndex(count - 1);
        focusMenuItem(count - 1);
        break;
      case 'Escape':
        event.preventDefault();
        setIsFilterOpen(false);
        triggerRef.current?.focus();
        break;
      case 'Tab':
        // Tabbing away dismisses the menu; the browser keeps its default focus move.
        setIsFilterOpen(false);
        break;
      case ' ':
        // Buttons fire click on Enter natively; Space would scroll, so activate through click.
        event.preventDefault();
        selectFilter(activeIndex);
        break;
      default:
        break;
    }
  }

  const searchField = (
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
  );

  const actions = (
    <ToolbarActions
      resultCountText={resultCountText}
      onExport={onExport}
      exportLabel={exportLabel}
      exportDisabled={exportDisabled}
      extraActions={extraActions}
    />
  );

  return (
    <div className={classes} role="region" aria-label="Table controls">
      <div className="cp-toolbar-controls">
        {searchField}

        {hasFilter ? (
          <div className="cp-toolbar-filter" ref={filterWrapRef}>
            <button
              ref={triggerRef}
              id={filterTriggerId}
              type="button"
              className="cp-toolbar-select cp-toolbar-filter-trigger"
              aria-haspopup="menu"
              aria-expanded={isFilterOpen}
              aria-label={filterLabel}
              onClick={() => {
                if (isFilterOpen) {
                  setIsFilterOpen(false);
                } else {
                  openFilterMenu();
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  openFilterMenu();
                }
              }}
            >
              <span className="cp-toolbar-filter-value">{activeOption?.label ?? filterLabel}</span>
              <SemanticIcon name="chevron-down" size="sm" />
            </button>

            {isFilterOpen ? (
              <div
                ref={menuRef}
                id={filterMenuId}
                role="menu"
                aria-labelledby={filterTriggerId}
                className="cp-toolbar-menu"
                onKeyDown={handleMenuKeyDown}
              >
                {filterOptions?.map((option, index) => (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    data-menu-index={index}
                    aria-checked={option.value === activeFilter}
                    tabIndex={index === activeIndex ? 0 : -1}
                    className={
                      index === activeIndex
                        ? 'cp-toolbar-menu-item cp-toolbar-menu-item--focused'
                        : 'cp-toolbar-menu-item'
                    }
                    onMouseEnter={() => setActiveIndex(index)}
                    onFocus={() => setActiveIndex(index)}
                    onClick={() => selectFilter(index)}
                  >
                    <span>{option.label}</span>
                    {option.value === activeFilter ? (
                      <SemanticIcon name="check-mark" size="sm" />
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {extraControls}
      </div>

      {actions}
    </div>
  );
}
