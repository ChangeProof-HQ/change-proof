import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import {
  invalidateRegistryWrites,
  registryPartsQueryKey,
  registrySuppliersQueryKey,
} from '../../api/queries';
import type {
  CertificationRecord,
  CertificationScope,
  CertificationType,
  PartLifecycleStatus,
  PartRecord,
  SupplierRecord,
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
  SUPPLIER_RISK_OPTIONS,
  SUPPLIER_STATUS_OPTIONS,
  createCertificationDraftFromRecord,
  createPartDraftFromRecord,
  createSupplierDraftFromRecord,
  newRegistryIdempotencyKey,
  validateCertificationDraft,
  validatePartDraft,
  validateSupplierDraft,
  type CertificationDraft,
  type PartDraft,
  type SupplierDraft,
} from './registry-model';

export type EditRecordTarget =
  | { kind: 'part'; part: PartRecord }
  | { kind: 'supplier'; supplier: SupplierRecord }
  | { kind: 'certification'; certification: CertificationRecord };

export interface EditRecordModalProps {
  target: EditRecordTarget;
  apiClient?: RegistryApiClient;
  ownerNames?: Record<string, string>;
  onClose: () => void;
  onUpdated: (message: string) => void;
}

const TARGET_LABEL: Record<EditRecordTarget['kind'], string> = {
  part: 'part',
  supplier: 'supplier',
  certification: 'certificate',
};

/**
 * Edit-record modal for parts, suppliers, and non-superseded certifications (04-registry.md,
 * FEAT-009, FEAT-010). Server validation and audit guardrails remain authoritative.
 */
export function EditRecordModal({
  target,
  apiClient,
  ownerNames = {},
  onClose,
  onUpdated,
}: EditRecordModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();

  const [partDraft, setPartDraft] = useState<PartDraft>(() =>
    target.kind === 'part' ? createPartDraftFromRecord(target.part) : createPartDraftFromRecord({
      id: '',
      partNumber: '',
      name: '',
      lifecycleStatus: 'active',
      ownerId: '',
      createdAt: '',
      updatedAt: '',
    }),
  );
  const [supplierDraft, setSupplierDraft] = useState<SupplierDraft>(() =>
    target.kind === 'supplier'
      ? createSupplierDraftFromRecord(target.supplier)
      : createSupplierDraftFromRecord({
          id: '',
          supplierCode: '',
          name: '',
          status: 'approved',
          riskTier: 'medium',
          ownerId: '',
          createdAt: '',
          updatedAt: '',
        }),
  );
  const [certificationDraft, setCertificationDraft] = useState<CertificationDraft>(() =>
    target.kind === 'certification'
      ? createCertificationDraftFromRecord(target.certification)
      : {
          certificationType: 'iso_9001',
          certificateNumber: '',
          scope: 'supplier',
          partId: '',
          supplierId: '',
          issuedAt: '',
          expiresAt: '',
          evidenceUrl: '',
        },
  );
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const activeOwnerId = target.kind === 'part' ? partDraft.ownerId : supplierDraft.ownerId;
  const ownerDisplayQuery = useQuery({
    queryKey: ['resolveUsers', 'edit-record', activeOwnerId],
    queryFn: () =>
      client.resolveUsers ? client.resolveUsers([activeOwnerId]) : Promise.resolve({}),
    enabled:
      (target.kind === 'part' || target.kind === 'supplier') &&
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
    enabled: target.kind === 'certification',
  });
  const targetSuppliers = useQuery({
    queryKey: registrySuppliersQueryKey({ limit: 100, purpose: 'certificate-target' }),
    queryFn: () => client.listSuppliers({ limit: 100 }),
    enabled: target.kind === 'certification',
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
      if (target.kind === 'part') {
        if (!client.updatePart) {
          throw new Error('Updating parts is not available.');
        }
        return client.updatePart({
          partId: target.part.id,
          partNumber: partDraft.partNumber,
          name: partDraft.name,
          description: partDraft.description.trim() || null,
          lifecycleStatus: partDraft.lifecycleStatus,
          ownerId: partDraft.ownerId,
          idempotencyKey: newRegistryIdempotencyKey('update-part'),
        });
      }
      if (target.kind === 'supplier') {
        if (!client.updateSupplier) {
          throw new Error('Updating suppliers is not available.');
        }
        return client.updateSupplier({
          supplierId: target.supplier.id,
          supplierCode: supplierDraft.supplierCode,
          name: supplierDraft.name,
          status: supplierDraft.status,
          riskTier: supplierDraft.riskTier,
          ownerId: supplierDraft.ownerId,
          contactName: supplierDraft.contactName.trim() || null,
          contactEmail: supplierDraft.contactEmail.trim() || null,
          idempotencyKey: newRegistryIdempotencyKey('update-supplier'),
        });
      }
      if (!client.updateCertification) {
        throw new Error('Updating certificates is not available.');
      }
      return client.updateCertification({
        certificationId: target.certification.id,
        certificationType: certificationDraft.certificationType,
        certificateNumber: certificationDraft.certificateNumber,
        scope: certificationDraft.scope,
        partId:
          certificationDraft.scope === 'part' && certificationDraft.partId
            ? certificationDraft.partId
            : null,
        supplierId:
          certificationDraft.scope === 'supplier' && certificationDraft.supplierId
            ? certificationDraft.supplierId
            : null,
        issuedAt: certificationDraft.issuedAt,
        expiresAt: certificationDraft.expiresAt,
        evidenceUrl: certificationDraft.evidenceUrl.trim() || null,
        idempotencyKey: newRegistryIdempotencyKey('update-certification'),
      });
    },
    onSuccess: async () => {
      await invalidateRegistryWrites(queryClient, {
        ...(target.kind === 'part' ? { partId: target.part.id } : {}),
        ...(target.kind === 'supplier' ? { supplierId: target.supplier.id } : {}),
        ...(target.kind === 'certification' ? { certificationId: target.certification.id } : {}),
      });
      onUpdated(
        `${TARGET_LABEL[target.kind].charAt(0).toUpperCase()}${TARGET_LABEL[target.kind].slice(1)} updated.`,
      );
      onClose();
    },
    onError: (error) => {
      setSubmitError(
        formatDisplayError(error, `Unable to update this ${TARGET_LABEL[target.kind]}.`),
      );
    },
  });

  function submit() {
    setSubmitError(null);
    if (target.kind === 'part') {
      const nextErrors = validatePartDraft(partDraft);
      setErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) return;
    } else if (target.kind === 'supplier') {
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
  const noun = TARGET_LABEL[target.kind];

  return (
    <RegistryModal
      title={`Edit ${noun}`}
      description={`Update this ${noun} record. Changes are validated before saving.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cp-btn cp-btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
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

      {target.kind === 'part' ? (
        <div className="cp-registry-form">
          <Field label="Part number" htmlFor="edit-part-number" error={errors.partNumber}>
            <input
              id="edit-part-number"
              className="cp-registry-input"
              value={partDraft.partNumber}
              aria-invalid={Boolean(errors.partNumber)}
              onChange={(event) =>
                setPartDraft((draft) => ({ ...draft, partNumber: event.target.value }))
              }
            />
          </Field>
          <Field label="Name" htmlFor="edit-part-name" error={errors.name}>
            <input
              id="edit-part-name"
              className="cp-registry-input"
              value={partDraft.name}
              aria-invalid={Boolean(errors.name)}
              onChange={(event) =>
                setPartDraft((draft) => ({ ...draft, name: event.target.value }))
              }
            />
          </Field>
          <Field label="Description" htmlFor="edit-part-description">
            <textarea
              id="edit-part-description"
              className="cp-registry-textarea"
              rows={3}
              value={partDraft.description}
              onChange={(event) =>
                setPartDraft((draft) => ({ ...draft, description: event.target.value }))
              }
            />
          </Field>
          <Field label="Lifecycle status" htmlFor="edit-part-lifecycle">
            <Select
              id="edit-part-lifecycle"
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
          <Field label="Owner" htmlFor="edit-part-owner" error={errors.ownerId}>
            <UserPicker
              id="edit-part-owner"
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
        </div>
      ) : null}

      {target.kind === 'supplier' ? (
        <div className="cp-registry-form">
          <Field label="Supplier code" htmlFor="edit-supplier-code" error={errors.supplierCode}>
            <input
              id="edit-supplier-code"
              className="cp-registry-input"
              value={supplierDraft.supplierCode}
              aria-invalid={Boolean(errors.supplierCode)}
              onChange={(event) =>
                setSupplierDraft((draft) => ({ ...draft, supplierCode: event.target.value }))
              }
            />
          </Field>
          <Field label="Name" htmlFor="edit-supplier-name" error={errors.name}>
            <input
              id="edit-supplier-name"
              className="cp-registry-input"
              value={supplierDraft.name}
              aria-invalid={Boolean(errors.name)}
              onChange={(event) =>
                setSupplierDraft((draft) => ({ ...draft, name: event.target.value }))
              }
            />
          </Field>
          <Field label="Status" htmlFor="edit-supplier-status">
            <Select
              id="edit-supplier-status"
              value={supplierDraft.status}
              options={SUPPLIER_STATUS_OPTIONS}
              ariaLabel="Supplier status"
              onChange={(value) =>
                setSupplierDraft((draft) => ({ ...draft, status: value as SupplierStatus }))
              }
            />
          </Field>
          <Field label="Risk tier" htmlFor="edit-supplier-risk">
            <Select
              id="edit-supplier-risk"
              value={supplierDraft.riskTier}
              options={SUPPLIER_RISK_OPTIONS}
              ariaLabel="Risk tier"
              onChange={(value) =>
                setSupplierDraft((draft) => ({ ...draft, riskTier: value as SupplierRiskTier }))
              }
            />
          </Field>
          <Field label="Owner" htmlFor="edit-supplier-owner" error={errors.ownerId}>
            <UserPicker
              id="edit-supplier-owner"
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
          <Field label="Contact name" htmlFor="edit-supplier-contact-name">
            <input
              id="edit-supplier-contact-name"
              className="cp-registry-input"
              value={supplierDraft.contactName}
              onChange={(event) =>
                setSupplierDraft((draft) => ({ ...draft, contactName: event.target.value }))
              }
            />
          </Field>
          <Field
            label="Contact email"
            htmlFor="edit-supplier-contact-email"
            error={errors.contactEmail}
          >
            <input
              id="edit-supplier-contact-email"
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

      {target.kind === 'certification' ? (
        <div className="cp-registry-form">
          <Field
            label="Certificate type"
            htmlFor="edit-cert-type"
            error={errors.certificationType}
          >
            <Select
              id="edit-cert-type"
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
            htmlFor="edit-cert-number"
            error={errors.certificateNumber}
          >
            <input
              id="edit-cert-number"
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
          <Field label="Scope" htmlFor="edit-cert-scope">
            <Select
              id="edit-cert-scope"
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
            <Field label="Supplier" htmlFor="edit-cert-supplier" error={errors.supplierId}>
              <Select
                id="edit-cert-supplier"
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
            <Field label="Part" htmlFor="edit-cert-part" error={errors.partId}>
              <Select
                id="edit-cert-part"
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
          <Field label="Issued on" htmlFor="edit-cert-issued" error={errors.issuedAt}>
            <input
              id="edit-cert-issued"
              type="date"
              className="cp-registry-input"
              value={certificationDraft.issuedAt}
              aria-invalid={Boolean(errors.issuedAt)}
              onChange={(event) =>
                setCertificationDraft((draft) => ({ ...draft, issuedAt: event.target.value }))
              }
            />
          </Field>
          <Field label="Expires on" htmlFor="edit-cert-expires" error={errors.expiresAt}>
            <input
              id="edit-cert-expires"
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
            htmlFor="edit-cert-evidence"
            error={errors.evidenceUrl}
            hint="Link to the stored certificate or its controlled document."
          >
            <input
              id="edit-cert-evidence"
              type="url"
              className="cp-registry-input"
              value={certificationDraft.evidenceUrl}
              aria-invalid={Boolean(errors.evidenceUrl)}
              onChange={(event) =>
                setCertificationDraft((draft) => ({ ...draft, evidenceUrl: event.target.value }))
              }
            />
          </Field>
        </div>
      ) : null}
    </RegistryModal>
  );
}
