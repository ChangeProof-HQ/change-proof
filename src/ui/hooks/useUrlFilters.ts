import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

export interface UseUrlFiltersResult {
  /** The owned filter keys present in the URL, keyed by name. Absent keys are omitted. */
  filters: Record<string, string>;
  /** Value of one owned filter, or the empty string when the key is absent. */
  getFilter: (name: string) => string;
  /**
   * Set one or more owned filters. `null` or `''` removes the key so the URL carries no
   * empty filter state.
   */
  setFilters: (updates: Record<string, string | null | undefined>) => void;
  /** Remove every owned filter key, returning the unfiltered URL. */
  clearFilters: () => void;
}

/**
 * Reads and writes URL-owned search and filter state (Discipline 4).
 *
 * Filters that must survive reload, deep link, and back/forward live in the URL through
 * `useSearchParams`; there is no component-local mirror. `setFilters` pushes a history
 * entry so the browser back button returns the previous filtered view. Keys the screen
 * does not own are left untouched.
 */
export function useUrlFilters(ownedKeys: readonly string[]): UseUrlFiltersResult {
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(() => {
    const owned: Record<string, string> = {};
    for (const key of ownedKeys) {
      const value = searchParams.get(key);
      if (value !== null) {
        owned[key] = value;
      }
    }
    return owned;
  }, [searchParams, ownedKeys]);

  const getFilter = useCallback((name: string) => searchParams.get(name) ?? '', [searchParams]);

  const setFilters = useCallback(
    (updates: Record<string, string | null | undefined>) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(updates)) {
            if (value === null || value === undefined || value === '') {
              next.delete(key);
            } else {
              next.set(key, value);
            }
          }
          return next;
        },
        { replace: false },
      );
    },
    [setSearchParams],
  );

  const clearFilters = useCallback(() => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const key of ownedKeys) {
          next.delete(key);
        }
        return next;
      },
      { replace: false },
    );
  }, [setSearchParams, ownedKeys]);

  return { filters, getFilter, setFilters, clearFilters };
}
