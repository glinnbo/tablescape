#!/usr/bin/env python3
"""4.0: the second demo campaign, "Demo: the milk alley" (Cyberpunk RED), and the flying map in the first one.

Reads Glinn's own maps from the library (never writes there) and makes
  demo/Demo Cyberpunk.tablescape   the alley and the towers, with all their effects, two characters
  demo/Demo.tablescape             gets the map "Flying" (a ship over the land) at the end of its first chapter;
                                   run again, it is put in anew, the rest of the package stays byte for byte
What is taken out: every place on this PC, the maker's names, a fade that was under way, the alley's rain recording (it
is from a sound library, not ours to give away). Pictures at most 4K, JPEG or WebP.
Usage: python scripts/make_demo_extras.py [library folder]
"""
import io
import json
import os
import sys
import time
import zipfile
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/OneDrive/Dokumente/Tablescape Library')
CAST = os.path.join(HERE, 'notes', 'mockups', 'trailer', 'frozen', 'pics', 'cast')
ALLEY = 'Campaigns/Feverdream/maps/mmxzync1b77y7.json'
TOWERS = 'Campaigns/Demo Map/maps/mmxt7tqisnmc4.json'
FLYING = 'Campaigns/Demo Map/maps/mmxt8m82h16epl.json'
NOW = int(time.time() * 1000)


def pic(src, side):
    """a file of the library (or a full path) as JPEG, or as WebP with its transparency: (bytes, ending, w, h)"""
    im = Image.open(os.path.join(LIB, src))
    im.load()
    alpha = im.mode == 'RGBA' and im.getchannel('A').getextrema()[0] < 255
    im = im.convert('RGBA' if alpha else 'RGB')
    k = min(1, side / max(im.size))
    if k < 1:
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    clean = Image.new(im.mode, im.size)  # (nothing of the picture's own notes comes along: the maker's name)
    clean.paste(im)
    out = io.BytesIO()
    if alpha:
        clean.save(out, 'WEBP', quality=90, method=6)
    else:
        clean.save(out, 'JPEG', quality=90, optimize=True, progressive=True)
    return out.getvalue(), '.webp' if alpha else '.jpg', im.width, im.height


def refs(o, fn):
    if isinstance(o, list):
        for x in o:
            refs(x, fn)
    elif isinstance(o, dict):
        if isinstance(o.get('rel'), str) or isinstance(o.get('path'), str):
            fn(o)
        for v in o.values():
            refs(v, fn)


def load(rel, name, lib, files, bg):
    """a map of the library as it goes into a package. files: its reference -> (new reference without ending, side) or a
    reference that is there already; bg: the new reference of its picture"""
    with open(os.path.join(LIB, rel), encoding='utf8') as f:
        m = json.load(f)
    m['name'] = name
    m['layers'] = [l for l in m['layers'] if l['role'] != 'audio']
    m['light'].pop('from', None)
    m['light']['seen'] = []
    m['fog']['ops'] = []
    m['snaps'] = []
    m.pop('snapAt', None)
    b, end, w, h = pic(m['bg']['rel'], 3840)
    lib[bg + end] = b
    m['bg'].update(rel=bg + end, name=bg.rpartition('/')[2], scale=m['bg']['scale'] * m['bg']['nw'] / w, nw=w, nh=h)

    def fix(o):
        o.pop('path', None)
        o.pop('url', None)
        t = files.get(o['rel'])
        if isinstance(t, tuple):
            b, end, _, _ = pic(o['rel'], t[1])
            o['rel'], o['name'] = t[0] + end, t[0].rpartition('/')[2]
            lib[o['rel']] = b
        elif t:
            o['rel'] = t
        elif o is not m['bg'] and not o['rel'].startswith('Tokens/Cyberpunk drones/'):
            raise SystemExit(f'{name}: {o["rel"]} has no place in the package')
    refs(m, fix)
    return m


def write(dst, info, camp, maps, lib, extras=()):
    info.update(maps=len(maps), files=len(lib), bytes=sum(len(b) for b in lib.values()) + sum(len(b) for _, b in extras))

    def put(z, n, b, deflate):
        z.writestr(zipfile.ZipInfo(n, date_time=(2026, 12, 23, 0, 0, 0)), b, zipfile.ZIP_DEFLATED if deflate else zipfile.ZIP_STORED)
    js = lambda o: json.dumps(o, indent=1).encode('utf8')
    texts = [js(info), js(camp), *(js(m) if isinstance(m, dict) else m for m in maps.values())]
    for t in texts:
        for bad in (b'Users', b'glinnbo', os.path.basename(os.path.expanduser('~')).encode(), b'"path"'):  # (his name on GitHub, the user of this PC, a place on it)
            if bad in t:
                raise SystemExit(f'{dst}: "{bad.decode()}" is still in it')
    with zipfile.ZipFile(dst + '.new', 'w') as z:
        put(z, 'tablescape.json', texts[0], True)
        put(z, 'campaign/campaign.json', texts[1], True)
        for (i, _), t in zip(sorted(maps.items()), [x for _, x in sorted(zip(maps, texts[2:]))]):
            put(z, f'campaign/maps/{i}.json', t, True)
        for n, b in extras:
            put(z, n, b, True)
        for rel, b in sorted(lib.items()):
            put(z, f'library/{rel}', b, False)
    os.replace(dst + '.new', dst)
    print(f'{dst}: {len(maps)} maps, {len(lib)} files, {os.path.getsize(dst) // 1024} KB')


def cyberpunk():
    lib = {}
    T = 'Tokens/Cyberpunk/'
    alley = load(ALLEY, 'Milk Alley', lib, {'Tokens/Corpo Bodyguard - Token.png': (T + 'Corpo Bodyguard', 512)}, 'Maps/Static/Milk Alley')
    towers = load(TOWERS, 'The Towers', lib, {
        'Tokens/Cybermaid 2 - Token.png': ('Party/Cyberbrat', 512), 'Tokens/Cybermaid 22 - Token.png': ('Party/Cybermaid', 512),
        'Tokens/Corpo Cleaner - Token.png': (T + 'Corpo Cleaner', 512), 'Tokens/Corpo Fixer - Token.png': (T + 'Corpo Fixer', 512)}, 'Maps/Static/The Towers')
    for n in ('Cyberbrat', 'Cybermaid'):
        lib[f'Portraits/{n}.webp'] = pic(os.path.join(CAST, n + '.png'), 1700)[0]
    ref = lambda rel: {'rel': rel, 'name': rel.rpartition('/')[2].rpartition('.')[0]}
    who = lambda n, **k: {'portrait': ref(f'Party/{n}.webp'), 'sprite': ref(f'Portraits/{n}.webp'), 'token': ref(f'Party/{n}.webp'), 'eye': True, **k}
    zin = zipfile.ZipFile(os.path.join(HERE, 'demo', 'Demo.tablescape'))
    hot = [h for h in json.loads(zin.read('campaign/campaign.json'))['hotbar'] if h and h.get('label') != 'Cartographer']
    camp = {
        'app': 'tablescape', 'version': 2, 'id': 'cdemocyber', 'name': 'Demo: the milk alley', 'created': NOW, 'updated': NOW,
        'chapters': [{'id': 'chdemocyber', 'name': 'Chapter 1', 'ambience': None, 'fight': None, 'maps': [alley['id'], towers['id']],
                      'ready': {'tokens': [ref('Party/Cyberbrat.webp'), ref('Party/Cybermaid.webp'), *(ref(f'{T}{n}.webp') for n in ('Corpo Bodyguard', 'Corpo Cleaner', 'Corpo Fixer'))],
                                'portraits': [ref('Portraits/Cyberbrat.webp'), ref('Portraits/Cybermaid.webp')], 'handouts': [], 'other': []}}],
        'lastMapId': alley['id'], 'cover': {'rel': alley['bg']['rel']},
        'party': ['Cyberbrat', 'Cybermaid'],
        'characters': {'Cyberbrat': who('Cyberbrat', color='#ed66ff', carry='none'), 'Cybermaid': who('Cybermaid', color='#ff4a5e', carry='flashlight')},
        'hotbar': hot,
        'table': {'rules': 'cpred', 'tableStyle': 'neon', 'looks': {'map': 'glitch', 'talk': 'style', 'init': 'style', 'round': 'style'}, 'roundBanner': True, 'seats': 'both'},
    }
    write(os.path.join(HERE, 'demo', 'Demo Cyberpunk.tablescape'), {'format': 1, 'app': 'tablescape', 'version': '4.0', 'kind': 'full', 'name': camp['name'], 'chapter': None, 'created': NOW},
          camp, {alley['id']: alley, towers['id']: towers}, lib)


def cottage():
    dst = os.path.join(HERE, 'demo', 'Demo.tablescape')
    with zipfile.ZipFile(dst) as zin:
        files = {n: zin.read(n) for n in zin.namelist()}
    camp = json.loads(files['campaign/campaign.json'])
    info = json.loads(files['tablescape.json'])
    maps = {n[14:-5]: d for n, d in files.items() if n.startswith('campaign/maps/')}
    lib = {n[8:]: d for n, d in files.items() if n.startswith('library/')}
    extras = [(n, d) for n, d in files.items() if n.startswith('campaign/') and n != 'campaign/campaign.json' and not n.startswith('campaign/maps/')]
    m = load(FLYING, 'Flying', lib, {
        'Assets/AN2/AN2-Real (2).png': ('Assets/Vehicles/Flying ship', 2200), 'Party/Big Sister Maid.png': 'Tokens/Big Sister Maid.webp',
        'Tokens/Maid Cat.png': 'Tokens/Maid Cat.webp', 'Party/Smol Maid.png': 'Party/Smol Maid.webp'}, 'Maps/Static/Highland from above')
    # it flies as soon as it is on the table; the way so far starts at nothing
    u = [m['travel']['sq'] / 6, 0]
    m['travel'].update(go=True, slide=None, base=[0, 0], p0=[0, 0], u=u, v0=u, t0=NOW, patches=[])
    m['travelStart'] = {'L': {l['id']: [l['x'], l['y']] for l in m['layers'] if l['role'] in ('token', 'asset')}, 'F': {}}
    maps[m['id']] = m
    ch = camp['chapters'][0]
    ch['maps'] = [i for i in ch['maps'] if i != m['id']] + [m['id']]
    info['created'] = NOW
    write(dst, info, camp, maps, lib, extras)


cyberpunk()
cottage()
