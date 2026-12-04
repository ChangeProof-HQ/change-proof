import { useId, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { invalidateRegistryWrites } from '../../api/queries';
import { SemanticIcon } from '../../components/icons';
import { Select } from '../../components/Select';
import { formatDisplayError } from '../../lib/format';
import { Field, RegistryModal } from './RegistryModal';
import {
  DOCUMENT_ISSUE_OPTIONS,
  createFlagDocumentDraft,
  documentIssueLabel,
  newRegistryIdempotencyKey,
  validateFlagDocumentDraft,
  type FlagDocumentDraft,
} from './registry-model';
import type { DocumentIssue } from '../../api/schemas';

export interface FlagIncorrectDocumentModalProps {
  certificationId: string;
  certificateLabel: string;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onFlagged: (message: string) => void;
}

/**
 * Flags the evidence attached to a certificate as not covering its recorded target
 * (FEAT-010, 04-registry.md). The review stores the reason, note, reviewer, and time;
 * nothing saves until the platform confirms the write.
 */
export function FlagIncorrectDocumentModal({
  certificationId,
  certificateLabel,
  apiClient,
  onClose,
  onFlagged,
}: FlagIncorrectDocumentModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();
  const issueId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState<FlagDocumentDraft>(() => createFlagDocumentDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      client.flagCertificationDocument({
        certificationId,
        documentIssue: draft.documentIssue,
        ...(draft.documentIssueNote.trim()
          ? { documentIssueNote: draft.documentIssueNote.trim() }
          : {}),
        idempotencyKey: newRegistryIdempotencyKey('flag-certification-document'),
      }),
    onSuccess: async () => {
      await invalidateRegistryWrites(queryClient, { certificationId });
      onFlagged('Incorrect document flag saved.');
      onClose();
    },
    onError: (error) => {
      setSubmitError(formatDisplayError(error, 'Unable to flag the certificate document.'));
    },
  });

  function submit() {
    setSubmitError(null);
    const nextErrors = validateFlagDocumentDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    mutation.mutate();
  }

  const busy = mutation.isPending;

  return (
    <RegistryModal
      title="Flag incorrect document"
      description={`Tell the change board why the evidence attached to ${certificateLabel} does not cover its recorded target. The expiry state does not change.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cp-btn cp-btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : 'Flag document'}
          </button>
        </>
      }
    >
      {submitError ? (
        <div className="cp-registry-banner cp-registry-banner--error" role="alert">
          <p className="cp-registry-banner-text">{submitError}</p>
          <button
            type="button"
            className="cp-btn cp-btn-secondary"
            onClick={() => mutation.mutate()}
            disabled={busy}
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="cp-registry-form">
        <Field
          label="Reason"
          htmlFor={issueId}
          error={errors.documentIssue}
          hint="Choose the mismatch a reviewer found in the evidence."
        >
          <Select
            id={issueId}
            value={draft.documentIssue}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                documentIssue: value as DocumentIssue,
              }))
            }
            options={DOCUMENT_ISSUE_OPTIONS}
            ariaLabel="Reason for flagging the document"
            disabled={busy}
            ariaInvalid={Boolean(errors.documentIssue)}
          />
        </Field>
        <Field
          label="Note"
          htmlFor={noteId}
          error={errors.documentIssueNote}
          hint="Optional. Name the supplier, part, facility, or type the evidence actually covers."
        >
          <textarea
            id={noteId}
            className="cp-registry-input cp-registry-textarea"
            value={draft.documentIssueNote}
            disabled={busy}
            rows={4}
            maxLength={1000}
            aria-invalid={Boolean(errors.documentIssueNote)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, documentIssueNote: event.target.value }))
            }
          />
        </Field>
        <p className="cp-registry-hint">
          <SemanticIcon name="warning" size="sm" /> {documentIssueLabel(draft.documentIssue)} keeps
          the certificate out of Valid until a reviewer clears it with replacement evidence.
        </p>
      </div>
    </RegistryModal>
  );
}
