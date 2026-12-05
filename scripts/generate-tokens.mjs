import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const BRANDING_PATH = path.join(ROOT, 'docs', 'ChangeProof', 'branding.md');
const OUT_DIR = path.join(ROOT, 'src', 'ui', 'theme');
const TOKENS_CSS_PATH = path.join(OUT_DIR, 'tokens.css');
const THEME_TS_PATH = path.join(OUT_DIR, 'theme.ts');
const MANIFEST_JSON_PATH = path.join(OUT_DIR, 'tokens.manifest.json');

/**
 * Parse a markdown table immediately following a heading or matching lines.
 * Returns an array of objects keyed by normalized header names.
 */
function parseMarkdownTable(sectionText) {
  const lines = sectionText.split(/\r?\n/);
  const rows = [];
  let headers = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) {
      if (headers) break;
      continue;
    }
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim().replace(/^`|`$/g, ''));

    if (!headers) {
      headers = cells.map((h) => h.toLowerCase());
      continue;
    }
    if (cells.every((c) => /^-+$/.test(c))) {
      continue;
    }
    const row = {};
    for (let i = 0; i < headers.length; i++) {
      row[headers[i]] = cells[i] ?? '';
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Extract a markdown section by exact heading prefix (e.g. "### Primary, a 9-shade scale").
 */
function extractSection(markdown, heading) {
  const idx = markdown.indexOf(heading);
  if (idx === -1) {
    throw new Error(`Missing section "${heading}" in branding.md`);
  }
  const rest = markdown.slice(idx + heading.length);
  const nextHeadingMatch = rest.match(/\r?\n#{1,3}\s+/);
  return nextHeadingMatch ? rest.slice(0, nextHeadingMatch.index) : rest;
}

/**
 * Linearly interpolate between two 6-digit hex colors.
 */
function interpolateHex(hexA, hexB, t = 0.5) {
  const parse = (h) => {
    const clean = h.replace('#', '');
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const [r1, g1, b1] = parse(hexA);
  const [r2, g2, b2] = parse(hexB);
  const toHex = (n) => Math.round(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r1 + (r2 - r1) * t)}${toHex(g1 + (g2 - g1) * t)}${toHex(b1 + (b2 - b1) * t)}`;
}

/**
 * Fill missing 800, 600, 400, 200 shades for 9-shade scales (Primary, Neutral).
 */
function fillNineShadeScale(prefix, rows) {
  const byShade = new Map();
  for (const row of rows) {
    const shade = Number(row.token.replace(`${prefix}-`, ''));
    byShade.set(shade, {
      token: row.token,
      light: row.light.toUpperCase(),
      dark: row.dark.toUpperCase(),
      role: row.role,
    });
  }

  const orderedShades = [900, 800, 700, 600, 500, 400, 300, 200, 100];
  const result = [];
  for (const shade of orderedShades) {
    if (byShade.has(shade)) {
      result.push(byShade.get(shade));
    } else {
      const upper = byShade.get(shade + 100);
      const lower = byShade.get(shade - 100);
      if (!upper || !lower) {
        throw new Error(`Cannot interpolate ${prefix}-${shade}: missing adjacent anchor`);
      }
      result.push({
        token: `${prefix}-${shade}`,
        light: interpolateHex(upper.light, lower.light, 0.5),
        dark: interpolateHex(upper.dark, lower.dark, 0.5),
        role: `Generated intermediate shade between ${prefix}-${shade + 100} and ${prefix}-${shade - 100}`,
      });
    }
  }
  return result;
}

/**
 * Write generated output through Prettier so regeneration is byte-identical to the committed
 * theme files, which the repository format check owns. The file extension picks the parser.
 */
async function writeFormatted(filePath, contents) {
  const config = (await resolveConfig(filePath)) ?? {};
  const formatted = await format(contents, { ...config, filepath: filePath });
  fs.writeFileSync(filePath, formatted, 'utf8');
}

async function main() {
  if (!fs.existsSync(BRANDING_PATH)) {
    throw new Error(`Branding specification not found at ${BRANDING_PATH}`);
  }
  const md = fs.readFileSync(BRANDING_PATH, 'utf8');

  // 1. Color Palette
  const primaryRows = parseMarkdownTable(extractSection(md, '### Primary, a 9-shade scale'));
  const neutralRows = parseMarkdownTable(extractSection(md, '### Neutral, a 9-shade scale'));
  const accentRows = parseMarkdownTable(
    extractSection(md, '### Accent: Verdigris, a 5-shade scale'),
  );
  const semanticRows = parseMarkdownTable(extractSection(md, '### Success, Warning, Error'));

  const primaryScale = fillNineShadeScale('primary', primaryRows);
  const neutralScale = fillNineShadeScale('neutral', neutralRows);
  const accentScale = accentRows.map((r) => ({
    token: r.token,
    light: r.light.toUpperCase(),
    dark: r.dark.toUpperCase(),
    role: r.role,
  }));
  const semanticScales = semanticRows.map((r) => ({
    token: r.token,
    light: r.light.toUpperCase(),
    dark: r.dark.toUpperCase(),
    role: r.role,
  }));

  const allColors = [...primaryScale, ...neutralScale, ...accentScale, ...semanticScales];

  // Structural Role Mappings
  const structuralSection = extractSection(md, '### Structural Role Mappings');
  const structuralMappings = [];
  for (const line of structuralSection.split(/\r?\n/)) {
    const match = line.match(/^-\s+`([^`]+)`\s*=\s*`([^`]+)`/);
    if (match) {
      structuralMappings.push({ token: match[1], target: match[2] });
    }
  }

  // 2. Typography
  const fontRows = parseMarkdownTable(extractSection(md, '### Font Family'));
  const typeScaleRows = parseMarkdownTable(extractSection(md, '### Type Scale'));

  // 3. Spacing
  const spacingRows = parseMarkdownTable(extractSection(md, '## Spacing'));

  // 4. Sizing
  const scalingSizingRows = parseMarkdownTable(extractSection(md, '### Scales with the layout'));
  const fixedSizingRows = parseMarkdownTable(extractSection(md, '### Fixed'));

  // 5. Shadows
  const shadowRows = parseMarkdownTable(extractSection(md, '## Shadows'));

  // 6. Component Tokens
  const buttonRows = parseMarkdownTable(extractSection(md, '### Buttons'));
  const inputRows = parseMarkdownTable(extractSection(md, '### Inputs'));
  const badgeRows = parseMarkdownTable(extractSection(md, '### Status Badges'));

  // Build manifest object
  const manifest = {
    source: 'docs/ChangeProof/branding.md',
    colors: Object.fromEntries(
      allColors.map((c) => [c.token, { light: c.light, dark: c.dark, role: c.role }]),
    ),
    structural: Object.fromEntries(structuralMappings.map((m) => [m.token, m.target])),
    typography: {
      fonts: Object.fromEntries(
        fontRows.map((r) => [
          r.role.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          `${r.font}, ${r.fallback}`,
        ]),
      ),
      scale: Object.fromEntries(
        typeScaleRows.map((r) => [
          r.token,
          { size: r.size, weight: Number(r.weight), lineHeight: Number(r['line height']) },
        ]),
      ),
    },
    spacing: Object.fromEntries(spacingRows.map((r) => [r.token, r.value])),
    sizing: {
      layout: Object.fromEntries(scalingSizingRows.map((r) => [r.token, r.value])),
      fixed: Object.fromEntries(fixedSizingRows.map((r) => [r.token, r.value])),
    },
    shadows: Object.fromEntries(shadowRows.map((r) => [r.token, { light: r.light, dark: r.dark }])),
    components: {
      buttons: Object.fromEntries(
        buttonRows.map((r) => [
          r.variant.toLowerCase(),
          {
            background: r.background,
            text: r.text,
            border: r.border,
            radius: r.radius,
            height: r.height,
            padding: r.padding,
          },
        ]),
      ),
      inputs: Object.fromEntries(
        inputRows.map((r) => [
          r.state.toLowerCase(),
          {
            border: r.border,
            background: r.background,
            text: r.text,
          },
        ]),
      ),
      statusBadges: Object.fromEntries(
        badgeRows.map((r) => [
          r.state.toLowerCase().replace(/\s+/g, '-'),
          {
            background: r.background,
            text: r.text,
            icon: r.icon,
          },
        ]),
      ),
    },
  };

  // Generate tokens.css
  const cssLines = [
    '/* Generated by scripts/generate-tokens.mjs from docs/ChangeProof/branding.md. Do not edit manually. */',
    '',
    ":root, [data-theme='light'] {",
    '  color-scheme: light;',
    '',
    '  /* Color Palette (Light) */',
    ...allColors.map((c) => `  --${c.token}: ${c.light};`),
    '',
    '  /* Structural Role Mappings */',
    ...structuralMappings.map((m) => `  --${m.token}: var(--${m.target});`),
    '  --text-muted: var(--neutral-500);',
    '',
    '  /* Typography */',
    `  --font-display: '${fontRows[0].font}', ${fontRows[0].fallback};`,
    `  --font-body: '${fontRows[1].font}', ${fontRows[1].fallback};`,
    `  --font-mono: '${fontRows[2].font}', ${fontRows[2].fallback};`,
    ...typeScaleRows.flatMap((r) => [
      `  --text-${r.token}-size: ${r.size};`,
      `  --text-${r.token}-weight: ${r.weight};`,
      `  --text-${r.token}-line-height: ${r['line height']};`,
    ]),
    '',
    '  /* Spacing */',
    ...spacingRows.map((r) => `  --${r.token}: ${r.value};`),
    '',
    '  /* Sizing */',
    ...scalingSizingRows.map((r) => `  --${r.token}: ${r.value};`),
    ...fixedSizingRows.map((r) => `  --${r.token}: ${r.value};`),
    '  --touch-target-min: 44px;',
    '  --border-width: 1px;',
    '',
    '  /* Shadows (Light) */',
    ...shadowRows.map((r) => `  --${r.token}: ${r.light};`),
    '',
    '  /* Accessibility & Focus */',
    '  --focus-ring-width: 2px;',
    '  --focus-ring-offset: 2px;',
    '  --focus-ring-color: var(--primary-500);',
    '  --disabled-opacity: 0.5;',
    '',
    '  /* Motion */',
    '  --transition-fast: 150ms ease;',
    '',
    '  /* Component Tokens: Buttons */',
    ...buttonRows.flatMap((r) => {
      const key = r.variant.toLowerCase();
      const bg = r.background === 'transparent' ? 'transparent' : `var(--${r.background})`;
      const border = r.border === 'none' ? 'none' : `var(--${r.border})`;
      const paddingParts = r.padding
        .split(/\s+/)
        .map((p) => `var(--${p})`)
        .join(' ');
      return [
        `  --btn-${key}-bg: ${bg};`,
        `  --btn-${key}-text: var(--${r.text});`,
        `  --btn-${key}-border: ${border};`,
        `  --btn-${key}-radius: var(--${r.radius});`,
        `  --btn-${key}-height: var(--${r.height});`,
        `  --btn-${key}-padding: ${paddingParts};`,
      ];
    }),
    '  --btn-primary-hover-bg: var(--primary-800);',
    '  --btn-secondary-hover-bg: var(--primary-200);',
    '  --btn-ghost-hover-bg: var(--surface-secondary);',
    '  --btn-destructive-hover-bg: var(--error-900);',
    '',
    '  /* Component Tokens: Inputs */',
    ...inputRows.flatMap((r) => {
      const key = r.state.toLowerCase();
      const textVal = r.text.includes('opacity')
        ? `var(--${r.text.split(/\s+/)[0]})`
        : `var(--${r.text})`;
      return [
        `  --input-${key}-border: var(--${r.border});`,
        `  --input-${key}-bg: var(--${r.background});`,
        `  --input-${key}-text: ${textVal};`,
      ];
    }),
    '',
    '  /* Component Tokens: Status Badges */',
    ...badgeRows.flatMap((r) => {
      const key = r.state.toLowerCase().replace(/\s+/g, '-');
      return [
        `  --badge-${key}-bg: var(--${r.background});`,
        `  --badge-${key}-text: var(--${r.text});`,
      ];
    }),
    '',
    '  /* Component Tokens: Coverage Bar */',
    '  --coverage-track-bg: var(--neutral-300);',
    '  --coverage-fill-bg: var(--accent-500);',
    '  --coverage-fill-below-bg: var(--error-500);',
    '  --coverage-label-text: var(--text-primary);',
    '  --coverage-threshold-color: var(--neutral-900);',
    '',
    '  /* Component Tokens: Table Row */',
    '  --table-row-hover-bg: var(--surface-secondary);',
    '  --table-row-selected-bg: var(--primary-100);',
    '  --table-row-divider: var(--border);',
    '}',
    '',
    "[data-theme='dark'] {",
    '  color-scheme: dark;',
    '',
    '  /* Color Palette (Dark) */',
    ...allColors.map((c) => `  --${c.token}: ${c.dark};`),
    '',
    '  /* Shadows (Dark) */',
    ...shadowRows.map((r) => `  --${r.token}: ${r.dark};`),
    '}',
    '',
  ];

  // Generate theme.ts
  const tsLines = [
    '// Generated by scripts/generate-tokens.mjs from docs/ChangeProof/branding.md. Do not edit manually.',
    '',
    "export type ThemeMode = 'light' | 'dark';",
    '',
    'export const tokenVars = {',
    ...allColors.map((c) => `  '${c.token}': 'var(--${c.token})',`),
    ...structuralMappings.map((m) => `  '${m.token}': 'var(--${m.token})',`),
    "  'text-muted': 'var(--text-muted)',",
    ...spacingRows.map((r) => `  '${r.token}': 'var(--${r.token})',`),
    ...scalingSizingRows.map((r) => `  '${r.token}': 'var(--${r.token})',`),
    ...fixedSizingRows.map((r) => `  '${r.token}': 'var(--${r.token})',`),
    ...shadowRows.map((r) => `  '${r.token}': 'var(--${r.token})',`),
    '} as const;',
    '',
    'export type TokenName = keyof typeof tokenVars;',
    '',
    'export const paletteTokens = {',
    ...allColors.map((c) => `  '${c.token}': { light: '${c.light}', dark: '${c.dark}' },`),
    '} as const;',
    '',
    'export const typeScaleTokens = {',
    ...typeScaleRows.map(
      (r) =>
        `  '${r.token}': { size: 'var(--text-${r.token}-size)', weight: 'var(--text-${r.token}-weight)', lineHeight: 'var(--text-${r.token}-line-height)' },`,
    ),
    '} as const;',
    '',
  ];

  fs.mkdirSync(OUT_DIR, { recursive: true });
  await writeFormatted(TOKENS_CSS_PATH, cssLines.join('\n'));
  await writeFormatted(THEME_TS_PATH, tsLines.join('\n'));
  await writeFormatted(MANIFEST_JSON_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(`Generated:\n  ${TOKENS_CSS_PATH}\n  ${THEME_TS_PATH}\n  ${MANIFEST_JSON_PATH}`);
}

await main();
