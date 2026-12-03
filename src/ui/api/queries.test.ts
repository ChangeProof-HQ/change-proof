import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import {
  changesListQueryKey,
  coverageSummaryQueryKey,
  impactArtifactsQueryKey,
  invalidateArtifactCoverage,
  invalidateArtifactWrites,
  invalidateCoverageWrites,
  invalidateScanState,
  scanStatusQueryKey,
  changeQueryKey,
} from './queries';

function seedCache(): QueryClient {
  const queryClient = new QueryClient();
  queryClient.setQueryData(changesListQueryKey({ limit: 25, offset: 0 }), {});
  queryClient.setQueryData(changeQueryKey('ENG-101'), {});
  queryClient.setQueryData(scanStatusQueryKey('chg-1'), {});
  queryClient.setQueryData(impactArtifactsQueryKey('chg-1', 0), {});
  queryClient.setQueryData(coverageSummaryQueryKey('chg-1'), {});
  queryClient.setQueryData(['settings'], {});
  return queryClient;
}

describe('query key factories', () => {
  it('builds the list key under the shared root so root invalidation matches children', () => {
    expect(changesListQueryKey({ search: 'brake' })).toEqual([
      'changes',
      'list',
      { search: 'brake' },
    ]);
  });

  it('omits the run-id slot when no run is active', () => {
    expect(scanStatusQueryKey('chg-1')).toEqual(['scanStatus', 'chg-1']);
    expect(scanStatusQueryKey('chg-1', 'run-9')).toEqual(['scanStatus', 'chg-1', 'run-9']);
  });
});

describe('invalidation map', () => {
  it('register write fan-out invalidates artifacts, coverage, and the change record', async () => {
    const queryClient = seedCache();
    await invalidateArtifactWrites(queryClient, { issueKey: 'ENG-101', changeId: 'chg-1' });
    expect(queryClient.getQueryState(impactArtifactsQueryKey('chg-1', 0))?.isInvalidated).toBe(
      true,
    );
    expect(queryClient.getQueryState(coverageSummaryQueryKey('chg-1'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(changeQueryKey('ENG-101'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(['settings'])?.isInvalidated).toBe(false);
  });

  it('artifact-only writes leave the change record untouched', async () => {
    const queryClient = seedCache();
    await invalidateArtifactCoverage(queryClient, 'chg-1');
    expect(queryClient.getQueryState(impactArtifactsQueryKey('chg-1', 0))?.isInvalidated).toBe(
      true,
    );
    expect(queryClient.getQueryState(coverageSummaryQueryKey('chg-1'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(changeQueryKey('ENG-101'))?.isInvalidated).toBe(false);
  });

  it('coverage writes invalidate the summary and the change record', async () => {
    const queryClient = seedCache();
    await invalidateCoverageWrites(queryClient, { issueKey: 'ENG-101', changeId: 'chg-1' });
    expect(queryClient.getQueryState(coverageSummaryQueryKey('chg-1'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(changeQueryKey('ENG-101'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(impactArtifactsQueryKey('chg-1', 0))?.isInvalidated).toBe(
      false,
    );
  });

  it('scan state invalidates the run status and the change record', async () => {
    const queryClient = seedCache();
    await invalidateScanState(queryClient, { issueKey: 'ENG-101', changeId: 'chg-1' });
    expect(queryClient.getQueryState(scanStatusQueryKey('chg-1'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(changeQueryKey('ENG-101'))?.isInvalidated).toBe(true);
  });

  it('is a no-op for a cache without matching keys', async () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    await expect(
      invalidateArtifactWrites(queryClient, { issueKey: 'X-1', changeId: 'x' }),
    ).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(4);
  });
});
