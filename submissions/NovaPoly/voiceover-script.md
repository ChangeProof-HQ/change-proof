# ChangeProof — demo video voiceover & captions script

Video: `changeproof-hackathon-walkthrough-cropped.mp4` · Runtime 3:03 (limit 5:00) · Silent capture — record this narration over it.

Pacing: ~135 words/minute. Total narration ≈ 320 words plus built-in pauses while the agent answers. Timestamps are approximate — align each cue to its **on-screen trigger** (click/scene change), not the clock. Caption text is the same words, broken into short lines for an editor or YouTube subtitle track.

## Script

### Cue 1 — 0:00 · Impact Workspace → opening PROC-127

Where: workspace list with PROC-127 (80%, Approved) at the top; the row is clicked immediately.
Caption:

> When an engineering change touches suppliers, certifications,
> work instructions and validation tests — how do you know
> you’ve checked everything, and what you missed?

Voiceover:
“When an engineering change touches suppliers, certifications, work instructions and validation tests, how do you know you’ve checked everything — and what you missed? This is ChangeProof.”

### Cue 2 — 0:08 · Change workspace: scan, coverage bar, register rows

Where: “Scan complete — 10 artifacts checked”, coverage bar at 80%, register table (certifications, WI-109, SOP-042, parts and suppliers).
Caption:

> ChangeProof traces every artifact a change touches —
> from the registry, Teamwork Graph, and linked
> Jira and Confluence pages — then gets an explicit
> disposition for each one.

Voiceover:
“ChangeProof is a Forge app for Jira and Confluence. For this change — qualifying NovaPoly as an alternate source for the PART-408 brake seal — it traced ten artifacts, from certifications and suppliers to work instructions and validation tests, and every one has an explicit disposition.”

### Cue 3 — 0:20 · Open Gaps tab (0 open)

Where: click on “Open Gaps (0)”, “No open gaps” empty state.
Caption:

> Coverage is more than a percentage. Gaps — expiring
> certificates, missing owners, unreadable artifacts —
> are tracked explicitly, with a recorded resolution
> for each one.

Voiceover:
“Coverage is more than a percentage. ChangeProof tracks gaps explicitly — expiring certificates, missing owners, unreadable artifacts — and every resolution is recorded with a note. Right now: zero open gaps.”

### Cue 4 — 0:30–1:15 · Ask AI drawer (live)

Where: “Ask AI” opens, “New chat”, starter chip “Why is coverage incomplete?” clicked (~0:48), “Analyzing impact register…” (~0:50), answer streams in (~1:00). **Pause narration while the answer appears.**
Caption:

> The built-in Rovo agent answers from the same evidence.
> Here it flags the restricted validation ticket ENGS-45
> against SOP-042’s mandatory re-run rule — and detects
> the conflict. Restricted content itself is never exposed.

Voiceover (start as the drawer opens, then pause):
“And when the board asks why coverage isn’t one hundred percent, the built-in Rovo agent answers from the same evidence — flagging the restricted validation ticket against SOP-042’s mandatory re-run rule, and detecting the conflict. Restricted content is never exposed — only its reference and access status.”

### Cue 5 — 1:25 · CCB packet: conditional banner, coverage statement, board votes

Where: packet screen — “Conditional packet: 2 unreadable artifacts”, coverage statement 80% (8/10), “Board approved”, votes for Engineering, Quality, Manufacturing, Document Control, Supplier Quality; resolved-gaps list expands.
Caption:

> The assessment becomes a CCB packet: coverage statement,
> checked versus unreadable scope, resolved gaps, and
> board votes — approved, with conditions.

Voiceover:
“The assessment becomes a CCB packet: the coverage statement, what was checked versus what couldn’t be read, every resolved gap, and the board votes. Five of five roles approved — conditionally: re-validation before the first lot, and IATF renewal evidence due January ninth.”

### Cue 6 — 2:00 · Registry → Certifications tab

Where: “4 certificates need attention”, certification table with expiry/status/evidence (IATF-NP-2026-408 for NovaPoly visible).
Caption:

> Underneath, the registry tracks parts, suppliers and
> certifications. Expiry and verification status feed
> directly into gap detection.

Voiceover:
“Underneath, the registry tracks parts, suppliers and certifications — expiry and verification status feed directly into gap detection, so the next change inherits this knowledge instead of rediscovering it.”

### Cue 7 — 2:30 · Audit Trail filtered to PROC-127

Where: audit table with actor, action, timestamp, correlation ID. (There is a ~10s static pause here while the filter settles — trim it in the editor, or hold Cue 7’s line over it.)
Caption:

> Every disposition, gap resolution and vote lands in an
> append-only audit trail.

Voiceover:
“And every disposition, gap resolution and vote lands in an append-only audit trail, with actor, timestamp and correlation ID.”

### Cue 8 — 2:55 · Closing: back at the Impact Workspace

Where: workspace list, PROC-127 Approved at 80%.
Caption:

> ChangeProof — ship engineering changes with confidence:
> knowing what changed, what was checked, and what wasn’t.
> Built on Forge for Jira and Confluence, with a Rovo
> impact agent and read-only MCP tools.

Voiceover:
“ChangeProof: ship engineering changes with confidence — knowing what changed, what was checked, and what wasn’t. Built on Forge for Jira and Confluence, with a Rovo impact agent and read-only MCP tools for external engineering agents.”

## Editor notes

- Optional trim: the audit-filter pause around 2:35–2:45 (static screen). Cutting ~8s there is safe; narration timing above still works.
- The opening workspace shot is only ~3s before the click — hold/freeze it for 2s if the first caption needs more room.
- Bonus-prize evidence for the Devpost form (say it or put it in the description): Rovo agent = Cue 4; Atlassian MCP = the agent’s `get_change_impact` / `get_coverage` tools behind Cue 4, plus the closing line; Teamwork Graph = Cue 2’s traced relationships (registry + graph discovery in the packet scope).
- Upload the captioned/narrated cut to YouTube as **public** and link it in the Devpost submission before Dec 22, 2026 @ 9:00pm GMT+1.
