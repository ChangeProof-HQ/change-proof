import { useEffect, useRef, useState } from 'react';
import './FieldInfo.css';

export interface FieldInfoProps {
  /** Field label used for accessible button naming. */
  label: string;
  /** Concise explanation and example of what the field expects. */
  description: string;
}

/**
 * Compact `(i)` info button with accessible popover explaining what an input field expects.
 */
export function FieldInfo({ label, description }: FieldInfoProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <span
      ref={containerRef}
      className="cp-field-info"
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <button
        type="button"
        className="cp-field-info-btn"
        aria-label={`Info about ${label}`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
      >
        i
      </button>
      {isOpen ? (
        <span className="cp-field-info-popover" role="tooltip">
          {description}
        </span>
      ) : null}
    </span>
  );
}
