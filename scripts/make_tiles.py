#!/usr/bin/env python3
"""Oldschool maps (Beta 3.22): the tiles that come with the app.

  python3 scripts/make_tiles.py <folder with the source pictures>

The source pictures are seamless squares (Glinn's Midjourney tiles), named <id>.png. This writes
- src/renderer/tiles/<id>.webp        the tile, 2048 px (its full size: the sharp tiles of Beta 3.25)
- src/renderer/tiles/<id>-small.webp  256 px, for the library and the Draw panel
- src/renderer/tile-data.js           the list below as a script (the windows cannot read files)

kind 'floor': a floor tile (Library → Tiles, the Draw panel's Floor). kind 'material': what walls, rock and cliffs are
made of. squares: how many squares the picture spans (its blocks are usually one square each). An id and a label are
permanent once released: maps point at them. A label that must change goes into NAMES with the one before.

off (Beta 3.24): where the joints between the blocks lie, as a fraction of a square from the picture's left and top
edge, measured here (the dark joints, folded over one square); the tile is shifted by it so its joints are the grid.
The GM can still adjust any tile (right-click a floor in the Draw panel → Adjust grid).
"""
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'renderer')
OUT = os.path.join(ROOT, 'tiles')
TILES = [
    # floors
    ('old_cobblestone', 'Old cobblestone', 'floor', 10),
    ('dark_cobblestone', 'Dark cobblestone', 'floor', 6),
    ('slate', 'Slate', 'floor', 6),
    ('wet_dark_tiles', 'Wet dark tiles', 'floor', 5),  # (5 Dec 2026: Glinn's futuristic set)
    ('black_glossy_tiles', 'Black glossy tiles', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('rubber_tiles', 'Rubber tiles', 'floor', 10),  # (5 Dec 2026: Glinn's futuristic set)
    ('dark_mosaic', 'Dark mosaic', 'floor', 10),  # (5 Dec 2026: Glinn's futuristic set)
    ('mossy_court', 'Mossy court', 'floor', 10),
    ('mossy_green_tiles', 'Mossy green tiles', 'floor', 8),  # (5 Dec 2026: Glinn's futuristic set)
    ('wet_green_tiles', 'Wet green tiles', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('olive_tiles', 'Olive tiles', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('wood_parquet', 'Wood parquet', 'floor', 8),
    ('oak_parquet', 'Oak parquet', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('desert_sand', 'Desert sand', 'floor', 10),  # (Beta 3.25: Glinn's new picture)
    ('desert_stone', 'Desert stone', 'floor', 6),
    ('ice', 'Ice', 'floor', 6),
    ('teal_stone', 'Teal stone', 'floor', 8),
    ('glowing_blue', 'Glowing blue', 'floor', 12),
    ('neon_pads', 'Neon pads', 'floor', 5),  # (5 Dec 2026: Glinn's futuristic set)
    ('light_grid', 'Light grid', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('lit_checkerboard', 'Lit checkerboard', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('prism_glass', 'Prism glass', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('neon_lit_slabs', 'Neon-lit slabs', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('circuit_floor', 'Circuit floor', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('circuit_tiles', 'Circuit tiles', 'floor', 12),  # (5 Dec 2026: Glinn's futuristic set)
    ('glowing_steel_deck', 'Glowing steel deck', 'floor', 10),  # (5 Dec 2026: Glinn's futuristic set)
    ('dark_teal_embers', 'Dark teal embers', 'floor', 10),
    ('lava_runes', 'Lava runes', 'floor', 8),
    # (Beta 3.30: Glinn's next set, to become a pack later)
    ('sandstone_tiles', 'Sandstone tiles', 'floor', 6),
    ('white_stone', 'White snow', 'floor', 4),  # (26 Dec 2026, Glinn: "It should be snow"; NAMES)
    ('grey_ceramic_tiles', 'Grey ceramic tiles', 'floor', 8),  # (5 Dec 2026: Glinn's futuristic set)
    ('grey_mosaic', 'Grey mosaic', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('worn_grey_tiles', 'Worn grey tiles', 'floor', 5),  # (5 Dec 2026: Glinn's futuristic set)
    ('concrete_slabs', 'Concrete slabs', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('grooved_concrete', 'Grooved concrete', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('cracked_road', 'Cracked road', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('cracked_black_tiles', 'Cracked black tiles', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('loading_bay', 'Loading bay', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('fieldstone', 'Fieldstone', 'floor', 6),
    ('gravel_cobbles', 'Gravel cobbles', 'floor', 6),
    ('mossy_cobbles', 'Mossy cobbles', 'floor', 6),
    ('mossy_flagstones', 'Mossy flagstones', 'floor', 8),
    ('grassy_flagstones', 'Grassy flagstones', 'floor', 7),
    ('overgrown_flagstones', 'Overgrown flagstones', 'floor', 8),
    ('grass_and_dirt', 'Grass and dirt', 'floor', 4),
    ('wasteland_dirt', 'Wasteland dirt', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('dead_marsh', 'Dead marsh', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('trash_heap', 'Trash heap', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('littered_ground', 'Littered ground', 'floor', 8),  # (5 Dec 2026: Glinn's futuristic set)
    ('bone_tiles', 'Bone tiles', 'floor', 6),
    ('checkerboard', 'Checkerboard', 'floor', 8),
    ('steel_checkerboard', 'Steel checkerboard', 'floor', 8),  # (5 Dec 2026: Glinn's futuristic set)
    ('dark_marble', 'Dark marble', 'floor', 6),
    ('white_marble', 'White marble', 'floor', 4),
    ('polished_marble', 'Polished marble', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('teal_glass', 'Teal glass', 'floor', 6),
    ('wood_panels', 'Wood panels', 'floor', 4),
    ('lit_walnut_tiles', 'Lit walnut tiles', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('lit_walnut_panels', 'Lit walnut panels', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('parquet_panels', 'Parquet panels', 'floor', 3),
    ('carpet_tiles', 'Carpet tiles', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('patterned_carpet', 'Patterned carpet', 'floor', 3),  # (5 Dec 2026: Glinn's futuristic set)
    ('iron_plates', 'Iron plates', 'floor', 4),
    ('riveted_plates', 'Riveted plates', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('diamond_plate', 'Diamond plate', 'floor', 10),  # (5 Dec 2026: Glinn's futuristic set)
    ('bolted_panels', 'Bolted panels', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('hex_steel', 'Hex steel', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('hull_panels', 'Hull panels', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('tech_panels', 'Tech panels', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('hazard_deck', 'Hazard deck', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('painted_steel_deck', 'Painted steel deck', 'floor', 4),  # (5 Dec 2026: Glinn's futuristic set)
    ('weathered_slabs', 'Weathered slabs', 'floor', 10),  # (5 Dec 2026: Glinn's futuristic set)
    ('worn_beige_slabs', 'Worn beige slabs', 'floor', 10),  # (5 Dec 2026: Glinn's futuristic set)
    ('radiation_bay', 'Radiation bay', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('rusted_plates', 'Rusted plates', 'floor', 4),
    ('scrap_plates', 'Scrap plates', 'floor', 10),
    ('scrapyard_deck', 'Scrapyard deck', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('cable_wreckage', 'Cable wreckage', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('cable_nest', 'Cable nest', 'floor', 6),  # (5 Dec 2026: Glinn's futuristic set)
    ('meadow', 'Meadow', 'floor', 4),
    ('sandy_floor', 'Sandy floor', 'floor', 4),
    ('snowfield', 'Snowfield', 'floor', 4),
    ('snow_blocks', 'Snow blocks', 'floor', 4),
    ('frosted_tiles', 'Frosted tiles', 'floor', 4),
    ('ice_blocks', 'Ice blocks', 'floor', 6),
    ('clear_water', 'Clear water', 'floor', 6),
    ('blue_pool', 'Blue pool', 'floor', 6),
    ('lagoon', 'Lagoon', 'floor', 8),
    ('deep_sea', 'Deep sea', 'floor', 8),
    ('lava_field', 'Lava field', 'floor', 6),
    ('lava_veins', 'Lava veins', 'floor', 4),
    ('burning_blocks', 'Burning blocks', 'floor', 4),
    ('bloody_black_stone', 'Bloody black stone', 'floor', 8),
    ('bloody_slate', 'Bloody slate', 'floor', 8),
    ('bloody_grey_stone', 'Bloody grey stone', 'floor', 6),
    ('bloody_checkerboard', 'Bloody checkerboard', 'floor', 8),
    ('bloody_planks', 'Bloody planks', 'floor', 8),
    # (Beta 3.42: Glinn's set for the living tiles: beds for water without painted waves, lava, glow, ice, grass, sand,
    # all in flat light. Until the living layer is built they are still tiles like the others)
    ('river_pebbles', 'River pebbles', 'floor', 8),
    ('river_stones', 'River stones', 'floor', 5),
    ('sandy_shallows', 'Sandy shallows', 'floor', 8),
    ('deep_water', 'Deep water', 'floor', 8),
    ('bath_mosaic', 'Bath mosaic', 'floor', 4),
    ('bog', 'Bog', 'floor', 6),
    ('lava_flow', 'Lava flow', 'floor', 6),
    ('lava_crust', 'Lava crust', 'floor', 6),
    ('rune_floor', 'Rune floor', 'floor', 4),
    ('glowing_cave', 'Glowing cave', 'floor', 6),
    ('frozen_lake', 'Frozen lake', 'floor', 6),
    ('tall_grass', 'Tall grass', 'floor', 5),
    ('dune_sand', 'Dune sand', 'floor', 8),
    # what walls, rock and cliffs are made of
    ('stone_wall', 'Stone', 'material', 4),
    ('dark_stone_wall', 'Dark stone', 'material', 5),
    ('hedge', 'Hedge', 'material', 5),
    ('rock', 'Rock', 'material', 6),
    ('cliff', 'Mossy rock', 'material', 8),
]
# Wall kits (Beta 3.36: Stone and Dark stone; 25 Nov 2026: fifteen more). tiles/walls/<id>/ holds the pieces run, cap,
# jamb, end and sill (notes/wall-details-and-kits.md). kind 'wallkit': a wall material that is only its kit. It has no
# square picture and takes none of the light step's five material places: where no piece lies, a bond of its run is
# laid. gain: how much darker it is painted than it was rendered (FLUX lights the pieces brighter than the floors'
# photos; the two stone kits were darkened in their files, these are darkened when they are painted, so the number can
# still be tuned). Matched so that a kit is about 8 % brighter than the floor it was made after, as Stone is.
WALL_KITS = [
    ('fieldstone_wall', 'Fieldstone', 0.79),
    ('brick_wall', 'Brick', 0.75),
    ('sandstone_wall', 'Sandstone', 0.74),
    ('marble_wall', 'Marble', 0.88),
    ('mossy_ruin_wall', 'Mossy ruin', 0.69),
    ('rune_wall', 'Rune stone', 0.71),
    ('dwarven_wall', 'Dwarven', 1.0),
    ('obsidian_wall', 'Obsidian', 0.93),
    ('wood_wall', 'Wood', 0.84),
    ('timber_frame_wall', 'Timber frame', 0.85),
    ('palisade_wall', 'Palisade', 1.0),
    ('grimy_metal_wall', 'Iron', 1.0),
    ('ice_wall', 'Ice', 1.0),
    ('crystal_wall', 'Crystal', 0.72),
    ('bone_wall', 'Bone', 0.76),
    # (5 Dec 2026: twelve sci-fi kits, notes/wall-kits-scifi-2026-12-05.md; darkened where far brighter than the iron
    # and scrap floors, the rest as rendered)
    ('bulkhead_wall', 'Steel bulkhead', 0.8),
    ('concrete_wall', 'Concrete', 0.85),
    ('lab_panel_wall', 'Lab panel', 1.0),
    ('tech_panel_wall', 'Tech panel', 1.0),
    ('scrap_metal_wall', 'Scrap metal', 0.7),
    ('corrugated_wall', 'Corrugated sheet', 0.65),
    ('chrome_wall', 'Brushed chrome', 0.9),
    ('frosted_glass_wall', 'Frosted glass', 1.0),
    ('carbon_wall', 'Carbon fibre', 1.0),
    ('neon_panel_wall', 'Neon panel', 1.0),
    ('chainlink_wall', 'Chain-link fence', 1.0),
    ('razorwire_wall', 'Razor-wire fence', 1.0),
    ('spiked_palisade_wall', 'Spiked palisade', 1.0),
]
# (5 Dec 2026) the fences: drawn by scripts/make_fences.py, not rendered; their pieces are see-through (RGBA), the floor
# shows between the posts. Marked `fence` in tile-data.js: oldschool.js makes no wall where a piece shows nothing.
FENCES = {'chainlink_wall', 'razorwire_wall', 'palisade_wall', 'spiked_palisade_wall'}
# (Beta 3.43: no tile moves by itself any more; water, lava, grass and glow are drawn over any floor as effects)
# (4.1) Floors of hexes, and the square floor each one stands for: a drawn map that changes between squares and hexes
# swaps them. Every floor with blocks has one (hex_<id>), but for those in NO_HEX. The picture: 7 hexes across with a
# point at the top, 8 rows (or 5 and 6: HEX_ACROSS), a hex's middle in its corner; it is laid 7 squares wide and 8 rows high (oldschool.js,
# HEX_HIGH), for hex columns turned a quarter. HEX_MORE: a second one for the same floor (the first is the one swapped to).
NO_HEX = {'wasteland_dirt', 'dead_marsh', 'trash_heap', 'littered_ground', 'clear_water', 'blue_pool', 'lagoon', 'deep_sea', 'deep_water', 'river_pebbles', 'river_stones', 'sandy_shallows',
          'bog', 'lava_flow', 'lava_crust', 'glowing_cave', 'frozen_lake', 'tall_grass', 'dune_sand', 'hex_steel', 'hull_panels'}
HEX_MORE = [('hex_patterned_carpet_torn', 'Torn carpet hexes', 'patterned_carpet'), ('hex_riveted_plates_plain', 'Plain riveted plate hexes', 'riveted_plates')]


# a tile renamed after a release: maps go on pointing at the label it had
NAMES = {'white_stone': 'White stone', 'hex_white_stone': 'White stone hexes'}


def hex_label(label):
    """Slate -> Slate hexes, Wood panels -> Wood panel hexes. Permanent once released, as every label."""
    return (label[:-1] if label.endswith('s') and not label.endswith('ss') else label) + ' hexes'


# how many hexes a picture has across, where it is not 7 (5 across: 6 rows); and the pictures made anew since maps were
# drawn with them: a new number paints those maps again (oldschool.js, tileKeys)
HEX_ACROSS = {'hex_grassy_flagstones': 5, 'hex_overgrown_flagstones': 5}
HEX_V = {t: 2 for t in ('hex_mossy_cobbles', 'hex_grassy_flagstones', 'hex_grass_and_dirt', 'hex_mossy_flagstones', 'hex_overgrown_flagstones', 'hex_sandy_floor', 'hex_old_cobblestone', 'hex_cracked_black_tiles', 'hex_wood_panels')}
HEXES = {f'hex_{t}': t for t, _, k, _ in TILES if k == 'floor' and t not in NO_HEX}
HEXES.update({t: of for t, _, of in HEX_MORE})
_at = next(i for i, t in enumerate(TILES) if t[2] == 'material')
TILES[_at:_at] = [(f'hex_{t}', hex_label(l), 'floor', HEX_ACROSS.get(f'hex_{t}', 7)) for t, l, k, _ in TILES if k == 'floor' and t not in NO_HEX] + [(t, l, 'floor', 7) for t, l, _ in HEX_MORE]
# (4.1) floors without square blocks: on a map of hexes the Draw panel offers them after the hex floors
PLAIN = {'meadow', 'tall_grass', 'bog', 'dead_marsh', 'wasteland_dirt', 'sandy_floor', 'dune_sand', 'sandy_shallows', 'river_pebbles', 'river_stones', 'clear_water', 'blue_pool', 'lagoon', 'deep_sea', 'deep_water',
         'frozen_lake', 'glowing_cave', 'lava_field', 'lava_flow', 'lava_crust', 'trash_heap', 'littered_ground', 'cable_wreckage', 'cable_nest'}
BIG = 2048  # (Beta 3.25: their full size; the sharp tiles show up to 200 dots a square)
SMALL = 256


def joints(path, n):
    import numpy as np  # (only needed when a tile's picture is new: the others keep the joints they have)
    """Where the joints lie across and down, as a fraction of a square (0..1), for a tile of n squares."""
    im = Image.open(path).convert('L')
    N = im.size[0]
    a = np.asarray(im, dtype=np.float32) / 255
    blur = np.asarray(im.filter(ImageFilter.GaussianBlur(N / 80)), dtype=np.float32) / 255
    dark = np.clip(blur - a, 0, None)  # thin dark lines: the joints
    out = []
    for axis in (0, 1):
        prof = dark.mean(axis=axis)
        P = N / n
        bins = 256
        idx = ((np.arange(N) % P) / P * bins).astype(int) % bins
        fold = np.bincount(idx, prof, bins) / np.maximum(np.bincount(idx, None, bins), 1)
        k = np.exp(-0.5 * (np.arange(-8, 9) / 3.0) ** 2); k /= k.sum()  # smooth (circular)
        fold = np.real(np.fft.ifft(np.fft.fft(fold) * np.fft.fft(np.roll(np.pad(k, (0, bins - k.size)), -8))))
        i = int(fold.argmax())
        y0, y1, y2 = fold[i - 1], fold[i], fold[(i + 1) % bins]
        d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) if (y0 - 2 * y1 + y2) != 0 else 0  # (between bins)
        out.append(round(((i + 0.5 + d) / bins) % 1, 3))
    return out


def pack(job):
    """One source picture as the tile and its small one."""
    src, big, small = job
    im = Image.open(src).convert('RGB')
    im.resize((BIG, BIG), Image.LANCZOS).save(big, 'WEBP', quality=82, method=6)
    im.resize((SMALL, SMALL), Image.LANCZOS).save(small, 'WEBP', quality=80, method=6)


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else None
    os.makedirs(OUT, exist_ok=True)
    total = 0
    # (the joints measured before are kept: only a tile whose picture is given, or a new one, is measured)
    was = {}
    try:
        txt = open(os.path.join(ROOT, 'tile-data.js'), encoding='utf-8').read()
        was = {t['id']: t for t in json.loads(txt[txt.index('const TILE_DATA = ') + 18:txt.index(';\nif (typeof module')])['tiles']}
    except (OSError, ValueError):
        pass
    jobs = {}  # (only those whose picture is given are made again)
    for tid, *_ in TILES:
        if src and os.path.exists(os.path.join(src, f'{tid}.png')):
            jobs[tid] = (os.path.join(src, f'{tid}.png'), os.path.join(OUT, f'{tid}.webp'), os.path.join(OUT, f'{tid}-small.webp'))
    fresh = set(jobs)
    if jobs:
        with ProcessPoolExecutor(max(1, min(8, (os.cpu_count() or 2) // 2))) as pool:
            list(pool.map(pack, jobs.values()))
    for tid, *_ in TILES:
        total += os.path.getsize(os.path.join(OUT, f'{tid}.webp')) + os.path.getsize(os.path.join(OUT, f'{tid}-small.webp'))
    data = {'tiles': [{'id': t, 'label': l, **({'name': NAMES[t]} if t in NAMES else {}), 'kind': k, 'squares': s, 'off': [0, 0] if t in HEXES else was[t]['off'] if t in was and t not in fresh and was[t].get('squares') == s else joints(os.path.join(OUT, f'{t}.webp'), s), 'file': f'{t}.webp', 'small': f'{t}-small.webp', **({'hex': HEXES[t]} if t in HEXES else {}), **({'v': HEX_V[t]} if t in HEX_V else {}), **({'plain': True} if t in PLAIN else {})} for t, l, k, s in TILES]}
    # the wall kits: a small picture for the Draw panel, cut from the run (one stone and its joints), as dark as painted
    for kid, label, gain in WALL_KITS:
        run = Image.open(os.path.join(OUT, 'walls', kid, 'run.webp')).convert('RGBA')
        sm = run.crop((512, 0, 768, 256))
        if kid in FENCES: bg = Image.new('RGBA', sm.size, (88, 88, 88, 255)); bg.alpha_composite(sm); sm = bg  # (a fence on grey ground)
        sm = sm.convert('RGB').point(lambda v: int(v * gain + 0.5))
        small = os.path.join(OUT, 'walls', kid, 'small.webp')
        sm.save(small, 'WEBP', quality=80, method=6)
        total += sum(os.path.getsize(os.path.join(OUT, 'walls', kid, f)) for f in os.listdir(os.path.join(OUT, 'walls', kid)))
        data['tiles'].append({'id': kid, 'label': label, 'kind': 'wallkit', 'gain': gain, 'small': f'walls/{kid}/small.webp', **({'fence': True} if kid in FENCES else {})})
    # (11 Dec 2026) the fronts: pictures of a building's whole front, a set of them as one thing a Drop's or a Rise's
    # walls are made of (kind 'fronts': no tile, no wall kit). Their pictures and the list: scripts/make_fronts.py
    import make_fronts
    data['tiles'].append(make_fronts.data())
    total += sum(os.path.getsize(os.path.join(OUT, 'fronts', f)) for f in os.listdir(os.path.join(OUT, 'fronts')))
    js = ('// Oldschool maps (Beta 3.22): the tiles that come with the app. Made by scripts/make_tiles.py: do not edit by hand.\n'
          "'use strict';\nconst TILE_DATA = " + json.dumps(data, separators=(',', ':')) + ';\n'
          "if (typeof module !== 'undefined' && module.exports) module.exports = TILE_DATA;\n")
    open(os.path.join(ROOT, 'tile-data.js'), 'w').write(js)
    print(f'{len(TILES)} tiles, {len(WALL_KITS)} wall kits, {len(make_fronts.FRONTS)} fronts, {total // 1024} KB')


if __name__ == '__main__':
    main()
