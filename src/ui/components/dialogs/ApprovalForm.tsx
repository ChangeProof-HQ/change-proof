import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { z } from 'zod';
import './ConfirmationDialog.css';
import './ApprovalForm.css';

export const ApprovalRoleSchema = z.enum([
  'change_owner',
  'quality',
  'manufacturing_engineering',
  'supplier_quality',
  'document_control',
  'plant_operations',
  'compliance',
]);

export const ApprovalDecisionSchema = z.enum(['approved', 'rejected', 'abstained']);

export type ApprovalRole = z.infer<typeof ApprovalRoleSchema>;
export type ApprovalDecision = z.infer<typeof ApprovalDecisionSchema>;

export const APPROVAL_ROLE_OPTIONS: readonly { value: ApprovalRole; label: string }[] = [
  { value: 'change_owner', label: 'Change owner' },
  { value: 'quality', label: 'Quality' },
  { value: 'manufacturing_engineering', label: 'Manufacturing engineering' },
  { value: 'supplier_quality', label: 'Supplier quality' },
  { value: 'document_control', label: 'Document control' },
  { value: 'plant_operations', label: 'Plant operations' },
  { value: 'compliance', label: 'Compliance' },
];

export interface ApprovalFormValues {
  role: ApprovalRole;
  decision: ApprovalDecision;
  comment: string;
}

export interface ApprovalFormProps {
  open: boolean;
  decision: ApprovalDecision;
  initialRole?: ApprovalRole | '';
  isSubmitting?: boolean;
  serverError?: string | null;
  submitLabel?: string;
  cancelLabel?: string;
  onSubmit: (values: ApprovalFormValues) => void;
  onCancel: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Blocking CCB approval/rejection modal with role, decision, and comment validation (FEAT-005, 03-ccb-packet.md, NFR-031).
 */
export function ApprovalForm({
  open,
  decision,
  initialRole = '',
  isSubmitting = false,
  serverError = null,
  submitLabel,
  cancelLabel = 'Cancel',
  onSubmit,
  onCancel,
}: ApprovalFormProps) {
  const titleId = useId();
  const roleId = useId();
  const commentId = useId();
  const roleErrorId = useId();
  const commentErrorId = useId();

  const [role, setRole] = useState<string>(initialRole);
  const [comment, setComment] = useState('');
  const [roleError, setRoleError] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const roleSelectRef = useRef<HTMLSelectElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    roleSelectRef.current?.focus();

    return () => {
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const isReject = decision === 'rejected';
  const heading = isReject ? 'Record rejection' : 'Record approval';
  const resolvedSubmitLabel =
    submitLabel ?? (isReject ? 'Record rejection' : 'Record approval');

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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let hasError = false;

    const parsedRole = ApprovalRoleSchema.safeParse(role);
    if (!parsedRole.success) {
      setRoleError('Select your board role.');
      hasError = true;
    } else {
      setRoleError(null);
    }

    const trimmedComment = comment.trim();
    if (!trimmedComment) {
      setCommentError(
        isReject ? 'A rejection reason is required.' : 'Enter an approval comment.',
      );
      hasError = true;
    } else {
      setCommentError(null);
    }

    if (hasError || !parsedRole.success) {
      return;
    }

    onSubmit({
      role: parsedRole.data,
      decision,
      comment: trimmedComment,
    });
  }

  const submitClass = isReject ? 'cp-btn cp-btn-destructive' : 'cp-btn cp-btn-primary';

  return (
    <div className="cp-dialog-overlay" onKeyDown={handleKeyDown}>
      <div
        className="cp-dialog-backdrop"
        aria-hidden="true"
        onClick={isSubmitting ? undefined : onCancel}
      />
      <div
        ref={panelRef}
        className="cp-dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <h2 id={titleId} className="cp-dialog-title">
          {heading}
        </h2>

        <form className="cp-approval-form" onSubmit={handleSubmit} noValidate>
          {serverError ? (
            <div className="cp-approval-banner-error" role="alert">
              {serverError}
            </div>
          ) : null}

          <div className="cp-approval-field">
            <label htmlFor={roleId} className="cp-approval-label">
              Board role
            </label>
            <select
              ref={roleSelectRef}
              id={roleId}
              className="cp-approval-select"
              value={role}
              onChange={(event) => {
                setRole(event.target.value);
                if (roleError) setRoleError(null);
              }}
              disabled={isSubmitting}
              aria-invalid={Boolean(roleError)}
              aria-describedby={roleError ? roleErrorId : undefined}
            >
              <option value="">Select role…</option>
              {APPROVAL_ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {roleError ? (
              <p id={roleErrorId} className="cp-approval-error" role="alert">
                {roleError}
              </p>
            ) : null}
          </div>

          <div className="cp-approval-field">
            <label htmlFor={commentId} className="cp-approval-label">
              {isReject ? 'Rejection reason' : 'Approval comment'}
            </label>
            <textarea
              id={commentId}
              rows={3}
              className="cp-approval-textarea"
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
                if (commentError) setCommentError(null);
              }}
              placeholder={
                isReject
                  ? 'State the reason for rejecting this packet…'
                  : 'Record conditions, notes, or verification basis…'
              }
              disabled={isSubmitting}
              aria-invalid={Boolean(commentError)}
              aria-describedby={commentError ? commentErrorId : undefined}
            />
            {commentError ? (
              <p id={commentErrorId} className="cp-approval-error" role="alert">
                {commentError}
              </p>
            ) : null}
          </div>

          <div className="cp-dialog-actions">
            <button
              type="button"
              className="cp-btn cp-btn-ghost"
              onClick={onCancel}
              disabled={isSubmitting}
            >
              {cancelLabel}
            </button>
            <button type="submit" className={submitClass} disabled={isSubmitting}>
              {isSubmitting ? 'Submitting…' : resolvedSubmitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
