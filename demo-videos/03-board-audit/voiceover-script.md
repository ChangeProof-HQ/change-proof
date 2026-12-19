# Copy 3 — Board & audit proof (~2:45)

Darius (CCB chair) + Priya (audit) + Sam (supplier quality). Starting state per
seed-checklist §5: packet v1 issued, exactly 1 open gap (expiring cert).
Covers FEAT-004, FEAT-005, FEAT-009, FEAT-010.

| Cue | ~Time | On screen (trigger) | Caption | Voiceover |
|---|---|---|---|---|
| 1 | 0:00 | Title → CCB Packet for `<ECO-___>`; Conditional banner; coverage statement | The board sees what was checked — and what was not. | “The board packet opens with a coverage statement, not a tick-box: what was checked, what was not, and what could not be read. One gap is open — the NordSeal certificate expires before implementation.” |
| 2 | 0:25 | Open the restricted row's evidence link area: reference + badge only | Unreadable stays visible — and in the denominator. | “The restricted costing page stays visible by reference and access status. It counts in the denominator until someone accepts the gap with a note. Nothing is silently dropped.” |
| 3 | 0:45 | Darius records approval: role + comment/condition (“re-validation before first lot; IATF renewal evidence by 2027-01-20”) → confirm | Conditional approval, on the record. | “Darius approves — conditionally. Role, condition and packet version are recorded, and an audit event is written with the decision. Recording is idempotent: a double-submit cannot duplicate it.” |
| 4 | 1:10 | Approval checklist ticks; packet shows approvals by role | Every required role, every decision, one record. | “Each required role's decision lands on the same packet version. When the checklist completes, the change is approved — never auto-approved, never by timeout.” |
| 5 | 1:30 | Cut to Registry → Certifications: NordSeal IATF **Expiring**; Sam opens Renew | Renewal before it blocks a launch. | “Meanwhile Sam renews the certificate in the Registry — new evidence for the right supplier and part. The old record is superseded, not deleted, and linked gaps recalculate.” |
| 6 | 1:55 | Change Workspace coverage updates; gap cleared | Gap cleared by evidence — coverage recalculated. | “Back on the change, the expiring-certification gap clears and coverage recalculates. The packet's coverage statement now tells the whole story.” |
| 7 | 2:15 | Audit Trail: filter by this change; open an event (actor, action, before/after, correlation ID); export CSV | Append-only. Exportable. Defensible in six months. | “Six months later, an auditor asks how this change was assessed. Priya filters the append-only audit trail, opens the approval event — actor, before and after, correlation ID — and exports the evidence pack.” |
| 8 | 2:40 | End card over packet/audit | Sign it now. Defend it later. — ChangeProof | “Signed now, defended later. ChangeProof.” |

## Claims → evidence map

- FEAT-004 packet/coverage statement/conditional — Cues 1–2 · FEAT-005 approval + audit + export — Cues 3–4, 7
- FEAT-010 cert renewal → gap recalc — Cues 5–6 · FEAT-009 registry link supplier/part — Cue 5
- Editor: if a second approval vote is needed to complete the checklist, film all votes
  in Cue 3's sequence and compress with cuts; keep the audit export's download visible.
