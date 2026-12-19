# InverterMount-1 — clear the gaps live (ENGS-40)

Candidate #4 for the Codegeist 2026 submission. The core-loop cut:
a design change at ~36% coverage whose seven gaps are cleared
**on camera**, disposition by disposition, ending in a regenerated
packet and live board votes. Category: **Apps for Software Teams**.

## Files

| File | Purpose |
|---|---|
| `invertermount-1-walkthrough-cropped.mp4` | **Use this one** — 4:17, 1600×900, silent (spliced final) |
| `invertermount-1-walkthrough.mp4` | Segment A raw capture (2000×1124, grey bars) |
| `invertermount-segmentA-cropped.mp4` | Segment A cropped (ends with the edit-date dialog) |
| `invertermount-segmentB-raw.mp4` | Segment B raw (regenerate → votes) |
| `voiceover-script.md` | Timed narration + caption text, 7 cues |
| `captions.srt` | Subtitle file to burn in or attach |

Splice at ~2:35 joins Segment A (live dispositions) to Segment B
(packet/votes) on the same change-workspace screen; the
implementation-date edit (2027-01-20) happened in the trimmed
middle and is visible in the header from the splice onward.
Trim the final ~5s loading tail in the editor.

## What happens on camera

1. Workspace → ENGS-40 at 36%, Assessing (packet v3 superseded).
2. Gaps tab: 7 gaps (6 missing dispositions + deferred Figma).
3. Seven live dispositions → **Affected**: CMM protocol (8093697),
   PPAP re-qualification (8224769), ECN-2026-040 (8323073),
   Figma drawing, ENGS-41 CNC stack-up, ENGS-42 thermal shock,
   ENGS-43 fixture re-calibration.
4. Recalculate → 100% (11/11); assign missing owners
   (ENGS-43 → Akintayo, Figma → Duncan Idaho) → 0 gaps.
5. **[splice]** Regenerate packet → v4 (100%, full TWG scope);
   issue; Engineering/Quality/Manufacturing votes → **Approved**.

## Dataset provenance (site: one-atlas-ixbx.atlassian.net, development env)

ENGS-40 pre-existed (Medium, owner Akintayo Lanre Moshood,
11 artifacts, packet v3 superseded/blocked, 0 of 4 checklist
votes on v3). Prep pass (unrecorded): SUP-104 dispositioned
Affected, Figma set Deferred (later dispositioned Affected live),
coverage recalculated to 36.4%. The implementation date was set
to 2027-01-20 during Segment A recording (trimmed at the splice).
Dispositions, owner assignments, packet regeneration, issue, and
all votes were performed live on camera.

## Bonus evidence in this cut

- **Teamwork Graph:** CMM/PPAP/Figma/ENGS-41/42 sourced via graph;
  packet scope “Teamwork Graph discovery included (full scope)”.
- **Rovo/MCP:** not featured in this cut (covered by NovaPoly /
  NovaPoly-2 / CheckoutRetry-1) — this cut’s strength is the live
  disposition → coverage → packet loop.