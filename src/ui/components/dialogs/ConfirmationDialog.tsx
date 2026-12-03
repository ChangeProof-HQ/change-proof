import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import './ConfirmationDialog.css';

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'destructive';
  placement?: 'drawer' | 'popover' | 'modal';
  isSubmitting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Blocking confirmation modal with focus trap, Escape handling, and focus restoration (NFR-031).
 */
export function ConfirmationDialog({
  open,
  title,
  body,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  placement = 'drawer',
  isSubmitting = false,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTarget = cancelBtnRef.current ?? panelRef.current;
    focusTarget?.focus();

    return () => {
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) {
    return null;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !isSubmitting) {
      event.preventDefault();
      onCancel();
      return;
    }

    if (event.key !== 'Tab' || !panelRef.current) {
      return;
    }

    const focusables = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    );
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) {
      return;
    }

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const confirmClass =
    tone === 'destructive' ? 'cp-btn cp-btn-destructive' : 'cp-btn cp-btn-primary';

  const isPopover = placement === 'popover';
  const isDrawer = placement === 'drawer';

  return (
    <div
      className={
        isPopover ? 'cp-popover-anchor' : isDrawer ? 'cp-drawer-overlay' : 'cp-dialog-overlay'
      }
      onKeyDown={handleKeyDown}
    >
      <div
        className={
          isPopover ? 'cp-popover-backdrop' : isDrawer ? 'cp-drawer-backdrop' : 'cp-dialog-backdrop'
        }
        aria-hidden="true"
        onClick={isSubmitting ? undefined : onCancel}
      />
      <div
        ref={panelRef}
        className={
          isPopover ? 'cp-popover-panel' : isDrawer ? 'cp-drawer-panel' : 'cp-dialog-panel'
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
      >
        <h2 id={titleId} className="cp-dialog-title">
          {title}
        </h2>
        <p id={bodyId} className="cp-dialog-body">
          {body}
        </p>
        <div className="cp-dialog-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="cp-btn cp-btn-ghost"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={confirmClass}
            onClick={onConfirm}
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
