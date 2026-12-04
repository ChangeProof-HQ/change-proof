import { useId, type ReactNode } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { SemanticIcon } from '../../components/icons';

export interface RegistryModalProps {
  title: string;
  description?: string;
  busy?: boolean;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Registry modal shell with a labelled dialog, trapped focus, Escape dismissal, and a
 * blocking busy state for writes the specification keeps open until the platform
 * confirms (04-registry.md, NFR-031).
 */
export function RegistryModal({
  title,
  description,
  busy = false,
  onClose,
  footer,
  children,
}: RegistryModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>(true);

  return (
    <div className="cp-registry-modal-overlay">
      <div
        className="cp-registry-modal-backdrop"
        aria-hidden="true"
        onClick={busy ? undefined : onClose}
      />
      <div
        ref={panelRef}
        className="cp-registry-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="cp-registry-modal-header">
          <div className="cp-registry-modal-heading">
            <h2 id={titleId} className="cp-registry-modal-title">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="cp-registry-modal-description">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="cp-registry-icon-button"
            aria-label="Close dialog"
            onClick={onClose}
            disabled={busy}
          >
            <SemanticIcon name="close" size="md" />
          </button>
        </header>
        <div className="cp-registry-modal-body">{children}</div>
        {footer ? <footer className="cp-registry-modal-footer">{footer}</footer> : null}
      </div>
    </div>
  );
}

export interface FieldProps {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

/** One labelled form field with inline validation feedback (04-registry.md). */
export function Field({ label, htmlFor, error, hint, children }: FieldProps) {
  const errorId = `${htmlFor}-error`;
  const hintId = `${htmlFor}-hint`;
  return (
    <div className="cp-registry-field">
      <label className="cp-registry-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? (
        <p id={hintId} className="cp-registry-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="cp-registry-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
