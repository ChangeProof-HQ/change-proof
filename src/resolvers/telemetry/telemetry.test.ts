// @vitest-environment node
/**
 * Telemetry resolver boundary tests.
 * Specs: architecture.md (Product Events consent gate), NFR-033, NFR-024.
 */
import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODES } from '../lib/errors';
import { createTelemetryResolvers } from './resolver';

const CONTEXT = {
  accountId: 'acc-maya',
  cloudId: 'cloud-1',
  correlationId: 'corr-1',
};

function validPayload() {
  return {
    event: {
      name: 'change_created',
      payload: {
        change_id: 'change-1',
        project_id: 'project-1',
        change_type: 'design',
        risk_level: 'high',
        source: 'workspace',
      },
    },
  };
}

describe('telemetry resolvers', () => {
  it('derives the actor from the Forge context and accepts a catalog event', async () => {
    const emit = vi.fn(async () => ({
      ok: true as const,
      value: { accepted: true, duplicate: false },
    }));
    const resolvers = createTelemetryResolvers({
      analyticsService: { emit, runRetention: vi.fn(), eraseSubject: vi.fn() },
    });

    const result = await resolvers.trackEvent({ payload: validPayload(), context: CONTEXT });
    expect(result).toEqual({ accepted: true });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        cloudId: 'cloud-1',
        actorId: 'acc-maya',
        event: expect.objectContaining({ name: 'change_created' }),
      }),
    );
  });

  it('returns no error when consent is withdrawn', async () => {
    const resolvers = createTelemetryResolvers({
      analyticsService: {
        async emit() {
          return {
            ok: true as const,
            value: { accepted: false, duplicate: false, reason: 'consent_disabled' as const },
          };
        },
        runRetention: vi.fn(),
        eraseSubject: vi.fn(),
      },
    });

    const result = await resolvers.trackEvent({ payload: validPayload(), context: CONTEXT });
    expect(result).toEqual({ accepted: false, reason: 'consent_disabled' });
  });

  it('rejects an undeclared payload field before the service is called', async () => {
    const emit = vi.fn();
    const resolvers = createTelemetryResolvers({
      analyticsService: { emit, runRetention: vi.fn(), eraseSubject: vi.fn() },
    });

    await expect(
      resolvers.trackEvent({
        payload: {
          event: {
            name: 'change_created',
            payload: {
              change_id: 'change-1',
              project_id: 'project-1',
              change_type: 'design',
              risk_level: 'high',
              source: 'workspace',
              title: 'Sensitive title',
            },
          },
        },
        context: CONTEXT,
      }),
    ).rejects.toBeInstanceOf(Error);

    expect(emit).not.toHaveBeenCalled();
  });

  it('requires an administrator for data-subject erasure', async () => {
    const resolvers = createTelemetryResolvers({
      analyticsService: {
        emit: vi.fn(),
        runRetention: vi.fn(),
        eraseSubject: vi.fn(),
      },
      auth: {
        async isAdmin() {
          return false;
        },
      },
    });

    await expect(
      resolvers.eraseSubject({
        payload: { subjectAccountId: 'acc-subject' },
        context: CONTEXT,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });
});
