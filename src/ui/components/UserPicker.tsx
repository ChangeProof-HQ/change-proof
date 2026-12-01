import { useEffect, useRef, useState } from 'react';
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
  const [isLoading, setIsLoading] = useState(false);
  const [options, setOptions] = useState<UserPickerOption[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const displayedText = isOpen ? searchInput : (displayValue ?? value);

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
      setIsLoading(true);
      try {
        const searchTerm = searchInput === (displayValue ?? value) && value ? '' : searchInput;
        const results = await searchUsers(searchTerm);
        if (!cancelled) {
          setOptions(results);
        }
      } catch {
        if (!cancelled) {
          setOptions([]);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, searchInput, searchUsers, displayValue, value]);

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

  return (
    <div ref={containerRef} className="cp-user-picker">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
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
          if (!next.trim()) {
            onChange('');
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setIsOpen(false);
          }
        }}
      />
      {isOpen && !disabled ? (
        <div className="cp-user-picker-dropdown" role="listbox">
          {isLoading ? (
            <div className="cp-user-picker-status">Searching users…</div>
          ) : options.length === 0 ? (
            <div className="cp-user-picker-status">No matching Jira users found.</div>
          ) : (
            options.map((user) => (
              <button
                key={user.accountId}
                type="button"
                role="option"
                aria-selected={user.accountId === value}
                className="cp-user-picker-option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onChange(user.accountId);
                  onSelectUser?.(user);
                  setSearchInput(user.displayName);
                  setIsOpen(false);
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
