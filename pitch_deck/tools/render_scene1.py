"""Render Scene 1 card preview (1600x900, 25 fps) into legacy/scenes/1/.
Usage: python pitch_deck/tools/render_scene1.py [sample|full]
Requires ffmpeg/ffprobe, Pillow, numpy, and Chrome (or CHROME_PATH) to rasterize .assets SVGs.
"""
import os, sys, json, math, time, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene1_lib as R
from PIL import Image

BG, WHITE, INK, INK2, MUTED, BORDER = R.BG, R.WHITE, R.INK, R.INK2, R.MUTED, R.BORDER
PRIMARY, PRIMARY_DARK, PRIMARY_700, PRIMARY_100, PRIMARY_300 = R.PRIMARY, R.PRIMARY_DARK, R.PRIMARY_700, R.PRIMARY_100, R.PRIMARY_300
ERROR, SUCCESS, SUCCESS_100, SUCCESS_300, SUCCESS_700 = R.ERROR, R.SUCCESS, R.SUCCESS_100, R.SUCCESS_300, R.SUCCESS_700
mix, fade_in, ease_out, ease_in_out, clamp, smooth, lerp = R.mix, R.fade_in, R.ease_out, R.ease_in_out, R.clamp, R.smooth, R.lerp

W, H, S, FPS = R.W, R.H, R.S, R.FPS
B = R.B
SCENE_DUR = R.SCENE_DUR
TARGET = 65.0

# ---------------- BEAT 1 : approval toast + coverage gauge 0 -> 65% ----------------
def beat1(t):
    img = R.BG_IMG.copy(); c = R.C(img)
    R.draw_header(c, 0)
    # left typography
    a = fade_in(t, 0.12, 0.5)
    c.sp_text(100, 332, "THE GAP", 15, mix(BG, PRIMARY, a), "bold", 2.4)
    y1 = 370 + (1 - ease_out(clamp((t - 0.12)/0.5))) * 12
    c.text(98, y1, "Sign-off takes seconds.", 56, mix(BG, INK, a), "bold")
    a2 = fade_in(t, 0.30, 0.5)
    y2 = 462 + (1 - ease_out(clamp((t - 0.30)/0.5))) * 10
    c.text(100, y2, "Proving coverage", 42, mix(BG, INK2, a2), "semibold")
    c.text(100, y2 + 52, "does not.", 42, mix(BG, ERROR, a2), "bold")

    # approval toast
    ta = fade_in(t, 0.55, 0.5)
    slide_up = smooth(clamp((t - 3.30) / 0.60))
    ty0 = lerp(404, 206, slide_up) + (1 - ease_out(clamp((t - 0.55)/0.5))) * 12
    tx0, tx1, ty1 = 980, 1340, ty0 + 82
    c.rr(tx0 + 1, ty0 + 10, tx1 + 1, ty1 + 10, 24, fill=mix(BG, (228, 234, 243), 0.8 * ta))
    c.rr(tx0, ty0, tx1, ty1, 24, fill=mix(BG, WHITE, ta), outline=mix(BG, (229, 234, 242), ta), width=1.2)
    appr = smooth(clamp((t - 2.42) / 0.34))
    if appr < 0.999:
        aa = ta * (1 - appr)
        c.circle(tx0 + 42, ty0 + 41, 19, fill=mix(WHITE, PRIMARY_100, aa), outline=mix(WHITE, PRIMARY_300, aa), width=1.6)
        c.circle(tx0 + 42, ty0 + 41, 6, fill=mix(WHITE, PRIMARY, aa))
        c.text(tx0 + 74, ty0 + 15, "Open", 24, mix(WHITE, INK, aa), "bold")
        c.text(tx0 + 74, ty0 + 45, "awaiting sign-off", 16, mix(WHITE, MUTED, aa), "regular")
    if appr > 0.001:
        aa = ta * appr
        R.check_icon(c, tx0 + 42, ty0 + 41, 19, mix(WHITE, SUCCESS, aa), WHITE, width=2.6)
        c.text(tx0 + 74, ty0 + 15, "Approved", 24, mix(WHITE, INK, aa), "bold")
        c.text(tx0 + 74, ty0 + 45, "sign-off in seconds", 16, mix(WHITE, MUTED, aa), "regular")

    # coverage gauge
    ca = fade_in(t, 3.55, 0.5)
    if ca > 0.01:
        gcx, gcy = 1160, 485 + (1 - ease_out(clamp((t - 3.55)/0.5))) * 12
        c.sp_text(gcx, 328, "COVERAGE", 15, mix(BG, MUTED, ca), "bold", 2.4, anchor="ma")
        Rr = 116
        for i in range(12):
            start = -90 + i * 30 + 4
            c.arc(gcx, gcy, Rr, Rr, start, start + 22, mix(BG, (215, 224, 236), ca), width=22)
        p = ease_in_out(clamp((t - 4.05) / 2.35))
        ang = p * 360.0 * (TARGET / 100.0)
        for i in range(12):
            seg_start = -90 + i * 30 + 4
            seg_end = seg_start + 22
            fill_end = min(seg_end, -90 + ang)
            if fill_end > seg_start + 0.05:
                c.arc(gcx, gcy, Rr, Rr, seg_start, fill_end, mix(BG, PRIMARY, ca), width=22)
        val = int(round(TARGET * p))
        c.text(gcx, gcy - 12, f"{val}%", 74, mix(BG, INK, ca), "bold", anchor="mm")
        c.text(gcx, gcy + 48, "covered", 19, mix(BG, INK2, ca), "semibold", anchor="mm")
        sa = fade_in(t, 3.85, 0.5)
        c.text(gcx, 624, "Coverage incomplete", 21, mix(BG, ERROR, sa), "semibold", anchor="ma")
        base_text = "Still proving what it touches"
        tw = c.tw(base_text, 17, "regular")
        dots_w = 10 + 2 * 9.5 + 5
        start_x = gcx - (tw + dots_w) / 2
        c.text(start_x, 660, base_text, 17, mix(BG, MUTED, sa), "regular")
        base_x = start_x + tw + 14
        for k in range(3):
            ph = ((t - 3.85) * 0.85 - k * 0.20) % 1.0 if t > 3.85 else 0
            act = 0.35 + 0.65 * max(0.0, 1 - abs(ph - 0.3) * 2.2) if t > 3.85 else 0.35
            c.circle(base_x + k * 9.5, 671, 2.6, fill=mix(BG, MUTED, sa * clamp(act)))
    return img

# ---------------- BEAT 2 : one change -> 3 timed register pop-ups ----------------
def beat2(t):
    img = R.BG_IMG.copy(); c = R.C(img)
    R.draw_header(c, 1)
    a = fade_in(t, 0.05, 0.45)
    c.sp_text(100, 202, "THE BLAST RADIUS", 15, mix(BG, PRIMARY, a), "bold", 2.4)
    for i, line in enumerate(["One change never", "stays isolated."]):
        aa = fade_in(t, 0.10 + i*0.07, 0.5)
        yo = (1 - ease_out(clamp((t - (0.10 + i*0.07))/0.5))) * 12
        c.text(98, 240 + i*64 + yo, line, 52, mix(BG, INK, aa), "bold")
    # quiet team line, lights on "across different teams"
    teams = [("Design", 10.65), ("Quality", 10.95), ("Operations", 11.25), ("Supply chain", 11.55)]
    tx = 100; ty = 392
    for i, (team, ton) in enumerate(teams):
        act = smooth(clamp((t - ton) / 0.30))
        col = mix(mix(BG, MUTED, fade_in(t, 0.35, 0.5)), PRIMARY_700, act)
        c.text(tx, ty, team, 19, col, "semibold" if act > 0.05 else "regular")
        tx += c.tw(team, 19, "semibold")
        if i < len(teams) - 1:
            c.text(tx + 8, ty, "·", 19, mix(BG, MUTED, 0.6), "regular")
            tx += 28
    # one change node
    a_node = fade_in(t, 0.22, 0.5)
    yo_n = (1 - ease_out(clamp((t - 0.22)/0.5))) * 12
    nx0, ny0, nx1, ny1 = 100, 566, 352, 668
    R.shadow_card(c, nx0, ny0 + yo_n, nx1, ny1 + yo_n, r=24, fill=mix(BG, R.NAVY, a_node), outline=mix(BG, R.NAVY, a_node), alpha=a_node)
    c.rr(nx0 + 24, ny0 + 27 + yo_n, nx0 + 80, ny0 + 83 + yo_n, 14, fill=mix(BG, WHITE, a_node))
    c.paste_asset("icons/impact.svg", nx0 + 35, ny0 + 38 + yo_n, 34, 34, "impact")
    c.text(nx0 + 96, ny0 + 35 + yo_n, "One change", 25, mix(BG, WHITE, a_node), "bold")

    # impact register: label + quiet empty slots -> cards pop in and stay
    X0, X1 = 860, 1500
    cards = [("Work instruction", 250, 8.35), ("Test plan", 394, 9.30), ("Sign-off", 538, 9.85)]
    CH = 108
    a_r = fade_in(t, 0.15, 0.55)
    c.sp_text(X0, 208, "IMPACT REGISTER", 14, mix(BG, MUTED, a_r), "bold", 2.2)
    # quiet placeholder slots
    for (lab, y0, ts) in cards:
        p_box = ease_out(clamp((t - ts) / 0.42))
        if p_box < 0.999:
            ph_a = a_r * (1 - p_box)
            c.rr(X0, y0, X1, y0 + CH, 20, fill=mix(BG, (239, 243, 249), ph_a), outline=mix(BG, (231, 237, 245), ph_a), width=1.1)
    # connectors + cards
    for (lab, y0, ts) in cards:
        p = ease_out(clamp((t - ts) / 0.42))
        if p <= 0.01:
            continue
        cy = y0 + CH/2
        # connector from node to card left edge
        prog = ease_in_out(clamp((t - ts) / 0.55))
        sx, sy = 354, 617 + yo_n
        ex, ey = X0 - 4, cy
        cx1, cy1 = 560, sy
        cols = PRIMARY if p >= 0.6 else PRIMARY_300
        pts = []
        n = max(2, int(26 * prog))
        for k in range(n + 1):
            u = prog * k / n
            pts.append(((1-u)**2 * sx + 2*(1-u)*u * cx1 + u**2 * ex,
                        (1-u)**2 * sy + 2*(1-u)*u * cy1 + u**2 * ey))
        if len(pts) >= 2:
            c.line(pts, fill=mix(BG, cols, p * 0.9), width=2.0)
            if prog >= 0.99:
                c.circle(ex, ey, 3.2, fill=mix(BG, cols, p * 0.9))
        slide = (1 - p) * 14
        active = 1 - smooth(clamp((t - ts - 0.55) / 0.65))
        border = mix((224, 231, 241), PRIMARY_300, active)
        R.shadow_card(c, X0, y0 + slide, X1, y0 + CH + slide, r=20,
                      fill=mix(BG, WHITE, p), outline=mix(BG, border, p), alpha=p)
        c.circle(X0 + 36, y0 + CH/2 + slide, 5, fill=mix(WHITE, PRIMARY, p))
        c.text(X0 + 62, y0 + CH/2 + slide, lab, 26, mix(WHITE, INK, p), "semibold", anchor="lm")
    return img

# ---------------- BEAT 3 / 4 unchanged minimal ----------------
def beat3(t): return R.beat3(t)
def beat4(t): return R.beat4(t)

# ---------------- BEAT 5 : text only ----------------
def beat5(t):
    img = R.BG_IMG.copy(); c = R.C(img)
    R.draw_header(c, 4)
    a = fade_in(t, 0.0, 0.55)
    yo = (1 - ease_out(clamp(t / 0.55))) * 14
    c.text(800, 452 + yo, "Let me show you how it works.", 64, mix(BG, INK, a), "bold", anchor="mm")
    return img

BEATS = [beat1, beat2, beat3, beat4, beat5]
def render_raw(idx, tl): return BEATS[idx](tl)

def render_frame(t):
    idx = 0
    for i in range(len(B)):
        if t >= B[i]: idx = i
    if idx > 0 and t < B[idx] + 0.12:
        prev = idx - 1
        a = smooth((t - (B[idx] - 0.12)) / 0.24)
        f1 = render_raw(prev, t - B[prev]).resize((W, H), Image.LANCZOS)
        f2 = render_raw(idx, max(0.0, t - B[idx])).resize((W, H), Image.LANCZOS)
        return Image.blend(f1, f2, a)
    return render_raw(idx, t - B[idx]).resize((W, H), Image.LANCZOS)

def render_sample(times, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    for i, t in enumerate(times):
        render_frame(t).save(os.path.join(out_dir, f"f{i:02d}_{t:05.2f}.jpg"), quality=92)

def full_render():
    out_dir = R.OUTDIR
    tmp = R.TMP
    nframes = int(round(SCENE_DUR * FPS))
    vtmp = os.path.join(tmp, "final_card_video.mp4")
    atmp = os.path.join(tmp, "final_card_audio.m4a")
    final = os.path.join(out_dir, "preview.mp4")
    vcmd = ["ffmpeg","-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","-",
            "-an","-c:v","libx264","-crf","17","-preset","veryfast","-pix_fmt","yuv420p","-r",str(FPS),"-movflags","+faststart",vtmp]
    print("rendering", nframes, "frames...", flush=True)
    t0 = time.time()
    proc = subprocess.Popen(vcmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for i in range(nframes):
        proc.stdin.write(render_frame(i / FPS).tobytes())
        if i % 100 == 0:
            print(f"  frame {i}/{nframes} ({time.time()-t0:.0f}s)", flush=True)
    proc.stdin.close(); rc = proc.wait()
    if rc != 0: raise SystemExit(f"video encode failed rc={rc}")
    print(f"video frames done in {time.time()-t0:.0f}s", flush=True)
    cues = [("cue-01.mp3", 0.35), ("cue-02.mp3", 7.07), ("cue-03.mp3", 21.23), ("cue-04.mp3", 30.99), ("cue-05.mp3", 48.19)]
    acmd = ["ffmpeg","-hide_banner","-loglevel","error","-y","-nostdin"]
    for fn, _ in cues: acmd += ["-i", os.path.join(out_dir, "audio", fn)]
    parts, mixin = [], []
    for i, (fn, st) in enumerate(cues):
        ms = int(round(st * 1000)); parts.append(f"[{i}:a]adelay={ms}|{ms}[a{i}]"); mixin.append(f"[a{i}]")
    parts.append("".join(mixin) + f"amix=inputs={len(cues)}:normalize=0:dropout_transition=0,volume=0.70,apad=whole_dur={SCENE_DUR:.2f}[a]")
    acmd += ["-filter_complex", ";".join(parts), "-map", "[a]", "-t", f"{SCENE_DUR:.2f}", "-c:a", "aac", atmp]
    r = subprocess.run(acmd, cwd=R.ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if r.returncode != 0: raise SystemExit("audio mix failed")
    mcmd = ["ffmpeg","-hide_banner","-loglevel","error","-y","-nostdin","-i",vtmp,"-i",atmp,
            "-c:v","copy","-c:a","copy","-t",f"{SCENE_DUR:.2f}","-movflags","+faststart",final]
    r = subprocess.run(mcmd, cwd=R.ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if r.returncode != 0: raise SystemExit("mux failed")
    print("wrote", final, flush=True)
    speech_ends = [6.5476, 20.6298, 30.3952, 47.6516, 49.6842]
    full_durs = [6.32, 13.76, 9.36, 16.80, 1.68]
    texts = [
        "Signing off on an engineering change takes seconds. Proving you checked everything it touches does not.",
        "In manufacturing and hardware, one change never stays isolated. You update a spec or modify a component, and suddenly work instructions, test plans, and sign-offs across different teams are all affected.",
        "Peer-reviewed research on complex manufacturing development found that engineering change orders can consume one-third to one-half of engineering capacity.",
        "Welcome to ChangeProof, built natively on Atlassian Forge. It traces the full impact of an engineering change across Jira, Confluence, multi-hop links, and your supply chain, and proves every affected item is covered before the change is approved and executed.",
        "Let me show you how it works.",
    ]
    beat_ends = [6.92, 21.08, 30.84, 48.04, SCENE_DUR]
    manifest = {
        "scene": "scene-1-card", "format": {"width": W, "height": H, "fps": FPS, "duration": SCENE_DUR},
        "voice": {"name": "user-voice", "voiceId": "iYLOcUStxJrM4tNFeHCj", "model": "eleven_v4"},
        "source": None,
        "style": "minimal card; exact .assets SVGs carried unchanged (changeproof-lockup.svg, impact.svg, coverage.svg, gap.svg)",
        "notes": "Card-based Scene 1; no webm cut. Beat 1: approval toast + coverage gauge sweeping 0->65% (arc matches value) then Coverage incomplete. Beat 2: only Work instruction, Test plan, Sign-off pop into the impact register on mention and stay. Beat 5: text only. 0.40s cue gaps; 1.10s final dwell; no bottom caption pill. Beat 3 citation visual only.",
        "preview": {"file": "preview.mp4", "duration": SCENE_DUR},
        "beats": [], "cues": [],
    }
    for i in range(5):
        manifest["beats"].append({"beat": i + 1, "start": B[i], "end": round(beat_ends[i], 2)})
        manifest["cues"].append({"id": f"cue-{i+1:02d}", "file": f"audio/cue-{i+1:02d}.mp3", "start": R.CUE_START[i],
                                 "fullDuration": full_durs[i], "fullEnd": round(R.CUE_START[i] + full_durs[i], 2),
                                 "speechEnd": speech_ends[i], "text": texts[i]})
    with open(os.path.join(out_dir, "timing.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print("wrote timing.json", flush=True)

if __name__ == "__main__":
    os.makedirs(R.TMP, exist_ok=True)
    os.makedirs(R.OUTDIR, exist_ok=True)
    if len(sys.argv) > 1 and sys.argv[1] == "sample":
        times = [0.6, 1.8, 2.7, 3.3, 4.2, 5.2, 6.3, 6.9, 7.6, 9.8, 11.8, 14.5, 15.6, 19.8, 20.9, 22.0, 28.2, 30.2, 30.85, 33.5, 35.6, 41.0, 45.8, 47.5, 48.05, 48.5, 49.9, 50.8]
        render_sample(times, os.path.join(R.TMP, "final_sample"))
        print("sample done")
    elif len(sys.argv) > 1 and sys.argv[1] == "full":
        full_render()
    else:
        print("use sample or full")
