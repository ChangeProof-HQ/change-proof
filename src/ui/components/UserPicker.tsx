import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import './UserPicker.css';

export interface UserPickerOption {
  accountId: string;
  displayName: string;
}

export interface UserPickerProps {
  id?: string;
  value: string;
  displayValue?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  searchUsers?: (query: string) => Promise<UserPickerOption[]>;
  onChange: (accountId: string) => void;
  onSelectUser?: (user: UserPickerOption) => void;
}

/**
 * Searchable Jira user picker that stores a verified Atlassian accountId while displaying
 * human-readable names. Falls back to direct text input when `searchUsers` is unavailable.
 *
 * With `searchUsers`, renders a keyboard-complete combobox (NFR-031): ArrowDown/ArrowUp move the
 * active option, Enter selects it, Escape closes the listbox, and the input carries
 * `aria-controls`/`aria-activedescendant` against a `listbox` of `option` rows.
 */
export function UserPicker({
  id,
  value,
  displayValue,
  placeholder = 'Search by name…',
  disabled = false,
  className = 'cp-user-picker-input',
  ariaLabel,
  searchUsers,
  onChange,
  onSelectUser,
}: UserPickerProps) {
  const [searchInput, setSearchInput] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  // Search results carry the query they resolved for; `null` marks "nothing resolved yet" so the
  // first open shows the searching state instead of flashing the empty state.
  const [results, setResults] = useState<{
    query: string | null;
    users: UserPickerOption[];
  }>({ query: null, users: [] });
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const baseOptionId = `${listboxId}-option`;

  const displayedText = isOpen ? searchInput : (displayValue ?? value);
  // Query the search actually runs: reopening on the committed value re-lists everyone.
  const searchTerm = searchInput === (displayValue ?? value) && value ? '' : searchInput;
  const options = results.users;
  const isLoading = results.query === null || results.query !== searchTerm;

  useEffect(() => {
    if (!isOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !searchUsers) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const users = await searchUsers(searchTerm);
        if (!cancelled) {
          setResults({ query: searchTerm, users });
        }
      } catch {
        if (!cancelled) {
          setResults({ query: searchTerm, users: [] });
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, searchTerm, searchUsers]);

  if (!searchUsers) {
    return (
      <input
        id={id}
        type="text"
        aria-label={ariaLabel}
        className={className}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  const listIsOpen = isOpen && !disabled;
  const selectable = !isLoading && options.length > 0;

  function closePicker(restoreText = false) {
    setIsOpen(false);
    setActiveIndex(-1);
    if (restoreText) {
      setSearchInput(displayValue ?? value);
    }
  }

  function selectOption(user: UserPickerOption) {
    onChange(user.accountId);
    onSelectUser?.(user);
    setSearchInput(user.displayName);
    setIsOpen(false);
    setActiveIndex(-1);
  }

  function moveActive(delta: number) {
    if (!selectable) return;
    const count = options.length;
    setActiveIndex((current) => {
      const start = current === -1 ? (delta > 0 ? -1 : 0) : current;
      return delta > 0 ? (start + 1) % count : (start - 1 + count) % count;
    });
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!isOpen) {
          setIsOpen(true);
        } else {
          moveActive(1);
        }
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!isOpen) {
          setIsOpen(true);
        } else {
          moveActive(-1);
        }
        break;
      case 'Enter': {
        if (isOpen && selectable && activeIndex >= 0) {
          event.preventDefault();
          const selected = options[activeIndex];
          if (selected) {
            selectOption(selected);
          }
        }
        break;
      }
      case 'Escape':
        if (isOpen) {
          event.preventDefault();
          closePicker(true);
        }
        break;
      case 'Tab':
        // Tabbing away dismisses the list without rewriting the committed value.
        closePicker();
        break;
      default:
        break;
    }
  }

  return (
    <div ref={containerRef} className="cp-user-picker">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listIsOpen}
        aria-controls={listIsOpen ? listboxId : undefined}
        aria-activedescendant={
          listIsOpen && selectable && activeIndex >= 0
            ? `${baseOptionId}-${activeIndex}`
            : undefined
        }
        aria-label={ariaLabel}
        className={className}
        value={displayedText}
        placeholder={placeholder}
        disabled={disabled}
        onFocus={() => {
          setSearchInput(displayValue ?? value);
          setIsOpen(true);
        }}
        onChange={(event) => {
          const next = event.target.value;
          setSearchInput(next);
          setIsOpen(true);
          setActiveIndex(-1);
          if (!next.trim()) {
            onChange('');
          }
        }}
        onKeyDown={handleKeyDown}
      />
      {listIsOpen ? (
        <div className="cp-user-picker-dropdown" role="listbox" id={listboxId}>
          {isLoading ? (
            <div className="cp-user-picker-status">Searching users…</div>
          ) : options.length === 0 ? (
            <div className="cp-user-picker-status">No matching Jira users found.</div>
          ) : (
            options.map((user, index) => (
              <button
                key={user.accountId}
                type="button"
                role="option"
                id={`${baseOptionId}-${index}`}
                aria-selected={user.accountId === value}
                className={
                  index === activeIndex
                    ? 'cp-user-picker-option cp-user-picker-option--active'
                    : 'cp-user-picker-option'
                }
                onMouseEnter={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  selectOption(user);
                }}
              >
                <span className="cp-user-picker-name">{user.displayName}</span>
                <span className="cp-user-picker-id">{user.accountId}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
