import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Traps keyboard focus inside a dialog while it is open and restores focus to the trigger
 * on close (Discipline 3, NFR-031).
 *
 * Attach the returned ref to the dialog container. While active, Tab and Shift+Tab cycle
 * within the container's focusable elements and never escape it; on deactivate, focus
 * returns to the element that had it before the dialog opened. Opening moves focus to the
 * first focusable element inside the dialog.
 */
export function useFocusTrap<T extends HTMLElement = HTMLDivElement>(
  active: boolean,
): RefObject<T> {
  const containerRef = useRef<T>(null);

  useEffect(() => {
    if (!active) {
      return;
    }
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const initialFocusables = getFocusableElements(container);
    (initialFocusables[0] ?? container).focus();

    function getFocusableElements(root: HTMLElement): HTMLElement[] {
      return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    }

    function handleKeydown(event: KeyboardEvent) {
      const trapContainer = containerRef.current;
      if (event.key !== 'Tab' || !trapContainer) {
        return;
      }
      const focusables = getFocusableElements(trapContainer);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const currentIndex = focusables.indexOf(document.activeElement as HTMLElement);
      const nextIndex = event.shiftKey
        ? currentIndex <= 0
          ? focusables.length - 1
          : currentIndex - 1
        : currentIndex === -1 || currentIndex === focusables.length - 1
          ? 0
          : currentIndex + 1;
      event.preventDefault();
      focusables[nextIndex]?.focus();
    }

    // Captured so the trap wins over any later keydown handlers inside the dialog.
    document.addEventListener('keydown', handleKeydown, true);
    return () => {
      document.removeEventListener('keydown', handleKeydown, true);
      previousFocus?.focus();
    };
  }, [active]);

  return containerRef;
}
