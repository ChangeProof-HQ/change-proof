# Pitches

Numbered pitch scripts for the ChangeProof demo. `1.md`, `2.md`, … are production scripts; this README holds the format, conventions and production reference that do not belong inside the scripts.

## Files and numbering

| File | Purpose |
|---|---|
| `1.md` | Original approved copy reference (historical, do not edit) |
| `2.md` | Earlier revision, legacy mixed format (historical, do not edit) |
| `3.md` | Earlier revision, legacy mixed format (historical, do not edit) |
| `4.md` | Earlier revision, legacy mixed format (historical, do not edit) |
| `5.md` | **Current script** — clean shot format defined below |
| `6.md` … | Future revisions; add the next number, never rewrite or renumber history |

Related paths in `pitch_deck/`:
- `releases/1.mp4` — legacy/old cut (never use)
- `releases/2.mp4` — latest assembled release (may lag the latest previews until rebuilt; the next build is `releases/3.mp4`)
- `legacy/scenes/1/` … `legacy/scenes/5/` — existing/locked scene previews, cue audio, captions and `timing.json`
- `tools/` — reproducible renderers (`render_scene1.py` + `scene1_lib.py`, `render_scene_preview.py` + `specs/sceneN.json`, `hyperframes_timeline.py`, `assemble_release.py`, `requirements.txt`, recording harness `record-demo.mjs` / `prep-clean-brk205.mjs`)
- `hyperframes/` — clean, portable HyperFrames workspace for newly edited scenes (pinned `0.10.52`, relative paths only; generates `compositions/scene-N.html` with freeze/hold frames; `npm ci` then `npm run check`)

## Shot-format specification

Every pitch file contains only the script: the voice block once at the top, then scenes, then shots. Each shot carries its time, visual/shot direction, voiceover and caption.

```markdown
# ChangeProof — Pitch N

**Voice**
- **Name:** ...
- **Voice ID:** `...`
- **Model:** `...`
- **Pace:** Natural
- **Used in:** All scenes

## Scene N — Scene title

### Shot N.1 — Shot title

**Time**
- **Shot:** 00:00.00–00:06.92
- **Voiceover:** 00:00.35–00:06.55

**Visual direction:** What is on screen, what happens, cursor/scroll/action, on-screen text/graphics, verbatim assets, motion, freeze/hold, cut or transition.

**Voiceover:** "Exact spoken line."

**Caption:** “Exact bottom-pill text\Nwith line break.”
```

### Field rules

- **Pitch header** — title plus one structured `Voice` block. The same voice applies to every scene in the pitch, so it is never repeated per scene.
- **Scene header** — only `## Scene N — Title`. No voice, cue list, holds, source spans, preview paths, durations or review notes.
- **Shot heading** — `### Shot <scene>.<number> — <title>`, numbered in order within each scene.
- **Time**
  - `Shot:` the shot's on-screen window on the final timeline (including its hold/closing dwell where it belongs).
  - `Voiceover:` the speech cue's start–speech-end window. Omit the subfield only for a silent shot.
- **Visual direction** — all direction for creating the visual/recording: screen state, actions, clicks, scrolls, cursor, motion, on-screen text/UI labels/citations, assets used verbatim, freeze/hold instruction, cut/transition. Product assets are named with their verbatim path, e.g. `.assets/icons/impact.svg`.
- **Voiceover** — exact spoken line in double quotes. A shot with no narration uses `—` and is not a cue.
- **Caption** — exact bottom subtitle text with `\N` marking the line break. Card Scene 1 uses `none — on-card typography`; a silent or uncaptioned shot uses `none`.
- **Cue numbering is implicit** — the ordered `Voiceover` lines in the shot blocks are cues 1…N (`cue-01`, `cue-02`, …). There is no separate cue list or scene-level cue count.
- No `·` separators in metadata lines; use structured fields or lists. No editorial rationale, review notes, source-file timestamps, preview filenames or release info inside a pitch file.

## Voice and narration rules

- One voice per pitch, declared once in the header and used for all scenes.
- Current pitch `5.md` voice: your voice (`iYLOcUStxJrM4tNFeHCj`, `eleven_v4`), natural pace. Built Scene 3–5 previews still carry George (`JBFqnCBsd6RMkjVDRZzb`) until they are re-recorded.
- Narration is full, natural spoken sentences — not clipped UI fragments.
- No tempo changes anywhere: natural-pace takes only (`eleven_v4` ignores speed flags).
- **Naming rule:** narration never reads out names or IDs — people, ticket keys (`ENGS-xx`), part numbers (`BRK-…`), certificate IDs, supplier names or similar record identifiers. Say role terms (“the ticket”, “the part”, “the owner”, “the certificate”). Product/platform names (ChangeProof, Jira, Confluence, Teamwork Graph, Rovo, MCP, Atlassian Forge) and literal UI labels (“Create change”, “Autofill from Jira”, “Material”, “Medium”, “Start assessment & scan”) stay.
- Audio is narration only; no music or sound effects.

## Sync and timing rules

- Video scenes play at original 25 fps speed. Nothing is sped up or slowed down.
- A cue's next start must be at or after the previous **full audio-file duration** + gap (≥0.25 s; current scenes use 0.40 s). Do not rely on speech-end padding alone.
- **Freeze-frame sync:** when narration needs more time than the next visual action allows, freeze the last frame before the next action (duplicate frames) for the required duration, then resume at the next frame. The held frame stays on screen while narration finishes and through the gap; no next-cue cursor/visual motion starts while the current cue's speech is still running.
- Hold duration is a multiple of 0.04 s (25 fps frame grid).
- Source-to-output mapping: `output(S) = (S − clipStart) + Σ(hold durations whose source + 0.04 ≤ S)`.
- Card Scene 1 owns its timing: beats advance after the previous cue fully finishes (0.40 s gaps, 1.10 s final dwell); it has no webm source and no holds.
- `legacy/scenes/N/timing.json` is the machine-readable timing authority for legacy cues, holds and scene duration; HyperFrames scenes record their computed timeline alongside the composition as `hyperframes/compositions/scene-N.timing.json`.

## Current production reference

### Scene map and runtimes

| Scene | Source | Preview | Built preview |
|---|---|---|---|
| Scene 1 — Hook, welcome, the problem (card) | none; webm 00:00–15.60 unused | `legacy/scenes/1/preview.mp4` | 50.97 s |
| Scene 2 — Settings | webm 00:15.60–00:30.04 | `legacy/scenes/2/preview.mp4` | 33.20 s |
| Scene 3 — Impact Workspace, two ways in, register and gaps | webm 00:30.04–01:47.68 | `legacy/scenes/3/preview.mp4` | 85.18 s |
| Scene 4 — AI findings, certificate renewal, dispositions, gap resolutions | webm 01:47.68–03:42.64 | `legacy/scenes/4/preview.mp4` | 131.04 s |
| Scene 5 — CCB packet, board approval, audit trail, close | webm 03:42.64–04:28.64 | `legacy/scenes/5/preview.mp4` | 59.00 s |

- Next assembled runtime: 50.97 + 33.20 + 85.20 + 131.04 + 59.00 ≈ **359.41 s** (next release: `releases/3.mp4`).
- Preview files also carry `audio/cue-*.mp3` and (video scenes) `sceneN-captions.ass` / `sceneN-preview-captions.ass`. Scene 1 cards have no bottom caption pill.

### Current holds (output timeline)

- **Scene 2:** 04.40–06.44 Projects & Data Scopes before scrolling; 08.68–16.44 Issue Type Mapping; 19.20–25.80 roles matrix + Rovo/MCP toggles + Save configuration frozen through the rest of cue 3 speech and gap; 30.80–33.16 final frame through closing dwell.
- **Scene 3:** 09.44–09.96 Create-change hover; 36.88–38.64 Draft toast; 56.64–58.54 parsed intake form; 72.34–74.38 pruning banner; 79.98–80.26 Register list; 84.06–85.10 Open Gaps list.
- **Scene 4:** 02.32–03.68 idle Ask AI drawer before Analyze; 18.08–18.96 findings list before selecting; 35.68–40.72 Certifications list before opening the expiring certificate; 47.76–49.84 filled Renew certificate dialog before Record renewal; 95.20–97.56 filled resolution note before Resolve gap; 126.64–131.00 empty Open Gaps state before Generate packet click.
- **Scene 5:** 06.56–13.44 CCB packet page before Issue packet; 20.44–21.08 voting page before Approve; 48.96–53.12 Audit Trail list before Workspace; 57.64–58.96 final Impact Workspace frame for the closing tagline.

### Assets and card style

- Product assets are carried verbatim from `.assets/` — never redrawn, traced or approximated: `brand/changeproof-lockup.svg` (header and Welcome hero), `icons/impact.svg`, `icons/coverage.svg`, `icons/gap.svg`.
- Scene 1 Beat 1's coverage gauge is generated original illustration (no tiny coverage icon); other simple geometry is generated illustration.
- Minimal card direction (Scene 1): one focal point per beat, small headline + one supporting line max, generous whitespace, calm motion, number ↔ arc mapping exact (a 65% coverage gauge fills 65% of the ring and shows `65%`), no helper footers/paragraphs/nested widgets, no false visual claims.
- Scene 1 typography: left two-line headlines; Beat 3 citation “Terwiesch & Loch · Journal of Product Innovation Management · 1999” is visual only (not spoken).

### Known footage caveats (sync warnings)

- Settings sections are only hovered/scrolled; “Save configuration” is never clicked, and the Rovo/MCP toggles are already on.
- The packet is a **Conditional packet** (83.3% covered, 5 of 6 artifacts, 1 unreadable) — not a clean pass.
- Only **Engineering and Quality** approvals are recorded on screen; Manufacturing and Document Control are not.
- The final Workspace row still reads **“Assessing”**, not “Approved”.
- Nothing about MCP/Rovo querying is shown visually; that line rides over Audit Trail / the final Workspace hold.
- Scene 5: no event-detail drawer opens when the first Audit Trail row is clicked, so narration only claims the visible append-only rows + Export CSV.
- Scene 4: no speed-ups; long waits (AI analysis, Registry/workspace loads, gap-resolution typing) carry the narration naturally.
