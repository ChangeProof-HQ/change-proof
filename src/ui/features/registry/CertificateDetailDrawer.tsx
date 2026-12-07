import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import { registryCertificationQueryKey, resolveUsersQueryKey } from '../../api/queries';
import type { CertificationRecord } from '../../api/schemas';
import { formatDisplayError, formatDateTime, formatLabel } from '../../lib/format';
import { SemanticIcon } from '../../components/icons';
import { StatusBadge } from '../../components/StatusBadge';
import { ClearIncorrectDocumentModal } from './ClearIncorrectDocumentModal';
import { EditRecordModal } from './EditRecordModal';
import { FlagIncorrectDocumentModal } from './FlagIncorrectDocumentModal';
import {
  certificationBadgeStatus,
  certificationStatusLabel,
  certificationTypeLabel,
  documentIssueLabel,
  formatDateOnly,
  formatExpiry,
} from './registry-model';
import { RegistryDrawer } from './RegistryDrawer';

export interface CertificateDetailDrawerProps {
  certificationId: string;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onRenew: (certification: CertificationRecord) => void;
  onNotify?: (message: string) => void;
}

/**
 * Certificate detail drawer: the certificate, its supplier or part, evidence, verification,
 * and linked changes (FEAT-010, 04-registry.md). Request renewal opens a message to the
 * supplier contact; recording the renewed certificate stays a blocking modal action.
 */
export function CertificateDetailDrawer({
  certificationId,
  apiClient,
  onClose,
  onRenew,
  onNotify,
}: CertificateDetailDrawerProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const [flagOpen, setFlagOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const query = useQuery({
    queryKey: registryCertificationQueryKey(certificationId),
    queryFn: () => client.getCertification(certificationId),
  });

  const detail = query.data;
  const certification = detail?.certification;
  const userIds = useMemo(() => {
    const ids = new Set<string>();
    if (certification?.verifiedBy) ids.add(certification.verifiedBy);
    if (certification?.documentFlaggedBy) ids.add(certification.documentFlaggedBy);
    return Array.from(ids).sort();
  }, [certification]);

  const usersQuery = useQuery<Record<string, string>>({
    queryKey: resolveUsersQueryKey(userIds),
    queryFn: () => (client.resolveUsers ? client.resolveUsers(userIds) : Promise.resolve({})),
    enabled: userIds.length > 0 && Boolean(client.resolveUsers),
  });
  const userNames = usersQuery.data ?? {};
  const contactEmail = detail?.supplier?.contactEmail;
  const renewalMailto =
    contactEmail && certification
      ? `mailto:${contactEmail}?subject=${encodeURIComponent(
          `Renewal request: ${certificationTypeLabel(certification.certificationType)} ${certification.certificateNumber}`,
        )}&body=${encodeURIComponent(
          `Please send the renewed certificate for ${certification.certificateNumber} with its new issue date, expiry date, and evidence.`,
        )}`
      : null;

  return (
    <>
      <RegistryDrawer
        title="Certificate detail"
        subtitle={
          certification
            ? `${certificationTypeLabel(certification.certificationType)} · ${certification.certificateNumber}`
            : 'Loading certificate record'
        }
        onClose={onClose}
      >
        {query.isLoading ? (
          <div
            className="cp-registry-skeleton-stack"
            role="status"
            aria-label="Loading certificate record"
          >
            <div className="cp-registry-skeleton" />
            <div className="cp-registry-skeleton" />
            <div className="cp-registry-skeleton" />
          </div>
        ) : query.isError ? (
          <div className="cp-registry-banner cp-registry-banner--error" role="alert">
            <p className="cp-registry-banner-text">
              {formatDisplayError(query.error, 'Unable to load this certificate.')}
            </p>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => void query.refetch()}
            >
              Retry
            </button>
          </div>
        ) : detail && certification ? (
          <div className="cp-registry-detail">
            {certification.documentStatus === 'incorrect' ? (
              <div className="cp-registry-banner cp-registry-banner--warning" role="status">
                <StatusBadge status="stale" label="Incorrect document" />
                <p className="cp-registry-banner-text">
                  {certification.documentIssue
                    ? documentIssueLabel(certification.documentIssue)
                    : 'The attached evidence does not match this certificate record.'}
                  {certification.documentIssueNote ? ` — ${certification.documentIssueNote}` : ''}
                </p>
                <p className="cp-registry-hint">
                  Flagged
                  {certification.documentFlaggedBy
                    ? ` by ${userNames[certification.documentFlaggedBy] ?? certification.documentFlaggedBy}`
                    : ''}
                  {certification.documentFlaggedAt
                    ? ` on ${formatDateTime(certification.documentFlaggedAt)}`
                    : ''}
                  . Replace the evidence and record a new verification to clear the flag.
                </p>
              </div>
            ) : null}

            <section className="cp-registry-detail-section" aria-label="Certificate summary">
              <div className="cp-registry-detail-kicker">Certificate</div>
              <div className="cp-registry-detail-title-row">
                <span className="cp-registry-mono cp-registry-detail-id">
                  {certification.certificateNumber}
                </span>
                <StatusBadge
                  status={certificationBadgeStatus(certification.effectiveStatus)}
                  label={certificationStatusLabel(certification.effectiveStatus)}
                />
              </div>
              <p className="cp-registry-detail-name">
                {certificationTypeLabel(certification.certificationType)}
              </p>
              <dl className="cp-registry-meta">
                <div>
                  <dt>Scope</dt>
                  <dd>{formatLabel(certification.scope)}</dd>
                </div>
                <div>
                  <dt>Issued</dt>
                  <dd>{formatDateOnly(certification.issuedAt)}</dd>
                </div>
                <div>
                  <dt>Expires</dt>
                  <dd>
                    {formatDateOnly(certification.expiresAt)}
                    <span className="cp-registry-expiry-note">
                      {formatExpiry(certification.expiresAt)}
                    </span>
                  </dd>
                </div>
                {detail.supplier ? (
                  <div>
                    <dt>Supplier</dt>
                    <dd>{detail.supplier.name}</dd>
                  </div>
                ) : null}
                {detail.part ? (
                  <div>
                    <dt>Part</dt>
                    <dd className="cp-registry-mono">{detail.part.partNumber}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Clear coverage gap</dt>
                  <dd>{certification.canClearGap ? 'Yes' : 'No'}</dd>
                </div>
                <div>
                  <dt>Verified</dt>
                  <dd>
                    {certification.verifiedAt
                      ? `${formatDateTime(certification.verifiedAt)}${
                          certification.verifiedBy
                            ? ` · ${userNames[certification.verifiedBy] ?? certification.verifiedBy}`
                            : ''
                        }`
                      : 'Not verified'}
                  </dd>
                </div>
                <div>
                  <dt>Evidence</dt>
                  <dd>
                    {certification.evidenceUrl ? (
                      <a
                        className="cp-registry-external-link"
                        href={certification.evidenceUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        Open evidence
                        <SemanticIcon name="external-link" size="sm" />
                      </a>
                    ) : (
                      'No evidence URL recorded'
                    )}
                  </dd>
                </div>
              </dl>
            </section>

            <section
              className="cp-registry-detail-section"
              aria-labelledby="certificate-changes-heading"
            >
              <h3 id="certificate-changes-heading" className="cp-registry-section-heading">
                Linked changes
              </h3>
              {detail.linkedChanges.length === 0 ? (
                <p className="cp-registry-detail-copy">
                  No open changes reference this certificate.
                </p>
              ) : (
                <ul className="cp-registry-link-list">
                  {detail.linkedChanges.map((change) => (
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
                onClick={() => onRenew(certification)}
                disabled={certification.status === 'superseded'}
              >
                Renew certificate
              </button>
              {client.updateCertification && certification.status !== 'superseded' ? (
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  onClick={() => setEditOpen(true)}
                >
                  Edit certificate
                </button>
              ) : null}
              {certification.documentStatus === 'incorrect' ? (
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  onClick={() => setClearOpen(true)}
                >
                  Clear incorrect document
                </button>
              ) : (
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  onClick={() => setFlagOpen(true)}
                  disabled={certification.status === 'superseded'}
                >
                  Flag incorrect document
                </button>
              )}
              {renewalMailto ? (
                <a className="cp-btn cp-btn-secondary" href={renewalMailto}>
                  Request renewal
                </a>
              ) : (
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  disabled
                  title="No supplier contact email is on file."
                >
                  Request renewal
                </button>
              )}
              <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose}>
                Close
              </button>
            </div>
            {certification.status === 'superseded' ? (
              <p className="cp-registry-hint">
                A superseded certificate is read-only. Renew the current certificate instead.
              </p>
            ) : null}
          </div>
        ) : null}
      </RegistryDrawer>

      {flagOpen && certification ? (
        <FlagIncorrectDocumentModal
          certificationId={certification.id}
          certificateLabel={`${certificationTypeLabel(certification.certificationType)} ${certification.certificateNumber}`}
          apiClient={client}
          onClose={() => setFlagOpen(false)}
          onFlagged={(message) => {
            setFlagOpen(false);
            onNotify?.(message);
          }}
        />
      ) : null}

      {clearOpen && certification ? (
        <ClearIncorrectDocumentModal
          certificationId={certification.id}
          certificateLabel={`${certificationTypeLabel(certification.certificationType)} ${certification.certificateNumber}`}
          currentEvidenceUrl={certification.evidenceUrl}
          apiClient={client}
          onClose={() => setClearOpen(false)}
          onCleared={(message) => {
            setClearOpen(false);
            onNotify?.(message);
          }}
        />
      ) : null}

      {editOpen && certification ? (
        <EditRecordModal
          target={{ kind: 'certification', certification }}
          apiClient={client}
          onClose={() => setEditOpen(false)}
          onUpdated={(message) => {
            setEditOpen(false);
            onNotify?.(message);
          }}
        />
      ) : null}
    </>
  );
}
