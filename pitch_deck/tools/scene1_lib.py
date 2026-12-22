import os, sys, json, math, time, subprocess, re, tempfile, shutil
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np

PITCH = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REPO = os.path.abspath(os.path.join(PITCH, ".."))
ROOT = REPO
ASSETS = os.path.join(REPO, ".assets")
OUTDIR = os.path.join(PITCH, "legacy", "scenes", "1")
TMP = os.path.join(tempfile.gettempdir(), "changeproof_scene1")
os.makedirs(TMP, exist_ok=True)
os.makedirs(OUTDIR, exist_ok=True)
_CHROME_CANDIDATES = [
    os.environ.get("CHROME_PATH"),
    shutil.which("chrome"),
    shutil.which("google-chrome"),
    shutil.which("chromium"),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
]
CHROME = next((p for p in _CHROME_CANDIDATES if p and os.path.exists(p)), r"C:\Program Files\Google\Chrome\Application\chrome.exe")

W, H, S = 1600, 900, 2
WW, HH = W * S, H * S

BG = (247, 249, 252)
WHITE = (255, 255, 255)
INK = (23, 43, 77)
INK2 = (68, 84, 111)
MUTED = (117, 129, 149)
BORDER = (226, 231, 239)
BORDER_SOFT = (237, 241, 247)
PRIMARY = (12, 102, 228)
PRIMARY_DARK = (0, 85, 204)
PRIMARY_700 = (0, 85, 204)
PRIMARY_100 = (233, 242, 255)
PRIMARY_300 = (133, 184, 255)
ACCENT = (15, 118, 110)
ACCENT_300 = (94, 234, 212)
SUCCESS = (34, 160, 107)
SUCCESS_700 = (33, 110, 78)
SUCCESS_100 = (220, 255, 241)
SUCCESS_300 = (126, 226, 184)
ERROR = (201, 55, 44)
ERROR_100 = (255, 236, 235)
ERROR_300 = (253, 152, 145)
WARNING = (229, 105, 16)
WARNING_700 = (151, 79, 12)
WARNING_100 = (255, 244, 229)
NAVY = (10, 27, 54)
NAVY_TRACK = (34, 56, 90)
NAVY_TEXT = (184, 204, 232)
NAVY_MUTED = (126, 148, 181)

B = [0.00, 6.92, 21.08, 30.84, 48.04]
CUE_START = [0.35, 7.07, 21.23, 30.99, 48.19]
CUE_DUR = [6.32, 13.76, 9.36, 16.80, 1.68]
SCENE_DUR = 50.97
FPS = 25

_FONT_DIR = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")
FONT_PATHS = {
    "regular": os.path.join(_FONT_DIR, "segoeui.ttf"),
    "semibold": os.path.join(_FONT_DIR, "seguisb.ttf"),
    "bold": os.path.join(_FONT_DIR, "segoeuib.ttf"),
    "light": os.path.join(_FONT_DIR, "segoeuil.ttf"),
}
_fonts = {}
def F(size, weight="regular"):
    key = (int(round(size * S)), weight)
    if key not in _fonts:
        _fonts[key] = ImageFont.truetype(FONT_PATHS[weight], key[0])
    return _fonts[key]

def clamp(x, a=0.0, b=1.0): return a if x < a else b if x > b else x
def smooth(x): x = clamp(x); return x * x * (3 - 2 * x)
def ease_out(x): x = clamp(x); return 1 - (1 - x) ** 3
def ease_in_out(x): x = clamp(x); return 0.5 * (1 - math.cos(math.pi * x))
def lerp(a, b, t): return a + (b - a) * t
def mix(c1, c2, t):
    t = clamp(t)
    return tuple(int(round(lerp(c1[i], c2[i], t))) for i in range(3))
def fade_in(t, start, dur): return ease_out(clamp((t - start) / dur))

# ---------------- exact SVG assets via headless Chrome ----------------
_svg_cache = {}
_svg_src = {}
def _vb(svg_text):
    m = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg_text)
    return (float(m.group(1)), float(m.group(2))) if m else (100.0, 100.0)

def raster_svg(svg_rel, out_w, out_h, tag):
    """Rasterize the exact SVG file (unchanged geometry) to RGBA at out_w x out_h."""
    key = (svg_rel, int(out_w), int(out_h))
    if key in _svg_cache:
        return _svg_cache[key]
    if svg_rel not in _svg_src:
        _svg_src[svg_rel] = open(os.path.join(ASSETS, svg_rel), encoding="utf-8").read()
    svg = _svg_src[svg_rel]
    vbw, vbh = _vb(svg)
    # replace only the root width/height so the drawing fills the requested box exactly
    svg2 = re.sub(r"<svg[^>]*>",
                  f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vbw} {vbh}" width="{out_w}" height="{out_h}" style="display:block">',
                  svg, count=1)
    html = f"<!doctype html><html><body style='margin:0;background:transparent'>{svg2}</body></html>"
    hp = os.path.join(TMP, f"asset_{tag}_{out_w}x{out_h}.html")
    png = os.path.join(TMP, f"asset_{tag}_{out_w}x{out_h}.png")
    open(hp, "w", encoding="utf-8").write(html)
    args = [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            "--default-background-color=00000000", "--force-device-scale-factor=1",
            f"--window-size={int(out_w)},{int(out_h)}", f"--screenshot={png}",
            "file:///" + hp.replace("\\", "/")]
    subprocess.run(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=40)
    im = Image.open(png).convert("RGBA")
    _svg_cache[key] = im
    return im

def asset_img(svg_rel, w_design, h_design, tag):
    """Return RGBA asset at supersampled frame resolution (w_design*S x h_design*S)."""
    tw, th = int(round(w_design * S)), int(round(h_design * S))
    big = raster_svg(svg_rel, tw * 2, th * 2, tag)
    im = big.resize((tw, th), Image.LANCZOS)
    return im

def lockup_aspect():
    vb = _vb(open(os.path.join(ASSETS, "brand/changeproof-lockup.svg"), encoding="utf-8").read())
    return vb[0] / vb[1]

LOCKUP_ASPECT = lockup_aspect()

# ---------------- background ----------------
def make_bg():
    yy, xx = np.mgrid[0:HH, 0:WW].astype(np.float32)
    u = xx / (WW - 1); v = yy / (HH - 1)
    c1 = np.array([250, 251, 253], dtype=np.float32)
    c2 = np.array([238, 243, 249], dtype=np.float32)
    blend = np.clip(u * 0.35 + v * 0.65, 0, 1)[..., None]
    base = c1 * (1 - blend) + c2 * blend
    img = Image.fromarray(base.astype(np.uint8), "RGB").convert("RGBA")
    glow = Image.new("RGBA", (WW, HH), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([int(1080*S), int(-380*S), int(2000*S), int(540*S)], fill=(200, 222, 255, 72))
    gd.ellipse([int(-300*S), int(560*S), int(560*S), int(1400*S)], fill=(214, 238, 235, 46))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=130*S))
    return Image.alpha_composite(img, glow).convert("RGB")

BG_IMG = make_bg()

# ---------------- canvas wrapper ----------------
class C:
    def __init__(self, img):
        self.img = img
        self.d = ImageDraw.Draw(img)
    def _b(self, box): return [int(round(v * S)) for v in box]
    def rr(self, x0, y0, x1, y1, r=0, fill=None, outline=None, width=1):
        box = self._b((x0, y0, x1, y1))
        if r <= 0:
            self.d.rectangle(box, fill=fill, outline=outline, width=max(1, int(round(width * S))) if outline else 1)
        else:
            self.d.rounded_rectangle(box, radius=int(r * S), fill=fill, outline=outline,
                                     width=max(1, int(round(width * S))) if outline else 1)
    def circle(self, cx, cy, r, fill=None, outline=None, width=1):
        box = self._b((cx - r, cy - r, cx + r, cy + r))
        self.d.ellipse(box, fill=fill, outline=outline, width=max(1, int(round(width * S))) if outline else 1)
    def line(self, pts, fill, width=2):
        self.d.line([(int(round(x * S)), int(round(y * S))) for x, y in pts], fill=fill,
                    width=max(1, int(round(width * S))), joint="curve")
    def polygon(self, pts, fill=None, outline=None, width=1):
        self.d.polygon([(int(round(x * S)), int(round(y * S))) for x, y in pts], fill=fill, outline=outline,
                       width=max(1, int(round(width * S))) if outline else 1)
    def arc(self, cx, cy, rx, ry, start, end, fill, width=3):
        self.d.arc(self._b((cx - rx, cy - ry, cx + rx, cy + ry)), start=start, end=end, fill=fill,
                   width=max(1, int(round(width * S))))
    def text(self, x, y, s, size, color, weight="regular", anchor="la"):
        self.d.text((x * S, y * S), s, font=F(size, weight), fill=color, anchor=anchor)
    def sp_text(self, x, y, s, size, color, weight="bold", spacing=2.0, anchor="la"):
        font = F(size, weight)
        chars = list(s); widths = [self.d.textlength(ch, font=font) / S for ch in chars]
        total = sum(widths) + spacing * (len(chars) - 1)
        if anchor.startswith("m"): x -= total / 2
        elif anchor.startswith("r"): x -= total
        cx = x
        for ch, w in zip(chars, widths):
            if ch != " ": self.d.text((cx * S, y * S), ch, font=font, fill=color, anchor="l" + anchor[1])
            cx += w + spacing
        return total
    def tw(self, s, size, weight="regular"):
        return self.d.textlength(s, font=F(size, weight)) / S
    def paste_asset(self, svg_rel, x, y, w, h, tag):
        im = asset_img(svg_rel, w, h, tag)
        self.img.paste(im, (int(round(x * S)), int(round(y * S))), im)

def shadow_card(c, x0, y0, x1, y1, r=28, fill=WHITE, outline=BORDER, alpha=1.0):
    # soft, minimal two-layer shadow
    c.rr(x0 + 1, y0 + 10, x1 + 1, y1 + 10, r + 1, fill=mix(BG, (230, 235, 243), 0.75 * alpha))
    c.rr(x0, y0, x1, y1, r, fill=fill, outline=mix(BG, outline, alpha), width=1.3)

def draw_progress(c, beat_idx):
    rx = 1508
    for i in range(4, -1, -1):
        active = (i == beat_idx)
        w = 30 if active else 7
        x1 = rx; x0 = x1 - w
        y0, y1 = 64, 70
        c.rr(x0, y0, x1, y1, 3.5, fill=PRIMARY if active else (200, 211, 225))
        rx = x0 - 10

def draw_header(c, beat_idx, show_lockup=True, logo_h=40):
    if show_lockup:
        lw = logo_h * LOCKUP_ASPECT
        c.paste_asset("brand/changeproof-lockup.svg", 92, 40, lw, logo_h, "lockup")
    draw_progress(c, beat_idx)

def check_icon(c, cx, cy, r, fill=SUCCESS, tick=WHITE, width=None):
    c.circle(cx, cy, r, fill=fill)
    w = width or max(2.2, r * 0.17)
    c.line([(cx - r*0.42, cy + r*0.04), (cx - r*0.10, cy + r*0.34), (cx + r*0.44, cy - r*0.30)], fill=tick, width=w)

def alert_icon(c, cx, cy, s, color):
    c.polygon([(cx, cy - s*0.52), (cx + s*0.56, cy + s*0.48), (cx - s*0.56, cy + s*0.48)], fill=color)
    c.line([(cx, cy - s*0.16), (cx, cy + s*0.20)], fill=WHITE, width=s*0.13)
    c.circle(cx, cy + s*0.36, s*0.07, fill=WHITE)

def scan_glyph(c, cx, cy, s, color, width=2.4):
    r = s * 0.27
    c.circle(cx - s*0.06, cy - s*0.06, r, outline=color, width=width)
    c.line([(cx + s*0.16, cy + s*0.16), (cx + s*0.38, cy + s*0.38)], fill=color, width=width * 1.15)

# ---------------- BEAT 1 ----------------
def beat1(t):
    img = BG_IMG.copy(); c = C(img)
    draw_header(c, 0)
    # left typography
    a = fade_in(t, 0.12, 0.5)
    c.sp_text(100, 218, "THE GAP", 15, mix(BG, PRIMARY, a), "bold", 2.4)
    y1 = 258 + (1 - ease_out(clamp((t - 0.12)/0.5))) * 12
    c.text(98, y1, "Sign-off takes seconds.", 54, mix(BG, INK, a), "bold")
    a2 = fade_in(t, 0.28, 0.55)
    y2 = 356 + (1 - ease_out(clamp((t - 0.28)/0.55))) * 12
    c.text(100, y2, "Proving coverage", 40, mix(BG, INK2, a2), "semibold")
    c.text(100, y2 + 50, "does not.", 40, mix(BG, ERROR, a2), "bold")

    # single right-surface card
    a_card = fade_in(t, 0.22, 0.55)
    yo = (1 - ease_out(clamp((t - 0.22)/0.55))) * 14
    X0, X1, Y0, Y1 = 790, 1500, 148, 802
    shadow_card(c, X0, Y0 + yo, X1, Y1 + yo, r=28, fill=mix(BG, WHITE, a_card), outline=mix(BG, BORDER, a_card), alpha=a_card)
    c.sp_text(X0 + 44, Y0 + 36 + yo, "ENGINEERING CHANGE", 14, mix(WHITE, MUTED, a_card), "bold", 1.8)
    c.text(X0 + 44, Y0 + 72 + yo, "Engineering change", 28, mix(WHITE, INK, a_card), "bold")
    c.text(X0 + 44, Y0 + 112 + yo, "Spec and component update", 18, mix(WHITE, INK2, a_card), "regular")
    # status pill
    approved = t >= 2.40
    px, py, pw, ph = X1 - 232, Y0 + 28 + yo, 188, 40
    st_bg = SUCCESS_100 if approved else PRIMARY_100
    st_bd = SUCCESS_300 if approved else PRIMARY_300
    st_fg = SUCCESS_700 if approved else PRIMARY_700
    c.rr(px, py, px + pw, py + ph, 20, fill=mix(BG, st_bg, a_card), outline=mix(BG, st_bd, a_card), width=1.2)
    c.text(px + 18, py + 8, "Approved" if approved else "Open", 17, mix(BG, st_fg, a_card), "semibold")
    if approved:
        check_icon(c, px + pw - 24, py + 20, 9, SUCCESS, WHITE, width=1.9)
    else:
        c.polygon([(px + pw - 30, py + 16), (px + pw - 18, py + 16), (px + pw - 24, py + 25)], fill=mix(BG, st_fg, a_card))
    # minimal dropdown (two options)
    drop = smooth(clamp((t - 0.95) / 0.22)) * (1 - smooth(clamp((t - 2.22) / 0.16)))
    if drop > 0.02:
        dy = py + 54 + (1 - drop) * 6
        dw, dh = 188, 102
        c.rr(px - 2, dy + 6, px + dw + 2, dy + dh + 6, 16, fill=mix(WHITE, (229, 235, 244), drop))
        c.rr(px - 2, dy, px + dw + 2, dy + dh, 16, fill=WHITE, outline=BORDER, width=1.1)
        opts = ["Open", "Approve"]
        hov = t > 1.45
        for i, op in enumerate(opts):
            ox, oy = px + 6, dy + 8 + i * 42
            active_opt = (i == 1 and hov)
            if active_opt:
                c.rr(ox, oy, ox + dw - 16, oy + 36, 10, fill=PRIMARY)
            c.text(ox + 14, oy + 7, op, 17, WHITE if active_opt else INK2, "semibold" if active_opt else "regular")
            if active_opt:
                check_icon(c, ox + dw - 40, oy + 18, 8, PRIMARY, WHITE, width=1.8)
    # approval stamp (minimal)
    st = ease_out(clamp((t - 2.58) / 0.40))
    if st > 0.01:
        scx, scy = X1 - 132, Y0 + 262 + yo
        rr = 42 * (0.78 + 0.22 * st)
        c.circle(scx, scy, rr, fill=mix(WHITE, SUCCESS_100, st), outline=mix(WHITE, SUCCESS, st), width=2.6)
        c.line([(scx - rr*0.38, scy + rr*0.03), (scx - rr*0.08, scy + rr*0.32), (scx + rr*0.42, scy - rr*0.30)],
               fill=mix(WHITE, SUCCESS_700, st), width=max(2.2, rr*0.15))
        c.text(scx, scy + rr + 10, "in seconds", 14, mix(WHITE, SUCCESS_700, st), "semibold", anchor="ma")
    # divider
    c.line([(X0 + 44, Y0 + 360 + yo), (X1 - 44, Y0 + 360 + yo)], fill=mix(WHITE, BORDER_SOFT, a_card), width=1.2)
    # coverage area (single quiet row)
    ca = fade_in(t, 0.45, 0.55)
    yb = Y0 + 394 + yo
    # coverage icon (exact .assets/icons/coverage.svg)
    c.paste_asset("icons/coverage.svg", X0 + 44, yb, 24, 24, "coverage")
    c.text(X0 + 78, yb - 4, "Coverage", 23, mix(WHITE, INK, ca), "bold")
    # status text right
    txt = "Coverage incomplete"
    tw = c.tw(txt, 15, "semibold")
    wx = X1 - 44 - tw
    alert_icon(c, wx - 20, yb + 12, 15, mix(WHITE, ERROR, ca))
    c.text(wx, yb + 2, txt, 15, mix(WHITE, ERROR, ca), "semibold")
    # 0%
    c.text(X0 + 42, yb + 48, "0%", 60, mix(WHITE, ERROR, ca), "bold")
    c.text(X0 + 160, yb + 80, "covered", 20, mix(WHITE, INK2, ca), "semibold")
    # empty bar
    bx0, bx1, by = X0 + 44, X1 - 44, yb + 132
    c.rr(bx0, by, bx1, by + 14, 7, fill=mix(WHITE, (232, 237, 244), ca))
    c.rr(bx0, by, bx0 + 7, by + 14, 3.5, fill=mix(WHITE, ERROR, ca))
    # open gaps line (gap asset)
    ga = fade_in(t, 4.05, 0.5)
    if ga > 0.01:
        gy = yb + 176 + (1 - ga) * 6
        c.paste_asset("icons/gap.svg", X0 + 44, gy, 20, 20, "gap")
        c.text(X0 + 76, gy - 2, "Open gaps remain", 18, mix(WHITE, WARNING_700, ga), "semibold")
    return img

# ---------------- BEAT 2 ----------------
def beat2(t):
    img = BG_IMG.copy(); c = C(img)
    draw_header(c, 1)
    a = fade_in(t, 0.05, 0.45)
    c.sp_text(100, 202, "THE BLAST RADIUS", 15, mix(BG, PRIMARY, a), "bold", 2.4)
    for i, line in enumerate(["One change never", "stays isolated."]):
        aa = fade_in(t, 0.10 + i*0.07, 0.5)
        yo = (1 - ease_out(clamp((t - (0.10 + i*0.07))/0.5))) * 12
        c.text(98, 240 + i*64 + yo, line, 52, mix(BG, INK, aa), "bold")
    # team line
    teams = [("Design", 10.55), ("Quality", 11.15), ("Operations", 11.75), ("Supply chain", 12.35)]
    tx = 100; ty = 392
    for i, (team, ton) in enumerate(teams):
        act = smooth(clamp((t - ton) / 0.30))
        col = mix(mix(BG, MUTED, fade_in(t, 0.35, 0.5)), PRIMARY_700, act)
        c.text(tx, ty, team, 19, col, "semibold" if act > 0.05 else "regular")
        tx += c.tw(team, 19, "semibold")
        if i < len(teams) - 1:
            c.text(tx + 8, ty, "·", 19, mix(BG, MUTED, 0.6), "regular")
            tx += 28
    # node card
    a_node = fade_in(t, 0.22, 0.5)
    yo_n = (1 - ease_out(clamp((t - 0.22)/0.5))) * 12
    nx0, ny0, nx1, ny1 = 100, 566, 352, 668
    shadow_card(c, nx0, ny0 + yo_n, nx1, ny1 + yo_n, r=24, fill=mix(BG, NAVY, a_node), outline=mix(BG, NAVY, a_node), alpha=a_node)
    # white tile with exact impact asset
    c.rr(nx0 + 24, ny0 + 27 + yo_n, nx0 + 80, ny0 + 83 + yo_n, 14, fill=mix(BG, WHITE, a_node))
    c.paste_asset("icons/impact.svg", nx0 + 35, ny0 + 38 + yo_n, 34, 34, "impact")
    c.text(nx0 + 96, ny0 + 35 + yo_n, "One change", 25, mix(BG, WHITE, a_node), "bold")
    # panel
    PX0, PY0, PX1, PY1 = 730, 158, 1500, 790
    a_pn = fade_in(t, 0.12, 0.55)
    ypo = (1 - ease_out(clamp((t - 0.12)/0.55))) * 14
    shadow_card(c, PX0, PY0 + ypo, PX1, PY1 + ypo, r=28, fill=mix(BG, WHITE, a_pn), outline=mix(BG, BORDER, a_pn), alpha=a_pn)
    c.sp_text(PX0 + 36, PY0 + 32 + ypo, "IMPACT REGISTER", 14, mix(WHITE, MUTED, a_pn), "bold", 2.0)
    # rows: labels only
    labels = [
        ("Work instruction", 8.00, "doc"),
        ("Test plan", 8.85, "test"),
        ("Sign-off", 9.70, "sign"),
        ("Part", 10.45, "part"),
        ("Supplier", 11.05, "supplier"),
        ("Certificate", 11.65, "cert"),
    ]
    row_y0 = PY0 + 86
    row_h = 86
    # connector curves from node to panel edge
    for i, (lab, tlit, _) in enumerate(labels):
        row_cy = row_y0 + i * row_h + 46 + ypo
        prog = ease_in_out(clamp((t - 2.10 - i*0.07) / 1.0))
        lit = t > tlit
        base_col = mix(WHITE, PRIMARY, 1.0) if lit else (180, 196, 219)
        if prog > 0.01:
            sx, sy = 354, 617 + yo_n
            ex, ey = 726, row_cy
            cx1, cy1 = 520, sy
            pts = []
            n = max(2, int(26 * prog))
            for k in range(n + 1):
                u = prog * k / n
                pts.append(((1-u)**2 * sx + 2*(1-u)*u*cx1 + u**2 * ex,
                            (1-u)**2 * sy + 2*(1-u)*u*cy1 + u**2 * ey))
            c.line(pts, fill=base_col, width=2.3 if lit else 1.6)
            if prog >= 0.99:
                c.circle(ex, ey, 3.5, fill=base_col)
    for i, (lab, tlit, _) in enumerate(labels):
        ry = row_y0 + i * row_h + ypo
        lit = smooth(clamp((t - tlit + 0.12) / 0.30))
        vis = fade_in(t, 0.20 + i*0.04, 0.45)
        if vis <= 0.01:
            continue
        if i > 0:
            c.line([(PX0 + 36, ry), (PX1 - 36, ry)], fill=mix(WHITE, (238, 241, 246), vis), width=1.1)
        if lit > 0.02:
            c.rr(PX0 + 24, ry + 8, PX1 - 24, ry + row_h - 8, 14, fill=mix(WHITE, PRIMARY_100, lit * 0.75))
            c.circle(PX0 + 48, ry + 46, 4, fill=mix(WHITE, PRIMARY, lit))
        c.text(PX0 + 68, ry + 27, lab, 24, mix(mix(WHITE, INK2, vis), INK, lit), "semibold" if lit > 0.05 else "regular")
    return img

# ---------------- BEAT 3 ----------------
def beat3(t):
    img = BG_IMG.copy(); c = C(img)
    draw_header(c, 2)
    a = fade_in(t, 0.0, 0.45)
    yo = (1 - ease_out(clamp(t / 0.45))) * 18
    PX0, PY0, PX1, PY1 = 190, 190 + yo, 1410, 790 + yo
    c.rr(PX0 + 1, PY0 + 12, PX1 + 1, PY1 + 12, 30, fill=mix(BG, (223, 230, 241), 0.8 * a))
    c.rr(PX0, PY0, PX1, PY1, 30, fill=mix(BG, NAVY, a))
    # eyebrow
    c.sp_text(PX0 + 64, PY0 + 58, "PEER-REVIEWED RESEARCH", 15, mix(NAVY, (157, 192, 255), a), "bold", 2.2)
    # big fraction
    fa = ease_out(clamp((t - 0.10) / 0.55))
    if fa > 0.01:
        c.text(PX0 + 60, PY0 + 112 + (1 - fa) * 14, "1/3–1/2", 166, mix(NAVY, WHITE, fa), "bold")
    # description right
    da = fade_in(t, 0.35, 0.55)
    c.text(PX0 + 690, PY0 + 158, "of engineering capacity", 31, mix(NAVY, WHITE, da), "semibold")
    c.text(PX0 + 690, PY0 + 208, "consumed by engineering", 27, mix(NAVY, NAVY_TEXT, da), "regular")
    c.text(PX0 + 690, PY0 + 244, "change orders", 27, mix(NAVY, NAVY_TEXT, da), "regular")
    # bar
    bx0, bx1, by = PX0 + 64, PX1 - 64, PY0 + 396
    bw = bx1 - bx0
    p1 = ease_in_out(clamp((t - 5.80) / 0.78))
    p2 = ease_in_out(clamp((t - 6.98) / 0.85))
    frac = 0.33 * p1 + 0.17 * p2
    c.rr(bx0, by, bx1, by + 38, 19, fill=mix(NAVY, NAVY_TRACK, 1))
    # minimal ticks at 1/3 and 1/2
    for fm, lab in [(1/3, "1/3"), (0.5, "1/2")]:
        mx = bx0 + bw * fm
        c.line([(mx, by - 6), (mx, by + 44)], fill=(92, 116, 152), width=1.6)
        c.text(mx, by + 56, lab, 18, (166, 186, 216), "semibold", anchor="ma")
    fw = bw * frac
    if fw > 4:
        c.rr(bx0, by, bx0 + fw, by + 38, 19, fill=(89, 157, 255))
        if frac > 0.33:
            x33 = bx0 + bw * 0.33
            c.rr(x33, by, bx0 + fw, by + 38, 19, fill=(94, 234, 212))
            c.rr(x33, by, x33 + 19, by + 38, 19, fill=(89, 157, 255))
        c.circle(bx0 + fw, by + 19, 9, fill=WHITE)
    # citation visual only
    ca = fade_in(t, 8.15, 0.65)
    if ca > 0.01:
        c.text(bx0, PY1 - 76 + (1 - ca) * 8, "Terwiesch & Loch  ·  Journal of Product Innovation Management  ·  1999", 21, mix(NAVY, NAVY_TEXT, ca), "regular")
    return img

# ---------------- BEAT 4 ----------------
def beat4_phaseA(t):
    img = BG_IMG.copy(); c = C(img)
    # only progress dots, no duplicate small lockup in hero beat
    draw_progress(c, 3)
    a = fade_in(t, 0.0, 0.55)
    yo = (1 - ease_out(clamp(t / 0.55))) * 14
    c.sp_text(800, 232 + yo, "WELCOME TO", 16, mix(BG, PRIMARY, a), "bold", 3.0, anchor="ma")
    lw = 620; lh = lw / LOCKUP_ASPECT
    # paste asset with alpha fade by compositing through temporary layer
    if a > 0.01:
        asset = asset_img("brand/changeproof-lockup.svg", lw, lh, "lockup")
        if a < 0.999:
            r, g, b, al = asset.split()
            al = al.point(lambda v: int(v * a))
            asset.putalpha(al)
        img.paste(asset, (int(round((800 - lw/2) * S)), int(round((300 + yo) * S))), asset)
    pa = fade_in(t, 1.62, 0.55)
    if pa > 0.01:
        py = 530 + (1 - ease_out(clamp((t - 1.62)/0.55))) * 10
        c.text(800, py, "Built natively on Atlassian Forge", 32, mix(BG, INK2, pa), "semibold", anchor="ma")
    return img

def beat4_phaseB(t):
    img = BG_IMG.copy(); c = C(img)
    draw_header(c, 3)
    # small build line
    ba = fade_in(t, 4.22, 0.45)
    c.text(100, 124, "Built natively on Atlassian Forge", 17, mix(BG, PRIMARY_700, ba), "semibold")
    # trace strip
    trace_nodes = [
        ("Engineering change", 210, None, "change"),
        ("Jira", 520, 8.15, "src"),
        ("Confluence", 730, 9.10, "src"),
        ("Multi-hop links", 990, 10.20, "src"),
        ("Supply chain", 1300, 11.40, "src"),
    ]
    line_y = 222
    la = fade_in(t, 4.20, 0.5)
    # base line
    c.line([(150, line_y), (1460, line_y)], fill=mix(BG, (212, 222, 236), la), width=2.0)
    # progress line
    last_on = 210
    for (lab, nx, ton, kind) in trace_nodes[1:]:
        if ton is not None and t > ton:
            last_on = nx
    prog_x = 150 + (last_on - 150) * ease_out(clamp((t - 4.35) / 2.2)) if t < last_on else last_on
    c.line([(150, line_y), (150 + (last_on - 150) * ease_out(clamp((t - 4.35) / 2.5)), line_y)], fill=mix(BG, PRIMARY, la), width=2.0)
    for i, (lab, nx, ton, kind) in enumerate(trace_nodes):
        a = fade_in(t, 4.20 + i*0.05, 0.45)
        if a <= 0.01: continue
        if kind == "change":
            col = mix(BG, NAVY, a)
            c.circle(nx, line_y, 10, fill=col)
            c.circle(nx, line_y, 4, fill=mix(BG, WHITE, a))
            tcol = mix(BG, INK, a)
        else:
            passed = t > ton + 0.05
            active = ton is not None and (t > ton - 0.05) and (t < (trace_nodes[i+1][2] if i+1 < len(trace_nodes) and trace_nodes[i+1][2] else 99) - 0.03)
            if active:
                c.circle(nx, line_y, 11, fill=mix(BG, PRIMARY, a))
                c.circle(nx, line_y, 4.5, fill=WHITE)
                tcol = mix(BG, PRIMARY_DARK, a)
            elif passed:
                c.circle(nx, line_y, 8, fill=mix(BG, PRIMARY, a))
                tcol = mix(BG, PRIMARY_700, a)
            else:
                c.circle(nx, line_y, 8, fill=mix(BG, WHITE, a), outline=mix(BG, (170, 188, 212), a), width=1.8)
                tcol = mix(BG, INK2, a)
        c.text(nx, line_y + 24, lab, 21, tcol, "semibold" if (kind == "change" or (ton and t > ton - 0.05)) else "regular", anchor="ma")
    # small heading under trace
    ha = fade_in(t, 4.35, 0.5)
    c.text(100, 316, "It traces the full impact of an engineering change.", 27, mix(BG, INK, ha), "semibold")
    # green proof text on closing clause
    ga = ease_out(clamp((t - 14.18) / 0.5))
    if ga > 0.01:
        proof = "Every affected item covered before approval"
        tw = c.tw(proof, 20, "semibold")
        gx = 1500 - tw - 34
        gy = 318 - (1 - ga) * 5
        check_icon(c, gx, gy + 13, 13, SUCCESS, WHITE, width=2.2)
        c.text(gx + 24, gy + 1, proof, 20, mix(BG, SUCCESS_700, ga), "semibold")

    # three minimal panels
    panels = [
        ("Impact Workspace", 100, 550, 4.55, "workspace"),
        ("Change scan", 575, 1025, 4.85, "scan"),
        ("CCB Packet", 1050, 1500, 5.15, "packet"),
    ]
    PY0, PY1 = 402, 748
    for (ptitle, px0, px1, ptime, pkind) in panels:
        pa = ease_out(clamp((t - ptime) / 0.5))
        if pa <= 0.01: continue
        slide = (1 - pa) * 16
        y0, y1 = PY0 + slide, PY1 + slide
        shadow_card(c, px0, y0, px1, y1, r=24, fill=WHITE, outline=BORDER, alpha=pa)
        # header
        if pkind == "workspace":
            c.paste_asset("icons/impact.svg", px0 + 28, y0 + 26, 24, 24, "impact")
        elif pkind == "packet":
            c.paste_asset("icons/coverage.svg", px0 + 28, y0 + 26, 24, 24, "coverage")
        else:
            scan_glyph(c, px0 + 40, y0 + 38, 25, MUTED, width=2.4)
        c.text(px0 + 62, y0 + 24, ptitle, 22, INK, "bold")
        if pkind == "packet":
            c.text(px0 + 30, y0 + 62, "Coverage Statement", 15, MUTED, "regular")
            div_y = y0 + 98
        else:
            div_y = y0 + 78
        c.line([(px0 + 28, div_y), (px1 - 28, div_y)], fill=(238, 241, 246), width=1.2)
        if pkind == "workspace":
            rows = [("Total ECOs", 0.62, PRIMARY), ("Average coverage", 0.74, SUCCESS), ("Open gaps", 0.20, WARNING)]
            for i, (lab, val, col) in enumerate(rows):
                ry = y0 + 110 + i * 58
                c.text(px0 + 30, ry, lab, 17, INK2, "semibold")
                bx0, bx1, by = px0 + 30, px1 - 30, ry + 30
                c.rr(bx0, by, bx1, by + 8, 4, fill=(237, 241, 247))
                c.rr(bx0, by, bx0 + (bx1 - bx0) * val * pa, by + 8, 4, fill=col)
        elif pkind == "scan":
            cx, cy = (px0 + px1) / 2 - 20, y0 + 194
            pts = [(cx - 100, cy - 40), (cx + 80, cy - 54), (cx + 104, cy + 42), (cx - 64, cy + 66)]
            for (qx, qy) in pts:
                c.line([(cx, cy), (qx, qy)], fill=(214, 223, 235), width=1.6)
            for (qx, qy) in pts:
                c.circle(qx, qy, 7, fill=WHITE, outline=(160, 178, 201), width=2.0)
            c.circle(cx, cy, 13, fill=PRIMARY)
            check_icon(c, px0 + 40, y1 - 46, 10, SUCCESS, WHITE, width=2.0)
            c.text(px0 + 58, y1 - 57, "Scan complete", 17, SUCCESS_700, "semibold")
        else:
            bx0, bx1, by = px0 + 30, px1 - 30, y0 + 152
            c.rr(bx0, by, bx1, by + 14, 7, fill=(233, 238, 245))
            fill_frac = 0.83 * ease_out(clamp((t - 14.10) / 0.75))
            if fill_frac > 0.005:
                c.rr(bx0, by, bx0 + (bx1 - bx0) * fill_frac, by + 14, 7, fill=SUCCESS)
            c.text(px0 + 30, by + 30, "Covered", 17, SUCCESS_700, "semibold")
            # gap label right
            gap_txt = "Gap flagged"
            gw = c.tw(gap_txt, 15, "semibold")
            gx = px1 - 30 - gw
            c.paste_asset("icons/gap.svg", gx - 22, by + 32, 16, 16, "gap")
            c.text(gx, by + 30, gap_txt, 15, WARNING_700, "semibold")
    return img

def beat4(t):
    if t < 4.02:
        return beat4_phaseA(t)
    if t < 4.42:
        a = smooth((t - 4.02) / 0.40)
        A = beat4_phaseA(t).resize((W, H), Image.LANCZOS).convert("RGB")
        Bi = beat4_phaseB(t).resize((W, H), Image.LANCZOS).convert("RGB")
        return Image.blend(A, Bi, a).resize((WW, HH), Image.LANCZOS)
    return beat4_phaseB(t)

# ---------------- BEAT 5 ----------------
def beat5(t):
    img = BG_IMG.copy(); c = C(img)
    draw_header(c, 4)
    a = fade_in(t, 0.0, 0.45)
    yo = (1 - ease_out(clamp(t / 0.45))) * 14
    # minimal sliders tile, centred
    tx0, ty0, tx1, ty1 = 706, 226 + yo, 894, 414 + yo
    c.rr(tx0, ty0, tx1, ty1, 28, fill=mix(BG, PRIMARY_100, a), outline=mix(BG, PRIMARY_300, a), width=1.3)
    for i, frac in enumerate((0.36, 0.64, 0.48)):
        yy = ty0 + 50 + i * 52
        c.line([(tx0 + 36, yy), (tx1 - 36, yy)], fill=mix(PRIMARY_100, (182, 207, 244), a), width=4.5)
        kx = tx0 + 36 + (tx1 - tx0 - 72) * frac
        c.circle(kx, yy, 13, fill=mix(BG, PRIMARY, a))
        c.circle(kx, yy, 4.5, fill=mix(PRIMARY, WHITE, 0.45))
    # text
    c.text(800, 476 + yo, "Let me show you how it works.", 54, mix(BG, INK, a), "bold", anchor="ma")
    pa = fade_in(t, 0.35, 0.5)
    if pa > 0.01:
        txt = "Settings"
        tw = c.tw(txt, 23, "semibold")
        total = tw + 36
        x0 = 800 - total / 2
        yy = 570 + (1 - ease_out(clamp((t - 0.35)/0.5))) * 8
        c.text(x0, yy, txt, 23, mix(BG, PRIMARY_700, pa), "semibold")
        c.line([(x0 + tw + 14, yy + 17), (x0 + tw + 30, yy + 17)], fill=mix(BG, PRIMARY_700, pa), width=2.3)
        c.polygon([(x0 + tw + 36, yy + 17), (x0 + tw + 25, yy + 10), (x0 + tw + 25, yy + 24)], fill=mix(BG, PRIMARY_700, pa))
    return img

BEATS = [beat1, beat2, beat3, beat4, beat5]
def render_raw(beat_idx, t_local): return BEATS[beat_idx](t_local)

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
    nframes = int(round(SCENE_DUR * FPS))
    video_tmp = os.path.join(TMP, "card_video.mp4")
    audio_tmp = os.path.join(TMP, "card_audio.m4a")
    final = os.path.join(OUTDIR, "preview.mp4")
    vcmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
            "-an", "-c:v", "libx264", "-crf", "17", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-r", str(FPS), "-movflags", "+faststart", video_tmp]
    print("rendering", nframes, "frames...", flush=True)
    t0 = time.time()
    proc = subprocess.Popen(vcmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for i in range(nframes):
        frame = render_frame(i / FPS)
        proc.stdin.write(frame.tobytes())
        if i % 100 == 0:
            print(f"  frame {i}/{nframes} ({time.time()-t0:.0f}s)", flush=True)
    proc.stdin.close(); rc = proc.wait()
    if rc != 0: raise SystemExit(f"video encode failed rc={rc}")
    print(f"video frames done in {time.time()-t0:.0f}s", flush=True)
    cues = [("cue-01.mp3", 0.35), ("cue-02.mp3", 7.07), ("cue-03.mp3", 21.23), ("cue-04.mp3", 30.99), ("cue-05.mp3", 48.19)]
    acmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-nostdin"]
    for fn, _ in cues: acmd += ["-i", os.path.join(OUTDIR, "audio", fn)]
    parts, mixin = [], []
    for i, (fn, st) in enumerate(cues):
        ms = int(round(st * 1000)); parts.append(f"[{i}:a]adelay={ms}|{ms}[a{i}]"); mixin.append(f"[a{i}]")
    parts.append("".join(mixin) + f"amix=inputs={len(cues)}:normalize=0:dropout_transition=0,volume=0.70,apad=whole_dur={SCENE_DUR:.2f}[a]")
    acmd += ["-filter_complex", ";".join(parts), "-map", "[a]", "-t", f"{SCENE_DUR:.2f}", "-c:a", "aac", audio_tmp]
    r = subprocess.run(acmd, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if r.returncode != 0: raise SystemExit("audio mix failed")
    mcmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-nostdin", "-i", video_tmp, "-i", audio_tmp,
            "-c:v", "copy", "-c:a", "copy", "-t", f"{SCENE_DUR:.2f}", "-movflags", "+faststart", final]
    r = subprocess.run(mcmd, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
        "style": "minimal card; product assets carried from .assets unchanged (changeproof-lockup.svg, impact.svg, coverage.svg, gap.svg)",
        "notes": "Card-based Scene 1; no webm cut. Beats timed from own cues; 0.40s gaps; 1.10s final dwell; no bottom caption pill. Beat 3 citation visual only.",
        "preview": {"file": "preview.mp4", "duration": SCENE_DUR},
        "beats": [], "cues": [],
    }
    for i in range(5):
        manifest["beats"].append({"beat": i + 1, "start": B[i], "end": round(beat_ends[i], 2)})
        manifest["cues"].append({"id": f"cue-{i+1:02d}", "file": f"audio/cue-{i+1:02d}.mp3", "start": CUE_START[i],
                                 "fullDuration": full_durs[i], "fullEnd": round(CUE_START[i] + full_durs[i], 2),
                                 "speechEnd": speech_ends[i], "text": texts[i]})
    with open(os.path.join(OUTDIR, "timing.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print("wrote timing.json", flush=True)

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "sample":
        times = [0.6, 1.6, 3.0, 4.4, 6.4, 7.3, 9.8, 11.8, 14.5, 19.8,
                 22.0, 25.5, 28.2, 30.2, 31.5, 33.5, 35.6, 38.6, 41.0, 43.2, 45.8, 46.5, 47.5, 48.5, 49.9, 50.8]
        render_sample(times, os.path.join(TMP, "sample"))
        print("sample done")
    elif len(sys.argv) > 1 and sys.argv[1] == "full":
        full_render()
    else:
        print("use sample or full")
