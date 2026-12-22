"""Assemble approved scene previews into the next final release with stream copy.

Usage:
    python pitch_deck/tools/assemble_release.py pitch_deck/releases/3.mp4
    python pitch_deck/tools/assemble_release.py pitch_deck/releases/3.mp4 --scenes 1,2,3,4,5 --force

Reads scene preview.mp4 files in scene order (releases/scenes/N/preview.mp4 first, then
legacy/scenes/N/preview.mp4), checks the streams match, concatenates with ffmpeg's concat
demuxer (-c copy, faststart), and reports duration/frames.
Requires ffmpeg and ffprobe on PATH.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

PITCH = Path(__file__).resolve().parents[1]


def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries",
         "format=duration,size:stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,sample_rate,channels,nb_frames",
         "-of", "json", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    return json.loads(out)


def stream_signature(info):
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    a = next(s for s in info["streams"] if s["codec_type"] == "audio")
    return {
        "v_codec": v.get("codec_name"), "width": v.get("width"), "height": v.get("height"),
        "pix_fmt": v.get("pix_fmt"), "fps": v.get("r_frame_rate"),
        "a_codec": a.get("codec_name"), "sample_rate": a.get("sample_rate"), "channels": a.get("channels"),
    }


def main():
    p = argparse.ArgumentParser(description="Concatenate scene previews into a release mp4.")
    p.add_argument("output", help="release output path, e.g. pitch_deck/releases/3.mp4")
    p.add_argument("--scenes", default="1,2,3,4,5", help="comma-separated scene numbers in order (default: 1,2,3,4,5)")
    p.add_argument("--force", action="store_true", help="overwrite output if it exists")
    a = p.parse_args()

    scenes = [int(x) for x in a.scenes.split(",") if x.strip()]
    inputs = []
    for n in scenes:
        candidates = [
            PITCH / "releases" / "scenes" / str(n) / "preview.mp4",
            PITCH / "legacy" / "scenes" / str(n) / "preview.mp4",
        ]
        found = next((p for p in candidates if p.exists()), None)
        if not found:
            raise SystemExit(f"missing scene {n} preview (checked {candidates[0]} and {candidates[1]})")
        inputs.append(found)

    sigs = [stream_signature(probe(path)) for path in inputs]
    if any(sig != sigs[0] for sig in sigs[1:]):
        for n, sig in zip(scenes, sigs):
            print(n, sig)
        raise SystemExit("scene preview streams do not match; cannot stream-copy concat")

    out_path = Path(a.output)
    if not out_path.is_absolute():
        out_path = (Path.cwd() / out_path).resolve()
    if out_path.exists() and not a.force:
        raise SystemExit(f"output exists: {out_path} (use --force to overwrite)")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="changeproof-release-") as td:
        td_path = Path(td)
        concat_list = td_path / "concat.txt"
        lines = []
        for path in inputs:
            posix = path.resolve().as_posix().replace("'", "'\\''")
            lines.append(f"file '{posix}'")
        concat_list.write_text("\n".join(lines) + "\n", encoding="utf-8")
        tmp_out = td_path / "release.mp4"
        cmd = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-nostdin",
            "-f", "concat", "-safe", "0", "-i", str(concat_list),
            "-c", "copy", "-movflags", "+faststart", str(tmp_out),
        ]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print(r.stdout[-3000:])
            print(r.stderr[-3000:])
            raise SystemExit("ffmpeg concat failed")
        shutil.copy2(tmp_out, out_path)

    info = probe(out_path)
    print(f"wrote {out_path}")
    print(f"  scenes={scenes} duration={float(info['format']['duration']):.2f}s size={info['format']['size']} bytes")


if __name__ == "__main__":
    main()
