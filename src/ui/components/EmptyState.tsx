import type { ReactNode } from 'react';
import './EmptyState.css';

export interface EmptyStateProps {
  illustrationSrc: string;
  illustrationAlt: string;
  headline: string;
  body: string;
  action?: ReactNode;
}

/**
 * Shared empty state with illustration, headline, explanatory body, and optional single action.
 */
export function EmptyState({
  illustrationSrc,
  illustrationAlt,
  headline,
  body,
  action,
}: EmptyStateProps) {
  return (
    <section className="cp-empty-state" aria-label={headline}>
      <img src={illustrationSrc} alt={illustrationAlt} className="cp-empty-illustration" />
      <h2 className="cp-empty-headline">{headline}</h2>
      <p className="cp-empty-body">{body}</p>
      {action ? <div>{action}</div> : null}
    </section>
  );
}
