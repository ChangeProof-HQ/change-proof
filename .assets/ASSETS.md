# Assets

This ledger indexes every visual source asset declared by the ChangeProof specification. Each slot is one file under `.assets/`, named relative to this directory, and is produced from the family block that owns it. Every slot is `Done`: the source file exists at its recorded path. Brand direction comes from `docs/ChangeProof/branding.md`; the empty-state asset and the component-library icon requirement come from `docs/ChangeProof/screens.md`. The app shell's Product mark is the horizontal lockup, so A-006 and A-007 cover it and no separate slot is declared. The four custom interface icons share one style anchor and are indexed as sibling families so each slot's prompt stands alone.

| Slot | File | Family / Variant | Status |
|---|---|---|---|
| A-001 | `brand/changeproof-mark.svg` | ChangeProof symbol / Master, transparent | Done |
| A-002 | `brand/changeproof-app-icon.svg` | ChangeProof symbol / App icon | Done |
| A-003 | `brand/changeproof-favicon.svg` | ChangeProof symbol / Favicon | Done |
| A-004 | `brand/changeproof-mark-one-colour.svg` | ChangeProof symbol / One-colour | Done |
| A-005 | `brand/changeproof-mark-knockout.svg` | ChangeProof symbol / Knockout | Done |
| A-006 | `brand/changeproof-lockup.svg` | ChangeProof horizontal lockup / Light | Done |
| A-007 | `brand/changeproof-lockup-dark.svg` | ChangeProof horizontal lockup / Dark | Done |
| A-008 | `brand/changeproof-lockup-solid.svg` | ChangeProof horizontal lockup / Solid field | Done |
| A-009 | `brand/changeproof-wordmark.svg` | ChangeProof wordmark / Wordmark-only | Done |
| A-010 | `icons/impact.svg` | Impact icon / Default | Done |
| A-011 | `icons/disposition.svg` | Disposition icon / Default | Done |
| A-012 | `icons/coverage.svg` | Coverage icon / Default | Done |
| A-013 | `icons/gap.svg` | Gap icon / Default | Done |
| A-014 | `illustrations/empty-workbench.svg` | empty-workbench / Default | Done |

## Family blocks

### Family: ChangeProof symbol

**Medium:** Vector.

**Palette:**
- neutral-900 `#172B4D` (dark `#F7F8F9`) — structural ink and the one-colour cut.
- primary-700 `#0055CC` (dark `#85B8FF`) — symbol master ink and app-icon field.
- primary-500 `#0C66E4` (dark `#579DFF`) — base brand blue; reserved in this mark.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage and single-highlight accent; reserved in this mark.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface and alternate reversal ink.
- primary-100 `#E9F2FF` — reversal ink on dark; use the light-column value, not its dark-theme value.

**Invariants:**
The concept is a machined caliper whose jaw opening is cut into a check mark: a horizontal beam, one fixed jaw and one sliding jaw, and the gap between them forming the check as negative space. The check is always the surface showing through, never a painted tick. The character is precise, measured, and calm, an instrument resting on a clean bench; the intended reading is a change that has been measured and verified. The silhouette is one closed outer shape with one check-shaped opening; the two jaw tips stay free and separated, so the form never settles into a letter C or a wrench. The mark reads as one solid tone with no gradient, no second ink, and no interior linework beyond the check opening. On dark surfaces the single ink reverses to primary-100 `#E9F2FF`, or neutral-100 `#F1F2F4` on a neutral dark surface. On a busy background the mark sits on a solid neutral-100 or neutral-900 panel. Never rotate, outline, add interior detail, or redraw the geometry per variant; every variant shares the master drawing. The symbol reads as one closed silhouette at 16px and keeps the check opening visible at that size.

**Prompt:**
```text
A brand mark of a machined caliper whose jaw opening becomes a check mark. The beam is one long horizontal bar with crisp machined edges; a fixed jaw drops from its left end, and a sliding jaw, a slightly deeper block riding the beam, sits a measured distance to its right, both jaw tips free and pointing the same way. The gap between the jaws is cut into a check: the opening is a clean check-shaped void, its long stroke rising through the gap so the measurement itself reads as verification. One continuous solid silhouette in primary-700 #0055CC, flat, with the check opening as the only interior shape. The two readings are one: a precision measuring tool and a completed check. Character precise, measured, calm, like a calibrated instrument resting on a clean bench. Reads as a single solid tone. Centred, occupying 72% of a square 1:1 canvas, on a transparent background. No text, no watermark, no second subject.
```

**Settings:**
- Master canvas: 1024x1024, square 1:1, mark 72% of canvas width.
- App icon: full-bleed 1024x1024 field, mark 64% of field width, platform mask applied downstream.
- Favicon: 16x16 optical target, same field and geometry, no recomposition.
- Vector authoring; no seed; deterministic geometry; alpha preserved on the master, one-colour, and knockout forms.
- One master drawing is reused by every variant.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Master, transparent | `brand/changeproof-mark.svg` | Canonical drawing; primary-700 #0055CC single ink on a transparent field; 72% occupancy; alpha preserved. |
| App icon | `brand/changeproof-app-icon.svg` | Field becomes a full-bleed primary-700 #0055CC square; ink becomes primary-100 #E9F2FF; mark 64% of field width; the field reads through the check opening. |
| Favicon | `brand/changeproof-favicon.svg` | Same field and ink as the app icon at a 16x16 optical target; uniform scale of the master, no recomposition; the check opening stays visible. |
| One-colour | `brand/changeproof-mark-one-colour.svg` | Ink becomes neutral-900 #172B4D; transparent field; master geometry and 72% occupancy unchanged. |
| Knockout | `brand/changeproof-mark-knockout.svg` | Ink becomes primary-100 #E9F2FF; transparent field; for dark chrome; master geometry and 72% occupancy unchanged. |

### Family: ChangeProof horizontal lockup

**Medium:** Vector.

**Palette:**
- neutral-900 `#172B4D` (dark `#F7F8F9`) — the wordmark part "Change".
- primary-700 `#0055CC` (dark `#85B8FF`) — the wordmark part "Proof" and the symbol.
- primary-500 `#0C66E4` (dark `#579DFF`) — base brand blue; reserved.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage and single-highlight accent; reserved.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface and the reversed "Change".
- primary-100 `#E9F2FF` — reversed "Proof" and symbol; use the light-column value.

**Invariants:**
The lockup is a combination mark: the caliper-check symbol on the left and the wordmark "ChangeProof" on the right. The symbol is the same drawing as the symbol family master and is never redrawn, simplified, or given a second angle. The wordmark is set in Inter SemiBold as one word with a capital C and a capital P, normal tracking, with "Change" in neutral-900 and "Proof" in primary-700; the type is set, never drawn. The symbol sits left, optically aligned to the wordmark's cap height, with a clear gap of roughly half the symbol's width; the wordmark is dominant and at least 96px wide at use size. The light, dark, and solid-field forms share identical geometry and spacing; they differ only by ink and field. On dark surfaces, "Change" reverses to neutral-100 and "Proof" and the symbol reverse to primary-100. On a busy background the lockup sits on a solid neutral-100 or neutral-900 panel. Never rotate, outline, add interior detail, or place the lockup on imagery without a solid panel. The symbol remains one tone; the wordmark's two-part colour is the only two-tone element. The app shell's Product mark is this lockup, so no separate app-shell slot exists.

**Prompt:**
```text
A horizontal combination mark: the caliper-check symbol on the left and the wordmark "ChangeProof" on the right. The symbol is a machined caliper whose jaw opening is cut into a check mark: one long horizontal beam, a fixed jaw dropping from its left end, a sliding jaw, a slightly deeper block riding the beam, a measured distance to its right, both jaw tips free, the gap between them a clean check-shaped opening, solid primary-700 #0055CC, flat, with the opening as the only interior shape. The wordmark is set in Inter SemiBold with normal tracking as one word, capital C and capital P: "Change" in neutral-900 #172B4D and "Proof" in primary-700 #0055CC, the colour change at the syllable boundary. The symbol sits left, optically aligned to the wordmark's cap height, with a clear gap of roughly half the symbol's width; the wordmark is dominant and at least 96px wide at use size. Precise, measured, calm. Transparent background, horizontal composition, even clear space on all sides. No watermark, no second subject.
```

**Settings:**
- Wordmark width 640px at master, set from Inter SemiBold and converted to outlines.
- Symbol height matched optically to the wordmark cap height; gap 0.5x symbol width.
- Canvas cropped to the lockup with even clear space, approximately 6:1.
- Vector authoring; no seed; deterministic geometry and spacing.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Light | `brand/changeproof-lockup.svg` | Canonical: symbol primary-700 #0055CC; "Change" neutral-900 #172B4D; "Proof" primary-700 #0055CC; transparent field. |
| Dark | `brand/changeproof-lockup-dark.svg` | Recolor only: symbol primary-100 #E9F2FF; "Change" neutral-100 #F1F2F4; "Proof" primary-100 #E9F2FF; transparent field; for dark chrome. |
| Solid field | `brand/changeproof-lockup-solid.svg` | Field becomes primary-700 #0055CC behind the full lockup; symbol and both wordmark parts become primary-100 #E9F2FF; spacing unchanged; the field is a solid panel around the lockup with a transparent margin outside the panel. |

### Family: ChangeProof wordmark

**Medium:** Vector.

**Palette:**
- neutral-900 `#172B4D` (dark `#F7F8F9`) — the wordmark part "Change".
- primary-700 `#0055CC` (dark `#85B8FF`) — the wordmark part "Proof".
- primary-500 `#0C66E4` (dark `#579DFF`) — base brand blue; reserved.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage and single-highlight accent; reserved.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface.
- primary-100 `#E9F2FF` — reversed form, carried by the dark lockup rather than this slot.

**Invariants:**
The wordmark is the exact text "ChangeProof" set in Inter SemiBold, one word, capital C and capital P, normal tracking, with no drawn or modified letterforms. "Change" is neutral-900 and "Proof" is primary-700, split at the syllable boundary. The wordmark is at least 96px wide at use size. It has no symbol, no container, no shadow, no outline, and no gradient. The type is set from outlines, never approximated by a generator. This slot covers the light form; the reversed wordmark is carried by the dark lockup, not by a second wordmark-only file.

**Prompt:**
```text
The wordmark "ChangeProof" set in Inter SemiBold, one word, capital C and capital P, normal tracking, with no modification, symbol, or container. "Change" is neutral-900 #172B4D and "Proof" is primary-700 #0055CC, the colour change at the syllable boundary. The letters are set exactly in the typeface, not drawn, stretched, or approximated; the wordmark is at least 96px wide at use size. Flat, crisp, transparent background, horizontal composition with even clear space, approximately 4.5:1. No watermark, no second subject.
```

**Settings:**
- Wordmark width 640px at master, set from Inter SemiBold outlines.
- Canvas cropped to the wordmark with 10% clear space on every side, approximately 4.5:1.
- Vector authoring; no seed; deterministic type.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Wordmark-only | `brand/changeproof-wordmark.svg` | Canonical: "Change" neutral-900 #172B4D; "Proof" primary-700 #0055CC; transparent field; no symbol. |

### Family: Impact icon

**Medium:** Vector.

**Palette:**
- neutral-700 `#44546F` (dark `#DCDFE4`) — default ink.
- primary-500 `#0C66E4` (dark `#579DFF`) — active ink.
- neutral-300 `#B3B9C4` (dark `#758195`) — disabled ink.
- neutral-900 `#172B4D` (dark `#F7F8F9`) — structural ink.
- primary-700 `#0055CC` (dark `#85B8FF`) — brand ink; reserved.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage accent; reserved.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface.

**Invariants:**
The icon is outlined line art on a 24px grid with a 1.5px stroke, round caps and joins, a 2px corner radius, and 2px padding inside the grid. It is a single ink with no fill, no background, no shadow, and no gradient. The same geometry is tinted for the default, active, and disabled states; no separate state files exist. It stays legible at 16px and carries no text. The subject is one change reaching several linked artifacts, drawn as one node joined by measured links to the artifact shapes.

**Prompt:**
```text
A line icon of an impact link: one small square change node on the left, joined by two straight measured links to a small document rectangle above right and a small circle below right, the links leaving the change node from one point so a single change reaches several artifacts. Drawn on a 24x24 grid with a 1.5px stroke, round caps and joins, 2px corner radius, outlined, no fill, single ink neutral-700 #44546F, no background. Geometric, balanced, legible at 16px, consistent optical weight, 2px padding inside the grid. Flat, no shadow, no gradient. No text. Square 1:1.
```

**Settings:**
- Canvas: 24x24 grid, 1.5px stroke, 2px padding, 16px optical check.
- Vector authoring; no seed; one drawing per file.
- Default, active, and disabled states reuse the same geometry with the palette tints.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Default | `icons/impact.svg` | Canonical: single ink neutral-700 #44546F; 24px grid; outlined, no fill, no background. |

### Family: Disposition icon

**Medium:** Vector.

**Palette:**
- neutral-700 `#44546F` (dark `#DCDFE4`) — default ink.
- primary-500 `#0C66E4` (dark `#579DFF`) — active ink.
- neutral-300 `#B3B9C4` (dark `#758195`) — disabled ink.
- neutral-900 `#172B4D` (dark `#F7F8F9`) — structural ink.
- primary-700 `#0055CC` (dark `#85B8FF`) — brand ink; reserved.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage accent; reserved.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface.

**Invariants:**
The icon is outlined line art on a 24px grid with a 1.5px stroke, round caps and joins, a 2px corner radius, and 2px padding inside the grid. It is a single ink with no fill, no background, no shadow, and no gradient. The same geometry is tinted for the default, active, and disabled states; no separate state files exist. It stays legible at 16px and carries no text. The subject is one register row with an explicit decision recorded, drawn as a row line entering a single checked cell.

**Prompt:**
```text
A line icon of a disposition decision: a rounded square record cell on the right with a single check inside it, and a short horizontal row line entering the cell from the left, reading as one register row with an explicit decision recorded. Drawn on a 24x24 grid with a 1.5px stroke, round caps and joins, 2px corner radius, outlined, no fill, single ink neutral-700 #44546F, no background. Geometric, balanced, legible at 16px, consistent optical weight, 2px padding inside the grid. Flat, no shadow, no gradient. No text. Square 1:1.
```

**Settings:**
- Canvas: 24x24 grid, 1.5px stroke, 2px padding, 16px optical check.
- Vector authoring; no seed; one drawing per file.
- Default, active, and disabled states reuse the same geometry with the palette tints.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Default | `icons/disposition.svg` | Canonical: single ink neutral-700 #44546F; 24px grid; outlined, no fill, no background. |

### Family: Coverage icon

**Medium:** Vector.

**Palette:**
- neutral-700 `#44546F` (dark `#DCDFE4`) — default ink.
- primary-500 `#0C66E4` (dark `#579DFF`) — active ink.
- neutral-300 `#B3B9C4` (dark `#758195`) — disabled ink.
- neutral-900 `#172B4D` (dark `#F7F8F9`) — structural ink.
- primary-700 `#0055CC` (dark `#85B8FF`) — brand ink; reserved.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage accent; reserved.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface.

**Invariants:**
The icon is outlined line art on a 24px grid with a 1.5px stroke, round caps and joins, a 2px corner radius, and 2px padding inside the grid. It is a single ink with no fill, no background, no shadow, and no gradient. The same geometry is tinted for the default, active, and disabled states; no separate state files exist. It stays legible at 16px and carries no text. The subject is measured coverage against a threshold, drawn as a horizontal track with a filled share shown as a second line and a single threshold tick.

**Prompt:**
```text
A line icon of a coverage gauge: a long horizontal track drawn as a rounded outline, a shorter second line running inside the track along its left portion, and one vertical threshold tick crossing the track near its right end, reading as measured coverage against a required threshold. Drawn on a 24x24 grid with a 1.5px stroke, round caps and joins, 2px corner radius, outlined, no fill, single ink neutral-700 #44546F, no background. Geometric, balanced, legible at 16px, consistent optical weight, 2px padding inside the grid. Flat, no shadow, no gradient. No text. Square 1:1.
```

**Settings:**
- Canvas: 24x24 grid, 1.5px stroke, 2px padding, 16px optical check.
- Vector authoring; no seed; one drawing per file.
- Default, active, and disabled states reuse the same geometry with the palette tints.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Default | `icons/coverage.svg` | Canonical: single ink neutral-700 #44546F; 24px grid; outlined, no fill, no background. |

### Family: Gap icon

**Medium:** Vector.

**Palette:**
- neutral-700 `#44546F` (dark `#DCDFE4`) — default ink.
- primary-500 `#0C66E4` (dark `#579DFF`) — active ink.
- neutral-300 `#B3B9C4` (dark `#758195`) — disabled ink.
- neutral-900 `#172B4D` (dark `#F7F8F9`) — structural ink.
- primary-700 `#0055CC` (dark `#85B8FF`) — brand ink; reserved.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage accent; reserved.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface.

**Invariants:**
The icon is outlined line art on a 24px grid with a 1.5px stroke, round caps and joins, a 2px corner radius, and 2px padding inside the grid. It is a single ink with no fill, no background, no shadow, and no gradient. The same geometry is tinted for the default, active, and disabled states; no separate state files exist. It stays legible at 16px and carries no text. The subject is a measured opening in a linked line, drawn as two aligned bars that stop short of each other with one tick marking the gap.

**Prompt:**
```text
A line icon of a measured gap: two aligned horizontal bars stopping short of each other, each inner end rounded, and one short vertical tick standing centred in the opening, clear of both ends, reading as a precise break in a linked line. Drawn on a 24x24 grid with a 1.5px stroke, round caps and joins, 2px corner radius, outlined, no fill, single ink neutral-700 #44546F, no background. Geometric, balanced, legible at 16px, consistent optical weight, 2px padding inside the grid. Flat, no shadow, no gradient. No text. Square 1:1.
```

**Settings:**
- Canvas: 24x24 grid, 1.5px stroke, 2px padding, 16px optical check.
- Vector authoring; no seed; one drawing per file.
- Default, active, and disabled states reuse the same geometry with the palette tints.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Default | `icons/gap.svg` | Canonical: single ink neutral-700 #44546F; 24px grid; outlined, no fill, no background. |

### Family: empty-workbench

**Medium:** Vector.

**Palette:**
- neutral-700 `#44546F` (dark `#DCDFE4`) — outline and form line work.
- primary-500 `#0C66E4` (dark `#579DFF`) — the single blue construction line on the bench.
- warning-500 `#E56910` (dark `#F5A623`) — the tag, the only solid accent shape and the only warm note.
- neutral-100 `#F1F2F4` (dark `#2C3E5D`) — surface.
- neutral-900 `#172B4D` (dark `#F7F8F9`) — structural ink.
- primary-700 `#0055CC` (dark `#85B8FF`) — brand blue; reserved.
- accent-500 `#0F766E` (dark `#2DD4BF`) — coverage accent; reserved.

**Invariants:**
The illustration is flat vector line art for an empty state: a clean bench with one blank unlinked tag. It uses a 2px outer outline, 1.5px form lines, and 1px detail, scaled with the canvas. The palette is duotone neutral-700 and primary-500 with one semantic accent, warning-500, carried only by the tag. The tag is the only solid shape and the only warm note; the rest of the scene is quiet line work. The composition is calm, with generous negative space, the bench low in the frame and the tag slightly right of centre. It reads at 320x240 and at 160x120. The background is transparent, with no gradients, texture, shadows, people, or text. It is used for empty states only: no changes, no linked artifacts, no gaps.

**Prompt:**
```text
Flat vector line-art illustration for an empty state: a clean, empty workbench seen straight on, with a single unlinked paper tag resting on the bench top. The bench is a simple horizontal work surface with a shallow front apron and two straight legs, drawn in neutral-700 #44546F with a 2px outer outline, 1.5px form lines, and 1px detail, no fill except the tag. One primary-500 #0C66E4 line runs along the bench's front edge, the only blue form line. The tag is the only solid shape and the only warm note: a blank shipping tag in warning-500 #E56910, with a punched hole and a short string curling away, its free end unconnected. Generous negative space, the tag slightly right of centre, the bench low in the frame, calm and still. Flat, no gradients, no texture, no shadows, no people, no text. Transparent background. 4:3, designed to read at 320x240.
```

**Settings:**
- Canvas: 320x240, 4:3; line weights 2px outline, 1.5px form, 1px detail at that size, scaled proportionally.
- Transparent background; vector authoring; no seed.
- Verify the subject at 320x240 and at 160x120.

**Variants:**
| Variant | File | Execution Delta |
|---|---|---|
| Default | `illustrations/empty-workbench.svg` | Canonical: clean bench in neutral-700 #44546F line work; one primary-500 #0C66E4 edge line; blank warning-500 #E56910 tag as the only solid shape; transparent field. |


