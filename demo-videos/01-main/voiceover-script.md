# Copy 1 — Main Devpost video (~4:15)

Silent capture `01-main-walkthrough.mp4` (1600×900). Narrate ~135 wpm; align to
on-screen triggers, not the clock. Keep the agent's thinking pause — it proves the
answer is computed live. Persona: Maya. Covers FEAT-001–004, FEAT-006, Teamwork Graph.

| Cue | ~Time | On screen (trigger) | Caption | Voiceover |
|---|---|---|---|---|
| 1 | 0:00 | Title card → Impact Workspace list | A thin assessment and a thorough one look identical — until something ships. | “A thin assessment and a thorough one look identical on paper. ChangeProof shows the difference. Every change, fully traced.” |
| 2 | 0:15 | Open `<ECO-___>` — material change, SP-1042, owner Maya, impl. date 2027-02-01, **Run impact scan** is the primary action | One workspace: the change, its part, its owner, its next action. | “This is a material change on seal kit SP-1042 — new compound, high risk, implementation on the first of February. The next action is one click.” |
| 3 | 0:30 | Click **Run impact scan**; stages discovering → probing → computing; progress bar + ETA | Discovering links in Jira, Confluence and Teamwork Graph. Probing access. Computing coverage. | “The scan discovers candidate links across Jira, Confluence and Teamwork Graph, probes each artifact as Maya — restricted content is never read — then computes coverage.” (If banner shows *Partial*: add “Teamwork Graph is unavailable, so the scan continues on direct links and says so.”) |
| 4 | 0:55 | Register: 13 rows; one row **Redacted / Unverified** (external datasheet, title hidden by design) | 13 artifacts traced. 6 still have no decision. 1 cannot be read yet. | “Thirteen artifacts traced — drawing, work instruction, control plan, PFMEA, test plan, training, the part, supplier and certificate. Six have no decision yet. One external datasheet is unverified: redacted reference only, never its content. Coverage sits at fifty-four percent.” |
| 5 | 1:25 | **Ask AI** → chip “Why is coverage incomplete?” (keep the answer pause) | The agent reads the same register — and cites it. | *(pause while it answers)* “The Rovo agent reads the same register and explains the blockers: the expiring certificate, the unreviewed rows, the unverified datasheet named as access-blocked — not summarized.” |
| 6 | 1:55 | Close drawer (nothing accepted) → Coverage/Gaps glance | The agent advises. Humans decide. | “Note what did not happen: nothing changed. The agent has no write path to the register — every disposition that follows is a human decision.” |
| 7 | 2:15 | Coverage tab: 53.9% bar below 90% threshold; gap list | Coverage counts only readable artifacts with an explicit decision. | “Coverage is the share of artifacts that are readable and dispositioned. The unverified datasheet stays in the denominator. Below ninety percent, the packet stays blocked.” |
| 8 | 2:40 | Set remaining dispositions live (TP-1042, PF-1042, PROC-130, SP-1042, IATF cert → Affected; cert reviewer assigned) | Finishing the assessment, row by row. | “So we finish it: test plan, PFMEA, test execution, the part and the certificate — each marked affected, the certificate with a named reviewer.” |
| 9 | 3:15 | Recalculate → 92.3% (12/13); accept the unreadable-datasheet gap with note; leave expiring-cert gap open for the board | The cert expires before implementation — visible, owned, not hidden. | “Recalculated: ninety-two percent. The unreadable datasheet gap is accepted with a note — it stays in the statement. The expiring certificate stays open, owned, for the board to condition on.” |
| 10 | 3:45 | Coverage recalculates ≥ threshold → **Generate packet** → packet screen, Conditional banner (restricted page) | Packet generated — honestly labelled conditional. | “Coverage recalculates. The packet generates — labelled conditional, because one artifact could not be read. The coverage statement lists what was checked, what was not, and what could not be read, and why.” |
| 11 | 4:00 | **Issue packet**; change moves to In review; end card | ChangeProof — Every change, fully traced. | “Issue the packet, and it opens for board decision. The assessment is a working record, not a completed form. ChangeProof — every change, fully traced.” |

## Claims → evidence map (for the Devpost text)

- FEAT-001 intake/workspace — Cues 2, 4 · FEAT-002 scan + register + access redaction — Cues 3–4
- FEAT-003 coverage/gaps — Cues 7–9 · FEAT-004 packet + coverage statement — Cues 10–11
- FEAT-006 Rovo agent, human-accepts — Cues 5–6 · Teamwork Graph — Cue 3 stage text + row sources
- Editor: trim dead scan time inside the progress state; keep ≥3s of each stage label visible.
