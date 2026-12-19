# ChangeProof demo films — master plan (locked before filming)

**Status:** scripts written, awaiting user approval. Nothing in this plan may be
filmed or rendered until the user approves the script for that video.
The earlier `01-main/02-bonus-tech/03-board-audit` finals are **superseded — do not upload**.

## Deliverable shape (per user direction, 2026-12-19)

- **3 complete, standalone films.** Each film contains the _whole_ arc —
  Problem → Solution → Target audience (`overview.md`) and **all seven flows**
  (`user-flow.md`): F1 Maya assessment, F2 Darius approval, F3 Ask-agent,
  F4 Elena registry, F5 Sam cert renewal, F6 Priya audit, F7 Aisha setup.
- **No 5-minute limit.** Runtime is whatever the complete story needs
  (est. 9–12 min each). Devpost links the hero film; the other two are complete alternatives.
- **Voice:** ElevenLabs realistic narration only. No Edge/SAPI fallback in finals.
- **Edit:** HyperFrames (1920×1080, 30 fps, deterministic timeline). One scene per
  sub-composition; live footage, graphics and captions on separate tracks.

| Film            | Script                            | Lead persona / change seed                      | Opens with                          |
| --------------- | --------------------------------- | ----------------------------------------------- | ----------------------------------- |
| 1 — Hero        | `scripts/video-1-hero-maya.md`    | Maya · material change SP-1042                  | The problem (thin vs thorough)      |
| 2 — Supplier    | `scripts/video-2-sam-supplier.md` | Sam · supplier change (alternate seal supplier) | Expiring cert crisis, in medias res |
| 3 — Board/Audit | `scripts/video-3-darius-audit.md` | Darius + Priya · process/fixture change         | Audit question, six months later    |

All three share the world already seeded on the staging install
(`one-atlas-ixbx.atlassian.net`): PROC project configured, threshold 90%,
SP-1042 part, NordSeal supplier, ENGS Confluence pages, PROC-129…131.
Each film needs its **own fresh change** (PROC-128 is already assessed/issued).

## Why the previous finals failed — and the rule that prevents it

Root cause: voiceover was generated as unattributed lines and concatenated
blindly onto raw captures, so speech had no relationship to what was on screen.
**Rule: visuals first, timed scenes second, voice fitted to scenes third —
never the reverse.**

### Sync protocol (mandatory, per film)

1. **Capture per scene first, hybrid** (see `AGENTS.md`): 📸 screenshots of
   live states for static scenes; 🎬 short silent Browse clips for dynamic
   beats (scan running, agent streaming, recalc, packet/approval). Log each
   capture's state/duration and the visual trigger the VO names.
2. **Scene duration = capture duration** in the HyperFrames timeline
   (`data-start` / `data-duration` on every timed element): stills hold for
   their VO line's measured length, clips play at 1×. No global speed-ups,
   no padding music over mismatched speech.
3. **Write VO to the measured scene length**: target ≤2.5 words/sec
   (≈150 wpm). Count words per line before generation (scripts show counts).
4. **Generate ElevenLabs VO per scene**, measure each mp3 with ffprobe.
   If a line overruns its scene by >1.5 s, rewrite/regenerate _that line_ —
   never stretch, pad, or shift later scenes to compensate.
5. **Assemble in HyperFrames** with the VO audio starting exactly at its scene
   start; captions generated from the final VO timings (one caption track).
6. **QA gate before any "final" render**: contact sheet + per-scene check —
   for every scene, the VO line must name only things visible in that scene's
   frames. Any mismatch = fix script/VO/scene, re-render. No exceptions.

### Presenter narration (mandatory — see `AGENTS.md` for the standing rule)

The voice is a **presenter talking to the audience**, never a play-by-play
description of clicks/selections/UI labels. Two scene types:

- **Presenter scenes** (title, Problem, Solution, Audience, recap, end card):
  full-screen HyperFrames visuals, **no ChangeProof screen**. The presenter
  talks to the viewer about the idea; the screen shows designed content.
- **Implementation scenes** (setup, registry, scan, register, agent, coverage,
  renewal, packet, approval, audit): product UI on screen because the point
  must be shown. Speech stays topic-level and presentational ("One click, and
  ChangeProof traces everything this change touches…") — referring to the
  demonstration without narrating each click.

Captions are the presenter's spoken words, timed to their scene. Sync means
**topic correspondence** (approval talked about over the approval screen,
problem over problem visuals), verified per scene at the QA gate — not
click-level description. The earlier "action-anchored narration" wording in
this plan was wrong and is superseded by `AGENTS.md`.

## Capture plan (Browse MCP, live Atlassian site)

- Film the **staging-environment install** (development-env UI loads via the
  local tunnel proxy `localhost:8000`, which Chrome blocks:
  `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`).
- **Hybrid capture** (user-approved 2026-12-19): 📸 screenshots after each live
  action for static states; 🎬 short clips only for dynamic beats (scan, agent
  streaming, recalc, packet/approval). All actions performed live, in script
  order — no off-camera state changes inside a film's arc, except the scripted
  prep states noted in each script.
- Between films: create the film's fresh change, re-link artifacts, run the
  rehearsal scan off camera to the script's stated pre-film state, stop.

## Blockers that stop filming (resolve or explicitly accept first)

1. **ElevenLabs quota: resolved** — 30,000-char limit, 0 used (verified
   2026-12-19). VO generation unblocked. Do not substitute another voice silently.
2. **Teamwork Graph consent: verified granted** (Connected apps → Authorization,
   all 11 scopes checked on DEV+STG × Jira+Confluence, 2026-12-19). Scans still
   show Partial — API-level 401/403 on a field of the combined query, not
   missing consent. Gate: accept the Partial/manual-artifact framing in the
   scripts, or fund a code investigation in `src/integrations/teamwork-graph`
   to split/tolerate the failing field before filming TWG-discovery claims.
3. **Packet rule**: generation blocks until _zero_ open gaps (`packetBlocked`),
   so every film resolves/accepts gaps on camera before packet generation —
   scripts are written that way; do not improvise around it.

## HyperFrames build order (per film)

1. `hyperframes init` project per film (or one project, three compositions).
2. Scenes: title/problem stats (kinetic type from `overview.md` numbers) →
   persona cards → live-footage scenes with punch-ins/callouts → coverage
   statement scene → packet/approval scene → audit scene → solution recap,
   audience line, Codegeist end card (category + bonus claims + install note).
3. `hyperframes check --json` clean → snapshot review of every scene →
   render only after user approves the preview.

## Change control

Any script change goes here first: edit the script file, note it in this
section, then film/edit. **No improvising VO or scene order during capture.**
