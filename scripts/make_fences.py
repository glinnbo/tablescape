# The fence wall kits of the Draw editor (5 Dec 2026, Glinn's sketch): drawn here, not rendered. Seen from above a
# fence is posts and a line, not a wall face, so these kits carry transparency: the floor shows between the posts.
#
#   python scripts/make_fences.py [out dir]      writes <out>/<kit>/{run,cap,jamb,end,sill}.webp (RGBA)
#                                               default: src/renderer/tiles/walls (then run make_tiles.py)
#   python scripts/make_fences.py --mockup <picture.png>   the four fences over sci-fi floors, for a look
#
# The pieces are the same as every kit's (notes/wall-details-and-kits.md): run 2048 x 256 (eight wall widths along, one
# across; seamless end to end), cap 384 (a corner post), jamb 128 x 384 (a gate post), end 256 (the end post of a line),
# sill 768 x 72 (a rail). oldschool.js scales the run to the wall's width: 256 px here are one wall width, half a square
# for a drawn line (0.45 for a room's wall), so a post every 512 px stands every square.
import math, os, random, sys
from PIL import Image, ImageDraw, ImageFilter

SS = 2  # drawn at twice the size, then halved

def canvas(w, h):
    return Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))

def down(im, w, h):
    return im.resize((w, h), Image.LANCZOS)

def rgba(c, a=255):
    return (c[0], c[1], c[2], a)

# ---------- parts ----------
STEEL = (150, 156, 162); STEEL_D = (74, 78, 84); STEEL_L = (214, 218, 222)
WOOD = (196, 160, 104); WOOD_L = (226, 196, 142); WOOD_D = (120, 86, 48); BARK = (74, 50, 30); BARK_L = (112, 82, 52)

def round_post(d, cx, cy, r, cap=True):
    # a steel tube from above: a dark rim, the tube, a lighter crescent, the cap's rim
    s = SS
    d.ellipse([cx - r - 1.5 * s, cy - r - 1.5 * s, cx + r + 1.5 * s, cy + r + 1.5 * s], fill=rgba(STEEL_D))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=rgba(STEEL))
    d.pieslice([cx - r * 0.82, cy - r * 0.82, cx + r * 0.82, cy + r * 0.82], 200, 330, fill=rgba(STEEL_L))
    if cap:
        d.ellipse([cx - r * 0.55, cy - r * 0.55, cx + r * 0.55, cy + r * 0.55], outline=rgba(STEEL_D), width=max(1, int(1.6 * s)))
        d.ellipse([cx - r * 0.18, cy - r * 0.18, cx + r * 0.18, cy + r * 0.18], fill=rgba(STEEL_D))

def square_post(d, cx, cy, h):
    s = SS
    d.rectangle([cx - h - 1.5 * s, cy - h - 1.5 * s, cx + h + 1.5 * s, cy + h + 1.5 * s], fill=rgba(STEEL_D))
    d.rectangle([cx - h, cy - h, cx + h, cy + h], fill=rgba((128, 132, 138)))
    d.rectangle([cx - h, cy - h, cx + h * 0.2, cy + h * 0.2], fill=rgba((168, 172, 178)))  # (the light from one corner)
    d.rectangle([cx - h * 0.55, cy - h * 0.55, cx + h * 0.55, cy + h * 0.55], outline=rgba(STEEL_D), width=max(1, int(1.6 * s)))
    for sx, sy in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
        d.ellipse([cx + sx * h * 0.72 - 2 * s, cy + sy * h * 0.72 - 2 * s, cx + sx * h * 0.72 + 2 * s, cy + sy * h * 0.72 + 2 * s], fill=rgba(STEEL_D))

def rail(d, x0, x1, y, w):
    s = SS
    d.line([x0, y, x1, y], fill=rgba(STEEL_D), width=int(w + 3 * s))
    d.line([x0, y, x1, y], fill=rgba(STEEL), width=int(w))
    d.line([x0, y - w * 0.25, x1, y - w * 0.25], fill=rgba(STEEL_L), width=max(1, int(w * 0.3)))

def mesh(d, x0, x1, y, amp, period, w):
    # the chain-link seen a little from above: a hazy band, and the two directions of the mesh as zigzags across it
    d.rectangle([x0, y - amp, x1, y + amp], fill=rgba(STEEL, 70))
    for sign, col, a in [(1, STEEL_D, 230), (-1, STEEL_L, 235)]:
        pts = []; x = x0; up = True
        while x <= x1 + 1:
            pts.append((x, y + (amp if up else -amp) * sign)); x += period / 2; up = not up
        d.line(pts, fill=rgba(col, a), width=max(1, int(w)), joint='curve')
    d.line([x0, y - amp, x1, y - amp], fill=rgba(STEEL_L, 200), width=max(1, int(w * 0.8)))
    d.line([x0, y + amp, x1, y + amp], fill=rgba(STEEL_D, 220), width=max(1, int(w * 0.8)))

def coil(d, cx, cy, rx, ry, phase):
    # a turn of concertina wire: an ellipse from above, a few barbs on it
    s = SS
    w = max(2, int(ry * 0.13))
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=rgba(STEEL_D, 230), width=w)
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=rgba(STEEL_L, 210), width=max(1, int(w * 0.45)))
    for i in range(3):
        a = phase + i * 2.1
        bx = cx + rx * math.cos(a); by = cy + ry * math.sin(a)
        dx = math.cos(a) * ry * 0.12; dy = math.sin(a) * ry * 0.12
        d.line([bx - dy, by + dx, bx + dy, by - dx], fill=rgba(STEEL_D), width=max(1, int(ry * 0.06)))

def log_end(d, cx, cy, r, rng):
    # a log's end from above: bark (a ragged dark ring), the rings of the wood, a crack
    s = SS
    n = 40; pts = []
    for i in range(n):
        a = i / n * 2 * math.pi; rr = r * (1 + rng.uniform(-0.05, 0.05))
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d.polygon(pts, fill=rgba((52, 34, 20) if r >= 0.5 * 256 * SS else BARK))
    inner = r * 0.84
    d.ellipse([cx - inner, cy - inner, cx + inner, cy + inner], fill=rgba(WOOD))
    k = inner * 0.92
    tone = 0
    while k > r * 0.08:
        col = WOOD_D if tone % 2 else WOOD_L
        d.ellipse([cx - k, cy - k, cx + k, cy + k], outline=rgba(col, 120 if tone % 2 else 90), width=max(1, int(1.2 * s)))
        k -= r * rng.uniform(0.09, 0.14); tone += 1
    a = rng.uniform(0, 2 * math.pi)
    d.line([cx, cy, cx + inner * 0.95 * math.cos(a), cy + inner * 0.95 * math.sin(a)], fill=rgba(BARK, 200), width=max(1, int(1.6 * s)))
    d.ellipse([cx - r * 0.1, cy - r * 0.1, cx + r * 0.1, cy + r * 0.1], fill=rgba(WOOD_D, 200))

def stake(d, cx, cy, base, length, angle):
    # a sharpened stake leaning outward (toward y = 0): a tapered shaft, lit along one side, a pale point
    s = SS
    ax = math.cos(angle); ay = math.sin(angle)  # (angle ~ -90°: straight up)
    px = -ay; py = ax
    tip = (cx + ax * length, cy + ay * length)
    b1 = (cx + px * base, cy + py * base); b2 = (cx - px * base, cy - py * base)
    d.polygon([b1, tip, b2], fill=rgba(WOOD_D))
    mid = (cx + ax * length * 0.72, cy + ay * length * 0.72)
    d.polygon([b1, (mid[0] + px * base * 0.28, mid[1] + py * base * 0.28), (cx + px * base * 0.1, cy + py * base * 0.1)], fill=rgba(WOOD))
    d.polygon([(mid[0] + px * base * 0.3, mid[1] + py * base * 0.3), tip, (mid[0] - px * base * 0.3, mid[1] - py * base * 0.3)], fill=rgba(WOOD_L))

# ---------- the kits ----------
def chainlink(d, W, H, posts=True, square=False):
    s = SS; y = H / 2
    rail(d, 0, W, y, 0.1 * H)
    mesh(d, 0, W, y, 0.34 * H, 0.4 * H, 0.075 * H)
    if posts:
        for n in range(W // (512 * s)):
            cx = 256 * s + n * 512 * s
            (square_post(d, cx, y, 0.17 * H) if square else round_post(d, cx, y, 0.2 * H))

def razor(d, W, H):
    s = SS; y = H / 2
    chainlink(d, W, H, posts=False)
    step = int(0.16 * H); n = W // step
    for i in range(n + 2):
        cx = (i - 1) * step + step / 2
        coil(d, cx, y, 0.2 * H, 0.46 * H, i * 1.3)
    for n2 in range(W // (512 * s)):
        square_post(d, 256 * s + n2 * 512 * s, y, 0.17 * H)

def palisade(d, W, H, spiked=False, seed=7):
    rng = random.Random(seed); s = SS
    cy = (H * 0.70) if spiked else H / 2
    rmin, rmax = (0.26 * H / s, 0.31 * H / s) if spiked else (0.40 * H / s, 0.49 * H / s)
    # the logs along the line, their sizes jittered, the sum of the spacings made to fit the width (seamless)
    logs = []; x = 0
    while x < W * 1.05:
        big = len(logs) % 6 == 0
        r = (0.5 * H / s if big and not spiked else 0.31 * H / s if big else rng.uniform(rmin, rmax)) * s
        logs.append([x, r, big]); x += r * 1.72 + rng.uniform(-4, 4) * s
    total = logs[-1][0]
    k = W / total
    for L in logs: L[0] *= k
    logs = logs[:-1]  # (the last one is the first, wrapped)
    order = sorted(range(len(logs)), key=lambda i: (logs[i][2], i))  # (the big posts drawn last, on top)
    if spiked:
        for i in order:
            x, r, big = logs[i]
            if big: continue
            a = -math.pi / 2 + rng.uniform(-0.22, 0.22)
            length = rng.uniform(0.94, 1.0) * (cy - 1 * s)
            for dx in (0, W, -W):
                stake(d, x + dx, cy, r * 0.62, length, a)
    for i in order:
        x, r, big = logs[i]
        jy = 0
        for dx in (0, W, -W):
            if -r <= x + dx <= W + r:
                log_end(d, x + dx, cy + jy, r, random.Random(seed * 100 + i))

KITS = {
    'chainlink_wall': ('Chain-link fence', lambda d, W, H: chainlink(d, W, H)),
    'razorwire_wall': ('Razor-wire fence', razor),
    'palisade_wall': ('Palisade', lambda d, W, H: palisade(d, W, H)),
    'spiked_palisade_wall': ('Spiked palisade', lambda d, W, H: palisade(d, W, H, spiked=True, seed=11)),
}

def footing(d, W, H):
    # a concrete block from above: grey, a dark rim, a lighter edge toward the light
    s = SS; m = 2 * s
    d.rectangle([0, 0, W - 1, H - 1], fill=rgba((58, 58, 60)))
    d.rectangle([m, m, W - 1 - m, H - 1 - m], fill=rgba((104, 104, 106)))
    d.rectangle([m, m, W - 1 - m, m + 5 * s], fill=rgba((132, 132, 134))); d.rectangle([m, m, m + 5 * s, H - 1 - m], fill=rgba((132, 132, 134)))
    d.rectangle([m, H - 1 - m - 5 * s, W - 1 - m, H - 1 - m], fill=rgba((80, 80, 82))); d.rectangle([W - 1 - m - 5 * s, m, W - 1 - m, H - 1 - m], fill=rgba((80, 80, 82)))

def piece(kit, name):
    s = SS
    if name == 'run':
        im = canvas(2048, 256); KITS[kit][1](ImageDraw.Draw(im), 2048 * s, 256 * s); return down(im, 2048, 256)
    if name == 'sill':
        im = canvas(768, 72); d = ImageDraw.Draw(im)
        if 'palisade' in kit: d.rectangle([0, 18 * s, 768 * s, 54 * s], fill=rgba(WOOD_D)); d.rectangle([0, 22 * s, 768 * s, 36 * s], fill=rgba(WOOD))
        else: rail(d, 0, 768 * s, 36 * s, 10 * s)
        return down(im, 768, 72)
    w, h = {'cap': (384, 384), 'end': (256, 256), 'jamb': (128, 384)}[name]
    im = canvas(w, h); d = ImageDraw.Draw(im); cx = w * s / 2; cy = h * s / 2
    # (the cap is a corner post: it fills its square, so that no hole shows at a room's corner or a line's bend. The
    # steel posts stand on a concrete footing, the palisades' corner is one fat log)
    if name == 'cap' and 'palisade' not in kit: footing(d, w * s, h * s)
    if kit == 'chainlink_wall': round_post(d, cx, cy, (52 if name == 'cap' else 40 if name == 'end' else 36) * s)
    elif kit == 'razorwire_wall': square_post(d, cx, cy, (46 if name == 'cap' else 36 if name == 'end' else 34) * s)
    else: log_end(d, cx, cy, (186 if name == 'cap' else 86 if name == 'end' else 54) * s, random.Random(3))
    return down(im, w, h)

def write_kits(out):
    for kit in KITS:
        os.makedirs(os.path.join(out, kit), exist_ok=True)
        for name in ['run', 'cap', 'jamb', 'end', 'sill']:
            piece(kit, name).save(os.path.join(out, kit, f'{name}.webp'), 'WEBP', quality=90, method=6, lossless=False)
        print(kit)

# ---------- the mock-up: the four over sci-fi floors, with a soft shadow as the light pass would throw ----------
def mockup(path):
    ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'renderer', 'tiles')
    PX = 75; sq = 14; rows = [('cracked_road', 4), ('concrete_slabs', 4), ('wasteland_dirt', 6), ('loading_bay', 4)]
    H = 4 * PX; W = sq * PX
    out = Image.new('RGB', (W, H * 4 + 3 * 6), (20, 20, 20))
    from PIL import ImageFont
    try: font = ImageFont.truetype('arial.ttf', 22)
    except OSError: font = ImageFont.load_default()
    for i, ((floor, fsq), kit) in enumerate(zip(rows, KITS)):
        tile = Image.open(os.path.join(ROOT, f'{floor}.webp')).convert('RGB').resize((fsq * PX, fsq * PX), Image.LANCZOS)
        band = Image.new('RGB', (W, H))
        for x in range(0, W, fsq * PX):
            for y in range(0, H, fsq * PX): band.paste(tile, (x, y))
        th = 0.5 * PX
        run = piece(kit, 'run').resize((int(8 * th), int(th)), Image.LANCZOS)
        strip = Image.new('RGBA', (W, int(th)), (0, 0, 0, 0))
        for x in range(0, W, run.width): strip.paste(run, (x, 0), run)
        end = piece(kit, 'end').resize((int(th), int(th)), Image.LANCZOS)
        x0 = int(1.2 * PX); x1 = W - int(1.2 * PX)
        strip = strip.crop((0, 0, x1 - x0, strip.height))
        layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        yline = H // 2
        layer.paste(strip, (x0, int(yline - th / 2)), strip)
        layer.paste(end, (int(x0 - th / 2), int(yline - th / 2)), end)
        layer.paste(end, (int(x1 - th / 2), int(yline - th / 2)), end)
        shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0)); shadow.paste((0, 0, 0, 150), (0, 0), layer.split()[3].point(lambda v: int(v * 0.7)))
        shadow = shadow.transform(shadow.size, Image.AFFINE, (1, 0, -6, 0, 1, -9)).filter(ImageFilter.GaussianBlur(4))
        band = band.convert('RGBA'); band.alpha_composite(shadow); band.alpha_composite(layer)
        d = ImageDraw.Draw(band)
        d.rectangle([10, 10, 250, 44], fill=(0, 0, 0, 150)); d.text((18, 16), KITS[kit][0], fill=(255, 255, 255), font=font)
        out.paste(band.convert('RGB'), (0, i * (H + 6)))
    out.save(path); print(path)

if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[1] == '--mockup': mockup(sys.argv[2])
    else: write_kits(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'src', 'renderer', 'tiles', 'walls'))
