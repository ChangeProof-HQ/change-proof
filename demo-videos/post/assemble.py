"""Assemble final narrated+captioned videos from walkthroughs + per-cue VO.

Per copy: retime captions.srt to the assembled voiceover, pad voiceover gaps so
speech roughly tracks the on-screen actions, speed the (mostly static) capture
slightly to absorb driving dead time, burn captions, mux audio.

Usage: python assemble.py <01-main|02-bonus-tech|03-board-audit>
Output: ../<copy>/<copy>-final.mp4 (+ <copy>-final.srt)
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
CONFIG = {
    # video_speed: capture speedup; trim_to: seconds of source video to use (Copy 2 cuts the Rovo segment)
    "01-main": {"video_speed": 1.35, "trim_to": None, "pause_after": {5: 14.0}, "walkthrough": "01-main-walkthrough.mp4"},
    "02-bonus-tech": {"video_speed": 1.15, "trim_to": 52, "pause_after": {2: 6.0}, "walkthrough": "02-bonus-tech-walkthrough.mp4"},
    "03-board-audit": {"video_speed": 1.2, "trim_to": None, "pause_after": {}, "walkthrough": "03-board-audit-walkthrough.mp4"},
}
CAPTION_TEXTS_02 = [
    "Same change, asked by the Rovo agent\nbehind ChangeProof.",
    "Analyze impact with AI drafts the assessment\nfrom the register itself.",
    "The unverified datasheet appears only\nas access blocked — never cited by content.",
    "Same read-only tools external MCP clients call:\nget_change_impact · get_coverage",
]


def run(cmd, cwd=None):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"FAILED: {' '.join(map(str, cmd))}\n{(r.stderr or r.stdout)[-2500:]}")
    return r


def probe_duration(path: Path) -> float:
    out = run(["ffprobe", "-v", "quiet", "-show_entries", "format=duration", "-of", "json", str(path)])
    return float(json.loads(out.stdout)["format"]["duration"])


def srt_time(s: float) -> str:
    ms = int(round(s * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    sec, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{sec:02d},{ms:03d}"


def read_caption_texts(srt_path: Path) -> list[str]:
    blocks = [b for b in srt_path.read_text(encoding="utf-8").strip().split("\n\n") if b.strip()]
    texts = []
    for b in blocks:
        lines = b.splitlines()[2:]
        texts.append("\n".join(lines))
    return texts


def silence(dest: Path, seconds: float) -> Path:
    run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
         "-t", f"{seconds:.3f}", "-c:a", "libmp3lame", "-q:a", "4", str(dest)])
    return dest


def main() -> int:
    key = sys.argv[1]
    cfg = CONFIG[key]
    folder = ROOT / key
    vo_dir = folder / "vo"
    meta = json.loads((vo_dir / "durations.json").read_text())
    durations = meta["durations"]
    n = len(durations)
    video = folder / cfg["walkthrough"]
    video_dur = probe_duration(video)
    if cfg["trim_to"]:
        video_dur = min(video_dur, cfg["trim_to"])
    target = video_dur / cfg["video_speed"]

    voice_total = sum(durations)
    extra_pauses = sum(cfg["pause_after"].values())
    gaps = max(1.2, min(6.0, (target - voice_total - extra_pauses) / max(1, n - 1)))

    # Build interleaved concat list: cue, silence, cue, ...
    work = folder / "vo" / "work"
    work.mkdir(exist_ok=True)
    parts: list[Path] = []
    starts: list[float] = []
    t = 0.0
    for i, d in enumerate(durations, start=1):
        starts.append(t)
        parts.append(vo_dir / f"cue-{i:02d}.mp3")
        t += d
        if i < n:
            gap = gaps + cfg["pause_after"].get(i, 0.0)
            parts.append(silence(work / f"silence-{i:02d}.mp3", gap))
            t += gap
    list_file = work / "concat.txt"
    list_file.write_text("ffconcat version 1.0\n" + "".join(
        f"file '{p.as_posix()}'\nduration {probe_duration(p):.3f}\n" for p in parts))
    vo_full = work / "vo-full.wav"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(list_file),
         "-ar", "44100", "-ac", "1", str(vo_full)])
    print(f"{key}: voice ends {t:.1f}s, target video {target:.1f}s (speed {cfg['video_speed']}x, gap {gaps:.1f}s)")

    # Retime captions to voice starts (cue i caption covers cue i speech).
    if key == "02-bonus-tech":
        texts = CAPTION_TEXTS_02
    else:
        texts = read_caption_texts(folder / "captions.srt")
    assert len(texts) == n, f"caption blocks {len(texts)} != cues {n} for {key}"
    srt_out = folder / f"{key}-final.srt"
    blocks = []
    for i, (start, dur, text) in enumerate(zip(starts, durations, texts), start=1):
        blocks.append(f"{i}\n{srt_time(start)} --> {srt_time(start + dur)}\n{text}")
    srt_out.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")

    final = folder / f"{key}-final.mp4"
    vf = f"setpts={1/cfg['video_speed']:.6f}*PTS,subtitles={srt_out.name}:force_style='FontSize=19,Alignment=2,MarginV=34,BorderStyle=3,Outline=1.5'"
    cmd = ["ffmpeg", "-y"]
    if cfg["trim_to"]:
        cmd += ["-t", str(cfg["trim_to"])]
    cmd += ["-i", video.name, "-i", str(vo_full.resolve()),
            "-filter_complex", f"[0:v]{vf}[v]",
            "-map", "[v]", "-map", "1:a",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-af", "apad", "-shortest", final.name]
    run(cmd, cwd=folder)
    print(f"{key}: wrote {final} ({probe_duration(final):.1f}s, {final.stat().st_size/1e6:.1f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
