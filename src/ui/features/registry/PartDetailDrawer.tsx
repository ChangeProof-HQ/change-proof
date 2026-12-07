import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { invalidateRegistryWrites, registryPartQueryKey } from '../../api/queries';
import { formatDisplayError, formatLabel } from '../../lib/format';
import type { LinkedSupplier, PartRecord } from '../../api/schemas';
import { ConfirmationDialog } from '../../components/dialogs/ConfirmationDialog';
import { StatusBadge } from '../../components/StatusBadge';
import { useAppContext } from '../../hooks/useAppContext';
import {
  certificationTypeLabel,
  formatDateOnly,
  newRegistryIdempotencyKey,
  partLifecycleBadgeStatus,
  supplierStatusBadgeStatus,
} from './registry-model';
import { AttachBackingModal } from './AttachBackingModal';
import { BackingRecordPanel } from './BackingRecordPanel';
import { EditRecordModal } from './EditRecordModal';
import { RegistryDrawer } from './RegistryDrawer';

export interface PartDetailDrawerProps {
  partId: string;
  apiClient?: RegistryApiClient;
  ownerNames: Record<string, string>;
  onClose: () => void;
  onLinkSupplier: (part: PartRecord) => void;
  onAddCertificate?: (part: PartRecord) => void;
  onOpenCertification: (certificationId: string) => void;
  onBackingAttached?: (message: string) => void;
  onNotify?: (message: string, variant?: 'success' | 'info' | 'error') => void;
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
  onAddCertificate,
  onOpenCertification,
  onBackingAttached,
  onNotify,
}: PartDetailDrawerProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();
  const host = useAppContext();
  const [attachOpen, setAttachOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<LinkedSupplier | null>(null);
  const query = useQuery({
    queryKey: registryPartQueryKey(partId),
    queryFn: () => client.getPart(partId),
  });

  const detail = query.data;

  const unlinkMutation = useMutation({
    mutationFn: (link: LinkedSupplier) => {
      if (!client.unlinkSupplier) {
        return Promise.reject(new Error('Unlinking suppliers is not available.'));
      }
      return client.unlinkSupplier({
        linkId: link.id,
        idempotencyKey: newRegistryIdempotencyKey('unlink-supplier'),
      });
    },
    onSuccess: async (_result, link) => {
      await invalidateRegistryWrites(queryClient, {
        partId,
        supplierId: link.supplierId,
      });
      setUnlinkTarget(null);
      const notify = onNotify ?? onBackingAttached;
      notify?.(`Unlinked ${link.supplierName} from this part.`);
    },
    onError: (error) => {
      onNotify?.(formatDisplayError(error, 'Unable to unlink this supplier.'), 'error');
    },
  });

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
                        {client.unlinkSupplier ? (
                          <button
                            type="button"
                            className="cp-btn cp-btn-ghost"
                            onClick={() => setUnlinkTarget(supplier)}
                            aria-label={`Unlink ${supplier.supplierName}`}
                          >
                            Unlink
                          </button>
                        ) : null}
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
              <div className="cp-registry-section-heading-row">
                <h3 id="part-certifications-heading" className="cp-registry-section-heading">
                  Certifications
                </h3>
                {onAddCertificate ? (
                  <button
                    type="button"
                    className="cp-btn cp-btn-secondary"
                    onClick={() => onAddCertificate(detail.part)}
                  >
                    Add certificate
                  </button>
                ) : null}
              </div>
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
              {client.updatePart ? (
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  onClick={() => setEditOpen(true)}
                >
                  Edit part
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

      {editOpen && detail ? (
        <EditRecordModal
          target={{ kind: 'part', part: detail.part }}
          apiClient={client}
          ownerNames={ownerNames}
          onClose={() => setEditOpen(false)}
          onUpdated={(message) => {
            setEditOpen(false);
            (onNotify ?? onBackingAttached)?.(message);
          }}
        />
      ) : null}

      <ConfirmationDialog
        open={Boolean(unlinkTarget && detail)}
        title="Unlink supplier"
        body={
          unlinkTarget && detail
            ? `Unlink ${unlinkTarget.supplierName} (${unlinkTarget.supplierCode}) from ${detail.part.partNumber}?`
            : ''
        }
        confirmLabel="Unlink supplier"
        tone="destructive"
        isSubmitting={unlinkMutation.isPending}
        onConfirm={() => {
          if (unlinkTarget) {
            unlinkMutation.mutate(unlinkTarget);
          }
        }}
        onCancel={() => setUnlinkTarget(null)}
      />
    </>
  );
}
