"""Film 2 per-scene ElevenLabs VO (lines from scripts/video-2-sam-supplier.md)."""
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
    1: "Thirty-two days to expiry. Implementation in forty-four. This is how a launch gets blocked — quietly, in a spreadsheet nobody owns.",
    2: "This is ChangeProof. And this is the morning a certificate nearly blocked an entire supplier change.",
    3: "An expired supplier certificate rarely fails quietly. It blocks a P P A P approval. It creates an audit finding. And for most teams, its status lives in a spreadsheet, a shared drive, and somebody's inbox.",
    4: "Sam owns supplier qualification. Maya owns this change. Darius will sign it in front of an auditor. Elena keeps the documents current. One change, four people, one record.",
    5: "ChangeProof starts from a simple idea: the assessment should build itself from the links already in Jira and Confluence — and it should surface the certificate before the launch review does.",
    6: "Setup is Aisha's one-time job: project, issue types, a ninety percent bar, and the agent and M C P integrations switched on.",
    7: "Elena's registry is where the truth lives. The part, its supplier — and that certificate, with its expiry date staring everybody in the face.",
    8: "Maya runs the scan on the supplier change. And there it is — first gap on the list, high severity. The certificate expires before implementation. Found by the scan, not by the launch.",
    9: "She asks the agent what's blocking coverage. The certificate, right at the top. The agent explains — but Sam still has to act. That's the design.",
    10: "So Sam renews it. New certificate, valid well past implementation, evidence linked. The old one superseded — not deleted. Auditors love a chain they can follow.",
    11: "Back on the change, every remaining row gets an explicit decision — supplier, certificate, part, test plan — with Sam's name on the supplier rows where it belongs.",
    12: "Above the bar. And notice what's missing from this list: the certificate gap. Not clicked away — cleared by evidence. The rest are accepted openly, with notes, where the board can see them.",
    13: "The packet builds itself, conditional, coverage statement attached. Darius approves with a condition everyone can read. One decision, one audit event, no ambiguity later.",
    14: "Six months later the auditor asks about this supplier. Priya doesn't dig through inboxes. She filters the trail, opens the approval, exports the pack.",
    15: "One traced scan, from certificate to board decision. And other engineering agents can query that same scan through read-only M C P tools.",
    16: "For supplier quality teams in mid-market manufacturing. ChangeProof. Every change, fully traced.",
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
