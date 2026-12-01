import { useCallback, useState } from 'react';

/** Props to spread on the aria-live region that renders the current announcement. */
export interface LiveRegionProps {
  role: 'status';
  'aria-live': 'polite';
  'aria-atomic': true;
}

/** Stable props for the live region; identity never changes across renders. */
const LIVE_REGION_PROPS: LiveRegionProps = {
  role: 'status',
  'aria-live': 'polite',
  'aria-atomic': true,
};

export interface UseAnnounceResult {
  /** Current announcement text; empty string announces nothing. */
  message: string;
  /** Queue a message to the live region; announcing the same text twice re-announces it. */
  announce: (message: string) => void;
  /** Spread onto the region element: `<div {...liveRegionProps} className="cp-sr-only" />`. */
  liveRegionProps: LiveRegionProps;
}

/**
 * Announces scan progress and asynchronous outcomes through an aria-live region
 * (Discipline 3, NFR-031). The component renders the region itself and spreads
 * `liveRegionProps` onto it so the politeness and atomicity stay consistent.
 *
 * Screen readers ignore a live region whose text did not change, so an identical
 * repeat gets an invisible zero-width space appended to force the re-announcement.
 */
export function useAnnounce(): UseAnnounceResult {
  const [message, setMessage] = useState('');

  const announce = useCallback((next: string) => {
    setMessage((previous) => (next === previous ? `${next}\u200B` : next));
  }, []);

  return { message, announce, liveRegionProps: LIVE_REGION_PROPS };
}
