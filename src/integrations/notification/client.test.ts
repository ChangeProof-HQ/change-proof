// @vitest-environment node
/**
 * Unit tests for the Atlassian Notification Service client.
 * Specs: FEAT-012, architecture.md (External Integrations), NFR-017.
 */
import { describe, expect, it } from 'vitest';
import { createAtlassianNotificationClient, type EmailMessage } from './index';
import type {
  ForgeApiProvider,
  ForgeRequester,
  TransportRequestInit,
  TransportResponse,
} from '../transport';

function response(status: number, body?: unknown): TransportResponse {
  return {
    status,
    headers: { get: () => null },
    async json() {
      if (body === undefined) throw new Error('no body');
      return body;
    },
    async text() {
      return body === undefined ? '' : JSON.stringify(body);
    },
  };
}

interface Call {
  path: string;
  init?: TransportRequestInit;
}

function createProvider(
  handler: (path: string, init?: TransportRequestInit) => TransportResponse,
): {
  provider: ForgeApiProvider;
  calls: Call[];
  authModes: string[];
} {
  const calls: Call[] = [];
  const authModes: string[] = [];

  function requester(mode: string): ForgeRequester {
    return {
      async requestJira(path, init) {
        calls.push({ path, init });
        authModes.push(mode);
        return handler(path, init);
      },
      async requestConfluence() {
        throw new Error('not used');
      },
    };
  }

  return {
    provider: { asUser: () => requester('user'), asApp: () => requester('app') },
    calls,
    authModes,
  };
}

const message: EmailMessage = {
  correlationId: 'corr-1',
  recipientId: 'user-1',
  notificationType: 'approval_request',
  changeKey: 'ENG-101',
  subject: 'ChangeProof approval requested',
  textBody: 'Open ChangeProof to review the packet.',
  htmlBody: '<p>Open ChangeProof to review the packet.</p>',
};

describe('Atlassian Notification Service client (FEAT-012, NFR-017)', () => {
  it('reads the recipient active flag as the app', async () => {
    const { provider, authModes } = createProvider(() =>
      response(200, { accountId: 'user-1', active: false }),
    );
    const client = createAtlassianNotificationClient({ api: provider });
    await expect(
      client.getUserActive({ correlationId: 'corr-1', accountId: 'user-1' }),
    ).resolves.toBe(false);
    expect(authModes).toEqual(['app']);
  });

  it('treats a missing account as inactive', async () => {
    const { provider } = createProvider(() => response(404));
    const client = createAtlassianNotificationClient({ api: provider });
    await expect(
      client.getUserActive({ correlationId: 'corr-1', accountId: 'missing-user' }),
    ).resolves.toBe(false);
  });

  it('suppresses a recipient who cannot read the change', async () => {
    const { provider, calls } = createProvider(() => response(403));
    const client = createAtlassianNotificationClient({ api: provider });
    await expect(
      client.canAccessChange({
        correlationId: 'corr-1',
        accountId: 'user-1',
        changeKey: 'ENG-101',
      }),
    ).resolves.toBe(false);
    expect(calls[0]?.path).toBe('/rest/api/3/issue/ENG-101?fields=id,key');
  });

  it('posts an issue notification for the recipient', async () => {
    const { provider, calls, authModes } = createProvider(() => response(204));
    const client = createAtlassianNotificationClient({ api: provider });
    await client.sendEmail(message);
    expect(authModes).toEqual(['app']);
    expect(calls[0]?.path).toBe('/rest/api/3/issue/ENG-101/notify');
    const body = JSON.parse(calls[0]?.init?.body as string) as {
      subject: string;
      to: { users: Array<{ accountId: string }> };
    };
    expect(body.subject).toBe(message.subject);
    expect(body.to.users).toEqual([{ accountId: 'user-1' }]);
  });

  it('fails delivery rather than reporting success when the provider rejects the message', async () => {
    const { provider } = createProvider(() => response(500));
    const client = createAtlassianNotificationClient({ api: provider });
    await expect(client.sendEmail(message)).rejects.toThrow();
  });
});
