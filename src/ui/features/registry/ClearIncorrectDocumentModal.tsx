import { useId, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { invalidateRegistryWrites } from '../../api/queries';
import { formatDisplayError } from '../../lib/format';
import { Field, RegistryModal } from './RegistryModal';
import {
  createClearDocumentDraft,
  newRegistryIdempotencyKey,
  validateClearDocumentDraft,
  type ClearDocumentDraft,
} from './registry-model';

export interface ClearIncorrectDocumentModalProps {
  certificationId: string;
  certificateLabel: string;
  currentEvidenceUrl?: string;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onCleared: (message: string) => void;
}

/**
 * Clears an Incorrect document flag only with a replacement evidence link and a new
 * verification (FEAT-010, 04-registry.md). The server records the verifier and time; the
 * expiry state is unchanged.
 */
export function ClearIncorrectDocumentModal({
  certificationId,
  certificateLabel,
  currentEvidenceUrl,
  apiClient,
  onClose,
  onCleared,
}: ClearIncorrectDocumentModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();
  const evidenceId = useId();
  const [draft, setDraft] = useState<ClearDocumentDraft>(() => createClearDocumentDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      client.clearCertificationDocument({
        certificationId,
        evidenceUrl: draft.evidenceUrl.trim(),
        idempotencyKey: newRegistryIdempotencyKey('clear-certification-document'),
      }),
    onSuccess: async () => {
      await invalidateRegistryWrites(queryClient, { certificationId });
      onCleared('Incorrect document flag cleared.');
      onClose();
    },
    onError: (error) => {
      setSubmitError(formatDisplayError(error, 'Unable to clear the incorrect-document flag.'));
    },
  });

  function submit() {
    setSubmitError(null);
    const nextErrors = validateClearDocumentDraft(draft, currentEvidenceUrl);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    mutation.mutate();
  }

  const busy = mutation.isPending;

  return (
    <RegistryModal
      title="Clear incorrect document"
      description={`Attach the replacement evidence for ${certificateLabel}. Saving clears the flag and records you as the verifier; the expiry state does not change.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cp-btn cp-btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Clearing…' : 'Clear flag'}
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
          label="Replacement evidence link"
          htmlFor={evidenceId}
          error={errors.evidenceUrl}
          hint="Paste the URL of the corrected certificate evidence. It must differ from the flagged link."
        >
          <input
            id={evidenceId}
            className="cp-registry-input"
            type="url"
            value={draft.evidenceUrl}
            disabled={busy}
            aria-invalid={Boolean(errors.evidenceUrl)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, evidenceUrl: event.target.value }))
            }
          />
        </Field>
        {currentEvidenceUrl ? (
          <p className="cp-registry-hint">
            Current evidence: <span className="cp-registry-mono">{currentEvidenceUrl}</span>
          </p>
        ) : null}
      </div>
    </RegistryModal>
  );
}
