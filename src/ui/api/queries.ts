import type { QueryClient } from '@tanstack/react-query';

import type { GetScanStatusResponse } from './schemas';

/*
 * Query keys, shared query options, and the invalidation map for TanStack Query.
 *
 * Every screen reads its keys from here and mutates the cache through the map functions, so
 * the invalidation relationships between change, scan, artifact, coverage, packet, and
 * approval data live in one place instead of scattered across mutation callbacks.
 */

/** Root key for the impact register list; child queries append their filter params. */
export const changesListKey = ['changes', 'list'] as const;

/** Key for the impact register list filtered by the given params object. */
export const changesListQueryKey = (params: unknown) => [...changesListKey, params] as const;

/** Key for a single change record. */
export const changeQueryKey = (issueKey: string) => ['change', issueKey] as const;

/** Key for a coverage scan run status; runId narrows to a specific run. */
export const scanStatusQueryKey = (changeId: string, runId?: string) =>
  runId ? (['scanStatus', changeId, runId] as const) : (['scanStatus', changeId] as const);

/** Key for the impact register of a change; extras carry filter and pagination state. */
export const impactArtifactsQueryKey = (changeId: string, ...extras: Array<string | number>) =>
  ['impactArtifacts', changeId, ...extras] as const;

/** Key for the coverage summary of a change. */
export const coverageSummaryQueryKey = (changeId: string) => ['coverageSummary', changeId] as const;

/** Key for the account-id to display-name lookup. */
export const resolveUsersQueryKey = (accountIds: readonly string[]) =>
  ['resolveUsers', accountIds] as const;

/** Key for the CCB packet document of a change. */
export const ccbPacketQueryKey = (issueKey: string) => ['ccbPacket', issueKey] as const;

/** Key for the approval records of a packet; packetId and version narrow the record set. */
export const packetApprovalsQueryKey = (issueKey: string, packetId?: string, version?: number) =>
  [
    'packetApprovals',
    issueKey,
    ...(packetId ? [packetId] : []),
    ...(version !== undefined ? [version] : []),
  ] as const;

/** Key for the audit trail filtered by change, search term, and action. */
export const auditEventsQueryKey = (changeId: string, search: string, action?: string) =>
  ['auditEvents', changeId, search, action] as const;

/** Root key for the saved configuration and its load metadata. */
export const SETTINGS_QUERY_KEY = ['settings'] as const;

/** Root key for the Registry lists; each child appends its tab, filters, and page. */
export const REGISTRY_QUERY_KEY = ['registry'] as const;

/** Key for the parts list filtered by the given params object. */
export const registryPartsQueryKey = (params: unknown) => ['registry', 'parts', params] as const;

/** Key for one part and its linked suppliers, certifications, and open changes. */
export const registryPartQueryKey = (partId: string) => ['registry', 'part', partId] as const;

/** Key for the suppliers list filtered by the given params object. */
export const registrySuppliersQueryKey = (params: unknown) =>
  ['registry', 'suppliers', params] as const;

/** Key for one supplier, its linked parts, certifications, and risk state. */
export const registrySupplierQueryKey = (supplierId: string) =>
  ['registry', 'supplier', supplierId] as const;

/** Key for the certification watchlist; the status narrows the returned rows. */
export const registryWatchlistQueryKey = (status?: string) =>
  status ? (['registry', 'watchlist', status] as const) : (['registry', 'watchlist'] as const);

/** Key for one certificate, its scope target, evidence, and linked changes. */
export const registryCertificationQueryKey = (certificationId: string) =>
  ['registry', 'certification', certificationId] as const;

/** Key for one CSV import job's progress summary. */
export const registryCsvImportQueryKey = (jobId: string) =>
  ['registry', 'csvImport', jobId] as const;

/** Background imports poll while queued or running and stop on completion (FEAT-009). */
export const csvImportPollOptions = {
  refetchInterval: (query: { state: { data?: { stage: string } } }) => {
    const stage = query.state.data?.stage;
    return stage === 'queued' || stage === 'running' ? 800 : false;
  },
} as const;

/**
 * Invalidates every registry read a write can change: the active list keys, the watchlist,
 * and the open detail drawers. Parts, suppliers, links, certificates, renewals, and CSV
 * imports all land here (FEAT-009, FEAT-010).
 */
export async function invalidateRegistryWrites(
  queryClient: QueryClient,
  ids: { partId?: string; supplierId?: string; certificationId?: string } = {},
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: REGISTRY_QUERY_KEY });
  if (ids.partId) {
    await queryClient.invalidateQueries({ queryKey: registryPartQueryKey(ids.partId) });
  }
  if (ids.supplierId) {
    await queryClient.invalidateQueries({ queryKey: registrySupplierQueryKey(ids.supplierId) });
  }
  if (ids.certificationId) {
    await queryClient.invalidateQueries({
      queryKey: registryCertificationQueryKey(ids.certificationId),
    });
  }
}

/** Key for the agent availability probe shared by the workspace drawers. */
export const agentEnabledQueryKey = ['agentEnabled'] as const;

/** Scan status polls once per second while a run is queued or running, then stops. */
export const scanStatusPollOptions = {
  refetchInterval: (query: { state: { data?: GetScanStatusResponse } }) => {
    const status = query.state.data?.run.status;
    return status === 'queued' || status === 'running' ? 1000 : false;
  },
} as const;

/** Packet reads fail fast: the packet screen renders its own error state with Retry. */
export const failFastQueryOptions = { retry: false } as const;

/** Invalidates the impact register list. */
export async function invalidateChangesList(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: changesListKey });
}

/** Invalidates the CCB packet document for a change. */
export async function invalidatePacketViews(
  queryClient: QueryClient,
  issueKey: string,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ccbPacketQueryKey(issueKey) });
}

/** Invalidates the approval records and the packet document for a change. */
export async function invalidateApprovalWrites(
  queryClient: QueryClient,
  issueKey: string,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: packetApprovalsQueryKey(issueKey) });
  await queryClient.invalidateQueries({ queryKey: ccbPacketQueryKey(issueKey) });
}

/**
 * Invalidates the coverage summary and the change record: coverage computations, gap
 * resolutions, and change metadata edits all affect both.
 */
export async function invalidateCoverageWrites(
  queryClient: QueryClient,
  ids: { issueKey: string; changeId: string },
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: coverageSummaryQueryKey(ids.changeId) });
  await queryClient.invalidateQueries({ queryKey: changeQueryKey(ids.issueKey) });
  await queryClient.invalidateQueries({ queryKey: ccbPacketQueryKey(ids.issueKey) });
}

/**
 * Invalidates the scan run status and the change record: starting a scan moves the change
 * into its scanning state.
 */
export async function invalidateScanState(
  queryClient: QueryClient,
  ids: { issueKey: string; changeId: string },
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: scanStatusQueryKey(ids.changeId) });
  await queryClient.invalidateQueries({ queryKey: changeQueryKey(ids.issueKey) });
}

/**
 * Invalidates the impact register artifacts and the coverage summary only — the writes that
 * touch register rows (manual artifact add, readability re-check) do not change the change
 * record itself.
 */
export async function invalidateArtifactCoverage(
  queryClient: QueryClient,
  changeId: string,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: impactArtifactsQueryKey(changeId) });
  await queryClient.invalidateQueries({ queryKey: coverageSummaryQueryKey(changeId) });
}

/**
 * Invalidates the full write fan-out for the impact register: artifacts, coverage, and the
 * change record. Register writes (disposition, remove) and a completed scan all land here.
 */
export async function invalidateArtifactWrites(
  queryClient: QueryClient,
  ids: { issueKey: string; changeId: string },
): Promise<void> {
  await queryClient.invalidateQueries({
    queryKey: impactArtifactsQueryKey(ids.changeId),
  });
  await queryClient.invalidateQueries({ queryKey: coverageSummaryQueryKey(ids.changeId) });
  await queryClient.invalidateQueries({ queryKey: changeQueryKey(ids.issueKey) });
  await queryClient.invalidateQueries({ queryKey: ccbPacketQueryKey(ids.issueKey) });
}
