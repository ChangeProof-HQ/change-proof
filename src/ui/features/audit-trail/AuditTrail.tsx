import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import { AppShell } from '../../components/AppShell';
import { PHASE_2_NAV_ITEMS } from '../../components/app-shell-nav';
import { DataTableToolbar } from '../../components/DataTableToolbar';
import { EmptyState } from '../../components/EmptyState';
import { StatusBadge } from '../../components/StatusBadge';
import { Toast } from '../../components/Toast';
import { createBridgeAuditTrailClient, type AuditTrailApiClient } from '../../api/client';
import { auditEventsQueryKey, resolveUsersQueryKey } from '../../api/queries';
import { AuditActionSchema, type AuditAction, type AuditEventView } from '../../api/schemas';
import { formatDateTime, formatLabel } from '../../lib/format';
import './AuditTrail.css';

export interface AuditTrailProps {
  apiClient?: AuditTrailApiClient;
}

/**
 * Human labels for every action the audit API accepts. Typing the map as a Record over the
 * schema union makes a new action a compile error until it is labelled, so the dropdown is
 * always built from `AuditActionSchema.options` and cannot drift from the event vocabulary
 * (FEAT-005, 05-audit-trail.md).
 */
const ACTION_FILTER_LABELS: Record<AuditAction, string> = {
  change_created: 'Change created',
  change_updated: 'Change updated',
  scan_started: 'Scan started',
  scan_completed: 'Scan completed',
  scan_failed: 'Scan failed',
  disposition_set: 'Disposition set',
  gap_resolved: 'Gap resolved',
  gap_accepted: 'Gap accepted',
  packet_generated: 'Packet generated',
  packet_issued: 'Packet issued',
  approval_recorded: 'Approval recorded',
  config_changed: 'Config changed',
  export_generated: 'Export generated',
  permission_denied: 'Permission denied',
  model_fallback: 'Model fallback',
  evaluation_run: 'Evaluation run',
  evaluation_scores_ingested: 'Evaluation scores ingested',
  access_status_changed: 'Access status changed',
};

const ACTION_FILTER_OPTIONS = [
  { value: '', label: 'All actions' },
  ...AuditActionSchema.options.map((action) => ({
    value: action,
    label: ACTION_FILTER_LABELS[action],
  })),
];

/**
 * Returns the currently focusable elements inside `root`, in DOM order. Used by the
 * event-detail drawer to move initial focus and cycle Tab inside the dialog (NFR-031).
 */
function getDrawerFocusables(root: HTMLElement | null): HTMLElement[] {
  if (!root) {
    return [];
  }
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('aria-hidden'));
}

function triggerCsvDownload(csv: string, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

function tryParseJsonObject(value: string | null | undefined): Record<string, unknown> | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function isSimpleValue(value: string | null | undefined): value is string {
  if (!value) {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 && !trimmed.startsWith('{') && !trimmed.startsWith('[');
}

function formatAuditSummary(evt: AuditEventView): string {
  if (evt.redacted) {
    return 'Restricted details redacted';
  }

  const afterObj = tryParseJsonObject(evt.afterValue);
  const beforeObj = tryParseJsonObject(evt.beforeValue);

  if (evt.action === 'approval_recorded') {
    const decision = typeof afterObj?.decision === 'string' ? afterObj.decision : null;
    const role = typeof afterObj?.role === 'string' ? afterObj.role : null;
    const decisionLabel =
      decision === 'rejected' ? 'Changes requested' : decision ? formatLabel(decision) : null;
    if (decisionLabel && role) {
      return `${decisionLabel} as ${formatLabel(role)}`;
    }
    if (decisionLabel) {
      return decisionLabel;
    }
  }

  if (evt.action === 'packet_generated' || evt.action === 'packet_issued') {
    const version = afterObj?.version ?? afterObj?.packetVersion;
    if (typeof version === 'number' || typeof version === 'string') {
      const verb = evt.action === 'packet_issued' ? 'issued' : 'generated';
      return `Packet v${version} ${verb}`;
    }
  }

  if (evt.action === 'disposition_set') {
    const beforeDisp =
      typeof beforeObj?.disposition === 'string'
        ? beforeObj.disposition
        : isSimpleValue(evt.beforeValue)
          ? evt.beforeValue
          : null;
    const afterDisp =
      typeof afterObj?.disposition === 'string'
        ? afterObj.disposition
        : isSimpleValue(evt.afterValue)
          ? evt.afterValue
          : null;
    if (beforeDisp && afterDisp) {
      return `${formatLabel(beforeDisp)} \u2192 ${formatLabel(afterDisp)}`;
    }
    if (afterDisp) {
      return formatLabel(afterDisp);
    }
  }

  if (isSimpleValue(evt.beforeValue) && isSimpleValue(evt.afterValue)) {
    return `${formatLabel(evt.beforeValue)} \u2192 ${formatLabel(evt.afterValue)}`;
  }

  if (evt.reason?.trim()) {
    return evt.reason.trim();
  }

  if (isSimpleValue(evt.afterValue)) {
    return formatLabel(evt.afterValue);
  }

  if (afterObj) {
    const status = afterObj.status ?? afterObj.decision ?? afterObj.state;
    if (typeof status === 'string' && status.trim()) {
      return formatLabel(status);
    }
    const coverage = afterObj.coveragePercent ?? afterObj.coverage_percent;
    if (typeof coverage === 'number') {
      return `${coverage}% coverage`;
    }
  }

  return '—';
}

function formatTargetRef(targetId: string): string {
  const trimmed = targetId.trim();
  // Shorten long UUID-style identifiers in the overview table; full ID stays in Inspect.
  if (trimmed.length > 18 && trimmed.includes('-')) {
    return `${trimmed.slice(0, 8)}…`;
  }
  return trimmed;
}

function getActionTone(evt: AuditEventView): 'success' | 'danger' | 'warning' | 'info' | 'neutral' {
  const { action } = evt;
  if (action === 'approval_recorded') {
    if (evt.redacted) {
      return 'neutral';
    }
    const afterObj = tryParseJsonObject(evt.afterValue);
    const decision =
      typeof afterObj?.decision === 'string'
        ? afterObj.decision
        : isSimpleValue(evt.afterValue)
          ? evt.afterValue
          : null;
    if (decision === 'rejected') {
      return 'danger';
    }
    if (decision === 'abstained') {
      return 'neutral';
    }
    return 'success';
  }
  if (action === 'gap_resolved' || action === 'packet_issued' || action === 'scan_completed') {
    return 'success';
  }
  if (action === 'scan_failed' || action === 'permission_denied') {
    return 'danger';
  }
  if (action === 'access_status_changed') {
    return 'warning';
  }
  if (action === 'packet_generated' || action === 'disposition_set' || action === 'gap_accepted') {
    return 'info';
  }
  return 'neutral';
}

function formatDetailValue(value: string | null | undefined): { isJson: boolean; text: string } {
  if (!value) {
    return { isJson: false, text: '—' };
  }
  const parsed = tryParseJsonObject(value);
  if (parsed) {
    return { isJson: true, text: JSON.stringify(parsed, null, 2) };
  }
  return { isJson: false, text: value };
}

const AUDIT_PAGE_SIZE = 25;

/**
 * Audit Trail screen (/audit, FEAT-005, 05-audit-trail.md, NFR-031, NFR-033, NFR-034).
 */
export function AuditTrail({ apiClient }: AuditTrailProps) {
  const client = useMemo(() => apiClient ?? createBridgeAuditTrailClient(), [apiClient]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedEvent, setSelectedEvent] = useState<AuditEventView | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  // The row "Inspect" button that opened the drawer keeps a live reference so focus
  // returns to it when the drawer closes (Discipline 3, NFR-031).
  const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const drawerPanelRef = useRef<HTMLElement | null>(null);

  const changeId = searchParams.get('changeId') ?? '';
  const searchTerm = searchParams.get('search') ?? '';
  const rawAction = searchParams.get('action') ?? '';
  const parsedAction = AuditActionSchema.safeParse(rawAction);
  const activeAction: AuditAction | undefined = parsedAction.success
    ? parsedAction.data
    : undefined;
  const rawPage = Number(searchParams.get('page') ?? '1');
  const currentPage = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const offset = (currentPage - 1) * AUDIT_PAGE_SIZE;

  const hasFilters = Boolean(changeId.trim() || searchTerm.trim() || activeAction);

  function updateFilterParam(key: string, value: string): void {
    const next = new URLSearchParams(searchParams);
    if (value.trim()) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    next.delete('page');
    setSearchParams(next, { replace: true });
  }

  function clearFilters(): void {
    setSearchParams(new URLSearchParams(), { replace: true });
  }

  function goToPage(nextPage: number): void {
    const next = new URLSearchParams(searchParams);
    if (nextPage <= 1) {
      next.delete('page');
    } else {
      next.set('page', String(nextPage));
    }
    setSearchParams(next, { replace: true });
  }

  // Dialog focus contract: on open, initial focus moves to the drawer's first focusable
  // control; on close, focus returns to the row action that opened it (NFR-031).
  useEffect(() => {
    if (!selectedEvent) {
      return;
    }
    const first = getDrawerFocusables(drawerPanelRef.current)[0];
    if (first) {
      first.focus();
    } else {
      drawerPanelRef.current?.focus();
    }
    return () => {
      const trigger = drawerTriggerRef.current;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
    };
  }, [selectedEvent]);

  /** Escape closes the drawer; Tab and Shift+Tab cycle inside the dialog. */
  function handleDrawerKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setSelectedEvent(null);
      return;
    }
    if (event.key !== 'Tab') {
      return;
    }
    const focusables = getDrawerFocusables(drawerPanelRef.current);
    if (focusables.length === 0) {
      return;
    }
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !drawerPanelRef.current?.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !drawerPanelRef.current?.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  /** Records the row action that opened the drawer so focus can be restored on close. */
  function openEventDetail(event: ReactMouseEvent<HTMLButtonElement>, evt: AuditEventView): void {
    drawerTriggerRef.current = event.currentTarget;
    setSelectedEvent(evt);
  }

  const eventsQuery = useQuery({
    queryKey: [...auditEventsQueryKey(changeId, searchTerm, activeAction), currentPage],
    queryFn: () =>
      client.listAuditEvents({
        ...(changeId.trim() ? { changeId: changeId.trim() } : {}),
        ...(searchTerm.trim() ? { search: searchTerm.trim() } : {}),
        ...(activeAction ? { action: activeAction } : {}),
        limit: AUDIT_PAGE_SIZE,
        offset,
      }),
    placeholderData: keepPreviousData,
  });

  const eventsData = eventsQuery.data;
  const events = eventsData?.items ?? [];
  const totalEvents = eventsData?.total ?? events.length;
  const totalPages = Math.max(1, Math.ceil(totalEvents / AUDIT_PAGE_SIZE));
  const startItem = events.length === 0 ? 0 : offset + 1;
  const endItem = offset + events.length;

  const actorIds = useMemo(() => {
    const ids = new Set<string>();
    for (const evt of eventsData?.items ?? []) {
      ids.add(evt.actorId);
    }
    return Array.from(ids).sort();
  }, [eventsData]);

  const usersQuery = useQuery<Record<string, string>>({
    queryKey: resolveUsersQueryKey(actorIds),
    queryFn: () => (client.resolveUsers ? client.resolveUsers(actorIds) : Promise.resolve({})),
    enabled: actorIds.length > 0 && Boolean(client.resolveUsers),
  });

  const userNames = usersQuery.data ?? {};
  const resolveActor = (actorId: string) =>
    userNames[actorId] ?? (actorId === 'system' ? 'System' : actorId);

  const exportMutation = useMutation({
    mutationFn: () =>
      client.exportAuditCsv({
        ...(changeId.trim() ? { changeId: changeId.trim() } : {}),
        ...(searchTerm.trim() ? { search: searchTerm.trim() } : {}),
        ...(activeAction ? { action: activeAction } : {}),
      }),
    onSuccess: (result) => {
      setExportError(null);
      triggerCsvDownload(result.csv, result.filename);
      setExportSuccess(`Exported ${result.rowCount} audit event(s) to ${result.filename}.`);
    },
    onError: (err) => {
      setExportSuccess(null);
      setExportError(err instanceof Error ? err.message : 'Failed to export audit trail.');
    },
  });

  return (
    <AppShell
      title="Audit Trail"
      context={
        changeId.trim()
          ? `Filtered by change ${changeId.trim()}`
          : 'Append-only record of approvals and privileged actions'
      }
      navItems={PHASE_2_NAV_ITEMS}
    >
      <div className="cp-audit">
        <Toast
          message={exportError}
          variant="error"
          action={{ label: 'Retry', onClick: () => exportMutation.mutate() }}
          onDismiss={() => setExportError(null)}
        />

        <Toast message={exportSuccess} variant="info" onDismiss={() => setExportSuccess(null)} />

        <section className="cp-audit-table-panel" aria-label="Audit events">
          <DataTableToolbar
            searchValue={searchTerm}
            onSearchChange={(val) => updateFilterParam('search', val)}
            searchPlaceholder="Search actor, target, or correlation ID…"
            searchLabel="Search audit events"
            filterOptions={ACTION_FILTER_OPTIONS}
            activeFilter={activeAction ?? ''}
            onFilterChange={(val) => updateFilterParam('action', val)}
            filterLabel="Filter by action"
            onExport={() => exportMutation.mutate()}
            exportLabel={exportMutation.isPending ? 'Exporting CSV…' : 'Export CSV'}
            exportDisabled={exportMutation.isPending}
            resultCountText={`${eventsData?.total ?? events.length} event(s)`}
            extraControls={
              <>
                <input
                  type="text"
                  className="cp-audit-change-filter"
                  aria-label="Filter by change"
                  placeholder="Change key (e.g. ECO-104)"
                  value={changeId}
                  onChange={(event) => updateFilterParam('changeId', event.target.value)}
                />
                {hasFilters ? (
                  <button type="button" className="cp-btn cp-btn-ghost" onClick={clearFilters}>
                    Clear filters
                  </button>
                ) : null}
              </>
            }
          />

          {exportMutation.isPending ? (
            <div className="cp-audit-export-status" role="status" aria-live="polite">
              <span className="cp-audit-spinner" aria-hidden="true" />
              <span>Generating CSV export…</span>
            </div>
          ) : null}

          {eventsQuery.isLoading ? (
            <div
              className="cp-audit-skeleton-stack"
              role="status"
              aria-label="Loading audit events"
            >
              <div className="cp-audit-skeleton" />
              <div className="cp-audit-skeleton" />
              <div className="cp-audit-skeleton" />
            </div>
          ) : eventsQuery.isError ? (
            <div className="cp-audit-banner" role="alert">
              <p className="cp-audit-banner-text">
                {eventsQuery.error instanceof Error
                  ? eventsQuery.error.message
                  : 'Unable to load audit events.'}
              </p>
              <button
                type="button"
                className="cp-btn cp-btn-secondary"
                onClick={() => void eventsQuery.refetch()}
              >
                Retry
              </button>
            </div>
          ) : events.length === 0 ? (
            <EmptyState
              illustrationSrc={emptyWorkbenchUrl}
              illustrationAlt="Empty audit trail"
              headline={hasFilters ? 'No matching audit events' : 'No audit events recorded yet'}
              body={
                hasFilters
                  ? 'Clear active filters to view all recorded events.'
                  : 'Approvals, packet issuances, and privileged actions will appear here.'
              }
              action={
                hasFilters ? (
                  <button type="button" className="cp-btn cp-btn-primary" onClick={clearFilters}>
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="cp-audit-table-wrap">
                <table className="cp-audit-table">
                  <caption className="cp-sr-only">
                    Audit events with actor, action, target, timestamp, and correlation ID
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Occurred</th>
                      <th scope="col">Actor</th>
                      <th scope="col">Action</th>
                      <th scope="col">Summary</th>
                      <th scope="col">Target</th>
                      <th scope="col">Change</th>
                      <th scope="col">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((evt) => {
                      const actorName = resolveActor(evt.actorId);
                      const actionTone = getActionTone(evt);
                      return (
                        <tr key={evt.id}>
                          <th scope="row" className="cp-audit-row-header">
                            {formatDateTime(evt.occurredAt)}
                          </th>
                          <td>
                            <span className="cp-audit-actor">
                              <span className="cp-audit-avatar" aria-hidden="true">
                                {getInitials(actorName)}
                              </span>
                              <span className="cp-audit-actor-name">{actorName}</span>
                            </span>
                          </td>
                          <td>
                            <span
                              className={`cp-audit-action-pill cp-audit-action-pill--${actionTone}`}
                            >
                              {formatLabel(evt.action)}
                            </span>
                          </td>
                          <td className="cp-audit-summary-cell">{formatAuditSummary(evt)}</td>
                          <td>
                            <span className="cp-audit-target">
                              <span className="cp-audit-target-type">
                                {formatLabel(evt.targetType)}
                              </span>
                              <span className="cp-audit-mono" title={evt.targetId}>
                                {formatTargetRef(evt.targetId)}
                              </span>
                            </span>
                          </td>
                          <td>
                            {evt.changeId ? (
                              <Link
                                className="cp-audit-change-link"
                                to={`/changes/${encodeURIComponent(evt.changeId)}/packet`}
                              >
                                {evt.changeId}
                              </Link>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="cp-btn cp-btn-ghost"
                              onClick={(event) => openEventDetail(event, evt)}
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {totalEvents > AUDIT_PAGE_SIZE || currentPage > 1 ? (
                <nav className="cp-audit-pagination" aria-label="Audit trail pagination">
                  <span className="cp-audit-pagination-info">
                    Showing {startItem}–{endItem} of {totalEvents}
                  </span>
                  <div className="cp-audit-pagination-actions">
                    <button
                      type="button"
                      className="cp-btn cp-btn-secondary"
                      disabled={currentPage <= 1}
                      onClick={() => goToPage(currentPage - 1)}
                    >
                      Previous
                    </button>
                    <span className="cp-audit-pagination-page">
                      Page {currentPage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      className="cp-btn cp-btn-secondary"
                      disabled={currentPage >= totalPages}
                      onClick={() => goToPage(currentPage + 1)}
                    >
                      Next
                    </button>
                  </div>
                </nav>
              ) : null}
            </>
          )}
        </section>

        {selectedEvent ? (
          <div className="cp-audit-drawer-overlay">
            <div
              className="cp-audit-drawer-backdrop"
              aria-hidden="true"
              onClick={() => setSelectedEvent(null)}
            />
            <aside
              ref={drawerPanelRef}
              className="cp-audit-drawer-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Audit event detail"
              tabIndex={-1}
              onKeyDown={handleDrawerKeyDown}
            >
              <div className="cp-audit-drawer-header">
                <h2 className="cp-audit-drawer-title">Event detail</h2>
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost"
                  onClick={() => setSelectedEvent(null)}
                >
                  Close
                </button>
              </div>

              {selectedEvent.redacted ? (
                <div className="cp-audit-banner" role="status">
                  <div className="cp-audit-redaction">
                    <StatusBadge status="restricted" label="Redacted" />
                    <p className="cp-audit-banner-text">
                      Details redacted: you do not have access to this artifact.
                    </p>
                  </div>
                </div>
              ) : null}

              <dl className="cp-audit-detail-list">
                <div className="cp-audit-detail-item">
                  <dt>Summary</dt>
                  <dd>{formatAuditSummary(selectedEvent)}</dd>
                </div>
                <div className="cp-audit-detail-item">
                  <dt>Action</dt>
                  <dd>
                    <span
                      className={`cp-audit-action-pill cp-audit-action-pill--${getActionTone(selectedEvent)}`}
                    >
                      {formatLabel(selectedEvent.action)}
                    </span>
                  </dd>
                </div>
                <div className="cp-audit-detail-item">
                  <dt>Actor</dt>
                  <dd>{resolveActor(selectedEvent.actorId)}</dd>
                </div>
                <div className="cp-audit-detail-item">
                  <dt>Target</dt>
                  <dd className="cp-audit-target">
                    <span className="cp-audit-target-type">
                      {formatLabel(selectedEvent.targetType)}
                    </span>
                    <span className="cp-audit-mono">{selectedEvent.targetId}</span>
                  </dd>
                </div>
                <div className="cp-audit-detail-item">
                  <dt>Occurred at</dt>
                  <dd>{formatDateTime(selectedEvent.occurredAt)}</dd>
                </div>
                <div className="cp-audit-detail-item">
                  <dt>Correlation ID</dt>
                  <dd className="cp-audit-mono">{selectedEvent.correlationId}</dd>
                </div>
                {!selectedEvent.redacted ? (
                  <>
                    <div className="cp-audit-detail-item">
                      <dt>Before value</dt>
                      <dd>
                        {(() => {
                          const formatted = formatDetailValue(selectedEvent.beforeValue);
                          return formatted.isJson ? (
                            <pre className="cp-audit-json">{formatted.text}</pre>
                          ) : (
                            <span className="cp-audit-mono">{formatted.text}</span>
                          );
                        })()}
                      </dd>
                    </div>
                    <div className="cp-audit-detail-item">
                      <dt>After value</dt>
                      <dd>
                        {(() => {
                          const formatted = formatDetailValue(selectedEvent.afterValue);
                          return formatted.isJson ? (
                            <pre className="cp-audit-json">{formatted.text}</pre>
                          ) : (
                            <span className="cp-audit-mono">{formatted.text}</span>
                          );
                        })()}
                      </dd>
                    </div>
                    <div className="cp-audit-detail-item">
                      <dt>Reason</dt>
                      <dd>{selectedEvent.reason ?? '—'}</dd>
                    </div>
                  </>
                ) : null}
              </dl>

              <div className="cp-audit-drawer-actions">
                {selectedEvent.changeId ? (
                  <Link
                    to={`/changes/${encodeURIComponent(selectedEvent.changeId)}/packet`}
                    className="cp-btn cp-btn-primary"
                  >
                    Open packet
                  </Link>
                ) : null}
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost"
                  onClick={() => setSelectedEvent(null)}
                >
                  Close
                </button>
              </div>
            </aside>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
