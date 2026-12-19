"""Generate per-cue voiceover mp3s with ElevenLabs, retime captions, and report durations.

Usage: python generate_vo.py <copy-key>   (01-main | 02-bonus-tech | 03-board-audit)
Outputs: ../<copy-key>/vo/cue-##.mp3  and prints a timing table (cue durations + cumulative).
Captions are rewritten by retime_captions.py; this script only writes audio + durations.json.
"""
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

ELEVENLABS = shutil.which("elevenlabs.cmd") or shutil.which("elevenlabs")

HERE = Path(__file__).parent
ROOT = HERE.parent

CUES = {
    "01-main": [
        "A thin assessment and a thorough one look identical on paper. ChangeProof shows the difference. Every change, fully traced.",
        "This is a material change on seal kit SP-1042. New compound, high risk, implementation on the first of February. The next action is one click.",
        "The scan discovers candidate links across Jira, Confluence and Teamwork Graph, probes each artifact as Maya. Restricted content is never read. Then it computes coverage.",
        "Thirteen artifacts traced. Drawing, work instruction, control plan, PFMEA, test plan, training, the part, supplier and certificate. Six have no decision yet. One external datasheet is unverified. Redacted reference only, never its content. Coverage sits at fifty-four percent.",
        "The Rovo agent reads the same register and explains the blockers. The expiring certificate. The unreviewed rows. And the unverified datasheet, named as access blocked, not summarized.",
        "Note what did not happen. Nothing changed. The agent has no write path to the register. Every disposition that follows is a human decision.",
        "Coverage is the share of artifacts that are readable and dispositioned. The unverified datasheet stays in the denominator. Below ninety percent, the packet stays blocked.",
        "So we finish it. Test plan, PFMEA, test execution, the part and the certificate. Each marked affected. The certificate with a named reviewer.",
        "Recalculated. Ninety-two percent. The unreadable datasheet gap is accepted with a note. It stays in the statement. The expiring certificate condition stays on the record for the board.",
        "The packet generates. Labelled conditional. The coverage statement lists what was checked, what was not, and what could not be read, and why.",
        "Issue the packet, and it opens for board decision. The assessment is a working record, not a completed form. ChangeProof. Every change, fully traced.",
    ],
    "02-bonus-tech": [
        "Same change, asked by the Rovo agent behind ChangeProof.",
        "Analyze impact with AI drafts the assessment from the register itself. Findings, open questions, and recommended actions.",
        "The unverified FKM datasheet appears only as access blocked. Never cited by content.",
        "Behind this agent sit the same read-only tools external MCP clients call. get change impact, and get coverage. One scan, and every agent gets the same traced answer.",
    ],
    "03-board-audit": [
        "The board packet opens with a coverage statement, not a tick box. What was checked, what was not, and what could not be read. One artifact is unverified, and the NordSeal certificate expires before implementation.",
        "Unreadable stays visible, by reference and access status. It counts in the denominator until someone accepts the gap with a note. Nothing is silently dropped.",
        "Darius approves. Conditionally. Role, condition and packet version are recorded, and an audit event is written with the decision.",
        "Each required role's decision lands on the same packet version. When the checklist completes, the change is approved. Never auto-approved. Never by timeout.",
        "Meanwhile, the certificate is renewed in the Registry. New evidence for the right supplier and part. The old record is superseded, not deleted.",
        "The renewed certificate is valid past the implementation date, and the coverage statement now tells the whole story.",
        "Six months later, an auditor asks how this change was assessed. The append-only audit trail shows the actor, before and after values, and the correlation I D. And it exports as C S V.",
        "Signed now, defended later. ChangeProof.",
    ],
}

# Extra silence (seconds) inserted AFTER the cue index (0-based) when assembling.
PAUSE_AFTER = {
    "01-main": {4: 14.0},   # keep the agent thinking pause (cue 5)
    "02-bonus-tech": {1: 6.0},
    "03-board-audit": {},
}


def probe_duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "quiet", "-show_entries", "format=duration", "-of", "json", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(json.loads(out.stdout)["format"]["duration"])


def main() -> int:
    key = sys.argv[1]
    cues = CUES[key]
    out_dir = ROOT / key / "vo"
    out_dir.mkdir(parents=True, exist_ok=True)
    durations = []
    for i, text in enumerate(cues, start=1):
        dest = out_dir / f"cue-{i:02d}.mp3"
        if not dest.exists():
            print(f"[{key}] cue {i}/{len(cues)} -> {dest.name}")
            for attempt in range(5):
                r = subprocess.run(
                    [ELEVENLABS, "say", text, "--output", str(dest)],
                    capture_output=True, text=True,
                )
                if r.returncode == 0 and dest.exists():
                    break
                wait = 15 * (attempt + 1)
                print(f"  attempt {attempt + 1} failed (rc={r.returncode}); retry in {wait}s")
                time.sleep(wait)
            else:
                raise SystemExit(f"cue {i} failed after retries: {(r.stderr or r.stdout)[-500:]}")
        durations.append(round(probe_duration(dest), 3))
    (out_dir / "durations.json").write_text(json.dumps(
        {"key": key, "durations": durations, "pause_after": PAUSE_AFTER.get(key, {})}, indent=2))
    total = sum(durations)
    print(f"{key}: {len(cues)} cues, voice total {total:.1f}s")
    t = 0.0
    for i, d in enumerate(durations, start=1):
        print(f"  cue {i:02d}  start {t:7.1f}s  dur {d:5.1f}s")
        t += d + 1.2 + PAUSE_AFTER.get(key, {}).get(i - 1, 0.0)
    print(f"  assembled (1.2s gaps + pauses): {t:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
