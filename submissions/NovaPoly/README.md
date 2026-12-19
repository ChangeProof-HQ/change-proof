# NovaPoly — supplier qualification demo (PROC-127)

Candidate #1 for the Codegeist 2026 submission. Category:
**Apps for Software Teams**.

## Story in one line

Qualify NovaPoly Components (SUP-108) as an alternate source for the
PART-408 hydraulic brake seal kit, replacing single-source Apex Seals
(SUP-107) — and prove, artifact by artifact, what was checked,
what couldn't be read, and what the board approved conditionally.

## Files

| File | Purpose |
|---|---|
| `changeproof-hackathon-walkthrough-cropped.mp4` | **Use this one** — 3:03, 1600×900, silent |
| `changeproof-hackathon-walkthrough.mp4` | Original 2000×1124 capture (grey bars) |
| `voiceover-script.md` | Timed narration + caption text, 8 cues |
| `captions.srt` | Subtitle file to burn in or attach |

## Dataset provenance (site: one-atlas-ixbx.atlassian.net, development env)

Pre-existing on the site (reused, not created for the video):
registry PART-408 / SUP-107 / SUP-108 and certificates
(IATF-NP-2026-408, ROHS-APX-2026-408), Confluence WI-109 (9437185)
and SOP-042 (9666561), Jira ENGS-45 and PROC-126, and the earlier
ENGS-44 change built on the same scenario.

Created fresh for this video (all through the UI):
Jira ticket PROC-127 → ChangeProof record (Supplier, High risk,
impl. 2027-01-15) → impact scan (5 registry artifacts) → manual
artifacts WI-109, SOP-042, ENGS-45, PROC-126, external datasheet →
dispositions + reviewers → 6 gap resolutions → coverage 80% (8/10),
0 open gaps → CCB packet v1 (conditional) → 5/5 board approvals
with conditions → status **Approved**.

## On-screen map (for narration/editing)

| ~Time | Screen | Beat |
|---|---|---|
| 0:00 | Impact Workspace | PROC-127 row, 80%, Approved |
| 0:08 | Change workspace | Scan complete, coverage bar, register |
| 0:20 | Open Gaps tab | 0 open gaps |
| 0:30 | Ask AI drawer | Live answer flags ENGS-45 vs SOP-042 |
| 1:25 | CCB packet | Conditional banner (2 redacted), 5/5 votes |
| 2:00 | Registry → Certifications | Expiring/unverified certs |
| 2:30 | Audit Trail | PROC-127 events, correlation IDs |
| 2:55 | Workspace | Closing shot |

## Devpost draft text (paste-ready)

**Tech requirement:** ChangeProof is an Atlassian Forge app
(Jira + Confluence Custom UI, Forge SQL, resolvers) for engineering
change impact assessment: it traces a change across registry records,
Teamwork Graph relationships, and linked Jira/Confluence evidence,
verifies coverage and gaps, and produces a CCB approval packet —
all shown live in the video on a development site.

**Bonus prizes to claim:**
- *Best Agents — Rovo:* `rovo:agent` module (“ChangeProof Impact
  Agent”) powers the in-product Ask AI drawer; see Cue 4 of the video.
- *Best app with Atlassian MCP:* `rovo:mcp` module exposing read-only
  `get_change_impact` and `get_coverage` tools (`agent/mcp`), which
  the agent uses to ground its answer.
- *Best Teamwork Graph integration:* manifest graph scopes +
  graph-discovered artifacts in the impact register (packet scope
  line: “Teamwork Graph discovery included”).

**Access / install instructions for judges:** install the Forge app
from the linked development environment
(`forge install -e development -s one-atlas-ixbx.atlassian.net`),
then open ChangeProof from Jira → Apps → ChangeProof. The demo
change is PROC-127 (“ECO: Qualify NovaPoly EPDM seal as alternate
source for PART-408”, Approved). _[TX: confirm the sharing/install
link before submitting.]_
