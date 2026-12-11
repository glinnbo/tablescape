# Cyberpunk RED security pieces, cover and drones (8 Dec 2026): the pictures made on Higgsfield (one each, transparent),
# trimmed to what they show, at most 512 px on their long side, as webp. The pieces' sizes, states and HP are in
# src/renderer/security-data.js.
#   python scripts/make_security.py <folder of the raw pngs> [out dir]
# The raw pictures are named <nn>-<id>.png; out: src/renderer/security/<id>.webp
import os, sys
from PIL import Image

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'src', 'renderer', 'security')
os.makedirs(out, exist_ok=True)
for name in sorted(os.listdir(src)):
    if not name.endswith('.png'):
        continue
    pid = name[3:-4]
    im = Image.open(os.path.join(src, name)).convert('RGBA')
    a = im.split()[-1].point(lambda v: 255 if v > 12 else 0)  # (a faint halo does not count)
    box = a.getbbox()
    if box:
        pad = 6
        box = (max(0, box[0] - pad), max(0, box[1] - pad), min(im.width, box[2] + pad), min(im.height, box[3] + pad))
        im = im.crop(box)
    im.thumbnail((512, 512), Image.LANCZOS)
    im.save(os.path.join(out, pid + '.webp'), 'WEBP', quality=88, method=6)
    print(pid, im.size)
