import { useEffect } from 'react';
import { SemanticIcon, type SemanticIconName } from './icons';
import './Toast.css';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export interface ToastProps {
  message: string | null;
  title?: string;
  variant?: ToastVariant;
  autoHideMs?: number | null;
  action?: ToastAction;
  onDismiss: () => void;
}

const TOAST_ICON: Record<ToastVariant, SemanticIconName> = {
  success: 'disposition',
  error: 'cross-circle',
  info: 'info',
};

/**
 * Floating top-right notification toast with semantic tone, icon, optional action, and dismiss button (NFR-031).
 */
export function Toast({
  message,
  title,
  variant = 'success',
  autoHideMs,
  action,
  onDismiss,
}: ToastProps) {
  const effectiveDuration =
    autoHideMs === undefined ? (variant === 'error' || action ? null : 5000) : autoHideMs;

  useEffect(() => {
    if (!message || !effectiveDuration) {
      return;
    }
    const timer = window.setTimeout(() => {
      onDismiss();
    }, effectiveDuration);
    return () => window.clearTimeout(timer);
  }, [effectiveDuration, message, onDismiss]);

  if (!message) {
    return null;
  }

  return (
    <div
      className={`cp-toast cp-toast--${variant}`}
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
    >
      <span className={`cp-toast-icon cp-toast-icon--${variant}`} aria-hidden="true">
        <SemanticIcon name={TOAST_ICON[variant]} size="sm" />
      </span>
      <div className="cp-toast-body">
        {title ? <p className="cp-toast-title">{title}</p> : null}
        <p className="cp-toast-text">{message}</p>
      </div>
      {action ? (
        <button
          type="button"
          className="cp-btn cp-btn-secondary cp-toast-action"
          onClick={action.onClick}
          disabled={action.disabled}
        >
          {action.label}
        </button>
      ) : null}
      <button
        type="button"
        className="cp-toast-close"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        <SemanticIcon name="close" size="sm" />
      </button>
    </div>
  );
}
