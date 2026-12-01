/**
 * Locale-aware formatting shared by every screen: human labels for snake_case enum values,
 * timestamps, percentages, and issue keys. Screens import from here instead of keeping
 * private copies (FEAT-001..FEAT-008).
 */

/**
 * Formats a snake_case or kebab-case enum value as a human label:
 * `missing_disposition` becomes "Missing Disposition". Empty input returns an empty string.
 */
export function formatLabel(value: string): string {
  if (!value) {
    return '';
  }
  return value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Formats an ISO timestamp for display using the host locale. An unparseable value is
 * returned as-is rather than rendering "Invalid Date" into the audit trail or a packet.
 */
export function formatDateTime(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(locale);
}

/**
 * Formats a coverage percentage (0-100) as a locale-aware percentage string, e.g. 87.5
 * renders as "88%" (Intl rounds to the requested precision). Out-of-range values are
 * clamped to 0-100 so a bad payload cannot render a negative percentage.
 */
export function formatPercent(percent: number, locale?: string): string {
  const clamped = Math.min(100, Math.max(0, percent));
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(clamped / 100);
}

/**
 * Normalizes a Jira issue key for display: trimmed and upper-cased. Empty input returns an
 * empty string; the key is not validated here, the intake form schema owns validation.
 */
export function formatIssueKey(value: string): string {
  return value.trim().toUpperCase();
}

/**
 * Flattens a resolver or validation failure into a single human-readable message.
 *
 * Zod failures that the bridge surfaces as a JSON array string render as their joined
 * field messages; other Error instances render their message; anything else renders the
 * caller's fallback so screens never show a bare object.
 */
export function formatDisplayError(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    if (error.message.startsWith('[') && error.message.includes('"message"')) {
      try {
        const parsed = JSON.parse(error.message);
        if (Array.isArray(parsed)) {
          return parsed
            .map(
              (p: { message?: string; path?: string[] }) =>
                p.message || p.path?.join('.') || 'Validation error',
            )
            .join('; ');
        }
      } catch {
        // Not a serialized validation error; use the raw message.
      }
    }
    return error.message;
  }
  return fallback;
}
