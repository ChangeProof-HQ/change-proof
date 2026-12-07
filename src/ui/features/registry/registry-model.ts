import type { StatusBadgeVariant } from '../../components/StatusBadge';
import type { SelectOption } from '../../components/Select';
import {
  CertificationTypeSchema,
  ClearCertificationDocumentInputSchema,
  CreateCertificationInputSchema,
  CreatePartInputSchema,
  CreateSupplierInputSchema,
  DocumentIssueSchema,
  DuplicateStrategySchema,
  FlagCertificationDocumentInputSchema,
  LinkSupplierInputSchema,
  PartLifecycleStatusSchema,
  PartSupplierRoleSchema,
  RenewCertificationInputSchema,
  SupplierRiskTierSchema,
  SupplierStatusSchema,
  AttachPartBackingInputSchema,
  AttachSupplierBackingInputSchema,
  type Backing,
  type BackingReachability,
  type BackingReference,
  type CertificationRecord,
  type CertificationScope,
  type CertificationStatus,
  type CertificationType,
  type CsvImportSummary,
  type DocumentIssue,
  type DuplicateStrategy,
  type PartLifecycleStatus,
  type PartRecord,
  type PartSupplierRole,
  type RegistryEntityType,
  type SupplierRecord,
  type SupplierRiskTier,
  type SupplierStatus,
  type WatchlistItem,
} from '../../api/schemas';
import { formatLabel } from '../../lib/format';

/** URL-owned tab values for the Registry screen (04-registry.md). */
export const REGISTRY_TABS = [
  { value: 'parts', label: 'Parts' },
  { value: 'suppliers', label: 'Suppliers' },
  { value: 'certifications', label: 'Certifications' },
] as const;

export type RegistryTab = (typeof REGISTRY_TABS)[number]['value'];

export const PART_LIFECYCLE_OPTIONS: readonly SelectOption[] =
  PartLifecycleStatusSchema.options.map((value) => ({ value, label: formatLabel(value) }));

export const SUPPLIER_STATUS_OPTIONS: readonly SelectOption[] = SupplierStatusSchema.options.map(
  (value) => ({ value, label: formatLabel(value) }),
);

export const SUPPLIER_RISK_OPTIONS: readonly SelectOption[] = SupplierRiskTierSchema.options.map(
  (value) => ({ value, label: `${formatLabel(value)} risk` }),
);

export const PART_SUPPLIER_ROLE_OPTIONS: readonly SelectOption[] =
  PartSupplierRoleSchema.options.map((value) => ({ value, label: formatLabel(value) }));

const CERTIFICATION_TYPE_LABELS: Record<CertificationType, string> = {
  iso_9001: 'ISO 9001',
  iatf_16949: 'IATF 16949',
  as9100: 'AS9100',
  iso_13485: 'ISO 13485',
  ul: 'UL',
  ce: 'CE',
  rohs: 'RoHS',
  reach: 'REACH',
  insurance: 'Insurance',
  cybersecurity: 'Cybersecurity',
  other: 'Other',
};

/** Industry labels for certificate types, which are acronyms rather than title-case words. */
export function certificationTypeLabel(type: CertificationType): string {
  return CERTIFICATION_TYPE_LABELS[type] ?? formatLabel(type);
}

export const CERTIFICATION_TYPE_OPTIONS: readonly SelectOption[] =
  CertificationTypeSchema.options.map((value) => ({
    value,
    label: certificationTypeLabel(value),
  }));

export const CERTIFICATION_SCOPE_OPTIONS: readonly SelectOption[] = [
  { value: 'supplier', label: 'Supplier' },
  { value: 'part', label: 'Part' },
  { value: 'process', label: 'Process' },
];

export const CERTIFICATION_SCOPE_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: '', label: 'All scopes' },
  ...CERTIFICATION_SCOPE_OPTIONS,
];

export const CERTIFICATION_STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: '', label: 'All statuses' },
  { value: 'expiring', label: 'Expiring' },
  { value: 'expired', label: 'Expired' },
  { value: 'valid', label: 'Valid' },
  { value: 'unverified', label: 'Unverified' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'missing', label: 'Missing' },
  { value: 'incorrect', label: 'Incorrect document' },
];

const DOCUMENT_ISSUE_LABELS: Record<DocumentIssue, string> = {
  wrong_supplier: 'Wrong supplier',
  wrong_part: 'Wrong part',
  wrong_facility: 'Wrong facility',
  wrong_certification_type: 'Wrong certification type',
  unreadable_evidence: 'Unreadable evidence',
  other: 'Other',
};

export const DOCUMENT_ISSUE_OPTIONS: readonly SelectOption[] = DocumentIssueSchema.options.map(
  (value) => ({ value, label: DOCUMENT_ISSUE_LABELS[value] ?? formatLabel(value) }),
);

export function documentIssueLabel(issue: DocumentIssue): string {
  return DOCUMENT_ISSUE_LABELS[issue] ?? formatLabel(issue);
}

export const PART_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: '', label: 'All lifecycle states' },
  ...PART_LIFECYCLE_OPTIONS,
];

export const SUPPLIER_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: '', label: 'All supplier statuses' },
  ...SUPPLIER_STATUS_OPTIONS,
];

export const CSV_HEADER_TEMPLATES: Record<RegistryEntityType, string> = {
  part: 'partNumber,name,lifecycleStatus,ownerId,description',
  supplier: 'supplierCode,name,status,riskTier,ownerId,contactName,contactEmail',
  certification:
    'certificationType,certificateNumber,scope,partId,supplierId,issuedAt,expiresAt,status,evidenceUrl',
};

export const CSV_ENTITY_LABELS: Record<RegistryEntityType, string> = {
  part: 'parts',
  supplier: 'suppliers',
  certification: 'certifications',
};

/** Idempotency key for a registry mutation (resolvers replay the completed result). */
export function newRegistryIdempotencyKey(scope: string): string {
  return `registry-${scope}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function fieldErrors(result: {
  success: boolean;
  error?: { issues: Array<{ path: PropertyKey[]; message: string }> };
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (result.success || !result.error) {
    return errors;
  }
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

export interface PartSupplierDraftItem {
  supplierId: string;
  role: PartSupplierRole;
}

export interface PartDraft {
  partNumber: string;
  name: string;
  description: string;
  lifecycleStatus: PartLifecycleStatus;
  ownerId: string;
}

export function createPartDraft(ownerId: string): PartDraft {
  return {
    partNumber: '',
    name: '',
    description: '',
    lifecycleStatus: 'active',
    ownerId,
  };
}

export function createPartDraftFromRecord(part: PartRecord): PartDraft {
  return {
    partNumber: part.partNumber,
    name: part.name,
    description: part.description ?? '',
    lifecycleStatus: part.lifecycleStatus,
    ownerId: part.ownerId,
  };
}

export function validatePartDraft(draft: PartDraft): Record<string, string> {
  return fieldErrors(
    CreatePartInputSchema.safeParse({
      partNumber: draft.partNumber,
      name: draft.name,
      description: draft.description.trim() || undefined,
      lifecycleStatus: draft.lifecycleStatus,
      ownerId: draft.ownerId,
    }),
  );
}

export interface SupplierDraft {
  supplierCode: string;
  name: string;
  status: SupplierStatus;
  riskTier: SupplierRiskTier;
  ownerId: string;
  contactName: string;
  contactEmail: string;
}

export function createSupplierDraft(ownerId: string): SupplierDraft {
  return {
    supplierCode: '',
    name: '',
    status: 'approved',
    riskTier: 'medium',
    ownerId,
    contactName: '',
    contactEmail: '',
  };
}

export function createSupplierDraftFromRecord(supplier: SupplierRecord): SupplierDraft {
  return {
    supplierCode: supplier.supplierCode,
    name: supplier.name,
    status: supplier.status,
    riskTier: supplier.riskTier,
    ownerId: supplier.ownerId,
    contactName: supplier.contactName ?? '',
    contactEmail: supplier.contactEmail ?? '',
  };
}

export function validateSupplierDraft(draft: SupplierDraft): Record<string, string> {
  return fieldErrors(
    CreateSupplierInputSchema.safeParse({
      supplierCode: draft.supplierCode,
      name: draft.name,
      status: draft.status,
      riskTier: draft.riskTier,
      ownerId: draft.ownerId,
      contactName: draft.contactName.trim() || undefined,
      contactEmail: draft.contactEmail.trim() || undefined,
    }),
  );
}

/** Editable Jira/Confluence references for the attach-backing modal (FEAT-009). */
export interface SupplierBackingDraft {
  jiraIssueKey: string;
  confluencePageId: string;
}

export function createSupplierBackingDraft(backing?: Backing | null): SupplierBackingDraft {
  const references = backing?.references ?? [];
  return {
    jiraIssueKey: references.find((reference) => reference.target === 'jira')?.reference ?? '',
    confluencePageId:
      references.find((reference) => reference.target === 'confluence')?.reference ?? '',
  };
}

/**
 * Validates the attach form with the same boundary schema the client sends. An emptied
 * field clears that reference; leaving both empty is a validation error.
 */
export function validateSupplierBackingDraft(draft: SupplierBackingDraft): Record<string, string> {
  const jiraIssueKey = draft.jiraIssueKey.trim();
  const confluencePageId = draft.confluencePageId.trim();
  return fieldErrors(
    AttachSupplierBackingInputSchema.safeParse({
      supplierId: 'draft',
      jiraIssueKey: jiraIssueKey || null,
      confluencePageId: confluencePageId || null,
    }),
  );
}

/** Applies the same attach rules to a part's backing references (FEAT-009). */
export function validatePartBackingDraft(draft: SupplierBackingDraft): Record<string, string> {
  const jiraIssueKey = draft.jiraIssueKey.trim();
  const confluencePageId = draft.confluencePageId.trim();
  return fieldErrors(
    AttachPartBackingInputSchema.safeParse({
      partId: 'draft',
      jiraIssueKey: jiraIssueKey || null,
      confluencePageId: confluencePageId || null,
    }),
  );
}

export function backingTargetLabel(target: BackingReference['target']): string {
  return target === 'jira' ? 'Jira issue' : 'Confluence page';
}

export function backingReachabilityBadge(reachability: BackingReachability): StatusBadgeVariant {
  switch (reachability) {
    case 'available':
      return 'complete';
    case 'missing':
      return 'missing';
    case 'restricted':
      return 'restricted';
    case 'unknown':
    default:
      return 'access-unknown';
  }
}

export function backingReachabilityLabel(reachability: BackingReachability): string {
  switch (reachability) {
    case 'available':
      return 'Available';
    case 'missing':
      return 'Missing';
    case 'restricted':
      return 'Restricted';
    case 'unknown':
    default:
      return 'Access unknown';
  }
}

export interface CertificationDraft {
  certificationType: CertificationType;
  certificateNumber: string;
  scope: CertificationScope;
  partId: string;
  supplierId: string;
  issuedAt: string;
  expiresAt: string;
  evidenceUrl: string;
}

export interface CertificationTargetInit {
  scope: CertificationScope;
  partId?: string;
  supplierId?: string;
}

export function createCertificationDraft(initial?: CertificationTargetInit): CertificationDraft {
  return {
    certificationType: 'iso_9001',
    certificateNumber: '',
    scope: initial?.scope ?? 'supplier',
    partId: initial?.partId ?? '',
    supplierId: initial?.supplierId ?? '',
    issuedAt: '',
    expiresAt: '',
    evidenceUrl: '',
  };
}

export function createCertificationDraftFromRecord(
  certification: CertificationRecord,
): CertificationDraft {
  return {
    certificationType: certification.certificationType,
    certificateNumber: certification.certificateNumber,
    scope: certification.scope,
    partId: certification.partId ?? '',
    supplierId: certification.supplierId ?? '',
    issuedAt: certification.issuedAt,
    expiresAt: certification.expiresAt,
    evidenceUrl: certification.evidenceUrl ?? '',
  };
}

export function validateCertificationDraft(draft: CertificationDraft): Record<string, string> {
  return fieldErrors(
    CreateCertificationInputSchema.safeParse({
      certificationType: draft.certificationType,
      certificateNumber: draft.certificateNumber,
      scope: draft.scope,
      ...(draft.scope === 'part' && draft.partId ? { partId: draft.partId } : {}),
      ...(draft.scope === 'supplier' && draft.supplierId ? { supplierId: draft.supplierId } : {}),
      issuedAt: draft.issuedAt,
      expiresAt: draft.expiresAt,
      ...(draft.evidenceUrl.trim() ? { evidenceUrl: draft.evidenceUrl.trim() } : {}),
    }),
  );
}

export interface RenewalDraft {
  certificateNumber: string;
  issuedAt: string;
  expiresAt: string;
  evidenceUrl: string;
}

export function createRenewalDraft(certification: CertificationRecord): RenewalDraft {
  return {
    certificateNumber: certification.certificateNumber,
    issuedAt: todayIso(),
    expiresAt: '',
    evidenceUrl: '',
  };
}

export function validateRenewalDraft(draft: RenewalDraft): Record<string, string> {
  return fieldErrors(
    RenewCertificationInputSchema.safeParse({
      certificationId: 'draft',
      certificateNumber: draft.certificateNumber,
      issuedAt: draft.issuedAt,
      expiresAt: draft.expiresAt,
      evidenceUrl: draft.evidenceUrl,
    }),
  );
}

export interface FlagDocumentDraft {
  documentIssue: DocumentIssue;
  documentIssueNote: string;
}

export function createFlagDocumentDraft(): FlagDocumentDraft {
  return { documentIssue: 'wrong_supplier', documentIssueNote: '' };
}

export function validateFlagDocumentDraft(draft: FlagDocumentDraft): Record<string, string> {
  return fieldErrors(
    FlagCertificationDocumentInputSchema.safeParse({
      certificationId: 'draft',
      documentIssue: draft.documentIssue,
      ...(draft.documentIssueNote.trim()
        ? { documentIssueNote: draft.documentIssueNote.trim() }
        : {}),
    }),
  );
}

export interface ClearDocumentDraft {
  evidenceUrl: string;
}

export function createClearDocumentDraft(): ClearDocumentDraft {
  return { evidenceUrl: '' };
}

/** Clearing keeps the flag set unless replacement evidence differs from what was flagged. */
export function validateClearDocumentDraft(
  draft: ClearDocumentDraft,
  currentEvidenceUrl?: string,
): Record<string, string> {
  const errors = fieldErrors(
    ClearCertificationDocumentInputSchema.safeParse({
      certificationId: 'draft',
      evidenceUrl: draft.evidenceUrl.trim(),
    }),
  );
  if (
    !errors.evidenceUrl &&
    currentEvidenceUrl &&
    draft.evidenceUrl.trim() === currentEvidenceUrl
  ) {
    errors.evidenceUrl = 'The replacement evidence must differ from the flagged evidence.';
  }
  return errors;
}

export interface LinkSupplierDraft {
  supplierId: string;
  role: PartSupplierRole;
  status: 'active' | 'inactive';
  approvedAt: string;
}

export function createLinkSupplierDraft(): LinkSupplierDraft {
  return { supplierId: '', role: 'secondary', status: 'active', approvedAt: todayIso() };
}

export function validateLinkSupplierDraft(
  partId: string,
  draft: LinkSupplierDraft,
): Record<string, string> {
  return fieldErrors(
    LinkSupplierInputSchema.safeParse({
      partId,
      supplierId: draft.supplierId,
      role: draft.role,
      status: draft.status,
      ...(draft.approvedAt.trim() ? { approvedAt: draft.approvedAt } : {}),
    }),
  );
}

export function parseDuplicateStrategy(value: string): DuplicateStrategy {
  return DuplicateStrategySchema.catch('reject').parse(value);
}

/** True when a CSV summary rejected duplicate keys and offers merge or link (FEAT-009). */
export function hasDuplicateRowErrors(summary: CsvImportSummary | null): boolean {
  return Boolean(
    summary?.errors.some((error) => /already exists.*merge or link/i.test(error.message)),
  );
}

export interface CsvRowError {
  row: number;
  message: string;
}

export function duplicateRowErrors(summary: CsvImportSummary | null): CsvRowError[] {
  return (summary?.errors ?? []).filter((error) =>
    /already exists.*merge or link/i.test(error.message),
  );
}

/** Counts data rows in pasted CSV text, honouring quoted newlines (FEAT-009). */
export function countCsvDataRows(csvText: string): number {
  if (!csvText.trim()) {
    return 0;
  }
  let rows = 0;
  let inQuotes = false;
  let rowHasContent = false;
  for (let index = 0; index < csvText.length; index += 1) {
    const char = csvText[index];
    if (char === undefined) {
      continue;
    }
    if (char === '"') {
      if (inQuotes && csvText[index + 1] === '"') {
        index += 1;
        rowHasContent = true;
        continue;
      }
      inQuotes = !inQuotes;
      rowHasContent = true;
      continue;
    }
    if (!inQuotes && (char === '\n' || char === '\r')) {
      if (char === '\r' && csvText[index + 1] === '\n') {
        index += 1;
      }
      if (rowHasContent) {
        rows += 1;
      }
      rowHasContent = false;
      continue;
    }
    if (char.trim()) {
      rowHasContent = true;
    }
  }
  if (rowHasContent) {
    rows += 1;
  }
  return Math.max(0, rows - 1);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

/** Whole days from today (UTC) until an ISO date; negative when the date has passed. */
export function daysUntilDate(isoDate: string, today = todayIso()): number {
  if (!isValidCalendarDate(isoDate) || !isValidCalendarDate(today)) {
    return 0;
  }
  const target = new Date(`${isoDate}T00:00:00.000Z`).valueOf();
  const start = new Date(`${today}T00:00:00.000Z`).valueOf();
  return Math.round((target - start) / 86_400_000);
}

/** Formats a date-only value without shifting it into the previous day in local time. */
export function formatDateOnly(value: string, locale?: string): string {
  if (!isValidCalendarDate(value)) {
    return value;
  }
  return new Date(`${value}T00:00:00.000Z`).toLocaleDateString(locale, { timeZone: 'UTC' });
}

export function formatExpiry(isoDate: string, today = todayIso()): string {
  const days = daysUntilDate(isoDate, today);
  if (days < 0) {
    const overdue = Math.abs(days);
    return `Expired ${overdue} day${overdue === 1 ? '' : 's'} ago`;
  }
  if (days === 0) {
    return 'Expires today';
  }
  return `Expires in ${days} day${days === 1 ? '' : 's'}`;
}

export function certificationStatusLabel(status: CertificationStatus | 'missing'): string {
  return status === 'missing' ? 'Missing' : formatLabel(status);
}

/** Maps a certification state to the shared status badge tone (never colour alone). */
export function certificationBadgeStatus(
  status: CertificationStatus | 'missing',
): StatusBadgeVariant {
  switch (status) {
    case 'valid':
      return 'complete';
    case 'expiring':
      return 'stale';
    case 'expired':
      return 'incomplete';
    case 'revoked':
      return 'restricted';
    case 'unverified':
      return 'unverified';
    case 'missing':
      return 'missing';
    case 'superseded':
    default:
      return 'unknown';
  }
}

export function partLifecycleBadgeStatus(status: PartLifecycleStatus): StatusBadgeVariant {
  switch (status) {
    case 'active':
      return 'complete';
    case 'phase_out':
      return 'stale';
    case 'obsolete':
      return 'restricted';
    case 'prototype':
    default:
      return 'unknown';
  }
}

export function supplierStatusBadgeStatus(status: SupplierStatus): StatusBadgeVariant {
  switch (status) {
    case 'approved':
      return 'complete';
    case 'conditional':
      return 'stale';
    case 'suspended':
      return 'incomplete';
    case 'disqualified':
      return 'missing';
    default:
      return 'unknown';
  }
}

export function riskTierIcon(riskTier: SupplierRiskTier): 'risk-low' | 'risk-medium' | 'risk-high' {
  switch (riskTier) {
    case 'low':
      return 'risk-low';
    case 'high':
      return 'risk-high';
    case 'medium':
    default:
      return 'risk-medium';
  }
}

/** The scope target display for a watchlist row (supplier and part when both exist). */
export function watchlistTarget(item: WatchlistItem): string {
  if (item.supplierName && item.partNumber) {
    return `${item.supplierName} · ${item.partNumber}`;
  }
  return item.supplierName ?? item.partNumber ?? item.certification?.supplierName ?? '—';
}

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function toCsv(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  return [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsv(cell ?? '')).join(','))
    .join('\r\n');
}

export function downloadCsvFile(filename: string, csv: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function partsToCsv(
  items: ReadonlyArray<{
    partNumber: string;
    name: string;
    lifecycleStatus: string;
    ownerId: string;
  }>,
  ownerNames: Record<string, string>,
): string {
  return toCsv(
    ['Part number', 'Name', 'Lifecycle', 'Owner'],
    items.map((item) => [
      item.partNumber,
      item.name,
      formatLabel(item.lifecycleStatus),
      ownerNames[item.ownerId] ?? item.ownerId,
    ]),
  );
}

export function suppliersToCsv(
  items: ReadonlyArray<{
    supplierCode: string;
    name: string;
    status: string;
    riskTier: string;
    ownerId: string;
    contactEmail?: string;
  }>,
  ownerNames: Record<string, string>,
): string {
  return toCsv(
    ['Supplier code', 'Name', 'Status', 'Risk tier', 'Owner', 'Contact email'],
    items.map((item) => [
      item.supplierCode,
      item.name,
      formatLabel(item.status),
      formatLabel(item.riskTier),
      ownerNames[item.ownerId] ?? item.ownerId,
      item.contactEmail ?? '',
    ]),
  );
}

export function watchlistToCsv(items: readonly WatchlistItem[]): string {
  return toCsv(
    [
      'Certificate type',
      'Certificate number',
      'Scope',
      'Target',
      'Expires',
      'Status',
      'Document review',
      'Evidence',
    ],
    items.map((item) => [
      item.certification ? certificationTypeLabel(item.certification.certificationType) : '',
      item.certification?.certificateNumber ?? '',
      item.certification ? formatLabel(item.certification.scope) : '',
      watchlistTarget(item),
      item.expiresAt ?? '',
      certificationStatusLabel(item.status),
      item.documentStatus === 'incorrect' ? 'Incorrect document' : 'Accepted',
      item.certification?.evidenceUrl ?? '',
    ]),
  );
}
