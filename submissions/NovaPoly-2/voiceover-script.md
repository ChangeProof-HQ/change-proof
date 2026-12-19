# NovaPoly-2 — voiceover & captions script

Video: `novapoly-2-walkthrough-cropped.mp4` · Runtime 3:54 (limit 5:00) · Silent capture — record this narration over it.

Pacing ~135 wpm; ≈ 370 words plus pauses while the agent answers and while dispositions are clicked. Align cues to on-screen triggers, not the clock (timestamps from frame checks).

## Script

### Cue 1 — 0:00 · Impact Workspace → ENGS-44 (66.67%, Assessing)

Caption:

> Some changes arrive almost done. This high-risk
> supplier switch is stuck at 67% coverage —
> and its packet can’t be generated yet.

Voiceover:
“Some changes arrive almost done. This one didn’t. Switching the PART-408 brake seal from Apex Seals to NovaPoly is a high-risk change stuck at sixty-seven percent coverage — and its board packet can’t even be generated yet.”

### Cue 2 — 0:08 · Change workspace: red coverage bar, 12 artifacts

Where: “Scan complete — 12 artifacts checked”, “Coverage incomplete 8 of 12”, register rows (registry certs, WI-109 via Teamwork Graph, CONF-999 pricing/NDA, SOP-042, redacted datasheet).
Caption:

> The scan traced twelve artifacts — registry records,
> Teamwork Graph links, Jira and Confluence pages.
> Eight are dispositioned. Three still need a decision,
> and one certificate expires before implementation.

Voiceover:
“ChangeProof traced twelve artifacts — registry records, Teamwork Graph links, Jira and Confluence pages. Eight are dispositioned. Three still need a decision, and one certificate expires before implementation.”

### Cue 3 — 0:20 · Open Gaps tab (4 gaps)

Where: expiring IATF cert (High), missing dispositions ×3 (IATF cert, SUP-108, PART-408).
Caption:

> Four gaps block the packet: an expiring
> IATF certificate, and three artifacts with
> no decision recorded yet.

Voiceover:
“Four gaps block the packet: an expiring IATF certificate, and three artifacts with no decision recorded yet. So first, ask the agent.”

### Cue 4 — 0:30–1:15 · Ask AI, live

Where: drawer opens (~0:30), chip “Why is coverage incomplete?” clicked, “Analyzing…” (~0:40), answer streams (~0:55 onward). **Pause narration while the answer appears.**
Caption:

> The Rovo agent reads the same register — and quotes
> SOP-042: the replacement supplier _must_ hold IATF
> certification valid past the implementation date.
> A hard gate, not a suggestion.

Voiceover (then pause for the answer):
“The built-in Rovo agent reads the same register — and quotes SOP-042 verbatim: the replacement supplier must hold IATF certification valid past the implementation date. A hard gate, not a suggestion.”

### Cue 5 — 1:20 · Live dispositions (IATF cert, NovaPoly reviewer + disposition, PART-408)

Where: three disposition menus clicked in sequence; Kevin Campbell typed and selected as NovaPoly reviewer.
Caption:

> So we finish the assessment: the certificate is
> affected, NovaPoly gets a named reviewer and an
> affected decision, and so does the part itself.

Voiceover:
“So we finish the assessment: the certificate is marked affected, NovaPoly gets a named reviewer and an affected decision — and so does the part itself.”

### Cue 6 — 1:55 · Recalculate (91.7%) → resolve expiring-cert gap

Where: coverage bar flips toward complete (11 of 12); gaps tab shows only the expiring IATF gap; resolve dialog with note (~2:15).
Caption:

> Recalculated: 91.7% covered. One gap remains —
> the expiring certificate — resolved with the
> renewal audit date and evidence owner recorded.

Voiceover:
“Recalculate: ninety-one point seven percent covered. One gap remains — the expiring certificate — resolved with the renewal audit date and who verifies the evidence. Zero open gaps.”

### Cue 7 — 2:30 · Generate packet → conditional packet (91.67%, 1 unreadable)

Where: confirm dialog (“Current coverage is 91.67%”), packet screen: conditional banner, redacted unverified datasheet, coverage statement.
Caption:

> Now the packet generates — honestly labelled
> conditional: one external datasheet couldn’t be
> verified, so only its reference is shown.

Voiceover:
“Now the packet generates — honestly labelled conditional: one external datasheet couldn’t be verified, so only its reference is shown, never its content.”

### Cue 8 — 2:55–3:54 · Issue packet + five board votes on camera

Where: Issue packet (~2:55), voting opens, five Approve dialogs in sequence (Engineering submitting at ~3:05, Supplier Quality last at ~3:45), “Board approved” banner at the end.
Caption:

> Five board roles vote — conditionally: re-validation
> before the first lot, IATF renewal evidence by
> January ninth. Board approved.

Voiceover:
“Five board roles vote on the record — Engineering, Quality, Manufacturing, Document Control, Supplier Quality — approved with conditions attached. Stuck at sixty-seven percent, finished live, board approved. That’s ChangeProof.”

## Editor notes

- The agent answer (Cue 4) needs its ~25s thinking pause kept — it proves the answer is computed live from the register/MCP tools, not canned.
- Bonus evidence: Rovo agent = Cue 4; MCP (`get_change_impact`/`get_coverage`) = the tools behind that answer; Teamwork Graph = Cue 2’s graph-discovered artifacts (WI-109 “Teamwork Graph” source, packet scope line).
- Upload captioned/narrated cut to YouTube **public**; Devpost deadline Dec 22, 2026 @ 9:00pm GMT+1.
