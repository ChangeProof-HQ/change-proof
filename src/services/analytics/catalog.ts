import { z } from 'zod';

/**
 * Product-event catalog declared by architecture.md (Product Events).
 *
 * Common properties live on the envelope; each entry here names only the
 * payload beyond them. Payloads are strict allowlists of record identifiers,
 * typed classifications, and measures. No title, content, comment, rationale,
 * summary, error text, certificate number, artifact reference, URL, supplier
 * contact, or other free text may appear (NFR-024, NFR-034).
 */

const IdentifierSchema = z.string().trim().min(1).max(128);
const CodeSchema = z.string().trim().min(1).max(64);

const ChangeTypeSchema = z.enum([
  'design',
  'material',
  'process',
  'supplier',
  'software',
  'documentation',
  'other',
]);

const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);

const ArtifactTypeSchema = z.enum([
  'jira_work_item',
  'confluence_page',
  'part_record',
  'supplier_record',
  'certification_record',
  'external_link',
]);

const ArtifactDispositionSchema = z.enum(['affected', 'not_affected', 'unknown', 'deferred']);

const CoverageStatusSchema = z.enum(['not_started', 'incomplete', 'complete', 'stale']);

const GapTypeSchema = z.enum([
  'unlinked_artifact',
  'missing_owner',
  'missing_evidence',
  'expiring_certification',
  'incorrect_certificate',
  'stale_document',
  'orphan_page',
  'ambiguous_link',
  'missing_disposition',
  'missing_part',
  'missing_supplier',
  'unreadable_artifact',
]);

const GapStatusSchema = z.enum(['resolved', 'accepted']);

const ApprovalRoleSchema = z.enum([
  'change_owner',
  'engineering',
  'quality',
  'manufacturing',
  'manufacturing_engineering',
  'supplier_quality',
  'document_control',
  'plant_operations',
  'compliance',
]);

const ApprovalDecisionSchema = z.enum(['approved', 'rejected', 'abstained']);

const RegistryRecordTypeSchema = z.enum([
  'part',
  'supplier',
  'part_supplier_link',
  'certification',
]);

const RegistryImportTypeSchema = z.enum(['part', 'supplier', 'part_supplier_link']);

const RegistrySourceSchema = z.enum(['manual', 'import', 'jira_sync']);

const CertificationTypeSchema = z.enum([
  'iso_9001',
  'iatf_16949',
  'as9100',
  'iso_13485',
  'ul',
  'ce',
  'rohs',
  'reach',
  'insurance',
  'cybersecurity',
  'other',
]);

const CertificationScopeSchema = z.enum(['part', 'supplier', 'process']);

const CertificationIssueSchema = z.enum([
  'wrong_supplier',
  'wrong_part',
  'wrong_facility',
  'wrong_certification_type',
  'unreadable_evidence',
  'other',
]);

const CertificationStatusSchema = z.enum([
  'valid',
  'expiring',
  'expired',
  'revoked',
  'unverified',
  'superseded',
]);

const NotificationTypeSchema = z.enum([
  'disposition_reminder',
  'disposition_overdue',
  'certification_expiring',
  'certification_renewed',
  'approval_request',
  'approval_decision',
  'drift_detected',
  'scan_complete',
]);

const NotificationChannelSchema = z.enum(['in_app', 'email']);

const AgentOutcomeSchema = z.enum(['returned', 'fallback', 'invalid_output']);

const McpToolNameSchema = z.enum(['get_change_impact', 'get_coverage']);

const EventEnvelope = <Name extends string, Payload extends z.ZodRawShape>(
  name: Name,
  payload: Payload,
) =>
  z
    .object({
      name: z.literal(name),
      payload: z.object(payload).strict(),
    })
    .strict();

export const ProductEventSchema = z.discriminatedUnion('name', [
  EventEnvelope('change_created', {
    change_id: IdentifierSchema,
    project_id: IdentifierSchema,
    change_type: ChangeTypeSchema,
    risk_level: RiskLevelSchema,
    source: z.enum(['jira_panel', 'workspace']),
  }),
  EventEnvelope('scan_started', {
    change_id: IdentifierSchema,
    run_id: IdentifierSchema,
    trigger: z.enum(['manual', 'rescan', 'scheduled']),
    scanner_version: IdentifierSchema,
  }),
  EventEnvelope('scan_completed', {
    change_id: IdentifierSchema,
    run_id: IdentifierSchema,
    status: z.enum(['complete', 'partial']),
    artifact_count: z.number().int().nonnegative(),
    gap_count: z.number().int().nonnegative(),
    coverage_percent: z.number().min(0).max(100),
    duration_ms: z.number().int().nonnegative(),
  }),
  EventEnvelope('scan_failed', {
    change_id: IdentifierSchema,
    run_id: IdentifierSchema,
    error_code: CodeSchema,
    duration_ms: z.number().int().nonnegative(),
  }),
  EventEnvelope('artifact_disposition_set', {
    change_id: IdentifierSchema,
    artifact_id: IdentifierSchema,
    artifact_type: ArtifactTypeSchema,
    disposition: ArtifactDispositionSchema,
    severity: RiskLevelSchema,
  }),
  EventEnvelope('coverage_calculated', {
    change_id: IdentifierSchema,
    run_id: IdentifierSchema,
    coverage_percent: z.number().min(0).max(100),
    coverage_status: CoverageStatusSchema,
    threshold_percent: z.number().min(0).max(100),
    artifact_count: z.number().int().nonnegative(),
    decided_count: z.number().int().nonnegative(),
    gap_count: z.number().int().nonnegative(),
  }),
  EventEnvelope('gap_resolved', {
    change_id: IdentifierSchema,
    gap_id: IdentifierSchema,
    gap_type: GapTypeSchema,
    status: GapStatusSchema,
    age_hours: z.number().int().nonnegative(),
  }),
  EventEnvelope('packet_generated', {
    change_id: IdentifierSchema,
    packet_id: IdentifierSchema,
    version: z.number().int().positive(),
    coverage_run_id: IdentifierSchema,
    open_gap_count: z.number().int().nonnegative(),
  }),
  EventEnvelope('packet_issued', {
    change_id: IdentifierSchema,
    packet_id: IdentifierSchema,
    version: z.number().int().positive(),
    required_role_count: z.number().int().nonnegative(),
    approval_due_set: z.boolean(),
  }),
  EventEnvelope('packet_exported', {
    change_id: IdentifierSchema,
    packet_id: IdentifierSchema,
    version: z.number().int().positive(),
    size_bytes: z.number().int().nonnegative(),
  }),
  EventEnvelope('approval_recorded', {
    change_id: IdentifierSchema,
    packet_id: IdentifierSchema,
    packet_version: z.number().int().positive(),
    role: ApprovalRoleSchema,
    decision: ApprovalDecisionSchema,
    condition_present: z.boolean(),
  }),
  EventEnvelope('registry_record_created', {
    record_id: IdentifierSchema,
    record_type: RegistryRecordTypeSchema,
    source: RegistrySourceSchema,
  }),
  EventEnvelope('registry_imported', {
    record_type: RegistryImportTypeSchema,
    row_count: z.number().int().nonnegative(),
    created_count: z.number().int().nonnegative(),
    updated_count: z.number().int().nonnegative(),
    rejected_count: z.number().int().nonnegative(),
    duration_ms: z.number().int().nonnegative(),
  }),
  EventEnvelope('certification_flagged', {
    certification_id: IdentifierSchema,
    certification_type: CertificationTypeSchema,
    scope: CertificationScopeSchema,
    document_issue: CertificationIssueSchema,
  }),
  EventEnvelope('certification_renewed', {
    certification_id: IdentifierSchema,
    certification_type: CertificationTypeSchema,
    scope: CertificationScopeSchema,
    previous_status: CertificationStatusSchema,
    renewed_before_expiry: z.boolean(),
  }),
  EventEnvelope('notification_delivered', {
    notification_id: IdentifierSchema,
    notification_type: NotificationTypeSchema,
    channel: NotificationChannelSchema,
    attempt_count: z.number().int().nonnegative(),
    latency_ms: z.number().int().nonnegative(),
  }),
  EventEnvelope('agent_draft_requested', {
    change_id: IdentifierSchema,
    outcome: AgentOutcomeSchema,
    citation_count: z.number().int().nonnegative(),
    latency_ms: z.number().int().nonnegative(),
    model_id: IdentifierSchema,
  }),
  EventEnvelope('mcp_tool_invoked', {
    tool_name: McpToolNameSchema,
    outcome: z.enum(['success', 'error']),
    error_code: CodeSchema.optional(),
    latency_ms: z.number().int().nonnegative(),
    result_count: z.number().int().nonnegative(),
  }),
]);

export type ProductEvent = z.infer<typeof ProductEventSchema>;

export const PRODUCT_EVENT_NAMES: readonly ProductEventNameValue[] = [
  'change_created',
  'scan_started',
  'scan_completed',
  'scan_failed',
  'artifact_disposition_set',
  'coverage_calculated',
  'gap_resolved',
  'packet_generated',
  'packet_issued',
  'packet_exported',
  'approval_recorded',
  'registry_record_created',
  'registry_imported',
  'certification_flagged',
  'certification_renewed',
  'notification_delivered',
  'agent_draft_requested',
  'mcp_tool_invoked',
] as const;

type ProductEventNameValue = ProductEvent['name'];

/**
 * Field names that would carry free text or a document reference. Comparison is
 * case-insensitive and ignores underscores, so `contact_email` and
 * `contactEmail` are both rejected.
 */
const FORBIDDEN_FIELD_KEYS = new Set(
  [
    'title',
    'description',
    'comment',
    'rationale',
    'note',
    'notes',
    'summary',
    'errorMessage',
    'errorText',
    'certificateNumber',
    'artifactRef',
    'artifactReference',
    'evidenceUrl',
    'url',
    'supplierName',
    'contactName',
    'contactEmail',
    'name',
    'content',
    'text',
    'email',
    'displayName',
    'subject',
    'body',
    'question',
    'answer',
    'reason',
    'message',
    'freeText',
    'noteText',
  ].map(normalizeFieldKey),
);

function normalizeFieldKey(key: string): string {
  return key.replace(/_/g, '').toLowerCase();
}

/**
 * Returns the first forbidden field path in a payload, or null when the payload
 * contains only identifiers, classifications, and measures.
 */
export function findForbiddenField(value: unknown, path = 'payload'): string | null {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findForbiddenField(value[index], `${path}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== 'object') {
    return null;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_FIELD_KEYS.has(normalizeFieldKey(key))) {
      return `${path}.${key}`;
    }
    const found = findForbiddenField(nested, `${path}.${key}`);
    if (found) return found;
  }
  return null;
}
