import { describe, expect, it } from 'vitest';
import manifest from './tokens.manifest.json';

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const channels = parseHex(hex).map((c) => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const SEMANTIC_PAIRS: Array<[string, string]> = [
  ['neutral-900', 'neutral-100'],
  ['neutral-900', 'neutral-200'],
  ['neutral-700', 'neutral-100'],
  ['neutral-700', 'neutral-200'],
  ['primary-900', 'primary-100'],
  ['primary-700', 'primary-100'],
  ['primary-100', 'primary-700'],
  ['accent-900', 'accent-100'],
  ['success-900', 'success-100'],
  ['success-700', 'success-100'],
  ['success-100', 'success-700'],
  ['warning-900', 'warning-100'],
  ['warning-700', 'warning-100'],
  ['warning-100', 'warning-700'],
  ['error-900', 'error-100'],
  ['error-700', 'error-100'],
  ['error-100', 'error-700'],
];

describe('WCAG 2.2 AA color contrast (NFR-031)', () => {
  const colors = manifest.colors as Record<string, { light: string; dark: string }>;

  it.each(SEMANTIC_PAIRS)(
    '%s on %s meets 4.5:1 in both light and dark themes',
    (fgToken, bgToken) => {
      const fg = colors[fgToken];
      const bg = colors[bgToken];
      expect(fg).toBeDefined();
      expect(bg).toBeDefined();

      const lightRatio = contrastRatio(fg!.light, bg!.light);
      const darkRatio = contrastRatio(fg!.dark, bg!.dark);

      expect(
        lightRatio,
        `Light ${fgToken} (${fg!.light}) on ${bgToken} (${bg!.light})`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        darkRatio,
        `Dark ${fgToken} (${fg!.dark}) on ${bgToken} (${bg!.dark})`,
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});
