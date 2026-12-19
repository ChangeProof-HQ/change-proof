# demo-videos — ChangeProof film guide

This folder produces the three complete demo films for ChangeProof
(Codegeist 2026, **Apps for Specialized Industries**). `PLAN.md` is the build
plan; this file is the standing guide. If they disagree, this file wins on
narration/scene rules and `PLAN.md` wins on logistics.

## The films

- Three **complete standalone films** (`scripts/video-1-hero-maya.md`,
  `video-2-sam-supplier.md`, `video-3-darius-audit.md`). Each contains the
  whole arc: Problem → Solution → Target Audience (`docs/ChangeProof/overview.md`)
  and all seven flows (`user-flow.md`: F1 Maya assessment, F2 Darius approval,
  F3 Ask-agent, F4 Elena registry, F5 Sam cert renewal, F6 Priya audit, F7 Aisha setup).
- **No runtime limit.** A complete film is ~10–12 min. Never truncate the story
  to fit a limit. Devpost links Film 1; Films 2–3 are complete alternatives.
- The earlier `01-main/`, `02-bonus-tech/`, `03-board-audit/` finals are
  **superseded — never upload or link them.**

## Narration: presenter, never screen description (the core rule)

- The voice is a **presenter talking to the audience** (ElevenLabs realistic voice).
  Conversational, topic-level. It refers to what is being demonstrated; it does
  **not** narrate clicks, selections, cursor movement, or UI labels play-by-play.
  ✗ “Maya clicks Run impact scan. Now the stages tick by. Now on Open Gaps…”
  ✓ “One click, and ChangeProof traces everything this change touches — documents,
  tests, suppliers, certificates — and flags what still needs a decision.”
- **Captions = the presenter's spoken words**, timed to their scene. Captions are
  not a transcript of UI actions and are not tied to individual clicks.
- Speech and visuals must still be **about the same thing at the same time**:
  approval is talked about over the approval screen, the problem over problem
  visuals. The audience must never feel lost — topic correspondence, not
  literal description.

## Two scene types — never mix them up

1. **Presenter scenes (no ChangeProof screen).** Full-screen HyperFrames:
   title, Problem, Solution concept, Audience/personas, recap, end card.
   Designed visuals/text/stats/cards only. No product UI on screen.
2. **Implementation scenes (product screen shown).** Only where the point must
   be *shown*: setup, registry, scan, register, agent, coverage/gaps, cert
   renewal, packet, approval, audit trail. HyperFrames punch-ins/callouts
   support the presenter's topic; they do not turn speech into click narration.

## Sync protocol (how VO stays matched to screen)

1. Capture **per implementation scene first** (hybrid, below); log what state
   each capture shows. Scene duration is set from the capture: a still holds
   for its VO line's measured length; a clip plays at 1× its real duration.
2. No blind concatenation, no speed-ups/padding to force-fit audio.
3. Write VO to the measured scene length (≤ ~2.5 words/sec ≈ 150 wpm).
4. Generate ElevenLabs VO per scene; measure mp3s (ffprobe). Overrun >1.5 s →
   rewrite/regenerate that line. Never stretch or shift later scenes.
5. Assemble in HyperFrames: VO starts exactly at its scene start; one caption
   track generated from final VO timings.
6. **QA gate:** per scene, check the VO topic matches the visible frames and
   would make sense with eyes on screen. Any mismatch fails the render.

## Capture & build rules

- Capture via **Browse MCP** on the live Atlassian site, **hybrid**:
  - 📸 **Screenshots (primary, ~70–80% of implementation scenes)** — perform
    the action live, then screenshot the resulting state (2× device scale;
    element screenshots for callout targets). Static states: register,
    coverage/gaps, registry, packet, approval record, audit trail, settings.
    Stills take HyperFrames punch-ins/callouts cleanly and sync trivially.
  - 🎬 **Short clips (dynamic proof only)** — motion is the evidence:
    scan running (stages/progress/Partial banner), agent answer streaming,
    coverage recalculation, packet generate/issue, approval recording.
    Record silent, start/stop per beat, 1× speed in the final cut.
  - Screenshots are of the **real live app states**, never mockups or
    staged recreations; actions are performed live before each capture.
- Film the **staging-environment install** (`one-atlas-ixbx.atlassian.net`):
  the development-env UI loads via the local tunnel proxy, which Chrome blocks
  (`ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`).
- Build/edit in **HyperFrames** (1920×1080, 30 fps, one scene per
  sub-composition, deterministic paused timeline). `hyperframes check` clean
  and snapshot review of every scene before any render called final.
- Each film needs its **own fresh change** + rehearsal scan to the script's
  pre-film state. All story actions happen live on camera, in script order.
- Packet generation blocks until zero open gaps (`packetBlocked` in
  `src/services/coverage-packet/coverage.ts`) — scripts resolve/accept gaps
  on camera first. Do not improvise around product rules; check the code.
- Claims discipline: evidence, never certification (“certifies ISO/IATF” is
  forbidden). Teamwork Graph rows are only claimed when actually discovered
  (scan Partial state is narrated honestly if consent is pending).

## Blockers (stop and confirm with the user first)

- ElevenLabs quota: **30,000-char limit, 0 used** (verified 2026-12-19 after
  upgrade). **No silent TTS fallback** in finals (the old Edge-filled lines are superseded).
- Teamwork Graph consent: **verified granted** in Atlassian Administration →
  Connected apps → ChangeProof → Authorization (all 11 `read:graph:*` toggles
  checked on DEV + STG, Jira + Confluence, 2026-12-19). Scans still show
  Partial — the cause is API-level (a 401/403 on some field of the combined
  TWG query, e.g. goals/development artifacts), **not** missing consent.
  Do not claim TWG discovery that did not happen; fixing the Partial is a
  code investigation in `src/integrations/teamwork-graph`, not an admin toggle.

## Change control

Scripts in `scripts/` are the contract. Edit the script first, then film/edit.
Never improvise voiceover, scene order, or claims during capture. Update this
file and `PLAN.md` together when a rule changes — do not let the guide drift.
