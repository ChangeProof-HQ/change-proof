import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogFocusOptions {
  /** Called on Escape when the dialog is not busy (NFR-031). */
  onClose: () => void;
  /** While true, Escape is suppressed so a submitting dialog cannot be dismissed. */
  isBusy?: boolean;
  /** Optional element to focus on open instead of the panel's first focusable. */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Focus behavior for the feature's dialogs and drawers (NFR-031): focuses the panel on open,
 * traps Tab inside the panel, closes on Escape, and restores focus to the trigger on close.
 *
 * Listens at the document level so nested dialogs keep working: a nested dialog that handles
 * Tab or Escape calls `preventDefault`, and this hook skips events that are already handled.
 * Shared screen-level behavior stays local to the screen module per the placement rules.
 */
export function useDialogFocus(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  options: DialogFocusOptions,
): void {
  const { isBusy = false, initialFocusRef } = options;
  // Latest-ref mirrors keep the keydown effect dependent only on `open`, so reopening the
  // same dialog does not re-run because a callback identity changed. They are synced in an
  // effect because refs must not be written during render.
  const onCloseRef = useRef(options.onClose);
  const isBusyRef = useRef(isBusy);
  useEffect(() => {
    onCloseRef.current = options.onClose;
    isBusyRef.current = isBusy;
  }, [options.onClose, isBusy]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
    const focusTarget =
      initialFocusRef?.current ?? panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? panel;
    focusTarget?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) {
        return;
      }

      if (event.key === 'Escape') {
        if (isBusyRef.current) {
          return;
        }
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const trapPanel = panelRef.current;
      if (!trapPanel) {
        return;
      }
      const focusables = Array.from(trapPanel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        return;
      }
      const active = document.activeElement;
      const inside = active instanceof Node && trapPanel.contains(active);
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
    // panelRef and initialFocusRef are stable per-dialog refs, but they are listed so the
    // hook re-runs if a caller ever swaps the target element.
  }, [open, panelRef, initialFocusRef]);
}
