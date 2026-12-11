#!/usr/bin/env python3
"""Drop and Rise (11 Dec 2026): the Cyber fronts, pictures of a building's whole front.

  python scripts/make_fronts.py <folder with the source pictures> [--sheet <folder>]

The source pictures are seamless squares (Glinn's Midjourney fronts), named f1.png … f6.png. A Drop or a Rise whose
walls are a Building's and made of "Cyber fronts" gives each of its buildings one of them (living.js). This writes
- src/renderer/tiles/fronts/<n>.webp       the front, 1024 px (the walls' pictures are that big in the engine)
- src/renderer/tiles/fronts/<n>-glow.webp  what of it glows at night (white: all of it; black: nothing)
- src/renderer/tiles/fronts/small.webp     256 px, for the Made of picker
The list itself (FRONTS) goes into tile-data.js by scripts/make_tiles.py.

What glows at night, in a front's -glow picture:
- its own lights: screens, neon, lamps and lit windows, found by how bright and coloured they are (own, white),
  or boxes given by hand (box). The engine lets these shine in the picture's own colours.
- the panes of its dark windows (win: a box round each window, as shares of the picture: left, top, right, bottom;
  each side is moved to the strongest edge near it, and the frames in it stay dark). The engine lights some of them,
  others in each building: by cells (cells, off: so many across and down, the first one's corner as a share of the
  picture). A window has to lie in one cell; this script says so if not.
--sheet writes a picture of each front at night beside its glow and its boxes, to look at.
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'renderer')
OUT = os.path.join(ROOT, 'tiles', 'fronts')
N = 1024
SMALL = 256
SET = ('cyber_fronts', 'Cyber fronts')  # (an id and a label are permanent once released: maps point at them)
PLAIN = 5  # (the front shown where the walls are not a Building's: a plain wall, a cliff)

# squares: how many squares the picture spans (a storey is about two). gamma, gain: the dark ones lifted, the bright
# one held back, so that no building is a black or a white block beside the others. dark: how many of its own lights
# are off in a building (by cells)
FRONTS = [
    dict(n=1, squares=12, cells=(4, 4), off=(0.0, 0.0), dark=0.2, gamma=0.85, gain=1.0,
         own=(0.45, 0.35), white=0.8, close=5),
    dict(n=2, squares=6, cells=(4, 4), off=(0.0, 0.0), dark=0.2, gamma=1.0, gain=0.9,
         own=(0.5, 0.45), close=3,
         box=[(0.835, 0.45, 0.905, 0.585, 0.0, 0.8), (0.0, 0.283, 0.066, 0.32, 0.0, 0.9), (0.835, 0.283, 1.0, 0.325, 0.0, 0.9)],
         no=[(0.5, 0.0, 0.86, 0.09)]),
    dict(n=3, squares=16, cells=(8, 8), off=(0.0, 0.0), dark=0.3, gamma=0.8, gain=1.0,
         own=(0.55, 0.5), close=1),
    dict(n=4, squares=8, cells=(4, 4), off=(0.0, 0.0), dark=0.15, gamma=1.0, gain=1.08,
         own=(0.5, 0.4), white=0.8, close=5),
    dict(n=5, squares=6, cells=(3, 4), off=(0.02, 0.19), dark=0.0, gamma=1.0, gain=1.08,
         win=[(0.09, 0.245, 0.125, 0.36), (0.42, 0.24, 0.617, 0.405), (0.755, 0.24, 0.94, 0.40),
              (0.09, 0.483, 0.125, 0.583), (0.2375, 0.48, 0.275, 0.595), (0.425, 0.5, 0.4625, 0.59), (0.755, 0.5, 0.795, 0.63),
              (0.09, 0.74, 0.125, 0.84), (0.2375, 0.74, 0.275, 0.84), (0.42, 0.737, 0.617, 0.905), (0.755, 0.745, 0.79, 0.86),
              (0.09, 0.0, 0.125, 0.085), (0.142, 0.0, 0.222, 0.1), (0.2375, 0.0, 0.275, 0.08), (0.425, 0.0, 0.46, 0.09), (0.755, 0.0, 0.795, 0.11)]),
    dict(n=6, squares=6, cells=(4, 4), off=(0.218, 0.19), dark=0.0, gamma=1.0, gain=1.08,
         win=[(0.104, 0.0, 0.13, 0.133), (0.523, 0.0, 0.56, 0.133), (0.5875, 0.017, 0.625, 0.133), (0.8125, 0.017, 0.8375, 0.133), (0.867, 0.017, 0.896, 0.133), (0.917, 0.017, 0.954, 0.133),
              (0.104, 0.29, 0.13, 0.385), (0.8125, 0.233, 0.8375, 0.37), (0.867, 0.233, 0.896, 0.37), (0.917, 0.233, 0.954, 0.37),
              (0.104, 0.49, 0.13, 0.63), (0.229, 0.5, 0.267, 0.64), (0.292, 0.483, 0.329, 0.6375), (0.523, 0.5, 0.56, 0.633), (0.5875, 0.517, 0.625, 0.6375), (0.8125, 0.517, 0.8375, 0.633), (0.867, 0.517, 0.896, 0.633), (0.917, 0.517, 0.954, 0.633),
              (0.104, 0.758, 0.13, 0.875), (0.229, 0.7375, 0.267, 0.875), (0.292, 0.7375, 0.329, 0.875), (0.523, 0.7625, 0.625, 0.875), (0.8125, 0.75, 0.8375, 0.875), (0.867, 0.75, 0.896, 0.875), (0.917, 0.75, 0.954, 0.875)],
         box=[(0.523, 0.27, 0.625, 0.39, 0.0, 0.5), (0.104, 0.233, 0.222, 0.283, 0.55, 0.9), (0.686, 0.233, 0.8, 0.283, 0.55, 0.9)]),
]


def data():
    """The set as tile-data.js lists it (make_tiles.py)."""
    plain = next(f for f in FRONTS if f['n'] == PLAIN)
    return {'id': SET[0], 'label': SET[1], 'kind': 'fronts', 'squares': plain['squares'], 'file': f'fronts/{PLAIN}.webp', 'small': 'fronts/small.webp',
            'fronts': [{'file': f"fronts/{f['n']}.webp", 'glow': f"fronts/{f['n']}-glow.webp", 'squares': f['squares'], 'cells': list(f['cells']), 'off': list(f['off']), 'dark': f['dark']} for f in FRONTS]}


def glow_of(rgb, rec, say):
    import numpy as np
    from PIL import Image, ImageFilter

    def img(a): return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    def arr(im): return np.asarray(im, dtype=np.float32) / 255
    def sstep(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
    def wrap(fn, a):  # (the picture repeats: filtered with its own copies around it)
        p = N // 8; return arr(fn(img(np.pad(a, p, mode='wrap'))))[p:-p, p:-p]
    def close(a, k): return a if k < 3 else wrap(lambda im: im.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k)), a)
    def box(b): return slice(int(b[1] * N), int(round(b[3] * N))), slice(int(b[0] * N), int(round(b[2] * N)))

    mx = rgb.max(axis=2); mn = rgb.min(axis=2); sat = (mx - mn) / np.maximum(mx, 1e-3)
    g = np.zeros((N, N), np.float32)
    if 'own' in rec:  # bright and coloured, or nearly white
        v0, s0 = rec['own']
        o = sstep(v0, v0 + 0.18, mx) * sstep(s0, s0 + 0.2, sat)
        if 'white' in rec: o = np.maximum(o, sstep(rec['white'], min(1.0, rec['white'] + 0.08), mn))
        o = wrap(lambda im: im.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3)), o)  # (single dots: gone)
        g = np.maximum(g, close(o, rec.get('close', 1)))
    for b in rec.get('box', []):
        s = box(b); g[s] = np.maximum(g[s], (sstep(b[4], b[4] + 0.1, mx[s]) if b[4] > 0 else 1.0) * b[5])
    for b in rec.get('no', []): g[box(b)] = 0
    boxes = []
    if 'win' in rec:
        lum = arr(img(rgb @ np.array([0.3, 0.59, 0.11], dtype=np.float32)).filter(ImageFilter.GaussianBlur(1.0)))
        cw, ch = rec['cells']; ox, oy = rec['off']; R = 9
        panes = np.zeros((N, N), np.float32)
        for b in rec['win']:
            x0, y0, x1, y1 = [int(round(v * N)) for v in b]
            # each side to the strongest edge near it (up to R dots), looked at along the middle of that side
            ya, yb = y0 + (y1 - y0) // 5, y1 - (y1 - y0) // 5; xa, xb = x0 + (x1 - x0) // 5, x1 - (x1 - x0) // 5
            def vert(x): return max(range(max(x - R, 1), min(x + R, N - 2) + 1), key=lambda q: abs(lum[ya:yb, q + 1] - lum[ya:yb, q - 1]).mean() - 0.002 * abs(q - x))
            def horz(y): return max(range(max(y - R, 1), min(y + R, N - 2) + 1), key=lambda q: abs(lum[q + 1, xa:xb] - lum[q - 1, xa:xb]).mean() - 0.002 * abs(q - y))
            x0, x1 = (vert(x0) if x0 > 2 else 0), (vert(x1) if x1 < N - 2 else N)
            y0, y1 = (horz(y0) if y0 > 2 else 0), (horz(y1) if y1 < N - 2 else N)
            inner = lum[y0:y1, x0:x1]
            panes[y0:y1, x0:x1] = np.maximum(panes[y0:y1, x0:x1], sstep(0.5, 0.7, inner / max(float(np.median(inner)), 0.02)))
            fx = ((np.array([x0, x1 - 1]) + 0.5) / N - ox) * cw; fy = ((np.array([y0, y1 - 1]) + 0.5) / N - oy) * ch
            if np.floor(fx[0]) != np.floor(fx[1]) or np.floor(fy[0]) != np.floor(fy[1]):
                say(f"  front {rec['n']}: the window at {b[0]}, {b[1]} lies in two cells (across {fx[0]:.2f} to {fx[1]:.2f}, down {fy[0]:.2f} to {fy[1]:.2f})")
            boxes.append((x0, y0, x1, y1))
        g = np.maximum(g, panes * rec.get('pane', 0.9))
    rec['_boxes'] = boxes
    return np.clip(wrap(lambda im: im.filter(ImageFilter.GaussianBlur(1.0)), g), 0, 1)


def main():
    import numpy as np
    from PIL import Image, ImageDraw
    Image.MAX_IMAGE_PIXELS = None
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    sheet = sys.argv[sys.argv.index('--sheet') + 1] if '--sheet' in sys.argv else None
    if sheet: args = [a for a in args if a != sheet]
    if not args: print(__doc__); return
    os.makedirs(OUT, exist_ok=True)
    total = 0; thumbs = []
    for rec in FRONTS:
        n = rec['n']
        im = Image.open(os.path.join(args[0], f'f{n}.png')).convert('RGB').resize((N, N), Image.LANCZOS)
        rgb = np.asarray(im, dtype=np.float32) / 255
        g = glow_of(rgb, rec, print)  # (from the picture as it came: the lift below is no light)
        out = np.clip(np.power(rgb, rec['gamma']) * rec['gain'], 0, 1)
        pic = Image.fromarray((out * 255 + 0.5).astype(np.uint8))
        pic.save(os.path.join(OUT, f'{n}.webp'), 'WEBP', quality=86, method=6)
        Image.fromarray((g * 255 + 0.5).astype(np.uint8)).convert('RGB').save(os.path.join(OUT, f'{n}-glow.webp'), 'WEBP', lossless=True, method=6)
        total += os.path.getsize(os.path.join(OUT, f'{n}.webp')) + os.path.getsize(os.path.join(OUT, f'{n}-glow.webp'))
        thumbs.append(pic)
        print(f"front {n}: {out.mean():.2f} bright (was {rgb.mean():.2f}), {g.mean() * 100:.1f} % of it glows")
        if sheet:
            lum = out @ np.array([0.3, 0.59, 0.11], dtype=np.float32); own = np.clip((out.max(axis=2) - 0.22) / 0.28, 0, 1)[..., None]
            cw, ch = rec['cells']; yy, xx = np.mgrid[0:N, 0:N] / N
            cell = np.floor((xx - rec['off'][0]) * cw) * 7.0 + np.floor((yy - rec['off'][1]) * ch) * 13.0
            lit = (np.modf(np.sin(cell * 12.9898 + n) * 43758.5453)[0] % 1.0 > 0.45).astype(np.float32)[..., None]
            emi = g[..., None] * (np.array([1.0, 0.7, 0.38], dtype=np.float32) * (0.55 + 1.0 * lum[..., None]) * lit * (1 - own) + out * 1.6 * own)
            marked = Image.fromarray((np.clip(out * 1.5 + 0.05, 0, 1) * 255).astype(np.uint8)); dr = ImageDraw.Draw(marked)
            for bx in rec['_boxes']: dr.rectangle((bx[0], bx[1], bx[2] - 1, bx[3] - 1), outline=(255, 255, 0))
            for k in range(cw): dr.line(((rec['off'][0] + k / cw) % 1 * N, 0, (rec['off'][0] + k / cw) % 1 * N, N), fill=(255, 0, 255))
            for k in range(ch): dr.line((0, (rec['off'][1] + k / ch) % 1 * N, N, (rec['off'][1] + k / ch) % 1 * N), fill=(255, 0, 255))
            both = np.concatenate([np.clip(out * 0.16 + emi, 0, 1), np.repeat(g[..., None], 3, axis=2), np.asarray(marked, dtype=np.float32) / 255], axis=1)
            Image.fromarray((both * 255).astype(np.uint8)).save(os.path.join(sheet, f'front{n}.jpg'), quality=88)
    # the picker's picture: a strip of each, side by side
    sm = Image.new('RGB', (SMALL, SMALL))
    for i, pic in enumerate(thumbs):
        c, r = i % 3, i // 3; x0, x1 = round(c * SMALL / 3), round((c + 1) * SMALL / 3)
        part = pic.resize((SMALL, SMALL), Image.LANCZOS).crop((SMALL // 3, r * SMALL // 2, SMALL // 3 + (x1 - x0), (r + 1) * SMALL // 2))
        sm.paste(part, (x0, r * SMALL // 2))
    sm.save(os.path.join(OUT, 'small.webp'), 'WEBP', quality=84, method=6)
    total += os.path.getsize(os.path.join(OUT, 'small.webp'))
    print(f'{len(FRONTS)} fronts, {total // 1024} KB. Now: python scripts/make_tiles.py (the list in tile-data.js)')


if __name__ == '__main__':
    main()
