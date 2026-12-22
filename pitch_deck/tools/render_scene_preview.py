"""Render a video-scene preview from a spec JSON.

Usage:
    python pitch_deck/tools/render_scene_preview.py pitch_deck/tools/specs/scene3.json
    python pitch_deck/tools/render_scene_preview.py <spec.json> --out <override.mp4>
    python pitch_deck/tools/render_scene_preview.py <spec.json> --source <recording.webm>

Spec fields: scene, outputDir, clipStart, clipEnd, volume (optional), voice (optional),
holds [{source, duration, note}], cues [{id, file, start, speechDuration, text, caption}].
Writes preview.mp4, sceneN-captions.ass and timing.json into the scene's outputDir.
Requires ffmpeg and ffprobe on PATH.
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

PITCH = Path(__file__).resolve().parents[1]
REPO = PITCH.parent


def run(cmd):
    r = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    if r.returncode != 0:
        print(r.stdout[-3000:])
        print(r.stderr[-3000:])
        raise SystemExit(f"command failed: {r.returncode}")
    return r.stdout


def probe_dur(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout.strip()
    return float(out)


def ts(sec):
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def posix_arg(path):
    """Path argument for ffmpeg filters: repo-relative POSIX path when inside the repo."""
    p = Path(path).resolve()
    try:
        return p.relative_to(REPO.resolve()).as_posix()
    except ValueError:
        return p.as_posix()


def scene_number(spec):
    if "sceneNumber" in spec:
        return int(spec["sceneNumber"])
    return int(str(spec["scene"]).split("-")[-1])


def resolve_source(spec, override):
    raw = override or spec.get("source")
    if not raw:
        raise SystemExit("raw recording not specified: pass --source <file> or set \"source\" in the spec")
    p = Path(raw).expanduser()
    if p.is_absolute():
        if p.exists():
            return p.resolve()
        raise SystemExit(f"raw source not found: {p}")
    for base in (PITCH, Path.cwd()):
        cand = (base / p).resolve()
        if cand.exists():
            return cand
    raise SystemExit(f"raw source not found: {raw}")


def build(spec_path, out_override=None, source_override=None):
    spec_path = Path(spec_path).resolve()
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    n = scene_number(spec)
    out_dir = (PITCH / spec["outputDir"]).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    source = resolve_source(spec, source_override)
    clip_start = spec["clipStart"]
    clip_end = spec["clipEnd"]
    holds = sorted(spec["holds"], key=lambda h: h["source"])
    cues = [dict(c) for c in spec["cues"]]

    for c in cues:
        c["_abs"] = out_dir / c["file"]
        if not c["_abs"].exists():
            raise SystemExit(f"missing cue audio: {c['_abs']}")
        c["_dur"] = round(probe_dur(c["_abs"]), 3)

    total = round((clip_end - clip_start) + sum(h["duration"] for h in holds), 4)
    print(f"=== {spec.get('scene', n)}: source {clip_start}->{clip_end} holds={[(h['source'], h['duration']) for h in holds]} total={total:.2f}s")

    prev_end = None
    ok = True
    for c in cues:
        st = c["start"]
        full_end = round(st + c["_dur"], 3)
        sp_end = round(st + c["speechDuration"], 3)
        gap = None if prev_end is None else round(st - prev_end, 3)
        if gap is not None and gap < 0.25 - 1e-6:
            ok = False
        if prev_end is not None and gap < 0:
            raise SystemExit(f"overlap at {c['id']}")
        if full_end > total + 1e-6:
            raise SystemExit(f"{c['id']} ends after total {full_end} > {total}")
        c["_full_end"] = full_end
        c["_sp_end"] = sp_end
        print(f"  {c['id']} start={st:6.2f} fullEnd={full_end:6.2f} speechEnd={sp_end:6.2f} gapPrev={('%.2f' % gap) if gap is not None else '  - '}  {c['text']}")
        prev_end = full_end
    print(f"  tail: last cue end {prev_end:.2f} -> total {total:.2f} = {total - prev_end:.2f}s gaps>=0.25: {ok}")
    if not ok:
        raise SystemExit("gap < 0.25 somewhere")

    # ASS captions: one dialogue per cue, from cue start to speech end.
    ass = """[Script Info]
ScriptType: v4.00+
PlayResX: 1600
PlayResY: 900
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Segoe UI,24,&H00FFFFFF,&H00FFFFFF,&H24341909,&H00000000,0,0,0,0,100,100,0,0,4,10,0,2,60,60,28,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    for c in cues:
        cap = c.get("caption", c["text"]).replace("\r", "").replace("\n", "\\N")
        ass += f"Dialogue: 0,{ts(c['start'])},{ts(c['_sp_end'])},Cap,,0,0,0,,{cap}\n"
    ass_path = out_dir / f"scene{n}-captions.ass"
    ass_path.write_text(ass, encoding="utf-8")

    # Video filter: trimmed source segments, cloned last-frame holds, burned-in captions.
    parts = []
    labels = []
    prev = clip_start
    for i, h in enumerate(holds):
        seg_end = round(h["source"] + 0.04, 4)
        if seg_end > clip_end + 1e-9:
            raise SystemExit("hold beyond clipEnd")
        parts.append(
            f"[0:v]trim=start={prev:.4f}:end={seg_end:.4f},setpts=PTS-STARTPTS,"
            f"tpad=stop_mode=clone:stop_duration={h['duration']:.4f}[v{i}]"
        )
        labels.append(f"[v{i}]")
        prev = seg_end
    if prev < clip_end - 1e-6:
        parts.append(f"[0:v]trim=start={prev:.4f}:end={clip_end:.4f},setpts=PTS-STARTPTS[v{len(holds)}]")
        labels.append(f"[v{len(holds)}]")
    parts.append("".join(labels) + f"concat=n={len(labels)}:v=1:a=0,ass={posix_arg(ass_path)}[v]")

    # Audio filter: delayed cues mixed at natural pace, optional gain, padded to total.
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-nostdin", "-i", posix_arg(source)]
    mix = []
    for i, c in enumerate(cues):
        cmd += ["-i", posix_arg(c["_abs"])]
        ms = int(round(c["start"] * 1000))
        parts.append(f"[{i + 1}:a]adelay={ms}|{ms}[a{i}]")
        mix.append(f"[a{i}]")
    vol = spec.get("volume")
    vol_f = f",volume={vol}" if vol else ""
    parts.append("".join(mix) + f"amix=inputs={len(cues)}:normalize=0:dropout_transition=0{vol_f},apad=whole_dur={total:.4f}[a]")

    out_mp4 = Path(out_override).resolve() if out_override else (out_dir / "preview.mp4")
    cmd += [
        "-filter_complex", ";".join(parts),
        "-map", "[v]", "-map", "[a]",
        "-t", f"{total:.4f}", "-r", "25",
        "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-movflags", "+faststart",
        str(out_mp4),
    ]
    run(cmd)
    duration = round(probe_dur(out_mp4), 3)
    print(f"  rendered duration={duration:.3f}s -> {out_mp4}")

    holds_out = []
    for h in holds:
        cum_prev = sum(x["duration"] for x in holds_out)
        o = round((h["source"] - clip_start) + cum_prev, 3)
        holds_out.append({"source": h["source"], "outputStart": o, "duration": h["duration"], "note": h.get("note", "")})

    video_rel = str(source)
    try:
        video_rel = source.relative_to(PITCH.resolve()).as_posix()
    except ValueError:
        video_rel = str(source)

    manifest = {
        "scene": spec.get("scene", f"scene-{n}"),
        "video": video_rel,
        "voice": spec.get("voice", {}),
        "sourceStart": clip_start,
        "sourceEnd": clip_end,
        "holds": holds_out,
        "preview": {"file": out_mp4.name, "duration": round(duration, 2)},
        "cues": [
            {
                "id": c["id"],
                "file": c["file"],
                "start": c["start"],
                "fullDuration": c["_dur"],
                "fullEnd": c["_full_end"],
                "speechEnd": c["_sp_end"],
                "text": c["text"],
            }
            for c in cues
        ],
    }
    (out_dir / "timing.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print("  wrote timing.json + captions")


def main():
    p = argparse.ArgumentParser(description="Render a ChangeProof video scene preview from a JSON spec.")
    p.add_argument("spec", help="path to scene spec JSON")
    p.add_argument("--out", help="override output mp4 path")
    p.add_argument("--source", help="override raw recording webm path")
    a = p.parse_args()
    build(a.spec, a.out, a.source)


if __name__ == "__main__":
    main()
