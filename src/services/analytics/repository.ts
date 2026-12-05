import type {
  AnalyticsRepository,
  ProductEventRow,
  ProductEventSummaryRow,
  SqlDatabase,
  SqlExecutor,
} from './types';

/**
 * SQL access for the private product-event table. Every statement is scoped by
 * the installation key and binds every value as a parameter. The table is not a
 * product entity: it has no foreign key and no customer record
 * (architecture.md Product Events).
 */

const INSERT_EVENT_SQL = `INSERT INTO product_event (
  cloud_id, event_id, event_name, occurred_at, actor_ref, installation_ref,
  platform, app_version, locale, payload, aggregate_count, anonymized, created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const FIND_EVENT_SQL = `SELECT event_id FROM product_event WHERE cloud_id = ? AND event_id = ? LIMIT 1`;

const EXPIRED_GROUPS_SQL = `SELECT event_name, COUNT(*) AS event_count, MIN(occurred_at) AS earliest_occurred_at
  FROM product_event
  WHERE cloud_id = ? AND occurred_at < ? AND anonymized = 0
  GROUP BY event_name`;

const FIND_SUMMARY_SQL = `SELECT event_id, aggregate_count FROM product_event
  WHERE cloud_id = ? AND event_id = ? LIMIT 1`;

const INSERT_SUMMARY_SQL = `INSERT INTO product_event (
  cloud_id, event_id, event_name, occurred_at, actor_ref, installation_ref,
  platform, app_version, locale, payload, aggregate_count, anonymized, created_at
) VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, 1, ?)`;

const UPDATE_SUMMARY_SQL = `UPDATE product_event
  SET aggregate_count = ?, occurred_at = ?
  WHERE cloud_id = ? AND event_id = ?`;

const DELETE_EXPIRED_DETAIL_SQL = `DELETE FROM product_event
  WHERE cloud_id = ? AND occurred_at < ? AND anonymized = 0`;

const STRIP_ACTOR_SQL = `UPDATE product_event SET actor_ref = NULL
  WHERE cloud_id = ? AND actor_ref = ? AND anonymized = 0`;

const LIST_INSTALLATIONS_SQL = `SELECT DISTINCT cloud_id FROM product_event ORDER BY cloud_id`;

interface ExpiredGroupRow {
  event_name: string;
  event_count: number;
  earliest_occurred_at: string;
}

interface ExistingRow {
  event_id: string;
}

interface SummaryRow {
  event_id: string;
  aggregate_count: number;
}

function retentionEventId(eventName: string): string {
  return `retention:${eventName}`;
}

export function createAnalyticsRepository(db: SqlDatabase): AnalyticsRepository {
  return {
    async insertEvent(row: ProductEventRow, tx?: SqlExecutor): Promise<boolean> {
      const executor = tx ?? db;
      const existing = await executor.query<ExistingRow>(FIND_EVENT_SQL, [
        row.cloudId,
        row.eventId,
      ]);
      if (existing.rows.length > 0) {
        return false;
      }
      await executor.execute(INSERT_EVENT_SQL, [
        row.cloudId,
        row.eventId,
        row.eventName,
        row.occurredAt,
        row.actorRef,
        row.installationRef,
        row.platform,
        row.appVersion,
        row.locale,
        row.payload,
        row.aggregateCount,
        row.anonymized ? 1 : 0,
        row.createdAt,
      ]);
      return true;
    },

    async aggregateExpiredEvents(
      tx: SqlExecutor,
      cloudId: string,
      cutoffIso: string,
      nowIso: string,
    ): Promise<number> {
      const groups = await tx.query<ExpiredGroupRow>(EXPIRED_GROUPS_SQL, [cloudId, cutoffIso]);

      for (const group of groups.rows) {
        const eventId = retentionEventId(group.event_name);
        const existing = await tx.query<SummaryRow>(FIND_SUMMARY_SQL, [cloudId, eventId]);
        const summary: ProductEventSummaryRow = {
          eventName: group.event_name as ProductEventSummaryRow['eventName'],
          count: Number(group.event_count),
          earliestOccurredAt: group.earliest_occurred_at,
        };

        if (existing.rows.length > 0) {
          const current = existing.rows[0];
          if (!current) continue;
          const nextCount = Number(current.aggregate_count) + summary.count;
          await tx.execute(UPDATE_SUMMARY_SQL, [
            nextCount,
            summary.earliestOccurredAt,
            cloudId,
            eventId,
          ]);
        } else {
          await tx.execute(INSERT_SUMMARY_SQL, [
            cloudId,
            eventId,
            summary.eventName,
            summary.earliestOccurredAt,
            summary.count,
            nowIso,
          ]);
        }
      }

      const deleted = await tx.execute(DELETE_EXPIRED_DETAIL_SQL, [cloudId, cutoffIso]);
      return deleted.changes;
    },

    async stripActorRef(tx: SqlExecutor, cloudId: string, actorRef: string): Promise<number> {
      const result = await tx.execute(STRIP_ACTOR_SQL, [cloudId, actorRef]);
      return result.changes;
    },

    async listInstallations(): Promise<string[]> {
      const result = await db.query<{ cloud_id: string }>(LIST_INSTALLATIONS_SQL, []);
      return result.rows.map((row) => row.cloud_id);
    },
  };
}
