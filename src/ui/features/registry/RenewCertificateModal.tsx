import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { invalidateRegistryWrites } from '../../api/queries';
import type { CertificationRecord } from '../../api/schemas';
import { formatDisplayError, formatLabel } from '../../lib/format';
import { Field, RegistryModal } from './RegistryModal';
import {
  certificationTypeLabel,
  createRenewalDraft,
  formatDateOnly,
  newRegistryIdempotencyKey,
  validateRenewalDraft,
  type RenewalDraft,
} from './registry-model';

export interface RenewCertificateModalProps {
  certification: CertificationRecord;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onRenewed: (message: string) => void;
}

/**
 * Renew-certificate modal (FEAT-010, 04-registry.md). The renewed record is saved only
 * after the platform confirms it, which supersedes the prior certificate and refreshes
 * the watchlist. A missing or invalid expiry stays inline.
 */
export function RenewCertificateModal({
  certification,
  apiClient,
  onClose,
  onRenewed,
}: RenewCertificateModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<RenewalDraft>(() => createRenewalDraft(certification));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      client.renewCertification({
        certificationId: certification.id,
        certificateNumber: draft.certificateNumber,
        issuedAt: draft.issuedAt,
        expiresAt: draft.expiresAt,
        evidenceUrl: draft.evidenceUrl,
        idempotencyKey: newRegistryIdempotencyKey('renew-certificate'),
      }),
    onSuccess: async () => {
      await invalidateRegistryWrites(queryClient, { certificationId: certification.id });
      onRenewed('Certificate renewed. The prior certificate is marked Superseded.');
      onClose();
    },
    onError: (error) => {
      setSubmitError(formatDisplayError(error, 'Unable to renew this certificate.'));
    },
  });

  function submit() {
    setSubmitError(null);
    const nextErrors = validateRenewalDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    mutation.mutate();
  }

  const busy = mutation.isPending;
  const target = certification.supplierName ?? certification.partNumber;

  return (
    <RegistryModal
      title="Renew certificate"
      description={`Record the renewed ${certificationTypeLabel(
        certification.certificationType,
      )} certificate${target ? ` for ${target}` : ''}. The evidence URL and new expiry are required.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cp-btn cp-btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : 'Record renewal'}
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
        <div className="cp-registry-renew-context">
          <p className="cp-registry-link-title">
            {certificationTypeLabel(certification.certificationType)} ·{' '}
            {formatLabel(certification.scope)}
          </p>
          <p className="cp-registry-hint">
            Current certificate {certification.certificateNumber} expires{' '}
            {formatDateOnly(certification.expiresAt)}. The renewal supersedes it.
          </p>
        </div>

        <Field
          label="Certificate number"
          htmlFor="registry-renew-number"
          error={errors.certificateNumber}
        >
          <input
            id="registry-renew-number"
            className="cp-registry-input"
            value={draft.certificateNumber}
            aria-invalid={Boolean(errors.certificateNumber)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, certificateNumber: event.target.value }))
            }
          />
        </Field>
        <Field label="Issued on" htmlFor="registry-renew-issued" error={errors.issuedAt}>
          <input
            id="registry-renew-issued"
            type="date"
            className="cp-registry-input"
            value={draft.issuedAt}
            aria-invalid={Boolean(errors.issuedAt)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, issuedAt: event.target.value }))
            }
          />
        </Field>
        <Field
          label="Expires on"
          htmlFor="registry-renew-expires"
          error={errors.expiresAt}
          hint="A missing or invalid expiry is rejected before anything is saved."
        >
          <input
            id="registry-renew-expires"
            type="date"
            className="cp-registry-input"
            value={draft.expiresAt}
            aria-invalid={Boolean(errors.expiresAt)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, expiresAt: event.target.value }))
            }
          />
        </Field>
        <Field
          label="Evidence URL"
          htmlFor="registry-renew-evidence"
          error={errors.evidenceUrl}
          hint="Link to the renewed certificate or its controlled document."
        >
          <input
            id="registry-renew-evidence"
            type="url"
            className="cp-registry-input"
            value={draft.evidenceUrl}
            aria-invalid={Boolean(errors.evidenceUrl)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, evidenceUrl: event.target.value }))
            }
          />
        </Field>
      </div>
    </RegistryModal>
  );
}
