import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import { openExternalUrl } from '../../bootstrap/forge';
import { useForgeRuntimeContext } from '../../bootstrap/forgeContext';
import { AppShell } from '../../components/AppShell';
import { FULL_NAV_ITEMS } from '../../components/app-shell-nav';
import { CoverageBar } from '../../components/CoverageBar';
import { DataTableToolbar } from '../../components/DataTableToolbar';
import { EmptyState } from '../../components/EmptyState';
import { FieldInfo } from '../../components/FieldInfo';
import { SemanticIcon, type SemanticIconName } from '../../components/icons';
import { Select } from '../../components/Select';
import { StatusBadge, type StatusBadgeVariant } from '../../components/StatusBadge';
import { Toast } from '../../components/Toast';
import { UserPicker } from '../../components/UserPicker';
import { ConfirmationDialog } from '../../components/dialogs/ConfirmationDialog';
import { resolveArtifactHref } from '../../lib/artifact-href';
import { formatLabel } from '../../lib/format';
import { DraftAssessmentDrawer, type AgentChatMessage } from './DraftAssessmentDrawer';
import { StartAssessmentCard } from './StartAssessmentCard';
import { startChangedScan as defaultChangedScan } from './drift-scan-client';
import { useDialogFocus } from './useDialogFocus';
import {
  createBridgeChangeWorkspaceClient,
  createBridgeImpactWorkspaceClient,
  createBridgeRegistryClient,
  type ChangeWorkspaceApiClient,
  type ImpactWorkspaceApiClient,
} from '../../api/client';
import {
  agentEnabledQueryKey,
  changeQueryKey,
  ccbPacketQueryKey,
  coverageSummaryQueryKey,
  impactArtifactsQueryKey,
  invalidateArtifactCoverage,
  invalidateArtifactWrites,
  invalidateChangesList,
  invalidateCoverageWrites,
  invalidateRegistryWrites,
  invalidateScanState,
  registryPartsQueryKey,
  registrySuppliersQueryKey,
  registryWatchlistQueryKey,
  resolveUsersQueryKey,
  scanStatusPollOptions,
  scanStatusQueryKey,
} from '../../api/queries';
import {
  ArtifactDispositionSchema,
  ArtifactRelationshipSchema,
  ArtifactTypeSchema,
  DEFAULT_MANUAL_ARTIFACT_DRAFT,
  isPastIsoDate,
  isPartRequiredForChangeType,
  mapAccessStatusToBadge,
  mapDispositionToBadge,
  RiskLevelSchema,
  validateManualArtifactDraft,
  type AddManualArtifactInput,
  type AgentFinding,
  type AgentResponse,
  type ArtifactDisposition,
  type ArtifactRelationship,
  type ArtifactType,
  type CertificationRecord,
  type ChangeStatus,
  type ChangeType,
  type CoverageGap,
  type GapResolutionAction,
  type RiskLevel,
  type ImpactArtifact,
  type ManualArtifactDraft,
  type PartRecord,
  type ResolveCoverageGapInput,
  type ScanStepProgress,
  type StartScanResponse,
  type UpdateArtifactDispositionInput,
  type UpdateChangeInput,
} from '../../api/schemas';
import { CertificateDetailDrawer } from '../registry/CertificateDetailDrawer';
import { LinkSupplierModal } from '../registry/LinkSupplierModal';
import { PartDetailDrawer } from '../registry/PartDetailDrawer';
import { RenewCertificateModal } from '../registry/RenewCertificateModal';
import { SupplierDetailDrawer } from '../registry/SupplierDetailDrawer';
import '../registry/Registry.css';
import './ChangeWorkspace.css';

const ARTIFACTS_PAGE_SIZE = 100;

const RISK_BADGE_VARIANT: Record<RiskLevel, StatusBadgeVariant> = {
  critical: 'affected',
  high: 'unavailable',
  medium: 'unknown',
  low: 'not-affected',
};

const STATUS_BADGE_VARIANT: Record<ChangeStatus, StatusBadgeVariant> = {
  draft: 'unknown',
  scanning: 'unverified',
  assessing: 'unverified',
  in_review: 'deferred',
  approved: 'not-affected',
  implementing: 'stale',
  closed: 'complete',
  orphaned: 'missing',
};

const STATUS_BADGE_ICON: Record<ChangeStatus, SemanticIconName> = {
  draft: 'info',
  scanning: 'clock',
  assessing: 'impact',
  in_review: 'clock',
  approved: 'disposition',
  implementing: 'info',
  closed: 'disposition',
  orphaned: 'cross-circle',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  if (!first) return '?';
  const last = parts.at(-1);
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

function DisabledTooltip({ reason, children }: { reason?: string; children: ReactNode }) {
  if (!reason) {
    return <>{children}</>;
  }
  return (
    <span className="cp-tooltip-wrap" data-tooltip={reason}>
      {children}
    </span>
  );
}

function handleArtifactLinkClick(event: MouseEvent<HTMLAnchorElement>, href: string): void {
  if (
    typeof window !== 'undefined' &&
    window.parent !== window &&
    import.meta.env?.MODE !== 'test'
  ) {
    event.preventDefault();
    void openExternalUrl(href);
  }
}

function isNotFoundError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: string }).code;
  if (code === 'NOT_FOUND') return true;
  return /\bnot found\b/i.test(err.message);
}

export interface ChangeWorkspaceProps {
  apiClient?: ChangeWorkspaceApiClient;
  intakeClient?: Pick<ImpactWorkspaceApiClient, 'lookupJiraIssue' | 'createChange' | 'searchUsers'>;
  issueKeyOverride?: string;
  /** Injectable selective re-scan for tests; defaults to the bridge implementation. */
  changedScan?: (changeId: string) => Promise<StartScanResponse>;
}

const REGISTER_FILTER_OPTIONS = [
  { value: '', label: 'All dispositions' },
  { value: 'affected', label: 'Affected' },
  { value: 'not_affected', label: 'Not affected' },
  { value: 'unknown', label: 'Unknown' },
  { value: 'deferred', label: 'Deferred' },
] as const;

/**
 * Change Workspace screen (/changes/:issueKey, FEAT-001, FEAT-002, FEAT-003,
 * 02-change-workspace.md, NFR-001, NFR-004, NFR-031, NFR-034).
 */
function isRegistryArtifactType(artifactType: string): boolean {
  return (
    artifactType === 'part_record' ||
    artifactType === 'supplier_record' ||
    artifactType === 'certification_record'
  );
}

function formatArtifactSourceLabel(artifact: ImpactArtifact): string {
  if (artifact.source === 'manual') {
    return 'Added manually';
  }
  if (artifact.source === 'graph_scan') {
    return 'Teamwork Graph';
  }
  if (isRegistryArtifactType(artifact.artifactType)) {
    return 'Via Registry';
  }
  return 'Direct link';
}

function buildFallbackScanSteps(
  hasPart: boolean,
  stage: 'discovering' | 'probing' | 'computing',
  cursor: number,
  totalCandidates: number,
): ScanStepProgress[] {
  const discoveryDone = stage !== 'discovering';
  const probingDone = stage === 'computing';
  return [
    {
      key: 'direct',
      label: 'Jira & Confluence links',
      status: discoveryDone ? 'completed' : 'running',
      detail: discoveryDone ? 'Links checked' : 'Checking issue & page links…',
    },
    {
      key: 'graph',
      label: 'Teamwork Graph',
      status: discoveryDone ? 'completed' : 'running',
      detail: discoveryDone ? 'Graph checked' : 'Querying graph relationships…',
    },
    {
      key: 'registry',
      label: 'Supply Chain Registry',
      status: !hasPart ? 'skipped' : discoveryDone ? 'completed' : 'running',
      detail: !hasPart
        ? 'No linked part on change'
        : discoveryDone
          ? 'Registry checked'
          : 'Tracing part, suppliers & certificates…',
    },
    {
      key: 'probing',
      label: 'Access & readability check',
      status: probingDone ? 'completed' : stage === 'probing' ? 'running' : 'pending',
      detail: probingDone
        ? `${totalCandidates} checked`
        : stage === 'probing'
          ? `${cursor} of ${totalCandidates} checked…`
          : 'Waiting for discovery…',
    },
  ];
}

function renderScanStepList(steps: ScanStepProgress[]) {
  return (
    <ul className="cp-scan-steps" aria-label="Impact scan steps">
      {steps.map((step, index) => (
        <li key={step.key} className={`cp-scan-step cp-scan-step--${step.status}`}>
          <div className="cp-scan-step-top">
            <span className="cp-scan-step-num">0{index + 1}</span>
            {step.status === 'running' ? (
              <span className="cp-scan-step-spinner" aria-hidden="true" />
            ) : (
              <span className={`cp-scan-step-icon cp-scan-step-icon--${step.status}`}>
                <SemanticIcon
                  name={
                    step.status === 'completed'
                      ? 'disposition'
                      : step.status === 'warning'
                        ? 'warning'
                        : 'clock'
                  }
                  size="sm"
                />
              </span>
            )}
          </div>
          <span className="cp-scan-step-label">{step.label}</span>
          {step.detail ? <span className="cp-scan-step-detail">{step.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function ChangeWorkspace({
  apiClient,
  intakeClient,
  issueKeyOverride,
  changedScan = defaultChangedScan,
}: ChangeWorkspaceProps) {
  const { siteUrl } = useForgeRuntimeContext();
  const navigate = useNavigate();
  const params = useParams<{ issueKey: string }>();
  const issueKey = issueKeyOverride ?? params.issueKey ?? '';
  const client = useMemo(() => apiClient ?? createBridgeChangeWorkspaceClient(), [apiClient]);
  const resolvedIntakeClient = useMemo(
    () => intakeClient ?? createBridgeImpactWorkspaceClient(),
    [intakeClient],
  );
  const registryClient = useMemo(
    () => (apiClient ? null : createBridgeRegistryClient()),
    [apiClient],
  );
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'register' | 'coverage'>('register');
  const [searchTerm, setSearchTerm] = useState('');
  const [dispositionFilter, setDispositionFilter] = useState<ArtifactDisposition | ''>('');
  const [artifactOffset, setArtifactOffset] = useState(0);
  const [focusedRowIndex, setFocusedRowIndex] = useState(0);
  const [activeRunId, setActiveRunId] = useState<string | undefined>(undefined);
  const [announcement, setAnnouncement] = useState('');
  const [ownerDrafts, setOwnerDrafts] = useState<Record<string, string>>({});
  const [implDateDraft, setImplDateDraft] = useState<string | undefined>(undefined);
  const [changeUpdateError, setChangeUpdateError] = useState<string | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isEditChangeOpen, setIsEditChangeOpen] = useState(false);
  const [editChangeDraft, setEditChangeDraft] = useState<{
    title: string;
    description: string;
    partId: string;
    ownerId: string;
    changeType: string;
    riskLevel: string;
    reason: string;
    implementationDate: string;
  } | null>(null);
  const [editingArtifact, setEditingArtifact] = useState<ImpactArtifact | null>(null);
  const [editArtifactDraft, setEditArtifactDraft] = useState<{
    disposition: ArtifactDisposition;
    severity: string;
    ownerId: string;
    requiredAction: string;
    evidenceUrl: string;
    rationale: string;
  } | null>(null);
  const [editArtifactError, setEditArtifactError] = useState<string | null>(null);
  const [dispositionError, setDispositionError] = useState<{
    artifactId: string;
    message: string;
    input: UpdateArtifactDispositionInput;
  } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanDetailsOpen, setScanDetailsOpen] = useState(false);

  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualDraft, setManualDraft] = useState<ManualArtifactDraft>(
    DEFAULT_MANUAL_ARTIFACT_DRAFT,
  );
  const [manualErrors, setManualErrors] = useState<Record<string, string>>({});

  const [resolvingGap, setResolvingGap] = useState<CoverageGap | null>(null);
  const [gapAction, setGapAction] = useState<GapResolutionAction>('resolve');
  const [gapNote, setGapNote] = useState('');
  const [gapNoteError, setGapNoteError] = useState<string | null>(null);

  const [isPacketDialogOpen, setIsPacketDialogOpen] = useState(false);
  const [isSubmittingPacket, setIsSubmittingPacket] = useState(false);
  const [packetMessage, setPacketMessage] = useState<string | null>(null);
  const [packetError, setPacketError] = useState<string | null>(null);

  function readSessionChatMessages(issueKey: string): AgentChatMessage[] {
    try {
      const raw = window.sessionStorage.getItem(`changeproof:agent-chat:${issueKey}`);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed as AgentChatMessage[];
        }
      }
    } catch {
      // Ignore storage errors in sandboxed/test environments.
    }
    return [];
  }
  const [drawerPartId, setDrawerPartId] = useState<string | null>(null);
  const [drawerSupplierId, setDrawerSupplierId] = useState<string | null>(null);
  const [drawerCertId, setDrawerCertId] = useState<string | null>(null);
  const [renewingCert, setRenewingCert] = useState<CertificationRecord | null>(null);
  const [linkingPart, setLinkingPart] = useState<PartRecord | null>(null);
  const [registryNotice, setRegistryNotice] = useState<string | null>(null);

  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const manualRefInputRef = useRef<HTMLInputElement | null>(null);
  const manualModalPanelRef = useRef<HTMLDivElement | null>(null);
  const gapModalPanelRef = useRef<HTMLDivElement | null>(null);
  const editChangePanelRef = useRef<HTMLDivElement | null>(null);
  const editArtifactPanelRef = useRef<HTMLDivElement | null>(null);
  const registerTabRef = useRef<HTMLButtonElement | null>(null);
  const coverageTabRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false);
    }
    function handleOffline() {
      setIsOffline(true);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const changeQuery = useQuery({
    queryKey: changeQueryKey(issueKey),
    queryFn: () => client.getChange(issueKey),
    enabled: issueKey.length > 0,
  });

  const change = changeQuery.data;
  const changeId = change?.id ?? issueKey;

  const packetQuery = useQuery({
    queryKey: ccbPacketQueryKey(issueKey),
    queryFn: () => client.getPacket!(issueKey),
    enabled: Boolean(issueKey && change && client.getPacket),
    retry: false,
    staleTime: 30_000,
  });

  const deleteChangeMutation = useMutation({
    mutationFn: () => {
      if (!client.deleteChange) {
        return Promise.reject(new Error('Draft ECO deletion is not available.'));
      }
      return client.deleteChange(changeId);
    },
    onSuccess: () => {
      setIsDeleteDialogOpen(false);
      void invalidateChangesList(queryClient);
      navigate('/');
    },
    onError: () => {
      setIsDeleteDialogOpen(false);
      setAnnouncement('Failed to delete draft ECO.');
    },
  });

  const scanStatusQuery = useQuery({
    queryKey: scanStatusQueryKey(changeId, activeRunId),
    queryFn: () => client.getScanStatus(changeId, activeRunId),
    enabled:
      Boolean(change) &&
      (Boolean(activeRunId) || change?.status === 'scanning' || Boolean(change?.lastScanAt)),
    ...scanStatusPollOptions,
  });

  const artifactsQuery = useQuery({
    queryKey: impactArtifactsQueryKey(
      changeId,
      ...(dispositionFilter ? [dispositionFilter] : []),
      artifactOffset,
    ),
    queryFn: () =>
      client.listImpactArtifacts({
        changeId,
        ...(dispositionFilter ? { disposition: dispositionFilter } : {}),
        limit: ARTIFACTS_PAGE_SIZE,
        offset: artifactOffset,
      }),
    enabled: Boolean(change),
  });

  const coverageQuery = useQuery({
    queryKey: coverageSummaryQueryKey(changeId),
    queryFn: () => client.getCoverageSummary(changeId),
    enabled: Boolean(change),
  });

  const registryPartsQuery = useQuery({
    queryKey: registryPartsQueryKey({ limit: 100 }),
    queryFn: () => registryClient!.listParts({ limit: 100 }),
    enabled: Boolean(
      registryClient && (change || (changeQuery.isError && isNotFoundError(changeQuery.error))),
    ),
  });

  const registrySuppliersQuery = useQuery({
    queryKey: registrySuppliersQueryKey({ limit: 100 }),
    queryFn: () => registryClient!.listSuppliers({ limit: 100 }),
    enabled: Boolean(registryClient && change),
  });

  const registryWatchlistQuery = useQuery({
    queryKey: registryWatchlistQueryKey('all'),
    queryFn: () => registryClient!.getCertificationWatchlist({ limit: 500 }),
    enabled: Boolean(registryClient && change),
  });

  const { partLookup, supplierLookup, certLookup, idLabelReplacements } = useMemo(() => {
    const parts = new Map<string, { id: string; code: string; name: string }>();
    const suppliers = new Map<string, { id: string; code: string; name: string }>();
    const certs = new Map<string, { id: string; code: string; title: string }>();
    const replacements: Array<[string, string]> = [];

    for (const part of registryPartsQuery.data?.items ?? []) {
      const entry = { id: part.id, code: part.partNumber, name: part.name };
      parts.set(part.id, entry);
      parts.set(part.partNumber, entry);
      replacements.push([part.id, part.partNumber]);
    }
    for (const supplier of registrySuppliersQuery.data?.items ?? []) {
      const entry = { id: supplier.id, code: supplier.supplierCode, name: supplier.name };
      suppliers.set(supplier.id, entry);
      suppliers.set(supplier.supplierCode, entry);
      replacements.push([supplier.id, `${supplier.supplierCode} (${supplier.name})`]);
    }
    for (const item of registryWatchlistQuery.data?.items ?? []) {
      if (!item.certification) {
        continue;
      }
      const cert = item.certification;
      certs.set(cert.id, {
        id: cert.id,
        code: cert.certificateNumber,
        title: cert.certificateNumber,
      });
      replacements.push([cert.id, cert.certificateNumber]);
    }
    return {
      partLookup: parts,
      supplierLookup: suppliers,
      certLookup: certs,
      idLabelReplacements: replacements,
    };
  }, [
    registryPartsQuery.data?.items,
    registrySuppliersQuery.data?.items,
    registryWatchlistQuery.data?.items,
  ]);

  function formatRegistryRef(artifactType: string, ref: string): string {
    if (artifactType === 'part_record') {
      return partLookup.get(ref)?.code ?? ref;
    }
    if (artifactType === 'supplier_record') {
      return supplierLookup.get(ref)?.code ?? ref;
    }
    if (artifactType === 'certification_record') {
      return certLookup.get(ref)?.code ?? ref;
    }
    return ref;
  }

  function openRegistryDrawer(artifactType: string, ref: string) {
    if (artifactType === 'part_record') {
      setDrawerPartId(partLookup.get(ref)?.id ?? ref);
    } else if (artifactType === 'supplier_record') {
      setDrawerSupplierId(supplierLookup.get(ref)?.id ?? ref);
    } else if (artifactType === 'certification_record') {
      setDrawerCertId(certLookup.get(ref)?.id ?? ref);
    }
  }

  function formatGapDescription(description: string): string {
    let result = description;
    for (const [id, label] of idLabelReplacements) {
      if (id && result.includes(id)) {
        result = result.split(id).join(label);
      }
    }
    return result;
  }

  const scanRun = scanStatusQuery.data?.run;
  const isScanRunning = scanRun?.status === 'queued' || scanRun?.status === 'running';
  const isPartialScan =
    scanRun?.status === 'partial' ||
    (scanStatusQuery.data?.progress?.partialReasons?.length ?? 0) > 0;

  const progress = scanStatusQuery.data?.progress;
  const scanStage = progress?.stage ?? (scanRun?.status === 'queued' ? 'discovering' : 'probing');
  const cursor = progress?.cursor ?? scanRun?.artifactCount ?? 0;
  const totalCandidates = progress?.totalCandidates ?? 0;
  const discoveredCount = progress?.discoveredCount ?? totalCandidates;
  const progressPercent =
    totalCandidates > 0 ? Math.min(100, Math.round((cursor / totalCandidates) * 100)) : 0;

  const scanStageText =
    scanStage === 'discovering'
      ? 'Discovering candidate links across Jira, Confluence, and Teamwork Graph…'
      : scanStage === 'computing'
        ? 'Computing impact relationships and coverage gaps…'
        : 'Probing artifact reachability and access permissions…';

  const stageDetailText =
    scanStage === 'discovering'
      ? 'Assembling candidate references'
      : scanStage === 'computing'
        ? 'Resolving relationships and gap states'
        : totalCandidates > 0
          ? `${cursor} of ${totalCandidates} candidates probed`
          : 'Verifying artifact access';

  const etaSeconds = progress?.etaSeconds;
  const etaText =
    etaSeconds !== null && etaSeconds !== undefined
      ? etaSeconds === 0
        ? 'Finalizing results…'
        : etaSeconds < 60
          ? `~${etaSeconds}s remaining`
          : `~${Math.floor(etaSeconds / 60)}m ${etaSeconds % 60}s remaining`
      : 'Estimating time remaining…';

  const prevScanStatusRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const prev = prevScanStatusRef.current;
    prevScanStatusRef.current = scanRun?.status;
    if (
      scanRun &&
      (scanRun.status === 'complete' || scanRun.status === 'partial') &&
      (prev === 'queued' || prev === 'running' || (Boolean(activeRunId) && prev === undefined))
    ) {
      void invalidateArtifactWrites(queryClient, { issueKey, changeId });
      refreshCoverageAndGaps();
    }
  }, [scanRun?.status, activeRunId, changeId, issueKey, queryClient, scanRun]);

  const scanAnnouncement =
    scanRun && (scanRun.status === 'complete' || scanRun.status === 'partial')
      ? `Impact scan ${scanRun.status}. ${scanRun.artifactCount} artifacts discovered.`
      : '';

  const startScanMutation = useMutation({
    mutationFn: () => client.startScan(changeId),
    onSuccess: (result) => {
      setScanError(null);
      setActiveRunId(result.run.id);
      setAnnouncement('Impact scan started.');
      void invalidateScanState(queryClient, { issueKey, changeId });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to start impact scan.';
      setScanError(msg);
      setAnnouncement(`Failed to start impact scan: ${msg}`);
    },
  });

  // FEAT-011: re-scan only rows drift flagged so unchanged dispositions survive.
  const changedScanMutation = useMutation({
    mutationFn: () => changedScan(changeId),
    onSuccess: (result) => {
      setScanError(null);
      setActiveRunId(result.run.id);
      setAnnouncement('Re-scan of changed artifacts started.');
      void invalidateScanState(queryClient, { issueKey, changeId });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to re-scan changed artifacts.';
      setScanError(msg);
      setAnnouncement(`Failed to re-scan changed artifacts: ${msg}`);
    },
  });

  function refreshCoverageAndGaps() {
    void client
      .calculateCoverage(changeId, activeRunId)
      .then((result) => {
        queryClient.setQueryData(coverageSummaryQueryKey(changeId), result.summary);
        void invalidateCoverageWrites(queryClient, { issueKey, changeId });
      })
      .catch(() => {
        void invalidateCoverageWrites(queryClient, { issueKey, changeId });
      });
  }

  // Server-confirmed writes (Discipline 6): the control enters its submitting state, the cache
  // updates only from the resolver result, and a failure preserves the prior value with an
  // inline Retry. No optimistic cache rewrite and no local coverage recomputation.
  const dispositionMutation = useMutation({
    mutationFn: (input: UpdateArtifactDispositionInput) => client.updateArtifactDisposition(input),
    onSuccess: (updated) => {
      setDispositionError(null);
      setOwnerDrafts((prev) => {
        if (!(updated.id in prev)) return prev;
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      queryClient.setQueriesData<{
        items: ImpactArtifact[];
        total: number;
        limit: number;
        offset: number;
      }>({ queryKey: impactArtifactsQueryKey(changeId) }, (old) =>
        old
          ? {
              ...old,
              items: old.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : old,
      );
      void invalidateArtifactWrites(queryClient, { issueKey, changeId });
      refreshCoverageAndGaps();
      setAnnouncement(`Disposition updated to ${formatLabel(updated.disposition)}.`);
    },
    onError: (err, input) => {
      // Revert any unconfirmed owner draft so the table keeps the prior confirmed value.
      setOwnerDrafts((prev) => {
        if (!(input.artifactId in prev)) return prev;
        const next = { ...prev };
        delete next[input.artifactId];
        return next;
      });
      setDispositionError({
        artifactId: input.artifactId,
        message: err instanceof Error ? err.message : 'Failed to save disposition.',
        input,
      });
      setAnnouncement('Failed to save disposition.');
    },
  });

  const addArtifactMutation = useMutation({
    mutationFn: (input: AddManualArtifactInput) => client.addManualArtifact(input),
    onSuccess: () => {
      setIsManualModalOpen(false);
      setManualDraft(DEFAULT_MANUAL_ARTIFACT_DRAFT);
      setManualErrors({});
      void invalidateArtifactCoverage(queryClient, changeId);
      refreshCoverageAndGaps();
      setAnnouncement('Manual artifact added to register.');
    },
    onError: () => {
      setAnnouncement('Failed to add manual artifact.');
    },
  });

  const updateChangeMutation = useMutation({
    mutationFn: (input: UpdateChangeInput) => {
      if (!client.updateChange) {
        return Promise.reject(new Error('Updating change records is not supported.'));
      }
      return client.updateChange(input);
    },
    onSuccess: (updated) => {
      setChangeUpdateError(null);
      setImplDateDraft(undefined);
      setIsEditChangeOpen(false);
      setEditChangeDraft(null);
      queryClient.setQueryData(changeQueryKey(issueKey), updated);
      refreshCoverageAndGaps();
      setAnnouncement('Change details updated.');
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to update change details.';
      setChangeUpdateError(msg);
      setAnnouncement(`Failed to update change details: ${msg}`);
    },
  });

  const recheckMutation = useMutation({
    mutationFn: (artifactId: string) => client.recheckArtifactReadability(changeId, artifactId),
    onSuccess: () => {
      void invalidateArtifactCoverage(queryClient, changeId);
      refreshCoverageAndGaps();
      setAnnouncement('Artifact readability re-checked.');
    },
  });

  const removeArtifactMutation = useMutation({
    mutationFn: (artifactId: string) => {
      if (!client.removeArtifact) {
        return Promise.reject(new Error('Removing artifacts is not supported.'));
      }
      return client.removeArtifact(changeId, artifactId);
    },
    onSuccess: () => {
      void invalidateArtifactWrites(queryClient, { issueKey, changeId });
      refreshCoverageAndGaps();
      setAnnouncement('Artifact removed from register.');
    },
  });

  const calculateCoverageMutation = useMutation({
    mutationFn: () => client.calculateCoverage(changeId, activeRunId),
    onSuccess: () => {
      void invalidateCoverageWrites(queryClient, { issueKey, changeId });
      setAnnouncement('Coverage recalculated.');
    },
  });

  const resolveGapMutation = useMutation({
    mutationFn: (input: ResolveCoverageGapInput) => client.resolveCoverageGap(input),
    onSuccess: () => {
      setResolvingGap(null);
      setGapNote('');
      setGapNoteError(null);
      void invalidateCoverageWrites(queryClient, { issueKey, changeId });
      setAnnouncement('Coverage gap updated.');
    },
    onError: () => {
      setAnnouncement('Failed to update coverage gap.');
    },
  });

  const allArtifacts = useMemo<ImpactArtifact[]>(
    () => artifactsQuery.data?.items ?? [],
    [artifactsQuery.data?.items],
  );
  const artifactsTotal = artifactsQuery.data?.total ?? 0;

  const ownerIds = useMemo(() => {
    const ids = new Set<string>();
    if (change?.ownerId) {
      ids.add(change.ownerId);
    }
    for (const art of allArtifacts) {
      if (art.ownerId) {
        ids.add(art.ownerId);
      }
    }
    return Array.from(ids).sort();
  }, [change, allArtifacts]);

  const usersQuery = useQuery({
    queryKey: resolveUsersQueryKey(ownerIds),
    queryFn: () => (client.resolveUsers ? client.resolveUsers(ownerIds) : Promise.resolve({})),
    enabled: Boolean(client.resolveUsers && ownerIds.length > 0),
    staleTime: 5 * 60_000,
  });
  const userNames: Record<string, string> = usersQuery.data ?? {};

  const filteredArtifacts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) {
      return allArtifacts;
    }
    return allArtifacts.filter((artifact) => {
      const refMatch = artifact.artifactRef.toLowerCase().includes(query);
      const titleMatch =
        artifact.accessStatus === 'available' && artifact.title?.toLowerCase().includes(query);
      return refMatch || Boolean(titleMatch);
    });
  }, [allArtifacts, searchTerm]);

  function handleTableKeyDown(event: KeyboardEvent<HTMLTableRowElement>, index: number) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = Math.min(filteredArtifacts.length - 1, index + 1);
      setFocusedRowIndex(next);
      rowRefs.current[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = Math.max(0, index - 1);
      setFocusedRowIndex(prev);
      rowRefs.current[prev]?.focus();
    }
  }

  const ARTIFACT_TAB_IDS = ['register', 'coverage'] as const;

  /**
   * Tabs pattern (NFR-031): Left/Right arrow keys move selection and focus across the
   * assessment tabs, with a roving tabindex on the selected tab.
   */
  function handleTablistKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return;
    }
    event.preventDefault();
    const current = ARTIFACT_TAB_IDS.indexOf(activeTab);
    if (current === -1) {
      return;
    }
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const next =
      ARTIFACT_TAB_IDS[(current + delta + ARTIFACT_TAB_IDS.length) % ARTIFACT_TAB_IDS.length];
    if (next === 'register') {
      setActiveTab('register');
      registerTabRef.current?.focus();
    } else {
      setActiveTab('coverage');
      coverageTabRef.current?.focus();
    }
  }

  function handleManualSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isOffline || addArtifactMutation.isPending) {
      return;
    }
    const errors = validateManualArtifactDraft(changeId, manualDraft);
    if (Object.keys(errors).length > 0) {
      setManualErrors(errors);
      return;
    }
    addArtifactMutation.mutate({
      changeId,
      artifactType: manualDraft.artifactType,
      artifactRef: manualDraft.artifactRef.trim(),
      relationships: manualDraft.relationships,
      severity: manualDraft.severity,
      ownerId: manualDraft.ownerId.trim() || undefined,
      requiredAction: manualDraft.requiredAction.trim() || undefined,
      evidenceUrl: manualDraft.evidenceUrl.trim() || undefined,
      rationale: manualDraft.rationale.trim() || undefined,
    });
  }

  function handleExportRegisterCsv() {
    if (filteredArtifacts.length === 0 || typeof URL.createObjectURL !== 'function') {
      return;
    }
    const escapeCell = (val: string) => `"${val.replaceAll('"', '""')}"`;
    const headers = [
      'Reference',
      'Type',
      'Title',
      'Relationships',
      'Access',
      'Owner',
      'Disposition',
      'Severity',
      'Required Action',
      'Evidence URL',
    ];
    const rows = filteredArtifacts.map((artifact) => [
      artifact.artifactRef,
      artifact.artifactType,
      artifact.accessStatus === 'available' ? (artifact.title ?? 'Untitled') : 'Redacted',
      artifact.relationships.join('; '),
      artifact.accessStatus,
      artifact.ownerId ?? '',
      artifact.disposition,
      artifact.severity,
      artifact.requiredAction ?? '',
      artifact.accessStatus === 'available' ? (artifact.evidenceUrl ?? '') : '',
    ]);
    const csv = [headers, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${issueKey || changeId}-impact-register.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setAnnouncement('Impact register exported as CSV.');
  }

  function handleResolveGapSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resolvingGap || isOffline || resolveGapMutation.isPending) {
      return;
    }
    if (!gapNote.trim()) {
      setGapNoteError('A resolution note is required.');
      return;
    }
    resolveGapMutation.mutate({
      changeId,
      gapId: resolvingGap.id,
      action: gapAction,
      resolutionNote: gapNote.trim(),
      idempotencyKey: `gap-${resolvingGap.id}-${Date.now()}`,
    });
  }

  function toggleRelationship(rel: ArtifactRelationship) {
    setManualErrors((prev) => {
      if (!prev.relationships) {
        return prev;
      }
      const next = { ...prev };
      delete next.relationships;
      return next;
    });
    setManualDraft((prev) => {
      const exists = prev.relationships.includes(rel);
      return {
        ...prev,
        relationships: exists
          ? prev.relationships.filter((item) => item !== rel)
          : [...prev.relationships, rel],
      };
    });
  }

  const coverageSummary = coverageQuery.data;
  // FEAT-011: drift marks the change stale and tags each affected row with the drift_check
  // access source, so the banner and row indicators share one source of truth.
  const isDriftStale =
    change?.coverageStatus === 'stale' || coverageSummary?.coverageStatus === 'stale';
  const changedArtifactCount = allArtifacts.filter(
    (artifact) => artifact.accessStatusSource === 'drift_check',
  ).length;
  const isOrphaned = change?.status === 'orphaned';
  const missingImplDate = Boolean(change && !change.implementationDate);
  const agentEnabledQuery = useQuery({
    queryKey: agentEnabledQueryKey,
    queryFn: () => (client.getAgentEnabled ? client.getAgentEnabled() : Promise.resolve(true)),
  });
  const isAgentEnabled = agentEnabledQuery.data !== false;

  const [isAgentDrawerOpen, setIsAgentDrawerOpen] = useState(false);
  const [agentMessagesByKey, setAgentMessagesByKey] = useState<Record<string, AgentChatMessage[]>>(
    {},
  );
  const agentMessages = agentMessagesByKey[issueKey] ?? readSessionChatMessages(issueKey);
  const [agentApplyError, setAgentApplyError] = useState<string | null>(null);

  const updateAgentMessages = (updater: (prev: AgentChatMessage[]) => AgentChatMessage[]) => {
    setAgentMessagesByKey((prevMap) => {
      const current = prevMap[issueKey] ?? readSessionChatMessages(issueKey);
      const next = updater(current);
      try {
        window.sessionStorage.setItem(`changeproof:agent-chat:${issueKey}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota/sandbox errors.
      }
      return { ...prevMap, [issueKey]: next };
    });
  };

  const buildChatHistory = (messages: AgentChatMessage[]) =>
    messages
      .filter(
        (
          m,
        ): m is AgentChatMessage &
          ({ role: 'user' } | { role: 'assistant'; response: AgentResponse }) =>
          m.role === 'user' ||
          (m.role === 'assistant' && Boolean(m.response) && m.response?.status === 'ok'),
      )
      .slice(-10)
      .map((m) => ({
        role: m.role,
        content: m.role === 'user' ? m.text : m.response.summary,
      }));

  const draftAssessmentMutation = useMutation({
    mutationFn: () =>
      client.draftAssessment
        ? client.draftAssessment(change?.id ?? issueKey)
        : Promise.reject(new Error('Agent unavailable')),
    onSuccess: (res) => {
      updateAgentMessages((prev) => [
        ...prev,
        { id: `asst-${Date.now()}-${prev.length}`, role: 'assistant', response: res },
      ]);
    },
    onError: () => {
      updateAgentMessages((prev) => [
        ...prev,
        { id: `asst-err-${Date.now()}-${prev.length}`, role: 'assistant', isError: true },
      ]);
    },
  });

  const askAgentMutation = useMutation({
    mutationFn: (vars: {
      question: string;
      history: Array<{ role: 'user' | 'assistant'; content: string }>;
    }) =>
      client.askAgent
        ? client.askAgent(change?.id ?? issueKey, vars.question, vars.history)
        : Promise.reject(new Error('Agent unavailable')),
    onSuccess: (res) => {
      updateAgentMessages((prev) => [
        ...prev,
        { id: `asst-${Date.now()}-${prev.length}`, role: 'assistant', response: res },
      ]);
    },
    onError: () => {
      updateAgentMessages((prev) => [
        ...prev,
        { id: `asst-err-${Date.now()}-${prev.length}`, role: 'assistant', isError: true },
      ]);
    },
  });

  const handleDraftAssessmentAction = () => {
    updateAgentMessages((prev) => [
      ...prev,
      {
        id: `user-${Date.now()}-${prev.length}`,
        role: 'user',
        text: 'Analyze impact for this change',
      },
    ]);
    draftAssessmentMutation.mutate();
  };

  const handleAskQuestionAction = (questionText: string) => {
    const history = buildChatHistory(agentMessages);
    updateAgentMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}-${prev.length}`, role: 'user', text: questionText },
    ]);
    askAgentMutation.mutate({ question: questionText, history });
  };

  const handleClearAgentChat = () => {
    setAgentApplyError(null);
    setAgentMessagesByKey((prev) => ({ ...prev, [issueKey]: [] }));
    try {
      window.sessionStorage.removeItem(`changeproof:agent-chat:${issueKey}`);
    } catch {
      // Ignore storage errors.
    }
  };

  const applyFindingsMutation = useMutation({
    mutationFn: async (findings: AgentFinding[]) => {
      const targetChangeId = change?.id ?? issueKey;
      for (const finding of findings) {
        await client.updateArtifactDisposition({
          changeId: targetChangeId,
          artifactId: finding.artifactId,
          disposition: finding.proposedDisposition,
          severity: finding.severity,
          rationale: finding.rationale,
          idempotencyKey: `agent-accept-${targetChangeId}-${finding.artifactId}-${Date.now()}`,
        });
      }
    },
    onSuccess: async () => {
      setAgentApplyError(null);
      setIsAgentDrawerOpen(false);
      setAnnouncement('Proposed dispositions applied.');
      // Invalidate with the change id the writes landed on, not the route issue key.
      const targetChangeId = change?.id ?? issueKey;
      await queryClient.invalidateQueries({ queryKey: impactArtifactsQueryKey(targetChangeId) });
      await queryClient.invalidateQueries({ queryKey: coverageSummaryQueryKey(targetChangeId) });
      await queryClient.invalidateQueries({ queryKey: changeQueryKey(issueKey) });
    },
    onError: (err) => {
      setAgentApplyError(
        err instanceof Error ? err.message : 'Failed to apply proposed dispositions.',
      );
    },
  });

  const generatePacketMutation = useMutation({
    mutationFn: () => {
      if (!client.generatePacket) {
        return Promise.resolve(null);
      }
      return client.generatePacket(change?.id ?? issueKey);
    },
    onSuccess: async (res) => {
      setPacketError(null);
      setIsSubmittingPacket(false);
      setIsPacketDialogOpen(false);
      if (res) {
        await queryClient.invalidateQueries({ queryKey: ccbPacketQueryKey(issueKey) });
        setPacketMessage('CCB packet generated.');
        setAnnouncement('CCB packet generated.');
        navigate(`/changes/${encodeURIComponent(issueKey)}/packet`);
      } else {
        setPacketMessage('CCB packet generation queued.');
        setAnnouncement('CCB packet generation queued.');
      }
    },
    onError: (err) => {
      setIsSubmittingPacket(false);
      setPacketError(err instanceof Error ? err.message : 'Failed to generate CCB packet.');
    },
  });

  const pastImplDate = Boolean(
    change?.implementationDate && isPastIsoDate(change.implementationDate),
  );
  const isPacketDisabled =
    isOffline || isOrphaned || missingImplDate || Boolean(coverageSummary?.packetBlocked);

  // Dialog focus behavior (NFR-031): focus the panel on open, trap Tab, close on Escape,
  // and restore focus to the trigger on close.
  useDialogFocus(isManualModalOpen, manualModalPanelRef, {
    onClose: () => setIsManualModalOpen(false),
    isBusy: addArtifactMutation.isPending,
    initialFocusRef: manualRefInputRef,
  });
  useDialogFocus(Boolean(resolvingGap), gapModalPanelRef, {
    onClose: () => setResolvingGap(null),
    isBusy: resolveGapMutation.isPending,
  });
  useDialogFocus(isEditChangeOpen && editChangeDraft !== null, editChangePanelRef, {
    onClose: () => setIsEditChangeOpen(false),
    isBusy: updateChangeMutation.isPending,
  });
  useDialogFocus(editingArtifact !== null && editArtifactDraft !== null, editArtifactPanelRef, {
    onClose: () => setEditingArtifact(null),
    isBusy: dispositionMutation.isPending,
  });

  const packetDoc = packetQuery.data ?? null;
  const hasPacket =
    Boolean(packetDoc) ||
    Boolean(change && !['draft', 'assessing', 'scanning'].includes(change.status)) ||
    generatePacketMutation.isSuccess;
  const isPacketSuperseded = Boolean(
    packetDoc &&
    (packetDoc.packet.status === 'superseded' || (packetDoc.supersededReasons?.length ?? 0) > 0),
  );

  const scanDisabledReason = isOffline
    ? 'You are offline'
    : isOrphaned
      ? 'Change is orphaned'
      : isScanRunning || startScanMutation.isPending || changedScanMutation.isPending
        ? 'Impact scan is already running'
        : undefined;

  const packetDisabledReason = isOffline
    ? 'You are offline'
    : isOrphaned
      ? 'Change is orphaned'
      : missingImplDate
        ? 'Set an implementation date to generate a packet'
        : coverageSummary?.packetBlocked
          ? 'Resolve open coverage gaps to generate a packet'
          : undefined;

  const editChangeDisabledReason = isOffline
    ? 'You are offline'
    : isOrphaned
      ? 'Change is orphaned'
      : !client.updateChange
        ? 'Editing is unavailable'
        : undefined;

  const deleteDraftDisabledReason = isOffline
    ? 'You are offline'
    : deleteChangeMutation.isPending
      ? 'Deleting draft…'
      : undefined;

  const agentDisabledReason = isOffline
    ? 'You are offline'
    : isOrphaned
      ? 'Change is orphaned'
      : undefined;

  const headerActions = change ? (
    <>
      <DisabledTooltip reason={editChangeDisabledReason}>
        <button
          type="button"
          className="cp-btn cp-btn-ghost"
          disabled={Boolean(editChangeDisabledReason)}
          onClick={() => {
            setChangeUpdateError(null);
            setEditChangeDraft({
              title: change.title,
              description: change.description,
              partId: change.partId ?? '',
              ownerId: change.ownerId,
              changeType: change.changeType,
              riskLevel: change.riskLevel,
              reason: change.reason,
              implementationDate: change.implementationDate ?? '',
            });
            setIsEditChangeOpen(true);
          }}
        >
          Edit change
        </button>
      </DisabledTooltip>

      {change.status === 'draft' && client.deleteChange ? (
        isDeleteDialogOpen ? (
          <>
            <button
              type="button"
              className="cp-btn cp-btn-destructive"
              disabled={isOffline || deleteChangeMutation.isPending}
              onClick={() => deleteChangeMutation.mutate()}
            >
              {deleteChangeMutation.isPending ? 'Deleting…' : 'Confirm delete'}
            </button>
            <button
              type="button"
              className="cp-btn cp-btn-ghost"
              disabled={deleteChangeMutation.isPending}
              onClick={() => setIsDeleteDialogOpen(false)}
            >
              Cancel
            </button>
          </>
        ) : (
          <DisabledTooltip reason={deleteDraftDisabledReason}>
            <button
              type="button"
              className="cp-btn cp-btn-ghost cp-change-delete-btn"
              disabled={Boolean(deleteDraftDisabledReason)}
              onClick={() => setIsDeleteDialogOpen(true)}
            >
              Delete draft
            </button>
          </DisabledTooltip>
        )
      ) : null}

      <DisabledTooltip reason={scanDisabledReason}>
        {!change.lastScanAt ? (
          <button
            type="button"
            className="cp-btn cp-btn-primary"
            onClick={() => startScanMutation.mutate()}
            disabled={Boolean(scanDisabledReason)}
          >
            {isScanRunning || startScanMutation.isPending ? 'Scan running…' : 'Run impact scan'}
          </button>
        ) : (
          <button
            type="button"
            className="cp-btn cp-btn-secondary"
            onClick={() => startScanMutation.mutate()}
            disabled={Boolean(scanDisabledReason)}
          >
            {isScanRunning || startScanMutation.isPending ? 'Scan running…' : 'Re-run scan'}
          </button>
        )}
      </DisabledTooltip>

      <div className="cp-change-packet-anchor">
        {hasPacket && !isPacketSuperseded ? (
          <Link
            to={`/changes/${encodeURIComponent(issueKey)}/packet`}
            className="cp-btn cp-btn-primary"
          >
            View packet
          </Link>
        ) : hasPacket && isPacketSuperseded ? (
          <>
            <Link
              to={`/changes/${encodeURIComponent(issueKey)}/packet`}
              className="cp-btn cp-btn-secondary"
            >
              View packet
            </Link>
            <DisabledTooltip reason={packetDisabledReason}>
              <button
                type="button"
                className="cp-btn cp-btn-primary"
                disabled={isPacketDisabled}
                onClick={() => setIsPacketDialogOpen(true)}
              >
                Regenerate packet
              </button>
            </DisabledTooltip>
          </>
        ) : (
          <DisabledTooltip reason={packetDisabledReason}>
            <button
              type="button"
              className={
                change.lastScanAt && change.coverageStatus === 'complete' && !isPacketDisabled
                  ? 'cp-btn cp-btn-primary'
                  : 'cp-btn cp-btn-secondary'
              }
              disabled={isPacketDisabled}
              onClick={() => setIsPacketDialogOpen(true)}
            >
              Generate packet
            </button>
          </DisabledTooltip>
        )}

        <ConfirmationDialog
          open={isPacketDialogOpen}
          placement="popover"
          title={
            change
              ? `${hasPacket ? 'Regenerate' : 'Generate'} packet for ${change.jiraIssueKey}`
              : 'Generate packet'
          }
          body={
            coverageSummary
              ? `Current coverage is ${coverageSummary.coveragePercent}%. Confirm to prepare the CCB packet.`
              : 'Confirm to prepare the CCB packet.'
          }
          confirmLabel={hasPacket ? 'Regenerate packet' : 'Generate packet'}
          cancelLabel="Cancel"
          isSubmitting={isSubmittingPacket || generatePacketMutation.isPending}
          onConfirm={() => {
            setIsSubmittingPacket(true);
            generatePacketMutation.mutate();
          }}
          onCancel={() => setIsPacketDialogOpen(false)}
        />
      </div>
    </>
  ) : null;

  return (
    <AppShell
      title={change ? change.title : issueKey || 'Change Workspace'}
      context={change ? change.jiraIssueKey : issueKey}
      contextBadge={
        change ? (
          <StatusBadge
            status={STATUS_BADGE_VARIANT[change.status]}
            icon={STATUS_BADGE_ICON[change.status]}
            label={formatLabel(change.status)}
          />
        ) : undefined
      }
      backLink={{ to: '/', label: 'Back to Workspace' }}
      navItems={FULL_NAV_ITEMS}
      actions={headerActions}
    >
      <div className="cp-change-workspace">
        <div className="cp-sr-only" aria-live="polite" aria-atomic="true">
          {announcement || scanAnnouncement}
        </div>

        <Toast message={packetMessage} variant="success" onDismiss={() => setPacketMessage(null)} />

        <Toast message={packetError} variant="error" onDismiss={() => setPacketError(null)} />

        <Toast
          message={changeUpdateError && !isEditChangeOpen ? changeUpdateError : null}
          variant="error"
          onDismiss={() => setChangeUpdateError(null)}
        />

        <Toast
          title={scanError ? 'Scan failed' : undefined}
          message={scanError}
          variant="error"
          action={{
            label: 'Retry scan',
            onClick: () => {
              setScanError(null);
              startScanMutation.mutate();
            },
          }}
          onDismiss={() => setScanError(null)}
        />

        <Toast
          title={dispositionError ? 'Disposition save failed' : undefined}
          message={dispositionError?.message ?? null}
          variant="error"
          action={
            dispositionError
              ? {
                  label: 'Retry',
                  disabled: isOffline || dispositionMutation.isPending,
                  onClick: () => dispositionMutation.mutate(dispositionError.input),
                }
              : undefined
          }
          onDismiss={() => setDispositionError(null)}
        />

        {isOffline ? (
          <div className="cp-change-banner cp-change-banner--warning" role="alert">
            <div className="cp-change-banner-body">
              <p className="cp-change-banner-title">You are offline</p>
              <p className="cp-change-banner-text">
                Dispositions, scans, and gap resolutions are disabled until connectivity returns.
              </p>
            </div>
          </div>
        ) : null}

        {changeQuery.isPending ? (
          <section
            className="cp-change-skeleton"
            aria-label="Loading change workspace"
            aria-busy="true"
          >
            <div className="cp-change-skeleton-block" />
            <div className="cp-change-skeleton-block" />
            <div className="cp-change-skeleton-block" />
          </section>
        ) : null}

        {changeQuery.isError ? (
          isNotFoundError(changeQuery.error) ? (
            <StartAssessmentCard
              key={issueKey}
              issueKey={issueKey}
              isOffline={isOffline}
              parts={registryPartsQuery.data?.items ?? []}
              intakeClient={resolvedIntakeClient}
              onCreated={async (created) => {
                try {
                  const started = await client.startScan(created.id);
                  setActiveRunId(started.run.id);
                } catch {
                  // Change is created; user can trigger scan from the workspace banner if needed.
                }
                await queryClient.invalidateQueries({ queryKey: changeQueryKey(issueKey) });
                await invalidateChangesList(queryClient);
              }}
            />
          ) : (
            <div className="cp-change-banner cp-change-banner--error" role="alert">
              <div className="cp-change-banner-body">
                <p className="cp-change-banner-title">Unable to load change</p>
                <p className="cp-change-banner-text">
                  {changeQuery.error instanceof Error
                    ? changeQuery.error.message
                    : 'An unexpected error occurred while loading the change record.'}
                </p>
              </div>
              <button
                type="button"
                className="cp-btn cp-btn-secondary"
                onClick={() => changeQuery.refetch()}
              >
                Retry
              </button>
            </div>
          )
        ) : null}

        {change ? (
          <>
            {isOrphaned ? (
              <div className="cp-change-banner cp-change-banner--warning" role="alert">
                <div className="cp-change-banner-body">
                  <p className="cp-change-banner-title">Orphaned Jira issue</p>
                  <p className="cp-change-banner-text">
                    The linked Jira issue was deleted. This change is read-only until the Jira issue
                    is restored.
                  </p>
                </div>
              </div>
            ) : null}

            {isDriftStale ? (
              <div className="cp-change-banner cp-change-banner--warning" role="status">
                <div className="cp-change-banner-body">
                  <p className="cp-change-banner-title">Stale assessment</p>
                  <p className="cp-change-banner-text">
                    {changedArtifactCount > 0 && artifactsTotal <= ARTIFACTS_PAGE_SIZE
                      ? `${changedArtifactCount} linked ${
                          changedArtifactCount === 1 ? 'artifact has' : 'artifacts have'
                        } changed since the assessment. Review the flagged rows, then re-scan to refresh coverage.`
                      : 'Linked artifacts changed after the last assessment. Re-scan the changed rows to refresh coverage.'}
                  </p>
                </div>
                <DisabledTooltip reason={scanDisabledReason}>
                  <button
                    type="button"
                    className="cp-btn cp-btn-primary"
                    disabled={Boolean(scanDisabledReason)}
                    onClick={() => changedScanMutation.mutate()}
                  >
                    {isScanRunning || changedScanMutation.isPending
                      ? 'Re-scanning…'
                      : 'Re-scan changed artifacts'}
                  </button>
                </DisabledTooltip>
              </div>
            ) : null}

            {isScanRunning && scanRun ? (
              <div
                className="cp-change-banner cp-scan-live-card"
                role="status"
                aria-live="polite"
                data-testid="scan-progress"
              >
                <div className="cp-change-banner-body cp-scan-card-body">
                  <div className="cp-scan-card-header">
                    <p className="cp-change-banner-title" data-testid="scan-stage-indicator">
                      {scanStageText}
                    </p>
                    <span className="cp-scan-eta-pill" data-testid="scan-eta-indicator">
                      {etaText}
                    </span>
                  </div>
                  <p className="cp-change-banner-text">
                    Status: {formatLabel(scanRun.status)} · {stageDetailText}
                  </p>
                  {renderScanStepList(
                    progress?.steps ??
                      buildFallbackScanSteps(
                        Boolean(change.partId),
                        scanStage,
                        cursor,
                        totalCandidates,
                      ),
                  )}
                  <div className="cp-scan-progress-container" data-testid="scan-progress-container">
                    {/* NFR-031: the progress element carries the semantic role; the value is
                        percent-based so aria-valuenow stays valid, with the candidate counts as
                        the value text. Indeterminate discovery omits aria-valuenow. */}
                    <div
                      className="cp-scan-progressbar"
                      role="progressbar"
                      aria-label="Impact scan progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={totalCandidates > 0 ? progressPercent : undefined}
                      aria-valuetext={
                        totalCandidates > 0
                          ? `${cursor} of ${totalCandidates} candidates checked (${progressPercent}%)`
                          : `${discoveredCount} candidates discovered so far`
                      }
                    >
                      <div className="cp-scan-progress-meta">
                        <span data-testid="scan-progress-counts">
                          {totalCandidates > 0
                            ? `${cursor} of ${totalCandidates} candidates checked (${progressPercent}%)`
                            : `${discoveredCount} candidates discovered so far`}
                        </span>
                      </div>
                      <div className="cp-scan-progress-track">
                        <div
                          className={`cp-scan-progress-fill ${
                            totalCandidates === 0 ? 'cp-scan-progress-indeterminate' : ''
                          }`}
                          style={totalCandidates > 0 ? { width: `${progressPercent}%` } : undefined}
                          data-testid="scan-progress-bar"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (isPartialScan ||
                (scanRun && (scanRun.status === 'complete' || scanRun.status === 'partial'))) &&
              (progress?.steps?.length || isPartialScan || activeRunId) ? (
              <div
                className={`cp-change-banner cp-scan-summary-bar ${
                  isPartialScan ? 'cp-scan-summary-bar--partial' : 'cp-scan-summary-bar--complete'
                }`}
                role="status"
              >
                <div className="cp-change-banner-body cp-scan-card-body">
                  <div className="cp-scan-summary-top">
                    <div className="cp-scan-summary-title-row">
                      <StatusBadge
                        status={isPartialScan ? 'unavailable' : 'complete'}
                        icon={isPartialScan ? 'warning' : 'disposition'}
                        label={isPartialScan ? 'Partial impact scan' : 'Scan complete'}
                      />
                      <span className="cp-scan-summary-meta">
                        {isPartialScan && !(progress?.steps?.length ?? 0)
                          ? 'Teamwork Graph was unavailable. Direct Jira and Confluence links were scanned; review for any missing indirect links.'
                          : `${scanRun?.artifactCount ?? artifactsTotal} ${
                              (scanRun?.artifactCount ?? artifactsTotal) === 1
                                ? 'artifact checked'
                                : 'artifacts checked'
                            }${
                              isPartialScan
                                ? ' · Teamwork Graph scope missing (direct links & Registry checked)'
                                : ''
                            }`}
                      </span>
                    </div>
                    {progress?.steps?.length ? (
                      <button
                        type="button"
                        className="cp-btn cp-btn-ghost cp-change-row-btn cp-scan-details-toggle"
                        aria-expanded={scanDetailsOpen}
                        onClick={() => setScanDetailsOpen((open) => !open)}
                      >
                        <span>{scanDetailsOpen ? 'Hide details' : 'Scan details'}</span>
                        <span className="cp-scan-details-chevron" aria-hidden="true">
                          <SemanticIcon name="chevron-down" size="sm" />
                        </span>
                      </button>
                    ) : null}
                  </div>
                  {scanDetailsOpen && progress?.steps?.length
                    ? renderScanStepList(progress.steps)
                    : null}
                </div>
              </div>
            ) : null}

            <section className="cp-change-summary-card" aria-label="Change summary">
              {change.description?.trim() || !isAgentEnabled ? (
                <div className="cp-change-summary-top">
                  {change.description?.trim() ? (
                    <p className="cp-change-description">{change.description}</p>
                  ) : null}

                  {!isAgentEnabled ? (
                    <span className="cp-change-banner-text">
                      Agent disabled by administrator. <Link to="/settings">Settings</Link>
                    </span>
                  ) : null}
                </div>
              ) : null}

              <dl className="cp-change-meta-grid">
                <div className="cp-change-meta-item">
                  <dt>Part</dt>
                  <dd>
                    {change.partId
                      ? (() => {
                          const partInfo = partLookup.get(change.partId);
                          const partCode = partInfo?.code ?? change.partId;
                          const partTitle = partInfo
                            ? `${partInfo.code} · ${partInfo.name}`
                            : partCode;
                          return registryClient ? (
                            <button
                              type="button"
                              className="cp-change-part-chip"
                              title={`Open ${partTitle}`}
                              onClick={() => setDrawerPartId(partInfo?.id ?? change.partId ?? null)}
                            >
                              {partCode}
                            </button>
                          ) : (
                            <span className="cp-change-part-chip" title={partTitle}>
                              {partCode}
                            </span>
                          );
                        })()
                      : '—'}
                  </dd>
                </div>
                <div className="cp-change-meta-item">
                  <dt>Change owner</dt>
                  <dd title={change.ownerId}>
                    <span className="cp-change-owner-badge">
                      <span className="cp-change-owner-avatar" aria-hidden="true">
                        {getInitials(userNames[change.ownerId] ?? change.ownerId)}
                      </span>
                      <span className="cp-change-owner-name">
                        {userNames[change.ownerId] ?? change.ownerId}
                      </span>
                    </span>
                  </dd>
                </div>
                <div className="cp-change-meta-item">
                  <dt>Risk</dt>
                  <dd>
                    <StatusBadge
                      status={RISK_BADGE_VARIANT[change.riskLevel]}
                      showIcon={false}
                      label={formatLabel(change.riskLevel)}
                    />
                  </dd>
                </div>
                <div className="cp-change-meta-item">
                  <dt className="cp-change-meta-dt-row">
                    <span>Implementation date</span>
                    {missingImplDate ? (
                      <span
                        className="cp-change-date-flag cp-change-date-flag--required"
                        title="Implementation date is missing — packet generation is disabled"
                      >
                        Required
                      </span>
                    ) : pastImplDate ? (
                      <span
                        className="cp-change-date-flag cp-change-date-flag--warn"
                        title="Retrospective warning: the implementation date is in the past"
                      >
                        Past date
                      </span>
                    ) : null}
                  </dt>
                  <dd>
                    <div className="cp-change-owner-cell">
                      <label htmlFor="change-impl-date" className="cp-sr-only">
                        Implementation date
                      </label>
                      <input
                        id="change-impl-date"
                        type="date"
                        className={
                          missingImplDate
                            ? 'cp-change-date-input cp-change-date-input--missing'
                            : 'cp-change-date-input'
                        }
                        value={implDateDraft ?? change.implementationDate ?? ''}
                        disabled={
                          isOffline ||
                          isOrphaned ||
                          !client.updateChange ||
                          updateChangeMutation.isPending
                        }
                        onChange={(event) => setImplDateDraft(event.target.value)}
                      />
                      {implDateDraft !== undefined &&
                      implDateDraft !== (change.implementationDate ?? '') ? (
                        <button
                          type="button"
                          className="cp-btn cp-btn-secondary cp-change-row-btn"
                          disabled={isOffline || isOrphaned || updateChangeMutation.isPending}
                          onClick={() =>
                            updateChangeMutation.mutate({
                              changeId,
                              implementationDate: implDateDraft.trim()
                                ? implDateDraft.trim()
                                : null,
                            })
                          }
                        >
                          {updateChangeMutation.isPending ? 'Saving…' : 'Save'}
                        </button>
                      ) : null}
                    </div>
                    {missingImplDate ? (
                      <span className="cp-sr-only" role="status">
                        Implementation date is missing — packet disabled
                      </span>
                    ) : pastImplDate ? (
                      <span className="cp-sr-only" role="status">
                        Retrospective warning: date is in the past
                      </span>
                    ) : null}
                  </dd>
                </div>
              </dl>
            </section>

            <div className="cp-change-tabs-row">
              <div
                className="cp-change-tabs"
                role="tablist"
                aria-label="Assessment sections"
                onKeyDown={handleTablistKeyDown}
              >
                <button
                  type="button"
                  role="tab"
                  id="tab-register"
                  ref={registerTabRef}
                  aria-selected={activeTab === 'register'}
                  aria-controls="panel-register"
                  tabIndex={activeTab === 'register' ? 0 : -1}
                  className="cp-change-tab"
                  onClick={() => setActiveTab('register')}
                >
                  Register ({artifactsTotal})
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-coverage"
                  ref={coverageTabRef}
                  aria-selected={activeTab === 'coverage'}
                  aria-controls="panel-coverage"
                  tabIndex={activeTab === 'coverage' ? 0 : -1}
                  className="cp-change-tab"
                  onClick={() => setActiveTab('coverage')}
                >
                  Open Gaps ({coverageSummary?.openGapCount ?? 0})
                </button>
              </div>

              {hasPacket ? (
                <nav className="cp-change-context-links" aria-label="Workspace navigation">
                  <Link
                    to={`/audit?changeId=${encodeURIComponent(issueKey)}`}
                    className="cp-change-context-link"
                  >
                    Audit trail
                  </Link>
                </nav>
              ) : null}
            </div>

            {activeTab === 'register' ? (
              <section
                id="panel-register"
                role="tabpanel"
                aria-labelledby="tab-register"
                className="cp-change-panel"
              >
                {coverageSummary && coverageSummary.artifactCount > 0 ? (
                  <div className="cp-change-coverage-strip">
                    <div className="cp-change-coverage-strip-top">
                      <div className="cp-change-coverage-strip-info">
                        <StatusBadge
                          status={
                            coverageSummary.meetsThreshold && coverageSummary.openGapCount === 0
                              ? 'complete'
                              : 'incomplete'
                          }
                          label={
                            coverageSummary.meetsThreshold && coverageSummary.openGapCount === 0
                              ? 'Coverage complete'
                              : 'Coverage incomplete'
                          }
                        />
                        <span className="cp-change-coverage-meta">
                          {coverageSummary.coveredCount} of {coverageSummary.artifactCount} reviewed
                        </span>
                      </div>
                      <button
                        type="button"
                        className="cp-btn cp-btn-secondary cp-change-row-btn"
                        disabled={isOffline || calculateCoverageMutation.isPending}
                        onClick={() => calculateCoverageMutation.mutate()}
                      >
                        {calculateCoverageMutation.isPending
                          ? 'Calculating…'
                          : 'Recalculate coverage'}
                      </button>
                    </div>
                    <CoverageBar
                      value={coverageSummary.coveragePercent}
                      threshold={coverageSummary.coverageThreshold}
                      ariaLabel="Change coverage"
                    />
                  </div>
                ) : null}

                {artifactsTotal > 0 || Boolean(searchTerm) || Boolean(dispositionFilter) ? (
                  <DataTableToolbar
                    searchValue={searchTerm}
                    onSearchChange={setSearchTerm}
                    searchPlaceholder="Search artifacts by reference or title…"
                    searchLabel="Search impact register"
                    filterOptions={REGISTER_FILTER_OPTIONS}
                    activeFilter={dispositionFilter}
                    onFilterChange={(val) => {
                      setArtifactOffset(0);
                      setDispositionFilter(val as ArtifactDisposition | '');
                    }}
                    filterLabel="Disposition filter"
                    onExport={handleExportRegisterCsv}
                    exportLabel="Export CSV"
                    exportDisabled={filteredArtifacts.length === 0}
                    resultCountText={`${filteredArtifacts.length} of ${artifactsTotal} artifacts`}
                    extraControls={
                      <button
                        type="button"
                        className="cp-btn cp-btn-secondary"
                        disabled={isOffline || isOrphaned}
                        onClick={() => {
                          setManualErrors({});
                          setIsManualModalOpen(true);
                        }}
                      >
                        Add artifact
                      </button>
                    }
                  />
                ) : null}

                {artifactsQuery.isPending ? (
                  <div
                    className="cp-change-skeleton"
                    aria-label="Loading register"
                    aria-busy="true"
                  >
                    <div className="cp-change-skeleton-block" />
                    <div className="cp-change-skeleton-block" />
                  </div>
                ) : artifactsQuery.isError ? (
                  <div className="cp-change-banner cp-change-banner--error" role="alert">
                    <div className="cp-change-banner-body">
                      <p className="cp-change-banner-title">Unable to load impact register</p>
                      <p className="cp-change-banner-text">
                        {artifactsQuery.error instanceof Error
                          ? artifactsQuery.error.message
                          : 'An error occurred while loading linked artifacts.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="cp-btn cp-btn-secondary"
                      onClick={() => artifactsQuery.refetch()}
                    >
                      Retry
                    </button>
                  </div>
                ) : filteredArtifacts.length === 0 ? (
                  <EmptyState
                    illustrationSrc={emptyWorkbenchUrl}
                    illustrationAlt="Clean workbench with a single unlinked tag, indicating no linked artifacts"
                    headline="No artifacts in the impact register"
                    body="Run an impact scan or add a linked artifact manually to begin dispositioning."
                    action={
                      <button
                        type="button"
                        className="cp-btn cp-btn-primary"
                        onClick={() => setIsManualModalOpen(true)}
                      >
                        Add artifact
                      </button>
                    }
                  />
                ) : (
                  <>
                    <div className="cp-change-table-wrap">
                      <table className="cp-change-table" aria-label="Impact register">
                        <thead>
                          <tr>
                            <th scope="col">Artifact</th>
                            <th scope="col">Relationships</th>
                            <th scope="col">Reviewer</th>
                            <th scope="col">Disposition</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredArtifacts.map((artifact, index) => {
                            const isAvailable = artifact.accessStatus === 'available';
                            const artifactHref = resolveArtifactHref(
                              artifact.artifactType,
                              artifact.artifactRef,
                              artifact.accessStatus,
                              siteUrl,
                            );
                            // NFR-034: the artifact editor never opens for restricted or missing
                            // artifacts, so restricted title/evidence text can never reach an input.
                            const isEditorBlocked =
                              artifact.accessStatus === 'restricted' ||
                              artifact.accessStatus === 'missing';
                            const draftOwner = ownerDrafts[artifact.id];
                            const resolvedOwnerName = artifact.ownerId
                              ? (userNames[artifact.ownerId] ?? artifact.ownerId)
                              : '';
                            const isPendingRow =
                              dispositionMutation.isPending &&
                              dispositionMutation.variables?.artifactId === artifact.id;
                            // While the write is in flight the picker shows the confirmed value;
                            // an unconfirmed draft is never rendered as the record (Discipline 6).
                            const currentOwnerValue = isPendingRow
                              ? resolvedOwnerName
                              : (draftOwner ?? resolvedOwnerName);
                            const isOwnerDirty =
                              !isPendingRow &&
                              draftOwner !== undefined &&
                              draftOwner.trim() !== resolvedOwnerName &&
                              draftOwner.trim() !== (artifact.ownerId ?? '');

                            return (
                              <tr
                                key={artifact.id}
                                ref={(el) => {
                                  rowRefs.current[index] = el;
                                }}
                                tabIndex={index === focusedRowIndex ? 0 : -1}
                                data-focused={index === focusedRowIndex}
                                onFocus={() => setFocusedRowIndex(index)}
                                onKeyDown={(event) => handleTableKeyDown(event, index)}
                              >
                                <th scope="row" className="cp-change-artifact-cell">
                                  <div className="cp-change-artifact-title-row">
                                    {isAvailable ? (
                                      isRegistryArtifactType(artifact.artifactType) ? (
                                        <button
                                          type="button"
                                          className="cp-change-artifact-link"
                                          onClick={() =>
                                            openRegistryDrawer(
                                              artifact.artifactType,
                                              artifact.artifactRef,
                                            )
                                          }
                                        >
                                          <span>{artifact.title ?? 'Untitled'}</span>
                                        </button>
                                      ) : artifactHref ? (
                                        <a
                                          href={artifactHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="cp-change-artifact-link"
                                          title={`Open ${artifact.title ?? artifact.artifactRef} in new tab`}
                                          onClick={(event) =>
                                            handleArtifactLinkClick(event, artifactHref)
                                          }
                                        >
                                          {artifact.title ?? 'Untitled'}
                                          <SemanticIcon
                                            name="external-link"
                                            className="cp-change-external-icon"
                                          />
                                        </a>
                                      ) : (
                                        <span>{artifact.title ?? 'Untitled'}</span>
                                      )
                                    ) : (
                                      <span className="cp-change-banner-text">Redacted</span>
                                    )}
                                  </div>
                                  <div className="cp-change-artifact-meta">
                                    {isRegistryArtifactType(artifact.artifactType) ? (
                                      <button
                                        type="button"
                                        className="cp-change-artifact-link cp-change-ref"
                                        onClick={() =>
                                          openRegistryDrawer(
                                            artifact.artifactType,
                                            artifact.artifactRef,
                                          )
                                        }
                                      >
                                        {formatRegistryRef(
                                          artifact.artifactType,
                                          artifact.artifactRef,
                                        )}
                                      </button>
                                    ) : artifactHref ? (
                                      <a
                                        href={artifactHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="cp-change-artifact-link cp-change-ref"
                                        title={`Open ${artifact.artifactRef} in new tab`}
                                        onClick={(event) =>
                                          handleArtifactLinkClick(event, artifactHref)
                                        }
                                      >
                                        {artifact.artifactRef}
                                      </a>
                                    ) : (
                                      <span className="cp-change-ref">{artifact.artifactRef}</span>
                                    )}
                                    <span className="cp-change-type-tag">
                                      {formatLabel(artifact.artifactType)}
                                    </span>
                                    <span className="cp-change-source-tag">
                                      {formatArtifactSourceLabel(artifact)}
                                    </span>
                                    {artifact.accessStatusSource === 'drift_check' ? (
                                      <StatusBadge
                                        status="stale"
                                        icon="clock"
                                        label="Changed since assessment"
                                      />
                                    ) : null}
                                    {!isAvailable ? (
                                      <StatusBadge
                                        status={mapAccessStatusToBadge(artifact.accessStatus)}
                                      />
                                    ) : null}
                                  </div>
                                </th>
                                <td>{artifact.relationships.map(formatLabel).join(', ')}</td>
                                <td>
                                  <div className="cp-change-owner-cell">
                                    <label htmlFor={`owner-${artifact.id}`} className="cp-sr-only">
                                      Assigned reviewer for {artifact.artifactRef}
                                    </label>
                                    <UserPicker
                                      id={`owner-${artifact.id}`}
                                      className="cp-change-owner-input"
                                      value={currentOwnerValue}
                                      displayValue={
                                        !isOwnerDirty && currentOwnerValue
                                          ? (userNames[currentOwnerValue] ?? currentOwnerValue)
                                          : undefined
                                      }
                                      placeholder="Unassigned"
                                      disabled={isOffline || isOrphaned || isPendingRow}
                                      searchUsers={client.searchUsers}
                                      onChange={(nextVal) =>
                                        setOwnerDrafts((prev) => ({
                                          ...prev,
                                          [artifact.id]: nextVal,
                                        }))
                                      }
                                      onSelectUser={(user) => {
                                        dispositionMutation.mutate({
                                          changeId,
                                          artifactId: artifact.id,
                                          disposition: artifact.disposition,
                                          ownerId: user.accountId,
                                        });
                                      }}
                                    />
                                    {isOwnerDirty ? (
                                      <button
                                        type="button"
                                        className="cp-btn cp-btn-secondary"
                                        disabled={isOffline || isOrphaned || isPendingRow}
                                        onClick={() =>
                                          dispositionMutation.mutate({
                                            changeId,
                                            artifactId: artifact.id,
                                            disposition: artifact.disposition,
                                            ownerId: currentOwnerValue.trim() || undefined,
                                          })
                                        }
                                      >
                                        Save
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                                <td>
                                  <div className="cp-change-disposition-cell">
                                    <StatusBadge
                                      status={mapDispositionToBadge(artifact.disposition)}
                                    />
                                    <label htmlFor={`disp-${artifact.id}`} className="cp-sr-only">
                                      Disposition for {artifact.artifactRef}
                                    </label>
                                    <Select
                                      id={`disp-${artifact.id}`}
                                      inline
                                      value={artifact.disposition}
                                      disabled={isOffline || isOrphaned || isPendingRow}
                                      ariaLabel={`Disposition for ${artifact.artifactRef}`}
                                      options={ArtifactDispositionSchema.options.map((opt) => ({
                                        value: opt,
                                        label: formatLabel(opt),
                                      }))}
                                      onChange={(nextValue) => {
                                        const nextDisposition =
                                          ArtifactDispositionSchema.parse(nextValue);
                                        dispositionMutation.mutate({
                                          changeId,
                                          artifactId: artifact.id,
                                          disposition: nextDisposition,
                                        });
                                      }}
                                    />
                                    {isPendingRow ? (
                                      <span className="cp-change-saving-pill" role="status">
                                        <span className="cp-change-spinner" aria-hidden="true" />
                                        Saving…
                                      </span>
                                    ) : null}
                                  </div>
                                </td>
                                <td>
                                  <div className="cp-change-row-actions">
                                    <DisabledTooltip
                                      reason={
                                        isOffline
                                          ? 'You are offline'
                                          : isOrphaned
                                            ? 'Change is orphaned'
                                            : isEditorBlocked
                                              ? 'Restricted or missing artifacts cannot be edited'
                                              : dispositionMutation.isPending
                                                ? 'Saving changes…'
                                                : undefined
                                      }
                                    >
                                      <button
                                        type="button"
                                        className="cp-btn cp-btn-ghost cp-change-row-btn"
                                        disabled={
                                          isOffline ||
                                          isOrphaned ||
                                          isEditorBlocked ||
                                          dispositionMutation.isPending
                                        }
                                        onClick={() => {
                                          if (isEditorBlocked) {
                                            return;
                                          }
                                          setEditArtifactError(null);
                                          setEditingArtifact(artifact);
                                          setEditArtifactDraft({
                                            disposition: artifact.disposition,
                                            severity: artifact.severity,
                                            ownerId: artifact.ownerId ?? '',
                                            requiredAction: artifact.requiredAction ?? '',
                                            evidenceUrl: artifact.evidenceUrl ?? '',
                                            rationale: artifact.rationale ?? '',
                                          });
                                        }}
                                      >
                                        Edit
                                      </button>
                                    </DisabledTooltip>
                                    {artifact.accessStatus === 'unavailable' ? (
                                      <button
                                        type="button"
                                        className="cp-btn cp-btn-secondary cp-change-row-btn"
                                        disabled={isOffline || recheckMutation.isPending}
                                        onClick={() => recheckMutation.mutate(artifact.id)}
                                      >
                                        Retry check
                                      </button>
                                    ) : !isAvailable ? (
                                      <button
                                        type="button"
                                        className="cp-btn cp-btn-ghost cp-change-row-btn"
                                        onClick={() => setActiveTab('coverage')}
                                      >
                                        Unreadable gap
                                      </button>
                                    ) : null}
                                    {client.removeArtifact ? (
                                      <button
                                        type="button"
                                        className="cp-btn cp-btn-ghost cp-change-row-btn cp-change-row-btn--danger"
                                        disabled={
                                          isOffline ||
                                          isOrphaned ||
                                          removeArtifactMutation.isPending
                                        }
                                        onClick={() => removeArtifactMutation.mutate(artifact.id)}
                                      >
                                        Remove
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {artifactsTotal > ARTIFACTS_PAGE_SIZE ? (
                      <div
                        className="cp-change-pagination"
                        role="navigation"
                        aria-label="Register pagination"
                      >
                        <span>
                          Showing {artifactOffset + 1}–
                          {Math.min(artifactOffset + ARTIFACTS_PAGE_SIZE, artifactsTotal)} of{' '}
                          {artifactsTotal}
                        </span>
                        <div className="cp-change-actions">
                          <button
                            type="button"
                            className="cp-btn cp-btn-secondary"
                            disabled={artifactOffset === 0}
                            onClick={() =>
                              setArtifactOffset(Math.max(0, artifactOffset - ARTIFACTS_PAGE_SIZE))
                            }
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            className="cp-btn cp-btn-secondary"
                            disabled={artifactOffset + ARTIFACTS_PAGE_SIZE >= artifactsTotal}
                            onClick={() => setArtifactOffset(artifactOffset + ARTIFACTS_PAGE_SIZE)}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </>
                )}
              </section>
            ) : (
              <section
                id="panel-coverage"
                role="tabpanel"
                aria-labelledby="tab-coverage"
                className="cp-change-panel"
              >
                {coverageQuery.isPending ? (
                  <div
                    className="cp-change-skeleton"
                    aria-label="Loading coverage"
                    aria-busy="true"
                  >
                    <div className="cp-change-skeleton-block" />
                  </div>
                ) : coverageQuery.isError ? (
                  <div className="cp-change-banner cp-change-banner--error" role="alert">
                    <div className="cp-change-banner-body">
                      <p className="cp-change-banner-title">Unable to load coverage summary</p>
                    </div>
                    <button
                      type="button"
                      className="cp-btn cp-btn-secondary"
                      onClick={() => coverageQuery.refetch()}
                    >
                      Retry
                    </button>
                  </div>
                ) : coverageSummary ? (
                  coverageSummary.artifactCount === 0 ? (
                    <>
                      <EmptyState
                        illustrationSrc={emptyWorkbenchUrl}
                        illustrationAlt="Clean workbench with a single unlinked tag, indicating no linked artifacts"
                        headline="No artifacts to evaluate yet"
                        body="Run an impact scan or add artifacts in the Register tab to begin tracking coverage."
                        action={
                          <button
                            type="button"
                            className="cp-btn cp-btn-secondary"
                            onClick={() => setActiveTab('register')}
                          >
                            Go to Register
                          </button>
                        }
                      />
                      {coverageSummary.certificateExpiryEvaluation === 'not_evaluated' ? (
                        <p className="cp-change-meta-note cp-change-meta-note--warn" role="status">
                          <strong>Certificate-expiry checks: Not evaluated</strong> — set an
                          implementation date to enable.
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {coverageSummary.gaps.filter((gap) => gap.status === 'open').length === 0 ? (
                        <EmptyState
                          illustrationSrc={emptyWorkbenchUrl}
                          illustrationAlt="Clean workbench with a single unlinked tag, indicating no open gaps"
                          headline="No open gaps"
                          body="All linked artifacts are reviewed and ready for packet generation."
                        />
                      ) : (
                        <div className="cp-change-table-wrap">
                          <table className="cp-change-table" aria-label="Coverage gaps">
                            <thead>
                              <tr>
                                <th scope="col">Gap type</th>
                                <th scope="col">Artifact</th>
                                <th scope="col">Description</th>
                                <th scope="col">Severity</th>
                                <th scope="col">Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {coverageSummary.gaps
                                .filter((gap) => gap.status === 'open')
                                .map((gap) => {
                                  const matchedArtifact = gap.artifactRef
                                    ? (artifactsQuery.data?.items ?? []).find(
                                        (item) => item.artifactRef === gap.artifactRef,
                                      )
                                    : undefined;
                                  const refTrimmed = gap.artifactRef?.trim() ?? '';
                                  const inferredArtifactType =
                                    matchedArtifact?.artifactType ??
                                    (refTrimmed && certLookup.has(refTrimmed)
                                      ? 'certification_record'
                                      : refTrimmed && supplierLookup.has(refTrimmed)
                                        ? 'supplier_record'
                                        : refTrimmed && partLookup.has(refTrimmed)
                                          ? 'part_record'
                                          : refTrimmed && /^\d+$/.test(refTrimmed)
                                            ? 'confluence_page'
                                            : refTrimmed && /^https?:\/\//i.test(refTrimmed)
                                              ? 'external_link'
                                              : 'jira_work_item');
                                  const isRegistryGap =
                                    isRegistryArtifactType(inferredArtifactType);
                                  const gapDisplayRef = gap.artifactRef
                                    ? formatRegistryRef(inferredArtifactType, gap.artifactRef)
                                    : '—';
                                  const gapHref =
                                    gap.artifactRef && !isRegistryGap
                                      ? resolveArtifactHref(
                                          inferredArtifactType,
                                          gap.artifactRef,
                                          matchedArtifact?.accessStatus,
                                          siteUrl,
                                        )
                                      : null;

                                  return (
                                    <tr key={gap.id}>
                                      <th scope="row">{formatLabel(gap.gapType)}</th>
                                      <td className="cp-change-ref">
                                        {gap.artifactRef && isRegistryGap ? (
                                          <button
                                            type="button"
                                            className="cp-change-artifact-link cp-change-ref"
                                            onClick={() =>
                                              openRegistryDrawer(
                                                inferredArtifactType,
                                                gap.artifactRef!,
                                              )
                                            }
                                          >
                                            {gapDisplayRef}
                                          </button>
                                        ) : gapHref ? (
                                          <a
                                            href={gapHref}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="cp-change-artifact-link"
                                            title={`Open ${gap.artifactRef} in new tab`}
                                            onClick={(event) =>
                                              handleArtifactLinkClick(event, gapHref)
                                            }
                                          >
                                            {gap.artifactRef}
                                            <SemanticIcon
                                              name="external-link"
                                              className="cp-change-external-icon"
                                            />
                                          </a>
                                        ) : (
                                          gapDisplayRef
                                        )}
                                      </td>
                                      <td>{formatGapDescription(gap.description)}</td>
                                      <td>{formatLabel(gap.severity)}</td>
                                      <td>
                                        {gap.status === 'open' ? (
                                          <button
                                            type="button"
                                            className="cp-btn cp-btn-secondary"
                                            disabled={isOffline || isOrphaned}
                                            onClick={() => {
                                              setResolvingGap(gap);
                                              setGapAction('resolve');
                                              setGapNote('');
                                              setGapNoteError(null);
                                            }}
                                          >
                                            Resolve gap
                                          </button>
                                        ) : (
                                          <span>{gap.resolutionNote ?? 'Closed'}</span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {coverageSummary.certificateExpiryEvaluation === 'not_evaluated' ? (
                        <p className="cp-change-meta-note cp-change-meta-note--warn" role="status">
                          <strong>Certificate-expiry checks: Not evaluated</strong> — set an
                          implementation date to enable.
                        </p>
                      ) : null}

                      {coverageSummary.allNotAffectedWarning ? (
                        <p className="cp-change-meta-note cp-change-meta-note--warn" role="status">
                          All artifacts marked Not affected — confirm no linked artifact is impacted
                          before generating the board packet.
                        </p>
                      ) : null}
                    </>
                  )
                ) : null}
              </section>
            )}
          </>
        ) : null}

        {isManualModalOpen ? (
          <div className="cp-change-modal-overlay">
            <div
              className="cp-change-modal-backdrop"
              aria-hidden="true"
              onClick={() => {
                if (!addArtifactMutation.isPending) {
                  setIsManualModalOpen(false);
                }
              }}
            />
            <div
              ref={manualModalPanelRef}
              className="cp-change-modal-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="manual-artifact-title"
            >
              <h2 id="manual-artifact-title" className="cp-change-banner-title">
                Add manual artifact
              </h2>

              <form onSubmit={handleManualSubmit} className="cp-change-form-grid" noValidate>
                <div className="cp-change-field">
                  <label htmlFor="manual-type" className="cp-change-label">
                    Artifact type
                  </label>
                  <Select
                    id="manual-type"
                    value={manualDraft.artifactType}
                    disabled={addArtifactMutation.isPending}
                    ariaLabel="Artifact type"
                    options={ArtifactTypeSchema.options.map((opt) => ({
                      value: opt,
                      label: formatLabel(opt),
                    }))}
                    onChange={(nextValue) =>
                      setManualDraft((prev) => ({
                        ...prev,
                        artifactType: ArtifactTypeSchema.parse(nextValue) as ArtifactType,
                      }))
                    }
                  />
                </div>

                <div className="cp-change-field">
                  <label htmlFor="manual-ref" className="cp-change-label">
                    Artifact reference
                  </label>
                  <input
                    ref={manualRefInputRef}
                    id="manual-ref"
                    type="text"
                    className="cp-change-input"
                    value={manualDraft.artifactRef}
                    placeholder="CONF-1234 or https://…"
                    disabled={addArtifactMutation.isPending}
                    onChange={(event) => {
                      setManualErrors((prev) => ({ ...prev, artifactRef: '' }));
                      setManualDraft((prev) => ({ ...prev, artifactRef: event.target.value }));
                    }}
                  />
                  {manualErrors.artifactRef ? (
                    <p className="cp-change-error-text" role="alert">
                      {manualErrors.artifactRef}
                    </p>
                  ) : null}
                </div>

                <fieldset className="cp-change-field">
                  <legend className="cp-change-label">Relationships</legend>
                  <div className="cp-change-checkbox-group">
                    {ArtifactRelationshipSchema.options.map((rel) => (
                      <label key={rel} className="cp-change-checkbox-item">
                        <input
                          type="checkbox"
                          checked={manualDraft.relationships.includes(rel)}
                          disabled={addArtifactMutation.isPending}
                          onChange={() => toggleRelationship(rel)}
                        />
                        <span>{formatLabel(rel)}</span>
                      </label>
                    ))}
                  </div>
                  {manualErrors.relationships ? (
                    <p className="cp-change-error-text" role="alert">
                      {manualErrors.relationships}
                    </p>
                  ) : null}
                </fieldset>

                <div className="cp-change-field">
                  <label htmlFor="manual-severity" className="cp-change-label">
                    Severity
                  </label>
                  <Select
                    id="manual-severity"
                    value={manualDraft.severity}
                    disabled={addArtifactMutation.isPending}
                    ariaLabel="Severity"
                    options={RiskLevelSchema.options.map((opt) => ({
                      value: opt,
                      label: formatLabel(opt),
                    }))}
                    onChange={(nextValue) =>
                      setManualDraft((prev) => ({
                        ...prev,
                        severity: RiskLevelSchema.parse(nextValue),
                      }))
                    }
                  />
                </div>

                <div className="cp-change-modal-actions">
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    disabled={addArtifactMutation.isPending}
                    onClick={() => setIsManualModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cp-btn cp-btn-primary"
                    disabled={addArtifactMutation.isPending || isOffline}
                  >
                    {addArtifactMutation.isPending ? 'Adding…' : 'Add artifact'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {resolvingGap ? (
          <div className="cp-change-modal-overlay">
            <div
              className="cp-change-modal-backdrop"
              aria-hidden="true"
              onClick={() => {
                if (!resolveGapMutation.isPending) {
                  setResolvingGap(null);
                }
              }}
            />
            <div
              ref={gapModalPanelRef}
              className="cp-change-modal-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="resolve-gap-title"
            >
              <h2 id="resolve-gap-title" className="cp-change-banner-title">
                Resolve coverage gap
              </h2>
              <p className="cp-change-banner-text">{resolvingGap.description}</p>

              <form onSubmit={handleResolveGapSubmit} className="cp-change-form-grid" noValidate>
                <div className="cp-change-field">
                  <label htmlFor="gap-action" className="cp-change-label">
                    Resolution action
                  </label>
                  <Select
                    id="gap-action"
                    value={gapAction}
                    disabled={resolveGapMutation.isPending}
                    ariaLabel="Resolution action"
                    options={[
                      { value: 'resolve', label: 'Resolve' },
                      { value: 'accept', label: 'Accept risk' },
                    ]}
                    onChange={(nextValue) => setGapAction(nextValue as GapResolutionAction)}
                  />
                </div>

                <div className="cp-change-field">
                  <label htmlFor="gap-note" className="cp-change-label">
                    Resolution note
                  </label>
                  <textarea
                    id="gap-note"
                    rows={3}
                    className="cp-change-textarea"
                    value={gapNote}
                    disabled={resolveGapMutation.isPending}
                    onChange={(event) => {
                      setGapNoteError(null);
                      setGapNote(event.target.value);
                    }}
                  />
                  {gapNoteError ? (
                    <p className="cp-change-error-text" role="alert">
                      {gapNoteError}
                    </p>
                  ) : null}
                </div>

                <div className="cp-change-modal-actions">
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    disabled={resolveGapMutation.isPending}
                    onClick={() => setResolvingGap(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cp-btn cp-btn-primary"
                    disabled={resolveGapMutation.isPending || isOffline}
                  >
                    {resolveGapMutation.isPending ? 'Saving…' : 'Confirm resolution'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {isEditChangeOpen && editChangeDraft ? (
          <div className="cp-change-modal-overlay">
            <div
              className="cp-change-modal-backdrop"
              aria-hidden="true"
              onClick={() => {
                if (!updateChangeMutation.isPending) {
                  setIsEditChangeOpen(false);
                }
              }}
            />
            <div
              ref={editChangePanelRef}
              className="cp-change-modal-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-change-title"
            >
              <h2 id="edit-change-title" className="cp-change-banner-title">
                Edit change details
              </h2>
              <form
                className="cp-change-form-grid"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const nextType = editChangeDraft.changeType as ChangeType;
                  if (!editChangeDraft.title.trim()) {
                    setChangeUpdateError('Title is required.');
                    return;
                  }
                  if (isPartRequiredForChangeType(nextType) && !editChangeDraft.partId.trim()) {
                    setChangeUpdateError(
                      'Part ID is required for design, material, and supplier changes.',
                    );
                    return;
                  }
                  updateChangeMutation.mutate({
                    changeId,
                    title: editChangeDraft.title.trim(),
                    description: editChangeDraft.description,
                    partId: editChangeDraft.partId.trim() || null,
                    ownerId: editChangeDraft.ownerId.trim(),
                    changeType: editChangeDraft.changeType as UpdateChangeInput['changeType'],
                    riskLevel: RiskLevelSchema.parse(editChangeDraft.riskLevel),
                    reason: editChangeDraft.reason.trim(),
                    implementationDate: editChangeDraft.implementationDate.trim()
                      ? editChangeDraft.implementationDate.trim()
                      : null,
                  });
                }}
              >
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-title" className="cp-change-label">
                      Title
                    </label>
                    <FieldInfo
                      label="Title"
                      description="Short summary of what is changing. Shown in the Impact Workspace list and on the CCB Packet."
                    />
                  </span>
                  <input
                    id="edit-chg-title"
                    type="text"
                    className="cp-change-input"
                    value={editChangeDraft.title}
                    disabled={updateChangeMutation.isPending}
                    onChange={(event) =>
                      setEditChangeDraft((prev) =>
                        prev ? { ...prev, title: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-type" className="cp-change-label">
                      Change type
                    </label>
                    <FieldInfo
                      label="Change type"
                      description="Design, Material, and Supplier changes require a linked part. Software, Process, Documentation, and Other do not."
                    />
                  </span>
                  <Select
                    id="edit-chg-type"
                    value={editChangeDraft.changeType}
                    disabled={updateChangeMutation.isPending}
                    ariaLabel="Change type"
                    options={[
                      'design',
                      'material',
                      'process',
                      'supplier',
                      'software',
                      'documentation',
                      'other',
                    ].map((opt) => ({ value: opt, label: formatLabel(opt) }))}
                    onChange={(nextValue) =>
                      setEditChangeDraft((prev) =>
                        prev ? { ...prev, changeType: nextValue } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-risk" className="cp-change-label">
                      Risk level
                    </label>
                    <FieldInfo
                      label="Risk level"
                      description="Estimated impact severity (Low, Medium, High, or Critical). Guides review depth and board scrutiny."
                    />
                  </span>
                  <Select
                    id="edit-chg-risk"
                    value={editChangeDraft.riskLevel}
                    disabled={updateChangeMutation.isPending}
                    ariaLabel="Risk level"
                    options={RiskLevelSchema.options.map((opt) => ({
                      value: opt,
                      label: formatLabel(opt),
                    }))}
                    onChange={(nextValue) =>
                      setEditChangeDraft((prev) =>
                        prev ? { ...prev, riskLevel: nextValue } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-part" className="cp-change-label">
                      {isPartRequiredForChangeType(editChangeDraft.changeType as ChangeType)
                        ? 'Part ID'
                        : 'Part / component ID (optional)'}
                    </label>
                    <FieldInfo
                      label="Part ID"
                      description="Part number (e.g. PART-4402) for hardware changes, or an optional service/module identifier (e.g. AUTH-SVC) for software or process changes."
                    />
                  </span>
                  <input
                    id="edit-chg-part"
                    type="text"
                    className="cp-change-input"
                    value={editChangeDraft.partId}
                    disabled={updateChangeMutation.isPending}
                    onChange={(event) =>
                      setEditChangeDraft((prev) =>
                        prev ? { ...prev, partId: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-owner" className="cp-change-label">
                      Change owner
                    </label>
                    <FieldInfo
                      label="Change owner"
                      description="Person accountable for this change. Search by name to select a Jira user."
                    />
                  </span>
                  <UserPicker
                    id="edit-chg-owner"
                    className="cp-change-input cp-user-picker-input"
                    value={editChangeDraft.ownerId}
                    displayValue={userNames[editChangeDraft.ownerId]}
                    placeholder="Search Jira user by name…"
                    disabled={updateChangeMutation.isPending}
                    searchUsers={client.searchUsers}
                    onChange={(accountId) =>
                      setEditChangeDraft((prev) => (prev ? { ...prev, ownerId: accountId } : prev))
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-impl-date" className="cp-change-label">
                      Implementation date
                    </label>
                    <FieldInfo
                      label="Implementation date"
                      description="Target effective date in YYYY-MM-DD. Required before issuing a CCB packet."
                    />
                  </span>
                  <input
                    id="edit-chg-impl-date"
                    type="date"
                    className="cp-change-input"
                    value={editChangeDraft.implementationDate}
                    disabled={updateChangeMutation.isPending}
                    onChange={(event) =>
                      setEditChangeDraft((prev) =>
                        prev ? { ...prev, implementationDate: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-reason" className="cp-change-label">
                      Reason
                    </label>
                    <FieldInfo
                      label="Reason"
                      description="Why this change is needed. Recorded in the CCB packet and audit trail."
                    />
                  </span>
                  <input
                    id="edit-chg-reason"
                    type="text"
                    className="cp-change-input"
                    value={editChangeDraft.reason}
                    disabled={updateChangeMutation.isPending}
                    onChange={(event) =>
                      setEditChangeDraft((prev) =>
                        prev ? { ...prev, reason: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-chg-desc" className="cp-change-label">
                      Description
                    </label>
                    <FieldInfo
                      label="Description"
                      description="Additional technical context, scope notes, or testing considerations for reviewers."
                    />
                  </span>
                  <textarea
                    id="edit-chg-desc"
                    rows={3}
                    className="cp-change-textarea"
                    value={editChangeDraft.description}
                    disabled={updateChangeMutation.isPending}
                    onChange={(event) =>
                      setEditChangeDraft((prev) =>
                        prev ? { ...prev, description: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                {changeUpdateError ? (
                  <p className="cp-change-error-text" role="alert">
                    {changeUpdateError}
                  </p>
                ) : null}
                <div className="cp-change-modal-actions">
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    disabled={updateChangeMutation.isPending}
                    onClick={() => setIsEditChangeOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cp-btn cp-btn-primary"
                    disabled={updateChangeMutation.isPending || isOffline}
                  >
                    {updateChangeMutation.isPending ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {editingArtifact && editArtifactDraft ? (
          <div className="cp-change-modal-overlay">
            <div
              className="cp-change-modal-backdrop"
              aria-hidden="true"
              onClick={() => {
                if (!dispositionMutation.isPending) {
                  setEditingArtifact(null);
                }
              }}
            />
            <div
              ref={editArtifactPanelRef}
              className="cp-change-modal-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-artifact-title"
            >
              <h2 id="edit-artifact-title" className="cp-change-banner-title">
                Edit artifact {editingArtifact.artifactRef}
              </h2>
              <form
                className="cp-change-form-grid"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmedEvidence = editArtifactDraft.evidenceUrl.trim();
                  if (trimmedEvidence && !/^https?:\/\//i.test(trimmedEvidence)) {
                    setEditArtifactError('Evidence URL must start with http:// or https://.');
                    return;
                  }
                  setEditArtifactError(null);
                  dispositionMutation.mutate(
                    {
                      changeId,
                      artifactId: editingArtifact.id,
                      disposition: editArtifactDraft.disposition,
                      severity: RiskLevelSchema.parse(editArtifactDraft.severity),
                      ownerId: editArtifactDraft.ownerId.trim() || undefined,
                      requiredAction: editArtifactDraft.requiredAction.trim() || undefined,
                      evidenceUrl: trimmedEvidence || undefined,
                      rationale: editArtifactDraft.rationale.trim() || undefined,
                    },
                    {
                      onSuccess: () => {
                        setEditingArtifact(null);
                        setEditArtifactDraft(null);
                      },
                    },
                  );
                }}
              >
                <div className="cp-change-field">
                  <label htmlFor="edit-art-disposition" className="cp-change-label">
                    Disposition
                  </label>
                  <Select
                    id="edit-art-disposition"
                    value={editArtifactDraft.disposition}
                    disabled={dispositionMutation.isPending}
                    ariaLabel="Disposition"
                    options={ArtifactDispositionSchema.options.map((opt) => ({
                      value: opt,
                      label: formatLabel(opt),
                    }))}
                    onChange={(nextValue) =>
                      setEditArtifactDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              disposition: ArtifactDispositionSchema.parse(nextValue),
                            }
                          : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <label htmlFor="edit-art-severity" className="cp-change-label">
                    Severity
                  </label>
                  <Select
                    id="edit-art-severity"
                    value={editArtifactDraft.severity}
                    disabled={dispositionMutation.isPending}
                    ariaLabel="Severity"
                    options={RiskLevelSchema.options.map((opt) => ({
                      value: opt,
                      label: formatLabel(opt),
                    }))}
                    onChange={(nextValue) =>
                      setEditArtifactDraft((prev) =>
                        prev ? { ...prev, severity: nextValue } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="edit-art-owner" className="cp-change-label">
                      Assigned reviewer
                    </label>
                    <FieldInfo
                      label="Assigned reviewer"
                      description="Teammate responsible for reviewing whether this artifact is affected."
                    />
                  </span>
                  <UserPicker
                    id="edit-art-owner"
                    className="cp-change-input cp-user-picker-input"
                    value={editArtifactDraft.ownerId}
                    displayValue={userNames[editArtifactDraft.ownerId]}
                    placeholder="Search Jira user by name…"
                    disabled={dispositionMutation.isPending}
                    searchUsers={client.searchUsers}
                    onChange={(accountId) =>
                      setEditArtifactDraft((prev) =>
                        prev ? { ...prev, ownerId: accountId } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <label htmlFor="edit-art-action" className="cp-change-label">
                    Required action
                  </label>
                  <input
                    id="edit-art-action"
                    type="text"
                    className="cp-change-input"
                    value={editArtifactDraft.requiredAction}
                    disabled={dispositionMutation.isPending}
                    onChange={(event) =>
                      setEditArtifactDraft((prev) =>
                        prev ? { ...prev, requiredAction: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <label htmlFor="edit-art-evidence" className="cp-change-label">
                    Evidence URL
                  </label>
                  <input
                    id="edit-art-evidence"
                    type="url"
                    className="cp-change-input"
                    placeholder="https://…"
                    value={editArtifactDraft.evidenceUrl}
                    disabled={dispositionMutation.isPending}
                    onChange={(event) =>
                      setEditArtifactDraft((prev) =>
                        prev ? { ...prev, evidenceUrl: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                <div className="cp-change-field">
                  <label htmlFor="edit-art-rationale" className="cp-change-label">
                    Rationale
                  </label>
                  <textarea
                    id="edit-art-rationale"
                    rows={3}
                    className="cp-change-textarea"
                    value={editArtifactDraft.rationale}
                    disabled={dispositionMutation.isPending}
                    onChange={(event) =>
                      setEditArtifactDraft((prev) =>
                        prev ? { ...prev, rationale: event.target.value } : prev,
                      )
                    }
                  />
                </div>
                {editArtifactError ? (
                  <p className="cp-change-error-text" role="alert">
                    {editArtifactError}
                  </p>
                ) : null}
                <div className="cp-change-modal-actions">
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    disabled={dispositionMutation.isPending}
                    onClick={() => setEditingArtifact(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cp-btn cp-btn-primary"
                    disabled={dispositionMutation.isPending || isOffline}
                  >
                    {dispositionMutation.isPending ? 'Saving…' : 'Save details'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {change && isAgentEnabled ? (
          <DisabledTooltip reason={agentDisabledReason}>
            <button
              type="button"
              className={
                isAgentDrawerOpen
                  ? 'cp-change-agent-fab cp-change-agent-fab--hidden'
                  : 'cp-change-agent-fab'
              }
              aria-hidden={isAgentDrawerOpen}
              tabIndex={isAgentDrawerOpen ? -1 : undefined}
              disabled={Boolean(agentDisabledReason)}
              onClick={() => {
                setAgentApplyError(null);
                setIsAgentDrawerOpen(true);
              }}
            >
              <SemanticIcon name="coverage" size="sm" />
              <span>Ask AI</span>
            </button>
          </DisabledTooltip>
        ) : null}

        <DraftAssessmentDrawer
          open={isAgentDrawerOpen}
          isLoading={draftAssessmentMutation.isPending || askAgentMutation.isPending}
          isApplying={applyFindingsMutation.isPending}
          messages={agentMessages}
          applyError={agentApplyError}
          onDraftAssessment={handleDraftAssessmentAction}
          onAskQuestion={handleAskQuestionAction}
          onClearChat={handleClearAgentChat}
          onApplyFindings={(findings) => applyFindingsMutation.mutate(findings)}
          onClose={() => setIsAgentDrawerOpen(false)}
        />

        {drawerPartId ? (
          <PartDetailDrawer
            partId={drawerPartId}
            apiClient={registryClient ?? undefined}
            ownerNames={userNames}
            onClose={() => setDrawerPartId(null)}
            onLinkSupplier={(part) => setLinkingPart(part)}
            onOpenCertification={(certId) => {
              setDrawerPartId(null);
              setDrawerCertId(certId);
            }}
            onNotify={(message) => setRegistryNotice(message)}
          />
        ) : null}

        {drawerSupplierId ? (
          <SupplierDetailDrawer
            supplierId={drawerSupplierId}
            apiClient={registryClient ?? undefined}
            ownerNames={userNames}
            onClose={() => setDrawerSupplierId(null)}
            onOpenCertification={(certId) => {
              setDrawerSupplierId(null);
              setDrawerCertId(certId);
            }}
          />
        ) : null}

        {drawerCertId ? (
          <CertificateDetailDrawer
            certificationId={drawerCertId}
            apiClient={registryClient ?? undefined}
            onClose={() => setDrawerCertId(null)}
            onRenew={(certification) => setRenewingCert(certification)}
            onNotify={(message) => {
              setRegistryNotice(message);
              void invalidateRegistryWrites(queryClient);
              void invalidateArtifactWrites(queryClient, { issueKey, changeId });
              if (!isOffline && !isOrphaned) {
                calculateCoverageMutation.mutate();
              }
            }}
          />
        ) : null}

        {linkingPart ? (
          <LinkSupplierModal
            partId={linkingPart.id}
            partLabel={`${linkingPart.partNumber} · ${linkingPart.name}`}
            apiClient={registryClient ?? undefined}
            onClose={() => setLinkingPart(null)}
            onLinked={(message) => {
              setLinkingPart(null);
              setRegistryNotice(message);
              void invalidateRegistryWrites(queryClient);
              void invalidateArtifactWrites(queryClient, { issueKey, changeId });
              if (!isOffline && !isOrphaned && !isScanRunning) {
                startScanMutation.mutate();
              }
            }}
          />
        ) : null}

        {renewingCert ? (
          <RenewCertificateModal
            certification={renewingCert}
            apiClient={registryClient ?? undefined}
            onClose={() => setRenewingCert(null)}
            onRenewed={() => {
              setRenewingCert(null);
              setRegistryNotice('Renewed certificate recorded.');
              void invalidateRegistryWrites(queryClient);
              void invalidateArtifactWrites(queryClient, { issueKey, changeId });
              if (!isOffline && !isOrphaned && !isScanRunning) {
                startScanMutation.mutate();
              }
            }}
          />
        ) : null}

        <Toast
          message={registryNotice}
          variant="success"
          onDismiss={() => setRegistryNotice(null)}
        />
      </div>
    </AppShell>
  );
}
