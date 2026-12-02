import { useEffect, useId, useRef, useState } from 'react';
import './JiraIssuePicker.css';

export interface JiraIssueOption {
  id: string;
  key: string;
  summary: string;
}

export interface JiraIssuePickerProps {
  id: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  excludedKeys?: ReadonlySet<string>;
  searchIssues?: (query: string) => Promise<JiraIssueOption[]>;
  onChange: (value: string) => void;
  onSelectIssue: (key: string) => void;
  onBlur?: () => void;
}

/**
 * Searchable Jira issue picker combobox for Change Intake.
 * Shows available Jira tickets not yet tracked in ChangeProof, while still
 * allowing direct issue key entry and blur autofill.
 */
export function JiraIssuePicker({
  id,
  value,
  placeholder = 'Search or enter Jira key (e.g. ENG-101)',
  disabled = false,
  className,
  excludedKeys,
  searchIssues,
  onChange,
  onSelectIssue,
  onBlur,
}: JiraIssuePickerProps) {
  const listboxId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [results, setResults] = useState<JiraIssueOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !searchIssues) return;
    const seq = ++requestSeq.current;
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const fetched = await searchIssues(value);
        if (seq !== requestSeq.current) return;
        const filtered = excludedKeys
          ? fetched.filter((issue) => !excludedKeys.has(issue.key.toUpperCase()))
          : fetched;
        setResults(filtered);
      } catch {
        if (seq === requestSeq.current) {
          setResults([]);
        }
      } finally {
        if (seq === requestSeq.current) {
          setIsLoading(false);
        }
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [isOpen, value, searchIssues, excludedKeys]);

  return (
    <div ref={wrapRef} className="cp-issue-picker">
      <input
        id={id}
        type="text"
        className={className}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        role={searchIssues ? 'combobox' : undefined}
        aria-expanded={searchIssues ? isOpen : undefined}
        aria-controls={searchIssues && isOpen ? listboxId : undefined}
        aria-autocomplete={searchIssues ? 'list' : undefined}
        onFocus={() => {
          if (searchIssues) {
            setIsOpen(true);
          }
        }}
        onChange={(event) => {
          onChange(event.target.value);
          if (searchIssues) {
            setIsOpen(true);
          }
        }}
        onBlur={() => {
          window.setTimeout(() => {
            if (wrapRef.current && !wrapRef.current.contains(document.activeElement)) {
              setIsOpen(false);
              onBlur?.();
            }
          }, 120);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && isOpen) {
            event.stopPropagation();
            setIsOpen(false);
          }
        }}
      />

      {searchIssues && isOpen ? (
        <div
          id={listboxId}
          role="listbox"
          className="cp-issue-picker-menu"
          aria-label="Available Jira issues"
        >
          {isLoading ? (
            <div className="cp-issue-picker-empty">Searching Jira issues…</div>
          ) : results.length === 0 ? (
            <div className="cp-issue-picker-empty">
              No matching untracked Jira issues found.
            </div>
          ) : (
            results.map((issue) => (
              <button
                key={issue.id}
                type="button"
                role="option"
                aria-selected={value.trim().toUpperCase() === issue.key.toUpperCase()}
                className="cp-issue-picker-option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onChange(issue.key);
                  setIsOpen(false);
                  onSelectIssue(issue.key);
                }}
              >
                <span className="cp-issue-picker-key cp-mono">{issue.key}</span>
                <span className="cp-issue-picker-summary">{issue.summary}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
