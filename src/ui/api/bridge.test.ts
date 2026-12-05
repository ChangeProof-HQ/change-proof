import { describe, expect, it } from 'vitest';
import { getStandaloneMockResponse } from './bridge';
import {
  ChangeRecordSchema,
  CoverageSummarySchema,
  ListChangesResponseSchema,
  ListImpactArtifactsResponseSchema,
  PacketDocumentSchema,
  PartDetailSchema,
  PartRecordSchema,
} from './schemas';

/**
 * The standalone bridge fixtures back the rendered `npm run dev:ui` walk (FEAT-011, FEAT-009).
 * These tests keep the stale change, stale packet, and part backing fixtures walkable.
 */
describe('standalone bridge fixtures', () => {
  it('lists a change whose assessment is stale and returns it by key', () => {
    const list = ListChangesResponseSchema.parse(
      getStandaloneMockResponse('listChanges', { limit: 25, offset: 0 }),
    );
    const staleItem = list.items.find((change) => change.jiraIssueKey === 'ECO-104');
    expect(staleItem?.coverageStatus).toBe('stale');

    const change = ChangeRecordSchema.parse(
      getStandaloneMockResponse('getChange', { changeId: 'ECO-104' }),
    );
    expect(change.coverageStatus).toBe('stale');
  });

  it('flags a drifted artifact and reports stale coverage for the workspace banner', () => {
    const artifacts = ListImpactArtifactsResponseSchema.parse(
      getStandaloneMockResponse('listImpactArtifacts', { changeId: 'ECO-104' }),
    );
    expect(artifacts.items.some((artifact) => artifact.accessStatusSource === 'drift_check')).toBe(
      true,
    );

    const summary = CoverageSummarySchema.parse(
      getStandaloneMockResponse('getCoverageSummary', { changeId: 'ECO-104' }),
    );
    expect(summary.coverageStatus).toBe('stale');
  });

  it('returns a draft stale packet so the override-with-reason dialog is reachable', () => {
    const packet = PacketDocumentSchema.parse(
      getStandaloneMockResponse('getPacket', { changeId: 'ECO-104' }),
    );
    expect(packet.packet.status).toBe('draft');
    expect(packet.coverageSummary.coverageStatus).toBe('stale');
  });

  it('stores a part backing reference and returns it on the next read', () => {
    const updated = PartRecordSchema.parse(
      getStandaloneMockResponse('updatePart', { partId: 'part-2', jiraIssueKey: 'PART-200' }),
    );
    expect(updated.jiraIssueKey).toBe('PART-200');

    const detail = PartDetailSchema.parse(
      getStandaloneMockResponse('getPart', { partId: 'part-2' }),
    );
    expect(detail.backing.references).toContainEqual({
      target: 'jira',
      reference: 'PART-200',
      reachability: 'available',
    });
  });
});
