import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { invalidateRegistryWrites } from '../../api/queries';
import type { Backing, PartRecord, SupplierRecord } from '../../api/schemas';
import { formatDisplayError } from '../../lib/format';
import { Field, RegistryModal } from './RegistryModal';
import {
  createSupplierBackingDraft,
  newRegistryIdempotencyKey,
  validatePartBackingDraft,
  validateSupplierBackingDraft,
  type SupplierBackingDraft,
} from './registry-model';

/** The record whose backing references this modal edits (FEAT-009, 04-registry.md). */
export type AttachBackingTarget =
  { type: 'part'; id: string; label: string } | { type: 'supplier'; id: string; label: string };

export interface AttachBackingModalProps {
  target: AttachBackingTarget;
  backing: Backing;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onAttached: (message: string) => void;
}

/**
 * Reads field-level details off a resolver failure so the unresolved input renders its
 * inline error instead of only a banner (FEAT-009, 04-registry.md).
 */
function fieldErrorsFromError(error: unknown): Record<string, string> {
  if (!(error instanceof Error)) {
    return {};
  }
  const details = (error as Error & { details?: unknown }).details;
  if (!Array.isArray(details)) {
    return {};
  }
  const fieldErrors: Record<string, string> = {};
  for (const detail of details) {
    if (
      detail &&
      typeof detail === 'object' &&
      typeof (detail as { path?: unknown }).path === 'string' &&
      typeof (detail as { message?: unknown }).message === 'string'
    ) {
      const path = (detail as { path: string }).path;
      if (path === 'jiraIssueKey' || path === 'confluencePageId') {
        fieldErrors[path] = (detail as { message: string }).message;
      }
    }
  }
  return fieldErrors;
}

/**
 * Attach-backing modal shared by part and supplier detail (FEAT-009, 04-registry.md).
 * Attaches an existing Jira issue, a Confluence page, or both; an emptied field clears that
 * reference. Nothing saves until the platform confirms the reference resolves.
 */
export function AttachBackingModal({
  target,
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
    mutationFn: (): Promise<PartRecord | SupplierRecord> => {
      const references = {
        jiraIssueKey: draft.jiraIssueKey.trim() || null,
        confluencePageId: draft.confluencePageId.trim() || null,
        idempotencyKey: newRegistryIdempotencyKey(`attach-${target.type}-backing`),
      };
      return target.type === 'part'
        ? client.attachPartBacking({ partId: target.id, ...references })
        : client.attachSupplierBacking({ supplierId: target.id, ...references });
    },
    onSuccess: async () => {
      await invalidateRegistryWrites(
        queryClient,
        target.type === 'part' ? { partId: target.id } : { supplierId: target.id },
      );
      onAttached('Backing record attached.');
      onClose();
    },
    onError: (error) => {
      const fieldErrors = fieldErrorsFromError(error);
      setErrors(fieldErrors);
      // An unresolved reference is a field validation error, not a transient failure:
      // show it on the input rather than a retry banner.
      setSubmitError(
        Object.keys(fieldErrors).length > 0
          ? null
          : formatDisplayError(error, 'Unable to attach the backing record.'),
      );
    },
  });

  function submit() {
    setSubmitError(null);
    const nextErrors =
      target.type === 'part'
        ? validatePartBackingDraft(draft)
        : validateSupplierBackingDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    mutation.mutate();
  }

  const busy = mutation.isPending;
  const recordNoun = target.type === 'part' ? 'part' : 'supplier';

  return (
    <RegistryModal
      title="Attach backing"
      description={`Attach a Jira issue, a Confluence page, or both to ${target.label}. The reference must resolve before it is saved; clearing a field removes that backing reference.`}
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
          hint={`For example, SUP-104. Leave empty when the ${recordNoun} is not backed by a Jira issue.`}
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
          hint={`The numeric page identifier or its URL. Leave empty when the ${recordNoun} is not backed by a Confluence page.`}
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
