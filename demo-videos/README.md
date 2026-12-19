# Demo videos — ChangeProof (Codegeist 2026)

Three **new** videos, filmed on the **real Forge dev site** (Jira + Confluence),
from one seeded story. Category: **Apps for Specialized Industries** (manufacturing).
Bonus claims: Rovo agent (`rovo:agent`), Atlassian MCP (`rovo:mcp`), Teamwork Graph
(`read:graph:*` scopes) — all declared in `manifest.yml`.

| # | Folder | Runtime target | Claim it proves |
|---|---|---|---|
| 1 | `01-main/` | ~4:15 | Main Devpost video — Maya's end-to-end arc (FEAT-001–004, 006) |
| 2 | `02-bonus-tech/` | ~2:00 | Rovo cited answer + live MCP `get_change_impact`/`get_coverage` + TWG badges (FEAT-006/007) |
| 3 | `03-board-audit/` | ~2:45 | CCB conditional approval, audit trail export, cert renewal clears gap (FEAT-004/005/009/010) |

Shared rules for all three:

- Tagline on open/end card: **ChangeProof — Every change, fully traced.**
- Register vocabulary only: *affected, not affected, unknown, deferred*.
- Evidence, never certification: never say ChangeProof “certifies ISO/IATF compliance.”
- Restricted artifacts: reference + badge only on screen; blur any stray title in the editor.
- Capture 1600×900, silent; narration recorded/mixed over; captions burned in (`captions.srt`).
- ≤5:00, public YouTube. Devpost primary link = Copy 1; Copies 2–3 linked as bonus evidence.
- Do **not** film FEAT-013 (analytics dashboard): it has no screen in `src/ui/routes.tsx`.

Per-copy deliverables: `voiceover-script.md` (timed cues + on-screen triggers),
`captions.srt`, cropped MP4, claims→evidence map in the script footer.

Seed once, film all three from it: see `seed-checklist.md`.

## Finals (recorded 2026-12-19, staging install on one-atlas-ixbx.atlassian.net)

| File | Runtime | Contents |
|---|---|---|
| `01-main/01-main-final.mp4` | 3:03 | PROC-128: Ask-AI blockers → 5 dispositions → 92.3% → packet v1 Issued (Conditional) |
| `02-bonus-tech/02-bonus-tech-final.mp4` | 0:45 | Agent draft assessment; unverified datasheet access-blocked; MCP tools named in captions |
| `03-board-audit/03-board-audit-final.mp4` | 1:31 | Quality conditional approval → cert renewal (2026 superseded, 2027 valid) → audit detail + CSV export (`03-board-audit/audit-export-PROC-128.csv`) |

Post-production in `post/` (`generate_vo.py`, `edge_fill.py`, `assemble.py`):
per-cue ElevenLabs VO, gap-padding + slight capture speedup, caption burn-in.

**Known limits / polish pass:**

- Filmed on the **staging** install (development-env UI loads via the local tunnel
  proxy, which Chrome blocks with `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`).
- Scan is **Partial**: Teamwork Graph org-admin scope consent is still pending, so
  TWG-sourced rows and a live external MCP-client capture are not in these cuts.
  The 6 Confluence + 3 Jira artifacts were added manually (source = Manual).
- ElevenLabs quota exhausted mid-run: `01-main` cues 8/10/11 and `02-bonus-tech`
  cues 2/3/4 are Edge neural TTS. Re-record those lines when quota resets
  (delete the mp3s, rerun `post/generate_vo.py <copy>`, then `post/assemble.py <copy>`).
- Narration-to-action sync is approximate (captions match speech exactly; visuals
  drift by a few seconds in places). Upload finals to YouTube **public** and link
  Copy 1 as the Devpost video; keep Copies 2–3 as bonus-evidence links.

## Presenter films (current finals — use these)

Built per `AGENTS.md` + locked scripts in `scripts/`: presenter HyperFrames scenes
(no product screen) alternating with hybrid-capture implementation scenes
(📸 screenshots + 🎬 clips), ElevenLabs presenter voiceover fitted per scene.

| File | Runtime | Arc |
|---|---|---|
| `film-1/film-1-final.mp4` | 4:14 | Hero (Maya): problem → setup → registry → scan → agent → dispositions → coverage/gaps → renewal → packet → approval → audit |
| `film-2/film-2-final.mp4` | 3:14 | Sam-led supplier change (PROC-134): expiring-cert cold open → scan flags cert → renewal → packet/approval → audit |
| `film-3/film-3-final.mp4` | 3:11 | Darius/Priya-led process change (PROC-135): auditor question → scan → agent draft → re-scan flags changed doc → packet/approval → audit |

Projects: `film-1-hf/`, `film-2-hf/`, `film-3-hf/` (generator `build.py` + `scenes.json`
+ `gen_vo.py` per film; captures in `film-<n>/captures/` with `MANIFEST.md`).
Upload all three to YouTube **public**; link Film 1 on Devpost, Films 2–3 as alternatives/bonus evidence.
Known limits: scans are Partial (TWG consent verified granted in Connected apps;
Partial is an API field-level 401/403 — see `AGENTS.md`), so no TWG-discovered rows
are claimed; artifacts beyond Registry were added manually after the scan.
