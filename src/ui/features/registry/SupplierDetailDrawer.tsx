import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { registrySupplierQueryKey } from '../../api/queries';
import { formatDisplayError, formatLabel } from '../../lib/format';
import type { SupplierRecord } from '../../api/schemas';
import { SemanticIcon } from '../../components/icons';
import { StatusBadge } from '../../components/StatusBadge';
import { useAppContext } from '../../hooks/useAppContext';
import {
  certificationBadgeStatus,
  certificationStatusLabel,
  certificationTypeLabel,
  formatDateOnly,
  partLifecycleBadgeStatus,
  riskTierIcon,
  supplierStatusBadgeStatus,
} from './registry-model';
import { AttachBackingModal } from './AttachBackingModal';
import { BackingRecordPanel } from './BackingRecordPanel';
import { EditRecordModal } from './EditRecordModal';
import { RegistryDrawer } from './RegistryDrawer';

export interface SupplierDetailDrawerProps {
  supplierId: string;
  apiClient?: RegistryApiClient;
  ownerNames: Record<string, string>;
  onClose: () => void;
  onAddCertificate?: (supplier: SupplierRecord) => void;
  onOpenCertification: (certificationId: string) => void;
  onBackingAttached?: (message: string) => void;
}

/**
 * Supplier detail drawer: code, status, risk tier, backing record, linked parts, and
 * certifications (FEAT-009, FEAT-010). An at-risk supplier surfaces its expired-certificate
 * state, and the backing panel offers attach/replace without changing the record's links.
 */
export function SupplierDetailDrawer({
  supplierId,
  apiClient,
  ownerNames,
  onClose,
  onAddCertificate,
  onOpenCertification,
  onBackingAttached,
}: SupplierDetailDrawerProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const host = useAppContext();
  const [attachOpen, setAttachOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const query = useQuery({
    queryKey: registrySupplierQueryKey(supplierId),
    queryFn: () => client.getSupplier(supplierId),
  });

  const detail = query.data;

  return (
    <>
      <RegistryDrawer
        title="Supplier detail"
        subtitle={
          detail
            ? `${detail.supplier.supplierCode} · ${detail.supplier.name}`
            : 'Loading supplier record'
        }
        onClose={onClose}
      >
        {query.isLoading ? (
          <div
            className="cp-registry-skeleton-stack"
            role="status"
            aria-label="Loading supplier record"
          >
            <div className="cp-registry-skeleton" />
            <div className="cp-registry-skeleton" />
            <div className="cp-registry-skeleton" />
          </div>
        ) : query.isError ? (
          <div className="cp-registry-banner cp-registry-banner--error" role="alert">
            <p className="cp-registry-banner-text">
              {formatDisplayError(query.error, 'Unable to load this supplier.')}
            </p>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => void query.refetch()}
            >
              Retry
            </button>
          </div>
        ) : detail ? (
          <div className="cp-registry-detail">
            {detail.atRisk ? (
              <div className="cp-registry-banner cp-registry-banner--warning" role="status">
                <StatusBadge status="stale" label="At risk" />
                <p className="cp-registry-banner-text">
                  At least one certificate for this supplier has expired. Renew it before the next
                  PPAP or change review.
                </p>
              </div>
            ) : null}

            <section className="cp-registry-detail-section" aria-label="Supplier summary">
              <div className="cp-registry-detail-kicker">Supplier</div>
              <div className="cp-registry-detail-title-row">
                <span className="cp-registry-mono cp-registry-detail-id">
                  {detail.supplier.supplierCode}
                </span>
                <StatusBadge
                  status={supplierStatusBadgeStatus(detail.supplier.status)}
                  label={formatLabel(detail.supplier.status)}
                />
                <span className="cp-registry-risk">
                  <SemanticIcon name={riskTierIcon(detail.supplier.riskTier)} size="sm" />
                  <span>{formatLabel(detail.supplier.riskTier)} risk</span>
                </span>
              </div>
              <p className="cp-registry-detail-name">{detail.supplier.name}</p>
              <dl className="cp-registry-meta">
                <div>
                  <dt>Owner</dt>
                  <dd>{ownerNames[detail.supplier.ownerId] ?? detail.supplier.ownerId}</dd>
                </div>
                {detail.supplier.contactName ? (
                  <div>
                    <dt>Contact</dt>
                    <dd>{detail.supplier.contactName}</dd>
                  </div>
                ) : null}
                {detail.supplier.contactEmail ? (
                  <div>
                    <dt>Contact email</dt>
                    <dd>
                      <a
                        className="cp-registry-external-link"
                        href={`mailto:${detail.supplier.contactEmail}`}
                      >
                        {detail.supplier.contactEmail}
                      </a>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>

            <BackingRecordPanel
              backing={detail.backing}
              siteUrl={host.siteUrl}
              onAttach={() => setAttachOpen(true)}
            />

            <section
              className="cp-registry-detail-section"
              aria-labelledby="supplier-parts-heading"
            >
              <h3 id="supplier-parts-heading" className="cp-registry-section-heading">
                Linked parts
              </h3>
              {detail.parts.length === 0 ? (
                <p className="cp-registry-detail-copy">No parts are linked to this supplier.</p>
              ) : (
                <ul className="cp-registry-link-list">
                  {detail.parts.map((part) => (
                    <li key={part.id} className="cp-registry-link-row">
                      <div>
                        <p className="cp-registry-link-title">{part.partName}</p>
                        <p className="cp-registry-link-meta">
                          <span className="cp-registry-mono">{part.partNumber}</span>
                          <span>·</span>
                          <span>{formatLabel(part.role)}</span>
                        </p>
                      </div>
                      <StatusBadge
                        status={partLifecycleBadgeStatus(part.lifecycleStatus)}
                        label={formatLabel(part.lifecycleStatus)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section
              className="cp-registry-detail-section"
              aria-labelledby="supplier-certifications-heading"
            >
              <div className="cp-registry-section-heading-row">
                <h3 id="supplier-certifications-heading" className="cp-registry-section-heading">
                  Certifications
                </h3>
                {onAddCertificate ? (
                  <button
                    type="button"
                    className="cp-btn cp-btn-secondary"
                    onClick={() => onAddCertificate(detail.supplier)}
                  >
                    Add certificate
                  </button>
                ) : null}
              </div>
              {detail.certifications.length === 0 ? (
                <div className="cp-registry-missing">
                  <StatusBadge status="missing" label="Missing" />
                  <p className="cp-registry-detail-copy">
                    This supplier has no certificate on record. Add the required certificate to
                    clear the Missing state.
                  </p>
                  {onAddCertificate ? (
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      onClick={() => onAddCertificate(detail.supplier)}
                    >
                      Add certificate
                    </button>
                  ) : null}
                </div>
              ) : (
                <ul className="cp-registry-link-list">
                  {detail.certifications.map((certification) => (
                    <li key={certification.id} className="cp-registry-link-row">
                      <button
                        type="button"
                        className="cp-registry-link-button"
                        onClick={() => onOpenCertification(certification.id)}
                      >
                        <span>{certificationTypeLabel(certification.certificationType)}</span>
                        <span className="cp-registry-mono">{certification.certificateNumber}</span>
                        <span className="cp-registry-link-meta">
                          {formatDateOnly(certification.expiresAt)}
                        </span>
                      </button>
                      <StatusBadge
                        status={certificationBadgeStatus(certification.effectiveStatus)}
                        label={certificationStatusLabel(certification.effectiveStatus)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="cp-registry-drawer-actions">
              {client.updateSupplier ? (
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  onClick={() => setEditOpen(true)}
                >
                  Edit supplier
                </button>
              ) : null}
              <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : null}
      </RegistryDrawer>

      {attachOpen && detail ? (
        <AttachBackingModal
          target={{
            type: 'supplier',
            id: detail.supplier.id,
            label: `${detail.supplier.supplierCode} · ${detail.supplier.name}`,
          }}
          backing={detail.backing}
          apiClient={client}
          onClose={() => setAttachOpen(false)}
          onAttached={(message) => {
            setAttachOpen(false);
            onBackingAttached?.(message);
          }}
        />
      ) : null}

      {editOpen && detail ? (
        <EditRecordModal
          target={{ kind: 'supplier', supplier: detail.supplier }}
          apiClient={client}
          ownerNames={ownerNames}
          onClose={() => setEditOpen(false)}
          onUpdated={(message) => {
            setEditOpen(false);
            onBackingAttached?.(message);
          }}
        />
      ) : null}
    </>
  );
}
