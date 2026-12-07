import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import { AppShell } from '../../components/AppShell';
import { FULL_NAV_ITEMS } from '../../components/app-shell-nav';
import { DataTableToolbar } from '../../components/DataTableToolbar';
import { EmptyState } from '../../components/EmptyState';
import { SemanticIcon } from '../../components/icons';
import { Select } from '../../components/Select';
import { StatusBadge } from '../../components/StatusBadge';
import { Toast } from '../../components/Toast';
import { useAppContext } from '../../hooks/useAppContext';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import {
  registryPartsQueryKey,
  registrySuppliersQueryKey,
  registryWatchlistQueryKey,
  resolveUsersQueryKey,
} from '../../api/queries';
import {
  PartLifecycleStatusSchema,
  SupplierStatusSchema,
  type CertificationRecord,
  type PartLifecycleStatus,
  type PartRecord,
  type SupplierStatus,
  type WatchlistItem,
} from '../../api/schemas';
import { formatDisplayError, formatLabel } from '../../lib/format';
import { AddRecordModal } from './AddRecordModal';
import { CertificateDetailDrawer } from './CertificateDetailDrawer';
import { ImportCsvModal } from './ImportCsvModal';
import { LinkSupplierModal } from './LinkSupplierModal';
import { PartDetailDrawer } from './PartDetailDrawer';
import { RenewCertificateModal } from './RenewCertificateModal';
import { SupplierDetailDrawer } from './SupplierDetailDrawer';
import {
  CERTIFICATION_SCOPE_FILTER_OPTIONS,
  CERTIFICATION_STATUS_FILTER_OPTIONS,
  PART_FILTER_OPTIONS,
  REGISTRY_TABS,
  SUPPLIER_FILTER_OPTIONS,
  certificationBadgeStatus,
  certificationStatusLabel,
  certificationTypeLabel,
  downloadCsvFile,
  formatDateOnly,
  formatExpiry,
  partLifecycleBadgeStatus,
  partsToCsv,
  riskTierIcon,
  supplierStatusBadgeStatus,
  suppliersToCsv,
  watchlistTarget,
  watchlistToCsv,
  type CertificationTargetInit,
  type RegistryTab,
} from './registry-model';
import './Registry.css';

export interface RegistryProps {
  apiClient?: RegistryApiClient;
}

const PAGE_SIZE = 25;
const WATCHLIST_LIMIT = 500;

const TAB_PLURAL_NOUN: Record<RegistryTab, string> = {
  parts: 'parts',
  suppliers: 'suppliers',
  certifications: 'certificates',
};

const TAB_NOUN: Record<RegistryTab, string> = {
  parts: 'part',
  suppliers: 'supplier',
  certifications: 'certificate',
};

const TAB_EMPTY_COPY: Record<RegistryTab, { headline: string; body: string }> = {
  parts: {
    headline: 'No parts in the registry yet',
    body: 'Add the first part so changes can be linked to the records they affect.',
  },
  suppliers: {
    headline: 'No suppliers in the registry yet',
    body: 'Add a supplier, then link it to the parts it supplies.',
  },
  certifications: {
    headline: 'No certificates in the watchlist yet',
    body: 'Add or import certificates to track expiry, evidence, and coverage gaps.',
  },
};

interface RegistryToast {
  message: string;
  variant: 'success' | 'info' | 'error';
}

type CertHealth = 'valid' | 'warning' | 'error';

interface CertSummary {
  count: number;
  health: CertHealth;
  title: string;
}

function summarizeCertificates(items: WatchlistItem[]): CertSummary | null {
  const active = items.filter((item) => item.certification && item.status !== 'superseded');
  if (active.length === 0) {
    return null;
  }
  const expiredCount = active.filter(
    (item) =>
      item.status === 'expired' ||
      item.status === 'revoked' ||
      item.documentStatus === 'incorrect',
  ).length;
  const attentionCount = active.filter(
    (item) => item.status === 'expiring' || item.status === 'unverified',
  ).length;

  if (expiredCount > 0) {
    return {
      count: active.length,
      health: 'error',
      title:
        active.length === 1
          ? '1 certificate expired or flagged'
          : `${active.length} certificates (${expiredCount} expired or flagged)`,
    };
  }
  if (attentionCount > 0) {
    return {
      count: active.length,
      health: 'warning',
      title:
        active.length === 1
          ? '1 certificate expiring or unverified'
          : `${active.length} certificates (${attentionCount} expiring or unverified)`,
    };
  }
  return {
    count: active.length,
    health: 'valid',
    title: active.length === 1 ? '1 valid certificate' : `${active.length} valid certificates`,
  };
}

function renderCertificateIndicator(summary: CertSummary | null) {
  if (!summary) {
    return <span className="cp-registry-hint">None</span>;
  }
  const iconName =
    summary.health === 'valid'
      ? 'disposition'
      : summary.health === 'warning'
        ? 'warning'
        : 'cross-circle';
  return (
    <span
      className={`cp-registry-cert-indicator cp-registry-cert-indicator--${summary.health}`}
      title={summary.title}
      aria-label={summary.title}
    >
      <SemanticIcon name={iconName} size="sm" />
      {summary.count > 1 ? <span>{summary.count}</span> : null}
    </span>
  );
}

function parseTab(value: string | null): RegistryTab {
  return REGISTRY_TABS.some((tab) => tab.value === value) ? (value as RegistryTab) : 'parts';
}

function parsePage(value: string | null): number {
  const parsed = Number(value ?? '1');
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

/** Registry screen (/registry, FEAT-009, FEAT-010, 04-registry.md). */
export function Registry({ apiClient }: RegistryProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const host = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = parseTab(searchParams.get('tab'));
  const search = searchParams.get('q') ?? '';
  const rawStatus = searchParams.get('status') ?? '';
  const rawScope = searchParams.get('scope') ?? '';
  const page = parsePage(searchParams.get('page'));
  const offset = (page - 1) * PAGE_SIZE;

  const [addOpen, setAddOpen] = useState(false);
  const [addCertTarget, setAddCertTarget] = useState<CertificationTargetInit | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);
  const [selectedCertificationId, setSelectedCertificationId] = useState<string | null>(null);
  const [linkPart, setLinkPart] = useState<PartRecord | null>(null);
  const [renewTarget, setRenewTarget] = useState<CertificationRecord | null>(null);
  const [toast, setToast] = useState<RegistryToast | null>(null);
  const [exporting, setExporting] = useState(false);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const partStatus: PartLifecycleStatus | undefined = PartLifecycleStatusSchema.safeParse(rawStatus)
    .success
    ? (rawStatus as PartLifecycleStatus)
    : undefined;
  const supplierStatus: SupplierStatus | undefined = SupplierStatusSchema.safeParse(rawStatus)
    .success
    ? (rawStatus as SupplierStatus)
    : undefined;

  function notify(message: string, variant: RegistryToast['variant'] = 'success') {
    setToast({ message, variant });
  }

  function writeParams(
    updates: Record<string, string | null>,
    options: { replace?: boolean } = {},
  ) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (!value) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    setSearchParams(next, { replace: options.replace ?? false });
  }

  function changeTab(nextTab: RegistryTab) {
    const next = new URLSearchParams();
    if (nextTab !== 'parts') {
      next.set('tab', nextTab);
    }
    setSearchParams(next);
  }

  function showCertificationFilter(status: string) {
    const next = new URLSearchParams();
    next.set('tab', 'certifications');
    if (status) {
      next.set('status', status);
    }
    setSearchParams(next);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % REGISTRY_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + REGISTRY_TABS.length) % REGISTRY_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = REGISTRY_TABS.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextTab = REGISTRY_TABS[nextIndex];
    if (!nextTab) {
      return;
    }
    changeTab(nextTab.value);
    window.requestAnimationFrame(() => tabRefs.current[nextTab.value]?.focus());
  }

  const partsQuery = useQuery({
    queryKey: registryPartsQueryKey({ search, status: rawStatus, page }),
    queryFn: () =>
      client.listParts({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(partStatus ? { lifecycleStatus: partStatus } : {}),
        limit: PAGE_SIZE,
        offset,
      }),
    enabled: tab === 'parts',
    placeholderData: keepPreviousData,
  });

  const suppliersQuery = useQuery({
    queryKey: registrySuppliersQueryKey({ search, status: rawStatus, page }),
    queryFn: () =>
      client.listSuppliers({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(supplierStatus ? { status: supplierStatus } : {}),
        limit: PAGE_SIZE,
        offset,
      }),
    enabled: tab === 'suppliers',
    placeholderData: keepPreviousData,
  });

  const watchlistQuery = useQuery({
    queryKey: registryWatchlistQueryKey('all'),
    queryFn: () => client.getCertificationWatchlist({ limit: WATCHLIST_LIMIT }),
  });

  const watchlist = useMemo(() => watchlistQuery.data?.items ?? [], [watchlistQuery.data?.items]);

  const { partCertMap, supplierCertMap } = useMemo(() => {
    const byPart = new Map<string, WatchlistItem[]>();
    const bySupplier = new Map<string, WatchlistItem[]>();
    for (const item of watchlist) {
      if (!item.certification) {
        continue;
      }
      const pId = item.partId ?? item.certification.partId;
      if (pId) {
        const list = byPart.get(pId) ?? [];
        list.push(item);
        byPart.set(pId, list);
      }
      const sId = item.supplierId || item.certification.supplierId;
      if (sId) {
        const list = bySupplier.get(sId) ?? [];
        list.push(item);
        bySupplier.set(sId, list);
      }
    }
    const partSummaries = new Map<string, CertSummary | null>();
    for (const [id, list] of byPart.entries()) {
      partSummaries.set(id, summarizeCertificates(list));
    }
    const supplierSummaries = new Map<string, CertSummary | null>();
    for (const [id, list] of bySupplier.entries()) {
      supplierSummaries.set(id, summarizeCertificates(list));
    }
    return { partCertMap: partSummaries, supplierCertMap: supplierSummaries };
  }, [watchlist]);

  const certificationOrder: Record<string, number> = {
    expired: 0,
    expiring: 1,
    missing: 2,
    unverified: 3,
    revoked: 4,
    valid: 5,
    superseded: 6,
  };
  const certificationTerm = search.trim().toLowerCase();
  const certificationRows = watchlist
    .filter((item) => {
      if (rawScope) {
        if (!item.certification || item.certification.scope !== rawScope) {
          return false;
        }
      }
      if (!rawStatus) {
        return true;
      }
      if (rawStatus === 'incorrect') {
        return item.documentStatus === 'incorrect';
      }
      // FEAT-010: an incorrect certificate keeps its expiry state but never counts as Valid.
      if (rawStatus === 'valid') {
        return item.status === 'valid' && item.documentStatus === 'accepted';
      }
      return item.status === rawStatus;
    })
    .filter((item) => {
      if (!certificationTerm) {
        return true;
      }
      // FEAT-010: a Missing row has no type, scope, or expiry, so search matches only
      // the supplier name or code.
      if (item.status === 'missing') {
        const supplierHaystack = [item.supplierCode ?? '', item.supplierName ?? '']
          .join(' ')
          .toLowerCase();
        return supplierHaystack.includes(certificationTerm);
      }
      const haystack = [
        item.certification
          ? certificationTypeLabel(item.certification.certificationType)
          : 'missing',
        item.certification?.certificateNumber ?? '',
        item.certification?.scope ?? '',
        item.supplierCode ?? '',
        item.supplierName ?? '',
        item.partNumber ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(certificationTerm);
    })
    .sort((a, b) => {
      const orderDelta = (certificationOrder[a.status] ?? 9) - (certificationOrder[b.status] ?? 9);
      if (orderDelta !== 0) {
        return orderDelta;
      }
      return (a.daysUntilExpiry ?? 0) - (b.daysUntilExpiry ?? 0);
    });

  const total =
    tab === 'parts'
      ? (partsQuery.data?.total ?? 0)
      : tab === 'suppliers'
        ? (suppliersQuery.data?.total ?? 0)
        : certificationRows.length;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageRows =
    tab === 'certifications' ? certificationRows.slice(offset, offset + PAGE_SIZE) : [];
  const activeRows =
    tab === 'parts'
      ? (partsQuery.data?.items ?? [])
      : tab === 'suppliers'
        ? (suppliersQuery.data?.items ?? [])
        : pageRows;
  const activeLoading =
    tab === 'certifications'
      ? watchlistQuery.isLoading
      : tab === 'parts'
        ? partsQuery.isLoading
        : suppliersQuery.isLoading;
  const activeError =
    tab === 'certifications'
      ? watchlistQuery.error
      : tab === 'parts'
        ? partsQuery.error
        : suppliersQuery.error;
  const activeErrorVisible =
    tab === 'certifications'
      ? watchlistQuery.isError
      : tab === 'parts'
        ? partsQuery.isError
        : suppliersQuery.isError;

  useEffect(() => {
    if (total > 0 && page > totalPages) {
      const next = new URLSearchParams(searchParams);
      if (totalPages <= 1) {
        next.delete('page');
      } else {
        next.set('page', String(totalPages));
      }
      setSearchParams(next, { replace: true });
    }
  }, [page, searchParams, setSearchParams, total, totalPages]);

  const ownerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const part of partsQuery.data?.items ?? []) {
      ids.add(part.ownerId);
    }
    for (const supplier of suppliersQuery.data?.items ?? []) {
      ids.add(supplier.ownerId);
    }
    return Array.from(ids).sort();
  }, [partsQuery.data, suppliersQuery.data]);

  const usersQuery = useQuery<Record<string, string>>({
    queryKey: resolveUsersQueryKey(ownerIds),
    queryFn: () => (client.resolveUsers ? client.resolveUsers(ownerIds) : Promise.resolve({})),
    enabled: ownerIds.length > 0 && Boolean(client.resolveUsers),
  });
  const ownerNames = usersQuery.data ?? {};

  const hasFilters = Boolean(
    search.trim() ||
    (tab === 'parts'
      ? partStatus
      : tab === 'suppliers'
        ? supplierStatus
        : rawStatus || rawScope),
  );
  const resultCountText =
    tab === 'parts'
      ? `${total} part${total === 1 ? '' : 's'}`
      : tab === 'suppliers'
        ? `${total} supplier${total === 1 ? '' : 's'}`
        : `${total} certificate row${total === 1 ? '' : 's'}`;
  const filterOptions =
    tab === 'parts'
      ? PART_FILTER_OPTIONS
      : tab === 'suppliers'
        ? SUPPLIER_FILTER_OPTIONS
        : CERTIFICATION_STATUS_FILTER_OPTIONS;

  const expiringCount = watchlist.filter((item) => item.status === 'expiring').length;
  const expiredCount = watchlist.filter((item) => item.status === 'expired').length;
  const missingCount = watchlist.filter((item) => item.status === 'missing').length;
  const attentionCount = expiringCount + expiredCount + missingCount;

  useEffect(() => {
    if (!actionsMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target as Node)) {
        setActionsMenuOpen(false);
      }
    }
    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setActionsMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [actionsMenuOpen]);

  function retryActive() {
    if (tab === 'certifications') {
      void watchlistQuery.refetch();
    } else if (tab === 'parts') {
      void partsQuery.refetch();
    } else {
      void suppliersQuery.refetch();
    }
  }

  function clearFilters() {
    const next = new URLSearchParams();
    if (tab !== 'parts') {
      next.set('tab', tab);
    }
    setSearchParams(next);
  }

  async function handleExport() {
    setExporting(true);
    try {
      if (tab === 'parts') {
        const result = await client.listParts({
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(partStatus ? { lifecycleStatus: partStatus } : {}),
          limit: 100,
          offset: 0,
        });
        downloadCsvFile('registry-parts.csv', partsToCsv(result.items, ownerNames));
        notify(`Exported ${result.items.length} part(s) to registry-parts.csv.`, 'info');
      } else if (tab === 'suppliers') {
        const result = await client.listSuppliers({
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(supplierStatus ? { status: supplierStatus } : {}),
          limit: 100,
          offset: 0,
        });
        downloadCsvFile('registry-suppliers.csv', suppliersToCsv(result.items, ownerNames));
        notify(`Exported ${result.items.length} supplier(s) to registry-suppliers.csv.`, 'info');
      } else {
        downloadCsvFile('registry-certifications.csv', watchlistToCsv(certificationRows));
        notify(
          `Exported ${certificationRows.length} certificate row(s) to registry-certifications.csv.`,
          'info',
        );
      }
    } catch (error) {
      notify(formatDisplayError(error, 'Unable to export this table.'), 'error');
    } finally {
      setExporting(false);
    }
  }

  function renderCertificationRow(item: WatchlistItem) {
    const certification = item.certification;
    const scopeKind = certification?.scope ?? 'supplier';
    const scopeLabel = formatLabel(scopeKind);
    const rowClass =
      item.status === 'expiring'
        ? 'cp-registry-row cp-registry-row--expiring'
        : item.status === 'expired'
          ? 'cp-registry-row cp-registry-row--expired'
          : 'cp-registry-row';
    return (
      <tr key={certification?.id ?? `missing-${item.supplierId}`} className={rowClass}>
        <th scope="row" className="cp-registry-row-header">
          <div className="cp-registry-primary-cell">
            {certification ? (
              <>
                <span className="cp-registry-primary-name">
                  {certificationTypeLabel(certification.certificationType)}
                </span>
                <button
                  type="button"
                  className="cp-registry-row-link cp-registry-mono"
                  onClick={() => setSelectedCertificationId(certification.id)}
                >
                  {certification.certificateNumber}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="cp-registry-row-link"
                  onClick={() => setSelectedSupplierId(item.supplierId)}
                >
                  No certificate
                </button>
                <span className="cp-registry-hint">None</span>
              </>
            )}
          </div>
        </th>
        <td>
          <div className="cp-registry-applies-cell">
            <span className="cp-registry-target-name">{watchlistTarget(item)}</span>
            <span className={`cp-registry-scope-tag cp-registry-scope-tag--${scopeKind}`}>
              {scopeLabel}
            </span>
          </div>
        </td>
        <td>
          {item.expiresAt ? (
            <span className="cp-registry-expiry-cell">
              <span>{formatDateOnly(item.expiresAt)}</span>
              <span className="cp-registry-expiry-note">{formatExpiry(item.expiresAt)}</span>
            </span>
          ) : (
            '—'
          )}
        </td>
        <td>
          <span className="cp-registry-badge-row">
            <StatusBadge
              status={certificationBadgeStatus(item.status)}
              label={certificationStatusLabel(item.status)}
            />
            {item.documentStatus === 'incorrect' ? (
              <StatusBadge status="stale" label="Incorrect document" />
            ) : null}
          </span>
        </td>
        <td>
          {certification?.evidenceUrl ? (
            <a
              className="cp-registry-external-link"
              href={certification.evidenceUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              Evidence
              <SemanticIcon name="external-link" size="sm" />
            </a>
          ) : (
            '—'
          )}
        </td>
        <td>
          {certification ? (
            <button
              type="button"
              className="cp-btn cp-btn-ghost cp-registry-row-btn"
              onClick={() => setSelectedCertificationId(certification.id)}
            >
              Open
            </button>
          ) : (
            <div className="cp-registry-row-actions">
              <button
                type="button"
                className="cp-btn cp-btn-secondary cp-registry-row-btn"
                onClick={() =>
                  setAddCertTarget({ scope: 'supplier', supplierId: item.supplierId })
                }
              >
                Add certificate
              </button>
              <button
                type="button"
                className="cp-btn cp-btn-ghost cp-registry-row-btn"
                onClick={() => setSelectedSupplierId(item.supplierId)}
              >
                Open
              </button>
            </div>
          )}
        </td>
      </tr>
    );
  }

  return (
    <AppShell
      title="Registry"
      context={
        host.projectKey ? `Project ${host.projectKey}` : 'Parts, suppliers, and certifications'
      }
      navItems={FULL_NAV_ITEMS}
    >
      <div className="cp-registry">
        <Toast
          message={toast?.message ?? null}
          variant={toast?.variant ?? 'success'}
          onDismiss={() => setToast(null)}
        />

        <div className="cp-registry-tabs" role="tablist" aria-label="Registry categories">
          {REGISTRY_TABS.map((entry, index) => {
            const selected = entry.value === tab;
            return (
              <button
                key={entry.value}
                ref={(element) => {
                  tabRefs.current[entry.value] = element;
                }}
                type="button"
                role="tab"
                id={`registry-tab-${entry.value}`}
                aria-selected={selected}
                aria-controls="registry-tabpanel"
                tabIndex={selected ? 0 : -1}
                className={selected ? 'cp-registry-tab cp-registry-tab--active' : 'cp-registry-tab'}
                onClick={() => changeTab(entry.value)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {entry.label}
              </button>
            );
          })}
        </div>

        {attentionCount > 0 ? (
          tab === 'certifications' ? (
            <section className="cp-registry-warning" aria-labelledby="registry-warning-heading">
              <span className="cp-registry-warning-icon" aria-hidden="true">
                <SemanticIcon name="warning" size="md" />
              </span>
              <div className="cp-registry-warning-body">
                <h2 id="registry-warning-heading" className="cp-registry-warning-title">
                  {attentionCount} certificate{attentionCount === 1 ? '' : 's'}{' '}
                  {attentionCount === 1 ? 'needs' : 'need'} attention
                </h2>
                <p className="cp-registry-warning-text">
                  {[
                    expiringCount ? `${expiringCount} expiring` : null,
                    expiredCount ? `${expiredCount} expired` : null,
                    missingCount ? `${missingCount} missing` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="cp-registry-warning-actions">
                {expiringCount > 0 ? (
                  <button
                    type="button"
                    className="cp-btn cp-btn-secondary"
                    onClick={() => showCertificationFilter('expiring')}
                  >
                    Review expiring
                  </button>
                ) : null}
                {expiredCount > 0 ? (
                  <button
                    type="button"
                    className="cp-btn cp-btn-secondary"
                    onClick={() => showCertificationFilter('expired')}
                  >
                    Review expired
                  </button>
                ) : null}
                {missingCount > 0 ? (
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    onClick={() => showCertificationFilter('missing')}
                  >
                    Review missing
                  </button>
                ) : null}
              </div>
            </section>
          ) : (
            <button
              type="button"
              className="cp-registry-warning cp-registry-warning--compact"
              onClick={() => showCertificationFilter(expiringCount > 0 ? 'expiring' : 'expired')}
            >
              <span className="cp-registry-warning-icon" aria-hidden="true">
                <SemanticIcon name="warning" size="md" />
              </span>
              <span className="cp-registry-warning-body">
                <span className="cp-registry-warning-title">
                  {attentionCount} certificate{attentionCount === 1 ? '' : 's'}{' '}
                  {attentionCount === 1 ? 'needs' : 'need'} attention
                </span>
                <span className="cp-registry-warning-text">
                  Open the certifications tab to renew before the next change review.
                </span>
              </span>
              <span className="cp-registry-warning-link">View certifications</span>
            </button>
          )
        ) : null}

        <section
          id="registry-tabpanel"
          role="tabpanel"
          aria-labelledby={`registry-tab-${tab}`}
          className="cp-registry-panel"
        >
          <DataTableToolbar
            searchValue={search}
            onSearchChange={(value) => writeParams({ q: value, page: null }, { replace: true })}
            searchPlaceholder={
              tab === 'parts'
                ? 'Search part number or name…'
                : tab === 'suppliers'
                  ? 'Search supplier code or name…'
                  : 'Search certificates…'
            }
            searchLabel="Search the registry"
            filterOptions={filterOptions}
            activeFilter={rawStatus}
            onFilterChange={(value) => writeParams({ status: value, page: null })}
            filterLabel={
              tab === 'parts'
                ? 'Filter by lifecycle'
                : tab === 'suppliers'
                  ? 'Filter by status'
                  : 'Filter by certificate status'
            }
            extraControls={
              tab === 'certifications' ? (
                <Select
                  id="registry-cert-scope-filter"
                  inline
                  value={rawScope}
                  options={CERTIFICATION_SCOPE_FILTER_OPTIONS}
                  ariaLabel="Filter by certificate scope"
                  onChange={(value) => writeParams({ scope: value, page: null })}
                />
              ) : undefined
            }
            resultCountText={resultCountText}
            extraActions={
              <>
                <button
                  type="button"
                  className="cp-btn cp-btn-primary"
                  onClick={() => setAddOpen(true)}
                >
                  <SemanticIcon name="add" size="sm" />
                  <span>Add {TAB_NOUN[tab]}</span>
                </button>
                <div className="cp-registry-more-wrap" ref={actionsMenuRef}>
                  <button
                    type="button"
                    className="cp-btn cp-btn-secondary cp-registry-more-trigger"
                    aria-haspopup="menu"
                    aria-expanded={actionsMenuOpen}
                    onClick={() => setActionsMenuOpen((open) => !open)}
                  >
                    <span>Actions</span>
                    <SemanticIcon name="chevron-down" size="sm" />
                  </button>
                  {actionsMenuOpen ? (
                    <div
                      role="menu"
                      aria-label="Registry bulk and export actions"
                      className="cp-registry-more-menu"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="cp-registry-more-item"
                        onClick={() => {
                          setActionsMenuOpen(false);
                          setImportOpen(true);
                        }}
                      >
                        <SemanticIcon name="upload" size="sm" />
                        <span>Add multiple {TAB_PLURAL_NOUN[tab]}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="cp-registry-more-item"
                        disabled={exporting || activeRows.length === 0}
                        onClick={() => {
                          setActionsMenuOpen(false);
                          void handleExport();
                        }}
                      >
                        <SemanticIcon name="download" size="sm" />
                        <span>{exporting ? 'Downloading…' : 'Download records'}</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              </>
            }
          />

          {activeLoading ? (
            <div className="cp-registry-skeleton-stack" role="status" aria-label="Loading registry">
              <div className="cp-registry-skeleton" />
              <div className="cp-registry-skeleton" />
              <div className="cp-registry-skeleton" />
              <div className="cp-registry-skeleton" />
            </div>
          ) : activeErrorVisible ? (
            <div className="cp-registry-banner cp-registry-banner--error" role="alert">
              <p className="cp-registry-banner-text">
                {formatDisplayError(activeError, 'Unable to load the registry.')}
              </p>
              <button type="button" className="cp-btn cp-btn-secondary" onClick={retryActive}>
                Retry
              </button>
            </div>
          ) : activeRows.length === 0 ? (
            <EmptyState
              illustrationSrc={emptyWorkbenchUrl}
              illustrationAlt="Empty registry"
              headline={hasFilters ? 'No matching records' : TAB_EMPTY_COPY[tab].headline}
              body={
                hasFilters
                  ? 'Clear the search and filter to view every record in this tab.'
                  : TAB_EMPTY_COPY[tab].body
              }
              action={
                hasFilters ? (
                  <button type="button" className="cp-btn cp-btn-primary" onClick={clearFilters}>
                    Clear filters
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cp-btn cp-btn-primary"
                    onClick={() => setAddOpen(true)}
                  >
                    Add {TAB_NOUN[tab]}
                  </button>
                )
              }
            />
          ) : tab === 'parts' ? (
            <div className="cp-registry-table-wrap">
              <table className="cp-registry-table">
                <caption className="cp-sr-only">
                  Parts with number, name, lifecycle status, linked suppliers, owner, and a detail
                  action
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Part</th>
                    <th scope="col">Lifecycle</th>
                    <th scope="col">Suppliers</th>
                    <th scope="col">Certificates</th>
                    <th scope="col">Owner</th>
                    <th scope="col">
                      <span className="cp-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(partsQuery.data?.items ?? []).map((part) => {
                    const linkedSuppliers = part.linkedSuppliers;
                    const supplierCount = part.linkedSupplierCount ?? linkedSuppliers?.length ?? 0;
                    const firstSupplier = linkedSuppliers?.[0];
                    return (
                      <tr key={part.id} className="cp-registry-row">
                        <th scope="row" className="cp-registry-row-header">
                          <div className="cp-registry-primary-cell">
                            <span className="cp-registry-primary-name">{part.name}</span>
                            <button
                              type="button"
                              className="cp-registry-row-link cp-registry-mono"
                              onClick={() => setSelectedPartId(part.id)}
                            >
                              {part.partNumber}
                            </button>
                          </div>
                        </th>
                        <td>
                          <StatusBadge
                            status={partLifecycleBadgeStatus(part.lifecycleStatus)}
                            label={formatLabel(part.lifecycleStatus)}
                          />
                        </td>
                        <td>
                          {linkedSuppliers === undefined ? (
                            <span className="cp-registry-hint">—</span>
                          ) : !firstSupplier ? (
                            <StatusBadge status="missing" label="Missing supplier" />
                          ) : (
                            <div className="cp-registry-target-cell">
                              <span className="cp-registry-target-name">
                                {firstSupplier.supplierName}
                              </span>
                              {supplierCount > 1 ? (
                                <span className="cp-registry-more-pill">
                                  +{supplierCount - 1} more
                                </span>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td>{renderCertificateIndicator(partCertMap.get(part.id) ?? null)}</td>
                        <td>{ownerNames[part.ownerId] ?? part.ownerId}</td>
                        <td>
                          <button
                            type="button"
                            className="cp-btn cp-btn-ghost cp-registry-row-btn"
                            onClick={() => setSelectedPartId(part.id)}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : tab === 'suppliers' ? (
            <div className="cp-registry-table-wrap">
              <table className="cp-registry-table">
                <caption className="cp-sr-only">
                  Suppliers with code, name, status, risk tier, linked parts, owner, and a detail
                  action
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Supplier</th>
                    <th scope="col">Status</th>
                    <th scope="col">Risk tier</th>
                    <th scope="col">Linked parts</th>
                    <th scope="col">Certificates</th>
                    <th scope="col">Owner</th>
                    <th scope="col">
                      <span className="cp-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(suppliersQuery.data?.items ?? []).map((supplier) => {
                    const linkedParts = supplier.linkedParts;
                    const partCount = supplier.linkedPartCount ?? linkedParts?.length ?? 0;
                    const firstPart = linkedParts?.[0];
                    return (
                      <tr key={supplier.id} className="cp-registry-row">
                        <th scope="row" className="cp-registry-row-header">
                          <div className="cp-registry-primary-cell">
                            <span className="cp-registry-primary-name">{supplier.name}</span>
                            <button
                              type="button"
                              className="cp-registry-row-link cp-registry-mono"
                              onClick={() => setSelectedSupplierId(supplier.id)}
                            >
                              {supplier.supplierCode}
                            </button>
                          </div>
                        </th>
                        <td>
                          <StatusBadge
                            status={supplierStatusBadgeStatus(supplier.status)}
                            label={formatLabel(supplier.status)}
                          />
                        </td>
                        <td>
                          <span className="cp-registry-risk">
                            <SemanticIcon name={riskTierIcon(supplier.riskTier)} size="sm" />
                            <span>{formatLabel(supplier.riskTier)}</span>
                          </span>
                        </td>
                        <td>
                          {linkedParts === undefined ? (
                            <span className="cp-registry-hint">—</span>
                          ) : !firstPart ? (
                            <span className="cp-registry-hint">None</span>
                          ) : (
                            <div className="cp-registry-target-cell">
                              <span className="cp-registry-mono">{firstPart.partNumber}</span>
                              {partCount > 1 ? (
                                <span className="cp-registry-more-pill">
                                  +{partCount - 1} more
                                </span>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td>{renderCertificateIndicator(supplierCertMap.get(supplier.id) ?? null)}</td>
                        <td>{ownerNames[supplier.ownerId] ?? supplier.ownerId}</td>
                        <td>
                          <button
                            type="button"
                            className="cp-btn cp-btn-ghost cp-registry-row-btn"
                            onClick={() => setSelectedSupplierId(supplier.id)}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="cp-registry-table-wrap">
              <table className="cp-registry-table">
                <caption className="cp-sr-only">
                  Certificates with type, number, target, expiry, status, evidence, and a detail
                  action
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Certificate</th>
                    <th scope="col">Applies to</th>
                    <th scope="col">Expires</th>
                    <th scope="col">Status</th>
                    <th scope="col">Evidence</th>
                    <th scope="col">
                      <span className="cp-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>{pageRows.map(renderCertificationRow)}</tbody>
              </table>
            </div>
          )}

          {total > PAGE_SIZE ? (
            <nav className="cp-registry-pagination" aria-label="Registry pagination">
              <span className="cp-registry-pagination-info">
                Showing {offset + 1}–{Math.min(offset + activeRows.length, total)} of {total}
              </span>
              <div className="cp-registry-pagination-actions">
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  disabled={page <= 1}
                  onClick={() => writeParams({ page: page - 1 <= 1 ? null : String(page - 1) })}
                >
                  Previous
                </button>
                <span className="cp-registry-pagination-page">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  className="cp-btn cp-btn-secondary"
                  disabled={page >= totalPages}
                  onClick={() => writeParams({ page: String(page + 1) })}
                >
                  Next
                </button>
              </div>
            </nav>
          ) : null}
        </section>
      </div>

      {addOpen || addCertTarget ? (
        <AddRecordModal
          tab={addCertTarget ? 'certifications' : tab}
          apiClient={client}
          ownerId={host.accountId ?? ''}
          ownerNames={ownerNames}
          initialCertTarget={addCertTarget ?? undefined}
          onClose={() => {
            setAddOpen(false);
            setAddCertTarget(null);
          }}
          onCreated={(message) => notify(message)}
        />
      ) : null}

      {importOpen ? (
        <ImportCsvModal
          tab={tab}
          apiClient={client}
          onClose={() => setImportOpen(false)}
          onImported={(message) => notify(message, 'info')}
        />
      ) : null}

      {selectedPartId ? (
        <PartDetailDrawer
          partId={selectedPartId}
          apiClient={client}
          ownerNames={ownerNames}
          onClose={() => setSelectedPartId(null)}
          onLinkSupplier={(part) => setLinkPart(part)}
          onAddCertificate={(part) => setAddCertTarget({ scope: 'part', partId: part.id })}
          onOpenCertification={(certificationId) => setSelectedCertificationId(certificationId)}
          onBackingAttached={(message) => notify(message)}
          onNotify={notify}
        />
      ) : null}

      {selectedSupplierId ? (
        <SupplierDetailDrawer
          supplierId={selectedSupplierId}
          apiClient={client}
          ownerNames={ownerNames}
          onClose={() => setSelectedSupplierId(null)}
          onAddCertificate={(supplier) =>
            setAddCertTarget({ scope: 'supplier', supplierId: supplier.id })
          }
          onOpenCertification={(certificationId) => setSelectedCertificationId(certificationId)}
          onBackingAttached={(message) => notify(message)}
        />
      ) : null}

      {selectedCertificationId ? (
        <CertificateDetailDrawer
          certificationId={selectedCertificationId}
          apiClient={client}
          onClose={() => setSelectedCertificationId(null)}
          onRenew={(certification) => setRenewTarget(certification)}
          onNotify={(message) => notify(message)}
        />
      ) : null}

      {linkPart ? (
        <LinkSupplierModal
          partId={linkPart.id}
          partLabel={`${linkPart.partNumber} · ${linkPart.name}`}
          apiClient={client}
          onClose={() => setLinkPart(null)}
          onLinked={(message) => {
            setLinkPart(null);
            setSelectedPartId(null);
            notify(message);
          }}
        />
      ) : null}

      {renewTarget ? (
        <RenewCertificateModal
          certification={renewTarget}
          apiClient={client}
          onClose={() => setRenewTarget(null)}
          onRenewed={(message) => {
            setRenewTarget(null);
            setSelectedCertificationId(null);
            notify(message);
          }}
        />
      ) : null}
    </AppShell>
  );
}
