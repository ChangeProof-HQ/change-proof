import type { CertificationRecord, CertificationStatus } from './types';

/**
 * Effective certificate state and derived watchlist facts.
 * Specs: FEAT-010 (expiry warning window, Unverified cannot clear a gap,
 *        Expired makes the linked supplier At risk).
 */

const MS_PER_DAY = 86_400_000;

export function addDays(dateOnly: string, days: number): string {
  const start = new Date(`${dateOnly}T00:00:00.000Z`);
  return new Date(start.valueOf() + days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function daysBetween(fromDateOnly: string, toDateOnly: string): number {
  const from = new Date(`${fromDateOnly}T00:00:00.000Z`).valueOf();
  const to = new Date(`${toDateOnly}T00:00:00.000Z`).valueOf();
  return Math.round((to - from) / MS_PER_DAY);
}

export interface CertificationStatusInput {
  status: CertificationStatus;
  expiresAt: string;
  verifiedAt?: string;
}

/**
 * Resolves the state a user should see today. A revoked or superseded
 * certificate keeps its terminal state; a certificate with no verification
 * date is Unverified regardless of its dates. Verified certificates become
 * Expiring inside the warning window and Expired after their expiry date.
 */
export function computeEffectiveCertificationStatus(
  certification: CertificationStatusInput,
  todayDateOnly: string,
  warningWindowDays: number,
): CertificationStatus {
  if (certification.status === 'revoked' || certification.status === 'superseded') {
    return certification.status;
  }
  if (!certification.verifiedAt) {
    return 'unverified';
  }
  if (certification.expiresAt < todayDateOnly) {
    return 'expired';
  }
  if (certification.expiresAt <= addDays(todayDateOnly, warningWindowDays)) {
    return 'expiring';
  }
  return 'valid';
}

/**
 * A verified certificate inside its validity window is the only state that can
 * clear a certification gap. Unverified, expired, revoked, and superseded
 * certificates cannot (FEAT-010).
 */
export function canClearCertificationGap(status: CertificationStatus): boolean {
  return status === 'valid' || status === 'expiring';
}

/**
 * A certificate is an "Incorrect document" when its declared scope no longer
 * resolves to the record it claims to cover (FEAT-010 edge case).
 */
export function isIncorrectDocument(
  certification: Pick<CertificationRecord, 'scope' | 'partId' | 'supplierId'>,
  target: { partExists: boolean; supplierExists: boolean },
): boolean {
  if (certification.scope === 'part') {
    return !certification.partId || !target.partExists;
  }
  if (certification.scope === 'supplier') {
    return !certification.supplierId || !target.supplierExists;
  }
  return false;
}
