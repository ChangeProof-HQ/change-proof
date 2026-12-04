import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { invalidateRegistryWrites, registrySuppliersQueryKey } from '../../api/queries';
import type { PartSupplierRole } from '../../api/schemas';
import { formatDisplayError, formatLabel } from '../../lib/format';
import { Select } from '../../components/Select';
import { Field, RegistryModal } from './RegistryModal';
import {
  PART_SUPPLIER_ROLE_OPTIONS,
  createLinkSupplierDraft,
  newRegistryIdempotencyKey,
  validateLinkSupplierDraft,
  type LinkSupplierDraft,
} from './registry-model';

export interface LinkSupplierModalProps {
  partId: string;
  partLabel: string;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onLinked: (message: string) => void;
}

/**
 * Link-supplier modal (FEAT-009, 04-registry.md). Search narrows the supplier list, an
 * empty result states that no supplier matches, and the modal stays open until the
 * platform confirms the link.
 */
export function LinkSupplierModal({
  partId,
  partLabel,
  apiClient,
  onClose,
  onLinked,
}: LinkSupplierModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [queryTerm, setQueryTerm] = useState('');
  const [draft, setDraft] = useState<LinkSupplierDraft>(() => createLinkSupplierDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setQueryTerm(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const suppliersQuery = useQuery({
    queryKey: registrySuppliersQueryKey({ search: queryTerm, purpose: 'link' }),
    queryFn: () => client.listSuppliers({ search: queryTerm || undefined, limit: 20 }),
    enabled: queryTerm.length > 0,
  });

  const mutation = useMutation({
    mutationFn: () =>
      client.linkSupplier({
        partId,
        supplierId: draft.supplierId,
        role: draft.role,
        status: draft.status,
        ...(draft.approvedAt.trim() ? { approvedAt: draft.approvedAt } : {}),
        idempotencyKey: newRegistryIdempotencyKey('link-supplier'),
      }),
    onSuccess: async () => {
      await invalidateRegistryWrites(queryClient, { partId });
      onLinked('Supplier linked to the part.');
      onClose();
    },
    onError: (error) => {
      setSubmitError(formatDisplayError(error, 'Unable to link this supplier.'));
    },
  });

  function submit() {
    setSubmitError(null);
    const nextErrors = validateLinkSupplierDraft(partId, draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    mutation.mutate();
  }

  const busy = mutation.isPending;
  const results = suppliersQuery.data?.items ?? [];

  return (
    <RegistryModal
      title="Link supplier"
      description={`Link a supplier to ${partLabel}. The part updates after the platform confirms the link.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="cp-btn cp-btn-primary"
            onClick={submit}
            disabled={busy || !draft.supplierId}
          >
            {busy ? 'Linking…' : 'Link supplier'}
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
          label="Find a supplier"
          htmlFor="registry-supplier-search"
          error={errors.supplierId}
          hint="Search by supplier code or name."
        >
          <input
            id="registry-supplier-search"
            type="search"
            className="cp-registry-input"
            value={search}
            placeholder="Search suppliers…"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>

        {queryTerm.length === 0 ? (
          <p className="cp-registry-hint" role="status">
            Type a supplier code or name to search.
          </p>
        ) : suppliersQuery.isLoading ? (
          <p className="cp-registry-hint" role="status">
            Searching suppliers…
          </p>
        ) : suppliersQuery.isError ? (
          <div className="cp-registry-banner cp-registry-banner--error" role="alert">
            <p className="cp-registry-banner-text">
              {formatDisplayError(suppliersQuery.error, 'Unable to search suppliers.')}
            </p>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => void suppliersQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : results.length === 0 ? (
          <div className="cp-registry-empty-inline" role="status">
            <p className="cp-registry-link-title">No supplier matches “{queryTerm}”.</p>
            <p className="cp-registry-hint">
              Add the supplier from the Suppliers tab first, then link it here.
            </p>
          </div>
        ) : (
          <fieldset className="cp-registry-radio-group">
            <legend className="cp-registry-label">Supplier</legend>
            {results.map((supplier) => (
              <label
                key={supplier.id}
                className={
                  supplier.id === draft.supplierId
                    ? 'cp-registry-radio cp-registry-radio--selected'
                    : 'cp-registry-radio'
                }
              >
                <input
                  type="radio"
                  name="registry-supplier"
                  value={supplier.id}
                  checked={supplier.id === draft.supplierId}
                  onChange={() => setDraft((current) => ({ ...current, supplierId: supplier.id }))}
                />
                <span>
                  <span className="cp-registry-link-title">{supplier.name}</span>
                  <span className="cp-registry-link-meta">
                    <span className="cp-registry-mono">{supplier.supplierCode}</span>
                    <span>·</span>
                    <span>{formatLabel(supplier.status)}</span>
                    <span>·</span>
                    <span>{formatLabel(supplier.riskTier)} risk</span>
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        <Field label="Role" htmlFor="registry-link-role">
          <Select
            id="registry-link-role"
            value={draft.role}
            options={PART_SUPPLIER_ROLE_OPTIONS}
            ariaLabel="Supplier role"
            onChange={(value) =>
              setDraft((current) => ({ ...current, role: value as PartSupplierRole }))
            }
          />
        </Field>

        <Field label="Approved on" htmlFor="registry-link-approved">
          <input
            id="registry-link-approved"
            type="date"
            className="cp-registry-input"
            value={draft.approvedAt}
            onChange={(event) =>
              setDraft((current) => ({ ...current, approvedAt: event.target.value }))
            }
          />
        </Field>
      </div>
    </RegistryModal>
  );
}
