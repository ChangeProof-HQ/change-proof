import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  formatDisplayError,
  formatIssueKey,
  formatLabel,
  formatPercent,
} from './format';

describe('formatLabel', () => {
  it('converts snake_case enum values into human labels', () => {
    expect(formatLabel('missing_disposition')).toBe('Missing Disposition');
    expect(formatLabel('in_review')).toBe('In Review');
    expect(formatLabel('not_started')).toBe('Not Started');
  });

  it('returns empty and single-word values unchanged', () => {
    expect(formatLabel('')).toBe('');
    expect(formatLabel('affected')).toBe('Affected');
  });
});

describe('formatDateTime', () => {
  it('renders an ISO timestamp through Date.toLocaleString', () => {
    const iso = '2026-03-05T14:30:00.000Z';
    expect(formatDateTime(iso, 'en-US')).toBe(new Date(iso).toLocaleString('en-US'));
  });

  it('returns unparseable input as-is instead of "Invalid Date"', () => {
    expect(formatDateTime('not-a-date')).toBe('not-a-date');
    expect(formatDateTime('')).toBe('');
  });
});

describe('formatPercent', () => {
  it('formats a 0-100 percentage', () => {
    expect(formatPercent(87.5, 'en-US')).toBe('88%');
    expect(formatPercent(0, 'en-US')).toBe('0%');
    expect(formatPercent(100, 'en-US')).toBe('100%');
  });

  it('clamps out-of-range payloads', () => {
    expect(formatPercent(-20, 'en-US')).toBe('0%');
    expect(formatPercent(150, 'en-US')).toBe('100%');
  });
});

describe('formatIssueKey', () => {
  it('trims and upper-cases a Jira issue key', () => {
    expect(formatIssueKey(' eng-101 ')).toBe('ENG-101');
    expect(formatIssueKey('')).toBe('');
  });
});

describe('formatDisplayError', () => {
  it('renders an Error message', () => {
    expect(formatDisplayError(new Error('Failed to start impact scan.'), 'Fallback')).toBe(
      'Failed to start impact scan.',
    );
  });

  it('flattens a serialized Zod error array into joined field messages', () => {
    const error = new Error(
      '[{"path":["partId"],"message":"A linked part is required for design, material, and supplier changes."},{"path":["reason"],"message":"Reason for change is required."}]',
    );
    expect(formatDisplayError(error, 'Fallback')).toBe(
      'A linked part is required for design, material, and supplier changes.; Reason for change is required.',
    );
  });

  it('falls back for non-Error rejections', () => {
    expect(formatDisplayError(undefined, 'Something went wrong.')).toBe('Something went wrong.');
    expect(formatDisplayError(null, 'Something went wrong.')).toBe('Something went wrong.');
    expect(formatDisplayError('not-an-error', 'Something went wrong.')).toBe(
      'Something went wrong.',
    );
  });

  it('keeps the raw message for malformed JSON that looks like an error array', () => {
    const error = new Error('[{"message" but malformed');
    expect(formatDisplayError(error, 'Fallback')).toBe('[{"message" but malformed');
  });
});
