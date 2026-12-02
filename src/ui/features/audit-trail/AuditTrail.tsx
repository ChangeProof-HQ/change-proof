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
import { createBridgeAuditTrailClient, type AuditTrailApiClient } from '../../api/client';
import { auditEventsQueryKey, resolveUsersQueryKey } from '../../api/queries';
import { AuditActionSchema, type AuditAction, type AuditEventView } from '../../api/schemas';
import { formatDateTime, formatLabel } from '../../lib/format';
import './AuditTrail.css';

export interface AuditTrailProps {
  apiClient?: AuditTrailApiClient;
}

const ACTION_FILTER_OPTIONS = [
  { value: '', label: 'All actions' },
  { value: 'approval_recorded', label: 'Approval recorded' },
  { value: 'packet_generated', label: 'Packet generated' },
  { value: 'packet_issued', label: 'Packet issued' },
  { value: 'disposition_set', label: 'Disposition set' },
  { value: 'gap_resolved', label: 'Gap resolved' },
  { value: 'gap_accepted', label: 'Gap accepted' },
  { value: 'access_status_changed', label: 'Access status changed' },
  { value: 'scan_started', label: 'Scan started' },
  { value: 'scan_completed', label: 'Scan completed' },
  { value: 'export_generated', label: 'Export generated' },
  { value: 'config_changed', label: 'Config changed' },
  { value: 'permission_denied', label: 'Permission denied' },
] as const;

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

  const hasFilters = Boolean(changeId.trim() || searchTerm.trim() || activeAction);

  function updateFilterParam(key: string, value: string): void {
    const next = new URLSearchParams(searchParams);
    if (value.trim()) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  }

  function clearFilters(): void {
    setSearchParams(new URLSearchParams(), { replace: true });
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
    queryKey: auditEventsQueryKey(changeId, searchTerm, activeAction),
    queryFn: () =>
      client.listAuditEvents({
        ...(changeId.trim() ? { changeId: changeId.trim() } : {}),
        ...(searchTerm.trim() ? { search: searchTerm.trim() } : {}),
        ...(activeAction ? { action: activeAction } : {}),
        limit: 100,
        offset: 0,
      }),
    placeholderData: keepPreviousData,
  });

  const eventsData = eventsQuery.data;
  const events = eventsData?.items ?? [];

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
  const resolveActor = (actorId: string) => userNames[actorId] ?? actorId;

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
        {exportError ? (
          <div className="cp-audit-banner" role="alert">
            <p className="cp-audit-banner-text">{exportError}</p>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => exportMutation.mutate()}
            >
              Retry
            </button>
          </div>
        ) : null}

        {exportSuccess ? (
          <div className="cp-audit-banner cp-audit-banner--info" role="status" aria-live="polite">
            <p className="cp-audit-banner-text">{exportSuccess}</p>
          </div>
        ) : null}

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
                    <th scope="col">Target</th>
                    <th scope="col">Change</th>
                    <th scope="col">Correlation ID</th>
                    <th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((evt) => (
                    <tr key={evt.id}>
                      <th scope="row" className="cp-audit-row-header">
                        {formatDateTime(evt.occurredAt)}
                      </th>
                      <td>{resolveActor(evt.actorId)}</td>
                      <td>{formatLabel(evt.action)}</td>
                      <td>
                        <span>{formatLabel(evt.targetType)}</span> ·{' '}
                        <span className="cp-audit-mono">{evt.targetId}</span>
                      </td>
                      <td>
                        {evt.changeId ? (
                          <Link to={`/changes/${encodeURIComponent(evt.changeId)}/packet`}>
                            {evt.changeId}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="cp-audit-mono">{evt.correlationId}</td>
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
                  ))}
                </tbody>
              </table>
            </div>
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
                  <dt>Action</dt>
                  <dd>{formatLabel(selectedEvent.action)}</dd>
                </div>
                <div className="cp-audit-detail-item">
                  <dt>Actor</dt>
                  <dd>{resolveActor(selectedEvent.actorId)}</dd>
                </div>
                <div className="cp-audit-detail-item">
                  <dt>Target</dt>
                  <dd>
                    {formatLabel(selectedEvent.targetType)} · {selectedEvent.targetId}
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
                      <dd className="cp-audit-mono">{selectedEvent.beforeValue ?? '—'}</dd>
                    </div>
                    <div className="cp-audit-detail-item">
                      <dt>After value</dt>
                      <dd className="cp-audit-mono">{selectedEvent.afterValue ?? '—'}</dd>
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
