import { invokeBridge } from '../../api/bridge';
import { PacketDocumentSchema, type PacketDocument } from '../../api/schemas';

export interface IssuePacketWithOverrideOptions {
  requiredRoles?: Array<{ role: string; required: boolean; assigneeId?: string }>;
  approvalDueAt?: string;
  /** FEAT-011: a stale packet may be issued only with a recorded reason. */
  staleOverrideReason: string;
}

/**
 * Issues a stale CCB packet with its recorded override reason (FEAT-011).
 *
 * The shared `CcbPacketApiClient.issuePacket` signature predates the stale-override field, so
 * this feature-level call carries it through the same bridge door and parses the response with
 * the packet boundary schema before use. The resolver writes the reason to the audit trail and
 * rejects a stale issue that omits it.
 */
export async function issuePacketWithOverride(
  changeId: string,
  packetId: string | undefined,
  options: IssuePacketWithOverrideOptions,
): Promise<PacketDocument> {
  const raw = await invokeBridge<unknown>('issuePacket', {
    changeId,
    ...(packetId ? { packetId } : {}),
    ...(options.requiredRoles ? { requiredRoles: options.requiredRoles } : {}),
    ...(options.approvalDueAt ? { approvalDueAt: options.approvalDueAt } : {}),
    staleOverrideReason: options.staleOverrideReason,
    idempotencyKey: `issue-packet-${changeId}-${packetId ?? 'latest'}-${Date.now()}`,
  });
  return PacketDocumentSchema.parse(raw);
}
