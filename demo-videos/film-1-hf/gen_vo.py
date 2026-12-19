"""Generate Film 1 per-scene ElevenLabs VO. Lines match scripts/video-1-hero-maya.md
(scene 15 shortened to fit its 9.8s approval clip). Outputs assets/audio/scene-XX.mp3 + durations.json."""
import json
import shutil
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "assets" / "audio"
OUT.mkdir(parents=True, exist_ok=True)
ELEVENLABS = shutil.which("elevenlabs.cmd") or shutil.which("elevenlabs")

LINES = {
    1: "Every change, fully traced. This is ChangeProof — built for the people who have to prove an engineering change is safe before it reaches the line.",
    2: "Here's the problem. Engineering change work consumes a third to a half of engineering capacity. Most organizations don't even know what their change orders cost. And a thin assessment looks exactly like a thorough one — until something ships.",
    3: "Today, that work is scattered. The P L M holds the product record. The spreadsheet holds the assessment. Email holds the approvals. And the missed work instruction, the missed test plan, the missed certificate — it shows up later. On the line, or in the audit.",
    4: "So meet the people who carry that risk. Maya, who owns the change. Darius, who signs it. Elena, who keeps controlled documents current. And Sam, who owns supplier certificates.",
    5: "ChangeProof takes a different starting point. Not another system of record — the links teams already create in Jira and Confluence. From those links, it builds the assessment itself.",
    6: "Setup takes minutes. Aisha picks the project, maps the issue types, sets the coverage bar — and turns on the agent and the M C P tools other agents will use.",
    7: "Everything the scan needs already lives in Elena's registry. The part. Its supplier. And that certificate — expiring before our implementation date. Keep that date in mind.",
    8: "One click, and ChangeProof traces everything this change touches — across Jira, Confluence and Teamwork Graph. It probes each artifact the way Maya would. Restricted content is never read.",
    9: "Thirteen artifacts, traced from the links themselves. Seven already have an explicit decision. And this datasheet? Unverified — referenced, redacted, never relied on. Coverage tells the truth: fifty-four percent.",
    10: "Maya doesn't have to guess what's missing. She asks the agent, and it answers from this same register — the expiring certificate, the unreviewed rows, the blocked datasheet. But notice: it changes nothing. Every decision that follows is hers.",
    11: "So she finishes the assessment the way it should be finished — deliberately. Test plan, P F M E A, test execution, the part, the certificate. Each one an explicit decision, each with an owner.",
    12: "Ninety-two percent. Above the bar. And the remaining gaps aren't swept away — they're decided, in writing, with conditions attached. That honesty is exactly what an auditor wants to see.",
    13: "And Sam discharges that certificate condition before it can block a launch. Renewed, valid past implementation. The old record superseded — the evidence chain stays intact.",
    14: "Now the board packet builds itself — coverage statement included: what was checked, what wasn't, and what couldn't be read. Labelled honestly: conditional. Maya issues it, and voting opens.",
    15: "Darius approves — conditionally. Role, condition, version, timestamp. On the record, exactly once.",
    16: "Six months later, when the auditor asks how this change was assessed, Priya doesn't reconstruct it from email. She pulls this trail, opens the decision, exports the pack. Done.",
    17: "That's ChangeProof. A working record, not a completed form — every row linked to its source, every gap visible until someone owns it. And the same traced scan, available to other engineering agents through read-only M C P tools.",
    18: "Built for mid-market discrete manufacturers — automotive suppliers, industrial equipment, electronics. ChangeProof. Every change, fully traced.",
}


def probe(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "quiet", "-show_entries", "format=duration",
                          "-of", "json", str(path)], capture_output=True, text=True, check=True)
    return float(json.loads(out.stdout)["format"]["duration"])


def main() -> None:
    durations = {}
    for idx, text in LINES.items():
        dest = OUT / f"scene-{idx:02d}.mp3"
        if not dest.exists():
            print(f"scene {idx:02d} ({len(text.split())}w) -> {dest.name}")
            for attempt in range(5):
                r = subprocess.run([ELEVENLABS, "say", text, "--output", str(dest)],
                                   capture_output=True, text=True)
                if r.returncode == 0 and dest.exists():
                    break
                print(f"  attempt {attempt + 1} failed rc={r.returncode}; retry in {15 * (attempt + 1)}s")
                time.sleep(15 * (attempt + 1))
            else:
                raise SystemExit(f"scene {idx} failed: {(r.stderr or r.stdout)[-400:]}")
        durations[idx] = round(probe(dest), 3)
    (OUT / "durations.json").write_text(json.dumps(durations, indent=2))
    total = 0.0
    for idx in sorted(durations):
        print(f"scene {idx:02d}: {durations[idx]:.1f}s (starts {total:.1f}s)")
        total += durations[idx] + 0.8
    print(f"voice total {sum(durations.values()):.1f}s; with 0.8s holds: {total - 0.8:.1f}s")


if __name__ == "__main__":
    main()
