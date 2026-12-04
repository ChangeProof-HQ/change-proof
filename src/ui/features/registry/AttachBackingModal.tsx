import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { invalidateRegistryWrites } from '../../api/queries';
import type { Backing } from '../../api/schemas';
import { formatDisplayError } from '../../lib/format';
import { Field, RegistryModal } from './RegistryModal';
import {
  createSupplierBackingDraft,
  newRegistryIdempotencyKey,
  validateSupplierBackingDraft,
  type SupplierBackingDraft,
} from './registry-model';

export interface AttachBackingModalProps {
  supplierId: string;
  supplierLabel: string;
  backing: Backing;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onAttached: (message: string) => void;
}

/**
 * Attach-backing modal for a supplier (FEAT-009, 04-registry.md). Attaches an existing Jira
 * issue, a Confluence page, or both; an emptied field clears that reference. Nothing saves
 * until the platform confirms the reference resolves.
 */
export function AttachBackingModal({
  supplierId,
  supplierLabel,
  backing,
  apiClient,
  onClose,
  onAttached,
}: AttachBackingModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<SupplierBackingDraft>(() =>
    createSupplierBackingDraft(backing),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      client.attachSupplierBacking({
        supplierId,
        jiraIssueKey: draft.jiraIssueKey.trim() || null,
        confluencePageId: draft.confluencePageId.trim() || null,
        idempotencyKey: newRegistryIdempotencyKey('attach-supplier-backing'),
      }),
    onSuccess: async () => {
      await invalidateRegistryWrites(queryClient, { supplierId });
      onAttached('Backing record attached.');
      onClose();
    },
    onError: (error) => {
      setSubmitError(formatDisplayError(error, 'Unable to attach the backing record.'));
    },
  });

  function submit() {
    setSubmitError(null);
    const nextErrors = validateSupplierBackingDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    mutation.mutate();
  }

  const busy = mutation.isPending;

  return (
    <RegistryModal
      title="Attach backing"
      description={`Attach a Jira issue, a Confluence page, or both to ${supplierLabel}. The reference must resolve before it is saved; clearing a field removes that backing reference.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cp-btn cp-btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Attaching…' : 'Attach backing'}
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
          label="Jira issue key"
          htmlFor="registry-backing-jira"
          error={errors.jiraIssueKey}
          hint="For example, SUP-104. Leave empty when the record is not backed by a Jira issue."
        >
          <input
            id="registry-backing-jira"
            className="cp-registry-input cp-registry-mono"
            value={draft.jiraIssueKey}
            disabled={busy}
            aria-invalid={Boolean(errors.jiraIssueKey)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, jiraIssueKey: event.target.value }))
            }
          />
        </Field>
        <Field
          label="Confluence page identifier"
          htmlFor="registry-backing-confluence"
          error={errors.confluencePageId}
          hint="The numeric page identifier or its URL. Leave empty when the record is not backed by a Confluence page."
        >
          <input
            id="registry-backing-confluence"
            className="cp-registry-input cp-registry-mono"
            value={draft.confluencePageId}
            disabled={busy}
            aria-invalid={Boolean(errors.confluencePageId)}
            onChange={(event) =>
              setDraft((current) => ({ ...current, confluencePageId: event.target.value }))
            }
          />
        </Field>
      </div>
    </RegistryModal>
  );
}
