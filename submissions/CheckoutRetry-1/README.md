# CheckoutRetry-1 — software change, partial scan (ENGS-32)

Candidate #3 for the Codegeist 2026 submission. The contrast cut:
a **software** change at 100% coverage whose packet honestly
discloses a partial scan and a retrospective date.
Category: **Apps for Software Teams**.

## Files

| File | Purpose |
|---|---|
| `checkoutretry-1-walkthrough-cropped.mp4` | **Use this one** — 2:55, 1600×900, silent |
| `checkoutretry-1-walkthrough.mp4` | Original 2000×1124 capture (grey bars) |
| `voiceover-script.md` | Timed narration + caption text, 8 cues |
| `captions.srt` | Subtitle file to burn in or attach |

## What happens on camera

1. Workspace → ENGS-32 (100%, Assessing).
2. Change workspace: partial-scan banner (Teamwork Graph
   unavailable), past-date warning, 7/7 reviewed, 0 gaps.
3. Ask AI → “Who’s unassigned?” — live answer confirms all
   7 artifacts have named reviewers.
4. Packet v2: retrospective banner, coverage statement with
   “partial scope” disclosure.
5. Issue packet (Engineering + Quality required) → both votes
   recorded live → **Approved**.
6. Audit Trail filtered to ENGS-32; close on workspace.

## Dataset provenance (site: one-atlas-ixbx.atlassian.net, development env)

ENGS-32 pre-existed complete (100%, 0 gaps, packet v1 issued
2026-12-01 with stale test votes). Prep pass (unrecorded):
assigned Duncan Idaho as reviewer on the checkout guide (5668865)
and regenerated the packet as a clean **v2** (disposition flip
forthcoming superseded → Regenerate; flipped back). Issue + votes
were performed live during recording. Note for judges exploring
the site afterwards: v1 remains in packet history.

## Bonus evidence in this cut

- **Rovo agent:** Cue 4 live Q&A.
- **Atlaskit MCP:** `get_change_impact` / `get_coverage` behind it.
- **Teamwork Graph:** Cue 2/5 — partial-scope disclosure when the
  graph is unavailable (contrast NovaPoly-2’s full-scope run).
