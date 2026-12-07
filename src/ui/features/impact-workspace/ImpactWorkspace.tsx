import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import { AppShell } from '../../components/AppShell';
import { FULL_NAV_ITEMS } from '../../components/app-shell-nav';
import { DataTableToolbar } from '../../components/DataTableToolbar';
import { EmptyState } from '../../components/EmptyState';
import { FieldInfo } from '../../components/FieldInfo';
import { StatusBadge, type StatusBadgeVariant } from '../../components/StatusBadge';
import { SemanticIcon, type SemanticIconName } from '../../components/icons';
import { Select } from '../../components/Select';
import { Toast } from '../../components/Toast';
import { UserPicker } from '../../components/UserPicker';
import { JiraIssuePicker } from './JiraIssuePicker';
import {
  createBridgeImpactWorkspaceClient,
  createBridgeRegistryClient,
  type ImpactWorkspaceApiClient,
} from '../../api/client';
import {
  changesListQueryKey,
  invalidateChangesList,
  registryPartsQueryKey,
  resolveUsersQueryKey,
} from '../../api/queries';
import {
  ChangeStatusSchema,
  ChangeTypeSchema,
  DEFAULT_CHANGE_INTAKE_DRAFT,
  isPartRequiredForChangeType,
  isPastIsoDate,
  mapCoverageStatusToBadge,
  RiskLevelSchema,
  validateChangeIntakeDraft,
  type ChangeIntakeDraft,
  type ChangeRecord,
  type ChangeStatus,
  type ChangeType,
  type CreateChangeInput,
  type RiskLevel,
} from '../../api/schemas';
import { formatDisplayError, formatLabel } from '../../lib/format';
import './ImpactWorkspace.css';

const PAGE_SIZE = 25;

export interface ImpactWorkspaceProps {
  apiClient?: ImpactWorkspaceApiClient;
}

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'scanning', label: 'Scanning' },
  { value: 'assessing', label: 'Assessing' },
  { value: 'in_review', label: 'In review' },
  { value: 'approved', label: 'Approved' },
  { value: 'implementing', label: 'Implementing' },
  { value: 'closed', label: 'Closed' },
  { value: 'orphaned', label: 'Orphaned' },
] as const;

const RISK_FILTER_OPTIONS = [
  { value: '', label: 'All risks' },
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
] as const;

/**
 * The shared `StatusBadge` owns a fixed variant set keyed to coverage and disposition states, so
 * risk levels and change statuses map onto the variant whose tone encodes severity (error, warning,
 * neutral, success). The visible label always carries the risk level or status name, and the badge
 * always renders its icon, so the mapping never reads as the variant's own meaning (NFR-031:
 * status is carried by label and icon as well as tone, never color alone).
 */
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

/**
 * Impact Workspace screen (/, FEAT-001, FEAT-003, 01-impact-workspace.md, NFR-001, NFR-031).
 */
export function ImpactWorkspace({ apiClient }: ImpactWorkspaceProps) {
  const client = useMemo(() => apiClient ?? createBridgeImpactWorkspaceClient(), [apiClient]);
  const registryClient = useMemo(
    () => (apiClient ? null : createBridgeRegistryClient()),
    [apiClient],
  );
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const searchTerm = searchParams.get('search') ?? '';
  const rawStatus = searchParams.get('status') ?? '';
  const statusFilter: ChangeStatus | undefined = ChangeStatusSchema.safeParse(rawStatus).success
    ? (rawStatus as ChangeStatus)
    : undefined;
  const rawRisk = searchParams.get('risk') ?? '';
  const riskFilter: RiskLevel | undefined = RiskLevelSchema.safeParse(rawRisk).success
    ? (rawRisk as RiskLevel)
    : undefined;
  const rawOffset = Number(searchParams.get('offset') ?? '0');
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

  const hasActiveFilters = Boolean(searchTerm.trim() || statusFilter || riskFilter);

  const [selectedChangeKey, setSelectedChangeKey] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(searchTerm);
  const [prevSearchTerm, setPrevSearchTerm] = useState(searchTerm);
  if (searchTerm !== prevSearchTerm) {
    setPrevSearchTerm(searchTerm);
    setSearchInput(searchTerm);
  }
  const isIntakeOpen = searchParams.get('create') === '1';
  const partsQuery = useQuery({
    queryKey: registryPartsQueryKey({ limit: 100 }),
    queryFn: () => registryClient!.listParts({ limit: 100 }),
    enabled: Boolean(registryClient && isIntakeOpen),
  });
  const setIsIntakeOpen = useCallback(
    (open: boolean) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (open) {
          next.set('create', '1');
        } else {
          next.delete('create');
        }
        return next;
      });
    },
    [setSearchParams],
  );
  const [draft, setDraft] = useState<ChangeIntakeDraft>(DEFAULT_CHANGE_INTAKE_DRAFT);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [isLookingUpJira, setIsLookingUpJira] = useState(false);
  const [autofillNotice, setAutofillNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChangeRecord | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  // Row refs for the change grid: arrow-key navigation moves focus programmatically between rows
  // (roving tabindex, NFR-031), so the handlers need direct element access.
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

  const riskFilterId = useId();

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

  const queryParams = useMemo(
    () => ({
      ...(searchTerm.trim() ? { search: searchTerm.trim() } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(riskFilter ? { riskLevel: riskFilter } : {}),
      limit: PAGE_SIZE,
      offset,
    }),
    [searchTerm, statusFilter, riskFilter, offset],
  );

  useEffect(() => {
    if (searchInput === searchTerm) return;
    const timer = window.setTimeout(() => {
      updateUrlParam('search', searchInput);
    }, 200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const changesQuery = useQuery({
    queryKey: changesListQueryKey(queryParams),
    queryFn: () => client.listChanges(queryParams),
    placeholderData: keepPreviousData,
  });

  const createMutation = useMutation({
    mutationFn: (input: CreateChangeInput) => client.createChange(input),
    onSuccess: (created) => {
      void invalidateChangesList(queryClient);
      setIsIntakeOpen(false);
      setDraft(DEFAULT_CHANGE_INTAKE_DRAFT);
      setFieldErrors({});
      setSelectedChangeKey(created.jiraIssueKey);
      setSuccessMessage(`Change ${created.jiraIssueKey} created in Draft status.`);
      setAnnouncement(`Change ${created.jiraIssueKey} created.`);
    },
    onError: () => {
      setSuccessMessage(null);
      setAnnouncement('Failed to create change.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (changeId: string) => {
      if (!client.deleteChange) {
        return Promise.reject(new Error('Draft ECO deletion is not available.'));
      }
      return client.deleteChange(changeId);
    },
    onSuccess: () => {
      const deletedKey = deleteTarget?.jiraIssueKey ?? selectedChangeKey ?? '';
      void invalidateChangesList(queryClient);
      setDeleteTarget(null);
      setSelectedChangeKey(null);
      setSuccessMessage(deletedKey ? `Draft ECO ${deletedKey} deleted.` : 'Draft ECO deleted.');
      setAnnouncement(deletedKey ? `Draft ECO ${deletedKey} deleted.` : 'Draft ECO deleted.');
    },
    onError: () => {
      setDeleteTarget(null);
      setAnnouncement('Failed to delete draft ECO.');
    },
  });

  const items = useMemo<ChangeRecord[]>(() => changesQuery.data?.items ?? [], [changesQuery.data]);
  const total = changesQuery.data?.total ?? 0;

  const ownerIds = useMemo(
    () =>
      Array.from(
        new Set([...items.map((item) => item.ownerId), draft.ownerId].filter(Boolean)),
      ).sort(),
    [items, draft.ownerId],
  );
  const usersQuery = useQuery({
    queryKey: resolveUsersQueryKey(ownerIds),
    queryFn: () => (client.resolveUsers ? client.resolveUsers(ownerIds) : Promise.resolve({})),
    enabled: Boolean(client.resolveUsers && ownerIds.length > 0),
    staleTime: 5 * 60_000,
  });
  const userNames: Record<string, string> = usersQuery.data ?? {};

  // True when the current selection points at a row the table actually renders; filters or
  // pagination can leave a stale selection behind, in which case the first row stays tabbable.
  const selectionPresent =
    selectedChangeKey !== null && items.some((item) => item.jiraIssueKey === selectedChangeKey);
  const selectedChange = useMemo(
    () => items.find((item) => item.jiraIssueKey === selectedChangeKey) ?? null,
    [items, selectedChangeKey],
  );

  const summary = useMemo(() => {
    const withCoverage = items.filter((item) => typeof item.coveragePercent === 'number');
    const avgCoverage =
      withCoverage.length > 0
        ? Math.round(
            withCoverage.reduce((acc, item) => acc + (item.coveragePercent ?? 0), 0) /
              withCoverage.length,
          )
        : null;

    const openGapsCount = items.filter(
      (item) => item.coverageStatus === 'incomplete' || item.coverageStatus === 'stale',
    ).length;

    return {
      totalCount: total,
      scannedCount: withCoverage.length,
      avgCoverage,
      openGapsCount,
    };
  }, [items, total]);

  const trackedIssueKeys = useMemo(
    () => new Set(items.map((item) => item.jiraIssueKey.toUpperCase())),
    [items],
  );

  useEffect(() => {
    if (!isIntakeOpen) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !createMutation.isPending) {
        setIsIntakeOpen(false);
      }
    }
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isIntakeOpen, createMutation.isPending, setIsIntakeOpen]);

  useEffect(() => {
    if (!successMessage) return;
    const timer = window.setTimeout(() => {
      setSuccessMessage(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [successMessage]);

  function updateUrlParam(key: string, value: string) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value.trim()) {
        next.set(key, value);
      } else {
        next.delete(key);
      }
      if (key !== 'offset') {
        next.delete('offset');
      }
      return next;
    });
  }

  function clearFilters() {
    setSearchParams({});
  }

  // Grid keyboard model: ArrowUp/ArrowDown move the selection (and focus) between rows, Home/End
  // jump to the first/last row, and Enter opens the selected change (NFR-031). Keys pressed while
  // focus is on a nested control (the key link, a form control) keep their native behavior.
  function handleRowKeyDown(event: ReactKeyboardEvent<HTMLTableRowElement>, index: number) {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('a, button, input, select, textarea')) {
      return;
    }

    if (event.key === 'Enter') {
      const change = items[index];
      if (change) {
        navigate(`/changes/${encodeURIComponent(change.jiraIssueKey)}`);
      }
      return;
    }

    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown') {
      nextIndex = Math.min(index + 1, items.length - 1);
    } else if (event.key === 'ArrowUp') {
      nextIndex = Math.max(index - 1, 0);
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    }

    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const next = items[nextIndex];
    if (!next) {
      return;
    }
    setSelectedChangeKey(next.jiraIssueKey);
    rowRefs.current[nextIndex]?.focus();
  }

  function updateDraft<K extends keyof ChangeIntakeDraft>(key: K, value: ChangeIntakeDraft[K]) {
    setFieldErrors((prev) => {
      if (!(key in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function handleJiraKeyAutofill(explicitKey?: string) {
    const rawKey = (explicitKey ?? draft.jiraIssueKey).trim().toUpperCase();
    if (!/^[A-Z0-9]+-\d+$/.test(rawKey)) {
      return;
    }
    setIsLookingUpJira(true);
    try {
      const issue = await client.lookupJiraIssue({ jiraIssueKey: rawKey });
      setDraft((prev) => ({
        ...prev,
        jiraIssueKey: rawKey,
        title: prev.title.trim() ? prev.title : issue.title,
        description: prev.description.trim() ? prev.description : issue.description,
        ownerId: prev.ownerId.trim() ? prev.ownerId : (issue.assigneeAccountId ?? prev.ownerId),
      }));
      setAutofillNotice(`Auto-filled from Jira: "${issue.title}"`);
    } catch {
      setAutofillNotice(null);
    } finally {
      setIsLookingUpJira(false);
    }
  }

  function handleIntakeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isOffline || createMutation.isPending) {
      return;
    }

    const errors = validateChangeIntakeDraft(draft);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setAnnouncement('Fix validation errors before creating the change.');
      return;
    }

    const key = draft.jiraIssueKey.trim().toUpperCase();
    const projectKey = key.split('-')[0] ?? '';

    createMutation.mutate({
      jiraIssueKey: key,
      projectId: projectKey || draft.projectId.trim(),
      issueTypeId: draft.issueTypeId.trim(),
      title: draft.title.trim(),
      description: draft.description,
      changeType: draft.changeType,
      partId: draft.partId.trim() || undefined,
      reason: draft.reason.trim(),
      ownerId: draft.ownerId.trim(),
      implementationDate: draft.implementationDate.trim() || undefined,
      riskLevel: draft.riskLevel,
    });
  }

  const contextLine = changesQuery.isPending
    ? 'Loading workspace…'
    : 'Assess engineering impact, coverage, and board readiness';

  const showPastDateWarning = Boolean(
    draft.implementationDate.trim() && isPastIsoDate(draft.implementationDate.trim()),
  );

  const showHeaderActions =
    !changesQuery.isPending && !changesQuery.isError && (items.length > 0 || hasActiveFilters);

  const headerActions =
    showHeaderActions && !isIntakeOpen ? (
      <button
        type="button"
        className="cp-btn cp-btn-primary"
        onClick={() => {
          setSuccessMessage(null);
          setIsIntakeOpen(true);
        }}
        aria-expanded={isIntakeOpen}
      >
        Create change
      </button>
    ) : null;

  return (
    <AppShell
      title={isIntakeOpen ? 'New engineering change' : 'Impact Workspace'}
      context={
        isIntakeOpen ? 'Link an existing Jira ticket to start an impact assessment.' : contextLine
      }
      backLink={
        isIntakeOpen
          ? {
              label: 'Back to Workspace',
              onClick: () => setIsIntakeOpen(false),
              disabled: createMutation.isPending,
            }
          : undefined
      }
      navItems={FULL_NAV_ITEMS}
      actions={headerActions}
    >
      <div className="cp-impact-workspace">
        <div className="cp-sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {isOffline ? (
          <div className="cp-impact-banner cp-impact-banner--warning" role="alert">
            <div className="cp-impact-banner-body">
              <p className="cp-impact-banner-title">You are offline</p>
              <p className="cp-impact-banner-text">
                Creating or updating changes is disabled until connectivity returns.
              </p>
            </div>
          </div>
        ) : null}

        <Toast
          message={successMessage}
          variant="success"
          onDismiss={() => setSuccessMessage(null)}
        />

        {isIntakeOpen ? (
          <section className="cp-impact-intake-card" aria-label="New engineering change">
            {createMutation.isError ? (
              <div className="cp-impact-banner cp-impact-banner--error" role="alert">
                <div className="cp-impact-banner-body">
                  <p className="cp-impact-banner-title">Failed to create change</p>
                  <p className="cp-impact-banner-text">
                    {createMutation.error instanceof Error
                      ? createMutation.error.message
                      : 'An unexpected error occurred while saving the change.'}
                  </p>
                </div>
              </div>
            ) : null}

            <form onSubmit={handleIntakeSubmit} noValidate>
              <div className="cp-impact-intake-grid">
                <div className="cp-impact-field cp-impact-field--full">
                  <div className="cp-impact-label-row">
                    <span className="cp-field-label-wrap">
                      <label htmlFor="intake-issue-key" className="cp-impact-label">
                        Jira issue key
                      </label>
                      <FieldInfo
                        label="Jira issue key"
                        description="Search and pick an untracked Jira issue, or type a key and click Autofill from Jira."
                      />
                    </span>
                    <button
                      type="button"
                      className="cp-btn cp-btn-secondary cp-impact-autofill-btn"
                      onClick={() => handleJiraKeyAutofill()}
                      disabled={isLookingUpJira || !draft.jiraIssueKey.trim()}
                    >
                      {isLookingUpJira ? 'Fetching…' : 'Autofill from Jira'}
                    </button>
                  </div>
                  <JiraIssuePicker
                    id="intake-issue-key"
                    className={
                      fieldErrors.jiraIssueKey
                        ? 'cp-impact-input cp-impact-input--error'
                        : 'cp-impact-input'
                    }
                    value={draft.jiraIssueKey}
                    placeholder="Search Jira tickets…"
                    disabled={createMutation.isPending || isLookingUpJira}
                    excludedKeys={trackedIssueKeys}
                    searchIssues={client.searchJiraIssues}
                    onChange={(nextKey) => updateDraft('jiraIssueKey', nextKey)}
                    onSelectIssue={(selectedKey) => {
                      void handleJiraKeyAutofill(selectedKey);
                    }}
                    onBlur={() => {
                      void handleJiraKeyAutofill();
                    }}
                  />
                  {autofillNotice ? (
                    <p className="cp-impact-autofill-hint" role="status">
                      <SemanticIcon name="check-mark" size="sm" />
                      {autofillNotice}
                    </p>
                  ) : null}
                  {fieldErrors.jiraIssueKey ? (
                    <p className="cp-impact-error-text" role="alert">
                      {fieldErrors.jiraIssueKey}
                    </p>
                  ) : null}
                </div>

                <div className="cp-impact-field cp-impact-field--full">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-title" className="cp-impact-label">
                      Title
                    </label>
                    <FieldInfo
                      label="Title"
                      description="Short summary of what is changing. Shown in the Impact Workspace list and on the CCB Packet."
                    />
                  </span>
                  <input
                    id="intake-title"
                    type="text"
                    className={
                      fieldErrors.title
                        ? 'cp-impact-input cp-impact-input--error'
                        : 'cp-impact-input'
                    }
                    value={draft.title}
                    disabled={createMutation.isPending}
                    onChange={(event) => updateDraft('title', event.target.value)}
                  />
                  {fieldErrors.title ? (
                    <p className="cp-impact-error-text" role="alert">
                      {fieldErrors.title}
                    </p>
                  ) : null}
                </div>

                <div className="cp-impact-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-type" className="cp-impact-label">
                      Change type
                    </label>
                    <FieldInfo
                      label="Change type"
                      description="Design, Material, and Supplier changes require a linked part. Software, Process, Documentation, and Other do not."
                    />
                  </span>
                  <Select
                    id="intake-type"
                    value={draft.changeType}
                    disabled={createMutation.isPending}
                    ariaLabel="Change type"
                    options={ChangeTypeSchema.options.map((opt: ChangeType) => ({
                      value: opt,
                      label: formatLabel(opt),
                    }))}
                    onChange={(nextValue) =>
                      updateDraft('changeType', ChangeTypeSchema.parse(nextValue))
                    }
                  />
                </div>

                <div className="cp-impact-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-risk" className="cp-impact-label">
                      Risk level
                    </label>
                    <FieldInfo
                      label="Risk level"
                      description="Estimated impact severity (Low, Medium, High, or Critical). Guides review depth and board scrutiny."
                    />
                  </span>
                  <Select
                    id="intake-risk"
                    value={draft.riskLevel}
                    disabled={createMutation.isPending}
                    ariaLabel="Risk level"
                    options={RiskLevelSchema.options.map((opt: RiskLevel) => ({
                      value: opt,
                      label: formatLabel(opt),
                    }))}
                    onChange={(nextValue) =>
                      updateDraft('riskLevel', RiskLevelSchema.parse(nextValue))
                    }
                  />
                </div>

                <div className="cp-impact-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-part-id" className="cp-impact-label">
                      {isPartRequiredForChangeType(draft.changeType)
                        ? 'Linked part'
                        : 'Linked part / component (optional)'}
                    </label>
                    <FieldInfo
                      label="Linked part"
                      description="Part number (e.g. PART-4402) for hardware changes, or an optional service/module identifier (e.g. AUTH-SVC) for software or process changes."
                    />
                  </span>
                  <input
                    id="intake-part-id"
                    type="text"
                    list="intake-part-options"
                    className={
                      fieldErrors.partId
                        ? 'cp-impact-input cp-impact-input--error'
                        : 'cp-impact-input'
                    }
                    value={draft.partId}
                    disabled={createMutation.isPending}
                    onChange={(event) => updateDraft('partId', event.target.value)}
                  />
                  <datalist id="intake-part-options">
                    {(partsQuery.data?.items ?? []).map((part) => (
                      <option key={part.id} value={part.partNumber}>
                        {part.name}
                      </option>
                    ))}
                  </datalist>
                  {fieldErrors.partId ? (
                    <p className="cp-impact-error-text" role="alert">
                      {fieldErrors.partId}
                    </p>
                  ) : null}
                </div>

                <div className="cp-impact-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-owner" className="cp-impact-label">
                      Change owner
                    </label>
                    <FieldInfo
                      label="Change owner"
                      description="Person accountable for this change. Search by name to select a Jira user (auto-filled from the Jira assignee when available)."
                    />
                  </span>
                  <UserPicker
                    id="intake-owner"
                    className={
                      fieldErrors.ownerId
                        ? 'cp-impact-input cp-impact-input--error cp-user-picker-input'
                        : 'cp-impact-input cp-user-picker-input'
                    }
                    value={draft.ownerId}
                    displayValue={userNames[draft.ownerId]}
                    placeholder="Search Jira users…"
                    disabled={createMutation.isPending}
                    searchUsers={client.searchUsers}
                    onChange={(accountId) => updateDraft('ownerId', accountId)}
                  />
                  {fieldErrors.ownerId ? (
                    <p className="cp-impact-error-text" role="alert">
                      {fieldErrors.ownerId}
                    </p>
                  ) : null}
                </div>

                <div className="cp-impact-field">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-date" className="cp-impact-label">
                      Implementation date (optional)
                    </label>
                    <FieldInfo
                      label="Implementation date"
                      description="Target effective date in YYYY-MM-DD. Optional during intake, but required before issuing a CCB packet."
                    />
                  </span>
                  <input
                    id="intake-date"
                    type="date"
                    className={
                      fieldErrors.implementationDate
                        ? 'cp-impact-input cp-impact-input--error'
                        : 'cp-impact-input'
                    }
                    value={draft.implementationDate}
                    disabled={createMutation.isPending}
                    onChange={(event) => updateDraft('implementationDate', event.target.value)}
                  />
                  {showPastDateWarning ? (
                    <p className="cp-impact-warning-text" role="status">
                      Retrospective date: this implementation date is in the past.
                    </p>
                  ) : null}
                  {fieldErrors.implementationDate ? (
                    <p className="cp-impact-error-text" role="alert">
                      {fieldErrors.implementationDate}
                    </p>
                  ) : null}
                </div>

                <div className="cp-impact-field cp-impact-field--full">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-reason" className="cp-impact-label">
                      Reason for change
                    </label>
                    <FieldInfo
                      label="Reason for change"
                      description="Why this change is needed (e.g. fix latency spike, resolve fatigue failure). Recorded in the CCB packet and audit trail."
                    />
                  </span>
                  <input
                    id="intake-reason"
                    type="text"
                    className={
                      fieldErrors.reason
                        ? 'cp-impact-input cp-impact-input--error'
                        : 'cp-impact-input'
                    }
                    value={draft.reason}
                    disabled={createMutation.isPending}
                    onChange={(event) => updateDraft('reason', event.target.value)}
                  />
                  {fieldErrors.reason ? (
                    <p className="cp-impact-error-text" role="alert">
                      {fieldErrors.reason}
                    </p>
                  ) : null}
                </div>

                <div className="cp-impact-field cp-impact-field--full">
                  <span className="cp-field-label-wrap">
                    <label htmlFor="intake-description" className="cp-impact-label">
                      Description
                    </label>
                    <FieldInfo
                      label="Description"
                      description="Additional technical context, scope notes, or testing considerations for reviewers."
                    />
                  </span>
                  <textarea
                    id="intake-description"
                    rows={3}
                    className="cp-impact-textarea"
                    value={draft.description}
                    disabled={createMutation.isPending}
                    onChange={(event) => updateDraft('description', event.target.value)}
                  />
                </div>
              </div>

              <div className="cp-impact-form-actions">
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost"
                  onClick={() => setIsIntakeOpen(false)}
                  disabled={createMutation.isPending}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cp-btn cp-btn-primary"
                  disabled={createMutation.isPending || isOffline}
                >
                  {createMutation.isPending ? 'Creating…' : 'Save change'}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {changesQuery.isPending ? (
          <section
            className="cp-impact-skeleton"
            aria-label="Loading impact workspace"
            aria-busy="true"
          >
            <div className="cp-impact-stat-strip">
              <div className="cp-impact-skeleton-block" />
              <div className="cp-impact-skeleton-block" />
              <div className="cp-impact-skeleton-block" />
            </div>
            <div className="cp-impact-skeleton-block" />
            <div className="cp-impact-skeleton-block" />
          </section>
        ) : null}

        {changesQuery.isError ? (
          <div className="cp-impact-banner cp-impact-banner--error" role="alert">
            <div className="cp-impact-banner-body">
              <p className="cp-impact-banner-title">Unable to load changes</p>
              <p className="cp-impact-banner-text">
                {formatDisplayError(
                  changesQuery.error,
                  'An unexpected error occurred while loading the impact workspace.',
                )}
              </p>
            </div>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => changesQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : null}

        {!changesQuery.isPending && !changesQuery.isError && !isIntakeOpen ? (
          <>
            <section className="cp-impact-stat-strip" aria-label="Workspace summary">
              <article className="cp-impact-stat">
                <div className="cp-impact-card-header">
                  <h2 className="cp-impact-card-label">Total ECOs</h2>
                  <span className="cp-impact-stat-icon" aria-hidden="true">
                    <SemanticIcon name="impact" size="sm" />
                  </span>
                </div>
                <p className="cp-impact-card-value cp-mono">{summary.totalCount}</p>
                <p className="cp-impact-card-meta">Engineering change orders in scope</p>
              </article>

              <article className="cp-impact-stat">
                <div className="cp-impact-card-header">
                  <h2 className="cp-impact-card-label">Average coverage</h2>
                  <span className="cp-impact-stat-icon" aria-hidden="true">
                    <SemanticIcon name="coverage" size="sm" />
                  </span>
                </div>
                <p className="cp-impact-card-value cp-mono">
                  {summary.avgCoverage === null ? '—' : `${summary.avgCoverage}%`}
                </p>
                <div className="cp-impact-card-meter" aria-hidden="true">
                  <div
                    className="cp-impact-card-meter-fill"
                    style={{ width: `${summary.avgCoverage ?? 0}%` }}
                  />
                </div>
                <p className="cp-impact-card-meta">
                  {summary.avgCoverage === null
                    ? 'No coverage scans completed yet'
                    : `Mean coverage across ${summary.scannedCount} scanned ECOs`}
                </p>
              </article>

              <article className="cp-impact-stat">
                <div className="cp-impact-card-header">
                  <h2 className="cp-impact-card-label">Open gaps</h2>
                  <span className="cp-impact-stat-icon" aria-hidden="true">
                    <SemanticIcon name="gap" size="sm" />
                  </span>
                </div>
                <p className="cp-impact-card-value cp-mono">{summary.openGapsCount}</p>
                <p className="cp-impact-card-meta">
                  {summary.openGapsCount > 0
                    ? 'ECOs with incomplete or stale coverage'
                    : 'All scanned ECOs have complete coverage'}
                </p>
              </article>
            </section>

            <DataTableToolbar
              searchValue={searchInput}
              onSearchChange={setSearchInput}
              searchPlaceholder="Search by key, title, or part…"
              searchLabel="Search changes"
              filterOptions={STATUS_FILTER_OPTIONS}
              activeFilter={statusFilter ?? ''}
              onFilterChange={(val) => updateUrlParam('status', val)}
              filterLabel="Status filter"
              resultCountText={`${total} ${total === 1 ? 'change' : 'changes'}`}
              extraControls={
                <div className="cp-impact-filters">
                  <label htmlFor={riskFilterId} className="cp-sr-only">
                    Risk filter
                  </label>
                  <Select
                    id={riskFilterId}
                    inline
                    value={riskFilter ?? ''}
                    options={RISK_FILTER_OPTIONS}
                    ariaLabel="Risk filter"
                    onChange={(nextValue) => updateUrlParam('risk', nextValue)}
                  />
                </div>
              }
            />

            {items.length === 0 ? (
              hasActiveFilters ? (
                <EmptyState
                  illustrationSrc={emptyWorkbenchUrl}
                  illustrationAlt="Clean workbench with a single unlinked tag, indicating no matching changes"
                  headline="No matching changes"
                  body="No engineering changes match your current search or filter criteria."
                  action={
                    <button
                      type="button"
                      className="cp-btn cp-btn-secondary"
                      onClick={clearFilters}
                    >
                      Clear filters
                    </button>
                  }
                />
              ) : (
                <EmptyState
                  illustrationSrc={emptyWorkbenchUrl}
                  illustrationAlt="Clean workbench with a single unlinked tag, indicating no engineering changes are in scope yet"
                  headline="No engineering changes in scope"
                  body="Create a change issue in a configured Jira project to start tracing impacted artifacts and coverage."
                  action={
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      onClick={() => setIsIntakeOpen(true)}
                    >
                      Create change
                    </button>
                  }
                />
              )
            ) : (
              <>
                <div
                  className={
                    changesQuery.isPlaceholderData
                      ? 'cp-impact-table-wrap cp-impact-table-wrap--fetching'
                      : 'cp-impact-table-wrap'
                  }
                >
                  <table
                    className="cp-impact-table"
                    role="grid"
                    aria-label="Engineering changes"
                    aria-rowcount={total > 0 ? total + 1 : undefined}
                  >
                    <thead>
                      <tr>
                        <th scope="col">Key</th>
                        <th scope="col">Title</th>
                        <th scope="col">Type</th>
                        <th scope="col">Owner</th>
                        <th scope="col">Implementation date</th>
                        <th scope="col">Risk</th>
                        <th scope="col">Coverage</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((change, index) => {
                        const isSelected = selectedChangeKey === change.jiraIssueKey;
                        // Roving tabindex: exactly one row is tabbable — the selected row, or the
                        // first row while no selection exists (NFR-031 arrow-key row navigation).
                        const isTabbable = isSelected || (!selectionPresent && index === 0);
                        return (
                          <tr
                            key={change.id}
                            ref={(node) => {
                              rowRefs.current[index] = node;
                            }}
                            aria-selected={isSelected}
                            tabIndex={isTabbable ? 0 : -1}
                            onKeyDown={(event) => handleRowKeyDown(event, index)}
                            onClick={() => setSelectedChangeKey(change.jiraIssueKey)}
                          >
                            <th scope="row">
                              <Link
                                to={`/changes/${encodeURIComponent(change.jiraIssueKey)}`}
                                className="cp-impact-key-link"
                                onClick={(event) => event.stopPropagation()}
                              >
                                {change.jiraIssueKey}
                              </Link>
                            </th>
                            <td className="cp-impact-title-cell" title={change.title}>
                              {change.title}
                            </td>
                            <td>{formatLabel(change.changeType)}</td>
                            <td>{userNames[change.ownerId] ?? change.ownerId}</td>
                            <td>{change.implementationDate ?? 'Not set'}</td>
                            <td>
                              <StatusBadge
                                status={RISK_BADGE_VARIANT[change.riskLevel]}
                                showIcon={false}
                                label={formatLabel(change.riskLevel)}
                              />
                            </td>
                            <td>
                              <div className="cp-impact-coverage-cell">
                                <StatusBadge
                                  status={mapCoverageStatusToBadge(
                                    change.status === 'approved' &&
                                      change.coveragePercent === 100 &&
                                      change.coverageStatus === 'incomplete'
                                      ? 'complete'
                                      : change.coverageStatus,
                                  )}
                                  label={
                                    typeof change.coveragePercent === 'number'
                                      ? `${change.coveragePercent}%`
                                      : formatLabel(change.coverageStatus)
                                  }
                                />
                              </div>
                            </td>
                            <td>
                              <StatusBadge
                                status={STATUS_BADGE_VARIANT[change.status]}
                                icon={STATUS_BADGE_ICON[change.status]}
                                label={formatLabel(change.status)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {total > PAGE_SIZE ? (
                  <div className="cp-impact-pagination" role="navigation" aria-label="Pagination">
                    <span>
                      Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
                    </span>
                    <div className="cp-impact-action-group">
                      <button
                        type="button"
                        className="cp-btn cp-btn-secondary"
                        disabled={offset === 0}
                        onClick={() =>
                          updateUrlParam('offset', String(Math.max(0, offset - PAGE_SIZE)))
                        }
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        className="cp-btn cp-btn-secondary"
                        disabled={offset + PAGE_SIZE >= total}
                        onClick={() => updateUrlParam('offset', String(offset + PAGE_SIZE))}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                ) : null}
                {selectionPresent && selectedChangeKey ? (
                  <div
                    className="cp-impact-floating-bar"
                    role="region"
                    aria-label="Selected change actions"
                  >
                    {deleteTarget && deleteTarget.jiraIssueKey === selectedChangeKey ? (
                      <>
                        <span className="cp-impact-floating-label">
                          Delete draft <span className="cp-mono">{deleteTarget.jiraIssueKey}</span>?
                        </span>
                        <button
                          type="button"
                          className="cp-btn cp-btn-destructive"
                          disabled={isOffline || deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate(deleteTarget.id)}
                        >
                          {deleteMutation.isPending ? 'Deleting…' : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          className="cp-btn cp-btn-ghost"
                          disabled={deleteMutation.isPending}
                          onClick={() => setDeleteTarget(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="cp-impact-floating-label">
                          <span className="cp-mono">{selectedChangeKey}</span> selected
                        </span>
                        <button
                          type="button"
                          className="cp-btn cp-btn-primary"
                          onClick={() => {
                            navigate(`/changes/${encodeURIComponent(selectedChangeKey)}`);
                          }}
                        >
                          Open change
                        </button>
                        {selectedChange?.status === 'draft' && client.deleteChange ? (
                          <button
                            type="button"
                            className="cp-btn cp-btn-destructive"
                            disabled={isOffline || deleteMutation.isPending}
                            onClick={() => setDeleteTarget(selectedChange)}
                          >
                            Delete draft
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="cp-btn cp-btn-ghost"
                          onClick={() => {
                            setDeleteTarget(null);
                            setSelectedChangeKey(null);
                          }}
                        >
                          Clear
                        </button>
                      </>
                    )}
                  </div>
                ) : null}
              </>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
