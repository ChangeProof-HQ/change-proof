import { invokeBridge } from '../../api/bridge';
import { StartScanResponseSchema, type StartScanResponse } from '../../api/schemas';

/**
 * Re-scans only the artifacts drift flagged (FEAT-011).
 *
 * The shared `ChangeWorkspaceApiClient.startScan` predates scan modes, so this feature-level
 * call asks the resolver for `mode: 'changed'` through the same bridge door and validates the
 * response before the screen uses it. Rows flagged `drift_check` are re-probed and need a new
 * disposition; unchanged rows keep theirs.
 */
export async function startChangedScan(changeId: string): Promise<StartScanResponse> {
  const raw = await invokeBridge<unknown>('startScan', {
    changeId,
    mode: 'changed',
    idempotencyKey: `changed-scan-${changeId}-${Date.now()}`,
  });
  return StartScanResponseSchema.parse(raw);
}
