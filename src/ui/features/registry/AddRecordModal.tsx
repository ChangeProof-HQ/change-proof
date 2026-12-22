import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import {
  invalidateRegistryWrites,
  registryPartsQueryKey,
  registrySuppliersQueryKey,
} from '../../api/queries';
import type {
  CertificationScope,
  CertificationType,
  PartLifecycleStatus,
  PartSupplierRole,
  SupplierRiskTier,
  SupplierStatus,
} from '../../api/schemas';
import { formatDisplayError } from '../../lib/format';
import { Select } from '../../components/Select';
import { UserPicker } from '../../components/UserPicker';
import { Field, RegistryModal } from './RegistryModal';
import {
  CERTIFICATION_SCOPE_OPTIONS,
  CERTIFICATION_TYPE_OPTIONS,
  PART_LIFECYCLE_OPTIONS,
  PART_SUPPLIER_ROLE_OPTIONS,
  SUPPLIER_RISK_OPTIONS,
  SUPPLIER_STATUS_OPTIONS,
  createCertificationDraft,
  createPartDraft,
  createSupplierDraft,
  newRegistryIdempotencyKey,
  validateCertificationDraft,
  validatePartDraft,
  validateSupplierDraft,
  type CertificationDraft,
  type CertificationTargetInit,
  type PartDraft,
  type PartSupplierDraftItem,
  type RegistryTab,
  type SupplierDraft,
} from './registry-model';

export interface AddRecordModalProps {
  tab: RegistryTab;
  apiClient?: RegistryApiClient;
  ownerId: string;
  ownerNames?: Record<string, string>;
  initialCertTarget?: CertificationTargetInit;
  onClose: () => void;
  onCreated: (message: string) => void;
}

const ENTITY_NOUN: Record<RegistryTab, string> = {
  parts: 'part',
  suppliers: 'supplier',
  certifications: 'certificate',
};

const ENTITY_LABEL: Record<RegistryTab, string> = {
  parts: 'Part',
  suppliers: 'Supplier',
  certifications: 'Certificate',
};

/**
 * Add-record modal for the active registry tab (04-registry.md). The server confirms the
 * write before the list, tab counts, and watchlist refresh; validation errors stay inline.
 */
export function AddRecordModal({
  tab,
  apiClient,
  ownerId,
  ownerNames = {},
  initialCertTarget,
  onClose,
  onCreated,
}: AddRecordModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();

  const [partDraft, setPartDraft] = useState<PartDraft>(() => createPartDraft(ownerId));
  const [supplierLinks, setSupplierLinks] = useState<PartSupplierDraftItem[]>([]);
  const [supplierDraft, setSupplierDraft] = useState<SupplierDraft>(() =>
    createSupplierDraft(ownerId),
  );
  const [certificationDraft, setCertificationDraft] = useState<CertificationDraft>(() =>
    createCertificationDraft(initialCertTarget),
  );
  const [verifyNow, setVerifyNow] = useState(false);
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const activeOwnerId = tab === 'parts' ? partDraft.ownerId : supplierDraft.ownerId;
  const ownerDisplayQuery = useQuery({
    queryKey: ['resolveUsers', 'add-record', activeOwnerId],
    queryFn: () =>
      client.resolveUsers ? client.resolveUsers([activeOwnerId]) : Promise.resolve({}),
    enabled:
      (tab === 'parts' || tab === 'suppliers') &&
      Boolean(activeOwnerId) &&
      !ownerNames[activeOwnerId] &&
      !pickedNames[activeOwnerId] &&
      Boolean(client.resolveUsers),
  });
  const resolvedOwnerNames: Record<string, string> = {
    ...ownerNames,
    ...(ownerDisplayQuery.data ?? {}),
    ...pickedNames,
  };

  const targetParts = useQuery({
    queryKey: registryPartsQueryKey({ limit: 100, purpose: 'certificate-target' }),
    queryFn: () => client.listParts({ limit: 100 }),
    enabled: tab === 'certifications',
  });
  const targetSuppliers = useQuery({
    queryKey: registrySuppliersQueryKey({ limit: 100, purpose: 'certificate-target' }),
    queryFn: () => client.listSuppliers({ limit: 100 }),
    enabled: tab === 'certifications' || tab === 'parts',
  });

  const partOptions = (targetParts.data?.items ?? []).map((item) => ({
    value: item.id,
    label: `${item.partNumber} · ${item.name}`,
  }));
  const supplierOptions = (targetSuppliers.data?.items ?? []).map((item) => ({
    value: item.id,
    label: `${item.supplierCode} · ${item.name}`,
  }));

  const mutation = useMutation({
    mutationFn: async () => {
      if (tab === 'parts') {
        const createdPart = await client.createPart({
          ...partDraft,
          description: partDraft.description.trim() || undefined,
          idempotencyKey: newRegistryIdempotencyKey('create-part'),
        });
        const uniqueLinks = supplierLinks.filter(
          (link, index, list) =>
            link.supplierId &&
            list.findIndex((candidate) => candidate.supplierId === link.supplierId) === index,
        );
        for (const link of uniqueLinks) {
          await client.linkSupplier({
            partId: createdPart.id,
            supplierId: link.supplierId,
            role: link.role,
            status: 'active',
            idempotencyKey: newRegistryIdempotencyKey('create-part-link'),
          });
        }
        return createdPart;
      }
      if (tab === 'suppliers') {
        return client.createSupplier({
          ...supplierDraft,
          contactName: supplierDraft.contactName.trim() || undefined,
          contactEmail: supplierDraft.contactEmail.trim() || undefined,
          idempotencyKey: newRegistryIdempotencyKey('create-supplier'),
        });
      }
      const created = await client.createCertification({
        certificationType: certificationDraft.certificationType,
        certificateNumber: certificationDraft.certificateNumber,
        scope: certificationDraft.scope,
        ...(certificationDraft.scope === 'part' && certificationDraft.partId
          ? { partId: certificationDraft.partId }
          : {}),
        ...(certificationDraft.scope === 'supplier' && certificationDraft.supplierId
          ? { supplierId: certificationDraft.supplierId }
          : {}),
        issuedAt: certificationDraft.issuedAt,
        expiresAt: certificationDraft.expiresAt,
        ...(certificationDraft.evidenceUrl.trim()
          ? { evidenceUrl: certificationDraft.evidenceUrl.trim() }
          : {}),
        idempotencyKey: newRegistryIdempotencyKey('create-certification'),
      });
      if (verifyNow && certificationDraft.evidenceUrl.trim() && client.verifyCertification) {
        return client.verifyCertification({
          certificationId: created.id,
          idempotencyKey: newRegistryIdempotencyKey('verify-certification'),
        });
      }
      return created;
    },
    onSuccess: async () => {
      await invalidateRegistryWrites(queryClient);
      onCreated(`${ENTITY_LABEL[tab]} added.`);
      onClose();
    },
    onError: (error) => {
      setSubmitError(formatDisplayError(error, `Unable to add this ${ENTITY_NOUN[tab]}.`));
    },
  });

  function submit() {
    setSubmitError(null);
    if (tab === 'parts') {
      const nextErrors = validatePartDraft(partDraft);
      setErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) return;
    } else if (tab === 'suppliers') {
      const nextErrors = validateSupplierDraft(supplierDraft);
      setErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) return;
    } else {
      const nextErrors = validateCertificationDraft(certificationDraft);
      setErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) return;
    }
    mutation.mutate();
  }

  const busy = mutation.isPending;
  const noun = ENTITY_NOUN[tab];

  return (
    <RegistryModal
      title={`Add ${noun}`}
      description={`Add a ${noun} to the registry. Required fields are checked before anything is saved.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cp-btn cp-btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : `Add ${noun}`}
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

      {tab === 'parts' ? (
        <div className="cp-registry-form">
          <Field label="Part number" htmlFor="registry-part-number" error={errors.partNumber}>
            <input
              id="registry-part-number"
              className="cp-registry-input"
              value={partDraft.partNumber}
              aria-invalid={Boolean(errors.partNumber)}
              onChange={(event) =>
                setPartDraft((draft) => ({ ...draft, partNumber: event.target.value }))
              }
            />
          </Field>
          <Field label="Name" htmlFor="registry-part-name" error={errors.name}>
            <input
              id="registry-part-name"
              className="cp-registry-input"
              value={partDraft.name}
              aria-invalid={Boolean(errors.name)}
              onChange={(event) =>
                setPartDraft((draft) => ({ ...draft, name: event.target.value }))
              }
            />
          </Field>
          <Field label="Description" htmlFor="registry-part-description">
            <textarea
              id="registry-part-description"
              className="cp-registry-textarea"
              rows={3}
              value={partDraft.description}
              onChange={(event) =>
                setPartDraft((draft) => ({ ...draft, description: event.target.value }))
              }
            />
          </Field>
          <Field label="Lifecycle status" htmlFor="registry-part-lifecycle">
            <Select
              id="registry-part-lifecycle"
              value={partDraft.lifecycleStatus}
              options={PART_LIFECYCLE_OPTIONS}
              ariaLabel="Lifecycle status"
              onChange={(value) =>
                setPartDraft((draft) => ({
                  ...draft,
                  lifecycleStatus: value as PartLifecycleStatus,
                }))
              }
            />
          </Field>
          <Field label="Owner" htmlFor="registry-part-owner" error={errors.ownerId}>
            <UserPicker
              id="registry-part-owner"
              className="cp-registry-input cp-user-picker-input"
              value={partDraft.ownerId}
              displayValue={resolvedOwnerNames[partDraft.ownerId]}
              placeholder="Search Jira users by name…"
              searchUsers={client.searchUsers}
              onChange={(accountId) => setPartDraft((draft) => ({ ...draft, ownerId: accountId }))}
              onSelectUser={(user) =>
                setPickedNames((prev) => ({ ...prev, [user.accountId]: user.displayName }))
              }
            />
          </Field>
          <div className="cp-registry-field">
            <div className="cp-registry-section-heading-row">
              <span className="cp-registry-label">Suppliers (optional)</span>
              <button
                type="button"
                className="cp-btn cp-btn-secondary"
                disabled={targetSuppliers.isLoading || supplierOptions.length === 0}
                onClick={() =>
                  setSupplierLinks((prev) => [
                    ...prev,
                    {
                      supplierId:
                        supplierOptions.find(
                          (opt) => !prev.some((item) => item.supplierId === opt.value),
                        )?.value ?? '',
                      role: prev.length === 0 ? 'primary' : 'secondary',
                    },
                  ])
                }
              >
                Add supplier
              </button>
            </div>
            {supplierLinks.length === 0 ? (
              <p className="cp-registry-hint">
                {targetSuppliers.isLoading
                  ? 'Loading existing suppliers…'
                  : supplierOptions.length === 0
                    ? 'No existing suppliers yet. You can link one after creating suppliers.'
                    : 'Optionally link one or more existing suppliers to this part.'}
              </p>
            ) : (
              <div className="cp-registry-supplier-link-rows">
                {supplierLinks.map((link, index) => (
                  <div key={index} className="cp-registry-supplier-link-row">
                    <Select
                      id={`registry-part-supplier-${index}`}
                      value={link.supplierId}
                      options={supplierOptions}
                      placeholder="Select a supplier…"
                      ariaLabel={`Supplier ${index + 1}`}
                      onChange={(value) =>
                        setSupplierLinks((prev) =>
                          prev.map((item, idx) =>
                            idx === index ? { ...item, supplierId: value } : item,
                          ),
                        )
                      }
                    />
                    <Select
                      id={`registry-part-supplier-role-${index}`}
                      value={link.role}
                      options={PART_SUPPLIER_ROLE_OPTIONS}
                      ariaLabel={`Supplier ${index + 1} role`}
                      onChange={(value) =>
                        setSupplierLinks((prev) =>
                          prev.map((item, idx) =>
                            idx === index ? { ...item, role: value as PartSupplierRole } : item,
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="cp-btn cp-btn-ghost"
                      aria-label={`Remove supplier ${index + 1}`}
                      onClick={() =>
                        setSupplierLinks((prev) => prev.filter((_, idx) => idx !== index))
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'suppliers' ? (
        <div className="cp-registry-form">
          <Field label="Supplier code" htmlFor="registry-supplier-code" error={errors.supplierCode}>
            <input
              id="registry-supplier-code"
              className="cp-registry-input"
              value={supplierDraft.supplierCode}
              aria-invalid={Boolean(errors.supplierCode)}
              onChange={(event) =>
                setSupplierDraft((draft) => ({ ...draft, supplierCode: event.target.value }))
              }
            />
          </Field>
          <Field label="Name" htmlFor="registry-supplier-name" error={errors.name}>
            <input
              id="registry-supplier-name"
              className="cp-registry-input"
              value={supplierDraft.name}
              aria-invalid={Boolean(errors.name)}
              onChange={(event) =>
                setSupplierDraft((draft) => ({ ...draft, name: event.target.value }))
              }
            />
          </Field>
          <Field label="Status" htmlFor="registry-supplier-status">
            <Select
              id="registry-supplier-status"
              value={supplierDraft.status}
              options={SUPPLIER_STATUS_OPTIONS}
              ariaLabel="Supplier status"
              onChange={(value) =>
                setSupplierDraft((draft) => ({ ...draft, status: value as SupplierStatus }))
              }
            />
          </Field>
          <Field label="Risk tier" htmlFor="registry-supplier-risk">
            <Select
              id="registry-supplier-risk"
              value={supplierDraft.riskTier}
              options={SUPPLIER_RISK_OPTIONS}
              ariaLabel="Risk tier"
              onChange={(value) =>
                setSupplierDraft((draft) => ({ ...draft, riskTier: value as SupplierRiskTier }))
              }
            />
          </Field>
          <Field label="Owner" htmlFor="registry-supplier-owner" error={errors.ownerId}>
            <UserPicker
              id="registry-supplier-owner"
              className="cp-registry-input cp-user-picker-input"
              value={supplierDraft.ownerId}
              displayValue={resolvedOwnerNames[supplierDraft.ownerId]}
              placeholder="Search Jira users by name…"
              searchUsers={client.searchUsers}
              onChange={(accountId) =>
                setSupplierDraft((draft) => ({ ...draft, ownerId: accountId }))
              }
              onSelectUser={(user) =>
                setPickedNames((prev) => ({ ...prev, [user.accountId]: user.displayName }))
              }
            />
          </Field>
          <Field label="Contact name" htmlFor="registry-supplier-contact-name">
            <input
              id="registry-supplier-contact-name"
              className="cp-registry-input"
              value={supplierDraft.contactName}
              onChange={(event) =>
                setSupplierDraft((draft) => ({ ...draft, contactName: event.target.value }))
              }
            />
          </Field>
          <Field
            label="Contact email"
            htmlFor="registry-supplier-contact-email"
            error={errors.contactEmail}
          >
            <input
              id="registry-supplier-contact-email"
              type="email"
              className="cp-registry-input"
              value={supplierDraft.contactEmail}
              aria-invalid={Boolean(errors.contactEmail)}
              onChange={(event) =>
                setSupplierDraft((draft) => ({ ...draft, contactEmail: event.target.value }))
              }
            />
          </Field>
        </div>
      ) : null}

      {tab === 'certifications' ? (
        <div className="cp-registry-form">
          <Field
            label="Certificate type"
            htmlFor="registry-cert-type"
            error={errors.certificationType}
          >
            <Select
              id="registry-cert-type"
              value={certificationDraft.certificationType}
              options={CERTIFICATION_TYPE_OPTIONS}
              ariaLabel="Certificate type"
              onChange={(value) =>
                setCertificationDraft((draft) => ({
                  ...draft,
                  certificationType: value as CertificationType,
                }))
              }
            />
          </Field>
          <Field
            label="Certificate number"
            htmlFor="registry-cert-number"
            error={errors.certificateNumber}
          >
            <input
              id="registry-cert-number"
              className="cp-registry-input"
              value={certificationDraft.certificateNumber}
              aria-invalid={Boolean(errors.certificateNumber)}
              onChange={(event) =>
                setCertificationDraft((draft) => ({
                  ...draft,
                  certificateNumber: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="Scope" htmlFor="registry-cert-scope">
            <Select
              id="registry-cert-scope"
              value={certificationDraft.scope}
              options={CERTIFICATION_SCOPE_OPTIONS}
              ariaLabel="Certificate scope"
              onChange={(value) =>
                setCertificationDraft((draft) => ({
                  ...draft,
                  scope: value as CertificationScope,
                }))
              }
            />
          </Field>
          {certificationDraft.scope === 'supplier' ? (
            <Field label="Supplier" htmlFor="registry-cert-supplier" error={errors.supplierId}>
              <Select
                id="registry-cert-supplier"
                value={certificationDraft.supplierId}
                options={supplierOptions}
                placeholder={
                  targetSuppliers.isLoading ? 'Loading suppliers…' : 'Select a supplier…'
                }
                disabled={targetSuppliers.isLoading}
                ariaLabel="Supplier"
                onChange={(value) =>
                  setCertificationDraft((draft) => ({ ...draft, supplierId: value }))
                }
              />
            </Field>
          ) : null}
          {certificationDraft.scope === 'part' ? (
            <Field label="Part" htmlFor="registry-cert-part" error={errors.partId}>
              <Select
                id="registry-cert-part"
                value={certificationDraft.partId}
                options={partOptions}
                placeholder={targetParts.isLoading ? 'Loading parts…' : 'Select a part…'}
                disabled={targetParts.isLoading}
                ariaLabel="Part"
                onChange={(value) =>
                  setCertificationDraft((draft) => ({ ...draft, partId: value }))
                }
              />
            </Field>
          ) : null}
          <Field label="Issued on" htmlFor="registry-cert-issued" error={errors.issuedAt}>
            <input
              id="registry-cert-issued"
              type="date"
              className="cp-registry-input"
              value={certificationDraft.issuedAt}
              aria-invalid={Boolean(errors.issuedAt)}
              onChange={(event) =>
                setCertificationDraft((draft) => ({ ...draft, issuedAt: event.target.value }))
              }
            />
          </Field>
          <Field label="Expires on" htmlFor="registry-cert-expires" error={errors.expiresAt}>
            <input
              id="registry-cert-expires"
              type="date"
              className="cp-registry-input"
              value={certificationDraft.expiresAt}
              aria-invalid={Boolean(errors.expiresAt)}
              onChange={(event) =>
                setCertificationDraft((draft) => ({ ...draft, expiresAt: event.target.value }))
              }
            />
          </Field>
          <Field
            label="Evidence URL"
            htmlFor="registry-cert-evidence"
            error={errors.evidenceUrl}
            hint="Link to the stored certificate or its controlled document."
          >
            <input
              id="registry-cert-evidence"
              type="url"
              className="cp-registry-input"
              value={certificationDraft.evidenceUrl}
              aria-invalid={Boolean(errors.evidenceUrl)}
              onChange={(event) => {
                const nextUrl = event.target.value;
                setCertificationDraft((draft) => ({ ...draft, evidenceUrl: nextUrl }));
                if (!nextUrl.trim()) {
                  setVerifyNow(false);
                }
              }}
            />
          </Field>
          {certificationDraft.evidenceUrl.trim() ? (
            <div className="cp-registry-checkbox-field">
              <label className="cp-registry-checkbox-label" htmlFor="registry-cert-verify-now">
                <input
                  id="registry-cert-verify-now"
                  type="checkbox"
                  className="cp-registry-checkbox"
                  checked={verifyNow}
                  onChange={(event) => setVerifyNow(event.target.checked)}
                />
                <span>Verify this certificate now</span>
              </label>
              <span className="cp-registry-hint">
                Confirm you reviewed the attached evidence so the certificate is marked verified
                immediately.
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </RegistryModal>
  );
}
