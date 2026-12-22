"""Generate a HyperFrames scene composition with exact freeze-frame holds from a scene spec.

What it does
------------
- Reads a scene spec (same JSON shape as tools/specs/sceneN.json):
  scene, outputDir, clipStart, clipEnd, volume (optional), holds, cues.
- Validates timing: natural-speed clips only, 0.04 s frame grid for holds/source points,
  cue full durations and >= 0.25 s gaps, cues ending inside the scene.
- Copies raw recording + cue audio into the HyperFrames project (repo-relative assets),
  and extracts the exact held frame to a PNG for every hold.
- Writes a standalone HyperFrames composition at <project>/compositions/scene-<N>.html:
    * moving clips at data-playback-rate="1" (never sped up or slowed down)
    * each hold as <img class="clip" ...> for its computed duration (HyperFrames' freeze recipe)
    * one audio track for cue files with data-volume when spec volume is set
    * one caption element per cue, from cue start to speech end
  Re-running preserves anything outside the HF-GENERATED:START/END markers in an existing file
  and updates the root data-duration.
- Writes <project>/compositions/scene-<N>.timing.json with the computed timeline.

Usage
-----
    python pitch_deck/tools/hyperframes_timeline.py pitch_deck/tools/specs/scene3.json \
        --project pitch_deck/hyperframes \
        [--source path/to/raw-recording.webm] \
        [--composition compositions/scene-3.html] \
        [--force]

Requires ffmpeg and ffprobe on PATH. No absolute paths are written into the project.
"""
from __future__ import annotations

import argparse
import html
import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

PITCH = Path(__file__).resolve().parents[1]
REPO = PITCH.parent
DEFAULT_PROJECT = PITCH / "hyperframes"
FPS = 25
FRAME = 1.0 / FPS
WIDTH, HEIGHT = 1600, 900
START_MARK = "<!-- HF-GENERATED:START -->"
END_MARK = "<!-- HF-GENERATED:END -->"


def run(cmd: list[str], cwd: Path | None = None) -> str:
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    if r.returncode != 0:
        print(" ".join(map(str, cmd)))
        print(r.stdout[-3000:])
        print(r.stderr[-3000:])
        raise SystemExit(f"command failed: {r.returncode}")
    return r.stdout


def probe_duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout.strip()
    return float(out)


def fmt_t(value: float) -> str:
    s = f"{round(value, 4):.4f}".rstrip("0").rstrip(".")
    return s if s not in ("", "-0") else "0"


def on_grid(value: float) -> bool:
    return abs(value * FPS - round(value * FPS)) < 1e-6


def resolve_source(spec: dict, spec_path: Path, project: Path, cli_source: str | None) -> Path:
    raw = cli_source or spec.get("source")
    if not raw:
        raise SystemExit(
            "raw recording not specified: pass --source <file> or set \"source\" in the spec"
        )
    p = Path(raw).expanduser()
    if p.is_absolute():
        if p.exists():
            return p.resolve()
        raise SystemExit(f"raw source not found: {p}")
    for base in (project, PITCH, spec_path.parent, Path.cwd()):
        cand = (base / p).resolve()
        if cand.exists():
            return cand
    raise SystemExit(f"raw source not found: {raw}")


def resolve_cue(c: dict, spec: dict, spec_path: Path, project: Path) -> Path:
    p = Path(c["file"]).expanduser()
    if p.is_absolute():
        if p.exists():
            return p.resolve()
        raise SystemExit(f"cue audio not found: {p}")
    candidates = [project / p]
    if spec.get("outputDir"):
        candidates.append(PITCH / spec["outputDir"] / p)
    candidates += [spec_path.parent / p, Path.cwd() / p]
    for cand in candidates:
        cand = cand.resolve()
        if cand.exists():
            return cand
    raise SystemExit(f"cue audio not found: {c['file']}")


def ensure_asset(src: Path, dst: Path) -> None:
    """Copy src to dst unless they are the same file or dst already matches by size."""
    src = src.resolve()
    dst = dst.resolve()
    if src == dst:
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and dst.stat().st_size == src.stat().st_size:
        return
    shutil.copy2(src, dst)


def extract_hold_frame(source_video: Path, source_time: float, out_png: Path) -> None:
    out_png.parent.mkdir(parents=True, exist_ok=True)
    run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-ss", f"{source_time:.4f}", "-i", str(source_video),
        "-frames:v", "1", "-an", str(out_png),
    ])
    if not out_png.exists() or out_png.stat().st_size == 0:
        raise SystemExit(f"failed to extract hold frame at {source_time:.3f}s -> {out_png}")


def rel_posix(path: Path, start: Path) -> str:
    return Path(os.path.relpath(path.resolve(), start.resolve())).as_posix()


def build_timeline(spec: dict, spec_path: Path, project: Path, source: Path, comp_path: Path, force: bool = False):
    n = int(str(spec["scene"]).split("-")[-1])
    clip_start = float(spec["clipStart"])
    clip_end = float(spec["clipEnd"])
    holds = sorted(spec["holds"], key=lambda h: h["source"])
    cues = [dict(c) for c in spec["cues"]]

    if clip_end <= clip_start:
        raise SystemExit("clipEnd must be after clipStart")
    if not on_grid(clip_start) or not on_grid(clip_end):
        raise SystemExit("clipStart/clipEnd must be on the 25 fps (0.04 s) frame grid")
    for h in holds:
        if not on_grid(h["source"]):
            raise SystemExit(f"hold source {h['source']} is not on the 0.04 s frame grid")
        if not on_grid(h["duration"]):
            raise SystemExit(f"hold duration {h['duration']} is not a multiple of 0.04 s")

    total = round((clip_end - clip_start) + sum(float(h["duration"]) for h in holds), 4)

    # Cue audio + overlap/gap validation
    prev_end = None
    for c in cues:
        cue_src = resolve_cue(c, spec, spec_path, project)
        c["_src"] = cue_src
        c["_dur"] = round(probe_duration(cue_src), 3)
        st = float(c["start"])
        full_end = round(st + c["_dur"], 3)
        sp_end = round(st + float(c["speechDuration"]), 3)
        gap = None if prev_end is None else round(st - prev_end, 3)
        if gap is not None and gap < 0.25 - 1e-6:
            raise SystemExit(f"gap before {c['id']} is {gap:.3f}s (< 0.25 s)")
        if prev_end is not None and gap < 0:
            raise SystemExit(f"audio overlap at {c['id']}")
        if full_end > total + 1e-6:
            raise SystemExit(f"{c['id']} full audio ends at {full_end:.3f}s, after scene end {total:.3f}s")
        if sp_end > total + 1e-6:
            raise SystemExit(f"{c['id']} speech ends at {sp_end:.3f}s, after scene end {total:.3f}s")
        c["_full_end"] = full_end
        c["_sp_end"] = sp_end
        prev_end = full_end

    # Copy project-local assets.
    scene_assets = project / "assets" / "scenes" / str(n)
    raw_dst = scene_assets / f"source{source.suffix.lower()}"
    ensure_asset(source, raw_dst)

    audio_dsts = {}
    for c in cues:
        suffix = c["_src"].suffix.lower() or ".mp3"
        dst = scene_assets / "audio" / f"{c['id']}{suffix}"
        ensure_asset(c["_src"], dst)
        audio_dsts[c["id"]] = dst

    hold_pngs = {}
    for i, h in enumerate(holds, 1):
        png = scene_assets / "holds" / f"hold-{i:02d}.png"
        extract_hold_frame(source, float(h["source"]), png)
        hold_pngs[i] = png

    # Build clips: [moving video] -> [held still] -> [next moving video] ...
    # The last frame of each moving segment is the hold source frame; the still then repeats
    # that exact frame for the computed hold duration before source resumes at source + 0.04.
    clips = []
    t = 0.0
    prev = clip_start
    idx = 0
    hi = 0
    for h in holds:
        seg_end = round(float(h["source"]) + FRAME, 4)
        if seg_end > clip_end + 1e-9:
            raise SystemExit(f"hold at source {h['source']} is past clipEnd {clip_end}")
        play_dur = round(seg_end - prev, 4)
        if play_dur > 1e-6:
            idx += 1
            clips.append({
                "kind": "video", "id": f"clip-{idx:02d}", "start": round(t, 4),
                "duration": play_dur, "mediaStart": round(prev, 4),
            })
            t = round(t + play_dur, 4)
        hi += 1
        hold_dur = round(float(h["duration"]), 4)
        clips.append({
            "kind": "hold", "id": f"hold-{hi:02d}", "start": round(t, 4),
            "duration": hold_dur, "file": hold_pngs[hi], "source": float(h["source"]),
        })
        t = round(t + hold_dur, 4)
        prev = seg_end
    tail = round(clip_end - prev, 4)
    if tail > 1e-6:
        idx += 1
        clips.append({
            "kind": "video", "id": f"clip-{idx:02d}", "start": round(t, 4),
            "duration": tail, "mediaStart": round(prev, 4),
        })
        t = round(t + tail, 4)
    if abs(t - total) > 1e-3:
        raise SystemExit(f"timeline total {t:.4f}s does not match expected {total:.4f}s")

    comp_dir = comp_path.parent
    raw_rel = rel_posix(raw_dst, comp_dir)
    volume = spec.get("volume")

    # Generated markup (everything between the markers).
    lines = []
    for cl in clips:
        if cl["kind"] == "video":
            lines.append(
                f'    <video id="{cl["id"]}" class="clip shot" src="{html.escape(raw_rel)}" muted playsinline '
                f'data-start="{fmt_t(cl["start"])}" data-duration="{fmt_t(cl["duration"])}" '
                f'data-media-start="{fmt_t(cl["mediaStart"])}" data-playback-rate="1" data-hf-media-start-basis="local" data-track-index="0"></video>'
            )
        else:
            frame_rel = rel_posix(cl["file"], comp_dir)
            lines.append(
                f'    <img id="{cl["id"]}" class="clip still" src="{html.escape(frame_rel)}" alt="" '
                f'data-start="{fmt_t(cl["start"])}" data-duration="{fmt_t(cl["duration"])}" data-track-index="0" />'
            )
    for c in cues:
        src_rel = rel_posix(audio_dsts[c["id"]], comp_dir)
        vol_attr = f' data-volume="{volume}"' if volume is not None else ""
        lines.append(
            f'    <audio id="{c["id"]}" class="clip vo" src="{html.escape(src_rel)}" '
            f'data-start="{fmt_t(float(c["start"]))}" data-duration="{fmt_t(c["_dur"])}" '
            f'data-hf-media-start-basis="local" data-track-index="1"{vol_attr}></audio>'
        )
    lines.append('    <div id="captions" class="caphost" data-layout-allow-caption-zone="true">')
    for c in cues:
        cap_raw = c.get("caption", c["text"]).replace("\\N", "\n")
        cap_lines = [ln for ln in cap_raw.splitlines() if ln != ""] or [c["text"]]
        inner = html.escape("\n".join(cap_lines))
        lines.append(
            f'      <div id="cap-{c["id"]}" class="clip cap" data-start="{fmt_t(float(c["start"]))}" '
            f'data-duration="{fmt_t(round(c["_sp_end"] - float(c["start"]), 4))}">{inner}</div>'
        )
    lines.append("    </div>")
    generated = "\n".join(lines)

    comp_id = f"scene-{n}"
    style = f"""    html, body {{ margin: 0; width: {WIDTH}px; height: {HEIGHT}px; overflow: hidden; background: #F7F9FC; }}
    #root {{ position: relative; width: 100%; height: 100%; overflow: hidden; background: #F7F9FC; }}
    .clip.shot, .clip.still {{ position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: cover; }}
    .caphost {{ position: absolute; inset: 0; pointer-events: none; z-index: 10; }}
    .cap {{ position: absolute; left: 0; right: 0; bottom: 28px; margin: 0 auto; width: fit-content; max-width: 1180px;
      background: rgba(9, 25, 52, 0.86); color: #ffffff; font: 24px/1.35 "Segoe UI", system-ui, sans-serif;
      padding: 10px 24px; border-radius: 8px; text-align: center; white-space: pre-line; }}"""

    default_doc = f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width={WIDTH}, height={HEIGHT}" />
    <title>ChangeProof — Scene {n}</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
{style}
      /* Add scene-specific visual layers/styles below; the generated timeline lives between the markers. */
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="{comp_id}" data-start="0" data-duration="{fmt_t(total)}" data-fps="{FPS}" data-width="{WIDTH}" data-height="{HEIGHT}">
{START_MARK}
{generated}
{END_MARK}
      <!-- Add overlays/callouts/annotations here (kept when the timeline is regenerated). -->
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      window.__timelines["{comp_id}"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
"""

    comp_path.parent.mkdir(parents=True, exist_ok=True)
    if comp_path.exists():
        old = comp_path.read_text(encoding="utf-8")
        if START_MARK in old and END_MARK in old:
            new = re.sub(
                re.escape(START_MARK) + r".*?" + re.escape(END_MARK),
                START_MARK + "\n" + generated + "\n" + END_MARK,
                old,
                count=1,
                flags=re.S,
            )
            new = re.sub(r'(<div[^>]*\bid="root"[^>]*\bdata-duration=")[^"]*(")', rf"\g<1>{fmt_t(total)}\g<2>", new, count=1)
            comp_path.write_text(new, encoding="utf-8")
        elif force:
            comp_path.write_text(default_doc, encoding="utf-8")
        else:
            raise SystemExit(f"{comp_path} exists without {START_MARK}/{END_MARK} markers; rerun with --force or choose another path")
    else:
        comp_path.write_text(default_doc, encoding="utf-8")

    manifest = {
        "scene": spec.get("scene", comp_id),
        "composition": comp_path.name,
        "duration": total,
        "fps": FPS,
        "width": WIDTH,
        "height": HEIGHT,
        "source": rel_posix(raw_dst, project),
        "holds": [
            {
                "index": i, "source": float(h["source"]), "duration": float(h["duration"]),
                "file": rel_posix(hold_pngs[i], project), "note": h.get("note", ""),
            }
            for i, h in enumerate(holds, 1)
        ],
        "clips": [
            {
                "id": cl["id"], "kind": cl["kind"], "start": cl["start"], "duration": cl["duration"],
                **({"mediaStart": cl["mediaStart"]} if cl["kind"] == "video" else {}),
                **({"source": cl["source"], "file": rel_posix(cl["file"], project)} if cl["kind"] == "hold" else {}),
            }
            for cl in clips
        ],
        "cues": [
            {
                "id": c["id"], "start": float(c["start"]), "fullDuration": c["_dur"], "fullEnd": c["_full_end"],
                "speechEnd": c["_sp_end"], "file": rel_posix(audio_dsts[c["id"]], project),
                "caption": c.get("caption", c["text"]),
            }
            for c in cues
        ],
    }
    timing_path = comp_path.with_suffix(".timing.json")
    timing_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return comp_path, timing_path, manifest


def main():
    p = argparse.ArgumentParser(description="Generate a portable HyperFrames scene composition with freeze-frame holds.")
    p.add_argument("spec", help="scene spec JSON path")
    p.add_argument("--project", default=str(DEFAULT_PROJECT), help="HyperFrames project directory (default: pitch_deck/hyperframes)")
    p.add_argument("--source", help="raw recording path (or use spec.source); relative paths resolve against project/repo")
    p.add_argument("--composition", help="composition output path relative to project (default: compositions/scene-N.html)")
    p.add_argument("--force", action="store_true", help="overwrite an existing composition even if it has no generated markers")
    a = p.parse_args()

    spec_path = Path(a.spec).resolve()
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    project = Path(a.project)
    if not project.is_absolute():
        project = (Path.cwd() / project).resolve()
    n = int(str(spec["scene"]).split("-")[-1])
    comp_path = (project / (a.composition or f"compositions/scene-{n}.html")).resolve()
    source = resolve_source(spec, spec_path, project, a.source)

    comp_path, timing_path, manifest = build_timeline(spec, spec_path, project, source, comp_path, force=a.force)
    print(f"wrote {comp_path}")
    print(f"wrote {timing_path}")
    print(f"  duration={manifest['duration']:.2f}s clips={len(manifest['clips'])} cues={len(manifest['cues'])} holds={len(manifest['holds'])}")
    comp_rel = rel_posix(comp_path, project)
    print(f"  next: cd pitch_deck/hyperframes && npx hyperframes lint {comp_rel}")
    print(f"  render: npx hyperframes render --composition {comp_rel} --fps 25 -o renders/scene-{n}.mp4")
    print(f"  finalize: ffmpeg -i renders/scene-{n}.mp4 -c:v copy -c:a aac -ar 44100 -ac 1 -movflags +faststart ../releases/scenes/{n}/preview.mp4")


if __name__ == "__main__":
    main()
