import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { emitSafely } from '../analytics';
import { createApprovalAuditRepository } from './repository';
import {
  AppendAuditEventInputSchema,
  ExportAuditCsvInputSchema,
  ListApprovalsInputSchema,
  ListAuditEventsInputSchema,
  MutateApprovalAttemptInputSchema,
  RecordAccessStatusTransitionInputSchema,
  RecordApprovalInputSchema,
  ServiceLogFieldsSchema,
} from './schemas';
import type {
  ApprovalAuditService,
  ApprovalAuditServiceDependencies,
  ApprovalRecord,
  ApprovalRecordView,
  ApprovalRole,
  AuditEvent,
  AuditEventView,
  AuditRetentionStatus,
  Result,
  ServiceError,
  ServiceErrorCode,
  ServiceLogFields,
  ServiceLogger,
  SqlExecutor,
} from './types';

export * from './types';
export * from './schemas';
export { createApprovalAuditRepository } from './repository';

const DEFAULT_AUDIT_LIST_LIMIT = 50;
const MAX_AUDIT_EXPORT_ROWS = 10000;
const DEFAULT_RETENTION_DAYS = 2555; // 7 years (NFR-033)

function validationFailure(err: ZodError): Result<never> {
  return {
    ok: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Input failed validation.',
      details: err.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join('.') : '$',
        message: issue.message,
      })),
    },
  };
}

function errorResult(
  code: ServiceErrorCode,
  message: string,
  extra?: Partial<ServiceError>,
): Result<never> {
  return {
    ok: false,
    error: {
      code,
      message,
      ...extra,
    },
  };
}

function logSafely(
  logger: ServiceLogger | undefined,
  level: 'info' | 'warn' | 'error',
  message: string,
  fields: ServiceLogFields,
): void {
  if (!logger) {
    return;
  }
  const parsed = ServiceLogFieldsSchema.safeParse(fields);
  if (parsed.success) {
    logger[level](message, parsed.data);
  }
}

/**
 * Strips restricted artifact title/content fields from serialized JSON payloads
 * so restricted artifact content never enters the audit trail (FEAT-005, NFR-034).
 */
export function redactRestrictedAuditPayload(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return value;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const strip = (node: unknown): unknown => {
      if (Array.isArray(node)) {
        return node.map(strip);
      }
      if (node !== null && typeof node === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          const lower = k.toLowerCase();
          if (lower === 'title' || lower === 'content' || lower === 'body' || lower === 'excerpt') {
            continue;
          }
          out[k] = strip(v);
        }
        return out;
      }
      return node;
    };
    return JSON.stringify(strip(parsed)).slice(0, 5000);
  } catch {
    return value;
  }
}

/**
 * Evaluates retention and legal hold status for an audit event (FEAT-005, NFR-033).
 * Audit events are append-only and never hard-deleted while under legal hold or retention.
 */
export function evaluateAuditRetention(params: {
  occurredAt: string;
  retentionDays?: number;
  legalHold: boolean;
  now?: string;
}): AuditRetentionStatus {
  const retentionDays = params.retentionDays ?? DEFAULT_RETENTION_DAYS;
  const occurredMs = Date.parse(params.occurredAt);
  const nowMs = Date.parse(params.now ?? new Date().toISOString());
  const retainUntilMs = occurredMs + retentionDays * 86_400_000;
  const retainUntil = new Date(retainUntilMs).toISOString();

  if (params.legalHold) {
    return {
      status: 'legal_hold',
      deletable: false,
      legalHold: true,
      retainUntil,
    };
  }

  return {
    status: nowMs < retainUntilMs ? 'retained' : 'eligible_for_archive',
    deletable: false,
    legalHold: false,
    retainUntil,
  };
}

function escapeCsvCell(raw: string | undefined): string {
  const value = raw ?? '';
  const formulaSafe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

/**
 * Builds an RFC 4180 CSV export of AuditEvent records containing only schema-defined
 * audit fields and Atlassian account IDs (never names, emails, or extra personal data) (FEAT-005).
 */
export function buildAuditCsv(events: readonly AuditEventView[]): string {
  const header = [
    'id',
    'changeId',
    'actorId',
    'action',
    'targetType',
    'targetId',
    'beforeValue',
    'afterValue',
    'reason',
    'correlationId',
    'occurredAt',
  ].join(',');

  const rows = events.map((event) =>
    [
      escapeCsvCell(event.id),
      escapeCsvCell(event.changeId),
      escapeCsvCell(event.actorId),
      escapeCsvCell(event.action),
      escapeCsvCell(event.targetType),
      escapeCsvCell(event.targetId),
      escapeCsvCell(event.redacted ? '[REDACTED]' : event.beforeValue),
      escapeCsvCell(event.redacted ? '[REDACTED]' : event.afterValue),
      escapeCsvCell(event.redacted ? '[REDACTED]' : event.reason),
      escapeCsvCell(event.correlationId),
      escapeCsvCell(event.occurredAt),
    ].join(','),
  );

  return [header, ...rows].join('\r\n');
}

class AuditWriteError extends Error {
  constructor(cause: unknown) {
    super('Audit store is unavailable; privileged action blocked.', { cause });
    this.name = 'AuditWriteError';
  }
}

/**
 * Approval and Audit Trail Service (`FEAT-005`, `NFR-010`, `NFR-021`, `NFR-024`, `NFR-033`, `NFR-034`).
 */
export function createApprovalAuditService(
  deps: ApprovalAuditServiceDependencies,
): ApprovalAuditService {
  const repo = createApprovalAuditRepository(deps.db);
  const now = deps.now ?? (() => new Date().toISOString());
  const generateId = deps.generateId ?? (() => randomUUID());

  async function appendEventInternal(
    cloudId: string,
    event: AuditEvent,
    tx: SqlExecutor,
  ): Promise<void> {
    try {
      await repo.insertAuditEvent(cloudId, event, tx);
    } catch (err) {
      throw new AuditWriteError(err);
    }
  }

  return {
    async recordApproval(input) {
      const parsed = RecordApprovalInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const startMs = Date.now();

      // Verify change exists if changePacketPort is wired
      let previousChangeStatus: string | undefined;
      if (deps.changePacketPort) {
        const changeRes = await deps.changePacketPort.getChange({
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          changeId: data.changeId,
        });
        if (!changeRes.ok) {
          return changeRes;
        }
        previousChangeStatus = changeRes.value.status;
      }

      // Resolve packet and packetVersion
      let resolvedPacketId = data.packetId;
      let resolvedPacketVersion = data.packetVersion;

      if (resolvedPacketId && deps.changePacketPort?.getPacket) {
        const pktRes = await deps.changePacketPort.getPacket({
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          packetId: resolvedPacketId,
        });
        if (!pktRes.ok) {
          return pktRes;
        }
        if (pktRes.value.changeId !== data.changeId) {
          return errorResult('NOT_FOUND', 'Packet does not belong to this change.');
        }
        if (pktRes.value.status === 'superseded') {
          return errorResult('CONFLICT', 'Cannot record an approval against a superseded packet.');
        }
        if (resolvedPacketVersion !== undefined && resolvedPacketVersion !== pktRes.value.version) {
          return errorResult('CONFLICT', 'Packet version does not match the referenced packet.');
        }
        resolvedPacketVersion = pktRes.value.version;
      } else if (!resolvedPacketId && deps.changePacketPort?.listPackets) {
        const pktsRes = await deps.changePacketPort.listPackets({
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          changeId: data.changeId,
        });
        if (!pktsRes.ok) {
          return pktsRes;
        }
        const target =
          resolvedPacketVersion !== undefined
            ? pktsRes.value.find((p) => p.version === resolvedPacketVersion)
            : (pktsRes.value.find((p) => p.status === 'issued') ?? pktsRes.value[0]);

        if (target) {
          if (target.status === 'superseded') {
            return errorResult(
              'CONFLICT',
              'Cannot record an approval against a superseded packet.',
            );
          }
          resolvedPacketId = target.id;
          resolvedPacketVersion = target.version;
        }
      }

      const packetVersion = resolvedPacketVersion ?? 1;
      const normalizedComment =
        data.comment !== undefined && data.comment.trim().length > 0
          ? data.comment.trim()
          : undefined;

      try {
        const txResult = await deps.db.withTransaction(async (tx) => {
          const existing = await repo.findApprovalByKey(
            {
              cloudId: data.cloudId,
              changeId: data.changeId,
              packetVersion,
              approverId: data.actorId,
              role: data.role,
            },
            tx,
          );

          if (existing) {
            const sameDecision = existing.decision === data.decision;
            const sameComment = (existing.comment ?? undefined) === normalizedComment;
            if (sameDecision && sameComment) {
              return {
                kind: 'deduplicated' as const,
                approval: existing,
              };
            }

            // Attempt to modify an already-recorded approval: block & audit (FEAT-005)
            const timestamp = now();
            const blockedEvent: AuditEvent = {
              id: generateId(),
              changeId: data.changeId,
              actorId: data.actorId,
              action: 'permission_denied',
              targetType: resolvedPacketId ? 'packet' : 'change',
              targetId: resolvedPacketId ?? data.changeId,
              beforeValue: JSON.stringify({
                approvalId: existing.id,
                role: existing.role,
                decision: existing.decision,
                packetVersion: existing.packetVersion,
              }),
              afterValue: JSON.stringify({
                attemptedDecision: data.decision,
                role: data.role,
                packetVersion,
              }),
              reason: 'Attempted to modify an immutable approval record.',
              correlationId: data.correlationId,
              occurredAt: timestamp,
            };
            await appendEventInternal(data.cloudId, blockedEvent, tx);
            return { kind: 'conflict' as const };
          }

          const timestamp = now();
          const approval: ApprovalRecord = {
            id: generateId(),
            changeId: data.changeId,
            ...(resolvedPacketId ? { packetId: resolvedPacketId } : {}),
            approverId: data.actorId,
            role: data.role,
            decision: data.decision,
            ...(normalizedComment !== undefined ? { comment: normalizedComment } : {}),
            decidedAt: timestamp,
            packetVersion,
            createdAt: timestamp,
          };

          await repo.insertApproval(data.cloudId, approval, tx);

          let changeStatusUpdatedTo: 'in_review' | 'approved' | undefined;
          if (data.decision === 'rejected') {
            if (deps.changePacketPort?.returnChangeToInReview) {
              await deps.changePacketPort.returnChangeToInReview(tx, {
                cloudId: data.cloudId,
                changeId: data.changeId,
                updatedAt: timestamp,
              });
            } else {
              await repo.returnChangeToInReview(data.cloudId, data.changeId, timestamp, tx);
            }
            changeStatusUpdatedTo = 'in_review';
          } else if (data.decision === 'approved') {
            const requiredRoles = await repo.getPacketRequiredRoles(
              data.cloudId,
              data.changeId,
              packetVersion,
              tx,
            );
            const mandatoryRoles = requiredRoles.filter((r) => r.required).map((r) => r.role);
            if (mandatoryRoles.length > 0) {
              const allForVersion = await repo.listApprovals(
                {
                  cloudId: data.cloudId,
                  changeId: data.changeId,
                  packetVersion,
                },
                tx,
              );
              const latestDecisionByRole = new Map<string, string>();
              for (const entry of allForVersion) {
                latestDecisionByRole.set(entry.role, entry.decision);
              }
              if (
                mandatoryRoles.every(
                  (role) => latestDecisionByRole.get(role as ApprovalRole) === 'approved',
                )
              ) {
                await repo.markChangeApproved(data.cloudId, data.changeId, timestamp, tx);
                changeStatusUpdatedTo = 'approved';
              }
            }
          }

          const auditEvent: AuditEvent = {
            id: generateId(),
            changeId: data.changeId,
            actorId: data.actorId,
            action: 'approval_recorded',
            targetType: resolvedPacketId ? 'packet' : 'change',
            targetId: resolvedPacketId ?? data.changeId,
            ...(previousChangeStatus !== undefined
              ? { beforeValue: JSON.stringify({ changeStatus: previousChangeStatus }) }
              : {}),
            afterValue: JSON.stringify({
              approvalId: approval.id,
              role: approval.role,
              decision: approval.decision,
              packetVersion: approval.packetVersion,
              ...(changeStatusUpdatedTo ? { changeStatus: changeStatusUpdatedTo } : {}),
            }),
            ...(normalizedComment !== undefined ? { reason: normalizedComment } : {}),
            correlationId: data.correlationId,
            occurredAt: timestamp,
          };

          await appendEventInternal(data.cloudId, auditEvent, tx);

          return {
            kind: 'created' as const,
            approval,
            changeStatusUpdated: Boolean(changeStatusUpdatedTo),
            auditEventId: auditEvent.id,
          };
        });

        if (txResult.kind === 'conflict') {
          logSafely(deps.logger, 'warn', 'Blocked attempt to modify recorded approval', {
            correlationId: data.correlationId,
            cloudId: data.cloudId,
            service: 'approval-audit',
            operation: 'recordApproval',
            outcome: 'error',
            errorCode: 'CONFLICT',
            durationMs: Date.now() - startMs,
          });
          return errorResult(
            'CONFLICT',
            'A different approval decision has already been recorded for this role and packet version.',
          );
        }

        if (txResult.kind === 'deduplicated') {
          logSafely(deps.logger, 'info', 'Idempotent approval replay', {
            correlationId: data.correlationId,
            cloudId: data.cloudId,
            service: 'approval-audit',
            operation: 'recordApproval',
            outcome: 'success',
            durationMs: Date.now() - startMs,
          });
          return {
            ok: true,
            value: {
              approval: txResult.approval,
              deduplicated: true,
              changeStatusUpdated: false,
              auditEventId: null,
            },
          };
        }

        // FEAT-012: a recorded decision notifies at the moment it happens.
        // A notification failure never blocks or reverses the audited decision.
        if (deps.notifications) {
          try {
            await deps.notifications.approvalDecisionRecorded({
              cloudId: data.cloudId,
              correlationId: data.correlationId,
              changeId: data.changeId,
              approvalId: txResult.approval.id,
              ...(txResult.approval.packetId ? { packetId: txResult.approval.packetId } : {}),
            });
          } catch {
            // The decision and its audit event are already committed.
          }
        }

        if (txResult.approval.packetId) {
          await emitSafely(deps.analytics, {
            cloudId: data.cloudId,
            correlationId: data.correlationId,
            actorId: data.actorId,
            eventId: `approval-recorded:${txResult.approval.id}`,
            event: {
              name: 'approval_recorded',
              payload: {
                change_id: data.changeId,
                packet_id: txResult.approval.packetId,
                packet_version: txResult.approval.packetVersion,
                role: txResult.approval.role,
                decision: txResult.approval.decision,
                condition_present: Boolean(txResult.approval.comment?.trim()),
              },
            },
          });
        }

        logSafely(deps.logger, 'info', 'Approval recorded with audit event', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'approval-audit',
          operation: 'recordApproval',
          outcome: 'success',
          durationMs: Date.now() - startMs,
        });
        return {
          ok: true,
          value: {
            approval: txResult.approval,
            deduplicated: false,
            changeStatusUpdated: txResult.changeStatusUpdated,
            auditEventId: txResult.auditEventId,
          },
        };
      } catch (err) {
        if (err instanceof AuditWriteError) {
          logSafely(deps.logger, 'error', 'Audit store unavailable during recordApproval', {
            correlationId: data.correlationId,
            cloudId: data.cloudId,
            service: 'approval-audit',
            operation: 'recordApproval',
            outcome: 'error',
            errorCode: 'AUDIT_UNAVAILABLE',
            durationMs: Date.now() - startMs,
          });
          return errorResult(
            'AUDIT_UNAVAILABLE',
            'Approval actions are temporarily unavailable because the audit store could not record the event.',
          );
        }
        return errorResult('INTERNAL_ERROR', 'Failed to record approval decision.');
      }
    },

    async listApprovals(input) {
      const parsed = ListApprovalsInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      let projectId: string | undefined;
      if (deps.changePacketPort) {
        const changeRes = await deps.changePacketPort.getChange({
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          changeId: data.changeId,
        });
        if (!changeRes.ok) {
          return changeRes;
        }
        projectId = changeRes.value.projectId;
      }

      const records = await repo.listApprovals({
        cloudId: data.cloudId,
        changeId: data.changeId,
        packetId: data.packetId,
        packetVersion: data.packetVersion,
      });

      const items: ApprovalRecordView[] = [];
      for (const record of records) {
        let isFormerApprover = false;
        if (deps.membershipPort && projectId) {
          try {
            const isMember = await deps.membershipPort.isProjectMember({
              cloudId: data.cloudId,
              correlationId: data.correlationId,
              projectId,
              accountId: record.approverId,
            });
            isFormerApprover = !isMember;
          } catch {
            isFormerApprover = false;
          }
        }
        items.push({
          ...record,
          isFormerApprover,
        });
      }

      return {
        ok: true,
        value: {
          items,
          total: items.length,
        },
      };
    },

    async attemptEditApproval(input) {
      const parsed = MutateApprovalAttemptInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const existing = await repo.findApprovalById(data.cloudId, data.approvalId);
      if (!existing) {
        return errorResult('NOT_FOUND', 'Approval record not found.');
      }

      const event: AuditEvent = {
        id: generateId(),
        changeId: existing.changeId,
        actorId: data.actorId,
        action: 'permission_denied',
        targetType: existing.packetId ? 'packet' : 'change',
        targetId: existing.packetId ?? existing.changeId,
        beforeValue: JSON.stringify({
          approvalId: existing.id,
          role: existing.role,
          decision: existing.decision,
          packetVersion: existing.packetVersion,
        }),
        reason: data.reason ?? 'Blocked attempt to edit an immutable approval record.',
        correlationId: data.correlationId,
        occurredAt: now(),
      };

      try {
        await repo.insertAuditEvent(data.cloudId, event);
      } catch {
        return errorResult(
          'AUDIT_UNAVAILABLE',
          'Audit store is unavailable; mutation attempt could not be logged.',
        );
      }

      return errorResult('FORBIDDEN', 'Recorded approvals are immutable and cannot be edited.');
    },

    async attemptDeleteApproval(input) {
      const parsed = MutateApprovalAttemptInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const existing = await repo.findApprovalById(data.cloudId, data.approvalId);
      if (!existing) {
        return errorResult('NOT_FOUND', 'Approval record not found.');
      }

      const event: AuditEvent = {
        id: generateId(),
        changeId: existing.changeId,
        actorId: data.actorId,
        action: 'permission_denied',
        targetType: existing.packetId ? 'packet' : 'change',
        targetId: existing.packetId ?? existing.changeId,
        beforeValue: JSON.stringify({
          approvalId: existing.id,
          role: existing.role,
          decision: existing.decision,
          packetVersion: existing.packetVersion,
        }),
        reason: data.reason ?? 'Blocked attempt to delete an immutable approval record.',
        correlationId: data.correlationId,
        occurredAt: now(),
      };

      try {
        await repo.insertAuditEvent(data.cloudId, event);
      } catch {
        return errorResult(
          'AUDIT_UNAVAILABLE',
          'Audit store is unavailable; deletion attempt could not be logged.',
        );
      }

      return errorResult('FORBIDDEN', 'Recorded approvals are immutable and cannot be deleted.');
    },

    async appendAuditEvent(input, tx) {
      const parsed = AppendAuditEventInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      const sanitize = data.targetType === 'artifact' || data.action === 'access_status_changed';

      const event: AuditEvent = {
        id: generateId(),
        ...(data.changeId ? { changeId: data.changeId } : {}),
        actorId: data.actorId,
        action: data.action,
        targetType: data.targetType,
        targetId: data.targetId,
        ...(data.beforeValue !== undefined
          ? {
              beforeValue: sanitize
                ? redactRestrictedAuditPayload(data.beforeValue)
                : data.beforeValue,
            }
          : {}),
        ...(data.afterValue !== undefined
          ? {
              afterValue: sanitize
                ? redactRestrictedAuditPayload(data.afterValue)
                : data.afterValue,
            }
          : {}),
        ...(data.reason !== undefined ? { reason: data.reason } : {}),
        correlationId: data.correlationId,
        occurredAt: data.occurredAt ?? now(),
      };

      try {
        await repo.insertAuditEvent(data.cloudId, event, tx);
        return { ok: true, value: event };
      } catch {
        return errorResult(
          'AUDIT_UNAVAILABLE',
          'Audit store is unavailable; privileged action blocked.',
        );
      }
    },

    async recordAccessStatusTransition(input, tx) {
      const parsed = RecordAccessStatusTransitionInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;

      if (data.previousAccessStatus === data.newAccessStatus) {
        return { ok: true, value: null };
      }

      const event: AuditEvent = {
        id: generateId(),
        changeId: data.changeId,
        actorId: data.actorId,
        action: 'access_status_changed',
        targetType: 'artifact',
        targetId: data.artifactId,
        beforeValue: JSON.stringify({
          artifactRef: data.artifactRef,
          accessStatus: data.previousAccessStatus,
        }),
        afterValue: JSON.stringify({
          artifactRef: data.artifactRef,
          accessStatus: data.newAccessStatus,
          source: data.source,
          context: data.context,
        }),
        reason: `Access status changed from ${data.previousAccessStatus} to ${data.newAccessStatus} during ${data.source}.`,
        correlationId: data.correlationId,
        occurredAt: now(),
      };

      try {
        await repo.insertAuditEvent(data.cloudId, event, tx);
        return { ok: true, value: event };
      } catch {
        return errorResult(
          'AUDIT_UNAVAILABLE',
          'Audit store is unavailable; access status transition could not be recorded.',
        );
      }
    },

    async listAuditEvents(input) {
      const parsed = ListAuditEventsInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const limit = data.limit ?? DEFAULT_AUDIT_LIST_LIMIT;
      const offset = data.offset ?? 0;

      const { items, total } = await repo.queryAuditEvents(
        {
          cloudId: data.cloudId,
          changeId: data.changeId,
          actorId: data.actorId,
          action: data.action,
          targetType: data.targetType,
          targetId: data.targetId,
          fromOccurredAt: data.fromOccurredAt,
          toOccurredAt: data.toOccurredAt,
          search: data.search,
        },
        { limit, offset },
      );

      let unreadableArtifactIds: ReadonlySet<string> = new Set();
      if (deps.artifactVisibilityPort) {
        unreadableArtifactIds = await deps.artifactVisibilityPort.getUnreadableArtifactIds({
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          changeId: data.changeId,
        });
      }

      const views: AuditEventView[] = items.map((event) => {
        const redacted =
          event.targetType === 'artifact' && unreadableArtifactIds.has(event.targetId);
        if (!redacted) {
          return { ...event, redacted: false };
        }
        return {
          ...event,
          beforeValue: undefined,
          afterValue: undefined,
          reason: undefined,
          redacted: true,
        };
      });

      return {
        ok: true,
        value: {
          items: views,
          total,
          limit,
          offset,
        },
      };
    },

    async exportAuditCsv(input) {
      const parsed = ExportAuditCsvInputSchema.safeParse(input);
      if (!parsed.success) {
        return validationFailure(parsed.error);
      }
      const data = parsed.data;
      const startMs = Date.now();

      const events = await repo.listAllAuditEventsForExport(
        {
          cloudId: data.cloudId,
          changeId: data.changeId,
          actorId: data.actorFilter,
          action: data.action,
          targetType: data.targetType,
          targetId: data.targetId,
          fromOccurredAt: data.fromOccurredAt,
          toOccurredAt: data.toOccurredAt,
          search: data.search,
        },
        MAX_AUDIT_EXPORT_ROWS,
      );

      let unreadableArtifactIds: ReadonlySet<string> = new Set();
      if (deps.artifactVisibilityPort) {
        unreadableArtifactIds = await deps.artifactVisibilityPort.getUnreadableArtifactIds({
          cloudId: data.cloudId,
          correlationId: data.correlationId,
          changeId: data.changeId,
        });
      }

      const views: AuditEventView[] = events.map((event) => {
        const redacted =
          event.targetType === 'artifact' && unreadableArtifactIds.has(event.targetId);
        return { ...event, redacted };
      });

      const csv = buildAuditCsv(views);
      const exportAuditEvent: AuditEvent = {
        id: generateId(),
        ...(data.changeId ? { changeId: data.changeId } : {}),
        actorId: data.actorId,
        action: 'export_generated',
        targetType: data.changeId ? 'change' : 'config',
        targetId: data.changeId ?? 'audit-trail',
        afterValue: JSON.stringify({ format: 'csv', rowCount: views.length }),
        correlationId: data.correlationId,
        occurredAt: now(),
      };

      try {
        await repo.insertAuditEvent(data.cloudId, exportAuditEvent);
      } catch {
        logSafely(deps.logger, 'error', 'Audit store unavailable during exportAuditCsv', {
          correlationId: data.correlationId,
          cloudId: data.cloudId,
          service: 'approval-audit',
          operation: 'exportAuditCsv',
          outcome: 'error',
          errorCode: 'AUDIT_UNAVAILABLE',
          durationMs: Date.now() - startMs,
        });
        return errorResult(
          'AUDIT_UNAVAILABLE',
          'Audit export is temporarily unavailable because the audit store could not record the export event.',
        );
      }

      const filename = data.changeId
        ? `changeproof-audit-${data.changeId}.csv`
        : 'changeproof-audit-trail.csv';

      logSafely(deps.logger, 'info', 'Audit CSV exported', {
        correlationId: data.correlationId,
        cloudId: data.cloudId,
        service: 'approval-audit',
        operation: 'exportAuditCsv',
        outcome: 'success',
        count: views.length,
        durationMs: Date.now() - startMs,
      });

      return {
        ok: true,
        value: {
          csv,
          filename,
          rowCount: views.length,
          auditEventId: exportAuditEvent.id,
        },
      };
    },
  };
}
