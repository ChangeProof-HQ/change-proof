import type { ReactNode } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { SemanticIcon } from '../../components/icons';

export interface RegistryDrawerProps {
  title: string;
  subtitle?: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Registry detail drawer with a focus trap, Escape dismissal, and focus restoration
 * to the row action that opened it (NFR-031, 04-registry.md).
 */
export function RegistryDrawer({
  title,
  subtitle,
  busy = false,
  onClose,
  children,
}: RegistryDrawerProps) {
  const panelRef = useFocusTrap<HTMLElement>(true);

  return (
    <div className="cp-registry-drawer-overlay">
      <div
        className="cp-registry-drawer-backdrop"
        aria-hidden="true"
        onClick={busy ? undefined : onClose}
      />
      <aside
        ref={panelRef}
        className="cp-registry-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="cp-registry-drawer-header">
          <div>
            <h2 className="cp-registry-drawer-title">{title}</h2>
            {subtitle ? <p className="cp-registry-drawer-subtitle">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="cp-registry-icon-button"
            aria-label="Close drawer"
            onClick={onClose}
            disabled={busy}
          >
            <SemanticIcon name="close" size="md" />
          </button>
        </header>
        <div className="cp-registry-drawer-body">{children}</div>
      </aside>
    </div>
  );
}
