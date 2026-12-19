"""Generic HyperFrames builder: reads scenes.json + assets/audio/durations.json in this folder."""
import json
from pathlib import Path

HERE = Path(__file__).parent
DUR = {int(k): v for k, v in json.loads((HERE / "assets/audio/durations.json").read_text(encoding="utf-8")).items()}
MANIFEST = json.loads((HERE / "scenes.json").read_text(encoding="utf-8"))
HOLD = 0.8

CSS = """
@font-face { font-family: 'Inter'; src: url(../assets/fonts/inter-latin-400-normal-C38fXH4l.woff2) format('woff2'); font-weight: 400; }
@font-face { font-family: 'Inter'; src: url(../assets/fonts/inter-latin-600-normal-LgqL8muc.woff2) format('woff2'); font-weight: 600; }
@font-face { font-family: 'Inter'; src: url(../assets/fonts/inter-latin-700-normal-Yt3aPRUw.woff2) format('woff2'); font-weight: 700; }
#root { width:1920px; height:1080px; position:relative; overflow:hidden; background:#fff; font-family:'Inter',sans-serif; color:#172B4D; }
.kicker { font-size:30px; font-weight:600; letter-spacing:.22em; color:#0F766E; }
.mega { font-size:150px; font-weight:700; letter-spacing:-.03em; color:#0055CC; line-height:1; }
.mega2 { font-size:96px; font-weight:700; letter-spacing:-.02em; color:#172B4D; line-height:1.05; max-width:1400px; text-align:center; }
.sub { font-size:40px; font-weight:400; color:#44546F; }
.h { font-size:64px; font-weight:700; letter-spacing:-.02em; color:#172B4D; }
.line { font-size:36px; color:#44546F; max-width:1350px; }
.stat { font-size:44px; font-weight:600; color:#0055CC; max-width:1350px; }
.cards3,.cards4 { display:flex; gap:28px; }
.card { background:#F7F8F9; border-top:8px solid #0F766E; border-radius:16px; padding:34px 30px; width:400px; }
.card b { display:block; font-size:34px; color:#172B4D; margin-bottom:10px; }
.card span { font-size:30px; color:#44546F; line-height:1.35; }
.flow { display:flex; gap:18px; align-items:center; }
.node { background:#0C66E4; color:#fff; font-size:30px; font-weight:600; border-radius:14px; padding:22px 26px; }
.arrow { font-size:34px; color:#0F766E; font-weight:700; }
.wrap { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:44px; padding:90px; text-align:center; }
.frame { position:absolute; inset:0; background:#fff; overflow:hidden; }
.frame img { width:100%; height:100%; object-fit:cover; }
video.shot { width:100%; height:100%; object-fit:cover; }
"""


def presenter_html(items):
    out = ['<div class="wrap" data-hold="true">']
    for cls, text in items:
        if cls in ("cards3", "cards4"):
            cards = "".join(f'<div class="card anim"><b>{a}</b><span>{b}</span></div>' for a, b in
                            (p.split("|") for p in text.split("#")))
            out.append(f'<div class="{cls}">{cards}</div>')
        elif cls == "flow":
            nodes = '<span class="arrow">→</span>'.join(f'<div class="node anim">{n}</div>' for n in text.split("#"))
            out.append(f'<div class="flow">{nodes}</div>')
        else:
            out.append(f'<div class="{cls} anim">{text}</div>')
    out.append("</div>")
    return "".join(out)


def scene_html(idx, scene, dur):
    cid = f"scene-{idx:02d}"
    kind = scene["type"]
    anim = ""
    if kind == "presenter":
        body = presenter_html(scene["items"])
        anim = """
        const els = document.querySelectorAll('#root .anim');
        els.forEach((el, i) => {
          tl.fromTo(el, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.55, ease: 'power3.out' }, 0.15 + i * 0.45);
        });"""
    else:
        segs = scene["segments"]
        parts = []
        start = 0.0
        used = 0.0
        for j, seg in enumerate(segs):
            secs = seg.get("secs")
            if secs is None:
                secs = round(dur - used, 2)
            if seg["kind"] == "clip":
                parts.append(
                    f'<div class="frame"><video id="vid-{idx:02d}-{j}" class="clip shot" muted playsinline '
                    f'data-start="{start:.2f}" data-duration="{secs:.2f}" data-track-index="0" '
                    f'style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" '
                    f'src="../assets/captures/{seg["src"]}"></video></div>')
            else:
                fit = seg.get("fit", "cover")
                parts.append(
                    f'<div id="seg-{idx:02d}-{j}" class="clip frame" data-layout-allow-overflow data-start="{start:.2f}" '
                    f'data-duration="{secs:.2f}" data-track-index="0">'
                    f'<img class="zoom{j}" src="../assets/captures/{seg["src"]}" style="object-fit:{fit}" alt=""/></div>')
                if j == len(segs) - 1 and fit == "cover":
                    anim = (f"tl.fromTo('#root .zoom{j}', {{ scale: 1.0 }}, "
                            f"{{ scale: 1.06, duration: {secs:.2f}, ease: 'none' }}, {start:.2f});")
            start = round(start + secs, 2)
            used = round(used + secs, 2)
        body = "".join(parts)
    return f"""<!doctype html>
<html lang="en"><head><meta charset="UTF-8"/></head><body>
<template>
<style>{CSS}</style>
<div id="root" data-composition-id="{cid}" data-width="1920" data-height="1080">{body}</div>
<script>
  window.__timelines = window.__timelines || {{}};
  const tl = gsap.timeline({{ paused: true }});
  {anim}
  window.__timelines["{cid}"] = tl;
</script>
</template>
</body></html>
"""


def main():
    comp_dir = HERE / "compositions"
    comp_dir.mkdir(exist_ok=True)
    scenes = MANIFEST["scenes"]
    starts, total = {}, 0.0
    for sc in scenes:
        idx = sc["id"]
        dur = round(DUR[idx] + HOLD, 2)
        starts[idx] = (round(total, 2), dur)
        total = round(total + dur, 2)
    for sc in scenes:
        idx = sc["id"]
        (comp_dir / f"scene-{idx:02d}.html").write_text(
            scene_html(idx, sc, DUR[idx] + HOLD), encoding="utf-8")

    hosts, audios, caps = [], [], []
    for sc in scenes:
        idx = sc["id"]
        start, dur = starts[idx]
        hosts.append(
            f'<div id="host-{idx:02d}" class="clip" data-composition-id="scene-{idx:02d}" data-composition-src="compositions/scene-{idx:02d}.html" '
            f'data-start="{start:.2f}" data-duration="{dur:.2f}" data-track-index="0" data-width="1920" data-height="1080"></div>')
        audios.append(
            f'<audio id="vo-{idx:02d}" class="clip" data-track-index="1" data-start="{start:.2f}" '
            f'data-duration="{DUR[idx]:.2f}" src="assets/audio/scene-{idx:02d}.mp3"></audio>')
        caps.append(
            f'<div id="cap-{idx:02d}" class="clip cap" data-start="{start:.2f}" data-duration="{dur:.2f}">{sc["caption"]}</div>')

    index = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=1920, height=1080"/>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
  @font-face {{ font-family:'Inter'; src:url(assets/fonts/inter-latin-400-normal-C38fXH4l.woff2) format('woff2'); font-weight:400; }}
  @font-face {{ font-family:'Inter'; src:url(assets/fonts/inter-latin-600-normal-LgqL8muc.woff2) format('woff2'); font-weight:600; }}
  @font-face {{ font-family:'Inter'; src:url(assets/fonts/inter-latin-700-normal-Yt3aPRUw.woff2) format('woff2'); font-weight:700; }}
  * {{ margin:0; padding:0; box-sizing:border-box; }}
  html,body {{ width:1920px; height:1080px; overflow:hidden; background:#fff; font-family:'Inter',sans-serif; }}
  #root {{ position:relative; width:100%; height:100%; }}
  .caphost {{ position:absolute; left:0; right:0; bottom:44px; display:flex; justify-content:center; pointer-events:none; }}
  .cap {{ position:absolute; bottom:0; max-width:1280px; background:rgba(9,25,52,.82); color:#fff; font-size:31px; line-height:1.35;
         padding:16px 30px; border-radius:14px; text-align:center; }}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="{total:.2f}" data-width="1920" data-height="1080">
{chr(10).join(hosts)}
{chr(10).join(audios)}
<div id="captions" class="caphost clip" data-track-index="2" data-track-kind="captions" data-start="0" data-duration="{total:.2f}" style="position:absolute;left:0;right:0;bottom:44px;height:120px;">
{chr(10).join(caps)}
</div>
</div>
<script>
  window.__timelines = window.__timelines || {{}};
  const tl = gsap.timeline({{ paused: true }});
  window.__timelines["main"] = tl;
  tl.seek(0);
</script>
</body>
</html>
"""
    (HERE / "index.html").write_text(index, encoding="utf-8")
    print(f"wrote {len(scenes)} compositions, total duration {total:.1f}s")


if __name__ == "__main__":
    main()
