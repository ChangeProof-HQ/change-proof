import { z } from 'zod';
import type { ForgeApiProvider, ForgeRequester, TransportResponse } from '../transport';

/**
 * Atlassian Notification Service client: Jira account active flag, the app-side
 * accessibility probe scheduled notifications use, and issue email delivery.
 * Specs: FEAT-012, architecture.md (Notification Service, External Integrations), NFR-017.
 */

export type NotificationType =
  | 'disposition_reminder'
  | 'disposition_overdue'
  | 'certification_expiring'
  | 'certification_renewed'
  | 'approval_request'
  | 'approval_decision'
  | 'drift_detected'
  | 'scan_complete';

export interface EmailMessage {
  correlationId: string;
  recipientId: string;
  notificationType: NotificationType;
  changeKey?: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}

export interface AtlassianNotificationClient {
  getUserActive(params: { correlationId: string; accountId: string }): Promise<boolean>;
  canAccessChange(params: {
    correlationId: string;
    accountId: string;
    changeKey: string;
  }): Promise<boolean>;
  sendEmail(message: EmailMessage): Promise<void>;
}

export interface AtlassianNotificationClientOptions {
  api: ForgeApiProvider;
}

const JiraUserSchema = z.object({
  accountId: z.string(),
  active: z.boolean(),
});

async function discard(response: TransportResponse): Promise<void> {
  await response.text().catch(() => '');
}

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

/**
 * Creates the Notification integration client. Email is delivered through Jira's
 * notification endpoint for the change issue, which is the Atlassian surface that
 * sends mail to a specific account. Delivery is best-effort; the Notification
 * Service owns the retry queue and never sees a vendor response body.
 */
export function createAtlassianNotificationClient(
  options: AtlassianNotificationClientOptions,
): AtlassianNotificationClient {
  const app = options.api.asApp();

  async function requestJson(
    requester: ForgeRequester,
    path: string,
  ): Promise<{ status: number; body: unknown }> {
    const response = await requester.requestJira(path, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!isSuccess(response.status)) {
      await discard(response);
      return { status: response.status, body: undefined };
    }
    try {
      return { status: response.status, body: await response.json() };
    } catch {
      return { status: response.status, body: undefined };
    }
  }

  return {
    async getUserActive({ accountId }) {
      const { status, body } = await requestJson(
        app,
        `/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`,
      );
      if (status === 404 || status === 400) {
        return false;
      }
      if (!isSuccess(status)) {
        return true;
      }
      const parsed = JiraUserSchema.safeParse(body);
      return parsed.success ? parsed.data.active : true;
    },

    async canAccessChange({ changeKey }) {
      const { status } = await requestJson(
        app,
        `/rest/api/3/issue/${encodeURIComponent(changeKey)}?fields=id,key`,
      );
      if (status === 404 || status === 403) {
        return false;
      }
      if (!isSuccess(status)) {
        // An unavailable probe is not evidence of lost access; delivery continues.
        return true;
      }
      return true;
    },

    async sendEmail(message) {
      if (!message.changeKey) {
        throw new Error('Email delivery requires a change issue key.');
      }
      const response = await app.requestJira(
        `/rest/api/3/issue/${encodeURIComponent(message.changeKey)}/notify`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            subject: message.subject,
            textBody: message.textBody,
            htmlBody: message.htmlBody,
            to: { users: [{ accountId: message.recipientId }] },
          }),
        },
      );
      if (!isSuccess(response.status)) {
        await discard(response);
        throw new Error('Atlassian Notification Service rejected the email.');
      }
      await discard(response);
    },
  };
}
