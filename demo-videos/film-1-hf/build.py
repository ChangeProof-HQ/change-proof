"""Generate Film 1 HyperFrames compositions + root index.html from captures + VO durations.

Scene types: presenter (no product screen), still (screenshot + slow punch-in),
clip (muted Browse clip), mixed (clip segment then still).
"""
import json
from pathlib import Path

HERE = Path(__file__).parent
DUR = {int(k): v for k, v in json.loads((HERE / "assets/audio/durations.json").read_text()).items()}
HOLD = 0.8

# id -> (type, payload) ; payload: presenter = list of (cls,html); still/clip = filename; mixed = [(kind,file,secs)...]
SCENES = {
    1: ("presenter", [("kicker", "FORGE APP · JIRA + CONFLUENCE"), ("mega", "ChangeProof"), ("sub", "Every change, fully traced.")]),
    2: ("presenter", [("h", "The assessment problem"), ("stat", "⅓–½ of engineering capacity is consumed by ECO work"), ("stat", "73% of organizations do not know what their change orders cost"), ("line", "A thin assessment looks exactly like a thorough one — until something ships.")]),
    3: ("presenter", [("h", "Today, the work is scattered"), ("cards3", "PLM|holds the product record#Spreadsheet|holds the assessment#Email|holds the approvals"), ("line", "The missed artifact shows up later — on the line, or in the audit.")]),
    4: ("presenter", [("h", "The people who carry the risk"), ("cards4", "Maya|Manufacturing engineer#Darius|Quality manager, CCB chair#Elena|Document control#Sam|Supplier quality"), ("line", "One change touches all four.")]),
    5: ("presenter", [("h", "Built from the links, not a blank form"), ("flow", "Links in Jira + Confluence#Scan#Impact register#Coverage statement#CCB packet"), ("line", "Parts, suppliers and certificates are records the scan can traverse.")]),
    6: ("still", "cp-f1-s06-settings-top-crop.png"),
    7: ("still", "cp-f1-s07-part-drawer-crop.png"),
    8: ("clip", "cp-f1-s08-scan-clip-fit10.mp4"),
    9: ("mixedstills", [("cp-f1-s09-register-top-crop.png", 0.55, "cover"), ("cp-f1-s09-datasheet-crop.png", None, "contain")]),
    10: ("clip", "cp-f1-s10-agent-clip-fit10.mp4"),
    11: ("still", "cp-f1-s11-tp-affected-crop.png"),
    12: ("mixed", [("clip", "cp-f1-s12-recalc-clip-fit10.mp4", 4.6), ("still", "cp-f1-s12-after-recalc-crop.png", None)]),
    13: ("still", "cp-f1-s13-renewal-result-crop.png"),
    14: ("clip", "cp-f1-s14-packet-clip-fit10.mp4"),
    15: ("clip", "cp-f1-s15-approval-clip-fit10.mp4"),
    16: ("still", "cp-f1-s16-audit-detail.png"),
    17: ("presenter", [("h", "A working record — not a form"), ("cards4", "Impact register|Every row linked to its source#Coverage statement|What was — and was not — checked#CCB packet|Conditional, evidence attached#Rovo + MCP|Same scan, other agents"), ("line", "Every gap stays visible until someone owns it.")]),
    18: ("presenter", [("kicker", "APPS FOR SPECIALIZED INDUSTRIES"), ("mega2", "Every change, fully traced."), ("sub", "ChangeProof · rovo:agent · rovo:mcp · Teamwork Graph")]),
}

CAPTIONS = {
    1: "Every change, fully traced. This is ChangeProof.",
    2: "A thin assessment looks exactly like a thorough one — until something ships.",
    3: "The P L M holds the record. The spreadsheet holds the work. Email holds the approvals.",
    4: "Maya owns the change. Darius signs it. Elena keeps documents current. Sam owns certificates.",
    5: "ChangeProof builds the assessment from links already in Jira and Confluence.",
    6: "Setup takes minutes — project, issue types, coverage bar, agent and M C P on.",
    7: "The part, its supplier — and that certificate, expiring before implementation.",
    8: "One click, and ChangeProof traces everything this change touches.",
    9: "Thirteen artifacts traced. Coverage tells the truth: fifty-four percent.",
    10: "The agent answers from this register — and changes nothing. Every decision is Maya's.",
    11: "Each row gets an explicit decision, each with an owner.",
    12: "Ninety-two percent. Every remaining gap decided, in writing, with conditions.",
    13: "Sam discharges the certificate condition. Renewed — the old record superseded.",
    14: "The packet builds itself, conditional, coverage statement attached. Maya issues it.",
    15: "Darius approves — conditionally. Role, condition, version, timestamp. Exactly once.",
    16: "Six months later, Priya pulls the trail, opens the decision, exports the pack.",
    17: "A working record, not a form. Every gap visible until someone owns it.",
    18: "ChangeProof. Every change, fully traced.",
}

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
.frame { position:absolute; inset:0; background:#E9F2FF; overflow:hidden; }
.frame img { width:100%; height:100%; object-fit:cover; }
video.shot { width:100%; height:100%; object-fit:cover; }
"""


def presenter_html(items):
    out = ['<div class="wrap" data-hold="true">']
    for cls, text in items:
        if cls == "cards3":
            cards = "".join(f'<div class="card anim"><b>{a}</b><span>{b}</span></div>' for a, b in
                            (p.split("|") for p in text.split("#")))
            out.append(f'<div class="cards3">{cards}</div>')
        elif cls == "cards4":
            cards = "".join(f'<div class="card anim"><b>{a}</b><span>{b}</span></div>' for a, b in
                            (p.split("|") for p in text.split("#")))
            out.append(f'<div class="cards4">{cards}</div>')
        elif cls == "flow":
            nodes = '<span class="arrow">→</span>'.join(f'<div class="node anim">{n}</div>' for n in text.split("#"))
            out.append(f'<div class="flow">{nodes}</div>')
        else:
            out.append(f'<div class="{cls} anim">{text}</div>')
    out.append("</div>")
    return "".join(out)


def scene_html(idx, kind, payload, dur):
    cid = f"scene-{idx:02d}"
    if kind == "presenter":
        body = presenter_html(payload)
        anim = """
        const els = document.querySelectorAll('#root .anim');
        els.forEach((el, i) => {
          tl.fromTo(el, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.55, ease: 'power3.out' }, 0.15 + i * 0.45);
        });"""
    elif kind == "still":
        body = f'<div class="frame" data-layout-allow-overflow><img class="zoom" src="../assets/captures/{payload}" alt=""/></div>'
        anim = f"tl.fromTo('#root .zoom', {{ scale: 1.0 }}, {{ scale: 1.07, duration: {dur:.2f}, ease: 'none' }}, 0);"
    elif kind == "clip":
        body = (f'<div class="frame"><video id="vid-{idx:02d}" class="clip shot" muted playsinline data-start="0" '
                f'data-duration="{dur:.2f}" data-track-index="0" style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover" src="../assets/captures/{payload}"></video></div>')
        anim = ""
    elif kind == "mixedstills":
        first_dur = round(dur * payload[0][1], 2)
        rest = round(dur - first_dur, 2)
        body = (
            f'<div id="seg-{idx:02d}-a" class="clip frame" data-layout-allow-overflow data-start="0" data-duration="{first_dur}" data-track-index="0">'
            f'<img src="../assets/captures/{payload[0][0]}" style="width:100%;height:100%;object-fit:{payload[0][2]}" alt=""/></div>'
            f'<div id="seg-{idx:02d}-b" class="clip frame" data-layout-allow-overflow data-start="{first_dur}" data-duration="{rest}" data-track-index="0">'
            f'<img src="../assets/captures/{payload[1][0]}" style="width:100%;height:100%;object-fit:{payload[1][2]}" alt=""/></div>'
        )
        anim = ""
    elif kind == "mixed":
        segs = []
        for k, f, secs in payload:
            if k == "clip":
                segs.append(
                    f'<div class="frame">'
                    f'<video id="vid-{idx:02d}-a" class="clip shot" muted playsinline data-start="0" data-duration="{secs}" data-track-index="0" style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover" src="../assets/captures/{f}"></video></div>')
            else:
                rest = round(dur - payload[0][2], 2)
                segs.append(f'<div id="seg-{idx:02d}-b" class="clip frame" data-layout-allow-overflow data-start="{payload[0][2]}" data-duration="{rest}" data-track-index="0"><img class="zoom" src="../assets/captures/{f}" alt=""/></div>')
        body = "".join(segs)
        rest = round(dur - payload[0][2], 2)
        anim = f"tl.fromTo('#root .zoom', {{ scale: 1.0 }}, {{ scale: 1.06, duration: {rest}, ease: 'none' }}, {payload[0][2]});"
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
    starts, total = {}, 0.0
    for idx in sorted(SCENES):
        dur = round(DUR[idx] + HOLD, 2)
        starts[idx] = (round(total, 2), dur)
        total = round(total + dur, 2)
    for idx, (kind, payload) in SCENES.items():
        (comp_dir / f"scene-{idx:02d}.html").write_text(scene_html(idx, kind, payload, DUR[idx] + HOLD), encoding="utf-8")

    hosts, audios, caps = [], [], []
    for idx in sorted(SCENES):
        start, dur = starts[idx]
        hosts.append(
            f'<div id="host-{idx:02d}" class="clip" data-composition-id="scene-{idx:02d}" data-composition-src="compositions/scene-{idx:02d}.html" '
            f'data-start="{start:.2f}" data-duration="{dur:.2f}" data-track-index="0" data-width="1920" data-height="1080"></div>')
        audios.append(
            f'<audio id="vo-{idx:02d}" class="clip" data-track-index="1" data-start="{start:.2f}" '
            f'data-duration="{DUR[idx]:.2f}" src="assets/audio/scene-{idx:02d}.mp3"></audio>')
        caps.append(
            f'<div id="cap-{idx:02d}" class="clip cap" data-start="{start:.2f}" data-duration="{dur:.2f}">{CAPTIONS[idx]}</div>')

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
    print(f"wrote {len(SCENES)} compositions, total duration {total:.1f}s")


if __name__ == "__main__":
    main()
