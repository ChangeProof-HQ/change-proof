"""Split Scene 13 (packet+approval two-clip segment) into 13 packet / 14 approval scenes.

For film-2-hf and film-3-hf: renames VO mp3s 14->15, 15->16, 16->17; generates new
13 (packet line) and 14 (approval line) via ElevenLabs; rewrites durations.json keys 13..17.
Scenes.json edits are done manually in each film dir (see scenes.json) - this script only fixes audio.
"""
import json
import shutil
import subprocess
import time
from pathlib import Path

ELEVENLABS = shutil.which("elevenlabs.cmd") or shutil.which("elevenlabs")
ROOT = Path(__file__).parent.parent

NEW_LINES = {
    "film-2-hf": {
        13: "The packet builds itself, conditional, coverage statement attached. Maya issues it, and voting opens.",
        14: "Darius approves with a condition everyone can read. One decision, one audit event, no ambiguity later.",
    },
    "film-3-hf": {
        13: "The packet generates — conditional, coverage statement attached. Maya issues it.",
        14: "Darius approves with his condition on the record. One decision, one audit event, replayable forever.",
    },
}


def probe(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "quiet", "-show_entries", "format=duration",
                          "-of", "json", str(path)], capture_output=True, text=True, check=True)
    return float(json.loads(out.stdout)["format"]["duration"])


def gen(text: str, dest: Path) -> None:
    for attempt in range(5):
        r = subprocess.run([ELEVENLABS, "say", text, "--output", str(dest)], capture_output=True, text=True)
        if r.returncode == 0 and dest.exists():
            return
        print(f"  retry {attempt + 1} for {dest.name} rc={r.returncode}")
        time.sleep(15 * (attempt + 1))
    raise SystemExit(f"failed {dest}: {(r.stderr or r.stdout)[-400:]}")


for film, lines in NEW_LINES.items():
    audio = ROOT / film / "assets" / "audio"
    # shift 16->17, 15->16, 14->15 (descending)
    for src, dst in [(16, 17), (15, 16), (14, 15)]:
        s, d = audio / f"scene-{src:02d}.mp3", audio / f"scene-{dst:02d}.mp3"
        if s.exists():
            s.replace(d)
            print(film, s.name, "->", d.name)
    old13 = audio / "scene-13.mp3"
    if old13.exists():
        old13.rename(audio / "scene-13-orig.mp3")
    for idx, text in lines.items():
        dest = audio / f"scene-{idx:02d}.mp3"
        if dest.exists():
            dest.unlink()
        print(film, "gen", idx)
        gen(text, dest)
    durations = {}
    for idx in range(1, 18):
        p = audio / f"scene-{idx:02d}.mp3"
        assert p.exists(), f"missing {p}"
        durations[idx] = round(probe(p), 3)
    (audio / "durations.json").write_text(json.dumps(durations, indent=2))
    print(film, "durations:", durations)
print("done")
