import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { registryPartQueryKey } from '../../api/queries';
import { formatDisplayError, formatLabel } from '../../lib/format';
import type { PartRecord } from '../../api/schemas';
import { StatusBadge } from '../../components/StatusBadge';
import { useAppContext } from '../../hooks/useAppContext';
import {
  certificationTypeLabel,
  formatDateOnly,
  partLifecycleBadgeStatus,
  supplierStatusBadgeStatus,
} from './registry-model';
import { AttachBackingModal } from './AttachBackingModal';
import { BackingRecordPanel } from './BackingRecordPanel';
import { RegistryDrawer } from './RegistryDrawer';

export interface PartDetailDrawerProps {
  partId: string;
  apiClient?: RegistryApiClient;
  ownerNames: Record<string, string>;
  onClose: () => void;
  onLinkSupplier: (part: PartRecord) => void;
  onOpenCertification: (certificationId: string) => void;
  onBackingAttached?: (message: string) => void;
}

/**
 * Part detail drawer: the part, its supplier links, certifications, and open changes
 * (FEAT-009, 04-registry.md). A part without a supplier still renders and explains the
 * Missing supplier gap.
 */
export function PartDetailDrawer({
  partId,
  apiClient,
  ownerNames,
  onClose,
  onLinkSupplier,
  onOpenCertification,
  onBackingAttached,
}: PartDetailDrawerProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const host = useAppContext();
  const [attachOpen, setAttachOpen] = useState(false);
  const query = useQuery({
    queryKey: registryPartQueryKey(partId),
    queryFn: () => client.getPart(partId),
  });

  const detail = query.data;

  return (
    <>
      <RegistryDrawer
        title="Part detail"
        subtitle={
          detail ? `${detail.part.partNumber} · ${detail.part.name}` : 'Loading part record'
        }
        onClose={onClose}
      >
        {query.isLoading ? (
          <div
            className="cp-registry-skeleton-stack"
            role="status"
            aria-label="Loading part record"
          >
            <div className="cp-registry-skeleton" />
            <div className="cp-registry-skeleton" />
            <div className="cp-registry-skeleton" />
          </div>
        ) : query.isError ? (
          <div className="cp-registry-banner cp-registry-banner--error" role="alert">
            <p className="cp-registry-banner-text">
              {formatDisplayError(query.error, 'Unable to load this part.')}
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
            <section className="cp-registry-detail-section" aria-label="Part summary">
              <div className="cp-registry-detail-kicker">Part</div>
              <div className="cp-registry-detail-title-row">
                <span className="cp-registry-mono cp-registry-detail-id">
                  {detail.part.partNumber}
                </span>
                <StatusBadge
                  status={partLifecycleBadgeStatus(detail.part.lifecycleStatus)}
                  label={formatLabel(detail.part.lifecycleStatus)}
                />
              </div>
              <p className="cp-registry-detail-name">{detail.part.name}</p>
              {detail.part.description ? (
                <p className="cp-registry-detail-copy">{detail.part.description}</p>
              ) : null}
              <dl className="cp-registry-meta">
                <div>
                  <dt>Owner</dt>
                  <dd>{ownerNames[detail.part.ownerId] ?? detail.part.ownerId}</dd>
                </div>
              </dl>
            </section>

            <BackingRecordPanel
              backing={detail.backing}
              siteUrl={host.siteUrl}
              onAttach={() => setAttachOpen(true)}
            />

            <section
              className="cp-registry-detail-section"
              aria-labelledby="part-suppliers-heading"
            >
              <div className="cp-registry-section-heading-row">
                <h3 id="part-suppliers-heading" className="cp-registry-section-heading">
                  Suppliers
                </h3>
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  onClick={() => onLinkSupplier(detail.part)}
                >
                  Link supplier
                </button>
              </div>
              {detail.missingSupplier ? (
                <div className="cp-registry-missing">
                  <StatusBadge status="missing" label="Missing supplier" />
                  <p className="cp-registry-detail-copy">
                    This part has no supplier linked. It still scans; the gap is reported as Missing
                    supplier until a supplier is linked.
                  </p>
                </div>
              ) : (
                <ul className="cp-registry-link-list">
                  {detail.suppliers.map((supplier) => (
                    <li key={supplier.id} className="cp-registry-link-row">
                      <div>
                        <p className="cp-registry-link-title">{supplier.supplierName}</p>
                        <p className="cp-registry-link-meta">
                          <span className="cp-registry-mono">{supplier.supplierCode}</span>
                          <span>·</span>
                          <span>{formatLabel(supplier.role)}</span>
                          {supplier.approvedAt ? (
                            <>
                              <span>·</span>
                              <span>Approved {formatDateOnly(supplier.approvedAt)}</span>
                            </>
                          ) : null}
                        </p>
                      </div>
                      <div className="cp-registry-badge-row">
                        <StatusBadge
                          status={supplierStatusBadgeStatus(supplier.supplierStatus)}
                          label={formatLabel(supplier.supplierStatus)}
                        />
                        <StatusBadge
                          status={supplier.status === 'active' ? 'complete' : 'unknown'}
                          label={formatLabel(supplier.status)}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section
              className="cp-registry-detail-section"
              aria-labelledby="part-certifications-heading"
            >
              <h3 id="part-certifications-heading" className="cp-registry-section-heading">
                Certifications
              </h3>
              {detail.certifications.length === 0 ? (
                <p className="cp-registry-detail-copy">
                  No certificates are recorded for this part.
                </p>
              ) : (
                <ul className="cp-registry-link-list">
                  {detail.certifications.map((certification) => (
                    <li key={certification.id}>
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
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="cp-registry-detail-section" aria-labelledby="part-changes-heading">
              <h3 id="part-changes-heading" className="cp-registry-section-heading">
                Open changes
              </h3>
              {detail.openChanges.length === 0 ? (
                <p className="cp-registry-detail-copy">No open changes reference this part.</p>
              ) : (
                <ul className="cp-registry-link-list">
                  {detail.openChanges.map((change) => (
                    <li key={change.id} className="cp-registry-link-row">
                      <div>
                        <Link
                          className="cp-registry-change-link"
                          to={`/changes/${encodeURIComponent(change.jiraIssueKey)}`}
                        >
                          {change.jiraIssueKey}
                        </Link>
                        <p className="cp-registry-link-title">{change.title}</p>
                      </div>
                      <span className="cp-registry-link-meta">{formatLabel(change.status)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="cp-registry-drawer-actions">
              <button
                type="button"
                className="cp-btn cp-btn-primary"
                onClick={() => onLinkSupplier(detail.part)}
              >
                Link supplier
              </button>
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
            type: 'part',
            id: detail.part.id,
            label: `${detail.part.partNumber} · ${detail.part.name}`,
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
    </>
  );
}
