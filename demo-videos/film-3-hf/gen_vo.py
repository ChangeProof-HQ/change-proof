"""Film 3 per-scene ElevenLabs VO (lines from scripts/video-3-darius-audit.md, Scene 10 revised at capture)."""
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
    1: "Six months from now, a customer auditor will ask one question: how was this change assessed? This film is the answer.",
    2: "Most plants can't say what a change order costs. Publish a scorecard, and late approvals fall from twenty-seven to six percent. But none of that helps if the assessment itself can't be proven.",
    3: "A completed form is not evidence. It says the work was done. It cannot say what was checked, what was missed — or replay any of it a year later, in front of an auditor.",
    4: "Darius signs the change — and answers for it. Priya has to replay it. Maya owns the assessment. Elena and Sam supply the evidence that makes it defensible.",
    5: "ChangeProof replaces the form with a coverage statement. It scans the links already in Jira and Confluence, records a decision for every artifact — and states, in writing, what it did not check.",
    6: "Aisha sets it up once: the project, the issue types, a ninety percent bar, and the agent and M C P integrations.",
    7: "Elena keeps the record current — part, supplier, certificate — and the controlled document on the floor matching the one in the system. That's the baseline the scan will trust.",
    8: "Maya runs the scan on the fixture process change. Thirteen artifacts traced, fifty-four percent covered — and the packet button is greyed out. The system refuses to pretend.",
    9: "She asks the agent to draft the assessment. Findings, open questions, recommended actions — all from this register. Including the datasheet it cannot read. Maya closes it. She decides what survives.",
    10: "Meanwhile, Elena edits the work instruction. Maya re-runs the scan — and the register flags what changed since assessment. Her earlier decisions stay exactly as they were.",
    11: "Maya finishes the remaining decisions, and every leftover gap is accepted openly, with a note. Nothing silent. Nothing hand-waved.",
    12: "Sam clears the supplier side the same way: renewed certificate, valid past implementation, old record superseded.",
    13: "The packet generates — conditional, coverage statement attached. Darius approves with his condition on the record. One decision, one audit event, replayable forever.",
    14: "Now Priya answers the auditor. She filters the trail by this change. Opens the approval. Actor, before and after, correlation I D. Opens the packet. Exports the pack.",
    15: "Sign it with evidence. Defend it with the same evidence. One traced scan — also available to other agents through read-only M C P tools.",
    16: "For quality leaders and audit teams in mid-market manufacturing. ChangeProof. Every change, fully traced.",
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
