import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import { AppShell } from '../../components/AppShell';
import { PHASE_2_NAV_ITEMS } from '../../components/app-shell-nav';
import { CoverageBar } from '../../components/CoverageBar';
import { EmptyState } from '../../components/EmptyState';
import { SemanticIcon } from '../../components/icons';
import { StatusBadge, type StatusBadgeVariant } from '../../components/StatusBadge';
import { ApprovalForm } from '../../components/dialogs/ApprovalForm';
import type {
  ApprovalDecision,
  ApprovalFormValues,
} from '../../components/dialogs/approval-form-model';
import { ConfirmationDialog } from '../../components/dialogs/ConfirmationDialog';
import { openExternalUrl } from '../../bootstrap/forge';
import { useForgeRuntimeContext } from '../../bootstrap/forgeContext';
import { resolveArtifactHref } from '../../lib/artifact-href';
import { formatDateTime, formatLabel } from '../../lib/format';
import { createBridgeCcbPacketClient, type CcbPacketApiClient } from '../../api/client';
import {
  ccbPacketQueryKey,
  failFastQueryOptions,
  invalidateApprovalWrites,
  invalidatePacketViews,
  packetApprovalsQueryKey,
  resolveUsersQueryKey,
} from '../../api/queries';
import {
  DEFAULT_APPROVAL_POLICY,
  mapAccessStatusToBadge,
  mapDispositionToBadge,
  resolveRequiredRolesFromPolicy,
} from '../../api/schemas';
import type { PacketDocument, PacketRequiredRole } from '../../api/schemas';
import './CcbPacket.css';

export interface CcbPacketProps {
  apiClient?: CcbPacketApiClient;
  issueKeyOverride?: string;
}

function getErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function mapPacketStatusToBadge(status: PacketDocument['packet']['status']): StatusBadgeVariant {
  switch (status) {
    case 'issued':
      return 'complete';
    case 'superseded':
      return 'stale';
    case 'draft':
    default:
      return 'incomplete';
  }
}

function mapDecisionToBadge(decision: ApprovalDecision): StatusBadgeVariant {
  switch (decision) {
    case 'approved':
      return 'complete';
    case 'rejected':
      return 'affected';
    case 'abstained':
    default:
      return 'unknown';
  }
}

function downloadBase64File(base64: string, fileName: string, mimeType: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function downloadTextFile(content: string, fileName: string, mimeType: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * CCB Packet screen (/changes/:issueKey/packet, FEAT-004, FEAT-005, 03-ccb-packet.md, NFR-031, NFR-034).
 */
export function CcbPacket({ apiClient, issueKeyOverride }: CcbPacketProps) {
  const { siteUrl } = useForgeRuntimeContext();
  const params = useParams<{ issueKey: string }>();
  const issueKey = issueKeyOverride ?? params.issueKey ?? '';
  const client = useMemo(() => apiClient ?? createBridgeCcbPacketClient(), [apiClient]);
  const queryClient = useQueryClient();

  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [mountTimestamp] = useState(() => Date.now());
  const [isIssueOpen, setIsIssueOpen] = useState(false);
  const [issueRoleDrafts, setIssueRoleDrafts] = useState<PacketRequiredRole[]>([]);
  const [issueDueDate, setIssueDueDate] = useState('');
  const [issueValidationError, setIssueValidationError] = useState<string | null>(null);
  const [approvalModalDecision, setApprovalModalDecision] = useState<ApprovalDecision | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const packetQuery = useQuery({
    queryKey: ccbPacketQueryKey(issueKey),
    queryFn: () => client.getPacket({ changeId: issueKey }),
    enabled: Boolean(issueKey),
    ...failFastQueryOptions,
  });

  const packetDoc = packetQuery.data;
  const packetId = packetDoc?.packet.id;
  const packetVersion = packetDoc?.packet.version;

  const approvalsQuery = useQuery({
    queryKey: packetApprovalsQueryKey(issueKey, packetId, packetVersion),
    queryFn: () =>
      client.listApprovals({
        changeId: issueKey,
        ...(packetId ? { packetId } : {}),
        ...(packetVersion ? { packetVersion } : {}),
      }),
    enabled: Boolean(issueKey && packetDoc),
  });

  const approvalsData = approvalsQuery.data;
  const approvals = approvalsData?.items ?? [];

  const accountIds = useMemo(() => {
    const ids = new Set<string>();
    if (packetDoc) {
      ids.add(packetDoc.change.ownerId);
      ids.add(packetDoc.packet.generatedBy);
      for (const item of packetDoc.artifactSummary) {
        if (item.ownerId) ids.add(item.ownerId);
      }
      for (const reqRole of packetDoc.packet.requiredRoles ?? []) {
        if (reqRole.assigneeId) ids.add(reqRole.assigneeId);
      }
    }
    for (const approval of approvalsData?.items ?? []) {
      ids.add(approval.approverId);
    }
    return Array.from(ids).sort();
  }, [packetDoc, approvalsData]);

  const usersQuery = useQuery<Record<string, string>>({
    queryKey: resolveUsersQueryKey(accountIds),
    queryFn: () => (client.resolveUsers ? client.resolveUsers(accountIds) : Promise.resolve({})),
    enabled: accountIds.length > 0 && Boolean(client.resolveUsers),
  });

  const userNames = usersQuery.data ?? {};
  const resolveUserName = (accountId: string) => userNames[accountId] ?? accountId;

  const generateMutation = useMutation({
    mutationFn: () => client.generatePacket(issueKey),
    onSuccess: async () => {
      setActionError(null);
      setIsGenerateOpen(false);
      await invalidateApprovalWrites(queryClient, issueKey);
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to generate packet.');
    },
  });

  const issueMutation = useMutation({
    mutationFn: (options?: {
      requiredRoles?: PacketRequiredRole[];
      approvalDueAt?: string;
    }) => client.issuePacket(issueKey, packetId, options),
    onSuccess: async () => {
      setActionError(null);
      setIssueValidationError(null);
      setIsIssueOpen(false);
      await invalidatePacketViews(queryClient, issueKey);
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to issue packet.');
    },
  });

  function openIssueDialog() {
    if (!packetDoc) return;
    const defaultRoles = resolveRequiredRolesFromPolicy(
      undefined,
      packetDoc.change.changeType,
      packetDoc.change.riskLevel,
    ).map((role) => ({ role, required: true }));
    setIssueRoleDrafts(packetDoc.packet.requiredRoles ?? defaultRoles);
    const defaultDate = new Date(
      Date.now() + DEFAULT_APPROVAL_POLICY.defaultVotingDays * 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    setIssueDueDate(
      packetDoc.packet.approvalDueAt ? packetDoc.packet.approvalDueAt.slice(0, 10) : defaultDate,
    );
    setIssueValidationError(null);
    setIsIssueOpen(true);
  }

  const approvalMutation = useMutation({
    mutationFn: (values: ApprovalFormValues) =>
      client.recordApproval({
        changeId: issueKey,
        ...(packetId ? { packetId } : {}),
        ...(packetVersion ? { packetVersion } : {}),
        role: values.role,
        decision: values.decision,
        comment: values.comment,
        idempotencyKey: `approval-${issueKey}-${packetVersion ?? 1}-${values.role}-${values.decision}-${Date.now()}`,
      }),
    onSuccess: async () => {
      setApprovalError(null);
      setApprovalModalDecision(null);
      await invalidateApprovalWrites(queryClient, issueKey);
    },
    onError: (err) => {
      setApprovalError(err instanceof Error ? err.message : 'Failed to record decision.');
    },
  });

  const exportPdfMutation = useMutation({
    mutationFn: () =>
      client.exportPacketPdf({
        changeId: issueKey,
        ...(packetId ? { packetId } : {}),
        ...(packetVersion ? { packetVersion } : {}),
      }),
    onSuccess: (result) => {
      setActionError(null);
      downloadBase64File(result.contentBase64, result.fileName, result.mimeType);
      if (result.registerCsv) {
        downloadTextFile(
          result.registerCsv,
          `${issueKey}-register-v${result.version}.csv`,
          'text/csv;charset=utf-8',
        );
      }
      setExportMessage(`Exported ${result.fileName}.`);
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to export packet PDF.');
    },
  });

  const errorCode = getErrorCode(packetQuery.error);
  const errorMessage =
    packetQuery.error instanceof Error ? packetQuery.error.message : 'Unable to load packet.';
  const isPermissionDenied =
    packetQuery.isError &&
    (errorCode === 'FORBIDDEN' || /permission|forbidden|unauthorized/i.test(errorMessage));
  const isNotFound =
    packetQuery.isError &&
    !isPermissionDenied &&
    (errorCode === 'NOT_FOUND' || /not found|no packet/i.test(errorMessage));

  const isSuperseded = Boolean(
    packetDoc?.isSuperseded || packetDoc?.packet.status === 'superseded',
  );
  const isBlocked = Boolean(packetDoc?.coverageSummary.packetBlocked);
  const isIssued = packetDoc?.packet.status === 'issued';
  const isDraft = packetDoc?.packet.status === 'draft';
  // Unreadable state keys on the register itself (03-ccb-packet.md: accessStatus other than
  // available), independent of the open-gap conditional state.
  const unreadableArtifacts = (packetDoc?.artifactSummary ?? []).filter(
    (artifact) => artifact.accessStatus !== 'available',
  );
  const unreadableCount = unreadableArtifacts.length;

  return (
    <AppShell
      title={packetDoc ? `${packetDoc.change.title} — CCB Packet` : `CCB Packet (${issueKey})`}
      context={
        packetDoc
          ? `${packetDoc.change.jiraIssueKey} · Version ${packetDoc.packet.version} · ${formatLabel(packetDoc.packet.status)}`
          : issueKey
      }
      navItems={PHASE_2_NAV_ITEMS}
    >
      <div className="cp-packet">
        <div className="cp-packet-secondary-actions">
          <div className="cp-packet-decision-actions">
            <Link to={`/changes/${encodeURIComponent(issueKey)}`} className="cp-btn cp-btn-ghost">
              Back to change
            </Link>
            <Link
              to={`/audit?changeId=${encodeURIComponent(issueKey)}`}
              className="cp-btn cp-btn-ghost"
            >
              Audit trail
            </Link>
          </div>

          {packetDoc ? (
            <div className="cp-packet-decision-actions">
              {isSuperseded ? (
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  onClick={() => setIsGenerateOpen(true)}
                  disabled={isBlocked || generateMutation.isPending}
                >
                  Generate new version
                </button>
              ) : null}
              <button
                type="button"
                className="cp-btn cp-btn-secondary"
                onClick={() => exportPdfMutation.mutate()}
                disabled={exportPdfMutation.isPending}
              >
                {exportPdfMutation.isPending ? (
                  <>
                    {/* Visual progress cue; the label text carries the state for assistive tech. */}
                    <span className="cp-packet-spinner" aria-hidden="true" />
                    Generating PDF…
                  </>
                ) : (
                  'Export packet'
                )}
              </button>
            </div>
          ) : null}
        </div>

        {actionError ? (
          <div className="cp-packet-banner cp-packet-banner--error" role="alert">
            <div className="cp-packet-banner-body">
              <p className="cp-packet-banner-title">Action failed</p>
              <p className="cp-packet-banner-text">{actionError}</p>
            </div>
          </div>
        ) : null}

        {exportMessage ? (
          <div className="cp-packet-banner cp-packet-banner--info" role="status" aria-live="polite">
            <div className="cp-packet-banner-body">
              <p className="cp-packet-banner-text">{exportMessage}</p>
            </div>
          </div>
        ) : null}

        {packetQuery.isLoading ? (
          <section aria-label="Loading packet" aria-busy="true" className="cp-packet">
            <div className="cp-packet-skeleton" />
            <div className="cp-packet-skeleton" />
            <div className="cp-packet-skeleton" />
          </section>
        ) : isPermissionDenied ? (
          <div className="cp-packet-banner cp-packet-banner--error" role="alert">
            <div className="cp-packet-banner-body">
              <p className="cp-packet-banner-title">Permission denied</p>
              <p className="cp-packet-banner-text">
                You do not have permission to view this CCB packet.
              </p>
            </div>
          </div>
        ) : isNotFound ? (
          <EmptyState
            illustrationSrc={emptyWorkbenchUrl}
            illustrationAlt="Empty change workbench"
            headline="No CCB packet generated yet"
            body="Generate a board packet once your impact scan and implementation date are ready."
            action={
              <button
                type="button"
                className="cp-btn cp-btn-primary"
                onClick={() => setIsGenerateOpen(true)}
              >
                Generate packet
              </button>
            }
          />
        ) : packetQuery.isError ? (
          <div className="cp-packet-banner cp-packet-banner--error" role="alert">
            <div className="cp-packet-banner-body">
              <p className="cp-packet-banner-title">Unable to load CCB packet</p>
              <p className="cp-packet-banner-text">{errorMessage}</p>
            </div>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => void packetQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : packetDoc ? (
          <>
            {isBlocked ? (
              <div className="cp-packet-banner cp-packet-banner--error" role="alert">
                <div className="cp-packet-banner-body">
                  <p className="cp-packet-banner-title">Packet blocked</p>
                  <p className="cp-packet-banner-text">
                    Decision actions are disabled until the implementation date is set and a
                    coverage scan completes.
                  </p>
                </div>
              </div>
            ) : null}

            {isSuperseded ? (
              <div className="cp-packet-banner cp-packet-banner--warning" role="status">
                <div className="cp-packet-banner-body">
                  <p className="cp-packet-banner-title">Superseded packet</p>
                  <p className="cp-packet-banner-text">
                    The register, gaps, or implementation date changed after this packet was issued.
                    Generate a new version for board review.
                  </p>
                  {packetDoc.supersededReasons.length > 0 ? (
                    <ul className="cp-packet-banner-list">
                      {packetDoc.supersededReasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="cp-btn cp-btn-primary"
                  onClick={() => setIsGenerateOpen(true)}
                  disabled={isBlocked || generateMutation.isPending}
                >
                  Generate new version
                </button>
              </div>
            ) : null}

            {packetDoc.isConditional ? (
              <div className="cp-packet-banner cp-packet-banner--warning" role="status">
                <div className="cp-packet-banner-body">
                  <p className="cp-packet-banner-title">Conditional packet</p>
                  {packetDoc.conditionalReasons.length > 0 ? (
                    <ul className="cp-packet-banner-list">
                      {packetDoc.conditionalReasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="cp-packet-banner-text">
                      Open gaps or unreadable artifacts require board attention.
                    </p>
                  )}
                </div>
              </div>
            ) : null}

            {/* Rendered whenever any artifact is unreadable, even without an open-gap conditional
                packet (03-ccb-packet.md, screen state "unreadable artifacts"). */}
            {unreadableCount > 0 ? (
              <div className="cp-packet-banner cp-packet-banner--warning" role="status">
                <div className="cp-packet-banner-body">
                  <p className="cp-packet-banner-title">
                    {unreadableCount} unreadable artifact{unreadableCount === 1 ? '' : 's'}
                  </p>
                  {packetDoc.coverageStatement.unreadableArtifacts.length > 0 ? (
                    <ul className="cp-packet-banner-list">
                      {packetDoc.coverageStatement.unreadableArtifacts.map((item) => (
                        <li key={item.id}>
                          <span className="cp-packet-mono">{item.artifactRef}</span> —{' '}
                          <StatusBadge status={mapAccessStatusToBadge(item.accessStatus)} /> (
                          {item.reason})
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="cp-packet-banner-text">
                      Some artifacts in the register could not be read; review their access state in
                      the artifact register below.
                    </p>
                  )}
                </div>
              </div>
            ) : null}

            {packetDoc.isRetrospective && packetDoc.retrospectiveWarning ? (
              <div className="cp-packet-banner cp-packet-banner--warning" role="status">
                <div className="cp-packet-banner-body">
                  <p className="cp-packet-banner-title">Retrospective change</p>
                  <p className="cp-packet-banner-text">{packetDoc.retrospectiveWarning}</p>
                </div>
              </div>
            ) : null}

            {packetDoc.confluenceStatus === 'queued' ? (
              <div className="cp-packet-banner cp-packet-banner--info" role="status">
                <div className="cp-packet-banner-body">
                  <p className="cp-packet-banner-title">Confluence publish queued</p>
                  <p className="cp-packet-banner-text">
                    Confluence is currently unavailable. Publishing is queued and will complete
                    automatically.
                  </p>
                </div>
              </div>
            ) : null}

            <section className="cp-packet-hero" aria-label="Coverage statement and board decision">
              <div className="cp-packet-statement">
                <h2 className="cp-packet-section-title">Coverage statement</h2>
                <p className="cp-packet-headline">{packetDoc.coverageStatement.headline}</p>
                <CoverageBar
                  value={packetDoc.coverageSummary.coveragePercent}
                  threshold={packetDoc.coverageSummary.coverageThreshold}
                />
                <div className="cp-packet-statement-grid">
                  <div className="cp-packet-stat">
                    <span className="cp-packet-stat-label">Checked</span>
                    <span className="cp-packet-stat-value">
                      {packetDoc.coverageStatement.checkedSummary}
                    </span>
                  </div>
                  <div className="cp-packet-stat">
                    <span className="cp-packet-stat-label">Not checked</span>
                    <span className="cp-packet-stat-value">
                      {packetDoc.coverageStatement.notCheckedSummary}
                    </span>
                  </div>
                  <div className="cp-packet-stat">
                    <span className="cp-packet-stat-label">Could not be read</span>
                    <span className="cp-packet-stat-value">
                      {packetDoc.coverageStatement.unreadableSummary}
                    </span>
                  </div>
                </div>

                {packetDoc.coverageStatement.unreadableArtifacts.length > 0 ? (
                  <div>
                    <h3 className="cp-packet-banner-title">Unreadable artifacts</h3>
                    <ul className="cp-packet-banner-list">
                      {packetDoc.coverageStatement.unreadableArtifacts.map((item) => (
                        <li key={item.id}>
                          <span className="cp-packet-mono">{item.artifactRef}</span> —{' '}
                          <StatusBadge status={mapAccessStatusToBadge(item.accessStatus)} /> (
                          {item.reason})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <div className="cp-packet-decision-card">
                <div>
                  <h2 className="cp-packet-section-title">Board decision</h2>
                  <p className="cp-packet-muted">
                    {isDraft
                      ? 'Step 1: Issue this draft packet to lock it for review and open board voting.'
                      : isIssued
                        ? 'Step 2: Record your board role decision (Approve or Reject) for this issued packet.'
                        : 'This packet is superseded and read-only. Generate a new version to vote.'}
                  </p>
                </div>

                <div className="cp-packet-decision-actions">
                  {isDraft ? (
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      disabled={isBlocked || issueMutation.isPending}
                      onClick={openIssueDialog}
                    >
                      {issueMutation.isPending ? 'Issuing…' : 'Issue packet'}
                    </button>
                  ) : null}

                  {!isDraft ? (
                    <>
                      <button
                        type="button"
                        className="cp-btn cp-btn-primary"
                        disabled={isBlocked || !isIssued || isSuperseded}
                        onClick={() => {
                          setApprovalError(null);
                          setApprovalModalDecision('approved');
                        }}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="cp-btn cp-btn-destructive"
                        disabled={isBlocked || !isIssued || isSuperseded}
                        onClick={() => {
                          setApprovalError(null);
                          setApprovalModalDecision('rejected');
                        }}
                      >
                        Reject
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            </section>

            <section className="cp-packet-panel" aria-label="Packet summary">
              <div className="cp-packet-approval-header">
                <h2 className="cp-packet-section-title">Packet summary</h2>
                <StatusBadge
                  status={mapPacketStatusToBadge(packetDoc.packet.status)}
                  label={formatLabel(packetDoc.packet.status)}
                />
              </div>
              <dl className="cp-packet-meta-grid">
                <div className="cp-packet-meta-item">
                  <dt>Version</dt>
                  <dd>v{packetDoc.packet.version}</dd>
                </div>
                <div className="cp-packet-meta-item">
                  <dt>Generated</dt>
                  <dd>{formatDateTime(packetDoc.packet.generatedAt)}</dd>
                </div>
                <div className="cp-packet-meta-item">
                  <dt>Implementation date</dt>
                  <dd>{packetDoc.change.implementationDate}</dd>
                </div>
                <div className="cp-packet-meta-item">
                  <dt>Risk level</dt>
                  <dd>{formatLabel(packetDoc.change.riskLevel)}</dd>
                </div>
                <div className="cp-packet-meta-item">
                  <dt>Part</dt>
                  <dd>
                    {packetDoc.part.status === 'not_applicable'
                      ? 'Not applicable'
                      : packetDoc.part.name && packetDoc.part.name !== packetDoc.part.partNumber
                        ? `${packetDoc.part.partNumber} (${packetDoc.part.name})`
                        : packetDoc.part.partNumber}{' '}
                    {packetDoc.part.status === 'missing' ? (
                      <StatusBadge status="missing" label="Missing" />
                    ) : null}
                  </dd>
                </div>
                <div className="cp-packet-meta-item">
                  <dt>Change owner</dt>
                  <dd>{resolveUserName(packetDoc.change.ownerId)}</dd>
                </div>
              </dl>
            </section>

            <section className="cp-packet-panel" aria-label="Artifact summary">
              <div className="cp-packet-approval-header">
                <h2 className="cp-packet-section-title">
                  Artifact register ({packetDoc.totalArtifactCount})
                </h2>
                {packetDoc.registerTruncated && packetDoc.registerCsv ? (
                  <button
                    type="button"
                    className="cp-btn cp-btn-secondary"
                    onClick={() =>
                      downloadTextFile(
                        packetDoc.registerCsv ?? '',
                        `${issueKey}-register-v${packetDoc.packet.version}.csv`,
                        'text/csv;charset=utf-8',
                      )
                    }
                  >
                    Download full register CSV
                  </button>
                ) : null}
              </div>

              {packetDoc.artifactSummary.length === 0 ? (
                <p className="cp-packet-muted">No artifacts recorded in this packet.</p>
              ) : (
                <div className="cp-packet-table-wrap">
                  <table className="cp-packet-table">
                    <caption className="cp-sr-only">
                      Artifact register summary for packet v{packetDoc.packet.version}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Artifact</th>
                        <th scope="col">Type</th>
                        <th scope="col">Relationships</th>
                        <th scope="col">Access</th>
                        <th scope="col">Disposition</th>
                        <th scope="col">Severity</th>
                        <th scope="col">Assigned reviewer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {packetDoc.artifactSummary.map((artifact) => {
                        const isAvailable = artifact.accessStatus === 'available';
                        const href = resolveArtifactHref(
                          artifact.artifactType,
                          artifact.artifactRef,
                          artifact.accessStatus,
                          siteUrl,
                        );
                        return (
                          <tr key={artifact.id}>
                            <th scope="row">
                              {isAvailable && href ? (
                                <span className="cp-packet-artifact-cell">
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="cp-packet-link"
                                    onClick={(event) => {
                                      if (
                                        typeof window !== 'undefined' &&
                                        window.parent !== window &&
                                        import.meta.env?.MODE !== 'test'
                                      ) {
                                        event.preventDefault();
                                        void openExternalUrl(href);
                                      }
                                    }}
                                  >
                                    {artifact.title ?? artifact.artifactRef}
                                  </a>
                                  <span className="cp-packet-mono">
                                    ({artifact.artifactRef})
                                    <SemanticIcon name="external-link" />
                                  </span>
                                </span>
                              ) : isAvailable && artifact.title ? (
                                <span>
                                  <span>{artifact.title}</span>{' '}
                                  <span className="cp-packet-mono">({artifact.artifactRef})</span>
                                </span>
                              ) : (
                                <span className="cp-packet-mono">{artifact.artifactRef}</span>
                              )}
                            </th>
                            <td>{formatLabel(artifact.artifactType)}</td>
                            <td>{artifact.relationships.map(formatLabel).join(', ')}</td>
                            <td>
                              <StatusBadge
                                status={mapAccessStatusToBadge(artifact.accessStatus)}
                                label={isAvailable ? 'Readable' : undefined}
                              />
                            </td>
                            <td>
                              <StatusBadge status={mapDispositionToBadge(artifact.disposition)} />
                            </td>
                            <td>{formatLabel(artifact.severity)}</td>
                            <td>
                              {artifact.ownerId ? resolveUserName(artifact.ownerId) : 'Unassigned'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="cp-packet-panel" aria-label="Gap summary">
              <h2 className="cp-packet-section-title">
                Coverage gaps ({packetDoc.coverageStatement.gaps.length})
              </h2>
              {packetDoc.coverageStatement.gaps.length === 0 ? (
                <p className="cp-packet-muted">No coverage gaps recorded.</p>
              ) : (
                <div className="cp-packet-table-wrap">
                  <table className="cp-packet-table">
                    <caption className="cp-sr-only">
                      Coverage gaps recorded for packet v{packetDoc.packet.version}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Gap type</th>
                        <th scope="col">Description</th>
                        <th scope="col">Severity</th>
                        <th scope="col">Status</th>
                        <th scope="col">Resolution note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {packetDoc.coverageStatement.gaps.map((gap) => (
                        <tr key={gap.id}>
                          <th scope="row">{formatLabel(gap.gapType)}</th>
                          <td>{gap.description}</td>
                          <td>{formatLabel(gap.severity)}</td>
                          <td>{formatLabel(gap.status)}</td>
                          <td>{gap.resolutionNote ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {(packetDoc.packet.requiredRoles && packetDoc.packet.requiredRoles.length > 0) ||
            isIssued ? (
              <section className="cp-packet-panel" aria-label="Board approval checklist">
                {(() => {
                  const checklistRoles: PacketRequiredRole[] =
                    packetDoc.packet.requiredRoles && packetDoc.packet.requiredRoles.length > 0
                      ? packetDoc.packet.requiredRoles
                      : resolveRequiredRolesFromPolicy(
                          undefined,
                          packetDoc.change.changeType,
                          packetDoc.change.riskLevel,
                        ).map((role) => ({ role, required: true }));
                  const mandatory = checklistRoles.filter((r) => r.required);
                  const versionApprovals = approvals.filter(
                    (a) => a.packetVersion === packetDoc.packet.version,
                  );
                  const approvedCount = mandatory.filter((r) =>
                    versionApprovals.some(
                      (a) => a.role === r.role && a.decision === 'approved',
                    ),
                  ).length;
                  const dueIso = packetDoc.packet.approvalDueAt;
                  const isOverdue = Boolean(
                    isIssued &&
                      dueIso &&
                      approvedCount < mandatory.length &&
                      mountTimestamp > Date.parse(dueIso),
                  );
                  return (
                    <>
                      <div className="cp-packet-approval-header">
                        <h2 className="cp-packet-section-title">
                          Board approval checklist ({approvedCount} of {mandatory.length} required)
                        </h2>
                        {dueIso ? (
                          <StatusBadge
                            status={isOverdue ? 'missing' : 'complete'}
                            label={
                              isOverdue
                                ? `Overdue (due ${dueIso.slice(0, 10)})`
                                : `Due ${dueIso.slice(0, 10)}`
                            }
                          />
                        ) : null}
                      </div>
                      <ul className="cp-packet-approval-list">
                        {checklistRoles.map((entry) => {
                          const latestForRole = versionApprovals.find(
                            (a) => a.role === entry.role,
                          );
                          const statusVariant = latestForRole
                            ? mapDecisionToBadge(latestForRole.decision)
                            : 'unknown';
                          const statusLabel = latestForRole
                            ? formatLabel(latestForRole.decision)
                            : 'Pending';
                          return (
                            <li key={entry.role} className="cp-packet-approval-item">
                              <div className="cp-packet-approval-header">
                                <div className="cp-packet-approval-meta">
                                  <span>{formatLabel(entry.role)}</span>
                                  {entry.required ? null : <span>(Optional)</span>}
                                  {entry.assigneeId ? (
                                    <span>· Assigned: {resolveUserName(entry.assigneeId)}</span>
                                  ) : null}
                                  {latestForRole ? (
                                    <span>
                                      · By {resolveUserName(latestForRole.approverId)}
                                    </span>
                                  ) : null}
                                </div>
                                <StatusBadge status={statusVariant} label={statusLabel} />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  );
                })()}
              </section>
            ) : null}

            <section className="cp-packet-panel" aria-label="Recorded approvals">
              <h2 className="cp-packet-section-title">Board approvals ({approvals.length})</h2>
              {approvals.length === 0 ? (
                <p className="cp-packet-muted">No board decisions recorded yet.</p>
              ) : (
                <ul className="cp-packet-approval-list">
                  {approvals.map((approval) => (
                    <li key={approval.id} className="cp-packet-approval-item">
                      <div className="cp-packet-approval-header">
                        <div className="cp-packet-approval-meta">
                          <span>{resolveUserName(approval.approverId)}</span>
                          <span>·</span>
                          <span>{formatLabel(approval.role)}</span>
                          {approval.isFormerApprover ? (
                            <StatusBadge status="unavailable" label="Former approver" />
                          ) : null}
                        </div>
                        <StatusBadge
                          status={mapDecisionToBadge(approval.decision)}
                          label={formatLabel(approval.decision)}
                        />
                      </div>
                      {approval.comment ? (
                        <p className="cp-packet-approval-comment">{approval.comment}</p>
                      ) : null}
                      <p className="cp-packet-muted">
                        Packet v{approval.packetVersion} · {formatDateTime(approval.decidedAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}

        <ConfirmationDialog
          open={isGenerateOpen}
          title={
            packetDoc
              ? `Generate packet for ${packetDoc.change.title}`
              : `Generate packet for ${issueKey}`
          }
          body={
            packetDoc
              ? `Current coverage is ${packetDoc.coverageSummary.coveragePercent}%. Confirm to generate a new packet version.`
              : 'Confirm to generate the CCB packet from the current impact register and coverage summary.'
          }
          confirmLabel="Generate packet"
          isSubmitting={generateMutation.isPending}
          onConfirm={() => generateMutation.mutate()}
          onCancel={() => setIsGenerateOpen(false)}
        />

        {isIssueOpen ? (
          <div className="cp-dialog-overlay">
            <div className="cp-dialog-backdrop" onClick={() => setIsIssueOpen(false)} />
            <div
              className="cp-dialog-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="issue-packet-dialog-title"
            >
              <h2 id="issue-packet-dialog-title" className="cp-dialog-title">
                Issue CCB packet for board voting
              </h2>
              <form
                className="cp-approval-form"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDueDate.trim())) {
                    setIssueValidationError('Enter a valid voting deadline in YYYY-MM-DD format.');
                    return;
                  }
                  setIssueValidationError(null);
                  issueMutation.mutate({
                    requiredRoles: issueRoleDrafts,
                    approvalDueAt: `${issueDueDate.trim()}T23:59:59.000Z`,
                  });
                }}
              >
                {issueValidationError ? (
                  <div className="cp-approval-banner-error" role="alert">
                    {issueValidationError}
                  </div>
                ) : null}

                <div className="cp-approval-field">
                  <span className="cp-approval-label">Required board roles (from policy)</span>
                  <ul className="cp-packet-approval-list">
                    {issueRoleDrafts.map((entry) => (
                      <li key={entry.role} className="cp-packet-approval-item">
                        <div className="cp-packet-approval-header">
                          <span>{formatLabel(entry.role)}</span>
                          <StatusBadge status="complete" label="Required" />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="cp-approval-field">
                  <label htmlFor="issue-voting-deadline" className="cp-approval-label">
                    Voting deadline (advisory SLA)
                  </label>
                  <input
                    id="issue-voting-deadline"
                    type="date"
                    className="cp-approval-select"
                    value={issueDueDate}
                    disabled={issueMutation.isPending}
                    onChange={(event) => setIssueDueDate(event.target.value)}
                  />
                </div>

                <div className="cp-dialog-actions">
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    disabled={issueMutation.isPending}
                    onClick={() => setIsIssueOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cp-btn cp-btn-primary"
                    disabled={issueMutation.isPending}
                  >
                    {issueMutation.isPending ? 'Issuing…' : 'Confirm & Issue packet'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {approvalModalDecision ? (
          <ApprovalForm
            open
            decision={approvalModalDecision}
            isSubmitting={approvalMutation.isPending}
            serverError={approvalError}
            onSubmit={(values) => approvalMutation.mutate(values)}
            onCancel={() => {
              setApprovalError(null);
              setApprovalModalDecision(null);
            }}
          />
        ) : null}
      </div>
    </AppShell>
  );
}
