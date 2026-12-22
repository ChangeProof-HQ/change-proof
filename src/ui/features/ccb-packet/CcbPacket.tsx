import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import { AppShell } from '../../components/AppShell';
import { FULL_NAV_ITEMS } from '../../components/app-shell-nav';
import { CoverageBar } from '../../components/CoverageBar';
import { EmptyState } from '../../components/EmptyState';
import { SemanticIcon, type SemanticIconName } from '../../components/icons';
import { Select } from '../../components/Select';
import { StatusBadge, type StatusBadgeVariant } from '../../components/StatusBadge';
import { Toast } from '../../components/Toast';
import { UserPicker } from '../../components/UserPicker';
import { ApprovalForm } from '../../components/dialogs/ApprovalForm';
import {
  APPROVAL_ROLE_OPTIONS,
  type ApprovalDecision,
  type ApprovalFormValues,
  type ApprovalRole,
} from '../../components/dialogs/approval-form-model';
import { ConfirmationDialog } from '../../components/dialogs/ConfirmationDialog';
import { openExternalUrl } from '../../bootstrap/forge';
import { useForgeRuntimeContext } from '../../bootstrap/forgeContext';
import { resolveArtifactHref } from '../../lib/artifact-href';
import { formatDateTime, formatLabel } from '../../lib/format';
import {
  createBridgeCcbPacketClient,
  createBridgeRegistryClient,
  type CcbPacketApiClient,
} from '../../api/client';
import {
  ccbPacketQueryKey,
  failFastQueryOptions,
  invalidateApprovalWrites,
  invalidatePacketViews,
  packetApprovalsQueryKey,
  registryPartsQueryKey,
  registrySuppliersQueryKey,
  registryWatchlistQueryKey,
  resolveUsersQueryKey,
} from '../../api/queries';
import {
  DEFAULT_APPROVAL_POLICY,
  mapAccessStatusToBadge,
  mapDispositionToBadge,
  resolveRequiredRolesFromPolicy,
} from '../../api/schemas';
import type { PacketDocument, PacketRequiredRole, RiskLevel } from '../../api/schemas';
import {
  issuePacketWithOverride as defaultIssuePacketWithOverride,
  type IssuePacketWithOverrideOptions,
} from './packet-override-client';
import './CcbPacket.css';

const RISK_BADGE_VARIANT: Record<RiskLevel, StatusBadgeVariant> = {
  critical: 'affected',
  high: 'unavailable',
  medium: 'unknown',
  low: 'not-affected',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  if (!first) return '?';
  const last = parts.at(-1);
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

export interface CcbPacketProps {
  apiClient?: CcbPacketApiClient;
  issueKeyOverride?: string;
  /** Injectable stale-override issue call for tests; defaults to the bridge implementation. */
  issuePacketWithOverride?: (
    changeId: string,
    packetId: string | undefined,
    options: IssuePacketWithOverrideOptions,
  ) => Promise<PacketDocument>;
}

function getErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function mapDecisionIcon(decision: ApprovalDecision): SemanticIconName {
  switch (decision) {
    case 'approved':
      return 'disposition';
    case 'rejected':
      return 'cross-circle';
    case 'abstained':
    default:
      return 'info';
  }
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

function formatGapDescription(description: string): string {
  return description
    .replace(/\bconfluence_page\b/g, 'Confluence page')
    .replace(/\bjira_work_item\b/g, 'Jira issue')
    .replace(/\bnot_affected\b/g, 'Not affected')
    .replace(/\bexplicit affected\b/g, 'explicit Affected')
    .replace(/"unknown"/g, '"Unknown"')
    .replace(/"deferred"/g, '"Deferred"');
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
export function CcbPacket({
  apiClient,
  issueKeyOverride,
  issuePacketWithOverride = defaultIssuePacketWithOverride,
}: CcbPacketProps) {
  const { siteUrl, accountId } = useForgeRuntimeContext();
  const params = useParams<{ issueKey: string }>();
  const issueKey = issueKeyOverride ?? params.issueKey ?? '';
  const client = useMemo(() => apiClient ?? createBridgeCcbPacketClient(), [apiClient]);
  const registryClient = useMemo(
    () => (apiClient ? null : createBridgeRegistryClient()),
    [apiClient],
  );
  const queryClient = useQueryClient();

  const [generateSource, setGenerateSource] = useState<'header' | 'banner' | 'empty' | null>(null);
  const [mountTimestamp] = useState(() => Date.now());
  const [isIssueOpen, setIsIssueOpen] = useState(false);
  const [issueRoleDrafts, setIssueRoleDrafts] = useState<PacketRequiredRole[]>([]);
  const [issueDueDate, setIssueDueDate] = useState('');
  const [issueValidationError, setIssueValidationError] = useState<string | null>(null);
  const [staleOverrideReason, setStaleOverrideReason] = useState('');
  const [staleOverrideError, setStaleOverrideError] = useState<string | null>(null);
  const [approvalTarget, setApprovalTarget] = useState<{
    decision: ApprovalDecision;
    role?: ApprovalRole;
  } | null>(null);
  const [showResolvedGaps, setShowResolvedGaps] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [approvalMessage, setApprovalMessage] = useState<string | null>(null);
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

  const registryPartsQuery = useQuery({
    queryKey: registryPartsQueryKey({ limit: 100 }),
    queryFn: () => registryClient!.listParts({ limit: 100 }),
    enabled: Boolean(registryClient && packetDoc),
  });

  const registrySuppliersQuery = useQuery({
    queryKey: registrySuppliersQueryKey({ limit: 100 }),
    queryFn: () => registryClient!.listSuppliers({ limit: 100 }),
    enabled: Boolean(registryClient && packetDoc),
  });

  const registryWatchlistQuery = useQuery({
    queryKey: registryWatchlistQueryKey('all'),
    queryFn: () => registryClient!.getCertificationWatchlist({ limit: 500 }),
    enabled: Boolean(registryClient && packetDoc),
  });

  const registryCodeById = useMemo(() => {
    const map = new Map<string, { code: string; name?: string }>();
    for (const part of registryPartsQuery.data?.items ?? []) {
      map.set(part.id, { code: part.partNumber, name: part.name });
    }
    for (const supplier of registrySuppliersQuery.data?.items ?? []) {
      map.set(supplier.id, { code: supplier.supplierCode, name: supplier.name });
    }
    for (const item of registryWatchlistQuery.data?.items ?? []) {
      if (item.certification) {
        map.set(item.certification.id, { code: item.certification.certificateNumber });
      }
    }
    return map;
  }, [
    registryPartsQuery.data?.items,
    registrySuppliersQuery.data?.items,
    registryWatchlistQuery.data?.items,
  ]);

  function resolveRegistryCode(ref: string): string {
    return registryCodeById.get(ref)?.code ?? ref;
  }

  const accountIds = useMemo(() => {
    const ids = new Set<string>();
    if (accountId) {
      ids.add(accountId);
    }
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
    for (const reqRole of issueRoleDrafts) {
      if (reqRole.assigneeId) ids.add(reqRole.assigneeId);
    }
    for (const approval of approvalsData?.items ?? []) {
      ids.add(approval.approverId);
    }
    return Array.from(ids).sort();
  }, [accountId, packetDoc, issueRoleDrafts, approvalsData]);

  const usersQuery = useQuery<Record<string, string>>({
    queryKey: resolveUsersQueryKey(accountIds),
    queryFn: () => (client.resolveUsers ? client.resolveUsers(accountIds) : Promise.resolve({})),
    enabled: accountIds.length > 0 && Boolean(client.resolveUsers),
  });

  const userNames = useMemo(() => usersQuery.data ?? {}, [usersQuery.data]);
  const resolveUserName = (id: string) => userNames[id] ?? id;

  const generateMutation = useMutation({
    mutationFn: () => client.generatePacket(issueKey),
    onSuccess: async () => {
      setActionError(null);
      setGenerateSource(null);
      await invalidateApprovalWrites(queryClient, issueKey);
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to generate packet.');
    },
  });

  const issueMutation = useMutation({
    mutationFn: (options?: { requiredRoles?: PacketRequiredRole[]; approvalDueAt?: string }) => {
      // FEAT-011: a stale assessment cannot be issued without a recorded override reason.
      if (isStaleAssessment) {
        return issuePacketWithOverride(issueKey, packetId, {
          ...(options?.requiredRoles ? { requiredRoles: options.requiredRoles } : {}),
          ...(options?.approvalDueAt ? { approvalDueAt: options.approvalDueAt } : {}),
          staleOverrideReason: staleOverrideReason.trim(),
        });
      }
      return client.issuePacket(issueKey, packetId, options);
    },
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
    const defaultRoles: PacketRequiredRole[] = resolveRequiredRolesFromPolicy(
      undefined,
      packetDoc.change.changeType,
      packetDoc.change.riskLevel,
    ).map((role) => ({ role, required: true }));
    const baseRoles = packetDoc.packet.requiredRoles ?? defaultRoles;
    setIssueRoleDrafts(
      baseRoles.map((entry) => {
        const assigneeId = entry.assigneeId ?? accountId ?? undefined;
        return {
          role: entry.role,
          required: entry.required,
          ...(assigneeId ? { assigneeId } : {}),
        };
      }),
    );
    const defaultDate = new Date(
      Date.now() + DEFAULT_APPROVAL_POLICY.defaultVotingDays * 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    setIssueDueDate(
      packetDoc.packet.approvalDueAt ? packetDoc.packet.approvalDueAt.slice(0, 10) : defaultDate,
    );
    setIssueValidationError(null);
    setStaleOverrideReason('');
    setStaleOverrideError(null);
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
    onSuccess: async (_data, variables) => {
      setApprovalError(null);
      await invalidateApprovalWrites(queryClient, issueKey);
      setApprovalTarget(null);
      setApprovalMessage(
        `${formatLabel(variables.decision)} vote recorded for ${formatLabel(variables.role)}.`,
      );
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
        ...(packetVersion ? { version: packetVersion } : {}),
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
  // FEAT-011: drift leaves coverage stale. The packet boundary drops the raw flag, so the
  // coverage summary is the authoritative signal the client receives.
  const isStaleAssessment = packetDoc?.coverageSummary.coverageStatus === 'stale';
  const isBlocked = Boolean(packetDoc?.coverageSummary.packetBlocked);
  const isIssued = packetDoc?.packet.status === 'issued';
  const isDraft = packetDoc?.packet.status === 'draft';
  // A stale packet may still be issued through a recorded override; a missing scan or
  // implementation date blocks issuance entirely.
  const isDecisionBlocked = (isBlocked && !isStaleAssessment) || !isIssued || Boolean(isSuperseded);
  const isChangeApproved = packetDoc?.change.status === 'approved';
  const isChangeRejected =
    packetDoc?.change.status === 'in_review' && packetDoc?.change.disposition === 'rejected';
  const requiredRolesList = packetDoc?.packet.requiredRoles ?? [];
  const assignedRolesList = requiredRolesList.filter((r) => Boolean(r.assigneeId));
  const myAssignedRoles =
    accountId && assignedRolesList.length > 0
      ? assignedRolesList.filter((r) => r.assigneeId === accountId)
      : [];
  const isEligibleVoter =
    assignedRolesList.length === 0 || !accountId || myAssignedRoles.length > 0;
  const myRoleVotes = myAssignedRoles.map((entry) => {
    const vote =
      packetDoc && accountId
        ? [...approvals]
            .reverse()
            .find(
              (a) =>
                a.packetVersion === packetDoc.packet.version &&
                a.approverId === accountId &&
                a.role === entry.role,
            )
        : undefined;
    return { entry, vote };
  });
  const myCompletedVoteCount = myRoleVotes.filter((item) => Boolean(item.vote)).length;
  const myPendingVoteCount = myRoleVotes.length - myCompletedVoteCount;
  // Unreadable state keys on the register itself (03-ccb-packet.md: accessStatus other than
  // available), independent of the open-gap conditional state.
  const unreadableArtifacts = (packetDoc?.artifactSummary ?? []).filter(
    (artifact) => artifact.accessStatus !== 'available',
  );
  const unreadableCount = unreadableArtifacts.length;

  const renderGeneratePopover = (source: 'header' | 'banner' | 'empty') => (
    <ConfirmationDialog
      open={generateSource === source}
      placement="popover"
      title={
        packetDoc
          ? `Generate packet for ${packetDoc.change.jiraIssueKey}`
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
      onCancel={() => setGenerateSource(null)}
    />
  );

  const headerActions = packetDoc ? (
    <>
      <Link to={`/audit?changeId=${encodeURIComponent(issueKey)}`} className="cp-btn cp-btn-ghost">
        Audit trail
      </Link>
      {isSuperseded ? (
        <div className="cp-packet-generate-anchor">
          <button
            type="button"
            className="cp-btn cp-btn-secondary"
            onClick={() => setGenerateSource('header')}
            disabled={isBlocked || generateMutation.isPending}
          >
            Generate new version
          </button>
          {renderGeneratePopover('header')}
        </div>
      ) : null}
      <button
        type="button"
        className="cp-btn cp-btn-secondary"
        onClick={() => exportPdfMutation.mutate()}
        disabled={exportPdfMutation.isPending}
      >
        {exportPdfMutation.isPending ? (
          <>
            <span className="cp-packet-spinner" aria-hidden="true" />
            Generating PDF…
          </>
        ) : (
          'Export packet'
        )}
      </button>
      {isDraft ? (
        <button
          type="button"
          className="cp-btn cp-btn-primary"
          disabled={(isBlocked && !isStaleAssessment) || issueMutation.isPending}
          onClick={openIssueDialog}
        >
          {issueMutation.isPending
            ? 'Issuing…'
            : isStaleAssessment
              ? 'Override & issue'
              : 'Issue packet'}
        </button>
      ) : isEligibleVoter && myAssignedRoles.length === 0 ? (
        <>
          <button
            type="button"
            className="cp-btn cp-btn-primary"
            disabled={isDecisionBlocked}
            onClick={() => {
              setApprovalError(null);
              setApprovalTarget({ decision: 'approved' });
            }}
          >
            Approve
          </button>
          <button
            type="button"
            className="cp-btn cp-btn-destructive"
            disabled={isDecisionBlocked}
            onClick={() => {
              setApprovalError(null);
              setApprovalTarget({ decision: 'rejected' });
            }}
          >
            Reject
          </button>
        </>
      ) : null}
    </>
  ) : null;

  return (
    <AppShell
      title={packetDoc ? packetDoc.change.title : `CCB Packet (${issueKey})`}
      context={
        packetDoc ? `${packetDoc.change.jiraIssueKey} v${packetDoc.packet.version}` : issueKey
      }
      contextBadge={
        packetDoc ? (
          isChangeApproved && !isSuperseded ? (
            <StatusBadge status="complete" icon="disposition" label="Approved" />
          ) : isChangeRejected && !isSuperseded ? (
            <StatusBadge status="unavailable" icon="cross-circle" label="Changes requested" />
          ) : (
            <StatusBadge
              status={mapPacketStatusToBadge(packetDoc.packet.status)}
              icon={packetDoc.packet.status === 'superseded' ? 'clock' : 'info'}
              label={formatLabel(packetDoc.packet.status)}
            />
          )
        ) : undefined
      }
      backLink={{ to: `/changes/${encodeURIComponent(issueKey)}`, label: `Back to ${issueKey}` }}
      navItems={FULL_NAV_ITEMS}
      actions={headerActions}
    >
      <div className="cp-packet">
        <Toast
          title={actionError ? 'Action failed' : undefined}
          message={actionError}
          variant="error"
          onDismiss={() => setActionError(null)}
        />

        <Toast
          message={approvalMessage}
          variant="success"
          onDismiss={() => setApprovalMessage(null)}
        />

        <Toast message={exportMessage} variant="info" onDismiss={() => setExportMessage(null)} />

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
              <div className="cp-packet-generate-anchor">
                <button
                  type="button"
                  className="cp-btn cp-btn-primary"
                  onClick={() => setGenerateSource('empty')}
                >
                  Generate packet
                </button>
                {renderGeneratePopover('empty')}
              </div>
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
            {isBlocked && !isStaleAssessment ? (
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

            {isStaleAssessment ? (
              <div className="cp-packet-banner cp-packet-banner--warning" role="status">
                <div className="cp-packet-banner-body">
                  <p className="cp-packet-banner-title">Stale assessment</p>
                  <p className="cp-packet-banner-text">
                    Linked artifacts changed after the assessment. This packet cannot be issued
                    until the change is re-scanned or the board records a reason to accept the stale
                    register.
                  </p>
                  {isIssued ? (
                    <p className="cp-packet-banner-text">
                      Voting is open on the override-issued version. Later drift requires a new scan
                      or a new version.
                    </p>
                  ) : null}
                </div>
                <div className="cp-packet-stale-actions">
                  <Link
                    to={`/changes/${encodeURIComponent(issueKey)}`}
                    className="cp-btn cp-btn-secondary"
                  >
                    Re-scan in workspace
                  </Link>
                  {isDraft ? (
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      disabled={issueMutation.isPending}
                      onClick={openIssueDialog}
                    >
                      Override &amp; issue
                    </button>
                  ) : null}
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
                <div className="cp-packet-generate-anchor">
                  <button
                    type="button"
                    className="cp-btn cp-btn-primary"
                    onClick={() => setGenerateSource('banner')}
                    disabled={isBlocked || generateMutation.isPending}
                  >
                    Generate new version
                  </button>
                  {renderGeneratePopover('banner')}
                </div>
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
                          <span className="cp-packet-mono">
                            {resolveRegistryCode(item.artifactRef)}
                          </span>{' '}
                          — <StatusBadge status={mapAccessStatusToBadge(item.accessStatus)} /> (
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

            <div className="cp-packet-guide-bar">
              <p className="cp-packet-guide-text">
                {isDraft
                  ? 'Step 1 of 2 — Review the snapshot below, then click Issue packet to open board voting.'
                  : isSuperseded
                    ? 'This packet is superseded and read-only. Generate a new version to vote.'
                    : isChangeApproved
                      ? 'Board approved — All required board decisions have been recorded.'
                      : isChangeRejected
                        ? 'Changes requested — A board member rejected this packet. Address feedback or generate a new version.'
                        : 'Step 2 of 2 — Voting is open. Record your board role decision (Approve or Reject).'}
              </p>
            </div>

            <dl className="cp-packet-meta-strip" aria-label="Packet metadata">
              <div className="cp-packet-meta-cell">
                <dt>Part</dt>
                <dd>
                  <span className="cp-packet-part-chip">
                    {packetDoc.part.status === 'not_applicable'
                      ? 'Not applicable'
                      : (() => {
                          const resolved = registryCodeById.get(packetDoc.part.id);
                          const displayNumber = resolved?.code ?? packetDoc.part.partNumber;
                          const displayName =
                            resolved?.name ??
                            (packetDoc.part.name &&
                            packetDoc.part.name !== packetDoc.part.partNumber
                              ? packetDoc.part.name
                              : undefined);
                          return displayName && displayName !== displayNumber
                            ? `${displayNumber} (${displayName})`
                            : displayNumber;
                        })()}
                  </span>
                  {packetDoc.part.status === 'missing' ? (
                    <StatusBadge status="missing" label="Missing" />
                  ) : null}
                </dd>
              </div>
              <div className="cp-packet-meta-cell">
                <dt>Change owner</dt>
                <dd>
                  <span className="cp-packet-owner-badge">
                    <span className="cp-packet-owner-avatar" aria-hidden="true">
                      {getInitials(resolveUserName(packetDoc.change.ownerId))}
                    </span>
                    <span>{resolveUserName(packetDoc.change.ownerId)}</span>
                  </span>
                </dd>
              </div>
              <div className="cp-packet-meta-cell">
                <dt>Risk level</dt>
                <dd>
                  <StatusBadge
                    status={RISK_BADGE_VARIANT[packetDoc.change.riskLevel]}
                    showIcon={false}
                    label={formatLabel(packetDoc.change.riskLevel)}
                  />
                </dd>
              </div>
              <div className="cp-packet-meta-cell">
                <dt>Implementation date</dt>
                <dd>{packetDoc.change.implementationDate}</dd>
              </div>
            </dl>

            {isIssued && !isSuperseded && myAssignedRoles.length > 0 ? (
              <section className="cp-packet-vote-card" aria-label="Your board vote">
                <div className="cp-packet-vote-header">
                  <div>
                    <p className="cp-packet-vote-eyebrow">
                      {myAssignedRoles.length === 1 ? 'Your board vote' : 'Your board votes'}
                    </p>
                    <p className="cp-packet-vote-summary">
                      {myPendingVoteCount > 0 ? (
                        <>
                          You are assigned to{' '}
                          <strong>
                            {myAssignedRoles.length}{' '}
                            {myAssignedRoles.length === 1 ? 'board role' : 'board roles'}
                          </strong>{' '}
                          ({myPendingVoteCount} pending your decision).
                        </>
                      ) : (
                        <>
                          All <strong>{myAssignedRoles.length}</strong> assigned board{' '}
                          {myAssignedRoles.length === 1 ? 'vote' : 'votes'} recorded.
                        </>
                      )}
                    </p>
                  </div>
                  <div className="cp-packet-vote-header-right">
                    {packetDoc.packet.approvalDueAt ? (
                      <span className="cp-packet-muted">
                        Due {packetDoc.packet.approvalDueAt.slice(0, 10)}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="cp-btn cp-btn-ghost"
                      onClick={() => {
                        document
                          .getElementById('packet-board-checklist')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                    >
                      View board checklist ↓
                    </button>
                  </div>
                </div>

                <ul className="cp-packet-vote-rows">
                  {myRoleVotes.map(({ entry, vote }) => (
                    <li key={entry.role} className="cp-packet-vote-row">
                      <div className="cp-packet-vote-role-info">
                        <span className="cp-packet-vote-role-name">{formatLabel(entry.role)}</span>
                        {vote ? (
                          <span className="cp-packet-vote-role-meta">
                            Voted {formatLabel(vote.decision)} on {formatDateTime(vote.decidedAt)}
                            {vote.comment ? ` — "${vote.comment}"` : ''}
                          </span>
                        ) : (
                          <span className="cp-packet-muted">Awaiting your decision</span>
                        )}
                      </div>
                      <div className="cp-packet-vote-buttons">
                        {approvalMutation.isPending &&
                        approvalMutation.variables?.role === entry.role ? (
                          <span className="cp-packet-muted" role="status">
                            <span className="cp-packet-spinner" aria-hidden="true" /> Recording{' '}
                            {formatLabel(approvalMutation.variables.decision)}…
                          </span>
                        ) : vote ? (
                          <>
                            <StatusBadge
                              status={mapDecisionToBadge(vote.decision)}
                              icon={mapDecisionIcon(vote.decision)}
                              label={formatLabel(vote.decision)}
                            />
                            <button
                              type="button"
                              className="cp-btn cp-btn-secondary"
                              disabled={isDecisionBlocked || approvalMutation.isPending}
                              onClick={() => {
                                setApprovalError(null);
                                setApprovalTarget({
                                  decision: vote.decision,
                                  role: entry.role as ApprovalRole,
                                });
                              }}
                            >
                              Change vote
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="cp-btn cp-btn-primary"
                              disabled={isDecisionBlocked || approvalMutation.isPending}
                              onClick={() => {
                                setApprovalError(null);
                                setApprovalTarget({
                                  decision: 'approved',
                                  role: entry.role as ApprovalRole,
                                });
                              }}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="cp-btn cp-btn-destructive"
                              disabled={isDecisionBlocked || approvalMutation.isPending}
                              onClick={() => {
                                setApprovalError(null);
                                setApprovalTarget({
                                  decision: 'rejected',
                                  role: entry.role as ApprovalRole,
                                });
                              }}
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              className="cp-btn cp-btn-secondary"
                              disabled={isDecisionBlocked || approvalMutation.isPending}
                              onClick={() => {
                                setApprovalError(null);
                                setApprovalTarget({
                                  decision: 'abstained',
                                  role: entry.role as ApprovalRole,
                                });
                              }}
                            >
                              Abstain
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section
              id="packet-coverage"
              className="cp-packet-hero"
              aria-label="Coverage statement"
            >
              <div className="cp-packet-statement">
                <div className="cp-packet-approval-header">
                  <div className="cp-packet-approval-meta">
                    <h2 className="cp-packet-section-title">Coverage statement</h2>
                    <span className="cp-packet-muted">
                      {packetDoc.coverageSummary.coveredCount} of{' '}
                      {packetDoc.coverageSummary.artifactCount} artifacts
                    </span>
                  </div>
                  <span className="cp-packet-muted">
                    Generated {formatDateTime(packetDoc.packet.generatedAt)}
                  </span>
                </div>
                <div className="cp-sr-only">
                  <p>{packetDoc.coverageStatement.headline}</p>
                  <p>{packetDoc.coverageStatement.checkedSummary}</p>
                  <p>{packetDoc.coverageStatement.notCheckedSummary}</p>
                  <p>{packetDoc.coverageStatement.unreadableSummary}</p>
                </div>
                <CoverageBar
                  value={packetDoc.coverageSummary.coveragePercent}
                  threshold={packetDoc.coverageSummary.coverageThreshold}
                />
                <dl className="cp-packet-statement-list">
                  <div className="cp-packet-statement-row">
                    <dt>Checked</dt>
                    <dd>
                      <ul className="cp-packet-checklist">
                        <li className="cp-packet-checklist-item">
                          <span className="cp-packet-check-icon cp-packet-check-icon--success">
                            <SemanticIcon name="disposition" size="sm" />
                          </span>
                          <span>
                            <strong>{packetDoc.coverageSummary.readableCount}</strong>{' '}
                            {packetDoc.coverageSummary.readableCount === 1
                              ? 'artifact'
                              : 'artifacts'}{' '}
                            reviewed
                          </span>
                        </li>
                        <li className="cp-packet-checklist-item">
                          <span
                            className={`cp-packet-check-icon ${
                              packetDoc.coverageSummary.affectedCount > 0
                                ? 'cp-packet-check-icon--warning'
                                : 'cp-packet-check-icon--success'
                            }`}
                          >
                            <SemanticIcon
                              name={
                                packetDoc.coverageSummary.affectedCount > 0
                                  ? 'impact'
                                  : 'disposition'
                              }
                              size="sm"
                            />
                          </span>
                          <span>
                            <strong>{packetDoc.coverageSummary.affectedCount}</strong> affected
                          </span>
                        </li>
                        <li className="cp-packet-checklist-item">
                          <span className="cp-packet-check-icon cp-packet-check-icon--success">
                            <SemanticIcon name="disposition" size="sm" />
                          </span>
                          <span>
                            <strong>{packetDoc.coverageSummary.notAffectedCount}</strong> not
                            affected
                          </span>
                        </li>
                        {packetDoc.coverageSummary.undispositionedCount > 0 ? (
                          <li className="cp-packet-checklist-item">
                            <span className="cp-packet-check-icon cp-packet-check-icon--warning">
                              <SemanticIcon name="clock" size="sm" />
                            </span>
                            <span>
                              <strong>{packetDoc.coverageSummary.undispositionedCount}</strong>{' '}
                              pending disposition
                            </span>
                          </li>
                        ) : null}
                        <li className="cp-packet-checklist-item">
                          <span
                            className={`cp-packet-check-icon ${
                              packetDoc.coverageSummary.certificateExpiryEvaluation === 'evaluated'
                                ? 'cp-packet-check-icon--success'
                                : 'cp-packet-check-icon--warning'
                            }`}
                          >
                            <SemanticIcon
                              name={
                                packetDoc.coverageSummary.certificateExpiryEvaluation ===
                                'evaluated'
                                  ? 'disposition'
                                  : 'gap'
                              }
                              size="sm"
                            />
                          </span>
                          <span>
                            Certificate expiry{' '}
                            <strong>
                              {packetDoc.coverageSummary.certificateExpiryEvaluation === 'evaluated'
                                ? 'evaluated'
                                : 'not evaluated'}
                            </strong>
                          </span>
                        </li>
                      </ul>
                    </dd>
                  </div>
                  <div className="cp-packet-statement-row">
                    <dt>Scope</dt>
                    <dd>
                      <ul className="cp-packet-checklist">
                        <li className="cp-packet-checklist-item">
                          <span className="cp-packet-check-icon cp-packet-check-icon--success">
                            <SemanticIcon name="disposition" size="sm" />
                          </span>
                          <span>Direct Jira &amp; Confluence links checked</span>
                        </li>
                        <li className="cp-packet-checklist-item">
                          <span
                            className={`cp-packet-check-icon ${
                              packetDoc.coverageSummary.isPartialCoverage
                                ? 'cp-packet-check-icon--warning'
                                : 'cp-packet-check-icon--success'
                            }`}
                          >
                            <SemanticIcon
                              name={
                                packetDoc.coverageSummary.isPartialCoverage ? 'gap' : 'disposition'
                              }
                              size="sm"
                            />
                          </span>
                          <span>
                            {packetDoc.coverageSummary.isPartialCoverage ? (
                              <>
                                Teamwork Graph discovery skipped <strong>(partial scope)</strong>
                              </>
                            ) : (
                              <>
                                Teamwork Graph discovery included <strong>(full scope)</strong>
                              </>
                            )}
                          </span>
                        </li>
                      </ul>
                    </dd>
                  </div>
                  <div className="cp-packet-statement-row">
                    <dt>Readability</dt>
                    <dd>
                      <ul className="cp-packet-checklist">
                        {packetDoc.coverageStatement.unreadableArtifacts.length === 0 ? (
                          <li className="cp-packet-checklist-item">
                            <span className="cp-packet-check-icon cp-packet-check-icon--success">
                              <SemanticIcon name="disposition" size="sm" />
                            </span>
                            <span>
                              All <strong>{packetDoc.coverageSummary.artifactCount}</strong> linked{' '}
                              {packetDoc.coverageSummary.artifactCount === 1
                                ? 'artifact'
                                : 'artifacts'}{' '}
                              readable at assessment time
                            </span>
                          </li>
                        ) : (
                          <li className="cp-packet-checklist-item">
                            <span className="cp-packet-check-icon cp-packet-check-icon--warning">
                              <SemanticIcon name="gap" size="sm" />
                            </span>
                            <span>
                              <strong>
                                {packetDoc.coverageStatement.unreadableArtifacts.length}
                              </strong>{' '}
                              restricted — title and content redacted due to permissions
                            </span>
                          </li>
                        )}
                      </ul>
                    </dd>
                  </div>
                </dl>

                {packetDoc.coverageStatement.unreadableArtifacts.length > 0 ? (
                  <div>
                    <h3 className="cp-packet-banner-title">Unreadable artifacts</h3>
                    <ul className="cp-packet-banner-list">
                      {packetDoc.coverageStatement.unreadableArtifacts.map((item) => (
                        <li key={item.id}>
                          <span className="cp-packet-mono">
                            {resolveRegistryCode(item.artifactRef)}
                          </span>{' '}
                          — <StatusBadge status={mapAccessStatusToBadge(item.accessStatus)} /> (
                          {item.reason})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </section>

            <section
              id="packet-artifacts"
              className="cp-packet-panel"
              aria-label="Artifact summary"
            >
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
                        <th scope="col">Relationships</th>
                        <th scope="col">Disposition</th>
                        <th scope="col">Severity</th>
                        <th scope="col">Reviewer</th>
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
                            <th scope="row" className="cp-packet-artifact-th">
                              <div className="cp-packet-artifact-title-row">
                                {isAvailable && href ? (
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
                                    <span>{artifact.title ?? artifact.artifactRef}</span>
                                    <SemanticIcon name="external-link" />
                                  </a>
                                ) : isAvailable && artifact.title ? (
                                  <span>{artifact.title}</span>
                                ) : (
                                  <span className="cp-packet-mono">
                                    {resolveRegistryCode(artifact.artifactRef)}
                                  </span>
                                )}
                              </div>
                              <div className="cp-packet-artifact-meta">
                                <span className="cp-packet-mono">
                                  {resolveRegistryCode(artifact.artifactRef)}
                                </span>
                                <span className="cp-packet-type-tag">
                                  {formatLabel(artifact.artifactType)}
                                </span>
                                {!isAvailable ? (
                                  <StatusBadge
                                    status={mapAccessStatusToBadge(artifact.accessStatus)}
                                  />
                                ) : null}
                              </div>
                            </th>
                            <td>{artifact.relationships.map(formatLabel).join(', ')}</td>
                            <td>
                              <StatusBadge status={mapDispositionToBadge(artifact.disposition)} />
                            </td>
                            <td className="cp-packet-nowrap">
                              <span
                                className={`cp-packet-severity-badge cp-packet-severity-badge--${artifact.severity}`}
                              >
                                {formatLabel(artifact.severity)}
                              </span>
                            </td>
                            <td>
                              {artifact.ownerId ? (
                                <span className="cp-packet-owner-badge">
                                  <span className="cp-packet-owner-avatar" aria-hidden="true">
                                    {getInitials(resolveUserName(artifact.ownerId))}
                                  </span>
                                  <span>{resolveUserName(artifact.ownerId)}</span>
                                </span>
                              ) : (
                                <span className="cp-packet-muted">Unassigned</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section
              id="packet-gaps"
              className={
                packetDoc.coverageStatement.gaps.length === 0
                  ? 'cp-packet-gaps-empty'
                  : 'cp-packet-panel'
              }
              aria-label="Gap summary"
            >
              {(() => {
                const openGaps = packetDoc.coverageStatement.gaps.filter(
                  (gap) => gap.status === 'open',
                );
                const resolvedGaps = packetDoc.coverageStatement.gaps.filter(
                  (gap) => gap.status !== 'open',
                );
                const visibleGaps = showResolvedGaps ? packetDoc.coverageStatement.gaps : openGaps;

                return (
                  <>
                    <div className="cp-packet-approval-header">
                      <h2 className="cp-packet-section-title">
                        Open coverage gaps ({openGaps.length})
                      </h2>
                      {resolvedGaps.length > 0 ? (
                        <button
                          type="button"
                          className="cp-btn cp-btn-secondary"
                          aria-expanded={showResolvedGaps}
                          onClick={() => setShowResolvedGaps((prev) => !prev)}
                        >
                          {showResolvedGaps ? 'Hide' : 'Show'} {resolvedGaps.length} resolved{' '}
                          {resolvedGaps.length === 1 ? 'gap' : 'gaps'}
                        </button>
                      ) : null}
                    </div>
                    {visibleGaps.length === 0 ? (
                      <p className="cp-packet-muted">No open coverage gaps.</p>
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
                            {visibleGaps.map((gap) => (
                              <tr key={gap.id}>
                                <th scope="row">
                                  <span className="cp-packet-gap-type">
                                    {formatLabel(gap.gapType)}
                                  </span>
                                </th>
                                <td className="cp-packet-gap-description">
                                  {formatGapDescription(gap.description)}
                                </td>
                                <td className="cp-packet-nowrap">
                                  <span
                                    className={`cp-packet-severity-badge cp-packet-severity-badge--${gap.severity}`}
                                  >
                                    {formatLabel(gap.severity)}
                                  </span>
                                </td>
                                <td className="cp-packet-nowrap">
                                  <StatusBadge
                                    status={gap.status === 'open' ? 'incomplete' : 'complete'}
                                    label={formatLabel(gap.status)}
                                  />
                                </td>
                                <td className="cp-packet-gap-note">{gap.resolutionNote ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                );
              })()}
            </section>

            <section
              id="packet-board-checklist"
              className="cp-packet-panel"
              aria-label="Board approval checklist"
            >
              {(() => {
                const hasChecklist =
                  (packetDoc.packet.requiredRoles && packetDoc.packet.requiredRoles.length > 0) ||
                  isIssued;
                const checklistRoles: PacketRequiredRole[] = hasChecklist
                  ? packetDoc.packet.requiredRoles && packetDoc.packet.requiredRoles.length > 0
                    ? packetDoc.packet.requiredRoles
                    : resolveRequiredRolesFromPolicy(
                        undefined,
                        packetDoc.change.changeType,
                        packetDoc.change.riskLevel,
                      ).map((role) => ({ role, required: true }))
                  : [];
                const mandatory = checklistRoles.filter((r) => r.required);
                const versionApprovals = approvals.filter(
                  (a) => a.packetVersion === packetDoc.packet.version,
                );
                const extraApprovals = approvals.filter(
                  (a) =>
                    a.packetVersion !== packetDoc.packet.version ||
                    !checklistRoles.some((r) => r.role === a.role),
                );
                const latestByRole = new Map<string, (typeof versionApprovals)[number]>();
                for (const item of versionApprovals) {
                  latestByRole.set(item.role, item);
                }
                const approvedCount = mandatory.filter(
                  (r) => latestByRole.get(r.role)?.decision === 'approved',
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
                        {hasChecklist
                          ? `Board approval checklist (${approvedCount} of ${mandatory.length} required)`
                          : `Board approvals (${approvals.length})`}
                      </h2>
                      {dueIso ? (
                        <StatusBadge
                          status={isOverdue ? 'missing' : 'complete'}
                          icon={isOverdue ? 'warning' : 'clock'}
                          label={
                            isOverdue
                              ? `Overdue (due ${dueIso.slice(0, 10)})`
                              : `Due ${dueIso.slice(0, 10)}`
                          }
                        />
                      ) : null}
                    </div>

                    {hasChecklist ? (
                      <ul className="cp-packet-approval-list">
                        {checklistRoles.map((entry) => {
                          const latestForRole = latestByRole.get(entry.role);
                          const statusVariant = latestForRole
                            ? mapDecisionToBadge(latestForRole.decision)
                            : 'unknown';
                          const statusLabel = latestForRole
                            ? formatLabel(latestForRole.decision)
                            : 'Pending';
                          const displayPersonId = latestForRole?.approverId ?? entry.assigneeId;
                          const votedByDelegate = Boolean(
                            latestForRole &&
                            entry.assigneeId &&
                            latestForRole.approverId !== entry.assigneeId,
                          );
                          return (
                            <li key={entry.role} className="cp-packet-approval-item">
                              <div className="cp-packet-approval-header">
                                <div className="cp-packet-approval-meta">
                                  <span>{formatLabel(entry.role)}</span>
                                  {entry.required ? null : (
                                    <span className="cp-packet-type-tag">Optional</span>
                                  )}
                                  {displayPersonId ? (
                                    <span className="cp-packet-owner-badge">
                                      <span className="cp-packet-owner-avatar" aria-hidden="true">
                                        {getInitials(resolveUserName(displayPersonId))}
                                      </span>
                                      <span>{resolveUserName(displayPersonId)}</span>
                                    </span>
                                  ) : (
                                    <span className="cp-packet-muted">Unassigned</span>
                                  )}
                                  {votedByDelegate && entry.assigneeId ? (
                                    <span className="cp-packet-muted">
                                      Assigned {resolveUserName(entry.assigneeId)}
                                    </span>
                                  ) : null}
                                  {latestForRole?.isFormerApprover ? (
                                    <StatusBadge status="unavailable" label="Former approver" />
                                  ) : null}
                                </div>
                                <StatusBadge
                                  status={statusVariant}
                                  icon={
                                    latestForRole
                                      ? mapDecisionIcon(latestForRole.decision)
                                      : 'clock'
                                  }
                                  label={statusLabel}
                                />
                              </div>
                              {latestForRole?.comment ? (
                                <p className="cp-packet-approval-comment">
                                  {latestForRole.comment}
                                </p>
                              ) : null}
                              {latestForRole ? (
                                <p className="cp-packet-muted">
                                  Packet v{latestForRole.packetVersion} ·{' '}
                                  {formatDateTime(latestForRole.decidedAt)}
                                </p>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    ) : approvals.length === 0 ? (
                      <p className="cp-packet-muted">No board decisions recorded yet.</p>
                    ) : null}

                    {extraApprovals.length > 0 ? (
                      <ul className="cp-packet-approval-list">
                        {extraApprovals.map((approval) => (
                          <li key={approval.id} className="cp-packet-approval-item">
                            <div className="cp-packet-approval-header">
                              <div className="cp-packet-approval-meta">
                                <span className="cp-packet-owner-badge">
                                  <span className="cp-packet-owner-avatar" aria-hidden="true">
                                    {getInitials(resolveUserName(approval.approverId))}
                                  </span>
                                  <span>{resolveUserName(approval.approverId)}</span>
                                </span>
                                <span className="cp-packet-type-tag">
                                  {formatLabel(approval.role)}
                                </span>
                                {approval.isFormerApprover ? (
                                  <StatusBadge status="unavailable" label="Former approver" />
                                ) : null}
                              </div>
                              <StatusBadge
                                status={mapDecisionToBadge(approval.decision)}
                                icon={mapDecisionIcon(approval.decision)}
                                label={formatLabel(approval.decision)}
                              />
                            </div>
                            {approval.comment ? (
                              <p className="cp-packet-approval-comment">{approval.comment}</p>
                            ) : null}
                            <p className="cp-packet-muted">
                              Packet v{approval.packetVersion} ·{' '}
                              {formatDateTime(approval.decidedAt)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </>
                );
              })()}
            </section>
          </>
        ) : null}

        {isIssueOpen ? (
          <div className="cp-drawer-overlay">
            <div className="cp-drawer-backdrop" onClick={() => setIsIssueOpen(false)} />
            <div
              className="cp-drawer-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="issue-packet-dialog-title"
            >
              <h2 id="issue-packet-dialog-title" className="cp-dialog-title">
                {isStaleAssessment
                  ? 'Override the stale assessment and issue this packet'
                  : 'Issue CCB packet for board voting'}
              </h2>
              <form
                className="cp-approval-form"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  if (isStaleAssessment && staleOverrideReason.trim().length < 10) {
                    setStaleOverrideError(
                      'Record why the board accepts the stale register (at least 10 characters).',
                    );
                    return;
                  }
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDueDate.trim())) {
                    setIssueValidationError('Enter a valid voting deadline in YYYY-MM-DD format.');
                    return;
                  }
                  setStaleOverrideError(null);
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

                {isStaleAssessment ? (
                  <div className="cp-approval-field">
                    <p className="cp-packet-banner-text">
                      Linked artifacts changed after the assessment. The reason below is written to
                      the audit trail with this issue action.
                    </p>
                    <label htmlFor="stale-override-reason" className="cp-approval-label">
                      Override reason
                    </label>
                    <textarea
                      id="stale-override-reason"
                      className="cp-packet-override-textarea"
                      rows={3}
                      value={staleOverrideReason}
                      disabled={issueMutation.isPending}
                      aria-invalid={Boolean(staleOverrideError)}
                      aria-describedby={
                        staleOverrideError ? 'stale-override-reason-error' : undefined
                      }
                      placeholder="For example: Board accepted the stale register at the 4 December meeting."
                      onChange={(event) => {
                        setStaleOverrideReason(event.target.value);
                        if (staleOverrideError) {
                          setStaleOverrideError(null);
                        }
                      }}
                    />
                    {staleOverrideError ? (
                      <p
                        id="stale-override-reason-error"
                        className="cp-approval-error"
                        role="alert"
                      >
                        {staleOverrideError}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className="cp-approval-field">
                  <span className="cp-approval-label">Board reviewers &amp; leads</span>
                  <ul className="cp-packet-approval-list">
                    {issueRoleDrafts.map((entry) => (
                      <li key={entry.role} className="cp-packet-role-card">
                        <div className="cp-packet-approval-header">
                          <span className="cp-packet-role-name">{formatLabel(entry.role)}</span>
                          <div className="cp-packet-role-actions">
                            <StatusBadge
                              status={entry.required ? 'complete' : 'deferred'}
                              label={entry.required ? 'Required' : 'Optional'}
                            />
                            {issueRoleDrafts.length > 1 ? (
                              <button
                                type="button"
                                className="cp-btn cp-btn-ghost cp-packet-role-remove"
                                disabled={issueMutation.isPending}
                                aria-label={`Remove ${formatLabel(entry.role)}`}
                                title={`Remove ${formatLabel(entry.role)}`}
                                onClick={() =>
                                  setIssueRoleDrafts((prev) =>
                                    prev.filter((item) => item.role !== entry.role),
                                  )
                                }
                              >
                                <SemanticIcon name="close" size="sm" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                        <div className="cp-packet-role-assignee-row">
                          <label
                            htmlFor={`issue-role-lead-${entry.role}`}
                            className="cp-packet-role-lead-label"
                          >
                            Lead
                          </label>
                          <UserPicker
                            id={`issue-role-lead-${entry.role}`}
                            className="cp-user-picker-input cp-packet-lead-input"
                            value={entry.assigneeId ?? ''}
                            displayValue={
                              entry.assigneeId ? resolveUserName(entry.assigneeId) : undefined
                            }
                            placeholder="Search person by name…"
                            disabled={issueMutation.isPending}
                            searchUsers={client.searchUsers}
                            onChange={(value) =>
                              setIssueRoleDrafts((prev) =>
                                prev.map((item) =>
                                  item.role === entry.role
                                    ? {
                                        role: item.role,
                                        required: item.required,
                                        ...(value ? { assigneeId: value } : {}),
                                      }
                                    : item,
                                ),
                              )
                            }
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                  {(() => {
                    const availableRoles = APPROVAL_ROLE_OPTIONS.filter(
                      (opt) => !issueRoleDrafts.some((draft) => draft.role === opt.value),
                    );
                    if (availableRoles.length === 0) return null;
                    return (
                      <div className="cp-packet-role-add-row">
                        <Select
                          id="issue-add-role"
                          ariaLabel="Add board role"
                          value=""
                          placeholder="+ Add board role…"
                          options={availableRoles}
                          disabled={issueMutation.isPending}
                          onChange={(value) => {
                            if (!value) return;
                            setIssueRoleDrafts((prev) => [
                              ...prev,
                              {
                                role: value as ApprovalRole,
                                required: true,
                                ...(accountId ? { assigneeId: accountId } : {}),
                              },
                            ]);
                          }}
                        />
                      </div>
                    );
                  })()}
                </div>

                <div className="cp-approval-field">
                  <label htmlFor="issue-voting-deadline" className="cp-approval-label">
                    Voting deadline (advisory SLA)
                  </label>
                  <input
                    id="issue-voting-deadline"
                    type="date"
                    className="cp-packet-lead-input"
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
                    {issueMutation.isPending
                      ? 'Issuing…'
                      : isStaleAssessment
                        ? 'Record override & issue'
                        : 'Confirm & Issue packet'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {approvalTarget ? (
          <ApprovalForm
            open
            decision={approvalTarget.decision}
            initialRole={approvalTarget.role ?? ''}
            isSubmitting={approvalMutation.isPending}
            serverError={approvalError}
            onSubmit={(values) => approvalMutation.mutate(values)}
            onCancel={() => {
              setApprovalError(null);
              setApprovalTarget(null);
            }}
          />
        ) : null}
      </div>
    </AppShell>
  );
}
