// Oldschool maps (Beta 3.22): a map drawn on the grid instead of a picture.
//
// What the GM drew (map.os, see mapstate.js) becomes one picture here, on the GM screen: the floors with their tiles,
// the edges (a ledge, built walls, solid rock or a cliff into darkness, or a floor fading into it), wall lines, pillars, stairs and doors, all with
// light from one side, shadows thrown by what stands higher, and darker corners. Every drawn thing has a height; the
// graphics card works out light and shadow from those heights (WebGL 2). The TV only gets the finished picture, so a
// drawn map costs no more at the table than a picture map. The same drawing gives the walls for line of sight.
//
// Steps: (1) the drawing is painted flat with Canvas 2D (floors with their tiles; what each area is: its edge, material
// and level; wall lines and pillars; stairs); (2) the graphics card finds for every dot the nearest floor and how far
// it is (jump flooding), (3) builds the heights and (4) lights them. Without WebGL 2 the picture is the flat painting.
'use strict';

const Oldschool = (() => {
  const DATA = typeof TILE_DATA === 'object' ? TILE_DATA : { tiles: [] };
  const DIR = new URL('tiles/', document.baseURI).href;
  const byId = new Map(DATA.tiles.map((t) => [t.id, t]));
  const FLOORS = DATA.tiles.filter((t) => t.kind === 'floor');
  const MATERIALS = DATA.tiles.filter((t) => t.kind === 'material');
  const EDGES = ['walls', 'rock', 'ledge', 'cliff', 'fade']; // (Beta 3.28: Fade, the floor fading into the dark. 10 Dec 2026, Glinn: Drop and Rise were edges for a day or two: Rise "not needed and unnecessarily complicated", Drop "We can remove that one too. Given we only draw with the effect": the Drop and Rise tiles (Effects → Nature) do it on a drawn map as on a picture; mapstate.js makes such a floor a ledge)
  const EDGE_CODE = { ledge: 1, walls: 2, rock: 3, cliff: 4, fade: 5 };
  // 1 Jan 2027 (Glinn: "the edge thickness for Rocks ... for walls when i draw terrain with wall edges"): how far a room's
  // walls or rock reach beyond its floor, in squares (ew, kept on the area; none: as ever). The shaders read it beside the
  // edge's code in the same red (40 a code, 3 a step of the list either way), so a thickness is one of these
  const EDGE_W = { walls: [0.25, 0.45, 1], rock: [0.5, 0.75, 1, 1.25, 1.5, 1.9, 2.3, 2.75, 3.25, 4, 5, 6] };
  const EDGE_W0 = { walls: 0.45, rock: 2.3 };
  const edgeStep = (edge, w) => { const L = EDGE_W[edge]; if (!L) return 0; const v = Number(w) > 0 ? Number(w) : EDGE_W0[edge]; return L.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(L[b] - v) ? i : b), 0) - L.indexOf(EDGE_W0[edge]); };
  const stepW = (edge, n) => { const L = EDGE_W[edge]; return L[Math.max(0, Math.min(L.length - 1, L.indexOf(EDGE_W0[edge]) + n))]; };
  const edgeW = (it) => (EDGE_W[it.edge] ? stepW(it.edge, edgeStep(it.edge, it.ew)) : 0);
  const edgeRed = (it) => EDGE_CODE[it.edge] * 40 + 3 * edgeStep(it.edge, it.ew);
  const glslList = (edge) => { const L = EDGE_W[edge]; return `float[${L.length}](${L.map((v) => v.toFixed(3)).join(', ')})[clamp(n + ${L.indexOf(EDGE_W0[edge])}, 0, ${L.length - 1})]`; };
  const EDGE_T = `float edgeT(float r, int e){ int n = int(floor((r * 255.0 - 40.0 * float(e)) / 3.0 + 0.5)); return e == 2 ? ${glslList('walls')} : e == 3 ? ${glslList('rock')} : 0.0; }
// the thickness at a floor's edge dot s, seen from p: read a dot and a half further in, where the floor is solid (on the
// soft dots of a round edge the red is a little off, and a wall had notches)
float edgeAt(sampler2D t, vec2 s, vec2 p, int e){ vec2 d = s - p; vec4 a = texelFetch(t, ivec2(s), 0); if (dot(d, d) < 0.01) return edgeT(a.r, e);
  vec4 b = texelFetch(t, clamp(ivec2(floor(s + 0.5 + normalize(d) * 1.5)), ivec2(0), textureSize(t, 0) - 1), 0);
  return edgeT(b.a > a.a && int(floor(b.r * 255.0 / 40.0 + 0.5)) == e ? b.r : a.r, e); }`;
  const ROCK_R = `// how far the rock reaches here: uneven, less so where it is thin; (15 Dec 2026, hole: on a floor with a floor below, rock is its edge, not a fill: what is not drawn is the hole)
float rockR(vec2 q, float T, float P){ float u = min(1.0, T / 2.3);
  if (hole > 0.5 && abs(T - 2.3) < 0.01) return 0.6 * P + (noise(q / 0.7) - 0.5) * 0.3 * P + (noise(q / 0.2) - 0.5) * 0.1 * P;
  return T * P + (noise(q / 0.7) - 0.5) * 0.9 * P * u + (noise(q / 0.2) - 0.5) * 0.25 * P * u; }`;
  const DEFAULT_MAT = { walls: 'stone_wall', rock: 'rock', cliff: 'cliff', ledge: 'stone_wall', fade: 'stone_wall' };
  const relOf = (t) => `Tiles/Tablescape/${t.name || t.label}.webp`; // (name: what a renamed tile was called; maps keep it)
  const builtinByRel = new Map(DATA.tiles.filter((t) => t.kind === 'floor' || t.kind === 'material').map((t) => [relOf(t), t])); // (not the wall kits: one may be named as a floor is)
  // (25 Nov 2026) wall materials that are only a kit (tiles/walls/<id>/): no square picture, none of the light step's
  // five material places. gain: how much darker than rendered they are painted (scripts/make_tiles.py)
  const WALLKITS = DATA.tiles.filter((t) => t.kind === 'wallkit');
  const KIT_ONLY = new Map(WALLKITS.map((t) => [t.id, t]));
  // (5 Dec 2026) the fences: kits whose pieces are see-through (chain-link, razor wire, the palisades: posts and a line from
  // above, the floor between them). Where such a wall lies, the kit canvas is first marked a little (FENCE_MARK) and the
  // pieces laid over it: where a piece shows nothing the mark stays, and the light step makes no wall there at all.
  const FENCE = new Set(WALLKITS.filter((t) => t.fence).map((t) => t.id)); const FENCE_MARK = 'rgba(0,0,0,0.3)';
  const PX = 80; // dots per square in the picture (the TV shows about this many per inch)
  const MAX_PX = 12e6; // dots in the picture at most (a huge map gets fewer per square)
  const MARGIN = 3; // squares around what was drawn (rock and cliffs reach out)
  // Beta 3.25: the sharp layer. The picture above (80 dots a square at most) is the base; on top of it lie tiles made
  // with as many dots a square as the TV shows (the base was stretched there, and looked blurry). A tile is made again
  // only when something near it changed (its key), so a pillar costs one or two tiles, not the whole picture.
  const SHARP_MAX = 60e6; // dots in all the sharp tiles at most (a huge map gets fewer per square)
  // squares: how far a change reaches into the picture (Beta 3.31: worked out for each thing, see reaches; it was 6.6
  // for every floor); a door: the wall line it opens
  const HALO_SOLID = 3.4;
  const REACH = 3.4; // squares: how far what is drawn shows beyond itself (a tile further away is empty)
  const VERSION = 31; // (31: 26 Nov 2026, the walls for sight know how deep the rock lies behind them (bk), so every drawn map gets them; 30: 26 Nov 2026, stairs climb in the sharp tiles as in the base; 29: 25 Nov 2026, a pillar on a wall corner covers it, and the wall kits; 28: Beta 3.46, an effect can be poured over one height (Fill), water has a colour of its own, Glow is Shimmer; 27: Beta 3.43, effects are drawn over the floors, no tile moves by itself; 26: Beta 3.42, living tiles: the picture comes with a map of where water, lava and grass lie; 25: Beta 3.40, stairs climb all the levels between their floors, floors blend at any height; 24: Beta 3.39, steps between floors of different height show on every side; 23: Beta 3.37, stairs: the lowest step blends into the floor, stronger shadows; 22: Beta 3.36.1, a soft shadow at the foot of wall lines and pillars, the walls for sight snapped; 21: Beta 3.36, the walls' details; 20: Beta 3.35, shadow length and shadows all around, thicker window stops; 19: Beta 3.34, no frames: doorways through the wall, windows in a niche; 18: Beta 3.33, door and window frames of the wall's material, on the wall band; 17: Beta 3.31, the base at half size under sharp tiles, tiles of 1000 dots; 16: Beta 3.30, each square its own soft patch of the old floor, the new floor along the joints; 15: Beta 3.29, Fade outward, squares and joints, stairs; 14: Beta 3.28, cliffs that show, Fade, joints; 13: Beta 3.27, floors mix by opacity; 12: 3.26; 11: Beta 3.25, sharp tiles, the 2D look)
  let sharpWant = 0; // dots a square for the sharp tiles (0: none); the Draw tool sets it from the TV
  // Speed 1 (WA3): the wish comes from the TV's zoom and size and used to be any whole number from 100 to 200, part of
  // every tile's key: a zoom step of under a percent, or another TV, made every tile again. Now it moves in steps of
  // about 15 %, and stays where the picture's tiles are (has) while the wish is not more than 15 % below or 8 % above.
  const SHARP_STEPS = [100, 115, 130, 150, 170, 200];
  function setSharp(p, has) {
    let v = 0;
    if (p > 0 && !api.noSharp) {
      const w = Math.min(200, Math.max(100, p));
      const cur = has > 0 ? has : sharpWant;
      v = cur && w >= cur * 0.85 && w <= cur * 1.08 ? cur : SHARP_STEPS.find((s) => s >= w * 0.95) || 200;
    }
    const ch = v !== sharpWant; sharpWant = v; return ch;
  }
  // Speed 1 (WA2): the dots a square of the picture the map has now ({ P, sharpP }; the Draw tool sets it from the
  // state, null: none). boxOf stays with them while they are near enough to what it would pick afresh.
  let densHas = null;
  // (Glinn 25 Dec 2026: the picture of a map that is not open) fn runs with the sharpness given (sharpNow; none: nothing known
  // yet), and what the open map has is back after it: for the hash and the start of a bake, which read it at once
  const sharpNow = () => [sharpWant, densHas];
  function aside(fn, sharp) { const was = [sharpWant, densHas, gridG]; [sharpWant, densHas] = sharp || [0, null]; try { return fn(); } finally { [sharpWant, densHas, gridG] = was; } }
  function setHas(h) { densHas = h && h.P > 0 ? { P: h.P, sharpP: h.sharpP > 0 ? h.sharpP : 0 } : null; }

  // ---------- tiles ----------
  // a tile reference ({ rel, path }) → what to paint with: url, squares (null: not set yet)
  // squares: how many squares the tile spans; off: where its joints lie ([across, down], a fraction of a square from
  // its left and top edge; Beta 3.24). The library's list (lib) carries what the GM adjusted.
  function tileInfo(ref, lib) {
    if (!ref) return null;
    const b = builtinByRel.get(ref.rel);
    if (b) {
      const o = lib && lib.find((x) => x.builtin && x.rel === ref.rel);
      if (b.hex) return { url: DIR + b.file, small: DIR + b.small, squares: b.squares, off: [0, 0], label: b.label, builtin: true, id: b.id, hex: b.hex, ...(b.v ? { v: b.v } : {}) }; // (4.1: its hexes are the grid's, there is nothing to adjust)
      return { url: DIR + b.file, small: DIR + b.small, squares: (o && o.squares) || b.squares, off: (o && o.off) || b.off || [0, 0], label: b.label, builtin: true, id: b.id, ...(b.plain ? { plain: true } : {}) };
    }
    const it = lib && lib.find((x) => (ref.rel && x.rel === ref.rel) || (ref.path && x.path === ref.path));
    const p = (it && it.path) || ref.path;
    if (!p) return null;
    return { url: it ? it.url : UI.pathToUrl(p), small: it && it.thumb ? it.thumb : null, squares: it ? it.squares : null, off: (it && it.off) || [0, 0], label: it ? it.name : String(p).split(/[\\/]/).pop(), path: p };
  }
  // ---------- 4.1: floors of hexes (hex in tile-data.js: the square floor it stands for) ----------
  // The picture spans 7 hexes across (points at the top) and 8 rows, or 5 and 6; the grid's origin is a hex's middle, and
  // so is the picture's corner. The rows (as many as make it nearly square, an even number) are hexHigh of its width.
  // On hex columns it lies turned a quarter
  const hexHigh = (n) => (Math.round(n / Math.sqrt(3)) * Math.sqrt(3)) / n;
  const flatOf = (map) => !!(map && map.grid && Geom.isHex(map.grid) && Geom.hexFlat(map.grid));
  const hexTile = (it) => !!(it && it.tile && (builtinByRel.get(it.tile.rel) || {}).hex);
  // the same floor for the other kind of grid (hex: for hexes); null: it has none, or is of that kind already
  function twinOf(ref, hex) {
    const b = ref && builtinByRel.get(ref.rel); if (!b || b.kind !== 'floor') return null;
    const t = hex ? FLOORS.find((x) => x.hex === b.id) : b.hex ? byId.get(b.hex) : null;
    return t ? { rel: relOf(t) } : null;
  }
  // a floor's picture scaled for P dots a square, and as a pattern to paint with; m: the grid's origin in dots
  const tileHigh = (t) => (t.hex ? hexHigh(t.squares) : 1);
  const scaledKey = (t, P) => { const S = (t.squares || 4) * P; return t.hex ? `${t.url}@${pxOf(S)}x${pxOf(S * tileHigh(t))}` : `${t.url}@${pxOf(S)}`; };
  const scaledTile = (t, img, P) => { const S = (t.squares || 4) * P; return keptScaled(scaledKey(t, P), () => scaled(img, S, S * tileHigh(t))); };
  function tilePat(ctx, cv, t, P, m, flat) {
    const pat = ctx.createPattern(cv, 'repeat'); const off = t.off || [0, 0]; const S = (t.squares || 4) * P;
    pat.setTransform(t.hex ? (flat ? m.rotate(90) : m).scale(S / cv.width, (S * tileHigh(t)) / cv.height) : m.translate(-off[0] * P, -off[1] * P)); // (its joints on the grid)
    return pat;
  }
  // the same as an SVG pattern's attributes, for the previews: sq is a square in map inches
  function svgPattern(t, map, sq) {
    const G = map.grid || {}; const ox = G.ox || 0; const oy = G.oy || 0; const s = (t.squares || 4) * sq; const off = t.off || [0, 0];
    const q = (map.os && map.os.turn && map.os.turn.q) || 0; // (Glinn 25 Dec 2026: a turned drawing's floors are turned with it)
    const rot = (q + (t.hex && flatOf(upright(map)) ? 1 : 0)) % 4;
    return { x: ox - off[0] * sq, y: oy - off[1] * sq, width: s, height: s * tileHigh(t), patternTransform: rot ? `rotate(${90 * rot} ${ox} ${oy})` : null };
  }
  // Beta 3.24: where the joints of a tile lie, for n squares across: the dark thin lines, folded over one square
  function findJoints(img, n) {
    const N = 384; const c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data;
    const L = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) L[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
    const out = [];
    for (const axis of [0, 1]) {
      const prof = new Float32Array(N);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) prof[axis ? y : x] += L[y * N + x] / N;
      // darker than its surroundings (a joint), then folded over one square
      const r = Math.max(2, Math.round(N / n / 3)); const dark = new Float32Array(N);
      for (let i = 0; i < N; i++) { let sum = 0; for (let k = -r; k <= r; k++) sum += prof[(i + k + N) % N]; dark[i] = Math.max(0, sum / (2 * r + 1) - prof[i]); }
      const B = 96; const fold = new Float32Array(B); const cnt = new Float32Array(B); const P = N / n;
      for (let i = 0; i < N; i++) { const b = Math.floor((((i + 0.5) % P) / P) * B) % B; fold[b] += dark[i]; cnt[b]++; }
      let best = 0; let at = 0;
      for (let b = 0; b < B; b++) { let v = 0; for (let k = -2; k <= 2; k++) { const j = (b + k + B) % B; v += cnt[j] ? fold[j] / cnt[j] : 0; } if (v > best) { best = v; at = b; } }
      out.push(Math.round(((at + 0.5) / B) * 1000) / 1000);
    }
    return out;
  }
  const matInfo = (id) => { const t0 = byId.get(id); const t = t0 && t0.kind === 'material' ? t0 : byId.get('stone_wall'); return t ? { url: DIR + t.file, squares: t.squares, id: t.id } : null; };
  const images = new Map(); // url → Promise<Image>
  function image(url) {
    if (!images.has(url)) images.set(url, new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => { images.delete(url); rej(new Error(`tile picture ${url}`)); }; i.src = url; }));
    return images.get(url);
  }
  // Speed 2 (WB4): scaled pictures stay at hand between two pictures of a drawing. Every edit scaled every floor the
  // map uses down from 2048 dots, twice (for the base and for the sharp tiles; a third time for a doorway), and every
  // wall piece, and threw them away. Those used longest ago are let go above SCALED_MAX bytes; never one the picture
  // being made has used (bakeNo).
  const SCALED = new Map(); let scaledBytes = 0; const SCALED_MAX = 160e6; let bakeNo = 0;
  const kept = { scaled: 0, scaledMade: 0, mats: 0, matsMade: 0 }; // (counted for the self-test)
  function keptScaled(key, make) {
    let e = SCALED.get(key);
    if (e) { SCALED.delete(key); SCALED.set(key, e); e.use = bakeNo; kept.scaled++; return e.cv; }
    const cv = make(); e = { cv, bytes: cv.width * cv.height * 4, use: bakeNo }; SCALED.set(key, e); scaledBytes += e.bytes; kept.scaledMade++;
    if (scaledBytes > SCALED_MAX) {
      for (const [k2, o] of SCALED) {
        if (scaledBytes <= SCALED_MAX) break;
        if (o.use === bakeNo) continue;
        SCALED.delete(k2); scaledBytes -= o.bytes; o.cv.width = o.cv.height = 0;
      }
    }
    return cv;
  }
  const pxOf = (px) => Math.max(8, Math.round(px));
  // A wall material's picture halved once (2048 → 1024) is kept as well: every size up to 975 dots is made from it,
  // dot for dot as from the picture itself (the first halving step is the same), and the 16 MB of the unpacked picture
  // are not needed again.
  const halfKey = (url) => `${url}@half`;
  function halfOf(url, img) {
    return keptScaled(halfKey(url), () => {
      const w = Math.round((img.naturalWidth || img.width) / 2);
      const c = document.createElement('canvas'); c.width = c.height = w;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, w);
      return c;
    });
  }
  const scaledMat = (url, img, px) => ((img.naturalWidth || img.width) / 2 >= pxOf(px) * 1.05 ? scaled(halfOf(url, img), px) : scaled(img, px));
  // a tile scaled down well (halving steps) to the size it is painted at
  function scaled(img, px, py = px) { // (4.1, py: a floor of hexes is a hair less high than wide)
    px = Math.max(8, Math.round(px)); py = Math.max(8, Math.round(py));
    let src = img; let w = img.naturalWidth || img.width;
    while (w / 2 >= px * 1.05) {
      const c = document.createElement('canvas'); c.width = c.height = Math.round(w / 2);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
      if (src !== img) src.width = src.height = 0; // (let go at once: a canvas can hold memory of the graphics card)
      src = c; w = c.width;
    }
    const c = document.createElement('canvas'); c.width = px; c.height = py;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, px, py);
    if (src !== img) src.width = src.height = 0;
    return c;
  }

  // ---------- a drawing that was turned (Glinn 25 Dec 2026) ----------
  // os.turn { q, x, y } (mapstate.js, turnOs): every point went q quarter turns clockwise round zero, then on by x, y. The
  // picture is made of the drawing as it was drawn (upright) and turned at the very end, and so are the walls for sight:
  // the floors' tiles, the rock, the jagged edges and the light turn with it to the dot, and the walls keep their keys.
  const ROT = [(x, y) => [x, y], (x, y) => [-y, x], (x, y) => [-x, -y], (x, y) => [y, -x]];
  const turnPt = (t, x, y) => { const p = ROT[t.q](x, y); return [p[0] + t.x, p[1] + t.y]; };
  const turnBack = (t, x, y) => ROT[(4 - t.q) % 4](x - t.x, y - t.y);
  const uprights = new WeakMap(); // a turned drawing → as it was drawn
  function uprightOs(os) {
    const t = os.turn; if (!t) return os;
    let u = uprights.get(os); if (u) return u;
    const r = (v) => Math.round(v * 1000) / 1000 || 0; const P = (x, y) => turnBack(t, x, y).map(r);
    const { turn, ...rest } = os;
    u = { ...rest, items: os.items.map((it) => ({ ...it, pts: it.pts.map(([x, y]) => P(x, y)), ...(it.kind === 'stairs' ? { dir: (it.dir + 4 - t.q) % 4 } : {}) })),
      doors: os.doors.map((d) => { const [x1, y1] = P(d.x1, d.y1); const [x2, y2] = P(d.x2, d.y2); return { ...d, x1, y1, x2, y2 }; }),
      sun: ((os.sun ?? 135) + 90 * t.q) % 360 };
    uprights.set(os, u); return u;
  }
  // the map (drawing and grid) as it was drawn; q: how many quarters its picture is turned by at the end
  function upright(map) {
    const t = map && map.os && map.os.turn; if (!t) return wholeHexes(map);
    const [ox, oy] = turnBack(t, map.grid.ox || 0, map.grid.oy || 0).map((v) => Math.round(v * 1e6) / 1e6 || 0);
    return wholeHexes({ ...map, os: uprightOs(map.os), grid: { ...map.grid, ox, oy, angle: (map.grid.angle || 0) - 90 * t.q }, q: t.q }); // (4.1, angle: a grid of hexes turned with the map)
  }
  // ---------- whole hexes (Glinn 26 Dec 2026: "a toggle that makes it so sharp lines draw the hexes completely") ----------
  // A floor, an erased box or a painted tile with `whole` keeps the shape it was dragged; on a map of hexes the picture is
  // made of the hexes whose middles lie in it (or on its edge). Worked out here, from the drawing, each time it changes:
  // so Fill, a turn and a map that goes to squares and back need to know nothing of it. What it turns into:
  // - a floor with no wall round it (Ledge, Cliff): those hexes; where another floor ends at its line, that floor's
  //   hexes are made whole too (a piece of it goes under the new one)
  // - a floor with walls, rock or a fade: its shape stays (the walls stand straight). Where it meets a floor of its own
  //   height there is no wall: there each hex takes the tile of the floor its middle lies in
  // A soft edge (Blending) has no line to cut a hex: it stays as it is.
  const wholes = new WeakMap(); // a drawing → { key, os }
  const hexGrid = (grid) => ({ type: Geom.hexFlat(grid) ? 'hex-flat' : 'hex-pointy', size: grid.size || 1, ox: grid.ox || 0, oy: grid.oy || 0, angle: 0 });
  const canWhole = (it) => !!it.whole && !it.rings && !(it.mixW > 0) && (it.kind === 'area' || it.kind === 'cut' || it.kind === 'paint') && (it.shape === 'rect' || it.shape === 'round' || it.shape === 'poly' || it.shape === 'brush');
  const WALLED = new Set(['walls', 'rock', 'fade']);
  function wholeHexes(map) {
    const os = map && map.os; if (!os || !map.grid || !Geom.isHex(map.grid) || !os.items.some(canWhole)) return map;
    const G = hexGrid(map.grid); const key = `${G.type}|${G.size}|${G.ox}|${G.oy}`;
    let e = wholes.get(os);
    if (!e || e.key !== key) {
      // (what each thing was painted as is kept, while it and all before it are what they were: only the new stroke is worked out)
      const items = []; const was = key === chainKey ? chain : []; const now = []; let same = true;
      for (const it of os.items) {
        const text = textOf(it); const w = was[now.length]; same = same && !!w && w.text === text;
        const as = same ? w.as : canWhole(it) ? wholeItem(it, { items: items.slice(), doors: [] }, G) : [it];
        now.push({ text, as }); items.push(...as);
      }
      chain = now; chainKey = key;
      e = { key, os: { ...os, items: strips(os, items, now, was, G) } }; wholes.set(os, e);
    }
    return { ...map, os: e.os };
  }
  let chain = []; let chainKey = ''; const texts = new WeakMap(); // (the drawing worked out last: { text, as } of each thing)
  const textOf = (it) => { let s = texts.get(it); if (!s) { s = JSON.stringify(it); texts.set(it, s); } return s; };
  // (26 Dec 2026: the Brush too) how far a point is from a stroke's line
  function fromStroke(P, x, y) {
    let d = Infinity;
    for (let i = P.length > 1 ? 1 : 0; i < P.length; i++) {
      const [ax, ay] = P[Math.max(0, i - 1)]; const dx = P[i][0] - ax; const dy = P[i][1] - ay; const L2 = dx * dx + dy * dy;
      const q = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; const ex = x - ax - q * dx; const ey = y - ay - q * dy;
      d = Math.min(d, ex * ex + ey * ey);
    }
    return Math.sqrt(d);
  }
  // the hexes of a stroke: those whose middle lies under it, and those its line runs through (a brush smaller than a hex);
  // most: also those it only touches
  function strokeHexes(it, G) {
    const P = it.pts; const s = G.size; const h = (s * Math.sqrt(3)) / 2; const R = s / Math.sqrt(3); const flat = G.type === 'hex-flat'; const reach = it.r + R; const at = new Map();
    for (let i = P.length > 1 ? 1 : 0; i < P.length; i++) {
      const A = P[Math.max(0, i - 1)]; const [ax, ay] = flat ? [A[1] - G.oy, A[0] - G.ox] : [A[0] - G.ox, A[1] - G.oy]; const [bx, by] = flat ? [P[i][1] - G.oy, P[i][0] - G.ox] : [P[i][0] - G.ox, P[i][1] - G.oy]; // (along the rows, across them)
      const dx = bx - ax; const dy = by - ay; const L2 = dx * dx + dy * dy;
      for (let n = Math.ceil((Math.min(ay, by) - reach) / h); n * h <= Math.max(ay, by) + reach; n++) {
        // (only the part of the stroke that comes near this row)
        const u0 = dy ? Math.max(0, Math.min(1, (n * h - reach - ay) / dy)) : 0; const u1 = dy ? Math.max(0, Math.min(1, (n * h + reach - ay) / dy)) : 1; const x0 = Math.min(ax + u0 * dx, ax + u1 * dx) - reach; const x1 = Math.max(ax + u0 * dx, ax + u1 * dx) + reach;
        for (let k = Math.ceil(x0 / s - n / 2); (k + n / 2) * s <= x1; k++) {
          const x = (k + n / 2) * s - ax; const y = n * h - ay; const q = L2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / L2)) : 0; const ex = x - q * dx; const ey = y - q * dy; const d = ex * ex + ey * ey; if (d > reach * reach) continue;
          const key = k * 65536 + n; const c = at.get(key); if (!c) at.set(key, { q: flat ? n : k, r: flat ? k : n, d, on: false }); else if (d < c.d) c.d = d;
        }
      }
      if (it.r < R) { const n = Math.max(1, Math.ceil(Math.sqrt(L2) / (0.1 * s))); for (let j = 0; j <= n; j++) { const o = Geom.hexAt(G, A[0] + ((P[i][0] - A[0]) * j) / n, A[1] + ((P[i][1] - A[1]) * j) / n); const c = at.get(flat ? o.r * 65536 + o.q : o.q * 65536 + o.r); if (c) c.on = true; } }
    }
    for (const c of at.values()) c.d = Math.sqrt(c.d);
    const full = (c) => { if (!c.poly) { const m = Geom.hexCenter(G, c.q, c.r); c.x = m.x; c.y = m.y; c.poly = Geom.hexCorners(G, c.q, c.r); } return c; };
    const all = [...at.values()]; const inn = all.filter((c) => c.on || c.d <= it.r + 0.02 * s); const has = (x, y) => fromStroke(P, x, y) <= it.r;
    return { inn, has, sides: () => [inn.filter((c) => c.d + R > it.r && !pairs(full(c).poly).every(([x, y]) => has(x, y))),
      all.filter((c) => !c.on && c.d > it.r + 0.02 * s && (() => { const Q = pairs(full(c).poly); return Q.some(([x, y], i) => has(x, y) || has((x + Q[(i + 1) % 6][0]) / 2, (y + Q[(i + 1) % 6][1]) / 2)); })())] }; // (sides: the hexes at its edge, and those beside it that it touches)
  }
  const hexSets = new WeakMap(); // (the outline a stroke's hexes gave → which hexes they are: is a point in it?)
  // its corners as one line round it (a round one: 72 of them)
  function cornersOf(it) {
    if (it.shape === 'poly') return it.pts;
    const [[x1, y1], [x2, y2]] = it.pts;
    if (it.shape === 'rect') return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
    return Array.from({ length: 72 }, (_, i) => { const a = (i / 36) * Math.PI; return [(x1 + x2) / 2 + (Math.abs(x2 - x1) / 2) * Math.cos(a), (y1 + y2) / 2 + (Math.abs(y2 - y1) / 2) * Math.sin(a)]; });
  }
  const pairs = (p) => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; };
  function inLine(L, x, y, near) { // inside, or nearer to it than near
    let c = false;
    for (let i = 0, j = L.length - 1; i < L.length; j = i++) {
      const [ax, ay] = L[j]; const [bx, by] = L[i];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
      if (near > 0) { const dx = bx - ax; const dy = by - ay; const q = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(x - ax - q * dx, y - ay - q * dy) <= near) return true; }
    }
    return c;
  }
  function cutTo(L, hex) { // the part of a shape that lies in a hex (its corners clockwise on the screen)
    let out = L;
    for (let i = 0; i < 6 && out.length; i++) {
      const [ax, ay] = hex[i]; const [bx, by] = hex[(i + 1) % 6]; const side = (p) => (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax);
      const was = out; out = [];
      for (let k = 0; k < was.length; k++) {
        const p = was[k]; const q = was[(k + 1) % was.length]; const a = side(p); const b = side(q);
        if (a >= 0) out.push(p);
        if ((a >= 0) !== (b >= 0)) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
    }
    return out;
  }
  const sizeOf = (L) => { let s = 0; for (let i = 0, j = L.length - 1; i < L.length; j = i++) s += L[j][0] * L[i][1] - L[i][0] * L[j][1]; return Math.abs(s) / 2; };
  // the line round some hexes, as outlines ({ pts, rings }); a hole's runs the other way round
  function hexRings(G, cells) {
    const has = new Set(cells.map((c) => `${c.q},${c.r}`)); const O0 = hexGrid({ ...G, ox: 0, oy: 0 }); const h0 = pairs(Geom.hexCorners(O0, 0, 0));
    const side = h0.map((p, i) => { const q = h0[(i + 1) % 6]; const n = Geom.hexAt(O0, p[0] + q[0], p[1] + q[1]); return [n.q, n.r]; }); // (the hex across each side)
    const go = new Map();
    for (const c of cells) {
      let P = null;
      for (let i = 0; i < 6; i++) {
        if (has.has(`${c.q + side[i][0]},${c.r + side[i][1]}`)) continue;
        const at = (k) => `${3 * c.q + side[(k + 5) % 6][0] + side[k % 6][0]},${3 * c.r + side[(k + 5) % 6][1] + side[k % 6][1]}`; // (a corner by its three hexes: whole numbers)
        P = P || pairs(Geom.hexCorners(G, c.q, c.r)); go.set(at(i), [at(i + 1), P[i]]);
      }
    }
    const pts = []; const rings = [];
    for (const start of go.keys()) {
      let n = 0;
      for (let k = start; go.has(k); n++) { const [to, p] = go.get(k); go.delete(k); pts.push(p); k = to; }
      if (n) rings.push(n);
    }
    return { pts, rings };
  }
  const roundPts = (r) => ({ shape: 'poly', pts: r.pts.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]), rings: r.rings });
  const joined = (list) => ({ pts: list.flat(), rings: list.map((l) => l.length) });
  // one thing, on what was drawn before it (os) → the things it is painted as. only: just the thing itself (Draw's preview)
  function wholeItem(it, os, G, only) {
    const B = it.shape === 'brush' ? strokeHexes(it, G) : null;
    const L = B ? null : cornersOf(it); const s = G.size; const b = itemBox({ ...it, r: 0 });
    const inn = B ? B.inn : []; let rim = []; let cross = []; const under0 = typeof only === 'function' ? only : (x, y) => areaAt(os, x, y); const has = B ? B.has : (x, y) => inLine(L, x, y, 0);
    if (B && !(only && it.kind !== 'cut') && it.kind !== 'paint') [rim, cross] = B.sides();
    if (!B) Geom.eachCell(G, b[0] - s, b[1] - s, b[2] + s, b[3] + s, (c) => {
      const [q, r] = c.key.split(',').map(Number); const h = { q, r, x: c.cx, y: c.cy, poly: c.poly };
      if (inLine(L, c.cx, c.cy, 0.02 * s)) { inn.push(h); if (!pairs(c.poly).every(([x, y]) => inLine(L, x, y, 0))) rim.push(h); }
      else if (c.cx > b[0] - s && c.cx < b[2] + s && c.cy > b[1] - s && c.cy < b[3] + s && sizeOf(cutTo(L, pairs(c.poly))) > 0.002 * s * s) cross.push(h);
    });
    if (!inn.length) return [it]; // (smaller than a hex, or far too many)
    const made = () => { const o = { ...it, ...roundPts(hexRings(G, inn)) }; if (B) hexSets.set(o.pts, { G, set: new Set(inn.map((c) => `${c.q},${c.r}`)) }); return o; };
    if (it.kind === 'paint') return [{ ...made(), crisp: true }];
    if (it.kind === 'cut') return [...rim, ...cross].some((h) => { const a = under0(h.x, h.y); return a && WALLED.has(a.edge); }) ? [it] : [made()]; // (a hole in a floor with walls gets walls: straight ones)
    const solid = WALLED.has(it.edge);
    if (only) return [solid ? it : made()];
    const under = new Map(); // the floors that end at its line → their hexes there
    for (const h of cross) { const a = areaAt(os, h.x, h.y); if (a) { if (!under.has(a)) under.set(a, []); under.get(a).push(h); } }
    const out = []; let n = 0; const lvl = it.level || 0;
    // what lies at the corners and sides of a hex, a hair inside it: the floors there
    const round = (h) => { const P = pairs(h.poly); return P.flatMap((p, i) => { const q = P[(i + 1) % 6]; return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]]; }).map(([x, y]) => { const X = h.x + (x - h.x) * 0.92; const Y = h.y + (y - h.y) * 0.92; return has(X, Y) ? it : areaAt(os, X, Y); }); };
    const flatHere = (h) => round(h).every((a) => !a || (a.level || 0) === lvl);
    if (B && !solid) { // (a stroke's round edge leaves nothing of another floor's line to straighten: only a hex it would leave with a gap is filled)
      const gap = (h) => pairs(h.poly).some(([x, y]) => { const X = h.x + (x - h.x) * 0.92; const Y = h.y + (y - h.y) * 0.92; return has(X, Y) && !areaAt(os, X, Y); });
      for (const [a, hs] of under) under.set(a, hexSets.has(a.pts) ? [] : hs.filter((h) => gap(h) && round(h).every((x) => x && (x.level || 0) === (a.level || 0))));
      for (const [a, hs] of under) if (!hs.length) under.delete(a);
    }
    if (!solid) {
      for (const [a, hs] of under) {
        const whole = (h) => round(h).every((x) => x && (x.level || 0) === (a.level || 0)); // (all floor: the whole hex, so no seam shows)
        const list = hs.map((h) => (whole(h) ? pairs(h.poly) : cutTo(L, pairs(h.poly))));
        out.push({ id: `${it.id}:${n++}`, kind: 'area', ...roundPts(joined(list)), r: it.r, tile: tileOver(os, hs[0], a), edge: it.edge, mat: it.mat, level: a.level || 0, mixW: 0 }); pieceOf.set(out[out.length - 1], pieceOf.get(a) || a.id);
      }
      out.push(made()); return out;
    }
    const main = { ...it }; out.push(main);
    const paint = (hs, tile, a = it) => { if (hs.length) { out.push({ id: `${it.id}:${n++}`, kind: 'paint', ...roundPts(hexRings(G, hs)), r: it.r, tile, mixW: 0, crisp: true }); hexSets.set(out[out.length - 1].pts, { G, set: new Set(hs.map((c) => `${c.q},${c.r}`)) }); pieceOf.set(out[out.length - 1], pieceOf.get(a) || a.id); } };
    const alone = []; // (its own hexes at its edge where no other floor was found: a sliver of one may still show, see ends)
    paint(rim.filter((h) => { const R = round(h); const more = R.some((a) => a && a !== it); if (!more) alone.push(h); return more && R.every((a) => !a || (a.level || 0) === lvl); }), it.tile);
    for (const [a, hs] of under) {
      if ((a.level || 0) !== lvl) continue;
      const by = new Map(); for (const h of hs) if (flatHere(h)) { const t = tileOver(os, h, a); const k = JSON.stringify(t); if (!by.has(k)) by.set(k, [t, []]); by.get(k)[1].push(h); }
      for (const [t, l] of by.values()) paint(l, t, a);
    }
    ends(main, { it, os, G, inn, alone, cross, round, lvl, paint });
    return out;
  }
  // 27 Dec 2026 (Glinn: where two floors meet at the rim, the line between them cut straight through the hexes). Two things
  // were missing where a floor ends: a hex whose middle lies on no floor stayed cut in two (ends), and the strip in which a
  // Fade floor goes on beyond its edge (paintHalo) showed every stroke round (strips). Now each such hex belongs to one
  // floor: the one that has most of it, or the nearest
  const NEAR = (() => { const l = []; for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) { const n = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); if (n && n <= 3) l.push([q, r, q * q + q * r + r * r]); } return l.sort((a, b) => a[2] - b[2]); })(); // (the hexes up to three away, the nearest first; [2]: how far, squared)
  const hexKey = (q, r) => `${q},${r}`;
  // whose a hex is. mids: what is known already; round(h): the floors at its corners and sides (as in wholeItem)
  function owners(os, G, mids, round, atMid) {
    const mid = (q, r) => { const k = hexKey(q, r); let m = mids.get(k); if (!m) { const c = Geom.hexCenter(G, q, r); m = { a: atMid ? atMid(k, c) : areaAt(os, c.x, c.y), x: c.x, y: c.y }; mids.set(k, m); } return m; };
    const next = (q, r, n = 6) => NEAR.slice(0, n).map(([dq, dr]) => mid(q + dq, r + dr));
    const seen = new Map();
    const look = (q, r) => { // { in: the floors that reach into it, [{ a, n, i }] (n: how much, i: where), ties: else the nearest ones }
      const k = hexKey(q, r); let e = seen.get(k); if (e) return e; e = { in: [], ties: [] }; seen.set(k, e); const m = mid(q, r);
      if (next(q, r).some((x) => x.a)) {
        e.h = { q, r, x: m.x, y: m.y, poly: Geom.hexCorners(G, q, r) }; const n = new Map(); round(e.h).forEach((a, i) => { if (a) { const c = n.get(a) || { a, n: 0, i }; c.n++; n.set(a, c); } }); e.in = [...n.values()]; if (e.in.length) return e;
      }
      let at = Infinity; for (const [dq, dr, d] of NEAR) { if (d > at + 1e-9) break; const x = mid(q + dq, r + dr); if (x.a) { at = d; e.ties.push(x); } }
      return e;
    };
    // for the floor it, when the hex's middle lies on no floor: { a, x, y } (x, y: a place of that floor), or null.
    // fair: where two floors have the same right to it, the same one gets it whichever asks
    const whose = (q, r, it, fair) => {
      const e = look(q, r); const same = (a) => (a.level || 0) === (it.level || 0);
      if (!e.in.length) return (!fair && e.ties.find((m) => m.a === it)) || e.ties.find((m) => same(m.a)) || null;
      if (!e.in.every((c) => same(c.a))) return null;
      const w = [...e.in].sort((p, o) => o.n - p.n || (fair ? 0 : (o.a === it) - (p.a === it)))[0]; const P = pairs(e.h.poly); const p = P[w.i >> 1]; const o = P[((w.i >> 1) + 1) % 6]; const [x, y] = w.i % 2 ? [(p[0] + o[0]) / 2, (p[1] + o[1]) / 2] : p;
      return { a: w.a, x: e.h.x + (x - e.h.x) * 0.92, y: e.h.y + (y - e.h.y) * 0.92, mixed: e.in.length > 1 };
    };
    return { mid, next, whose };
  }
  // in the floor: the hexes at its rim that two floors share
  function ends(main, { it, os, G, inn, alone, cross, round, lvl, paint }) {
    const { mid, next, whose } = owners(os, G, new Map(inn.map((h) => [hexKey(h.q, h.r), { a: it, x: h.x, y: h.y }])), round);
    const beside = (h) => { const l = next(h.q, h.r, 18).filter((m) => m.a && m.a !== it); return !!l.length && l.every((m) => (m.a.level || 0) === lvl); }; // (another floor within two hexes, and only of its own height)
    paint(alone.filter(beside), it.tile);
    const by = new Map();
    for (const c of cross) {
      if (mid(c.q, c.r).a) continue; const w = whose(c.q, c.r, it); if (!w || !(w.mixed || beside(c))) continue;
      const t = w.a === it ? it.tile : tileOver(os, w, w.a); const k = `${w.a.id}|${JSON.stringify(t)}`; if (!by.has(k)) by.set(k, [t, w.a, []]); by.get(k)[2].push(c);
    }
    for (const [t, a, hs] of by.values()) paint(hs, t, a);
    if (it.edge === 'fade') inOf.set(main, inn);
  }
  const inOf = new WeakMap(); // (a Fade floor with whole hexes → its hexes)
  const haloHexes = new WeakMap(); // (a piece of a strip → the middles of its hexes: which sharp tiles it shows in, see tileKey)
  // beyond the floors: halo, the hexes of a Fade floor's strip that belong to the Fade floors beside it, three hexes round it
  // (a square and three quarters). Looked at in the finished drawing, so what is erased later leaves nothing behind.
  // now: { text, as } of each thing; what lies near a floor unchanged (near) keeps its strip
  function strips(os, items, now, was, G) {
    if (!now.some((e) => inOf.has(e.as[0]))) return items;
    const s = G.size; const all = { items, doors: [] }; let own = null; const tiles = new Map(); const boxes = os.items.map(itemBox); const put = new Map();
    // (a drawing of many long strokes: each stroke is asked once for a hex, not once for each of its twelve places)
    let solid = null; const R = s / Math.sqrt(3); const sets = new Map();
    const list = () => { if (!solid) { solid = []; for (let i = items.length - 1; i >= 0; i--) { const o = items[i]; if (o.kind === 'area' || o.kind === 'cut') { const h = inOf.get(o); solid.push({ o, b: itemBox(o), set: h ? hexesOf(o, h) : (hexSets.get(o.pts) || {}).set }); } } } return solid; };
    const hexesOf = (o, h) => { let x = sets.get(o); if (!x) sets.set(o, x = new Set(h.map((c) => hexKey(c.q, c.r)))); return x; };
    const out0 = (b, x, y, m) => x < b[0] - m || x > b[2] + m || y < b[1] - m || y > b[3] + m;
    const atMid = (k, c) => { for (const e of list()) if (e.set ? e.set.has(k) : !out0(e.b, c.x, c.y, 1e-6) && holds(e.o, c.x, c.y)) return e.o.kind === 'area' ? e.o : null; return null; };
    const round = (h) => {
      const L = list().filter((e) => !out0(e.b, h.x, h.y, R + 1e-6) && !(e.o.whole && e.o.shape === 'brush' && fromStroke(e.o.pts, h.x, h.y) > e.o.r + R)); const P = pairs(h.poly);
      return P.flatMap((p, i) => { const q = P[(i + 1) % 6]; return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]]; }).map(([x0, y0]) => { const x = h.x + (x0 - h.x) * 0.92; const y = h.y + (y0 - h.y) * 0.92; const e = L.find((c) => holds(c.o, x, y)); return e && e.o.kind === 'area' ? e.o : null; });
    };
    now.forEach((e, n) => {
      const it = e.as[0]; const inn = inOf.get(it); if (!inn) return;
      const b = boxes[n]; const m = 9 * s; const near = []; boxes.forEach((o, i) => { if (o[0] < b[2] + m && o[2] > b[0] - m && o[1] < b[3] + m && o[3] > b[1] - m) near.push(now[i].text); });
      const w = was[n]; if (w && w.as === e.as && w.near && w.near.length === near.length && w.near.every((t, i) => t === near[i])) { e.near = w.near; e.out = w.out; } else {
        e.near = near; e.out = null; if (!own) { own = owners(all, G, new Map(), round, atMid); areaAt(all, Infinity, Infinity); /* (its boxes are made, for tileOver) */ } const { mid, whose } = own;
        const seen = new Set(inn.map((h) => hexKey(h.q, h.r))); let ring = inn; const strip = new Map();
        const give = (q, r) => {
          const c = mid(q, r); if (c.a === it) return; const o = c.a ? ((c.a.level || 0) === (it.level || 0) ? c : null) : whose(q, r, it, true); if (!o || o.a === it || o.a.edge !== 'fade') return; // (a room with walls beside it does not go on beyond them)
          let l = tiles.get(o.a); if (!l) tiles.set(o.a, l = new Map()); const id = hexKey(q, r); let t = l.get(id); if (!t) { t = tileOver(all, o, o.a, true); l.set(id, t = [JSON.stringify(t), t]); } // (strips lie over one another)
          if (!strip.has(t[0])) strip.set(t[0], [t[1], []]); strip.get(t[0])[1].push({ q, r });
        };
        for (const h of inn) give(h.q, h.r); // (what was erased of it, or drawn over)
        for (let k = 0; k < 3; k++) {
          const out = []; for (const c of ring) for (let i = 0; i < 6; i++) { const q = c.q + NEAR[i][0]; const r = c.r + NEAR[i][1]; const id = hexKey(q, r); if (!seen.has(id)) { seen.add(id); out.push({ q, r }); give(q, r); } }
          ring = out;
        }
        if (strip.size) e.out = { ...it, halo: [...strip.values()].map(([tile, hs]) => { const h = { ...roundPts(hexRings(G, hs)), tile }; haloHexes.set(h, hs.map((c) => { const p = Geom.hexCenter(G, c.q, c.r); return [Math.round(p.x * 1e4) / 1e4, Math.round(p.y * 1e4) / 1e4]; })); return h; }) };
      }
      if (e.out) put.set(it, e.out);
    });
    return put.size ? items.map((it) => put.get(it) || it) : items;
  }
  const pieceOf = new WeakMap(); // (a piece made for a floor → that floor's id)
  // the tile that shows at a hex's middle: the floor's, or one painted on it (own: only what whole hexes put there, no texture)
  function tileOver(os, h, a, own) {
    const boxes = hitBoxes.get(os) || []; // (areaAt made them)
    for (let i = os.items.length - 1; i >= 0; i--) { const o = os.items[i]; if (o === a) break; const b = boxes[i]; if (b && (h.x < b[0] || h.x > b[2] || h.y < b[1] || h.y > b[3])) continue; if (o.kind === 'paint' && o.tile && (!own || pieceOf.has(o)) && holds(o, h.x, h.y)) return o.tile; }
    return a.tile;
  }
  // a painting turned by q quarters clockwise, dot for dot
  function turned(c, q) {
    if (!q) return c;
    const o = canvas(q % 2 ? c.height : c.width, q % 2 ? c.width : c.height); const g = o.getContext('2d'); g.imageSmoothingEnabled = false;
    if (q === 1) g.setTransform(0, 1, -1, 0, o.width, 0); else if (q === 2) g.setTransform(-1, 0, 0, -1, o.width, o.height); else g.setTransform(0, -1, 1, 0, 0, o.height);
    g.drawImage(c, 0, 0); return o;
  }
  const encodeTurned = (c, q, jpg) => { const o = turned(c, q); return encode(o, jpg).then((b) => { if (o !== c) o.width = o.height = 0; return b; }); };
  const TILE_TO = [(c, r) => [c, r], (c, r) => [-r - 1, c], (c, r) => [-c - 1, -r - 1], (c, r) => [r, -c - 1]]; // where a sharp tile lies then

  // ---------- what was drawn: its box, and how to paint each thing ----------
  // 26 Dec 2026: wall lines with several corners, drawn in one go. A closed one ends where it began: it is joined there as
  // at every corner. A bend sharper than MITER (57 degrees) is cut off flat: its point would run far past the wall
  const MITER = 2.1;
  const isRing = (it) => { const P = it.pts; const n = P.length; return n > 3 && P[0][0] === P[n - 1][0] && P[0][1] === P[n - 1][1]; };
  // how the outer edges meet at p, between a and b: the point (null: cut off flat, or straight on) and how far past p
  // along the wall it lies
  function bendAt(a, p, b, w) {
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]); const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]); if (!l1 || !l2) return null;
    const dx = (p[0] - a[0]) / l1 - (b[0] - p[0]) / l2; const dy = (p[1] - a[1]) / l1 - (b[1] - p[1]) / l2; const D = Math.hypot(dx, dy); const c = Math.sqrt(Math.max(0, 1 - (D * D) / 4)); // (c: the cosine of half the turn)
    if (D < 1e-6 || c * MITER < 1) return null;
    const r = w / 2 / c; return { at: [p[0] + (dx / D) * r, p[1] + (dy / D) * r], past: (r * D) / 2 };
  }
  const bendsOf = (it) => { const P = it.pts; const n = P.length; const out = P.map((p, i) => (i && i < n - 1 ? bendAt(P[i - 1], p, P[i + 1], it.w) : null)); if (isRing(it)) out[0] = out[n - 1] = bendAt(P[n - 2], P[0], P[1], it.w); return out; };
  function itemBox(it) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const [x, y] of it.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const pad = it.kind === 'line' ? it.w / 2 : it.kind === 'pillar' ? it.r : it.shape === 'path' || it.shape === 'brush' ? it.r + roughReach(it) : 0; // (XA4: a jagged stroke reaches further than its radius)
    if (it.kind === 'line' && it.pts.length > 2) { // (a slanted corner reaches further than half the wall)
      const q = [x0 - pad, y0 - pad, x1 + pad, y1 + pad]; const E = 1e-6;
      for (const m of bendsOf(it)) if (m) { const [x, y] = m.at; if (x < q[0] - E) q[0] = x; if (y < q[1] - E) q[1] = y; if (x > q[2] + E) q[2] = x; if (y > q[3] + E) q[3] = y; }
      return q;
    }
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  }
  function bounds(os) {
    let b = null;
    for (const it of os.items) {
      if (it.kind === 'cut' || it.kind === 'live') continue; // (Beta 3.43: an effect lies on floors, it makes no picture of its own)
      const q = itemBox(it);
      b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q;
    }
    return b;
  }
  // a path in picture dots for an area or cut; T: map inches → dots
  function shapePath(it, T) {
    const p = new Path2D();
    const P = it.pts.map(([x, y]) => T(x, y));
    if (it.shape === 'rect') { const [a, b] = P; p.rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); }
    else if (it.shape === 'round') { const [a, b] = P; p.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2); }
    else if (it.shape === 'poly') { let i = 0; for (const n of it.rings || [P.length]) { for (let j = 0; j < n; j++, i++) if (j) p.lineTo(P[i][0], P[i][1]); else p.moveTo(P[i][0], P[i][1]); p.closePath(); } } // (rings: several outlines in one, how many points each has: wholeHexes)
    return p;
  }
  // XA4 (Glinn, 26 Nov 2026: cave walls should not look so smooth): a brush stroke with a jagged edge (it.rough, 0 to
  // 1). Its outline is pushed in and out by a noise of the place on the map, so the same spot is jagged the same way
  // in every picture made of it (the floor, its shadows, its walls, an effect over it) and nothing crawls when
  // something else changes. The stroke is laid out as many-cornered dabs along its line; each corner stands where the
  // noise at that spot of the smooth outline says. Straight pieces between the corners: hewn, not wobbly.
  // Second go (Glinn's reference picture, 26 Nov): much harder. Two things move the outline: lobes about two squares
  // across, which grow with the setting and with the brush (a brush of 5 squares: over a square in or out at 80 %),
  // and teeth of two sizes that are there from the first step of the slider (5 %: a sixth of a square). The walls
  // for sight follow the jagged line, since it can now lie a square from the smooth one.
  // how far the outline may move, in squares: [the lobes, the teeth]
  const roughAmps = (it, G) => { const q = Math.min(1, it.rough); const rs = (it.rr ?? it.r) / G; return [Math.min(1.5, 0.6 * rs) * q ** 1.2, Math.min(0.45 * rs, 0.16 + 0.2 * q)]; };
  const roughReach = (it) => { if (!(it.shape === 'brush' && it.rough > 0)) return 0; const G = gridFor(it); const [a, b] = roughAmps(it, G); return (a + b) * G; }; // (map inches: how far beyond its radius a jagged stroke can reach)
  let gridG = 1; // (the grid's size of the map being painted, in map inches: boxOf sets it)
  // (Glinn 25 Dec 2026: a map that is not open is painted too, while the open one is looked at) each jagged stroke of a map
  // that boxOf measured keeps the grid's size of its own map, by its points
  const gridOf = new WeakMap(); const gridFor = (it) => gridOf.get(it.pts) || gridG || 1;
  const rhash = (ix, iy) => { let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const rnoise = (px, py) => { const ix = Math.floor(px); const iy = Math.floor(py); const fx = px - ix; const fy = py - iy; const a = rhash(ix, iy); const b = rhash(ix + 1, iy); const c = rhash(ix, iy + 1); const d = rhash(ix + 1, iy + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
  // (x, y in squares; the answer in squares. This noise keeps to its middle, so each part is stretched until it
  // reaches its ends: the lobes of two sizes, about two squares and one square across, and the teeth of two sizes)
  const rclamp = (v) => Math.max(-1, Math.min(1, v));
  // coarse: without the small teeth (the walls for sight: a wall for every small tooth would be four times as many
  // walls to look through; they then lie at most a tenth of a square beside the picture's line)
  const roughAt = (x, y, aB, aF, coarse) => aB * rclamp(((rnoise(x / 2.3 + 7.1, y / 2.3 + 3.9) * 0.65 + rnoise(x / 1.05 + 17.3, y / 1.05 + 5.2) * 0.35) * 2 - 1) * 2.4) + aF * rclamp(((rnoise(x / 0.6, y / 0.6) * 0.6 + (coarse ? 0.2 : rnoise(x / 0.2 + 31.7, y / 0.2 + 11.3) * 0.4)) * 2 - 1) * 3);
  // Kept by what the stroke is (its points, radius, setting), not by the object: every picture is made from a fresh
  // copy of the drawing. (Glinn's cave of 26 Nov, 18 jagged strokes: each edit took 4 to 5 s, because every stroke was
  // worked out anew for every picture and then drawn corner by corner into every mask and every one of 61 tiles.)
  const roughKept = new Map(); // key → Path2D in map inches (the last 80 used)
  const roughPts = new WeakMap(); // a stroke's points → their text, made once
  function roughPath(it) {
    const G = gridFor(it); const r = it.r; const rN = it.rr ?? it.r; const [aB, aF] = roughAmps(it, G);
    let pk = roughPts.get(it.pts); if (!pk) { pk = JSON.stringify(it.pts); roughPts.set(it.pts, pk); }
    const key = `${pk}|${r}|${rN}|${it.rough}|${G}|${it.coarse ? 1 : 0}`;
    const was = roughKept.get(key); if (was) { roughKept.delete(key); roughKept.set(key, was); return was; }
    const step = 0.2 * G; const C = [it.pts[0]]; // (a dab every fifth of a square: the teeth are no smaller)
    for (let i = 1; i < it.pts.length; i++) { const [x0, y0] = it.pts[i - 1]; const [x1, y1] = it.pts[i]; const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step)); for (let j = 1; j <= n; j++) C.push([x0 + ((x1 - x0) * j) / n, y0 + ((y1 - y0) * j) / n]); }
    const N = Math.max(12, Math.min(200, Math.ceil((2 * Math.PI * rN) / ((it.coarse ? 0.2 : 0.1) * G))));
    const cs = new Float64Array(N); const sn = new Float64Array(N); for (let j = 0; j < N; j++) { cs[j] = Math.cos((j / N) * Math.PI * 2); sn[j] = Math.sin((j / N) * Math.PI * 2); }
    const p = new Path2D();
    for (const [cx, cy] of C) {
      for (let j = 0; j < N; j++) {
        const rr = Math.max(r * 0.3, r + G * roughAt((cx + cs[j] * rN) / G, (cy + sn[j] * rN) / G, aB, aF, !!it.coarse)); // (the noise where the stroke's own outline is, also for a halo drawn wider)
        if (j) p.lineTo(cx + cs[j] * rr, cy + sn[j] * rr); else p.moveTo(cx + cs[j] * rr, cy + sn[j] * rr);
      }
      p.closePath();
    }
    roughKept.set(key, p);
    if (roughKept.size > 80) roughKept.delete(roughKept.keys().next().value);
    return p;
  }
  // (T is a shift and a size, never a turn: the kept path is laid into the picture's dots as a whole. A copy of the
  // path is moved, not the canvas, so a floor's tile pattern used as the paint stays where it lies)
  function roughStroke(g, it, T, style) {
    const o = T(0, 0); const ux = T(1, 0); const uy = T(0, 1);
    const q = new Path2D(); q.addPath(roughPath(it), new DOMMatrix([ux[0] - o[0], ux[1] - o[1], uy[0] - o[0], uy[1] - o[1], o[0], o[1]]));
    g.save(); g.fillStyle = style;
    g.fill(q, 'nonzero'); // (every dab goes round the same way: together they are one area)
    g.restore();
  }
  // corridors and brush strokes are drawn as thick lines
  function stroke(g, it, T, k, style) {
    if (it.shape === 'brush' && it.rough > 0) { roughStroke(g, it, T, style); return; }
    const P = it.pts.map(([x, y]) => T(x, y));
    g.save();
    g.lineWidth = Math.max(1, it.r * 2 * k);
    g.lineCap = it.shape === 'path' ? 'square' : 'round'; g.lineJoin = it.shape === 'path' ? 'miter' : 'round'; g.miterLimit = 3;
    g.strokeStyle = style;
    g.beginPath();
    if (P.length === 1) { g.moveTo(P[0][0], P[0][1]); g.lineTo(P[0][0] + 0.01, P[0][1]); } else P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    g.restore();
  }
  // fill (or erase) one area/cut with a style
  function paintArea(g, it, T, k, style, erase) {
    g.save();
    if (erase) g.globalCompositeOperation = 'destination-out';
    if (it.shape === 'path' || it.shape === 'brush') stroke(g, it, T, k, erase ? '#000' : style);
    else { g.fillStyle = erase ? '#000' : style; g.fill(shapePath(it, T)); }
    g.restore();
  }
  // Beta 3.29: a Fade floor's tile goes on beyond its edge (the shaders fade it out there): the area grown by R dots
  const FADE_R = 1.7; // (squares: a little more than the fade's square and a half)
  // Beta 3.43: the effects that can be drawn over floors (kind 'live'), and the colours a painted grass can have
  const LIVE_FX = [
    { id: 'grass', label: 'Grass', icon: 'plant', color: 'rgba(96,160,60,0.5)', tip: 'Blades that wave in the map\'s wind, in the colour of the floor under them or one you pick' },
    { id: 'water', label: 'Water', icon: 'droplet', color: 'rgba(50,140,170,0.5)', tip: 'The floor becomes the bed of moving water' },
    { id: 'wet', label: 'Wet floor', icon: 'droplet-half-2', color: 'rgba(70,120,160,0.45)', tip: 'Water stands in the joints between the tiles and floods some of them' }, // (6 Dec 2026, see wetMask)
    { id: 'lava', label: 'Ember glow', icon: 'flame', color: 'rgba(230,90,20,0.5)', pic: 'ember', tip: 'What is red-hot in the floor glows, pulses and throws embers' }, // (Beta 3.65: one name with Effects → Elements; pic: its picture there, where it differs from the id)
    { id: 'shimmer', label: 'Shimmer', icon: 'sparkles', color: 'rgba(120,220,255,0.45)', tip: 'Bright spots in the floor shine, each in its own rhythm' },
    { id: 'pulse', label: 'Pulse', icon: 'activity-heartbeat', color: 'rgba(200,120,255,0.45)', tip: 'Bright spots shine and breathe together, all over the map' },
    { id: 'ripple', label: 'Ripple', icon: 'target', color: 'rgba(255,220,120,0.45)', tip: 'Bright spots light up in rings that run outward from the middle of what you draw' },
  ];
  const LIVE_SOFT = 0.2; // squares: how soft an effect's edge is when it was drawn soft
  const RIPPLE_MAX = 16; // squares: how far from its middle a ripple's rings are told apart
  function paintHalo(g, it, T, k, style, R) {
    g.save();
    if (it.shape === 'path' || it.shape === 'brush') stroke(g, { ...it, shape: 'brush', r: it.r + R / k, rr: it.r, rough: it.shape === 'brush' ? it.rough : 0 }, T, k, style); // (rr: a jagged stroke's halo follows its teeth)
    else { const p = shapePath(it, T); g.fillStyle = style; g.strokeStyle = style; g.lineWidth = 2 * R; g.lineJoin = 'round'; g.fill(p); g.stroke(p); }
    g.restore();
  }
  // wall lines and pillars
  function paintSolid(g, it, T, k, style, erase) {
    g.save();
    if (erase) g.globalCompositeOperation = 'destination-out';
    g.fillStyle = g.strokeStyle = erase ? '#000' : style;
    if (it.kind === 'line') {
      const P = it.pts.map(([x, y]) => T(x, y));
      g.lineWidth = Math.max(1, it.w * k); g.lineCap = 'square'; g.lineJoin = 'miter'; g.miterLimit = MITER;
      if (isRing(it)) P.pop();
      g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (P.length < it.pts.length) g.closePath(); g.stroke();
    } else if (it.kind === 'pillar') {
      const [x, y] = T(it.pts[0][0], it.pts[0][1]); const r = it.r * k;
      g.beginPath();
      if (it.round) g.arc(x, y, r, 0, Math.PI * 2); else g.rect(x - r, y - r, 2 * r, 2 * r);
      g.fill();
    } else if (it.kind === 'block') { // (Beta 3.36: the walls' details) a block of wall turned along u (half a long, b across)
      const [x, y] = T(it.c[0], it.c[1]); const [ux, uy] = it.u;
      g.beginPath(); g.save(); g.translate(x, y); g.transform(ux, uy, -uy, ux, 0, 0); g.rect(-it.a * k, -it.b * k, 2 * it.a * k, 2 * it.b * k); g.restore(); g.fill();
    }
    g.restore();
  }
  // Beta 3.36: the walls' details, made from the drawing (Glinn: "slightly thicker walls in the corner, like a corner
  // pillar; around the doors a little thicker part; around the window a little ledge"): a pillar at each corner of a
  // room's built walls (out and in) and at each bend of a full-height wall line, a thicker block each side of a door or
  // portcullis, a low sill under a window on the room's side. In the picture only: walking and sight stay as drawn.
  let decorMemo = new WeakMap(); // (one list for the base and all the sharp tiles of a picture: new for each bake)
  function wallDecor(os, g) {
    const was = decorMemo.get(os); if (was && was.g === g) return was.out;
    const out = []; decorMemo.set(os, { g, out }); const seen = new Set();
    const floorAt = (x, y) => !!areaAt(os, x, y);
    const add = (b) => { const key = `${Math.round(b.c[0] / g * 20)},${Math.round(b.c[1] / g * 20)},${b.a},${b.b}`; if (!seen.has(key)) { seen.add(key); out.push(b); } };
    const pillar = (x, y, half, mat, h) => add({ kind: 'block', c: [x, y], u: [1, 0], a: half, b: half, mat, h, piece: 'cap' });
    for (const it of os.items) {
      if (it.kind === 'area' && it.edge === 'walls' && (it.shape === 'rect' || it.shape === 'poly')) {
        const v = it.shape === 'rect' ? (() => { const [[x1, y1], [x2, y2]] = it.pts; return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]; })() : it.pts;
        const e = 0.1 * g; const W = (edgeW(it) / 2) * g;
        for (const [x, y] of v) {
          const q = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => [sx, sy, floorAt(x + sx * e, y + sy * e)]);
          const fl = q.filter((z) => z[2]); const em = q.filter((z) => !z[2]);
          if (fl.length === 1) pillar(x - fl[0][0] * W, y - fl[0][1] * W, W + 0.09 * g, it.mat || 'stone_wall', 1.1); // (a corner out)
          else if (fl.length === 3) pillar(x + em[0][0] * W, y + em[0][1] * W, W + 0.09 * g, it.mat || 'stone_wall', 1.1); // (a corner in)
        }
      }
      if (it.kind === 'line' && (it.h || 1) >= 1) {
        const w2 = it.w / 2;
        it.pts.forEach(([x, y], i) => { if (i > 0 && (i < it.pts.length - 1 || isRing(it))) pillar(x, y, w2 + 0.09 * g, it.mat || 'stone_wall', 1.1); });
      }
    }
    for (const d of os.doors) {
      if (d.door === 2) continue;
      const pl = placeOf(os, d, g); if (!pl.line && (!pl.side || pl.bandFloor)) continue;
      const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1); if (!L) continue;
      const ux = (d.x2 - d.x1) / L; const uy = (d.y2 - d.y1) / L; const nx = -uy; const ny = ux;
      const cx = (d.x1 + d.x2) / 2 + nx * pl.off; const cy = (d.y1 + d.y2) / 2 + ny * pl.off;
      if (d.kind === 'window') { // (a sill on the room's side; a wall line: both sides)
        // (Glinn, 5 Dec 2026, mockup B) the sill inside as before; outside a smaller lip, so a window shows from
        // there too; and at each end a block from lip to sill, the window's stops, so the three read as one piece
        const SILL = 0.12; const LIP = 0.07; const inSd = pl.line ? 0 : -pl.side;
        for (const sd of pl.line ? [1, -1] : [-pl.side, pl.side]) {
          const th = pl.line || sd === inSd ? SILL : LIP;
          const o = pl.thick / 2 - 0.01 * g + (th / 2) * g;
          add({ kind: 'block', c: [cx + nx * sd * o, cy + ny * sd * o], u: [ux, uy], a: L / 2 + (th === SILL ? 0.06 : 0.03) * g, b: (th / 2) * g, mat: pl.mat, h: 0.35, piece: 'sill' });
        }
        const span = pl.thick / 2 + (pl.line ? SILL : (SILL + LIP) / 2) * g; const mid = pl.line ? 0 : inSd * ((SILL - LIP) / 2) * g;
        for (const sd of [-1, 1]) add({ kind: 'block', c: [cx + ux * sd * (L / 2 + 0.05 * g) + nx * mid, cy + uy * sd * (L / 2 + 0.05 * g) + ny * mid], u: [ux, uy], a: 0.05 * g, b: span, mat: pl.mat, h: 1.1, piece: 'jamb' });
        continue;
      }
      const ja = 0.11 * g; // (half the block, along)
      for (const sd of [-1, 1]) add({ kind: 'block', c: [cx + ux * sd * (L / 2 + ja), cy + uy * sd * (L / 2 + ja)], u: [ux, uy], a: ja, b: pl.thick / 2 + 0.08 * g, mat: pl.mat, h: 1.1, piece: 'jamb' });
    }
    // (25 Nov 2026, Glinn) a pillar placed on a wall corner covers it entirely: the corner's own piece, which is
    // painted after everything drawn, lay on top of the pillar. It is left out where its middle is under a pillar.
    const posts = os.items.filter((it) => it.kind === 'pillar');
    if (posts.length) {
      const under = (b) => posts.some((p) => { const dx = Math.abs(b.c[0] - p.pts[0][0]); const dy = Math.abs(b.c[1] - p.pts[0][1]); return p.round ? Math.hypot(dx, dy) <= p.r : dx <= p.r && dy <= p.r; });
      for (let i = out.length - 1; i >= 0; i--) if (out[i].piece === 'cap' && under(out[i])) out.splice(i, 1);
    }
    return out;
  }
  // Beta 3.36: wall kits (tiles/walls/<material>/, made with Higgsfield from one layout sheet a material, so the pieces
  // match): pieces made for walls, laid along them instead of the material's square picture. run: capstones end to end
  // (4 × ½ squares, seamless), cap: a corner pillar's stone, jamb: a door block, end: a wall line's end, sill: a window's.
  // At 512 dots a square, lit evenly; the map's light and each stone's relief come from the picture's light.
  const KITS = new Set(['stone_wall', 'dark_stone_wall', ...WALLKITS.map((t) => t.id)]);
  // (25 Nov 2026) Rock and cliffs made of a wall kit. Rock and cliffs are painted from a material's square picture,
  // and the light step has five of those by their place (mtl0 to mtl4). The kits get a stack of pictures of their own
  // beside them (kitA, one layer for each kit this drawing uses on rock or a cliff, up to fifteen): a kit's square is
  // its run laid as courses a square high (kitSquare). A material's number in the paintings: 40 to 200 for the five,
  // 208 and up in steps of 3 for a kit's layer. A drawing without a kit on rock or a cliff has no number above 200
  // and is painted as before. Which layer a kit has changes no picture, so a tile's key need not know.
  // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too. Why set limits") The stack holds every picture
  // beyond the five that this drawing's walls, rock, cliffs, wall lines and pillars are made of: a kit on rock or a
  // cliff (its courses), any floor and the GM's own tiles (the tile repeated at its own size; kitSq says each layer's
  // squares). A kit on a wall keeps its pieces (paintKit), it needs no layer.
  function needsLayer(id, onWall) {
    if (typeof id !== 'string' || !id) return false;
    if (id.startsWith('own:')) return true;
    const t = byId.get(id); if (!t) return false;
    return t.kind === 'floor' || (!onWall && KIT_ONLY.has(id));
  }
  // the picture an own tile or a floor is (null: not known here, as an own tile not in the library)
  function layerSrc(id, lib) {
    if (id.startsWith('own:')) {
      const r = id.slice(4); const it = lib && lib.find((x) => x.rel === r || x.path === r);
      return it ? { url: it.url || UI.pathToUrl(it.path), squares: it.squares > 0 ? it.squares : 4, off: it.off || [0, 0] } : null;
    }
    const t = byId.get(id); if (!t || t.kind !== 'floor') return null;
    return tileInfo({ rel: relOf(t) }, lib);
  }
  function slotsOf(os, lib) {
    const kits = [];
    for (const it of (os && os.items) || []) {
      let mat = null; let onWall = false;
      if (it.kind === 'area' && (it.edge === 'rock' || it.edge === 'cliff' || it.edge === 'walls')) { mat = it.mat || DEFAULT_MAT[it.edge]; onWall = it.edge === 'walls'; }
      else if (it.kind === 'line' || it.kind === 'pillar') { mat = it.mat; onWall = true; }
      if (needsLayer(mat, onWall) && !kits.includes(mat) && kits.length < 15) kits.push(mat);
    }
    const sig = kits.map((id) => (id.startsWith('own:') ? `${id}@${(layerSrc(id, lib) || {}).url || '?'}` : id)).join(',');
    return { kits, sig, lib };
  }
  let slotNow = slotsOf(null); // (the drawing whose picture is being made)
  const matCodeOf = (id) => {
    const k = slotNow.kits.indexOf(id); if (k >= 0) return 208 + 3 * k;
    const i = MATERIALS.findIndex((m) => m.id === id); return (i < 0 ? 1 : i + 1) * 40; // (unknown, or a kit that is only walls here: Stone's)
  };
  const kitUrl = (mat, piece) => `${DIR}walls/${mat}/${piece}.webp`;
  const KIT_PIECES = ['run', 'cap', 'jamb', 'end', 'sill'];
  function kitsOf(os) {
    const mats = new Set();
    for (const it of os.items) {
      if (it.kind === 'area' && it.edge === 'walls' && KITS.has(it.mat || 'stone_wall')) mats.add(it.mat || 'stone_wall');
      if ((it.kind === 'line' || it.kind === 'pillar') && KITS.has(it.mat || 'stone_wall')) mats.add(it.mat || 'stone_wall');
    }
    return mats;
  }
  // a picture scaled well to w × h dots (halving first, as scaled does)
  function scaledTo(img, w, h) {
    let src = img; let sw = img.naturalWidth || img.width; let sh = img.naturalHeight || img.height;
    while (sw / 2 >= w * 1.05 && sh / 2 >= h * 1.05) {
      const c = document.createElement('canvas'); c.width = Math.round(sw / 2); c.height = Math.round(sh / 2);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
      if (src !== img) src.width = src.height = 0;
      src = c; sw = c.width; sh = c.height;
    }
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h);
    if (src !== img) src.width = src.height = 0;
    return c;
  }
  const kitKept = new Set(); // (wall pieces that were scaled once: their pictures need not be unpacked before a bake)
  function kitImg(loaded, pats, mat, piece, w, h) {
    const url = kitUrl(mat, piece); const im = loaded.get(url); if (!im) return null;
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    const gain = kitGain(mat);
    const key = `${url}@${w}x${h}${gain < 1 ? `*${gain}` : ''}`;
    if (!pats.has(key)) { pats.set(key, { cv: keptScaled(key, () => dimmed(scaledTo(im, w, h), gain)) }); kitKept.add(url); }
    return pats.get(key).cv;
  }
  const kitGain = (mat) => { const t = KIT_ONLY.get(mat); return t && t.gain > 0 && t.gain < 1 && !api.kitsAsRendered ? t.gain : 1; };
  const dimmed = (c, gain) => {
    if (gain < 1) { const q = c.getContext('2d'); q.globalCompositeOperation = 'source-atop'; q.fillStyle = `rgba(0,0,0,${(1 - gain).toFixed(3)})`; q.fillRect(0, 0, c.width, c.height); q.globalCompositeOperation = 'source-over'; }
    return c;
  };
  // a kit's run laid as a bond (two courses, the second moved by half a run): what a kit-only material shows where no
  // piece lies (a passage's or a brushed floor's walls, the corner of a slanted room)
  function kitBond(loaded, pats, mat, th) {
    const run = kitImg(loaded, pats, mat, 'run', th * 8, th); if (!run) return null;
    const key = `${kitUrl(mat, 'run')}@bond@${run.width}x${run.height}${kitGain(mat) < 1 ? `*${kitGain(mat)}` : ''}`;
    if (!pats.has(key)) {
      pats.set(key, { cv: keptScaled(key, () => {
        const c = document.createElement('canvas'); c.width = run.width; c.height = 2 * run.height; const q = c.getContext('2d');
        q.drawImage(run, 0, 0); q.drawImage(run, -run.width / 2, run.height); q.drawImage(run, run.width / 2, run.height);
        return c;
      }) });
    }
    return pats.get(key).cv;
  }
  // the outline of a room drawn as a rectangle, a shape or a round room (as corners, in map inches)
  function outlineOf(it, g) {
    if (it.shape === 'rect') { const [[x1, y1], [x2, y2]] = it.pts; return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]; }
    if (it.shape === 'poly') return it.pts;
    if (it.shape === 'round') {
      const [[x1, y1], [x2, y2]] = it.pts; const cx = (x1 + x2) / 2; const cy = (y1 + y2) / 2; const rx = Math.abs(x2 - x1) / 2; const ry = Math.abs(y2 - y1) / 2;
      const n = Math.max(16, Math.ceil((Math.PI * (rx + ry)) / (0.4 * g)));
      return Array.from({ length: n }, (_, i) => [cx + rx * Math.cos((i / n) * Math.PI * 2), cy + ry * Math.sin((i / n) * Math.PI * 2)]);
    }
    return null;
  }
  // the kits painted where their walls are (the light pass uses them for walls of those materials; others as before)
  const KIT_SEAM = 0.1; // (of the wall's width, at the floor)
  function paintKit(kg, os, T, k, loaded, pats, g, clip) {
    const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
    // a run of capstones from a to b, its outer face toward n (or centred on the line), `extra` longer at both ends
    const strip = (mat, a, b, nx, ny, thick, centred, shift, extra = 0, piece = 'run', ratio = 8) => {
      let [x1, y1] = T(a[0], a[1]); let [x2, y2] = T(b[0], b[1]);
      let len = Math.hypot(x2 - x1, y2 - y1); if (len < 1) return;
      const ux = (x2 - x1) / len; const uy = (y2 - y1) / len; const ex = extra * k;
      x1 -= ux * ex; y1 -= uy * ex; len += 2 * ex;
      const th = thick * k; const im = kitImg(loaded, pats, mat, piece, th * ratio, th); if (!im) return;
      const ang = Math.atan2(uy, ux);
      kg.save(); kg.translate(x1, y1); kg.rotate(ang);
      if (-Math.sin(ang) * nx + Math.cos(ang) * ny < 0) kg.scale(1, -1);
      const y0 = centred ? -th / 2 : 0;
      const pat = kg.createPattern(im, 'repeat-x'); pat.setTransform(new DOMMatrix().translate(-(shift % 1) * im.width, y0));
      kg.fillStyle = pat; kg.fillRect(0, y0, len, th);
      // (25 Nov 2026, Glinn: the dwarven walls of a room did not show all of their bronze) Where a room's wall meets
      // its floor the light draws a dark seam over the first tenth of the wall, and a rail along the run's edge was
      // lost in it (a wall line shows both of its rails). For the kits of 25 Nov the run is laid a second time from
      // there outward, a little narrower. Stone and Dark stone stay as they were.
      if (!centred && piece === 'run' && KIT_ONLY.has(mat) && !FENCE.has(mat)) {
        const y1 = KIT_SEAM * th; const p2 = kg.createPattern(im, 'repeat-x');
        p2.setTransform(new DOMMatrix().translate(-(shift % 1) * im.width, y1).scale(1, (th - y1) / im.height));
        kg.fillStyle = p2; kg.fillRect(0, y1, len, th - y1);
      }
      kg.restore();
    };
    // a piece over a block (half a along u, half b across)
    const block = (mat, piece, c, u, a, b, round) => {
      const im = kitImg(loaded, pats, mat, piece, 2 * a * k, 2 * b * k); if (!im) return;
      const [x, y] = T(c[0], c[1]); kg.save(); kg.translate(x, y); kg.transform(u[0], u[1], -u[1], u[0], 0, 0);
      if (round) { kg.beginPath(); kg.arc(0, 0, a * k, 0, Math.PI * 2); kg.clip(); }
      kg.drawImage(im, -a * k, -b * k, 2 * a * k, 2 * b * k); kg.restore();
    };
    const halo = (it, style) => { // (a passage with a thickness of its own: its ends square, or the kit did not reach the corners)
      const R = (edgeW(it) + 0.05) * g;
      if (it.ew && it.shape === 'path') stroke(kg, { ...it, r: it.r + R }, T, k, style); else paintHalo(kg, it, T, k, style, R * k);
    };
    const off = (it) => paintSolid(kg, it, T, k, '#000', true); // (another material: no kit under it)
    for (const it of os.items) {
      if (clip && !clip.only.has(it)) continue;
      if (it.kind === 'area' && it.edge === 'walls' && KIT_ONLY.has(it.mat)) { // (the bond under the pieces, half a square around the floor)
        if (FENCE.has(it.mat)) halo(it, FENCE_MARK);
        const bond = kitBond(loaded, pats, it.mat, Math.max(2, Math.round(edgeW(it) * g * k)));
        if (bond) { const [gx, gy] = T(0, 0); const pat = kg.createPattern(bond, 'repeat'); pat.setTransform(new DOMMatrix().translate(gx, gy)); halo(it, pat); }
      }
      if (it.kind === 'area' && it.edge === 'walls' && KITS.has(it.mat || 'stone_wall')) {
        const poly = outlineOf(it, g); if (!poly || poly.length < 3) continue;
        let A2 = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; A2 += p[0] * q[1] - q[0] * p[1]; });
        const sgn = A2 > 0 ? 1 : -1; const n = poly.length; const wide = edgeW(it) * g;
        const extra = it.shape === 'round' ? wide * Math.tan(Math.PI / n) : 0; // (a round room: no gaps between the runs)
        poly.forEach((p, i) => {
          const q = poly[(i + 1) % n]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!L) return;
          strip(it.mat || 'stone_wall', p, q, ((q[1] - p[1]) / L) * sgn, (-(q[0] - p[0]) / L) * sgn, wide, false, hash(p[0] / g, p[1] / g), extra);
        });
      } else if (it.kind === 'line') {
        if (!KITS.has(it.mat || 'stone_wall')) { off(it); continue; }
        if (FENCE.has(it.mat)) paintSolid(kg, it, T, k, FENCE_MARK, false);
        let run = 0; const pts = it.pts; const bends = bendsOf(it); const past = (i) => (bends[i] ? bends[i].past : 0);
        for (let i = 0; i + 1 < pts.length; i++) {
          const [a, b] = [pts[i], pts[i + 1]]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!L) continue;
          strip(it.mat || 'stone_wall', a, b, -(b[1] - a[1]) / L, (b[0] - a[0]) / L, it.w, true, run / (8 * it.w), Math.max(it.w / 2, past(i), past(i + 1)));
          run += L;
        }
        const ends = isRing(it) ? [] : [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]];
        for (const [e, nb] of ends) { if (!nb) continue; const L = Math.hypot(e[0] - nb[0], e[1] - nb[1]); if (!L) continue; block(it.mat || 'stone_wall', 'end', e, [(e[0] - nb[0]) / L, (e[1] - nb[1]) / L], it.w / 2, it.w / 2); }
      } else if (it.kind === 'pillar') {
        if (!KITS.has(it.mat || 'stone_wall')) { off(it); continue; }
        if (FENCE.has(it.mat)) paintSolid(kg, it, T, k, FENCE_MARK, false);
        block(it.mat || 'stone_wall', 'cap', it.pts[0], [1, 0], it.r, it.r, it.round);
      }
    }
    for (const b of wallDecor(os, g)) {
      if (clip && !blockNear(b, clip)) continue;
      if (!KITS.has(b.mat)) { off(b); continue; }
      if (FENCE.has(b.mat)) paintSolid(kg, b, T, k, FENCE_MARK, false);
      if (b.piece === 'sill') { const [ux, uy] = b.u; strip(b.mat, [b.c[0] - ux * b.a, b.c[1] - uy * b.a], [b.c[0] + ux * b.a, b.c[1] + uy * b.a], -uy, ux, 2 * b.b, true, 0, 0, 'sill', 768 / 72); }
      else block(b.mat, b.piece, b.c, b.u, b.a, b.b);
    }
  }
  const stairsBox = (it, T) => { const [a, b] = it.pts.map(([x, y]) => T(x, y)); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]; };

  // ---------- the picture's box: whole squares around what was drawn, plus a margin; its dots a square ----------
  const DENS_BLOCK = 8; // (squares)
  const DOTS_MAX = 30e6; const SIDE_MAX = 8192; // (what a picture may be at the very most: see the end of boxOf)
  const DENS_LADDER = [200, 176, 155, 136, 120, 106, 93, 82, 80, 72, 63, 56, 49, 43, 38, 33, 29, 26, 23, 20, 18, 16];
  function boxOf(map) {
    gridG = (map && map.grid && map.grid.size) || 1; // (XA4: a jagged stroke's teeth are measured in squares)
    const os = map.os; const grid = map.grid;
    for (const it of os.items) if (it.rough > 0) gridOf.set(it.pts, gridG);
    const g = grid.size || 1; const ox = grid.ox || 0; const oy = grid.oy || 0;
    const b = bounds(os);
    if (!b) return null;
    const room = Math.max(MARGIN, ...os.items.map((it) => (it.kind === 'area' && it.ew && it.edge === 'rock' ? Math.ceil(edgeW(it) + 0.6) : 0))); // (1 Jan 2027: thick rock reaches further out)
    const sx0 = Math.floor((b[0] - ox) / g) - room; const sy0 = Math.floor((b[1] - oy) / g) - room;
    const sx1 = Math.ceil((b[2] - ox) / g) + room; const sy1 = Math.ceil((b[3] - oy) / g) + room;
    const nsx = sx1 - sx0; const nsy = sy1 - sy0;
    // Speed 1 (WA2): the dots a square of a big drawing follow its outline, and they are part of every tile's key. They
    // were worked out to the last dot, so on a drawing over about 44 x 31 squares every room at the edge changed them
    // and with them every tile (measured: 45 of 45 made again). Now the outline counts in blocks of 8 squares and the
    // dots a square come from a ladder with steps of about 12 %: a drawing has to grow by about a quarter before they
    // change. And the picture the map has keeps its own (densHas) while they are not more than 12 % over what fits
    // (a quarter more dots than the limit at most) and not more than a quarter under it: a drawing grows by a quarter
    // to a half before every tile is made again, once.
    const area = Math.ceil(nsx / DENS_BLOCK) * DENS_BLOCK * Math.ceil(nsy / DENS_BLOCK) * DENS_BLOCK;
    const rung = (v) => DENS_LADDER.find((x) => x <= v) || 16;
    const fits = Math.sqrt(MAX_PX / (nsx * nsy)); const fitsSharp = Math.sqrt(SHARP_MAX / (nsx * nsy));
    const stays = (has, fit, top) => has >= 16 && has <= top && has <= fit * 1.12 && has >= fit * 0.75;
    const P = Math.max(16, Math.min(PX, rung(Math.sqrt(MAX_PX / area))));
    let sharp = null;
    if (sharpWant) {
      let PH = Math.min(sharpWant, rung(Math.sqrt(SHARP_MAX / area)));
      if (PH < sharpWant && densHas && stays(densHas.sharpP, fitsSharp, sharpWant)) PH = densHas.sharpP; // (only where the limit decides, not the wish)
      // (a tile: at most 1000 dots across. Beta 3.31, was 1600: a change re-makes fewer dots)
      if (PH >= P * 1.2) sharp = { P: PH, ts: Math.max(4, Math.floor(1000 / PH)) };
    }
    // Beta 3.31: with sharp tiles on top the base is only the light, the distances and the picture shown while they
    // come: it is made with half the dots a square from the start (it was made in full and then halved)
    let PB = sharp ? Math.max(16, Math.round(P / 2)) : P;
    if (densHas && stays(densHas.P, sharp ? fits / 2 : fits, sharp ? PX / 2 : PX)) PB = densHas.P;
    // 26 Nov 2026: a drawing from before the maximum size (mapstate OS_MAX: 300 squares a side) can be far larger than
    // any picture the graphics card or the memory can hold at 16 dots a square (1032 x 838 squares: 225 million dots,
    // and 16608 across where the card ends at 16384). Such a drawing gets fewer dots a square, so its picture stays
    // under DOTS_MAX and SIDE_MAX: coarse, but there. A drawing of the maximum size needs 24 million dots and 4896
    // across, so nothing changes for it.
    if (nsx * nsy * PB * PB > DOTS_MAX || Math.max(nsx, nsy) * PB > SIDE_MAX) {
      PB = Math.max(2, Math.floor(Math.min(Math.sqrt(DOTS_MAX / (nsx * nsy)), SIDE_MAX / Math.max(nsx, nsy))));
      sharp = null;
    }
    return { g, ox, oy, sx0, sy0, sx1, sy1, nsx, nsy, P: PB, sharp };
  }

  // ---------- a fingerprint of what the picture depends on ----------
  function fingerprint(s) {
    let h1 = 0x811c9dc5; let h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13); }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }
  const tileKeys = (items, lib, flat) => { // (4.1, flat: a floor of hexes lies the other way on hex columns; no other floor asks)
    const tiles = new Set();
    for (const it of items) if (it.tile) { const t = tileInfo(it.tile, lib); tiles.add(`${it.tile.rel || it.tile.path}=${t ? `${t.squares}@${t.off}${t.hex ? (flat ? '|columns' : '|rows') : ''}${t.v ? `|v${t.v}` : ''}` : '?'}`); } // (v: its picture was made anew, so what is painted with it is too)
    // (9 Dec 2026) walls and the like made of a floor or an own tile: that tile's picture and size too
    for (const it of items) if (typeof it.mat === 'string' && (it.mat.startsWith('own:') || (byId.get(it.mat) || {}).kind === 'floor')) { const t = layerSrc(it.mat, lib); tiles.add(`mat:${it.mat}=${t ? `${t.url}@${t.squares}@${t.off}` : '?'}`); }
    return [...tiles].sort();
  };
  const noWas = (k, v) => (k === 'was' ? undefined : v); // (which floor it was on the other kind of grid paints nothing)
  function hash(map, lib) {
    api.hashCount++; // (for the self-test)
    const t = map.os.turn; map = upright(map);
    const os = map.os; const bx = boxOf(map);
    const sharp = bx && bx.sharp ? [bx.sharp.P, bx.sharp.ts] : 0;
    return fingerprint(JSON.stringify([os.items, os.doors.map(noLeaf), os.sun, shadowKey(os), os.sight, map.grid.size, map.grid.ox, map.grid.oy, tileKeys(os.items, lib, flatOf(map)), sharp, VERSION, ...(map.hole ? ['hole'] : []), ...(t ? [['turn', t.q, t.x, t.y]] : [])], noWas)); // (15 Dec 2026: a floor with a floor below has its own picture)
  }
  // Beta 3.31: how far a change of each thing can change the picture around it, in squares (it was 6.6 for every
  // floor). Outside a floor: what its edge builds there (any floor's edge may take the place: the widest counts) and
  // the shadows; through mixing: its own soft line, and that of any mixing floor drawn after it that it touches (three of
  // its blurs, and the square; floors drawn before it do not look at it).
  const EDGE_REACH = { walls: 0.65, rock: 3.0, cliff: 3.2, ledge: 0.3, fade: 1.8 };
  const edgeReach = (it) => (it.ew && EDGE_W[it.edge] ? edgeW(it) + (it.edge === 'rock' ? 0.7 : 0.2) : EDGE_REACH[it.edge] ?? 3.2);
  const mixes = (it) => (it.kind === 'area' && it.mixW > 0) || it.kind === 'paint'; // (Beta 3.40: at any height, with the floors at the same one)
  function reaches(os, g) {
    const S = shadowOf(os); const light = Math.max(0.7, S.tan ? 2.2 / S.tan : 0, S.all > 0 ? 2.7 : 0);
    // Speed 1 (WA7): the widest edge among the floors near a thing counts (within twice that edge and the shadows), not
    // the widest on the whole map: one rock or cliff floor in a corner made every edit anywhere reach 4 to 6 squares
    const areas = os.items.filter((it) => it.kind === 'area').map((it) => ({ it, box: itemBox(it), e: edgeReach(it) }));
    const edgeNear = (it, b) => {
      let e = 0;
      for (const a of areas) {
        if (a.e <= e) continue;
        const p = (2 * a.e + light + 0.3) * g;
        if (a.it === it || (a.box[0] - p < b[2] && a.box[2] + p > b[0] && a.box[1] - p < b[3] && a.box[3] + p > b[1])) e = a.e;
      }
      return e;
    };
    const mixers = []; os.items.forEach((it, n) => { if (mixes(it)) mixers.push({ n, box: itemBox(it), pad: (it.kind === 'paint' ? 1.2 * (it.mixW != null ? it.mixW : it.r / g) : 1.35 * it.mixW) + 0.85 }); });
    const out = new Map();
    os.items.forEach((it, n) => {
      if (it.kind === 'line' || it.kind === 'pillar') { out.set(it, light + 0.4); return; }
      if (it.kind === 'live') { out.set(it, 0); return; }
      const b = itemBox(it); let mix = 0;
      for (const m of mixers) { const p = m.pad * g; if (m.n >= n && m.pad > mix && m.box[0] - p < b[2] && m.box[2] + p > b[0] && m.box[1] - p < b[3] && m.box[3] + p > b[1]) mix = m.pad; }
      out.set(it, Math.max(edgeNear(it, b) + light, mix) + 0.3);
    });
    return out;
  }
  const noHalo = (k, v) => (k === 'was' || k === 'halo' ? undefined : v); // (halo: only where it shows, see tileKey)
  const itemKeys = new WeakMap(); // (a thing's own fingerprint, worked out once: tiles ask for it again and again)
  const itemKey = (it) => { let h = itemKeys.get(it); if (!h) { h = fingerprint(JSON.stringify(it, noHalo)); itemKeys.set(it, h); } return h; };
  // one sharp tile's key: what lies near it (in drawing order), the light, the grid, the dots a square
  const shadowKey = (os) => { const S = shadowOf(os); return [S.len, S.all]; };
  const noLeaf = (d) => { const { leaf, ...rest } = d; return rest; }; // (Beta 3.33: the leaf is drawn live)
  // the things and doors that can change one tile's picture. Speed 2 (WB3): they are also the only ones painted for it
  // (every tile painted every thing of the whole map)
  function tileNear(map, bx, c, r) {
    const os = map.os; const { g, ox, oy, sharp } = bx;
    if (!bx.reach) { bx.reach = reaches(os, g); bx.boxes = new Map(os.items.map((it) => [it, itemBox(it)])); }
    const x0 = ox + c * sharp.ts * g; const y0 = oy + r * sharp.ts * g; const x1 = x0 + sharp.ts * g; const y1 = y0 + sharp.ts * g;
    const near = (q, m) => q[0] < x1 + m && q[2] > x0 - m && q[1] < y1 + m && q[3] > y0 - m;
    const items = os.items.filter((it) => it.kind !== 'live' && near(bx.boxes.get(it), bx.reach.get(it) * g)); // (Beta 3.43: an effect drawn changes no tile's picture)
    const shows = items.some((it) => it.kind !== 'cut' && near(bx.boxes.get(it), (it.kind === 'area' && it.ew ? Math.max(REACH, edgeReach(it) + 0.4) : REACH) * g));
    const doors = os.doors.filter((d) => near([Math.min(d.x1, d.x2), Math.min(d.y1, d.y2), Math.max(d.x1, d.x2), Math.max(d.y1, d.y2)], HALO_SOLID * g)); // (a door opens a wall line)
    return { items, doors, shows, box: [x0, y0, x1, y1] };
  }
  function tileKey(map, lib, bx, c, r) {
    const os = map.os; const { g, ox, oy, sharp } = bx;
    const nr = tileNear(map, bx, c, r);
    if (!nr.shows) return null; // (nothing shows here)
    const items = nr.items; const doors = nr.doors.map(noLeaf);
    // (27 Dec 2026: the hexes of a Fade floor's strip that lie in this tile. The whole strip in the floor's own key made every
    // sharp tile of a large floor anew with each stroke on it)
    const strip = []; const m = 1.2 * g;
    items.forEach((it, i) => { for (const h of it.halo || []) { const hs = (haloHexes.get(h) || []).filter(([x, y]) => x > nr.box[0] - m && x < nr.box[2] + m && y > nr.box[1] - m && y < nr.box[3] + m); if (hs.length) strip.push({ i, tile: h.tile, hs }); } });
    return fingerprint(JSON.stringify([items.map(itemKey), ...(strip.length ? [strip.map((h) => [h.i, h.tile, h.hs])] : []), doors, os.sun, shadowKey(os), g, ox, oy, tileKeys(strip.length ? [...items, ...strip] : items, lib, flatOf(map)), bx.P, sharp.P, sharp.ts, c, r, VERSION, ...(map.hole ? ['hole'] : []), ...(map.q ? [`q${map.q}`] : [])])); // (q: a turned drawing, see upright)
  }

  // ---------- WebGL 2 ----------
  let GLC = null;
  function gl2() {
    if (GLC === false) return null;
    if (GLC && !GLC.gl.isContextLost()) return GLC;
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
      if (!gl) { GLC = false; return null; }
      GLC = { gl, canvas: c, progs: new Map() };
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      GLC.buf = buf;
      return GLC;
    } catch { GLC = false; return null; }
  }
  const VS = `#version 300 es
in vec2 a; out vec2 v_uv; void main(){ v_uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;
  // Speed 2 (WB6): a program is handed to the graphics card (progStart: nothing waits) and asked for when it is first
  // used (prog: this waits if it is not built yet). warm() hands all of them over when a drawn map is opened, so the
  // first picture of the evening does not wait for them (measured: its light step took 0.74 s against 0.07 s after).
  function progStart(C, name, fs) {
    if (C.progs.has(name)) return C.progs.get(name);
    const { gl } = C;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const vs = sh(gl.VERTEX_SHADER, VS); const f = sh(gl.FRAGMENT_SHADER, fs);
    const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, f);
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    const out = { p, u: null, vs, f }; C.progs.set(name, out); return out;
  }
  function prog(C, name, fs) {
    const out = progStart(C, name, fs);
    if (out.u) return out;
    const { gl } = C; const { p } = out;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const why = [gl.getShaderInfoLog(out.vs), gl.getShaderInfoLog(out.f), gl.getProgramInfoLog(p)].filter(Boolean).join(' | ');
      C.progs.delete(name);
      throw new Error(`oldschool program ${name}: ${why}`);
    }
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    out.u = u; return out;
  }
  // every program by its name (filled in below, where they are written)
  const PROGS = {};
  function warm() {
    const C = gl2(); if (!C) return [];
    try { for (const [name, fs] of Object.entries(PROGS)) progStart(C, name, fs); C.gl.flush(); } catch (err) { console.error(err); }
    // (the materials' pictures are read, unpacked and halved meanwhile, one after the other)
    (async () => { for (const m of MATERIALS) { const url = DIR + m.file; const i = await image(url); if (SCALED.has(halfKey(url))) continue; if (i.decode) await i.decode(); halfOf(url, i); await new Promise((r) => setTimeout(r, 30)); } })().catch(() => {});
    return [...C.progs.keys()];
  }
  // Speed 3 (WC1, 1 Dec 2026): what Draw keeps between pictures for speed (the scaled tile and wall pictures, up to
  // 160 MB; the materials, wall kits and programs on the graphics card; the tile pictures read; the masks, sight walls
  // and living map) stayed for the whole session, also long after the last drawn map was closed: measured, the
  // graphics process held about 250 MB more after a big drawn map was removed. The tool lets it all go when no drawn
  // map has been open for a while (rest); the next picture makes what it needs again (the first one is slower).
  function rest() {
    SIGHT.clear(); liveMemo = null; MASKS.clear(); maskPx = 0;
    for (const e of SCALED.values()) e.cv.width = e.cv.height = 0;
    SCALED.clear(); scaledBytes = 0; kitKept.clear(); images.clear();
    if (GLC) { try { const lose = GLC.gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch { /* */ } GLC.canvas.width = GLC.canvas.height = 0; GLC = null; }
    api.rested++;
  }
  // (for the self-test) each program: 'ready', or 'started' while the graphics card still builds it
  function progsState() {
    const C = gl2(); if (!C) return null;
    const ext = C.gl.getExtension('KHR_parallel_shader_compile'); const out = {};
    for (const [name, o] of C.progs) out[name] = o.u || !ext || C.gl.getProgramParameter(o.p, ext.COMPLETION_STATUS_KHR) ? 'ready' : 'started';
    return out;
  }
  function tex(gl, w, h, src, { repeat = false, mip = false, nearest = false } = {}) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    return t;
  }
  function target(gl, w, h) {
    const t = tex(gl, w, h, null, { nearest: true });
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fb };
  }
  function run(C, P, w, h, fb, uniforms, textures) {
    const { gl } = C;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h);
    gl.useProgram(P.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, C.buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    let unit = 0;
    for (const [name, t] of Object.entries(textures || {})) { gl.activeTexture(gl.TEXTURE0 + unit); if (t && t.array) gl.bindTexture(gl.TEXTURE_2D_ARRAY, t.array); else gl.bindTexture(gl.TEXTURE_2D, t); if (P.u[name]) gl.uniform1i(P.u[name], unit); unit++; } // ({ array }: a stack of pictures, the kits')
    for (const [name, v] of Object.entries(uniforms || {})) {
      const loc = P.u[name]; if (!loc) continue;
      if (Array.isArray(v)) { if (v.length === 2) gl.uniform2f(loc, v[0], v[1]); else if (v.length === 3) gl.uniform3f(loc, v[0], v[1], v[2]); else if (v.length === 4) gl.uniform4f(loc, v[0], v[1], v[2], v[3]); else gl.uniform1fv(loc, v); } else gl.uniform1f(loc, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  // the heavy passes in bands of rows, with a breath in between: one huge draw can make a weak graphics card (or the
  // browser's watchdog) give up, and the screen stays smooth while the picture is made
  // The graphics card is given the work in portions, and the next one only when it has done the last (a fence): a
  // portion queued on top of another is done in one go, and one go that lasts too long makes the browser give up on
  // the graphics card (it happened on slow ones). The portion grows while the card keeps up easily.
  function pacer(gl) {
    let budget = 260000; let since = 0; let best = 1e9; // heavy dots between waits; the quickest answer so far
    return {
      band: (w) => Math.max(8, Math.floor(budget / Math.max(1, w))),
      async add(n) {
        since += n; if (since < budget) return;
        since = 0;
        const t0 = performance.now();
        const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
        try {
          for (let i = 0; i < 6000; i++) {
            const st = gl.clientWaitSync(f, 0, 0);
            if (st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED || st === gl.WAIT_FAILED) break;
            await new Promise((r) => setTimeout(r, i < 4 ? 0 : 4));
            if (gl.isContextLost()) throw new Error('the graphics card stopped');
          }
        } finally { gl.deleteSync(f); }
        const ms = performance.now() - t0;
        best = Math.min(best, ms); if (ms < 15 || ms < Math.min(150, best * 1.5)) budget = Math.min(budget * 2, 64e6); else if (ms > 300) budget = Math.max(40000, budget / 2);
      },
    };
  }
  async function runBands(C, P, w, h, fb, uniforms, textures, pace) {
    const { gl } = C;
    run(C, P, w, 0, fb, uniforms, textures); // (binds everything; draws nothing)
    gl.viewport(0, 0, w, h);
    gl.enable(gl.SCISSOR_TEST);
    try {
      for (let y = 0; y < h;) {
        const band = Math.min(pace.band(w), h - y);
        gl.scissor(0, y, w, band);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        y += band;
        await pace.add(w * band);
        if (gl.isContextLost()) throw new Error('the graphics card stopped');
      }
    } finally { gl.disable(gl.SCISSOR_TEST); }
  }

  // jump flooding: for every dot, the nearest seed (a dot where the mask says so) and how far it is. Coordinates are
  // kept in 8-bit channels (x in red and green, y in blue and alpha); 65535 means none yet.
  const FS_SEED = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o;
uniform sampler2D m; uniform vec2 size; uniform float ch; uniform float inv;
vec4 enc(vec2 p){ return vec4(floor(p.x/256.0), mod(p.x,256.0), floor(p.y/256.0), mod(p.y,256.0))/255.0; }
void main(){
  vec2 px = floor(v_uv * size);
  vec4 s = texelFetch(m, ivec2(px), 0);
  float v = ch < 0.5 ? s.a : (ch < 1.5 ? s.r : s.g);
  bool seed = inv > 0.5 ? v < 0.5 : v >= 0.5;
  o = seed ? enc(px) : vec4(1.0);
}`;
  const FS_JFA = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o;
uniform sampler2D j; uniform vec2 size; uniform float step;
vec2 dec(vec4 c){ c = floor(c * 255.0 + 0.5); return vec2(c.r*256.0 + c.g, c.b*256.0 + c.a); }
vec4 enc(vec2 p){ return vec4(floor(p.x/256.0), mod(p.x,256.0), floor(p.y/256.0), mod(p.y,256.0))/255.0; }
void main(){
  vec2 px = floor(v_uv * size);
  vec2 best = vec2(65535.0); float bd = 1e20;
  for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
    vec2 q = px + vec2(float(dx), float(dy)) * step;
    if (q.x < 0.0 || q.y < 0.0 || q.x >= size.x || q.y >= size.y) continue;
    vec2 s = dec(texelFetch(j, ivec2(q), 0));
    if (s.x > 65000.0) continue;
    float d = dot(s - px, s - px);
    if (d < bd) { bd = d; best = s; }
  }
  o = best.x > 65000.0 ? vec4(1.0) : enc(best);
}`;
  // 1 Jan 2027: where floors of different thickness lie near each other, a dot belongs to the floor whose wall or rock
  // reaches furthest over it, not to the nearest one (a thick room's wall was cut off halfway to a thinner neighbour)
  const FS_JFAW = FS_JFA.replace('uniform float step;', `uniform float step, P; uniform sampler2D attrT;\n${EDGE_T}
float more(vec2 s, vec2 px){ int e = int(floor(texelFetch(attrT, ivec2(s), 0).r * 255.0 / 40.0 + 0.5)); return e == 2 ? edgeAt(attrT, s, px, 2) - ${EDGE_W0.walls.toFixed(3)} : e == 3 ? edgeAt(attrT, s, px, 3) - ${EDGE_W0.rock.toFixed(3)} : 0.0; }`)
    .replace('float d = dot(s - px, s - px);', 'float d = s == px ? -1e20 : length(s - px) - more(s, px) * P;');
  async function flood(C, w, h, mask, ch, inv, pace, wide = null) { // (wide: { attrT, P })
    const jfa = (dst, src, step) => (wide ? run(C, prog(C, 'jfaw', FS_JFAW), w, h, dst.fb, { size: [w, h], step, P: wide.P }, { j: src.t, attrT: wide.attrT }) : run(C, prog(C, 'jfa', FS_JFA), w, h, dst.fb, { size: [w, h], step }, { j: src.t }));
    const { gl } = C;
    const A = target(gl, w, h); const B = target(gl, w, h);
    const pass = (w * h) / 6; // (a pass reads nine dots: lighter than the light and shade)
    run(C, prog(C, 'seed', FS_SEED), w, h, A.fb, { size: [w, h], ch, inv }, { m: mask });
    await pace.add(pass);
    let src = A; let dst = B;
    for (let s = 2 ** Math.ceil(Math.log2(Math.max(w, h))) / 2; s >= 1; s /= 2) {
      jfa(dst, src, s);
      [src, dst] = [dst, src];
      await pace.add(pass);
    }
    // (one more pass at step 1 smooths the last errors)
    jfa(dst, src, 1);
    await pace.add(pass);
    gl.deleteFramebuffer(src.fb); gl.deleteTexture(src.t); gl.deleteFramebuffer(dst.fb);
    return dst.t;
  }

  // the heights: floors at their level (a ledge's rim raised), built walls, rock and cliffs outside, wall lines and
  // pillars, stairs. Heights are in dots; stored as 16 bits (red, green) around 32768, with what the dot is in blue
  // (0 void, 1 floor, 2 wall band, 3 rock, 4 cliff, 5 wall line or pillar, 6 stairs, 7 ledge rim, 8 a Fade floor beyond its
// edge) and its material in alpha.
  const FS_HEIGHT = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o;
uniform sampler2D floorT, attrT, solidT, stairsT, outJ, inJ, solJ, kitT, mtl0, mtl1, mtl2, mtl3, mtl4;
uniform highp sampler2DArray kitA; uniform float kitSq[15];
uniform vec2 size; uniform float P; uniform vec2 org; uniform float matSq[5]; uniform float hasKit; uniform float hole; // (hole: a floor with a floor below, see shade)
int matIx(float b){ float v = b * 255.0; if (v > 204.0) return 5 + int(floor((v - 208.0) / 3.0 + 0.5)); return clamp(int(floor(v / 40.0 + 0.5)) - 1, 0, 4); } // (5 and up: a kit's layer)
vec2 dec(vec4 c){ c = floor(c * 255.0 + 0.5); return vec2(c.r*256.0 + c.g, c.b*256.0 + c.a); }
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 matCol(int i, vec2 px){ if (i >= 5) return texture(kitA, vec3((px - org) / (kitSq[min(i - 5, 14)] * P), float(i - 5))).rgb;
  vec2 uv = (px - org) / (matSq[i] * P);
  if (i == 0) return texture(mtl0, uv).rgb; if (i == 1) return texture(mtl1, uv).rgb; if (i == 2) return texture(mtl2, uv).rgb; if (i == 3) return texture(mtl3, uv).rgb; return texture(mtl4, uv).rgb; }
vec4 encH(float h, float kind, float m){ float v = clamp(h + 32768.0, 0.0, 65535.0); return vec4(floor(v/256.0)/255.0, mod(floor(v),256.0)/255.0, kind/255.0, m/255.0); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
${EDGE_T}
${ROCK_R}
void main(){
  vec2 px = floor(v_uv * size); ivec2 ip = ivec2(px);
  vec2 q = (px + 0.5 - org) / P; // (in squares from the grid's origin: the rock's roughness lies the same on every tile)
  vec4 fl = texelFetch(floorT, ip, 0); vec4 at = texelFetch(attrT, ip, 0); vec4 so = texelFetch(solidT, ip, 0); vec4 st = texelFetch(stairsT, ip, 0);
  vec4 kt = hasKit > 0.5 ? texelFetch(kitT, ip, 0) : vec4(0.0); bool gap = kt.a > 0.1 && kt.a < 0.5; // (5 Dec 2026: a fence stands here and its piece shows nothing: no wall)
  float LV = 0.35 * P;                       // one level up or down
  float inside = fl.a;
  vec2 so2 = dec(texelFetch(outJ, ip, 0)); float dOut = so2.x > 65000.0 ? 1e5 : length(so2 - px); // to the nearest floor
  vec2 si2 = dec(texelFetch(inJ, ip, 0)); float dIn = si2.x > 65000.0 ? 1e5 : length(si2 - px);   // to the nearest dot outside
  // what the nearest area is: its edge, material and level
  vec4 na = inside >= 0.5 || so2.x > 65000.0 ? at : texelFetch(attrT, ivec2(so2), 0);
  int edge = int(floor(na.r * 255.0 / 40.0 + 0.5));
  int mi = matIx(na.b);
  float level = (na.g * 255.0 - 128.0) / 30.0;
  float base = level * LV;
  float h; float kind; float m = float(mi);
  if (inside >= 0.5) {
    h = (at.g * 255.0 - 128.0) / 30.0 * LV; kind = 1.0;
    if (edge == 1) { // ledge: a rim of the floor itself along the edge, raised and rounded
      float r = 0.26 * P;
      if (dIn < r) { float t = clamp(dIn / r, 0.0, 1.0); h += 0.22 * P * sqrt(clamp((1.0 - t) * 3.0, 0.0, 1.0)) * smoothstep(0.0, 0.35, t); kind = 7.0; }
    }
    if (st.g > 0.5) { // stairs: steps up toward where they climb
      float steps = max(2.0, floor(st.b * 255.0 + 0.5));
      float rise = 1.0 + floor((1.0 - st.g) * 25.5 + 0.5); // (Beta 3.40: how many levels they climb)
      float si = min(floor(st.r * steps), steps - 1.0); // (Beta 3.37: the lowest step rises out of the floor, no edge where they meet)
      h = base + (si / steps + (si < 0.5 ? smoothstep(0.0, 0.8, fract(st.r * steps)) : 1.0) / steps) * LV * rise; kind = 6.0;
    }
  } else if (edge == 2) { // built walls: a band outside the floor
    float T = edgeAt(attrT, so2, px, 2) * P;
    if (dOut < T && !gap) { float bev = min(smoothstep(0.0, 0.07 * P, dOut + 0.5), smoothstep(0.0, 0.07 * P, T - dOut)); h = base + 1.6 * P * (0.82 + 0.18 * bev); kind = 2.0; }
    else { h = base - 2.0 * P; kind = 0.0; }
  } else if (edge == 3) { // solid rock around the floor, rough where it meets it and where it ends in darkness
    vec3 c = matCol(mi, px);
    float rough = noise(q / 0.35) * 0.18 * P + noise(q / 0.12) * 0.07 * P;
    float R = rockR(q, edgeAt(attrT, so2, px, 3), P);
    if (dOut > R) { h = base - 2.0 * P; kind = 0.0; }
    else {
      float rise = smoothstep(0.0, 0.3 * P + rough, dOut) * (1.0 - smoothstep(R - 0.35 * P, R, dOut) * 0.6);
      h = base + 1.4 * P * rise + lum(c) * 0.35 * P; kind = 3.0;
    }
  } else if (edge == 4) { // a cliff: rock falling away into darkness
    vec3 c = matCol(mi, px);
    if (dOut > 3.2 * P) { h = base - 3.0 * P; kind = 0.0; }
    else { h = base - dOut * 0.9 + lum(c) * 0.3 * P + noise(q / 0.4) * 0.15 * P; kind = 4.0; }
  } else if (edge == 5 && dOut < 1.6 * P) { // (Beta 3.29) Fade: the floor's tile beyond its edge, flat, fading out
    h = base; kind = 8.0;
  } else { // ledge: nothing beyond it but darkness
    h = base - 3.0 * P; kind = 0.0;
  }
  if (so.r > 0.5 && !gap) { // wall lines and pillars
    vec2 ss = dec(texelFetch(solJ, ip, 0)); float ds = ss.x > 65000.0 ? 1e5 : length(ss - px);
    float bev = smoothstep(0.0, 0.07 * P, ds);
    float sh = so.g * 255.0 / 100.0; // its height (1 = a full wall)
    h = max(h, (inside >= 0.5 ? (at.g * 255.0 - 128.0) / 30.0 * LV : base) + 1.6 * P * sh * (0.82 + 0.18 * bev)); kind = 5.0;
    m = float(matIx(so.b));
  }
  // (Beta 3.36) a wall kit's stones: their joints and worn edges lie lower
  if (hasKit > 0.5 && (kind == 2.0 || kind == 5.0) && kt.a > 0.5) h += (lum(kt.rgb) - 0.42) * 0.2 * P;
  o = encH(h, kind, m);
}`;

  // Beta 3.25, the 2D look (the same on the base and on the sharp tiles; q: squares from the grid's origin, P: dots a
  // square, d...: distances in dots)
  const LOOK = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
${EDGE_T}
${ROCK_R}
// floors not stamped: gentle light and dark patches; along walls and rock some grime, and a shadow where they meet
vec3 floorLook(vec3 c, vec2 q, float dIn, int edge, float P){
  float pa = noise(q / 3.7) * 0.6 + noise(q / 1.3 + 17.0) * 0.4;
  c *= 0.9 + 0.2 * pa;
  if (edge == 2 || edge == 3) {
    float gr = (1.0 - smoothstep(0.0, 0.75 * P, dIn)) * (0.55 + 0.45 * noise(q / 0.45 + 5.0));
    c = mix(c, c * vec3(0.70, 0.66, 0.62), gr * 0.5);
    c *= 0.6 + 0.4 * smoothstep(0.0, 0.13 * P, dIn);
  }
  if (edge == 4) c *= 1.0 + 0.14 * (1.0 - smoothstep(0.0, 0.07 * P, dIn)); // (a cliff's top edge catches the light)
  return c;
}
// built walls: their top's edge toward the floor a little lit, a dark line along their outer edge
vec3 wallLook(vec3 c, float dOut, float P, float T){
  c *= 1.0 + 0.3 * (1.0 - smoothstep(0.02 * P, 0.07 * P, dOut));
  c *= 0.42 + 0.58 * smoothstep(0.0, 0.05 * P, T * P - dOut);
  return c;
}
// Beta 3.28: a cliff that shows: a rough rock face falling away from the floor (bright at its top, in layers along the
// edge, half a square to a square wide, unevenly), then down into the dark over about a square
float cliffR(vec2 q, float P){ return (0.5 + 0.45 * noise(q / 0.8) + 0.2 * noise(q / 0.23)) * P; }
vec3 cliffCol(vec3 c, vec2 q, float dOut, float P, float light, vec3 dark){
  float R = cliffR(q, P); float t = clamp(dOut / R, 0.0, 1.0);
  float layers = 0.84 + 0.16 * sin(dOut / (0.06 * P) + noise(q / 0.45) * 7.0);
  vec3 f = c * layers * mix(1.2, 0.3, pow(t, 0.8)) * (0.6 + 0.4 * min(light, 1.1)) * (0.85 + 0.3 * noise(q / 0.14));
  return mix(f, dark, smoothstep(0.9 * R, R + 0.7 * P, dOut));
}
float cliffAlpha(vec2 q, float dOut, float P){ float R = cliffR(q, P); return hole > 0.5 ? 1.0 - smoothstep(0.7 * R, R + 0.1 * P, dOut) : 1.0 - smoothstep(R + 0.35 * P, R + 0.9 * P, dOut); } // (hole: its face, not its fall into the dark)
// Fade (Beta 3.28; 3.29 outward and softer): the floor's tile goes on beyond its edge and fades into the dark over a
// square and a half, on a soft curve, a little unevenly (not at the edge itself: no seam there)
float fadeOut(vec2 q, float dOut, float P){
  float d = dOut + (noise(q / 1.3) - 0.5) * 0.4 * P * smoothstep(0.0, 0.6 * P, dOut);
  float t = clamp(d / (1.5 * P), 0.0, 1.0);
  return exp(-2.8 * t * t) * (1.0 - smoothstep(0.75, 1.0, t)); // (gentle at the edge, a long tail, nothing at 1½)
}
`;
  // light, shadows and darker corners
  const FS_SHADE = `#version 300 es
precision highp float; in vec2 v_uv; layout(location = 0) out vec4 o; layout(location = 1) out vec4 o2;
uniform sampler2D hT, floorT, attrT, haloT, outJ, inJ, nearS, kitT, mtl0, mtl1, mtl2, mtl3, mtl4;
uniform highp sampler2DArray kitA; uniform float kitSq[15];
uniform float hasKit; uniform float hole;
uniform vec2 size; uniform float P; uniform vec2 org; uniform float matSq[5]; uniform vec3 L; uniform vec3 voidC; uniform float shT; uniform float shK; uniform float shA;
vec2 dec(vec4 c){ c = floor(c * 255.0 + 0.5); return vec2(c.r*256.0 + c.g, c.b*256.0 + c.a); }
${LOOK}
float K(vec2 p){ p = clamp(p, vec2(0.0), size - 1.0); return floor(texelFetch(hT, ivec2(p), 0).b * 255.0 + 0.5); }
float H(vec2 p){ p = clamp(p, vec2(0.0), size - 1.0); vec4 c = texelFetch(hT, ivec2(p), 0); return floor(c.r*255.0+0.5)*256.0 + floor(c.g*255.0+0.5) - 32768.0; }
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 matCol(int i, vec2 px){ if (i >= 5) return texture(kitA, vec3((px - org) / (kitSq[min(i - 5, 14)] * P), float(i - 5))).rgb;
  vec2 uv = (px - org) / (matSq[i] * P);
  if (i == 0) return texture(mtl0, uv).rgb; if (i == 1) return texture(mtl1, uv).rgb; if (i == 2) return texture(mtl2, uv).rgb; if (i == 3) return texture(mtl3, uv).rgb; return texture(mtl4, uv).rgb; }
void main(){
  vec2 px = floor(v_uv * size); ivec2 ip = ivec2(px);
  vec4 hc = texelFetch(hT, ip, 0);
  float kind = floor(hc.b * 255.0 + 0.5); int mi = int(floor(hc.a * 255.0 + 0.5));
  float h = H(px);
  vec4 fl = texelFetch(floorT, ip, 0);
  vec2 so2 = dec(texelFetch(outJ, ip, 0)); float dOut = so2.x > 65000.0 ? 1e5 : length(so2 - px);
  vec2 si2 = dec(texelFetch(inJ, ip, 0)); float dIn = si2.x > 65000.0 ? 1e5 : length(si2 - px);
  vec2 q = (px + 0.5 - org) / P;
  // what it looks like
  vec3 alb;
  if (kind == 1.0 || kind == 6.0 || kind == 7.0) alb = fl.rgb;
  else if (kind == 8.0) alb = floorLook(texelFetch(haloT, ip, 0).rgb, q, 1e5, 5, P);
  else if (kind == 0.0) alb = voidC;
  else if (hasKit > 0.5 && (kind == 2.0 || kind == 5.0) && texelFetch(kitT, ip, 0).a > 0.5) alb = texelFetch(kitT, ip, 0).rgb; // (Beta 3.36: a wall kit)
  else alb = matCol(mi, px);
  if (kind == 7.0) alb = alb * 1.12 + 0.025; // the ledge's rim: the floor, a little lighter
  int fe = int(floor(texelFetch(attrT, ip, 0).r * 255.0 / 40.0 + 0.5)); // (a floor's own edge)
  if (kind == 1.0 || kind == 6.0 || kind == 7.0) alb = floorLook(alb, q, dIn, fe, P);
  if (kind == 2.0) alb = wallLook(alb, dOut, P, edgeAt(attrT, so2, px, 2));
  if (kind == 5.0 && (K(px + vec2(1.5, 0.0)) != 5.0 || K(px - vec2(1.5, 0.0)) != 5.0 || K(px + vec2(0.0, 1.5)) != 5.0 || K(px - vec2(0.0, 1.5)) != 5.0)) alb *= 0.5; // (wall lines and pillars: a dark edge)
  // its slope: from the heights, plus the picture's own bumps on rock and walls
  float e = 1.5;
  float hx = H(px + vec2(e, 0.0)) - H(px - vec2(e, 0.0));
  float hy = H(px + vec2(0.0, e)) - H(px - vec2(0.0, e));
  float bump = (kind >= 2.0 && kind <= 5.0) ? 0.9 : 0.25;
  vec3 n = normalize(vec3(-hx / (2.0 * e), -hy / (2.0 * e), 1.0 / max(bump, 0.2)));
  float lam = max(dot(n, L), 0.0) / L.z;
  // shadows: does anything between here and the sun rise above the sun's ray? (Beta 3.25: their length of its own,
  // shT; soft further from what throws them, so their edges are not steps)
  float sh = 0.0;
  if (shT > 0.0) {
    vec2 d2 = normalize(L.xy); float reach = 2.2 * P / shT;
    for (int i = 1; i <= 56; i++) {
      float t = float(i) / 56.0; t = t * t * reach + 1.0;
      float above = H(px + d2 * t) - (h + t * shT);
      sh = max(sh, clamp(above / (1.5 + t * 0.3), 0.0, 1.0));
    }
  }
  // Beta 3.35: shadows all around (caves): every wall throws its shadow in every direction, as if lit from all sides:
  // a floor darker the nearer it is to a wall, rock, a wall line or a pillar (not at a drop: a ledge or a cliff)
  float sa = 0.0;
  if (shA > 0.0 && (kind == 1.0 || kind == 6.0 || kind == 7.0)) {
    float d = 1e5;
    if (dIn < 1e4) { vec2 beyond = si2 + normalize(si2 - px + vec2(1e-3)) * 2.0; if (H(beyond) > h + 2.0) d = dIn; }
    vec2 sn = dec(texelFetch(nearS, ip, 0)); if (sn.x < 65000.0) d = min(d, length(sn - px));
    float f = 1.0 - clamp(d / (1.8 * P), 0.0, 1.0); sa = pow(f, 1.6);
  }
  // darker where it is surrounded by what is higher
  float ao = 0.0; float rr = 0.3 * P;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236; float r = (i % 2 == 0) ? rr : rr * 2.2;
    ao += clamp((H(px + vec2(cos(a), sin(a)) * r) - h) / (0.9 * P), 0.0, 1.0);
  }
  ao = 1.0 - 0.45 * ao / 12.0;
  // Beta 3.39: a step between floors of different height shows on every side, not only where the sun's shadow falls
  // (Glinn: "the way shadows are cast makes it look like one side is normal"; of five ways tried on a test zone he took
  // all together): a soft dark at the foot of the step all around; the upper edge a little lit, and bevelled: lighter
  // where it looks at the sun, darker where it looks away; higher floors a touch lighter, lower ones darker
  float stepF = 1.0;
  if (kind == 1.0 || kind == 6.0 || kind == 7.0) {
    float LV = 0.35 * P;
    float own = kind == 6.0 ? h / LV : (texelFetch(attrT, ip, 0).g * 255.0 - 128.0) / 30.0; // (its height in levels; stairs by their steps)
    float foot = 0.0; float nearDn = 0.0; float dn = 0.0; vec2 dnDir = vec2(0.0);
    for (int k = 0; k < 4; k++) { // (four rings round the dot, to 0.46 squares: what is higher or lower there)
      float r = (k == 0 ? 0.05 : k == 1 ? 0.13 : k == 2 ? 0.27 : 0.46) * P;
      float u = 0.0; float d = 0.0;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 0.5236 + float(k) * 0.26; vec2 dir = vec2(cos(a), sin(a)); vec2 p2 = clamp(px + dir * r, vec2(0.0), size - 1.0);
        float k2 = K(p2); if (!(k2 == 1.0 || k2 == 6.0 || k2 == 7.0)) continue; // (floors only: walls and rock have their own look)
        float lv2 = k2 == 6.0 ? H(p2) / LV : (texelFetch(attrT, ivec2(p2), 0).g * 255.0 - 128.0) / 30.0;
        float dh = lv2 - own;
        if (dh > 0.5) u = max(u, min(dh, 3.0));
        if (dh < -0.5) { d = max(d, min(-dh, 3.0)); if (k <= 1) dnDir += dir; }
      }
      foot += (u > 0.0 ? 1.0 : 0.0) * (k == 0 ? 0.36 : k == 1 ? 0.3 : k == 2 ? 0.22 : 0.12) * (0.75 + 0.25 * min(u, 2.0));
      if (k == 0) nearDn = d;
      if (k <= 1) dn = max(dn, d);
    }
    float bevel = dn > 0.0 && length(dnDir) > 0.01 ? dot(normalize(dnDir), normalize(L.xy)) : 0.0; // (1: this edge looks at the sun)
    stepF = (1.0 - 0.38 * pow(clamp(foot, 0.0, 1.0), 1.15)) * (nearDn > 0.0 ? 1.14 : 1.0) * (dn > 0.0 ? 0.98 + 0.24 * bevel : 1.0) * (1.0 + 0.04 * clamp(own, -3.0, 3.0));
  }
  float light = (0.5 + 0.5 * lam) * (1.0 - shK * sh) * (1.0 - 0.65 * shA * sa) * ao * stepF;
  o2 = vec4(clamp(light * 0.5, 0.0, 1.0), 0.0, 0.0, 1.0); // (the light alone, halved: the sharp tiles take it)
  vec3 c = alb * light;
  // the cliff fades into darkness; beyond the drawing the picture is see-through (the table's own dark shows there)
  float a = 1.0;
  if (kind == 4.0) { c = cliffCol(alb, q, dOut, P, light, voidC); a = cliffAlpha(q, dOut, P); }
  if (kind == 8.0) a = fadeOut(q, dOut, P) * texelFetch(haloT, ip, 0).a;
  if (kind == 0.0) { c = voidC; a = 0.0; }
  o = vec4(clamp(c, 0.0, 1.0), a);
}`;

  // Beta 3.25: a sharp tile. The floors, wall lines and pillars are painted at its own size (sharp); what lies outside
  // the floors (walls, rock, cliffs) is worked out again here from the base's distances, and the light comes from the
  // base (it changes slowly, so it is smooth when stretched).
  const FS_SHARP = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o;
uniform sampler2D floorH, solidH, haloH, outJ, inJ, attrT, lightT, kitH, mtl0, mtl1, mtl2, mtl3, mtl4;
uniform highp sampler2DArray kitA; uniform float kitSq[15];
uniform float hasKit; uniform float hole;
int matIx(float b){ float v = b * 255.0; if (v > 204.0) return 5 + int(floor((v - 208.0) / 3.0 + 0.5)); return clamp(int(floor(v / 40.0 + 0.5)) - 1, 0, 4); } // (5 and up: a kit's layer)
uniform vec2 size; uniform vec2 tileO; uniform vec2 loSize; uniform vec2 orgLo; uniform float s; uniform float P; uniform float matSq[5]; uniform vec3 voidC; uniform vec3 L;
vec2 dec(vec4 c){ c = floor(c * 255.0 + 0.5); return vec2(c.r*256.0 + c.g, c.b*256.0 + c.a); }
${LOOK}
float SA(vec2 p){ return texelFetch(solidH, ivec2(clamp(p, vec2(0.0), size - 1.0)), 0).a; }
// (Beta 3.36) a wall kit's fine relief, from its picture's light and dark (as the rock's)
float KL(vec2 p){ return dot(texelFetch(kitH, ivec2(clamp(p, vec2(0.0), size - 1.0)), 0).rgb, vec3(0.299, 0.587, 0.114)); }
float kitRel(vec2 px, float P, vec3 L){
  float e = max(1.0, 0.01 * P); float d = 2.0 * e / P;
  float sx = 0.16 * (KL(px + vec2(e, 0.0)) - KL(px - vec2(e, 0.0))) / d; float sy = 0.16 * (KL(px + vec2(0.0, e)) - KL(px - vec2(0.0, e))) / d;
  vec3 n = normalize(vec3(-sx, -sy, 1.0 / 0.9)); return mix(1.0, 0.5 + 0.5 * max(dot(n, L), 0.0) / L.z, 0.35);
}
vec3 matCol(int i, vec2 q){ if (i >= 5) return texture(kitA, vec3(q / kitSq[min(i - 5, 14)], float(i - 5))).rgb;
  vec2 uv = q / matSq[i];
  if (i == 0) return texture(mtl0, uv).rgb; if (i == 1) return texture(mtl1, uv).rgb; if (i == 2) return texture(mtl2, uv).rgb; if (i == 3) return texture(mtl3, uv).rgb; return texture(mtl4, uv).rgb; }
void main(){
  vec2 px = floor(v_uv * size); ivec2 ip = ivec2(px);
  vec2 gh = px + 0.5 + tileO;  // this dot's middle, in sharp dots from the grid's origin
  vec2 q = gh / P;             // in squares
  vec2 lo = orgLo + gh / s;    // in the base's dots
  if (lo.x < 0.0 || lo.y < 0.0 || lo.x >= loSize.x || lo.y >= loSize.y) { o = vec4(voidC, 0.0); return; }
  vec4 fl = texelFetch(floorH, ip, 0); vec4 so = texelFetch(solidH, ip, 0);
  // the nearest floor and the nearest dot outside (in sharp dots), from the seeds of the base's four nearest dots
  float dOut = 1e5; vec2 sOut = vec2(-1.0); float dIn = 1e5;
  ivec2 b0 = ivec2(floor(lo - 0.5)); ivec2 lim = ivec2(loSize) - 1;
  for (int j = 0; j < 4; j++) {
    ivec2 n = clamp(b0 + ivec2(j & 1, j >> 1), ivec2(0), lim);
    vec2 a = dec(texelFetch(outJ, n, 0)); if (a.x < 65000.0) { float d = length(a + 0.5 - lo) * s; if (d < dOut) { dOut = d; sOut = a; } }
    vec2 b = dec(texelFetch(inJ, n, 0)); if (b.x < 65000.0) dIn = min(dIn, length(b + 0.5 - lo) * s);
  }
  vec4 here = texelFetch(attrT, clamp(ivec2(floor(lo)), ivec2(0), lim), 0);
  vec4 na = (fl.a >= 0.5 && here.a >= 0.5) || sOut.x < 0.0 ? here : texelFetch(attrT, ivec2(sOut), 0);
  int edge = int(floor(na.r * 255.0 / 40.0 + 0.5));
  int mi = matIx(na.b);
  // outside the floors: what the edge makes of it (as in the heights)
  vec3 cOut = voidC; float aOut = 0.0; float rel = 1.0;
  vec4 kt = hasKit > 0.5 ? texelFetch(kitH, ip, 0) : vec4(0.0);
  bool gap = kt.a > 0.1 && kt.a < 0.5; // (a fence's piece shows nothing here: no wall)
  if (edge == 2) { float T = edgeAt(attrT, max(sOut, 0.0), lo - 0.5, 2); if (dOut < T * P && !gap) { cOut = wallLook(kt.a > 0.5 ? kt.rgb : matCol(mi, q), dOut, P, T); aOut = 1.0; if (kt.a > 0.5) rel = kitRel(px, P, L); } }
  else if (edge == 3) {
    float R = rockR(q, edgeAt(attrT, max(sOut, 0.0), lo - 0.5, 3), P);
    if (dOut <= R) {
      cOut = matCol(mi, q); aOut = 1.0;
      // (Beta 3.31) the rock's fine relief, from its picture's own light and dark as in the heights: the base, at half
      // size now, carries only the broad light
      float e2 = 0.012;
      float sx = 0.35 * (dot(matCol(mi, q + vec2(e2, 0.0)) - matCol(mi, q - vec2(e2, 0.0)), vec3(0.299, 0.587, 0.114))) / (2.0 * e2);
      float sy = 0.35 * (dot(matCol(mi, q + vec2(0.0, e2)) - matCol(mi, q - vec2(0.0, e2)), vec3(0.299, 0.587, 0.114))) / (2.0 * e2);
      vec3 n = normalize(vec3(-sx, -sy, 1.0 / 0.9));
      rel = mix(1.0, 0.5 + 0.5 * max(dot(n, L), 0.0) / L.z, 0.7);
    }
  } else if (edge == 4) {
    if (dOut <= 3.2 * P) { cOut = matCol(mi, q); aOut = cliffAlpha(q, dOut, P); }
  } else if (edge == 5) { // (Beta 3.29) Fade: its tile beyond the edge, fading out
    if (dOut < 1.6 * P) { vec4 hc = texelFetch(haloH, ip, 0); aOut = fadeOut(q, dOut, P) * hc.a; cOut = floorLook(hc.rgb, q, 1e5, 5, P); }
  }
  // the floor (a ledge's rim a little lighter)
  vec3 cIn = fl.rgb;
  if (edge == 1 && dIn < 0.26 * P) cIn = cIn * 1.12 + 0.025;
  cIn = floorLook(cIn, q, dIn, edge, P);
  // the light, a little smoothed (its steps are the base's dots)
  vec2 lu = lo / loSize; vec2 e = 0.7 / loSize;
  float li = 2.0 * (2.0 * texture(lightT, lu).r + texture(lightT, lu + e).r + texture(lightT, lu - e).r + texture(lightT, lu + vec2(e.x, -e.y)).r + texture(lightT, lu + vec2(-e.x, e.y)).r) / 6.0;
  cOut = edge == 4 ? cliffCol(cOut, q, dOut, P, li, voidC) : cOut * li * rel;
  vec3 col = mix(cOut, cIn * li, fl.a); float a = mix(aOut, 1.0, fl.a);
  // wall lines and pillars: a dark edge, and a shadow at their foot
  int ms = matIx(so.b);
  float r1 = max(1.5, 0.025 * P); float r2 = max(2.0, 0.08 * P);
  float nIn = min(min(SA(px + vec2(r1, 0.0)), SA(px - vec2(r1, 0.0))), min(SA(px + vec2(0.0, r1)), SA(px - vec2(0.0, r1))));
  // (Beta 3.36: soft, round at the corners: how much of what lies around is wall; before, a hard band 0.08 squares wide
  // that showed as a grey box on light floors)
  if (so.a < 0.5) {
    float occ = 0.0;
    for (int i = 0; i < 12; i++) { float an = float(i) * 0.5236; vec2 d = vec2(cos(an), sin(an)); occ += SA(px + d * r2 * 0.45) * 0.6 + SA(px + d * r2) * 0.4; }
    col *= 1.0 - 0.42 * occ / 12.0;
  }
  if (so.a > 0.0 && !gap) { vec3 sc = (kt.a > 0.5 ? kt.rgb * kitRel(px, P, L) : matCol(ms, q)) * li; if (nIn < 0.5) sc *= 0.5; col = mix(col, sc, so.a); a = max(a, so.a); }
  o = vec4(clamp(col, 0.0, 1.0), a);
}`;

  // ---------- Beta 3.25: ground (water, lava, acid, swamp) ----------
  // Its surface is made here (a seamless painting four squares across, at the picture's dots a square); a dark rim
  // inside its edge makes it lie lower than the floor. The effect of the same kind moves on top (mapstate: syncGround).
  const GROUND = {
    water: { a: '#123b46', b: '#2c7482', hi: '#8fd6e0', alpha: 0.82 },
    lava: { a: '#2a0d06', b: '#4d1a0a', hi: '#ff7a22', hot: '#ffd36b', alpha: 1 },
    acid: { a: '#2c560d', b: '#6db02a', hi: '#c8f27a', alpha: 0.95 },
    swamp: { a: '#22281a', b: '#4a5428', hi: '#6f8a34', alpha: 0.95 },
  };
  const surfaces = new Map();
  function surface(kind, P) {
    const N = Math.max(64, Math.min(1024, Math.round(4 * P))); const key = `${kind}@${N}`;
    if (surfaces.has(key)) return surfaces.get(key);
    const L = GROUND[kind] || GROUND.water;
    // seamless value noise: random values on a grid that wraps, smoothly between
    const grid = (n, seed) => { const v = new Float32Array(n * n); let x = seed * 9301 + 49297; for (let i = 0; i < v.length; i++) { x = (x * 9301 + 49297) % 233280; v[i] = x / 233280; } return v; };
    const octs = [[4, grid(4, 1), 0.5], [8, grid(8, 2), 0.3], [16, grid(16, 3), 0.2]];
    const at = (u, v) => { let s = 0; for (const [n, g, w] of octs) { const x = u * n; const y = v * n; const i = Math.floor(x); const j = Math.floor(y); const fx = x - i; const fy = y - j; const sx = fx * fx * (3 - 2 * fx); const sy = fy * fy * (3 - 2 * fy); const G = (a, b) => g[((b % n) + n) % n * n + ((a % n) + n) % n]; s += w * ((G(i, j) * (1 - sx) + G(i + 1, j) * sx) * (1 - sy) + (G(i, j + 1) * (1 - sx) + G(i + 1, j + 1) * sx) * sy); } return s; };
    const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const A = hex(L.a); const B = hex(L.b); const HI = hex(L.hi); const HOT = L.hot ? hex(L.hot) : HI;
    const c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'); const img = g.createImageData(N, N); const d = img.data;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const n = at(x / N, y / N); const n2 = at(x / N + 0.37, y / N + 0.61);
        let col = A.map((v, i) => v + (B[i] - v) * Math.min(1, Math.max(0, (n - 0.25) * 1.8)));
        if (kind === 'lava') { const r = 1 - Math.abs(2 * n2 - 1); const t = Math.min(1, Math.max(0, (r - 0.8) / 0.17)); col = col.map((v, i) => v + ((t > 0.6 ? HOT : HI)[i] - v) * t); }
        else if (kind === 'water') { const t = Math.max(0, (n2 - 0.72) / 0.28) * 0.35; col = col.map((v, i) => v + (HI[i] - v) * t); }
        else { const t = Math.max(0, (n2 - 0.62) / 0.38) * 0.6; col = col.map((v, i) => v + (HI[i] - v) * t); }
        const o = (y * N + x) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    surfaces.set(key, c);
    if (surfaces.size > 12) surfaces.delete(surfaces.keys().next().value);
    return c;
  }
  function paintGround(fg, it, T, k, P, org) {
    const L = GROUND[it.preset] || GROUND.water;
    // worked on in a small painting of its own (its box, clipped to the picture)
    const q = itemBox(it); const a = T(q[0], q[1]); const b = T(q[2], q[3]); const pad = Math.ceil(P * 0.4);
    const x0 = Math.max(-pad, Math.floor(Math.min(a[0], b[0])) - pad); const y0 = Math.max(-pad, Math.floor(Math.min(a[1], b[1])) - pad);
    const x1 = Math.min(fg.canvas.width + pad, Math.ceil(Math.max(a[0], b[0])) + pad); const y1 = Math.min(fg.canvas.height + pad, Math.ceil(Math.max(a[1], b[1])) + pad);
    const w = x1 - x0; const h = y1 - y0; if (w < 1 || h < 1) return;
    const T2 = (x, y) => { const [u, v] = T(x, y); return [u - x0, v - y0]; };
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const Lc = mk(); const lg = Lc.getContext('2d'); const Mc = mk(); const mg = Mc.getContext('2d');
    const pat = lg.createPattern(surface(it.preset, P), 'repeat');
    const S = 4 * P / surface(it.preset, P).width; // (the painting spans four squares)
    pat.setTransform(new DOMMatrix().translate(org[0] - x0, org[1] - y0).scale(S));
    paintArea(lg, it, T2, k, pat, false);
    paintArea(mg, it, T2, k, '#fff', false);
    // darker toward its edge, inside: it lies lower than the floor
    const E = mk(); const eg = E.getContext('2d');
    eg.fillStyle = 'rgba(0,0,0,0.62)'; eg.fillRect(0, 0, w, h);
    eg.globalCompositeOperation = 'destination-out'; eg.filter = `blur(${Math.max(1, P * 0.16).toFixed(1)}px)`; eg.drawImage(Mc, 0, 0); eg.filter = 'none';
    lg.globalCompositeOperation = 'source-atop'; lg.drawImage(E, 0, 0);
    fg.save(); fg.globalAlpha = L.alpha; fg.drawImage(Lc, x0, y0); fg.restore();
    // a wet rim just outside
    fg.save(); fg.globalAlpha = 0.5; fg.globalCompositeOperation = 'source-atop';
    const R = mk(); const rg = R.getContext('2d'); rg.filter = `blur(${Math.max(1, P * 0.04).toFixed(1)}px)`; rg.drawImage(Mc, 0, 0); rg.filter = 'none';
    rg.globalCompositeOperation = 'source-in'; rg.fillStyle = 'rgba(0,0,0,0.5)'; rg.fillRect(0, 0, w, h);
    rg.globalCompositeOperation = 'destination-out'; rg.drawImage(Mc, 0, 0);
    fg.drawImage(R, x0, y0); fg.restore();
    for (const c of [Lc, Mc, E, R]) c.width = c.height = 0;
  }

  // ---------- Beta 3.27: floors that mix into the floor already there, by opacity alone ----------
  // Glinn's three rules, as one opacity mask for the new floor: (1) a soft line, 0 to 100 % across the edge as drawn,
  // over w dots (a paint stroke: its rim); (2) the line made uneven: a slow wave moves it in and out (mixU); (3) Tiled
  // (mixT; Beta 3.30, measured from his goal picture): near the line every square keeps the old floor as a soft patch
  // of its own, and the new floor runs along the joints between them. The mask is worked out at 16 dots a square and
  // stretched. Where there was no floor, a new floor is laid as drawn (a paint stroke adds none). In squares from the
  // grid's origin: the base and the sharp tiles agree.
  const h2 = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  const vnoise = (x, y) => {
    const i = Math.floor(x); const j = Math.floor(y); let fx = x - i; let fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = h2(i, j); const b = h2(i + 1, j); const c = h2(i, j + 1); const d = h2(i + 1, j + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  // Beta 3.31: a floor's mask is worked out once, in the grid's own dots (DQ a square, whatever the picture's size), and
  // kept: the base, every sharp tile and later pictures only stretch it. It is found again by the floor's shape and its
  // mixing, and the shapes of the floors drawn before it that it touches.
  const MASKS = new Map(); let maskPx = 0; const MASK_MAX = 24e6; // (dots kept in all; the oldest go first)
  const shapeKeys = new WeakMap(); const maskNow = new WeakMap();
  const shapeKey = (o) => { let h = shapeKeys.get(o); if (!h) { h = fingerprint(JSON.stringify([o.kind, o.shape, o.pts, o.r, o.mixW, o.mixU, o.mixT, o.rough || 0])); shapeKeys.set(o, h); } return h; };
  function mixArea(fg, it, T, k, P, org, pat, w, paintOnly, before) {
    const tm0 = performance.now();
    try {
      const W = fg.canvas.width; const H = fg.canvas.height;
      // (within one picture a floor is asked for again by every tile: its mask is at hand)
      let m0 = maskNow.get(it);
      if (!m0 || m0.items !== before.items || m0.n !== before.n || m0.flat !== before.flat) { m0 = { items: before.items, n: before.n, flat: before.flat, M: maskOf(it, T, k, P, org, w, paintOnly, before) }; maskNow.set(it, m0); }
      const M = m0.M;
      const ds = P / M.dq; // (picture dots a mask dot)
      // what is worked on: the mask's own box (the floor and the room its soft line takes) within the picture
      const x0 = Math.max(0, Math.floor(org[0] + M.tx0 * ds)); const y0 = Math.max(0, Math.floor(org[1] + M.ty0 * ds));
      const x1 = Math.min(W, Math.ceil(org[0] + M.tx1 * ds)); const y1 = Math.min(H, Math.ceil(org[1] + M.ty1 * ds));
      if (x1 > x0 && y1 > y0) {
        const mk = (cw, ch) => { const c = document.createElement('canvas'); c.width = Math.max(1, cw); c.height = Math.max(1, ch); return c; };
        const ww = x1 - x0; const hh = y1 - y0;
        const A = mk(ww, hh); const ag = A.getContext('2d');
        ag.imageSmoothingEnabled = true; ag.imageSmoothingQuality = 'high';
        // (only the part of the mask that lies here, and a dot more around it)
        const u0 = Math.max(0, Math.floor((x0 - org[0]) / ds - M.lx) - 2); const v0 = Math.max(0, Math.floor((y0 - org[1]) / ds - M.ly) - 2);
        const u1 = Math.min(M.nw, Math.ceil((x1 - org[0]) / ds - M.lx) + 2); const v1 = Math.min(M.nh, Math.ceil((y1 - org[1]) / ds - M.ly) + 2);
        if (u1 > u0 && v1 > v0) ag.drawImage(M.cv, u0, v0, u1 - u0, v1 - v0, org[0] + (M.lx + u0) * ds - x0, org[1] + (M.ly + v0) * ds - y0, (u1 - u0) * ds, (v1 - v0) * ds);
        // the new floor through the mask, over the floor that is there
        const nf = mk(ww, hh); const ng = nf.getContext('2d'); ng.translate(-x0, -y0); ng.fillStyle = pat; ng.fillRect(x0, y0, ww, hh); ng.setTransform(1, 0, 0, 1, 0, 0);
        ng.globalCompositeOperation = 'destination-in'; ng.drawImage(A, 0, 0);
        if (!paintOnly && M.other) {
          // (Beta 3.40) floors of another height lie here: the soft line stays among the floors at this one's height,
          // and where the floor covers one of another height it is drawn whole (a step is there)
          const lvl = it.level || 0; const TL = (X, Y) => { const p = T(X, Y); return [p[0] - x0, p[1] - y0]; };
          const same = mk(ww, hh); const s2 = same.getContext('2d');
          for (let n = 0; n < before.n; n++) {
            const o = before.items[n];
            if (o.kind !== 'area' && o.kind !== 'ground' && o.kind !== 'cut') continue;
            if (o.kind === 'cut' || (o.kind === 'area' && (o.level || 0) !== lvl)) paintArea(s2, o, TL, k, null, true); else paintArea(s2, o, TL, k, '#fff', false);
          }
          const whole = mk(ww, hh); const w2 = whole.getContext('2d'); paintArea(w2, it, TL, k, '#fff', false);
          w2.globalCompositeOperation = 'destination-out'; w2.drawImage(same, 0, 0); // (the floor itself, less where its own height lies under it)
          w2.globalCompositeOperation = 'source-in'; w2.translate(-x0, -y0); w2.fillStyle = pat; w2.fillRect(x0, y0, ww, hh); w2.setTransform(1, 0, 0, 1, 0, 0);
          paintArea(s2, it, TL, k, '#fff', false);
          ng.globalCompositeOperation = 'destination-in'; ng.drawImage(same, 0, 0);
          ng.globalCompositeOperation = 'source-over'; ng.drawImage(whole, 0, 0);
          same.width = same.height = 0; whole.width = whole.height = 0;
        }
        fg.save(); fg.globalCompositeOperation = 'source-atop'; fg.drawImage(nf, x0, y0); fg.restore();
        A.width = A.height = 0; nf.width = nf.height = 0;
      }
      // where there was no floor: the new floor as drawn
      if (!paintOnly) { fg.save(); fg.globalCompositeOperation = 'destination-over'; paintArea(fg, it, T, k, pat, false); fg.restore(); }
    } finally { prof.mix += performance.now() - tm0; prof.mixN++; }
  }
  function maskOf(it, T, k, P, org, w, paintOnly, before) {
    // the grid, from the picture's own measures: g inches a square, its origin in map inches
    const g = P / k; const t00 = T(0, 0); const ox = (org[0] - t00[0]) / k; const oy = (org[1] - t00[1]) / k;
    const q = itemBox(it);
    const sq0 = [(q[0] - ox) / g, (q[1] - oy) / g, (q[2] - ox) / g, (q[3] - oy) / g]; // (its box in squares)
    const wS = w / P; // (the mix width in squares)
    const U = Math.min(1, Math.max(0, it.mixU ?? 0.5)); const Tl = Math.min(1, Math.max(0, it.mixT ?? 0.5));
    // 16 dots a square (the patches' soft edges and the joints need them); 8 for a floor too big for that
    const padS = (paintOnly ? wS * 0.4 : wS * 0.45) * 3 + U * 0.8 + 0.15;
    let DQ = 16; if ((sq0[2] - sq0[0] + 2 * padS + 2) * (sq0[3] - sq0[1] + 2 * padS + 2) * DQ * DQ > 9e6) DQ = 8;
    const sig = (paintOnly ? wS * 0.4 : wS * 0.45) * DQ; // (the soft line: about w across, from one floor to the other)
    const pad = Math.ceil(padS * DQ); // (room for the soft line and its wave)
    const bx0 = Math.floor(sq0[0] * DQ) - pad; const by0 = Math.floor(sq0[1] * DQ) - pad;
    const bx1 = Math.ceil(sq0[2] * DQ) + pad; const by1 = Math.ceil(sq0[3] * DQ) + pad;
    const pd = Math.ceil(0.6 * DQ) + 2; // (and room around it for the squares' middles)
    const lx = bx0 - pd; const ly = by0 - pd; const nw = bx1 + pd - lx; const nh = by1 + pd - ly;
    // the floors drawn before it that lie in this box (their shapes are part of what the mask is)
    const prior = [];
    const X0 = ox + (lx / DQ) * g; const Y0 = oy + (ly / DQ) * g; const X1 = X0 + (nw / DQ) * g; const Y1 = Y0 + (nh / DQ) * g;
    // (Beta 3.40) a floor blends with the floors at its own height only: a floor higher or lower under it is a step,
    // where nothing fades. A painted tile goes into whatever lies under the brush
    const lvl = paintOnly ? null : it.level || 0;
    const apart = (o) => lvl !== null && o.kind === 'area' && (o.level || 0) !== lvl;
    let other = false;
    for (let n = 0; n < before.n; n++) {
      const o = before.items[n];
      if (o.kind !== 'area' && o.kind !== 'ground' && o.kind !== 'cut') continue;
      const b = itemBox(o); if (b[0] < X1 && b[2] > X0 && b[1] < Y1 && b[3] > Y0) { prior.push(o); if (apart(o)) other = true; }
    }
    const hexes = hexTile(it) || prior.some(hexTile); // (4.1: with a floor of hexes here the patches are hexes, not squares)
    const key = fingerprint(JSON.stringify([shapeKey(it), paintOnly ? 1 : 0, round4(w / P), prior.map(shapeKey), prior.map((o) => (apart(o) ? 1 : 0)), round4(g), round4(ox), round4(oy), DQ, ...(hexes ? [before.flat ? 'columns' : 'rows'] : [])]));
    const had = MASKS.get(key);
    if (had) { MASKS.delete(key); MASKS.set(key, had); prof.maskKept++; return had; }
    prof.maskMade++;
    const mk = (cw, ch) => { const c = document.createElement('canvas'); c.width = Math.max(1, cw); c.height = Math.max(1, ch); return c; };
    const kx = lx; const ky = ly; // (mask dot u is the (kx + u)th DQth of a square from the grid's origin)
    // (1) the soft line: of the floor around a place (the floor there and the new one), how much is new. So the line runs
    // along the edge between the two floors, and where both end at the dark or a wall nothing fades
    const kq = DQ / g; const Tl0 = (x, y) => [(x - ox) * kq - lx, (y - oy) * kq - ly];
    const Hc = mk(nw, nh); paintArea(Hc.getContext('2d', CPU), paintOnly ? { ...it, r: Math.max(it.r * 0.3, it.r - 0.3 * (w / k)) } : it, Tl0, kq, '#fff', false); // (a brush: full in its middle; the soft edge takes 0.3 of its width from it)
    // (the floor drawn before it, from the drawing itself: the same on every tile, also beyond its edge)
    const Fc = mk(nw, nh); const fgc = Fc.getContext('2d', CPU);
    for (const o of prior) { if (o.kind === 'cut' || apart(o)) paintArea(fgc, o, Tl0, kq, null, true); else paintArea(fgc, o, Tl0, kq, '#fff', false); }
    fgc.drawImage(Hc, 0, 0);
    const blurred = (src) => { const c = mk(nw, nh); const g2 = c.getContext('2d', CPU); g2.filter = `blur(${Math.max(0.3, sig).toFixed(3)}px)`; g2.drawImage(src, 0, 0); g2.filter = 'none'; return c; };
    const Hb = blurred(Hc); const Fb = blurred(Fc);
    const fd = Fb.getContext('2d', CPU).getImageData(0, 0, nw, nh).data;
    const bg = Hb.getContext('2d', CPU); const Bc = Hb;
    const img = bg.getImageData(0, 0, nw, nh); const d = img.data;
    const N = nw * nh; const S0 = new Float32Array(N); // (1) of the floor around each place, how much is new
    for (let i = 0; i < N; i++) { const f = fd[i * 4 + 3] / 255; S0[i] = f > 0.02 ? Math.min(1, d[i * 4 + 3] / 255 / f) : 0; }
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
    const ss = (a0, b0, x) => { const t = clamp((x - a0) / (b0 - a0), 0, 1); return t * t * (3 - 2 * t); };
    const waveAt = (gx, gy) => (vnoise(gx / 2.4 + 3.1, gy / 2.4 + 7.7) - 0.5) * 2 + (vnoise(gx / 0.9 + 1.3, gy / 0.9 + 4.2) - 0.5) * 0.6;
    const T2 = Math.min(1, 2 * Tl);
    // (3) Beta 3.30, measured from Glinn's goal picture. Near the line every square keeps the old floor as a soft patch
    // of its own: how far it reaches toward the new floor (most a little, some are eaten into: the new floor's whole
    // squares; Uneven moves them with the wave) and how opaque it is where the new floor already rules. The new floor
    // runs along the joints between the patches, here strongly, there not at all.
    const c0 = Math.floor(kx / DQ) - 1; const r0 = Math.floor(ky / DQ) - 1;
    const cols = Math.floor((kx + nw - 1) / DQ) + 1 - c0 + 1; const rows = Math.floor((ky + nh - 1) / DQ) + 1 - r0 + 1;
    const SA = new Float32Array(cols * rows).fill(1); const SS = new Float32Array(cols * rows);
    // one patch: how opaque it is and how far it reaches; sx, sy: its square or hex, X and Y its middle in squares
    const patch = (sx, sy, X, Y) => {
      const u = clamp(Math.floor(X * DQ) - kx, 0, nw - 1); const v = clamp(Math.floor(Y * DQ) - ky, 0, nh - 1);
      const co = 1 - S0[v * nw + u];
      const r1 = h2(sx + 0.37, sy + 0.71); const r2 = h2(sx + 0.91, sy + 0.17); const r3 = h2(sx + 0.13, sy + 0.29);
      const sh = (r3 < 0.1 + 0.5 * Tl ? 0.3 + 0.35 * r1 : (r1 - 0.5) * 0.1) - clamp(waveAt(X, Y) * U * 0.25, -0.12, 0.12);
      return { ps: clamp(sh, -0.08, 0.62), pa: 1 - (1 - ss(0.35, 0.6, co)) * clamp(1.4 * Tl * r2, 0, 1) };
    };
    const HX = hexes ? {} : null; const hexPatch = new Map();
    const hexAt = (gx, gy) => { // (the patch of the hex a dot lies in; HX keeps the hex)
      Geom.hexCell(gx, gy, before.flat, HX); const k2 = `${HX.q},${HX.r}`; let q = hexPatch.get(k2);
      if (!q) { const a = HX.q + HX.r / 2; const b = (HX.r * Math.sqrt(3)) / 2; q = patch(HX.q, HX.r, before.flat ? b : a, before.flat ? a : b); hexPatch.set(k2, q); }
      return q;
    };
    if (T2 > 0 && !hexes) {
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const sx = c0 + cx; const sy = r0 + cy;
        const u = clamp(sx * DQ + DQ / 2 - kx, 0, nw - 1); const v = clamp(sy * DQ + DQ / 2 - ky, 0, nh - 1);
        const co = 1 - S0[v * nw + u]; // (the old floor's share at the square's middle)
        const r1 = h2(sx + 0.37, sy + 0.71); const r2 = h2(sx + 0.91, sy + 0.17); const r3 = h2(sx + 0.13, sy + 0.29);
        const sh = (r3 < 0.1 + 0.5 * Tl ? 0.3 + 0.35 * r1 : (r1 - 0.5) * 0.1) - clamp(waveAt(sx + 0.5, sy + 0.5) * U * 0.25, -0.12, 0.12);
        SS[cy * cols + cx] = clamp(sh, -0.08, 0.62); // (within these the floors stay whole away from the line)
        SA[cy * cols + cx] = 1 - (1 - ss(0.35, 0.6, co)) * clamp(1.4 * Tl * r2, 0, 1);
      }
    }
    const JS = 0.09; const EB = 0.186; // (a joint's half width in squares; how much a square's edge dot takes from its neighbour)
    for (let v = 0; v < nh; v++) {
      const qy = ky + v; const gy = (qy + 0.5) / DQ; const sy = Math.floor(qy / DQ); const my = qy - sy * DQ; const cy = sy - r0;
      const ny = my === 0 ? -1 : my === DQ - 1 ? 1 : 0; const ry = Math.round(gy); const dyj = Math.abs(gy - ry);
      for (let u = 0; u < nw; u++) {
        const i = v * nw + u; const s0 = S0[i];
        let al;
        if (s0 <= 0) al = 0; else if (s0 >= 0.996) al = 1; // (away from the line: the floors as they are)
        else {
          const qx = kx + u; const gx = (qx + 0.5) / DQ; const sx = Math.floor(qx / DQ); const mx = qx - sx * DQ; const cx = sx - c0;
          // (2) the line, uneven: a slow wave (two scales) moves it in and out, within the soft band
          const e0 = clamp(s0 + waveAt(gx, gy) * U * 0.42 * Math.min(1, 10 * s0 * (1 - s0)), 0, 1);
          al = clamp((e0 - 0.5) * 1.25 + 0.5, 0, 1);
          if (T2 > 0) {
            // this square's patch (a little of its neighbour's at its very edge: soft across the joints)
            const nx = mx === 0 ? -1 : mx === DQ - 1 ? 1 : 0; const j0 = cy * cols + cx;
            let pa = SA[j0]; let ps = SS[j0];
            if (nx) { pa += (SA[j0 + nx] - pa) * EB; ps += (SS[j0 + nx] - ps) * EB; }
            if (hexes) { const q = hexAt(gx, gy); pa = q.pa; ps = q.ps; } else if (ny) {
              let qa = SA[j0 + ny * cols]; let qs = SS[j0 + ny * cols];
              if (nx) { qa += (SA[j0 + ny * cols + nx] - qa) * EB; qs += (SS[j0 + ny * cols + nx] - qs) * EB; }
              pa += (qa - pa) * EB; ps += (qs - ps) * EB;
            }
            const o = 1 - s0;
            let old = pa * ss(0.1 + ps, 0.3 + ps, o + (vnoise(gx / 0.3 + 5.1, gy / 0.3 + 2.3) - 0.5) * 0.05);
            if (old > 0.003) { // the new floor along the joints
              const rx = Math.round(gx); const dxj = Math.abs(gx - rx); let jl = 0;
              if (hexes) { if (HX.de < 0.3) { const sv = ss(0.15, 0.55, vnoise(gx / 1.1 + 3.1, gy / 1.1 + 1.7)); if (sv > 0) jl = sv * Math.exp(-((HX.de / (JS * (0.8 + 0.6 * vnoise(gx / 1.7 + 5.3, gy / 1.7 + 2.9)))) ** 2)); } } else if (dxj < 0.3) { const sv = ss(0.15, 0.55, vnoise(rx * 7.3 + 1.7, gy / 1.1 + rx * 3.1)); if (sv > 0) jl = sv * Math.exp(-((dxj / (JS * (0.8 + 0.6 * vnoise(rx * 3.3, gy / 1.7)))) ** 2)); }
              if (!hexes && dyj < 0.3) { const sv = ss(0.15, 0.55, vnoise(gx / 1.1 + ry * 3.1, ry * 7.3 + 1.7)); if (sv > 0) jl = Math.max(jl, sv * Math.exp(-((dyj / (JS * (0.8 + 0.6 * vnoise(gx / 1.7, ry * 3.3)))) ** 2))); }
              old *= 1 - jl * Math.min(1, 12 * o * (1 - o)) * (0.6 + 0.4 * Tl);
            }
            al = (1 - T2) * al + T2 * (1 - old);
          }
        }
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = Math.round(al * 255);
      }
    }
    bg.putImageData(img, 0, 0);
    // a touch softer; kept (the oldest masks make room)
    const cv = mk(nw, nh); { const sg = cv.getContext('2d', CPU); sg.filter = 'blur(0.4px)'; sg.drawImage(Bc, 0, 0); sg.filter = 'none'; }
    for (const c of [Hc, Fc, Hb, Fb]) c.width = c.height = 0;
    const M = { cv, lx, ly, nw, nh, dq: DQ, tx0: bx0, ty0: by0, tx1: bx1, ty1: by1, px: nw * nh, other };
    MASKS.set(key, M); maskPx += M.px;
    for (const [k0, m0] of MASKS) { if (maskPx <= MASK_MAX || k0 === key) break; MASKS.delete(k0); maskPx -= m0.px; } // (a picture being made may still hold one: it is let go when nothing does)
    return M;
  }
  const round4 = (v) => Math.round(v * 1e4) / 1e4;

  // ---------- 6 Dec 2026: Wet floor (Glinn: water in the joints between the tiles, some tiles flooded) ----------
  // Where the joints of a floor's picture lie, worked out once per picture: per direction how many tiles a square holds
  // (1 to 4), where the joints lie on the grid (j: a fraction of one tile) and how clear they are (s: 0 none, a floor
  // of earth, sand or snow; 1 clear). On each row of the picture a joint is darker than the tile a fifth of a tile to
  // either side; that is counted for every place a joint could lie, and the best place against the usual one says
  // how clear the joints are. Measured over the app's 110 floors: 0.02 to 0.10 without joints, 0.15 to 0.7 with.
  // Of 1, 2, 3 or 4 tiles a square the most that are still nearly as clear as one wins (two tiles a square show as
  // clear at one a square too: every other joint). Black glossy and grey ceramic tiles: one a square; worn grey
  // tiles and grey mosaic: four.
  const JOINTS = new Map();
  function jointsOf(t, img, flat) {
    if (t.hex) return { hex: true, flat: !!flat, kx: 1, ky: 1, jx: 0, jy: 0, sx: 1, sy: 1, score: [1, 1] }; // (4.1: its joints are the edges of the hexes)
    const S = t.squares || 4; const off = t.off || [0, 0]; const key = `${t.url}|${S}|${off}`;
    let J = JOINTS.get(key); if (J) return J;
    J = { kx: 1, ky: 1, jx: 0, jy: 0, sx: 0, sy: 0, score: [0, 0] };
    if (img) {
      try {
        const N = 256; const c = canvas(N, N); const g = c.getContext('2d', CPU); g.drawImage(img, 0, 0, N, N);
        const d = g.getImageData(0, 0, N, N).data; c.width = c.height = 0;
        const L = new Float32Array(N * N); for (let i = 0; i < N * N; i++) L[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
        for (const ax of [0, 1]) {
          const at = ax ? (x, y) => L[x * N + y] : (x, y) => L[y * N + x]; // (ax 1: the joints that run across)
          const per = []; // [k, how clear, where (picture squares)]
          for (let kk = 1; kk <= 4; kk++) {
            const Pp = N / S / kk; if (Pp < 6) break;
            const dd = Math.max(2, Math.round(Pp * 0.22)); const n = Math.round(S * kk); const fr = [];
            for (let o = 0; o < Pp; o++) {
              let hit = 0; let cnt = 0;
              for (let j = 0; j < n; j++) {
                const x = Math.round(o + j * Pp) % N; const xl = (x - dd + N) % N; const xr = (x + dd) % N;
                for (let y = 0; y < N; y += 2) { cnt++; if (Math.min(at(xl, y), at(xr, y)) - at(x, y) > 0.01) hit++; }
              }
              fr.push(hit / cnt);
            }
            const best = fr.indexOf(Math.max(...fr)); const med = [...fr].sort((a, b) => a - b)[fr.length >> 1];
            per.push([kk, fr[best] - med, (best / N) * S]);
          }
          if (!per.length) continue;
          let pick = per[0]; for (const p of per) if (p[1] >= per[0][1] * 0.8) pick = p;
          const kk = pick[0]; const jj = (((pick[2] - off[ax]) * kk) % 1 + 1) % 1; // (the pattern is laid shifted by off: its joints on the grid)
          const s = Math.min(1, Math.max(0, (pick[1] - 0.1) / 0.12)); const sm = s * s * (3 - 2 * s);
          if (ax) { J.ky = kk; J.jy = jj; J.sy = sm; } else { J.kx = kk; J.jx = jj; J.sx = sm; }
          J.score[ax] = Math.round(pick[1] * 1000) / 1000;
        }
      } catch (err) { console.error(err); }
    }
    JOINTS.set(key, J);
    return J;
  }
  // The wet floor's mask, as joints2.py of the approved mock-up (6 Dec 2026): the water lies where the floor is low.
  //   every tile its own height: most a little up or down, about one in six clearly lower (they flood); each leans its
  //   own way a little and is a little higher in its middle (water creeps in from the joints, a dry island can stay);
  //   soft noise, so the water's edge is round
  //   the joints are grooves, deep in one place and hardly there in the next, wide here and thin there (noise along
  //   each joint line, as the Tiled blending's joints)
  //   a slow wave over several squares lifts and lowers it all, so the wet places cluster
  //   the water's level from what was painted: low at its soft rim (only the deepest joints fill), high in its middle
  // A floor without clear joints has puddles in its low places only. Where floors meet, each one's heights count as
  // much as that floor shows there (a soft line where it was drawn mixing). What is kept per dot is how far under the
  // water line it lies (the Amount card moves that line in living.js): 0.5 + depth / 1.2, 0 for dry whatever the
  // Amount (outside the shape or no floor). In the grid's own dots, about as many a square as the living map has;
  // kept in MASKS by the shape, the floors under it and their pictures, so an edit elsewhere does not make it again.
  function wetMaskOf(it, before, T, k, P, org, lib, loaded, fil) {
    const tm0 = performance.now();
    const g = P / k; const t00 = T(0, 0); const ox = (org[0] - t00[0]) / k; const oy = (org[1] - t00[1]) / k;
    let sq0;
    if (fil) { const [a, b, c2, d2] = fil.box.map((v, i) => (v / fil.k - org[i % 2]) / P); sq0 = [a, b, c2, d2]; } else { const q = itemBox(it); sq0 = [(q[0] - ox) / g, (q[1] - oy) / g, (q[2] - ox) / g, (q[3] - oy) / g]; }
    let DQ = Math.min(24, Math.max(10, Math.ceil(P * 0.5))); // (the living map's dots a square: no finer than it can show)
    while (DQ > 6 && (sq0[2] - sq0[0] + 2) * (sq0[3] - sq0[1] + 2) * DQ * DQ > 6e6) DQ -= 2;
    const lx = Math.floor(sq0[0] * DQ) - Math.ceil(0.5 * DQ); const ly = Math.floor(sq0[1] * DQ) - Math.ceil(0.5 * DQ);
    const nw = Math.ceil(sq0[2] * DQ) + Math.ceil(0.5 * DQ) - lx; const nh = Math.ceil(sq0[3] * DQ) + Math.ceil(0.5 * DQ) - ly;
    if (nw < 1 || nh < 1) return null;
    const X0 = ox + (lx / DQ) * g; const Y0 = oy + (ly / DQ) * g; const X1 = X0 + (nw / DQ) * g; const Y1 = Y0 + (nh / DQ) * g;
    // the floors drawn before it here (grouped by their picture), and what stands on them
    const prior = []; const solids = [];
    for (let n = 0; n < before.n; n++) {
      const o = before.items[n];
      if (o.kind !== 'area' && o.kind !== 'paint' && o.kind !== 'cut' && o.kind !== 'line' && o.kind !== 'pillar') continue;
      const b = itemBox(o); if (!(b[0] < X1 && b[2] > X0 && b[1] < Y1 && b[3] > Y0)) continue;
      if (o.kind === 'line' || o.kind === 'pillar') solids.push(o); else prior.push(o);
    }
    const tileOf = (o) => (o.kind === 'cut' ? null : tileInfo(o.tile, lib) || tileInfo({ rel: relOf(FLOORS[0]) }));
    const tkey = (t) => `${t.url}|${t.squares || 4}|${t.off || [0, 0]}${t.hex ? (before.flat ? '|columns' : '|rows') : ''}`;
    const key = fil ? null : fingerprint(JSON.stringify(['wet1', shapeKey(it), prior.map((o) => [shapeKey(o), o.kind === 'cut' ? 0 : tkey(tileOf(o))]), solids.map((o) => [o.kind, o.pts, o.w, o.r, !!o.round]), round4(g), round4(ox), round4(oy), DQ]));
    const had = key && MASKS.get(key);
    if (had) { MASKS.delete(key); MASKS.set(key, had); prof.wetKept++; return had; }
    const mk = (cw, ch) => { const c = document.createElement('canvas'); c.width = Math.max(1, cw); c.height = Math.max(1, ch); return c; };
    const kq = DQ / g; const Tl0 = (x, y) => [(x - ox) * kq - lx, (y - oy) * kq - ly];
    // what was painted: its shape (soft where it was drawn soft) and, blurred, how deep inside it a dot lies
    const Sc = mk(nw, nh); const sgc = Sc.getContext('2d', CPU);
    if (fil) { const s = DQ / (P * fil.k); sgc.setTransform(s, 0, 0, s, -org[0] * (DQ / P) - lx, -org[1] * (DQ / P) - ly); sgc.imageSmoothingEnabled = true; sgc.drawImage(fil.rc, 0, 0); sgc.setTransform(1, 0, 0, 1, 0, 0); } else {
      if (it.mixW > 0) sgc.filter = `blur(${(LIVE_SOFT * DQ).toFixed(2)}px)`;
      paintArea(sgc, it, Tl0, kq, '#fff', false); sgc.filter = 'none';
    }
    const half = fil ? Math.min(sq0[2] - sq0[0], sq0[3] - sq0[1]) / 2 : it.shape === 'path' || it.shape === 'brush' ? it.r / g : Math.min(sq0[2] - sq0[0], sq0[3] - sq0[1]) / 2;
    const sig = Math.min(0.9, Math.max(0.25, 0.45 * half)) * DQ;
    const Bc = mk(nw, nh); { const bg2 = Bc.getContext('2d', CPU); bg2.filter = `blur(${sig.toFixed(2)}px)`; bg2.drawImage(Sc, 0, 0); bg2.filter = 'none'; }
    const sd = sgc.getImageData(0, 0, nw, nh).data; const bd = Bc.getContext('2d', CPU).getImageData(0, 0, nw, nh).data;
    // each floor picture's share of the floor at each dot: later floors cover earlier ones, cuts take them away
    const groups = new Map();
    for (const o of prior) {
      if (o.kind === 'cut') { for (const gr of groups.values()) paintArea(gr.g, o, Tl0, kq, null, true); continue; }
      const t = tileOf(o); const tk = tkey(t);
      let gr = groups.get(tk);
      if (!gr) { const c = mk(nw, nh); gr = { c, g: c.getContext('2d', CPU), t }; groups.set(tk, gr); }
      const blur = `blur(${Math.max(0.4, (o.mixW > 0 ? Math.min(0.35, 0.2 * o.mixW) : 0.03) * DQ).toFixed(2)}px)`;
      for (const [k2, g2] of groups) { g2.g.filter = blur; paintArea(g2.g, o, Tl0, kq, '#fff', k2 !== tk); g2.g.filter = 'none'; }
    }
    if (solids.length) for (const gr of groups.values()) for (const o of solids) paintSolid(gr.g, o, Tl0, kq, '#000', true);
    const G = [...groups.values()].map((gr) => { const a = gr.g.getImageData(0, 0, nw, nh).data; gr.c.width = gr.c.height = 0; const J = jointsOf(gr.t, loaded.get(gr.t.url), before.flat); return { a, J, js: Math.max(J.sx, J.sy) }; });
    for (const c of [Sc, Bc]) c.width = c.height = 0;
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
    const ss = (a0, b0, x) => { const t = clamp((x - a0) / (b0 - a0), 0, 1); return t * t * (3 - 2 * t); };
    const waveAt = (gx, gy) => (vq(gx / 2.4 + 3.1, gy / 2.4 + 7.7) - 0.5) * 2 + (vq(gx / 0.9 + 1.3, gy / 0.9 + 4.2) - 0.5) * 0.6;
    const JS = 0.085;
    // (its own value noise, on the integer hash of the jagged brush: a third of the time of vnoise's sines, which this
    // asks for some ten times a dot)
    const vq = (x, y) => { const i = Math.floor(x); const j = Math.floor(y); let fx = x - i; let fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = rhash(i, j); const b = rhash(i + 1, j); const c = rhash(i, j + 1); const d = rhash(i + 1, j + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
    // a tile's own numbers (salted, so they are not the Tiled blending's squares)
    let ltx = NaN; let lty = NaN; let off0 = 0; let ca = 0; let sa = 0; let lean = 0;
    const tileNums = (tx, ty) => {
      if (tx === ltx && ty === lty) return; ltx = tx; lty = ty;
      const r1 = h2(tx + 5.37, ty + 3.71); const r2 = h2(tx + 2.91, ty + 6.17); const r3 = h2(tx + 7.13, ty + 1.29); const r4 = h2(tx + 4.55, ty + 8.43);
      off0 = r3 < 0.17 ? -(0.2 + 0.36 * r1) : (r1 - 0.5) * 0.12; const ang = r2 * 6.2832; ca = Math.cos(ang); sa = Math.sin(ang); lean = 0.04 + 0.2 * r4;
    };
    const img = new ImageData(nw, nh); const o8 = img.data; let wetN = 0;
    // (the slow wave on a coarse grid, every fourth dot, and in between from it; a joint's own numbers kept along a row)
    const WS = 4; const gw = Math.ceil(nw / WS) + 2; const gh = Math.ceil(nh / WS) + 2; const WG = new Float32Array(gw * gh);
    for (let b = 0; b < gh; b++) for (let a = 0; a < gw; a++) WG[b * gw + a] = waveAt((lx + a * WS + 0.5) / DQ, (ly + b * WS + 0.5) / DQ);
    const waveOf = (u, v) => { const a = u / WS; const b = v / WS; const a0 = Math.floor(a); const b0 = Math.floor(b); const fa = a - a0; const fb = b - b0; const i0 = b0 * gw + a0; return (WG[i0] * (1 - fa) + WG[i0 + 1] * fa) * (1 - fb) + (WG[i0 + gw] * (1 - fa) + WG[i0 + gw + 1] * fa) * fb; };
    const xj = G.map(() => ({ ru: NaN, tv: NaN, sv: 0, wd: 0 }));
    const HC = {}; // (4.1: the hex a dot lies in)
    for (let v = 0; v < nh; v++) {
      const Y = (ly + v + 0.5) / DQ;
      for (let u = 0; u < nw; u++) {
        const i = v * nw + u; o8[i * 4 + 3] = 255;
        const s = sd[i * 4 + 3] / 255; if (s < 0.004) continue;
        let tot = 0; for (const q of G) tot += q.a[i * 4 + 3]; tot /= 255; if (tot < 0.02) continue;
        const X = (lx + u + 0.5) / DQ;
        const wave = waveOf(u, v);
        const f = clamp(ss(0.42, 0.97, bd[i * 4 + 3] / 255) + wave * 0.12, 0, 1);
        let h = 0;
        for (let gi = 0; gi < G.length; gi++) {
          const q = G[gi]; const w = q.a[i * 4 + 3] / 255; if (w < 0.004) continue;
          const J = q.J; let ht = 0; let hn = 0;
          if (q.js > 0) { // a tiled floor: its tiles and the grooves between them
            const tu = X * J.kx - J.jx; const tv = Y * J.ky - J.jy; let tx = Math.floor(tu); let ty = Math.floor(tv); let mu = tu - tx - 0.5; let mv = tv - ty - 0.5;
            let de = 0.5 - Math.max(Math.abs(mu), Math.abs(mv));
            if (J.hex) { Geom.hexCell(X, Y, J.flat, HC); tx = HC.q; ty = HC.r; mu = HC.mu; mv = HC.mv; de = HC.de; }
            tileNums(tx, ty);
            const blob = (vq(tu / 0.42 + 5.1, tv / 0.42 + 2.3) - 0.5) * 0.22 + (vq(tu / 0.16 + 1.1, tv / 0.16 + 8.3) - 0.5) * 0.05;
            const hT = 0.2 + wave * 0.13 + off0 + (mu * ca + mv * sa) * lean + 0.2 * ss(0, 0.34, de) + blob;
            const minW = (0.6 / DQ) * Math.max(J.kx, J.ky); // (a groove never thinner than about a dot of the living map)
            let gr = 0;
            const ru = Math.round(tu); const du = Math.abs(tu - ru);
            if (J.hex) { if (de < 0.35) { const sv = ss(0.25, 0.72, vq(X / 1.1 + 3.1, Y / 1.1 + 1.7)); if (sv > 0) gr = sv * Math.exp(-((de / Math.max(minW, JS * (0.7 + 0.9 * vq(X / 1.7 + 5.3, Y / 1.7 + 2.9)))) ** 2)); } } else if (J.sx > 0 && du < 0.35) { const c = xj[gi]; if (c.ru !== ru || c.tv !== tv) { c.ru = ru; c.tv = tv; c.sv = ss(0.25, 0.72, vq(ru * 7.3 + 1.7, tv / 1.1 + ru * 3.1)); c.wd = c.sv > 0 ? Math.max(minW, JS * (0.7 + 0.9 * vq(ru * 3.3, tv / 1.7))) : 1; } if (c.sv > 0) gr = J.sx * c.sv * Math.exp(-((du / c.wd) ** 2)); }
            const rv = Math.round(tv); const dv = Math.abs(tv - rv);
            if (!J.hex && J.sy > 0 && dv < 0.35) { const sv = ss(0.25, 0.72, vq(tu / 1.1 + rv * 3.1, rv * 7.3 + 1.7)); if (sv > 0) gr = Math.max(gr, J.sy * sv * Math.exp(-((dv / Math.max(minW, JS * (0.7 + 0.9 * vq(tu / 1.7, rv * 3.3)))) ** 2))); }
            const hJ = 0.3 + wave * 0.13 - 0.62 * gr;
            ht = Math.min(hT, hJ + (1 - gr) * 0.5);
          }
          if (q.js < 1) hn = 0.27 + wave * 0.16 + (vq(X / 0.9 + 3.7, Y / 0.9 + 1.9) - 0.5) * 0.5 + (vq(X / 0.33 + 7.1, Y / 0.33 + 2.2) - 0.5) * 0.1; // (no joints: puddles in the low places)
          h += w * (q.js * ht + (1 - q.js) * hn);
        }
        h /= Math.max(tot, 1e-3);
        const d = -0.32 + 0.45 * f ** 0.8 - h - 0.8 * (1 - Math.min(1, f / 0.08)) - 0.8 * (1 - s) - 0.8 * (1 - Math.min(1, tot));
        const val = Math.round(clamp(0.5 + d / 1.2, 0, 1) * 255);
        o8[i * 4] = val; if (val > 128) wetN++;
      }
    }
    const cv = mk(nw, nh); cv.getContext('2d').putImageData(img, 0, 0);
    const M = { cv, lx, ly, nw, nh, dq: DQ, px: nw * nh, wetN, groups: G.map((q) => q.J) };
    prof.wetMade++; prof.wetMs += performance.now() - tm0;
    if (key) {
      MASKS.set(key, M); maskPx += M.px;
      for (const [k0, m0] of MASKS) { if (maskPx <= MASK_MAX || k0 === key) break; MASKS.delete(k0); maskPx -= m0.px; }
    }
    return M;
  }

  // ---------- making the picture ----------
  // The drawing painted flat: floors with their tiles (fg), what each area is (ag: edge, level, material), wall lines and
  // pillars (sg), stairs (tg). T: map inches → dots, k: dots an inch, P: dots a square, org: the grid's origin in dots.
  // ag and tg may be left out (the sharp tiles need only the floors and the solids).
  // clip (Speed 2, WB3; a sharp tile): { only: the things near it, doors: the doors near it, box: its box in map inches,
  // g }. The others are left out; what a thing is mixed with (before) is still the whole drawing.
  const blockNear = (b, clip) => { const R = Math.hypot(b.a, b.b) + 0.1 * clip.g; const q = clip.box; return b.c[0] + R > q[0] && b.c[0] - R < q[2] && b.c[1] + R > q[1] && b.c[1] - R < q[3]; };
  // Speed 2 (WB1): the painting of a picture ran in one unbroken block, 0.1 s for an edit of a large map and 0.4 to
  // 0.6 s for a first picture: the freeze one felt with every edit. It paints the same things in the same order as
  // before, but lets the screen breathe every few milliseconds (nextTask: the next turn of the app's loop, without a
  // timer's wait). Nothing else touches these paintings meanwhile.
  const breatheCh = new MessageChannel(); const breatheQ = [];
  breatheCh.port1.onmessage = () => { const r = breatheQ.shift(); if (r) r(); };
  const nextTask = () => new Promise((r) => { breatheQ.push(r); breatheCh.port2.postMessage(0); });
  const SLICE_MS = 6;
  async function paint(os, lib, T, k, P, org, loaded, cx, pats, clip, flat) { // (4.1, flat: the grid is hex columns)
    let sliceAt = performance.now();
    const { fg, ag, sg, tg, hg, lv } = cx; // (hg: the Fade floors' tiles beyond their edge, Beta 3.29; lv: the living map, Beta 3.43)
    // Beta 3.43, effects drawn over the floors (kind 'live'): grass, water, lava, glow, pulse, ripple. They paint
    // nothing into the picture; beside it, at half its size, four small paintings say what lies where:
    //   a  red water, green lava, blue grass (soft where the effect was drawn with a soft edge)
    //   b  red: how strongly bright colours glow here (soft)
    //   c  green: the glow's rhythm (85 each spot on its own, 170 the map's shared pulse, 255 rings); blue: how far
    //      from the middle of its ripple a dot is (255 = RIPPLE_MAX squares). Sharp, and a little wider than b
    //   d  the colour picked for the grass (black: the colour of the floor under it). Sharp
    //   c  red (6 Dec 2026): Wet floor, how far under its water line a dot lies (wetMask; 0 = dry whatever the
    //      Amount, 128 = just at the line at the default Amount). Kept in a painting of its own while painting (lv.w)
    //      and put into c's red at the end, so the glows that paint c leave it alone
    // What is drawn later covers what lies under it, as on the map: a floor, a wall or a bridge over an effect takes
    // it away there; one effect of a kind replaces another (water, wet floor, lava and grass are one kind, the glows the other).
    const lvAll = lv ? [lv.a, lv.b, lv.c, lv.d, ...(lv.w ? [lv.w] : [])] : [];
    const blurOf = (g2, R) => `blur(${Math.max(1, R * g2.getTransform().a).toFixed(1)}px)`;
    const liveOff = (it, soft) => { // something real lies here now: nothing lives under it
      const reach = it.kind === 'area' ? (it.edge === 'walls' ? edgeW(it) + 0.05 : it.edge === 'rock' ? Math.min(1, edgeW(it)) : it.edge === 'cliff' ? 0.6 : 0) : 0; // (what it builds beyond its edge lies on the floors around it)
      for (const g2 of lvAll) {
        g2.save();
        if (reach && !(it.shape === 'path' || it.shape === 'brush')) { g2.strokeStyle = '#000000'; g2.lineWidth = 2 * reach * P; g2.lineJoin = 'round'; g2.stroke(shapePath(it, T)); }
        if (soft && (g2 === lv.a || g2 === lv.b)) g2.filter = blurOf(g2, LIVE_SOFT * P);
        paintArea(g2, it, T, k, '#000000', false);
        g2.restore();
      }
    };
    // (Beta 3.46) Fill: an effect poured from one spot over all the floor that lies at that spot's height and is
    // joined to it (water fills the pit and stops at its rim; a wall line or a pillar stops it as well). For it the
    // floors' heights and the solid things are painted once beforehand, small, as the finished drawing has them
    let fillOf = null;
    if (lv && os.items.some((it) => it.kind === 'live' && it.shape === 'fill')) {
      const w = lv.a.canvas.width; const hh = lv.a.canvas.height; const LSk = lv.a.getTransform().a;
      const pc = canvas(w, hh); const pg = pc.getContext('2d', { willReadFrequently: true }); pg.setTransform(LSk, 0, 0, LSk, 0, 0);
      for (const it of os.items) {
        if (it.kind === 'area') paintArea(pg, it, T, k, `rgb(0,${128 + (it.level || 0) * 30},255)`, false);
        else if (it.kind === 'cut') paintArea(pg, it, T, k, '#000', true);
        else if (it.kind === 'line' || it.kind === 'pillar') paintSolid(pg, it, T, k, 'rgb(255,0,0)', false);
      }
      const d = pg.getImageData(0, 0, w, hh).data; pc.width = pc.height = 0;
      const floorAt = (i, g0) => d[i * 4 + 3] > 128 && d[i * 4 + 2] > 128 && Math.abs(d[i * 4 + 1] - g0) <= 8;
      fillOf = (it) => {
        const [px, py] = T(it.pts[0][0], it.pts[0][1]); const sx = Math.round(px * LSk); const sy = Math.round(py * LSk);
        if (sx < 0 || sy < 0 || sx >= w || sy >= hh) return null;
        const g0 = d[(sy * w + sx) * 4 + 1];
        if (!floorAt(sy * w + sx, g0)) return null; // (no floor at the spot)
        const seen = new Uint8Array(w * hh); const stack = new Int32Array(w * hh); let n = 0;
        const img = new ImageData(w, hh); const o = img.data;
        let x0 = sx; let y0 = sy; let x1 = sx; let y1 = sy;
        stack[n++] = sy * w + sx; seen[sy * w + sx] = 1;
        while (n) {
          const i = stack[--n]; const x = i % w; const y = (i - x) / w;
          o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = o[i * 4 + 3] = 255;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (x > 0 && !seen[i - 1] && floorAt(i - 1, g0)) { seen[i - 1] = 1; stack[n++] = i - 1; }
          if (x < w - 1 && !seen[i + 1] && floorAt(i + 1, g0)) { seen[i + 1] = 1; stack[n++] = i + 1; }
          if (y > 0 && !seen[i - w] && floorAt(i - w, g0)) { seen[i - w] = 1; stack[n++] = i - w; }
          if (y < hh - 1 && !seen[i + w] && floorAt(i + w, g0)) { seen[i + w] = 1; stack[n++] = i + w; }
        }
        const rc = canvas(w, hh); rc.getContext('2d').putImageData(img, 0, 0);
        return { rc, w, hh, mid: [(x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2], k: LSk, box: [x0, y0, x1 + 1, y1 + 1] };
      };
    }
    const wetMask = (it, n, fil) => wetMaskOf(it, { items: os.items, n, flat }, T, k, P, org, lib, loaded, fil); // (6 Dec 2026)
    const liveOn = (it, n) => {
      if (!lv) return;
      const R = it.mixW > 0 ? LIVE_SOFT * P : 0;
      // how this effect is put into one of the paintings: softly, sharp (and as wide as the soft one), or just so
      let soft; let hard; let plain; let mid; let done = () => {}; let fil = null;
      if (it.shape === 'fill') {
        const f = fillOf && fillOf(it); fil = f;
        if (!f) return;
        const stamp = (g2, style) => { // (the poured shape in this colour; a gradient is given in the small painting's own dots)
          const t2 = canvas(f.w, f.hh); const q = t2.getContext('2d'); q.drawImage(f.rc, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = style; q.fillRect(0, 0, f.w, f.hh);
          g2.save(); g2.setTransform(1, 0, 0, 1, 0, 0); g2.drawImage(t2, 0, 0); g2.restore(); t2.width = t2.height = 0;
        };
        soft = hard = plain = stamp; mid = () => [f.mid[0], f.mid[1], f.k];
        done = () => { f.rc.width = f.rc.height = 0; };
      } else {
        soft = (g2, style) => { g2.save(); if (R) g2.filter = blurOf(g2, R); paintArea(g2, it, T, k, style, false); g2.restore(); };
        hard = (g2, style) => (R ? paintHalo(g2, it, T, k, style, R) : paintArea(g2, it, T, k, style, false));
        plain = (g2, style) => paintArea(g2, it, T, k, style, false);
        mid = () => { const b = itemBox(it); const [mx, my] = T((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); return [mx, my, 1]; };
      }
      if (it.fx === 'none') { soft(lv.a, '#000000'); soft(lv.b, '#000000'); plain(lv.c, '#000000'); plain(lv.d, '#000000'); if (lv.w) plain(lv.w, '#000000'); done(); return; }
      lv.any = true;
      if (lv.w && (it.fx === 'water' || it.fx === 'lava' || it.fx === 'grass')) soft(lv.w, '#000000'); // (they take a wet floor's place)
      if (it.fx === 'water') { soft(lv.a, '#ff0000'); hard(lv.d, it.tint || '#000000'); } // (3.46: a water of its own colour)
      else if (it.fx === 'lava') soft(lv.a, '#00ff00');
      else if (it.fx === 'grass') { soft(lv.a, '#0000ff'); hard(lv.d, it.tint || '#000000'); }
      else if (it.fx === 'wet') { // (6 Dec 2026) it takes the place of water, lava or grass; its water lines go into lv.w
        soft(lv.a, '#000000'); hard(lv.d, '#000000');
        const M = wetMask(it, n, fil);
        if (M) { const g2 = lv.w; g2.save(); g2.globalCompositeOperation = 'lighten'; g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = 'high'; g2.drawImage(M.cv, org[0] + (M.lx / M.dq) * P, org[1] + (M.ly / M.dq) * P, (M.nw / M.dq) * P, (M.nh / M.dq) * P); g2.restore(); lv.wet = true; }
      }
      else if (it.fx === 'shimmer' || it.fx === 'pulse' || it.fx === 'ripple') {
        soft(lv.b, '#ff0000');
        let style = it.fx === 'pulse' ? 'rgb(0,170,0)' : 'rgb(0,85,0)';
        if (it.fx === 'ripple') { // rings from its middle
          const [mx, my, kk] = mid();
          style = lv.c.createRadialGradient(mx, my, 0, mx, my, RIPPLE_MAX * P * kk); style.addColorStop(0, 'rgb(0,255,0)'); style.addColorStop(1, 'rgb(0,255,255)');
        }
        hard(lv.c, style);
      }
      done();
    };
    const patOf = (t) => {
      if (!t || !loaded.has(t.url)) return '#5a5650';
      const key = `${t.url}@${t.squares || 4}@${P}`;
      if (!pats.has(key)) pats.set(key, { cv: scaledTile(t, loaded.get(t.url), P) });
      return tilePat(fg, pats.get(key).cv, t, P, new DOMMatrix().translate(org[0], org[1]), flat);
    };
    const matCode = matCodeOf; // (25 Nov 2026: by the place the material has in this drawing, see slotsOf)
    for (let n = 0; n < os.items.length; n++) {
      if (!api.noBreathe && performance.now() - sliceAt > SLICE_MS) { await nextTask(); sliceAt = performance.now(); prof.breaths++; }
      const it = os.items[n]; const before = { items: os.items, n, flat }; // (what was drawn before it: for mixing)
      if (clip) { if (!clip.only.has(it)) continue; prof.tThings++; }
      if (it.kind === 'area') {
        const t = tileInfo(it.tile, lib) || tileInfo({ rel: relOf(FLOORS[0]) });
        if (it.mixW > 0) mixArea(fg, it, T, k, P, org, patOf(t), it.mixW * P, false, before); // (Beta 3.27; 3.40: at any height)
        else paintArea(fg, it, T, k, patOf(t), false);
        if (hg && it.edge === 'fade') { paintHalo(hg, it, T, k, patOf(t), FADE_R * P); for (const h of it.halo || []) paintArea(hg, h, T, k, patOf(tileInfo(h.tile, lib) || tileInfo({ rel: relOf(FLOORS[0]) })), false); } // (halo: whole hexes, see ends)
        if (ag) paintArea(ag, it, T, k, `rgb(${edgeRed(it)},${128 + it.level * 30},${matCode(it.mat || DEFAULT_MAT[it.edge])})`, false);
        if (tg) paintArea(tg, it, T, k, '#000', true); // (a floor drawn over stairs takes them away)
        liveOff(it, it.mixW > 0);
      } else if (it.kind === 'cut') {
        for (const c of [fg, ag, tg]) if (c) paintArea(c, it, T, k, null, true);
        for (const g2 of lvAll) paintArea(g2, it, T, k, '#000000', false);
        sg.save(); sg.globalCompositeOperation = 'destination-out'; if (it.shape === 'path' || it.shape === 'brush') stroke(sg, it, T, k, '#000'); else sg.fill(shapePath(it, T)); sg.restore();
      } else if (it.kind === 'line' || it.kind === 'pillar') {
        paintSolid(sg, it, T, k, `rgb(255,${Math.round((it.h || 1) * 100)},${matCode(it.mat)})`, false);
        for (const g2 of lvAll) paintSolid(g2, it, T, k, '#000000', false);
      } else if (it.kind === 'paint') { // (Beta 3.26) a floor painted into the floors under the brush
        const t = tileInfo(it.tile, lib) || tileInfo({ rel: relOf(FLOORS[0]) });
        if (it.crisp) { fg.save(); fg.globalCompositeOperation = 'source-atop'; paintArea(fg, it, T, k, patOf(t), false); fg.restore(); if (String(it.id).includes(':')) continue; } // (whole hexes: a sharp line; one that belongs to a floor leaves the effects alone)
        else mixArea(fg, it, T, k, P, org, patOf(t), it.mixW != null ? Math.max(0.05, it.mixW) * P : it.r * k, true, before); // (Beta 3.38: a soft edge of its own width; before: as wide as the brush)
        liveOff(it, true);
      } else if (it.kind === 'live') { // (Beta 3.43) an effect: only the living map knows of it
        liveOn(it, n);
      } else if (it.kind === 'ground') { // (Beta 3.25) a pool of water, lava, acid or swamp; magical darkness is the effect alone
        if (it.preset !== 'darkness') paintGround(fg, it, T, k, P, org);
        if (ag) { ag.save(); ag.globalCompositeOperation = 'destination-over'; paintArea(ag, it, T, k, `rgb(${EDGE_CODE.ledge * 40},128,${matCode('stone_wall')})`, false); ag.restore(); } // (on nothing: a pool in the dark)
      } else if (it.kind === 'stairs') {
        const [x, y, w, h] = stairsBox(it, T);
        const len = it.dir % 2 === 0 ? w : h;
        // Beta 3.40: they climb as many levels as lie between the floor at their foot and the floor beyond their top
        // (one, as before, where no higher floor is there). Read from what is drawn so far: the floor's edge, level
        // and material under a dot
        // (Speed 9, WI5: a sharp tile has no such painting, so stairs always climbed one level there and could show
        // another number of steps close up than from afar. There the floor under a spot is found from the drawing:
        // the last floor drawn before the stairs that holds it)
        const [ox0, oy0] = T(0, 0);
        const floorAt = (px2, py2) => { const a = areaAt({ items: os.items.slice(0, n), doors: [] }, (px2 - ox0) / k, (py2 - oy0) / k); return a ? [0, 128 + (a.level || 0) * 30, 0, 255] : null; };
        const attrAt = (px2, py2) => { if (!ag) return floorAt(px2, py2); const W = ag.canvas.width; const Hh = ag.canvas.height; if (px2 < 0 || py2 < 0 || px2 >= W || py2 >= Hh) return null; const d = ag.getImageData(Math.round(px2), Math.round(py2), 1, 1).data; return d[3] > 128 ? d : null; };
        const along2 = (a) => (it.dir === 0 ? [x + a, y + h / 2] : it.dir === 2 ? [x + w - a, y + h / 2] : it.dir === 1 ? [x + w / 2, y + a] : [x + w / 2, y + h - a]);
        const foot = attrAt(...along2(Math.min(len * 0.25, P * 0.2))) || attrAt(x + w / 2, y + h / 2);
        const top = attrAt(...along2(len + P * 0.3));
        const lv = (d) => Math.round((d[1] - 128) / 30);
        const rise = foot && top ? Math.max(1, Math.min(6, lv(top) - lv(foot))) : 1;
        const steps = Math.min(120, Math.max(2, Math.round((len / P) * 2), rise * 3)); // (Beta 3.29: two steps a square; 3.40: at least three a level)
        prof.rises.push([ag ? 'base' : 'tile', it.id || n, rise, steps]); // (for the self-test)
        if (tg) {
          // (whole dots, so that no dot at its rim carries half a number)
          const bx = Math.round(x); const by = Math.round(y); const bw = Math.max(1, Math.round(x + w) - bx); const bh = Math.max(1, Math.round(y + h) - by);
          const gr = it.dir === 0 ? tg.createLinearGradient(x, 0, x + w, 0) : it.dir === 2 ? tg.createLinearGradient(x + w, 0, x, 0) : it.dir === 1 ? tg.createLinearGradient(0, y, 0, y + h) : tg.createLinearGradient(0, y + h, 0, y);
          const gcode = 255 - 10 * (rise - 1); // (green: it is stairs, and how many levels they climb)
          gr.addColorStop(0, `rgb(0,${gcode},${steps})`); gr.addColorStop(1, `rgb(255,${gcode},${steps})`);
          tg.fillStyle = gr; tg.fillRect(bx, by, bw, bh);
        }
        // the steps themselves (Beta 3.29: of the floor picked, stairs from before of their material): from dark at the
        // bottom to bright at the top, each step's front (the riser, toward the bottom of the stairs) a dark band with a
        // soft shadow, its edge (the nosing) a light line
        const look = it.tile ? patOf(tileInfo(it.tile, lib) || tileInfo({ rel: relOf(FLOORS[0]) })) : patOf(matInfo(it.mat));
        fg.save();
        const along = it.dir % 2 === 0 ? w : h; const depth = along / steps;
        const rect = (a0, a1) => { // a band from a0 to a1 along the climb (0 = bottom of the stairs)
          const lo = Math.min(a0, a1); const len2 = Math.abs(a1 - a0);
          if (it.dir === 0) return [x + lo, y, len2, h];
          if (it.dir === 2) return [x + w - lo - len2, y, len2, h];
          if (it.dir === 1) return [x, y + lo, w, len2];
          return [x, y + h - lo - len2, w, len2];
        };
        const at = (a) => (it.dir === 0 ? [x + a, 0] : it.dir === 2 ? [x + w - a, 0] : it.dir === 1 ? [0, y + a] : [0, y + h - a]); // (a point on the climb)
        const grad = (a0, a1, stops) => { const g0 = at(a0); const g1 = at(a1); const gr = fg.createLinearGradient(g0[0], g0[1], g1[0], g1[1]); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; };
        const BLEND = 0.8; // (Beta 3.37: the lowest step goes over into the floor along this much of its depth)
        for (let i = 0; i < steps; i++) {
          const a0 = i * depth; const br = 0.55 + (0.6 * i) / Math.max(1, steps - 1); // (dark down, bright up)
          if (i === 0) {
            // the lowest step meets the floor: no line there, it comes in softly (its tile and its darkness), in thin slices
            const n = Math.max(4, Math.min(48, Math.ceil((depth * BLEND) / 2)));
            for (let j = 0; j < n; j++) {
              const u = (j + 0.5) / n; const f = u * u * (3 - 2 * u);
              fg.globalAlpha = f; fg.filter = `brightness(${(1 + (br - 1) * f).toFixed(3)})`;
              fg.fillStyle = look; fg.fillRect(...rect((j / n) * depth * BLEND, ((j + 1) / n) * depth * BLEND + 0.5));
            }
            fg.globalAlpha = 1; fg.filter = `brightness(${br.toFixed(3)})`; fg.fillStyle = look; fg.fillRect(...rect(depth * BLEND, depth));
            fg.filter = 'none';
            // (where no floor lies under it: its own tile, whole)
            fg.globalCompositeOperation = 'destination-over'; fg.fillStyle = look; fg.fillRect(...rect(0, depth * BLEND)); fg.globalCompositeOperation = 'source-over';
            continue;
          }
          fg.filter = `brightness(${br.toFixed(3)})`;
          fg.fillStyle = look; fg.fillRect(...rect(a0, a0 + depth));
          fg.filter = 'none';
          // the step above throws a soft shadow onto this one's back, and its edge catches the light (3.37: stronger)
          fg.fillStyle = grad(a0 - depth * 0.55, a0, [[0, 'rgba(0,0,0,0)'], [0.6, 'rgba(0,0,0,0.3)'], [1, 'rgba(0,0,0,0.78)']]); fg.fillRect(...rect(a0 - depth * 0.55, a0));
          fg.fillStyle = grad(a0, a0 + depth * 0.16, [[0, 'rgba(255,244,228,0.36)'], [1, 'rgba(255,244,228,0)']]); fg.fillRect(...rect(a0, a0 + depth * 0.16));
        }
        // its sides a little dark (the stairs stand apart from the floor), coming in with the lowest step
        const side = Math.max(1, P * 0.06); const e0 = (depth * BLEND) / along;
        fg.fillStyle = grad(0, along, [[0, 'rgba(0,0,0,0)'], [Math.min(0.99, e0), 'rgba(0,0,0,0.45)'], [1, 'rgba(0,0,0,0.45)']]);
        if (it.dir % 2 === 0) { fg.fillRect(x, y, w, side); fg.fillRect(x, y + h - side, w, side); } else { fg.fillRect(x, y, side, h); fg.fillRect(x + w - side, y, side, h); }
        fg.restore();
        // stairs count as floor, at the level of the floor at their foot (3.40; before: the floor under their middle)
        if (ag) { ag.fillStyle = foot ? `rgb(${foot[0]},${foot[1]},${foot[2]})` : `rgb(80,128,${matCode('stone_wall')})`; ag.fillRect(x, y, w, h); }
      }
    }
    // doors: an opening in wall lines (the door itself is drawn on top at the end). Beta 3.34: not a window (it sits
    // in a niche of the wall) nor a secret door (the wall shows whole)
    for (const d of os.doors) {
      if (d.kind === 'window' || d.door === 2) continue;
      if (clip && !clip.doors.has(d)) continue;
      const [x1, y1] = T(d.x1, d.y1); const [x2, y2] = T(d.x2, d.y2);
      sg.save(); sg.globalCompositeOperation = 'destination-out'; sg.lineWidth = P * 1.2; sg.lineCap = 'butt'; sg.beginPath(); sg.moveTo(x1, y1); sg.lineTo(x2, y2); sg.stroke(); sg.restore();
    }
    for (const b of wallDecor(os, P / k)) if (!clip || blockNear(b, clip)) paintSolid(sg, b, T, k, `rgb(255,${Math.round(b.h * 100)},${matCode(b.mat)})`, false); // (Beta 3.36: the walls' details)
    if (cx.kg) paintKit(cx.kg, os, T, k, loaded, pats, P / k, clip); // (Beta 3.36: the wall kits)
  }
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const CPU = { willReadFrequently: true }; // (read back: kept in memory)
  // (Beta 3.31: a picture without anything see-through is saved as JPEG, which is made several times faster)
  const encode = (c, jpg) => new Promise((res) => c.toBlob(res, jpg ? 'image/jpeg' : 'image/webp', jpg ? 0.92 : 0.88));

  // map: the map (os, grid). lib: library items (for tiles of the library). prev: the sharp tiles the picture has now
  // ({ P, ts, tiles: [{ c, r, h }] }): those whose key is the same are kept. Resolves to { empty } or
  // { blob, x, y, scale, nw, nh, walls, sharp: { P, ts, tiles: [{ c, r, h, blob? }] } | null }.
  const stats = { last: null }; // (how long the last picture took, and its tiles: for the self-test and the log)
  const prof = { mix: 0, mixN: 0, maskMade: 0, maskKept: 0, wetMade: 0, wetKept: 0, wetMs: 0, tPaint: 0, tGl: 0, tEnc: 0, tThings: 0, rises: [], breaths: 0 }; // (Beta 3.31: where the time goes, in ms)
  // Speed 1 (WA1): how long the screen stood still while the picture was made: the longest gap between two of its frames
  // (stats.last.gap, ms). opt.stale: asked between the steps; true: the drawing has changed meanwhile and this picture
  // is given up (WA5: it was always finished, saved and shown first). opt.have: keys of tiles still on the disk (WA8).
  async function bake(map, lib, prev, onProgress, opt) {
    let worst = 0; let at = performance.now(); let on = true;
    const tick = (n) => { if (!on) return; worst = Math.max(worst, n - at); at = n; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const was = stats.last;
    try {
      const r = await bakeNow(map, lib, prev, onProgress, opt || {});
      if (stats.last && stats.last !== was) stats.last.gap = Math.round(Math.max(worst, performance.now() - at));
      return r;
    } finally { on = false; }
  }
  async function bakeNow(map, lib, prev, onProgress, opt) {
    const check = () => { if (opt.stale && opt.stale()) { const e = new Error('the drawing changed meanwhile'); e.stale = true; throw e; } };
    decorMemo = new WeakMap();
    const turn = map.os.turn || null; const q = turn ? turn.q : 0; map = upright(map); // (from here on as it was drawn; its picture, tiles and walls are turned as they are done)
    const os = map.os;
    slotNow = slotsOf(os, lib);
    const bx = boxOf(map);
    if (!bx) return { empty: true, walls: [] };
    // (Beta 3.32) how far along it is, 0 to 1, for the GM's progress pill: painting, light and shade, the sharp tiles
    const ph = bx.sharp ? [0.08, 0.3, 0.97] : [0.2, 0.95, 0.95];
    const say = (k) => { if (onProgress) try { onProgress(Math.min(1, Math.max(0, k))); } catch { /* */ } };
    say(0.01);
    const t0 = performance.now(); Object.assign(prof, { gl: null, mix: 0, mixN: 0, maskMade: 0, maskKept: 0, wetMade: 0, wetKept: 0, wetMs: 0, tPaint: 0, tGl: 0, tEnc: 0, tThings: 0, rises: [], breaths: 0 }); bakeNo++; const kept0 = { ...kept };
    const { g, ox, oy, sx0, sy0, sx1, sy1, nsx, nsy, P } = bx;
    const W = nsx * P; const Hh = nsy * P;
    const X0 = ox + sx0 * g; const Y0 = oy + sy0 * g; const k = P / g;
    const T = (x, y) => [(x - X0) * k, (y - Y0) * k];
    const org = [(ox - X0) * k, (oy - Y0) * k]; // where the grid starts, in dots (tiles line up with it)
    // the pictures it needs
    const want = new Map();
    for (const it of os.items) {
      if ((it.kind === 'area' || it.kind === 'paint') && it.tile) { const t = tileInfo(it.tile, lib); if (t && t.url) want.set(t.url, t); } // (Beta 3.37: a painted tile's picture too; it came out grey when no floor used it)
      if (it.kind === 'stairs') { const t = it.tile ? tileInfo(it.tile, lib) : matInfo(it.mat); if (t && t.url) want.set(t.url, t); }
    }
    const kits = kitsOf(os); for (const m of kits) for (const p of KIT_PIECES) want.set(kitUrl(m, p), { url: kitUrl(m, p), kit: true }); // (Beta 3.36)
    const loaded = new Map();
    await Promise.all([...want.values()].map(async (t) => { try { loaded.set(t.url, await image(t.url)); } catch (err) { console.error(err); } }));
    // (Beta 3.31) their dots are unpacked now, all at once and off the drawing thread (after a pause they would be
    // unpacked one by one while painting)
    // Speed 2 (WB4): only those whose scaled pictures are not at hand yet (a 2048 picture unpacked is 16 MB)
    const sizes = [bx.P, bx.sharp ? bx.sharp.P : 0].filter(Boolean);
    const fresh = [...loaded].filter(([url]) => { const t = want.get(url); return t.kit ? !kitKept.has(url) : sizes.some((p) => !SCALED.has(scaledKey(t, p))); }).map(([, i]) => i);
    await Promise.all(fresh.map((i) => (i.decode ? i.decode().catch(() => {}) : null)));
    check();
    const pats = new Map(); // tile at a size → its scaled painting
    const floorC = canvas(W, Hh); const attrC = canvas(W, Hh); const solidC = canvas(W, Hh); const stairsC = canvas(W, Hh);
    const anyFade = os.items.some((it) => it.kind === 'area' && it.edge === 'fade');
    const haloC = anyFade ? canvas(W, Hh) : canvas(1, 1);
    const kitC = kits.size ? canvas(W, Hh) : canvas(1, 1); // (Beta 3.36: the wall kits, where they lie)
    // (Beta 3.43) the living map: four small paintings at half the picture's size; only made when an effect is drawn
    const LS = 0.5; const anyLive = os.items.some((it) => it.kind === 'live' && it.fx !== 'none');
    const lw = Math.max(1, Math.round(W * LS)); const lh = Math.max(1, Math.round(Hh * LS));
    // Speed 2 (WB11): the living map (four half-size paintings joined and saved as an exact picture) was painted and
    // packed again with every picture of the drawing, also for a room drawn at the other end of the map. It depends
    // on the effects and on the shapes of what lies near them (all shapes, where an effect is poured: it runs over
    // every floor joined to its spot): with those unchanged, the bytes of the last one are handed on.
    const liveKey = anyLive ? `${liveKeyOf(os, [X0, Y0, nsx, nsy, g, P, LS], lib, flatOf(map))}${q ? `q${q}` : ''}` : null;
    const liveWas = liveKey && liveMemo && liveMemo.key === liveKey ? liveMemo : null;
    let lv = null;
    if (anyLive && !liveWas) {
      lv = { any: false, cvs: [] };
      for (const n of ['a', 'b', 'c', 'd']) { const c2 = canvas(lw, lh); const g2 = c2.getContext('2d'); g2.fillStyle = '#000000'; g2.fillRect(0, 0, lw, lh); g2.setTransform(LS, 0, 0, LS, 0, 0); lv[n] = g2; lv.cvs.push(c2); }
      if (os.items.some((it) => it.kind === 'live' && it.fx === 'wet')) { const c2 = canvas(lw, lh); const g2 = c2.getContext('2d'); g2.fillStyle = '#000000'; g2.fillRect(0, 0, lw, lh); g2.setTransform(LS, 0, 0, LS, 0, 0); lv.w = g2; lv.wc = c2; } // (6 Dec 2026: the wet floor's own painting, see paint)
    }
    await paint(os, lib, T, k, P, org, loaded, { lv, fg: floorC.getContext('2d'), ag: attrC.getContext('2d', CPU), sg: solidC.getContext('2d'), tg: stairsC.getContext('2d'), hg: anyFade ? haloC.getContext('2d') : null, kg: kits.size ? kitC.getContext('2d') : null }, pats, null, flatOf(map));
    const tm = { paint: Math.round(performance.now() - t0), mixBase: Math.round(prof.mix) }; let tl = performance.now();
    say(ph[0]);
    // ---- light and shadow (WebGL 2) ----
    const C = gl2();
    let out = null; let sharp = null; let saved = null; let flat = false;
    if (C) {
      try {
        if (api.failNext) { api.failNext = false; throw new Error('test: the graphics card failed'); } // (for the self-test)
        const r = await shade(C, W, Hh, P, org, os, { floorC, attrC, solidC, stairsC, haloC, kitC, hole: !!map.hole, say: (f) => say(ph[0] + (ph[1] - ph[0]) * f) }, async (R) => {
          for (const c of [floorC, attrC, solidC, stairsC, haloC, kitC]) c.width = c.height = 0; // (let go before the tiles)
          tm.light = Math.round(performance.now() - tl); tl = performance.now();
          // (Beta 3.31) the base's file is made while the tiles are painted
          drawDoors(R.outC.getContext('2d'), os, T, P, doorPaints(os, lib, P, org, loaded, pats, g, flatOf(map))); saved = { cv: R.outC, blob: encodeTurned(R.outC, q) };
          if (bx.sharp) sharp = await sharpTiles(C, R, { map, q, lib, bx, loaded, pats, W, Hh, org, prev, anyFade, stale: check, have: opt.have, say: (f) => say(ph[1] + (ph[2] - ph[1]) * f) });
          tm.tiles = Math.round(performance.now() - tl); tl = performance.now();
        });
        out = r;
      } catch (err) {
        if (err && err.stale) { // (given up: the big paintings are let go, nothing falls back to the flat picture)
          for (const c of [floorC, attrC, solidC, stairsC, haloC, kitC]) c.width = c.height = 0;
          if (lv) for (const c2 of lv.cvs) c2.width = c2.height = 0;
          throw err;
        }
        console.error(err); out = null; sharp = null;
        // Speed 3 (WC10): the graphics card failed while the picture was made. The flat painting below stands in, and
        // is marked (flat): the Draw tool makes the picture once more before it keeps one. The context is let go, so
        // what the failed picture left on the card goes with it and the next one starts afresh (a failed picture left
        // six or more textures as big as the picture behind, and one failure could leave a map flat until its next edit).
        flat = true;
        try { const lose = C.gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch { /* */ }
        GLC = null;
      }
    }
    if (!out) { // no graphics card: the flat painting with simple dark edges
      if (!floorC.width) { floorC.width = W; floorC.height = Hh; solidC.width = W; solidC.height = Hh; await paint(os, lib, T, k, P, org, loaded, { fg: floorC.getContext('2d'), sg: solidC.getContext('2d') }, pats, null, flatOf(map)); }
      out = canvas(W, Hh); const o = out.getContext('2d', CPU);
      o.save(); o.shadowColor = 'rgba(0,0,0,0.9)'; o.shadowBlur = P * 0.25; o.drawImage(floorC, 0, 0); o.restore();
      o.drawImage(solidC, 0, 0);
    }
    const base = out; const bk = 1; // (Beta 3.31: with sharp tiles the base is half size already, see boxOf)
    let blob = null;
    if (saved && saved.cv === out) blob = await saved.blob;
    else { drawDoors(out.getContext('2d'), os, T, P, doorPaints(os, lib, P, org, loaded, pats, g, flatOf(map))); blob = await encodeTurned(base, q); }
    tm.base = Math.round(performance.now() - tl);
    // the big paintings are let go at once: canvases can hold memory of the graphics card until they are collected,
    // and a drawing session makes many pictures
    for (const c of [floorC, attrC, solidC, stairsC, haloC, kitC, out, base]) c.width = c.height = 0;
    say(ph[2]);
    if (opt.stale && opt.stale()) { if (lv) for (const c2 of lv.cvs) c2.width = c2.height = 0; check(); }
    if (api.slowBy) await new Promise((res) => setTimeout(res, api.slowBy)); // (the self-test: a picture that takes its time, as a big one does)
    const tw0 = performance.now();
    const sw = await sightKept(os, map, lib, { X0, Y0, nsx, nsy, g }); const walls = sw.walls;
    if (turn) for (const w of walls) { const c = w.c; w.c = [...turnPt(turn, c[0], c[1]), ...turnPt(turn, c[2], c[3])]; } // (their keys and what lies left and right of them stay)
    if (q && sharp) for (const t of sharp.tiles) [t.c, t.r] = TILE_TO[q](t.c, t.r);
    say((ph[2] + 1) / 2); // (the walls for sight are found: the pill stood still at its last number through this)
    tm.sight = Math.round(performance.now() - tw0); tm.sightKept = sw.kept;
    stats.last = { ms: Math.round(performance.now() - t0), ...tm, mix: Math.round(prof.mix), mixN: prof.mixN, maskMade: prof.maskMade, maskKept: prof.maskKept, wetMade: prof.wetMade, wetKept: prof.wetKept, wetMs: Math.round(prof.wetMs), tilePaint: Math.round(prof.tPaint), tileGl: Math.round(prof.tGl), tileEnc: Math.round(prof.tEnc), dots: W * Hh, P, sharpP: sharp ? sharp.P : 0, made: sharp ? sharp.tiles.filter((x) => x.blob).length : 0, kept: sharp ? sharp.tiles.filter((x) => !x.blob).length : 0, tileThings: prof.tThings, scaledMade: kept.scaledMade - kept0.scaledMade, scaledKept: kept.scaled - kept0.scaled, matsMade: kept.matsMade - kept0.matsMade, matsKept: kept.mats - kept0.mats };
    // (Beta 3.43) the living map goes along as a file of its own (exact, not squeezed with losses): a b over c d
    let live = null;
    if (liveWas) live = liveWas.blob;
    if (lv) {
      if (lv.wc) { // (6 Dec 2026) the wet floor into c's red: c without its red, then the wet floor's added
        if (lv.wet) { const g2 = lv.c; g2.save(); g2.setTransform(1, 0, 0, 1, 0, 0); g2.globalCompositeOperation = 'multiply'; g2.fillStyle = '#00ffff'; g2.fillRect(0, 0, lw, lh); g2.globalCompositeOperation = 'lighter'; g2.drawImage(lv.wc, 0, 0); g2.restore(); }
        lv.wc.width = lv.wc.height = 0;
      }
      if (lv.any) {
        const tw = q % 2 ? lh : lw; const th = q % 2 ? lw : lh;
        const all = canvas(tw * 2, th * 2); const g2 = all.getContext('2d');
        lv.cvs.forEach((c2, n) => { const o = turned(c2, q); g2.drawImage(o, (n % 2) * tw, Math.floor(n / 2) * th); if (o !== c2) o.width = o.height = 0; });
        live = await new Promise((res) => all.toBlob(res, 'image/png'));
        all.width = all.height = 0;
      }
      for (const c2 of lv.cvs) c2.width = c2.height = 0;
      liveMemo = { key: liveKey, blob: live };
    }
    if (stats.last) stats.last.liveKept = !!liveWas;
    if (stats.last) { stats.last.flat = flat; stats.last.rises = prof.rises; stats.last.breaths = prof.breaths; stats.last.gl = prof.gl || null; }
    let x = X0; let y = Y0; if (turn) { const [ax, ay] = turnPt(turn, X0, Y0); const [bx2, by2] = turnPt(turn, X0 + nsx * g, Y0 + nsy * g); x = Math.min(ax, bx2); y = Math.min(ay, by2); }
    return { blob, x, y, scale: (g / P) * bk, nw: Math.round((q % 2 ? Hh : W) / bk), nh: Math.round((q % 2 ? W : Hh) / bk), walls, sharp, live, flat };
  }

  // the base's light and shadow; then (more) is given what the sharp tiles need while it is still on the card
  async function shade(C, W, Hh, P, org, os, cv, more) {
    const { gl } = C;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (W > max || Hh > max) return null;
    if (C.canvas.width !== 1) C.canvas.width = C.canvas.height = 1; // (everything is drawn off screen)
    const tFloor = tex(gl, W, Hh, cv.floorC, { nearest: true });
    const tAttr = tex(gl, W, Hh, cv.attrC, { nearest: true });
    const tSolid = tex(gl, W, Hh, cv.solidC, { nearest: true });
    const tStairs = tex(gl, W, Hh, cv.stairsC, { nearest: true });
    const tHalo = tex(gl, cv.haloC.width, cv.haloC.height, cv.haloC, { nearest: true });
    const tKit = tex(gl, cv.kitC.width, cv.kitC.height, cv.kitC, { nearest: true }); const hasKit = cv.kitC.width > 1 ? 1 : 0;
    const M = await matTextures(C, P); const KA = await kitLayers(C, P);
    // floors (and stairs) are inside; distances both ways, and inside wall lines
    // (WB1: how long each part takes; with api.glSync the graphics card is waited for at each one, for measuring)
    let tg = performance.now(); const gp = {}; const part = (k) => { if (api.glSync) gl.finish(); const n = performance.now(); gp[k] = Math.round(n - tg); tg = n; };
    part('upload');
    const merged = target(gl, W, Hh);
    run(C, prog(C, 'inside', FS_INSIDE), W, Hh, merged.fb, { size: [W, Hh] }, { a: tFloor, s: tStairs });
    const pace = pacer(gl);
    const say = cv.say || (() => {});
    const outJ = await flood(C, W, Hh, merged.t, 0, 0, pace, os.items.some((it) => it.kind === 'area' && it.ew) ? { attrT: tAttr, P } : null); // seeds: inside → for outside dots, the nearest floor
    say(0.15);
    const inJ = await flood(C, W, Hh, merged.t, 0, 1, pace); // seeds: outside → for floor dots, the nearest edge
    say(0.3);
    const solJ = await flood(C, W, Hh, tSolid, 1, 1, pace); // inside wall lines: how far to their side
    const SA = shadowOf(os); const nearS = SA.all > 0 ? await flood(C, W, Hh, tSolid, 1, 0, pace) : null; // (Beta 3.35: for shadows all around, the nearest wall line or pillar)
    say(0.4);
    gl.deleteTexture(merged.t); gl.deleteFramebuffer(merged.fb); // (what is no longer needed goes at once: a big map needs the room)
    part('floods');
    const Ht = target(gl, W, Hh);
    await runBands(C, prog(C, 'height', FS_HEIGHT), W, Hh, Ht.fb, { size: [W, Hh], P, org, matSq: M.sq, kitSq: KA.sq, hasKit, hole: cv.hole ? 1 : 0 }, { floorT: tFloor, attrT: tAttr, solidT: tSolid, stairsT: tStairs, outJ, inJ, solJ, kitT: tKit, kitA: KA, ...M.t }, pace);
    for (const t of [tSolid, tStairs, solJ]) gl.deleteTexture(t);
    part('height');
    say(0.6);
    const a = ((os.sun ?? 135) * Math.PI) / 180; const el = (40 * Math.PI) / 180;
    const L = [Math.cos(a) * Math.cos(el), -Math.sin(a) * Math.cos(el), Math.sin(el)];
    const S = shadowOf(os); // (Beta 3.35: how long, and how much all around)
    // the picture and (a second output) the light alone
    const Sh = target(gl, W, Hh); const Lt = tex(gl, W, Hh, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, Sh.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, Lt, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    await runBands(C, prog(C, 'shade', FS_SHADE), W, Hh, Sh.fb, { size: [W, Hh], P, org, matSq: M.sq, L, voidC: VOID, shT: S.tan, shK: S.k, shA: S.all, hasKit, kitSq: KA.sq, hole: cv.hole ? 1 : 0 }, { hT: Ht.t, floorT: tFloor, attrT: tAttr, haloT: tHalo, outJ, inJ, nearS: nearS || outJ, kitT: tKit, kitA: KA, ...M.t }, pace);
    if (nearS) gl.deleteTexture(nearS);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    part('shade');
    say(1);
    // read back into a painting in memory (rows come out top first, as the paintings went in)
    const outC = document.createElement('canvas'); outC.width = W; outC.height = Hh;
    {
      gl.bindFramebuffer(gl.FRAMEBUFFER, Sh.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
      const px = new Uint8Array(W * Hh * 4);
      gl.readPixels(0, 0, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, px);
      outC.getContext('2d', CPU).putImageData(new ImageData(new Uint8ClampedArray(px.buffer), W, Hh), 0, 0);
    }
    part('read'); prof.gl = gp;
    gl.deleteTexture(Sh.t); gl.deleteFramebuffer(Sh.fb);
    for (const t of [tFloor, tHalo, tKit, Ht.t]) gl.deleteTexture(t);
    gl.deleteFramebuffer(Ht.fb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // the light is stretched smoothly on the tiles
    gl.bindTexture(gl.TEXTURE_2D, Lt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    try { if (more) await more({ outJ, inJ, attrT: tAttr, lightT: Lt, pace, outC }); }
    finally { for (const t of [outJ, inJ, tAttr, Lt]) gl.deleteTexture(t); }
    return outC;
  }
  const VOID = [0, 0, 0]; // (Beta 3.25: black, as the table around: a drop ends in it without a seam)
  // Beta 3.25: how long the shadows are (the tangent of the sun's height for them) and how dark; the light on slopes
  // keeps its 40° (walls keep their relief). Beta 3.35: a length from 0 (none) to 1 (the sun at 33°) instead of short /
  // long / off (short was 0.35, long 0.75), and shadows all around (0 to 1: caves)
  function shadowOf(os) {
    const len = Number.isFinite(os.shadowLen) ? os.shadowLen : os.shadows === 'off' ? 0 : os.shadows === 'long' ? 0.75 : 0.35;
    const all = Number.isFinite(os.shadowAll) ? os.shadowAll : 0;
    return { len, all, tan: len > 0 ? 1 / (1.55 * len) : 0, k: len > 0 ? 0.4 + 0.12 * len : 0 };
  }
  // the materials (repeating, at their own squares), painted at P dots a square
  // Speed 2 (WB4): kept with the graphics context for the three sizes used last (every picture made all five anew,
  // for the base and again for the tiles, from 2048 dots each)
  // (25 Nov 2026) a wall kit as a square picture, for rock and cliffs made of it: its run laid as eight courses, each
  // th dots high and a square on the map, every other one moved by half a run (eight squares across: stones about as
  // big as Stone's on a cliff. At a wall's own size, 0.45 squares a course, a rock face looked studded)
  const KIT_SQ = 8; // (squares the picture spans)
  async function kitSquare(id, th) {
    const url = kitUrl(id, 'run'); const img = await image(url);
    const w = th * 8; const gain = kitGain(id);
    const key = `${url}@square@${th}${gain < 1 ? `*${gain}` : ''}`;
    if (!SCALED.has(key) && img.decode) await img.decode().catch(() => {});
    return keptScaled(key, () => {
      const run = dimmed(scaledTo(img, w, th), gain);
      const c = document.createElement('canvas'); c.width = c.height = w; const q = c.getContext('2d');
      if (FENCE.has(id)) { q.fillStyle = '#3c3a38'; q.fillRect(0, 0, w, w); } // (a fence as rock: dark ground between its posts)
      for (let r = 0; r < 8; r++) { if (r % 2) { q.drawImage(run, -w / 2, r * th); q.drawImage(run, w / 2, r * th); } else q.drawImage(run, 0, r * th); }
      run.width = run.height = 0;
      return c;
    });
  }
  // (9 Dec 2026) a floor or an own tile as a layer: the tile repeated, th * 8 dots across, spanning its own squares, its
  // joints where the grid has them (its off). Not found: a grey stone
  async function tileSquare(id, th, lib) {
    const w = th * 8; const src = layerSrc(id, lib);
    let img = null; if (src) try { img = await image(src.url); } catch { img = null; }
    if (!img) { const c = document.createElement('canvas'); c.width = c.height = w; const q = c.getContext('2d'); q.fillStyle = '#6b6863'; q.fillRect(0, 0, w, w); return { cv: c, squares: 4 }; }
    const s = src.squares || 4; const off = src.off || [0, 0];
    const key = `${src.url}@layer@${w}@${s}@${off[0]},${off[1]}`;
    if (!SCALED.has(key) && img.decode) await img.decode().catch(() => {});
    return { squares: s, cv: keptScaled(key, () => {
      const pic = scaledTo(img, w, w);
      const c = document.createElement('canvas'); c.width = c.height = w; const q = c.getContext('2d');
      const fx = (((off[0] || 0) / s) % 1 + 1) % 1; const fy = (((off[1] || 0) / s) % 1 + 1) % 1;
      for (const dx of [0, w]) for (const dy of [0, w]) q.drawImage(pic, dx - fx * w, dy - fy * w);
      pic.width = pic.height = 0;
      return c;
    }) };
  }
  // the kits this drawing uses on rock and cliffs (slotNow.kits), as one stack of pictures; none: a stack of one dot
  // (the light step must have one to look at). Kept with the graphics context for the four used last.
  async function kitLayers(C, P) {
    const kits = slotNow.kits; const th = Math.max(4, Math.min(128, Math.round(P))); // (at most 1024 dots across)
    const key = kits.length ? `${th}|${slotNow.sig}` : 'none';
    C.kitA = C.kitA || new Map();
    const was = C.kitA.get(key); if (was) { C.kitA.delete(key); C.kitA.set(key, was); return was; }
    const cvs = []; const sq = new Array(15).fill(KIT_SQ);
    for (let n = 0; n < kits.length; n++) {
      if (KIT_ONLY.has(kits[n])) { cvs.push(await kitSquare(kits[n], th)); continue; }
      const L = await tileSquare(kits[n], th, slotNow.lib); cvs.push(L.cv); sq[n] = L.squares;
    }
    const { gl } = C; const w = kits.length ? th * 8 : 1; const T3 = gl.TEXTURE_2D_ARRAY;
    const t = gl.createTexture(); gl.bindTexture(T3, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage3D(T3, 0, gl.RGBA8, w, w, Math.max(1, kits.length), 0, gl.RGBA, gl.UNSIGNED_BYTE, kits.length ? null : new Uint8Array(4));
    cvs.forEach((cv, k) => gl.texSubImage3D(T3, 0, 0, 0, k, w, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv));
    gl.texParameteri(T3, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(T3, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (kits.length) gl.generateMipmap(T3);
    gl.texParameteri(T3, gl.TEXTURE_MIN_FILTER, kits.length ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST); gl.texParameteri(T3, gl.TEXTURE_MAG_FILTER, kits.length ? gl.LINEAR : gl.NEAREST);
    gl.bindTexture(T3, null);
    const A = { array: t, sq };
    C.kitA.set(key, A);
    while (C.kitA.size > 4) { const [k0, old] = C.kitA.entries().next().value; C.kitA.delete(k0); gl.deleteTexture(old.array); }
    return A;
  }
  // the five materials (repeating, at their own squares), painted at P dots a square
  async function matTextures(C, P) {
    C.mats = C.mats || new Map();
    const was = C.mats.get(P); if (was) { C.mats.delete(P); C.mats.set(P, was); kept.mats++; return was; }
    const { gl } = C; const list = [];
    // (those not halved yet are unpacked first, all at once and off the drawing thread: 2048 x 2048 each)
    const imgs = await Promise.all(MATERIALS.map((m) => image(DIR + m.file)));
    await Promise.all(imgs.map((i, n) => (i.decode && !SCALED.has(halfKey(DIR + MATERIALS[n].file)) ? i.decode().catch(() => {}) : null)));
    for (const m of MATERIALS) { const img = await image(DIR + m.file); const sc = scaledMat(DIR + m.file, img, m.squares * P); list.push(tex(gl, 0, 0, sc, { repeat: true, mip: true })); sc.width = sc.height = 0; }
    const ts = list.slice(); while (ts.length < 5) ts.push(ts[0]);
    const sq = MATERIALS.slice(0, 5).map((m) => m.squares); while (sq.length < 5) sq.push(4);
    const M = { list, sq, t: { mtl0: ts[0], mtl1: ts[1], mtl2: ts[2], mtl3: ts[3], mtl4: ts[4] } };
    C.mats.set(P, M); kept.matsMade++;
    while (C.mats.size > 3) { const [p0, old] = C.mats.entries().next().value; C.mats.delete(p0); for (const t of old.list) gl.deleteTexture(t); }
    return M;
  }

  const FS_INSIDE = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o; uniform sampler2D a, s; uniform vec2 size;
void main(){ ivec2 p = ivec2(floor(v_uv * size)); float f = max(texelFetch(a, p, 0).a, texelFetch(s, p, 0).g); o = vec4(0.0, 0.0, 0.0, f >= 0.5 ? 1.0 : 0.0); }`;
  Object.assign(PROGS, { seed: FS_SEED, jfa: FS_JFA, inside: FS_INSIDE, height: FS_HEIGHT, shade: FS_SHADE, sharp: FS_SHARP });

  // Beta 3.25: the sharp tiles. Tiles lie on whole squares from the grid's origin (ts squares across), so they stay
  // where they are when the drawing grows. A tile whose key is unchanged is kept as it is.
  async function sharpTiles(C, R, a) {
    const { gl } = C; const { map, lib, bx, loaded, pats, W, Hh, org, prev, anyFade } = a; const say = a.say || (() => {});
    const os = map.os; const { g, ox, oy, sx0, sy0, sx1, sy1 } = bx; const { P: PH, ts } = bx.sharp; const kits = kitsOf(os).size > 0;
    const TD = ts * PH; const kH = PH / g; const s = PH / bx.P;
    const sunA = ((os.sun ?? 135) * Math.PI) / 180; const sunE = (40 * Math.PI) / 180; const L = [Math.cos(sunA) * Math.cos(sunE), -Math.sin(sunA) * Math.cos(sunE), Math.sin(sunE)];
    const keep = new Set(prev && prev.P === PH && prev.ts === ts ? (prev.tiles || []).map((t) => t.h) : []);
    if (a.have) for (const h of a.have) keep.add(h); // (Speed 1, WA8: a tile of an earlier state of the drawing that is still on the disk: its key says it is the same picture)
    const tiles = []; let M = null; let KA = null; const saving = [];
    // the tiles there are, and which of them must be made (for how far along it is)
    const all = [];
    for (let r = Math.floor(sy0 / ts); r <= Math.floor((sy1 - 1) / ts); r++) {
      for (let c = Math.floor(sx0 / ts); c <= Math.floor((sx1 - 1) / ts); c++) {
        const h = tileKey(map, lib, bx, c, r);
        if (h) all.push({ c, r, h }); // (nothing shows where it has no key)
      }
    }
    const toMake = all.filter((t) => !keep.has(t.h)).length; let madeN = 0;
    try {
      for (const { c, r, h } of all) {
        {
          if (keep.has(h)) { tiles.push({ c, r, h }); continue; }
          if (a.stale) a.stale(); // (Speed 1, WA5: between two tiles nothing is half made)
          M = M || await matTextures(C, PH); KA = KA || await kitLayers(C, PH);
          const tx0 = ox + c * ts * g; const ty0 = oy + r * ts * g;
          const T = (x, y) => [(x - tx0) * kH, (y - ty0) * kH];
          const tp0 = performance.now();
          const fc = canvas(TD, TD); const sc = canvas(TD, TD); const hc = anyFade ? canvas(TD, TD) : canvas(1, 1); const kc = kits ? canvas(TD, TD) : canvas(1, 1);
          const nr = tileNear(map, bx, c, r);
          const clip = api.noCull ? null : { only: new Set(nr.items), doors: new Set(nr.doors), box: nr.box, g };
          await paint(os, lib, T, kH, PH, [(ox - tx0) * kH, (oy - ty0) * kH], loaded, { fg: fc.getContext('2d'), sg: sc.getContext('2d'), hg: anyFade ? hc.getContext('2d') : null, kg: kits ? kc.getContext('2d') : null }, pats, clip, flatOf(map));
          const tF = tex(gl, TD, TD, fc, { nearest: true }); const tS = tex(gl, TD, TD, sc, { nearest: true }); const tH = tex(gl, hc.width, hc.height, hc, { nearest: true }); const tK = tex(gl, kc.width, kc.height, kc, { nearest: true });
          fc.width = fc.height = 0; sc.width = sc.height = 0; hc.width = hc.height = 0; kc.width = kc.height = 0;
          const tp1 = performance.now(); prof.tPaint += tp1 - tp0;
          const O = target(gl, TD, TD);
          await runBands(C, prog(C, 'sharp', FS_SHARP), TD, TD, O.fb, { size: [TD, TD], tileO: [c * ts * PH, r * ts * PH], loSize: [W, Hh], orgLo: org, s, P: PH, matSq: M.sq, kitSq: KA.sq, voidC: VOID, L, hasKit: kits ? 1 : 0, hole: map.hole ? 1 : 0 }, { floorH: tF, solidH: tS, haloH: tH, kitH: tK, kitA: KA, outJ: R.outJ, inJ: R.inJ, attrT: R.attrT, lightT: R.lightT, ...M.t }, R.pace);
          const px = new Uint8Array(TD * TD * 4);
          gl.bindFramebuffer(gl.FRAMEBUFFER, O.fb); gl.readPixels(0, 0, TD, TD, gl.RGBA, gl.UNSIGNED_BYTE, px);
          gl.deleteTexture(tF); gl.deleteTexture(tS); gl.deleteTexture(tH); gl.deleteTexture(tK); gl.deleteTexture(O.t); gl.deleteFramebuffer(O.fb);
          const oc = canvas(TD, TD); const o = oc.getContext('2d', CPU);
          o.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), TD, TD), 0, 0);
          drawDoors(o, os, T, PH, doorPaints(os, lib, PH, [(ox - tx0) * kH, (oy - ty0) * kH], loaded, pats, g, flatOf(map)), clip && clip.box);
          let jpg = true; for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) { jpg = false; break; }
          const tp2 = performance.now(); prof.tGl += tp2 - tp1;
          // (Beta 3.31) its file is made while the next tiles are painted, a few at a time
          const tile = { c, r, h, jpg, blob: null };
          const job = encodeTurned(oc, a.q, jpg).then((b) => { tile.blob = b; oc.width = oc.height = 0; });
          saving.push(job); tiles.push(tile);
          if (saving.length >= 6) await saving.shift();
          prof.tEnc += performance.now() - tp2;
          say(++madeN / Math.max(1, toMake));
        }
      }
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    const te = performance.now(); await Promise.all(saving); prof.tEnc += performance.now() - te;
    return { P: PH, ts, tiles };
  }
  // ---------- Beta 3.33: doors and windows of any length ----------
  // Where a door sits in its wall. A door lies on a grid line; on a room's edge the wall lies outside the floor, so the
  // door goes onto the middle of that wall band (0.225 squares out); in a wall line, on its middle. thick: the wall's
  // thickness; `empty`: nothing lies beyond the wall there (the doorway fades into the dark); `bandFloor`: another
  // floor lies over the wall there (no wall to open). Used by the picture and by the live leaves (scene-view.js).
  function doorPlace(os, d, g) {
    const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1; const ux = (d.x2 - d.x1) / L; const uy = (d.y2 - d.y1) / L;
    const nx = -uy; const ny = ux; const mx = (d.x1 + d.x2) / 2; const my = (d.y1 + d.y2) / 2;
    // a wall line along it
    for (const it of os.items) {
      if (it.kind !== 'line') continue;
      for (let k2 = 0; k2 + 1 < it.pts.length; k2++) {
        const [ax, ay] = it.pts[k2]; const [bx, by] = it.pts[k2 + 1]; const lx = bx - ax; const ly = by - ay; const ll = Math.hypot(lx, ly) || 1;
        if (Math.abs((lx * uy - ly * ux) / ll) > 0.05) continue; // (not along it)
        const t2 = ((mx - ax) * lx + (my - ay) * ly) / (ll * ll); const off = ((ax - mx) * nx + (ay - my) * ny);
        if (t2 > -0.01 && t2 < 1.01 && Math.abs(off) < it.w / 2) return { off, thick: it.w, mat: it.mat || 'stone_wall', side: 0, line: true };
      }
    }
    // a room's edge: which side has floor just beyond the door's ends (the doorway itself may have floor on both)
    const at = (x, y) => areaAt(os, x, y);
    let pos = 0; let neg = 0; let room = null;
    for (const [ex, ey] of [[d.x1 - ux * 0.3 * g, d.y1 - uy * 0.3 * g], [d.x2 + ux * 0.3 * g, d.y2 + uy * 0.3 * g], [mx, my]]) {
      const a = at(ex + nx * 0.2 * g, ey + ny * 0.2 * g); const b = at(ex - nx * 0.2 * g, ey - ny * 0.2 * g);
      if (a) { pos++; room = room || a; } if (b) { neg++; room = room || b; }
    }
    if (!room) return { off: 0, thick: 0.45 * g, mat: 'stone_wall', side: 0 };
    const sgn = pos > neg ? -1 : neg > pos ? 1 : 0; // (the wall lies on the side with less floor)
    const inside = sgn ? at(mx - nx * sgn * 0.2 * g, my - ny * sgn * 0.2 * g) || room : room;
    const mat = inside.edge === 'walls' || inside.edge === 'rock' ? inside.mat || DEFAULT_MAT[inside.edge] : 'stone_wall';
    const wide = inside.edge === 'walls' ? edgeW(inside) : 0.45; const half = wide / 2; const past = Math.max(0.8, wide + 0.35); // (in rock a door stands at its face)
    const empty = sgn !== 0 && !at(mx + nx * sgn * past * g, my + ny * sgn * past * g);
    const bandFloor = sgn !== 0 && !!at(mx + nx * sgn * half * g, my + ny * sgn * half * g); // (another floor lies over the wall there)
    return { off: sgn * half * g, thick: wide * g, mat, side: sgn, empty, floor: inside, bandFloor };
  }
  // Beta 3.34: no frame (Glinn: "the frame is too much"), just the door. Where a door lies on a wall the wall opens:
  // the room's floor runs through it, and the cut ends of the wall shade the doorway (more on the side away from the
  // sun). A window sits in a niche: the wall's own stone, the part the window sits in shaded as if deeper down, with a
  // stop at each end holding it. Secret doors show nothing. The leaves are drawn live on both screens (scene-view.js).
  const NICHE = { stop: 0.1, stopW: 0.33 }; // (squares: how far a window's stops reach along it, and across; Beta 3.35: wider, for the thicker glass)
  // Speed 2 (WB3): where each door sits is worked out once for a picture and all its tiles (it was done for every door
  // of the map in every tile: up to nine looks at all floors each). box: only the doors that reach into it.
  const placeMemo = new WeakMap();
  const placeOf = (os, d, g) => { let m = placeMemo.get(d); if (!m || m.os !== os || m.g !== g) { m = { os, g, pl: doorPlace(os, d, g) }; placeMemo.set(d, m); } return m.pl; };
  function drawDoors(o, os, T, P, dc, box) {
    if (!dc) return;
    const { g, org, floorPat } = dc;
    const sun = (((os.sun ?? 135) * Math.PI) / 180); const sx = Math.cos(sun); const sy = -Math.sin(sun); // (toward the light)
    const k = P / g;
    for (const d of os.doors) {
      if (d.door === 2) continue;
      const pl = placeOf(os, d, g); const win = d.kind === 'window';
      if (!pl.line && (!pl.side || pl.bandFloor)) continue; // (no wall here: floor on both sides, or another floor over it)
      if (box) { const m = Math.abs(pl.off) + pl.thick / 2 + 0.4 * g; if (Math.max(d.x1, d.x2) + m < box[0] || Math.min(d.x1, d.x2) - m > box[2] || Math.max(d.y1, d.y2) + m < box[1] || Math.min(d.y1, d.y2) - m > box[3]) continue; }
      const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1); if (L * k < 2) continue;
      const ux = (d.x2 - d.x1) / L; const uy = (d.y2 - d.y1) / L;
      const [ax, ay] = T(d.x1 - uy * pl.off, d.y1 + ux * pl.off);
      const S = L * k; const bd = pl.thick * k; const ang = Math.atan2(uy, ux);
      const lsx = sx * Math.cos(-ang) - sy * Math.sin(-ang); // (the sun along it)
      o.save(); o.translate(ax, ay); o.rotate(ang);
      if (win) windowNiche(o, S, bd, P, sx, sy);
      else doorway(o, pl, S, bd, P, lsx, new DOMMatrix().rotate((-ang * 180) / Math.PI).translate(org[0] - ax, org[1] - ay), floorPat);
      o.restore();
    }
  }
  // a doorway through the wall (in a wall line the line is cut already, see paint)
  function doorway(o, pl, S, bd, P, lsx, onGrid, floorPat) {
    if (!pl.line && pl.floor) {
      const fp = floorPat(o, pl.floor, onGrid);
      if (fp) {
        o.fillStyle = fp; o.fillRect(0, -bd / 2, S, bd); o.fillStyle = 'rgba(0,0,0,0.3)'; o.fillRect(0, -bd / 2, S, bd);
        if (pl.empty) { // (toward the dark beyond: the floor fades into it, as the wall's edge does)
          const out = pl.side > 0 ? bd / 2 : -bd / 2; const f = 0.16 * P; const gr = o.createLinearGradient(0, out - Math.sign(out) * f, 0, out);
          gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.7)'); o.fillStyle = gr; o.fillRect(0, Math.min(out, out - Math.sign(out) * f), S, f);
        }
      }
    }
    // the cut ends of the wall: their shadow into the doorway (more on the side away from the sun), a dark seam
    const w = 0.18 * P; const seam = 1.5 * P / 140;
    for (const [x0, dir, a] of [[0, 1, 0.42 + 0.33 * Math.max(0, -lsx)], [S, -1, 0.42 + 0.33 * Math.max(0, lsx)]]) {
      const gr = o.createLinearGradient(x0, 0, x0 + dir * w, 0); gr.addColorStop(0, `rgba(0,0,0,${a.toFixed(3)})`); gr.addColorStop(0.45, `rgba(0,0,0,${(a * 0.35).toFixed(3)})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      o.fillStyle = gr; o.fillRect(Math.min(x0, x0 + dir * w), -bd / 2, w, bd);
      o.fillStyle = 'rgba(8,7,6,0.7)'; o.fillRect(dir > 0 ? x0 : x0 - seam, -bd / 2, seam, bd);
    }
  }
  // a window's niche in the wall (Glinn's sketch, 19 November 2026): across the wall's whole thickness, a stop at each
  // end; the wall there darker, and the wall around it casts its shadow in, away from the sun
  function windowNiche(o, S, bd, P, sx, sy) {
    const e = 0; const h = Math.min(bd * 0.75, NICHE.stopW * P) / 2; const t = bd / 2; // (5 Dec 2026: the stops are blocks of the wall now, wallDecor; the niche is the opening alone)
    const niche = new Path2D();
    niche.moveTo(-e, -t); niche.lineTo(S + e, -t); niche.lineTo(S + e, -h); niche.lineTo(S, -h); niche.lineTo(S, h); niche.lineTo(S + e, h);
    niche.lineTo(S + e, t); niche.lineTo(-e, t); niche.lineTo(-e, h); niche.lineTo(0, h); niche.lineTo(0, -h); niche.lineTo(-e, -h); niche.closePath();
    o.save(); o.clip(niche);
    o.fillStyle = 'rgba(0,0,0,0.5)'; o.fillRect(-e, -t, S + 2 * e, bd); // (deeper down: darker)
    const around = new Path2D(); around.rect(-e - P, -t - P, S + 2 * e + 2 * P, bd + 2 * P); around.addPath(niche);
    o.shadowColor = 'rgba(0,0,0,0.6)'; o.shadowBlur = Math.max(1, 0.035 * P); o.shadowOffsetX = -sx * 0.05 * P; o.shadowOffsetY = -sy * 0.05 * P;
    o.fillStyle = '#000'; o.fill(around, 'evenodd'); // (only its shadow lands inside: the wall around casts it in)
    o.restore();
    o.lineWidth = Math.max(1, P / 140); o.strokeStyle = 'rgba(10,9,8,0.55)'; o.stroke(niche);
  }
  // what drawDoors needs to paint with: the floors' tiles as patterns, on the grid
  function doorPaints(os, lib, P, org, loaded, pats, g, flat) {
    const scaledOf = (t) => {
      const key = `${t.url}@${t.squares || 4}@door@${P}`;
      if (!pats.has(key)) { const im = loaded.get(t.url); if (!im) return null; pats.set(key, { cv: scaledTile(t, im, P) }); }
      return pats.get(key).cv;
    };
    return {
      g, org,
      floorPat: (o, area, m) => {
        const t = area.tile && tileInfo(area.tile, lib); if (!t) return null;
        const cv = scaledOf(t); if (!cv) return null;
        return tilePat(o, cv, t, P, m, flat);
      },
    };
  }

  // ---------- walls for line of sight ----------
  // Where floors meet built walls or rock, the outline blocks sight; wall lines and pillars do too. Ledges and cliffs
  // do not (one sees across a drop). Doors sit in the walls as doors. Worked out on a small painting (12 dots a square):
  // its outlines, straightened.
  // Speed 2 (WB11): what the living map depends on. An effect's own data; and, in drawing order with them, the shape
  // of every thing whose box comes within a square and a half of an effect's box (a floor's edge reaches a square, a
  // soft rim a fifth). With a poured effect on the map: every shape.
  let liveMemo = null; // { key, blob }: the last one made
  // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too. Why set limits") The walls going down a painted
  // Drop and up a painted Rise are made of any tile: a wall (its run laid in courses), a floor, or the GM's own ("own:"
  // and its library rel). Their Edge: a building's storeys and windows, a wall's courses and arrow slits, a cliff's
  // ledges, the tile alone, or (Rise) a slope. Water and lava flow down. (10 Dec 2026: a drawing had an edge Drop of its
  // own for a day, and painted its floors' places into the living map; gone, the Drop tile does it)
  const DROP_FACES = ['building', 'wall', 'cliff', 'plain', 'slope']; // (10 Dec 2026: Slope, a bank of the ground all round it: the Rise tile's alone, see faceRow)
  const LIQUID = { clear_water: 1, blue_pool: 1, lagoon: 1, deep_sea: 1, deep_water: 1, sandy_shallows: 1, lava_field: 2, lava_flow: 2 }; // (1 water, 2 lava)
  // (10 Dec 2026) a rise's heights, feet: the Rise tile's card (Effects → Nature)
  const RISE_FT = [5, 10, 15, 20, 30, 50];
  // what the engine lays on walls made of mat: { url, squares, kit, gain, liquid, label } (null: not known here)
  function wallTex(mat, lib) {
    const m = typeof mat === 'string' && mat ? mat : 'concrete_slabs';
    if (m.startsWith('own:')) {
      const rel = m.slice(4); const it = lib && lib.find((x) => x.rel === rel || x.path === rel);
      return it ? { url: it.url || UI.pathToUrl(it.path), squares: it.squares > 0 ? it.squares : 4, label: it.name } : null;
    }
    const t = byId.get(m); if (!t) return null;
    if (t.kind === 'wallkit') return { url: kitUrl(m, 'run'), squares: 4, kit: true, gain: kitGain(m), label: t.label };
    // (11 Dec 2026, Glinn's fronts) a set of fronts: a Building's walls take one of them for each building (fronts, with
    // what glows at night in each); any other Edge is made of the one named as its plain tile
    if (t.kind === 'fronts') return { url: DIR + t.file, squares: t.squares || 4, label: t.label, fronts: t.fronts.map((f) => ({ url: DIR + f.file, glow: f.glow ? DIR + f.glow : null, squares: f.squares, cells: f.cells, off: f.off, dark: f.dark })) };
    return { url: DIR + t.file, squares: t.squares || 4, liquid: LIQUID[t.hex || m] || 0, label: t.label };
  }
  // (6 Dec 2026) A wet floor depends on the floors under it too: their pictures (where the joints lie) and how softly
  // they were drawn.
  function liveKeyOf(os, box, lib, flat) {
    const fx = os.items.filter((it) => it.kind === 'live');
    const wet = fx.some((it) => it.fx === 'wet'); const tl = (it) => { if (!wet || !(it.kind === 'area' || it.kind === 'paint')) return null; const t = tileInfo(it.tile, lib); return t ? [t.url, t.squares, t.off, it.mixW, ...(t.hex ? [flat ? 'columns' : 'rows'] : []), ...(t.v ? [t.v] : [])] : null; };
    const all = fx.some((it) => it.shape === 'fill'); const pad = 1.6 * box[4];
    const fb = fx.map(itemBox);
    const near = (it) => { const b = itemBox(it); return fb.some((q) => b[0] - pad < q[2] && b[2] + pad > q[0] && b[1] - pad < q[3] && b[3] + pad > q[1]); };
    const list = [];
    for (const it of os.items) {
      if (it.kind === 'live') list.push(it);
      else if (it.kind === 'ground') continue; // (it paints nothing into the living map)
      else if (all || near(it)) list.push([it.kind, it.shape, it.pts, it.r, it.w, it.round, it.edge, it.level, it.mixW > 0, it.rough || 0, ...(it.ew ? [`w${it.ew}`] : []), ...(wet ? [tl(it)] : [])]);
    }
    return fingerprint(JSON.stringify([VERSION, box, list]));
  }
  // Speed 2 (WB2): the walls for sight were worked out over the whole map after every edit, in one unbroken block
  // (measured 60 to 195 ms on a large map), also for an edit that cannot change a wall: a texture stroke, an effect,
  // a floor's tile or height. They depend only on the shapes (floors with their edges, cuts, wall lines, pillars,
  // stairs), the doors and the picture's box: the last few results are kept by those.
  const SIGHT = new Map(); const SIGHT_KINDS = new Set(['area', 'cut', 'line', 'pillar', 'stairs']);
  async function sightKept(os, map, lib, box) {
    const shapes = os.items.filter((it) => SIGHT_KINDS.has(it.kind)).map((it) => [it.kind, it.shape, it.pts, it.r, it.w, it.round, it.edge, it.mat, it.rough || 0, it.ew || 0]);
    const key = fingerprint(JSON.stringify([VERSION, box, shapes, os.doors]));
    const was = SIGHT.get(key);
    if (was) { SIGHT.delete(key); SIGHT.set(key, was); return { walls: structuredClone(was), kept: true }; }
    const walls = await sightWalls(os, map, lib, box);
    SIGHT.set(key, structuredClone(walls));
    while (SIGHT.size > 4) SIGHT.delete(SIGHT.keys().next().value);
    return { walls, kept: false };
  }
  // (Speed 2, WB1: it runs in steps and lets the screen breathe between them, as the painting does. It was one block
  // of 60 to 190 ms on a large map. Its work and its answer are the same.)
  async function sightWalls(os, map, lib, box) {
    let sliceAt = performance.now();
    const rest = async () => { if (!api.noBreathe && performance.now() - sliceAt > SLICE_MS) { await nextTask(); sliceAt = performance.now(); prof.breaths++; } };
    const Q = 12; const { X0, Y0, nsx, nsy, g } = box; const k = Q / g;
    const W = nsx * Q; const H = nsy * Q;
    const T = (x, y) => [(x - X0) * k, (y - Y0) * k];
    // red: floors; green: what blocks (wall lines, pillars); blue: what edge the area there has
    const fl = document.createElement('canvas'); fl.width = W; fl.height = H; const fg = fl.getContext('2d', { willReadFrequently: true });
    const at = document.createElement('canvas'); at.width = W; at.height = H; const ag = at.getContext('2d', { willReadFrequently: true });
    const so = document.createElement('canvas'); so.width = W; so.height = H; const sg = so.getContext('2d', { willReadFrequently: true });
    for (const raw of os.items) {
      const it = raw.rough ? { ...raw, coarse: true } : raw; // (XA4: a jagged stroke's walls follow its lobes and large teeth, not every small tooth)
      if (it.kind === 'area') { paintArea(fg, it, T, k, '#fff', false); paintArea(ag, it, T, k, `rgb(${edgeRed(it)},0,0)`, false); }
      else if (it.kind === 'cut') { paintArea(fg, it, T, k, null, true); paintArea(ag, it, T, k, null, true); sg.save(); sg.globalCompositeOperation = 'destination-out'; if (it.shape === 'path' || it.shape === 'brush') stroke(sg, it, T, k, '#000'); else sg.fill(shapePath(it, T)); sg.restore(); }
      else if (it.kind === 'line' || it.kind === 'pillar') paintSolid(sg, it, T, k, '#fff', false);
      else if (it.kind === 'stairs') { const [x, y, w, h] = stairsBox(it, T); fg.fillStyle = '#fff'; fg.fillRect(x, y, w, h); }
    }
    for (const d of os.doors) { const [x1, y1] = T(d.x1, d.y1); const [x2, y2] = T(d.x2, d.y2); sg.save(); sg.globalCompositeOperation = 'destination-out'; sg.lineWidth = Q * 1.2; sg.beginPath(); sg.moveTo(x1, y1); sg.lineTo(x2, y2); sg.stroke(); sg.restore(); }
    await rest();
    const F = fg.getImageData(0, 0, W, H).data; const A = ag.getImageData(0, 0, W, H).data; const S = sg.getImageData(0, 0, W, H).data;
    await rest();
    // Beta 3.25: the walls for sight lie in the middle of what is built, so the players see the near half of the walls
    // (and not only darkness under the fog; the fog's soft edge shows a little more): the middle of a wall band (rock:
    // of its first half square), between two floors the middle of the band that parts them, wall lines along their middle.
    const N = W * H;
    const floor = new Uint8Array(N); const code = new Uint8Array(N);
    for (let i = 0; i < N; i++) { floor[i] = F[i * 4 + 3] >= 128 ? 1 : 0; code[i] = A[i * 4 + 3] >= 128 ? A[i * 4] : 0; }
    // small holes in a floor (where brush strokes almost meet, or a little bit erased) are a lump of wall in the
    // picture: for sight they are like a pillar, a small block in their middle (not walls all round)
    const holes = [];
    {
      const seen = new Uint8Array(N); const small = 3 * Q * Q; // (up to three squares)
      for (let i0 = 0; i0 < N; i0++) {
        if (floor[i0] || seen[i0]) continue;
        const comp = [i0]; seen[i0] = 1; let border = false; let near = 0;
        for (let c = 0; c < comp.length; c++) {
          const i = comp[c]; const x = i % W; const y = (i - x) / W;
          if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
          for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
            if (j < 0) continue;
            if (floor[j]) { near = code[j] || near; continue; }
            if (!seen[j]) { seen[j] = 1; comp.push(j); }
          }
        }
        if (!border && comp.length <= small) { holes.push(comp); for (const i of comp) { floor[i] = 1; code[i] = near; } }
      }
    }
    // (half the band the picture draws: its middle; of rock the first half square. By the red painted: the edge and its thickness)
    const halfOf = (edge, w) => (edge === 'walls' ? w / 2 : Math.min(0.275, w / 2));
    const BAND = Array.from({ length: 256 }, (_, r) => { const e = Math.round(r / 40); const edge = e === EDGE_CODE.walls ? 'walls' : e === EDGE_CODE.rock ? 'rock' : ''; return edge ? halfOf(edge, stepW(edge, Math.round((r - 40 * e) / 3))) * Q + 0.5 : 0; });
    const thickest = Math.max(0.45, ...os.items.map((it) => (it.kind === 'area' && it.edge === 'walls' ? edgeW(it) : 0)));
    const TMAX = Math.max(0.55, thickest / 2 + 0.1) * Q + 2;
    await rest();
    // for the dots near a floor: the nearest floor dot (seed) and how far it is (spread outward, nearest first)
    const seed = new Int32Array(N).fill(-1); const dist = new Float32Array(N).fill(1e9);
    let queue = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!floor[i]) continue;
      seed[i] = i; dist[i] = 0;
      if ((x > 0 && !floor[i - 1]) || (x < W - 1 && !floor[i + 1]) || (y > 0 && !floor[i - W]) || (y < H - 1 && !floor[i + W])) queue.push(i);
    }
    let spins = 0;
    while (queue.length) {
      if ((++spins & 4095) === 0) await rest();
      const next = [];
      for (const i of queue) {
        const x = i % W; const y = (i - x) / W; const s0 = seed[i]; const sx = s0 % W; const sy = (s0 - sx) / W;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; const yy = y + dy; if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx; if (floor[j]) continue;
          const d = Math.hypot(xx - sx, yy - sy); if (d > TMAX || d >= dist[j] - 1e-6) continue;
          dist[j] = d; seed[j] = s0; next.push(j);
        }
      }
      queue = next;
    }
    const inB = new Uint8Array(N); // the near half of the built band: walls, the first of the rock
    for (let i = 0; i < N; i++) if (!floor[i] && seed[i] >= 0) { const t = BAND[code[seed[i]]]; if (t && dist[i] <= t) inB[i] = 1; }
    const isB = (x, y) => x >= 0 && y >= 0 && x < W && y < H && inB[y * W + x] === 1;
    const inV = (x, y) => x >= 0 && y >= 0 && x < W && y < H && (floor[y * W + x] === 1 || inB[y * W + x] === 1);
    const inS = (x, y) => x >= 0 && y >= 0 && x < W && y < H && S[(y * W + x) * 4 + 3] >= 128;
    const out = [];
    const toMap = (x, y) => [X0 + x / k, Y0 + y / k];
    const addLine = (pts) => { for (let i = 0; i < pts.length - 1; i++) { const [x1, y1] = toMap(pts[i][0], pts[i][1]); const [x2, y2] = toMap(pts[i + 1][0], pts[i + 1][1]); out.push([x1, y1, x2, y2]); } };
    const TOL = 1.4; // (about a ninth of a square: smooth, few corners, and still inside the band)
    await rest();
    // (a) the middle of the walls: the outline of floors + near halves where the half is inside it
    for (const loop of contours(W, H, inV)) {
      const n = loop.length - 1; // (closed: the last corner is the first)
      const keep = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const [ax, ay] = loop[i]; const [bx, by] = loop[i + 1];
        const mx = (ax + bx) / 2 - (by - ay) * 0.5; const my = (ay + by) / 2 + (bx - ax) * 0.5; // (the dot on the inside, to the right)
        keep[i] = isB(Math.floor(mx), Math.floor(my)) ? 1 : 0;
      }
      if (keep.every((v) => v)) { addLine(simplify(loop, TOL)); continue; }
      let s0 = keep.indexOf(0); // (start where it is not kept, so a run never wraps)
      let run = null;
      for (let t = 1; t <= n; t++) {
        const i = (s0 + t) % n;
        if (keep[i]) { if (!run) run = [loop[i]]; run.push(loop[i + 1]); }
        else if (run) { addLine(rdp(run, TOL)); run = null; }
      }
      if (run) addLine(rdp(run, TOL));
    }
    await rest();
    // (b) between two floors parted by one band: its middle (where the nearest floor jumps from one side to the other)
    // (and the two floors lie on either side: not just a step along one curved edge, which only gives a little tick)
    const far = (i, j) => {
      const a = seed[i]; const b = seed[j]; if (a < 0 || b < 0) return false;
      const ax = a % W; const ay = (a - ax) / W; const bx = b % W; const by = (b - bx) / W;
      if (Math.hypot(ax - bx, ay - by) <= 2.6) return false;
      const xi = i % W; const xj = j % W; const mx = (xi + xj) / 2; const my = ((i - xi) / W + (j - xj) / W) / 2;
      return (ax - mx) * (bx - mx) + (ay - my) * (by - my) < 0;
    };
    const ridge = new Map(); const rk = (x, y) => x * 100003 + y;
    const link = (ax, ay, bx, by) => { for (const [p, q] of [[[ax, ay], [bx, by]], [[bx, by], [ax, ay]]]) { const key = rk(p[0], p[1]); if (!ridge.has(key)) ridge.set(key, []); ridge.get(key).push(q); } };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!inB[i]) continue;
      if (x + 1 < W && inB[i + 1] && far(i, i + 1)) link(x + 1, y, x + 1, y + 1);
      if (y + 1 < H && inB[i + W] && far(i, i + W)) link(x, y + 1, x + 1, y + 1);
    }
    const take = (key, to) => { const l = ridge.get(key); const at = l.findIndex((q) => q[0] === to[0] && q[1] === to[1]); if (at >= 0) l.splice(at, 1); };
    const walk = (startKey) => {
      const sx = Math.floor(startKey / 100003); const pts = [[sx, startKey - sx * 100003]]; let key = startKey;
      for (let guard = 0; guard < 1e6; guard++) {
        const l = ridge.get(key); if (!l || !l.length) break;
        const q = l.pop(); take(rk(q[0], q[1]), pts[pts.length - 1]); pts.push(q); key = rk(q[0], q[1]);
      }
      if (pts.length > 2) addLine(rdp(pts, TOL)); else if (pts.length === 2) addLine(pts);
    };
    for (const [key, l] of ridge) if (l.length === 1) walk(key); // (lines first, from their ends)
    for (const [key, l] of ridge) while (l.length) walk(key); // (then the rest)
    const traced = out.length; // (Beta 3.36.1: what (a) and (b) traced, to be snapped)
    await rest();
    // (c) wall lines along their middle (where they stand: an erased bit or a door lets through); pillars as a smaller block
    for (const it of os.items) {
      if (it.kind === 'line') {
        for (let i = 0; i < it.pts.length - 1; i++) {
          const [a, b] = [T(...it.pts[i]), T(...it.pts[i + 1])]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.max(1, Math.ceil(L / 0.5));
          let from = null;
          for (let s2 = 0; s2 <= n; s2++) {
            const u = s2 / n; const x = a[0] + (b[0] - a[0]) * u; const y = a[1] + (b[1] - a[1]) * u;
            const on = inS(Math.min(W - 1, Math.floor(x)), Math.min(H - 1, Math.floor(y)));
            if (on && !from) from = [x, y];
            if ((!on || s2 === n) && from) { const end = on ? [x, y] : [a[0] + (b[0] - a[0]) * ((s2 - 1) / n), a[1] + (b[1] - a[1]) * ((s2 - 1) / n)]; if (Math.hypot(end[0] - from[0], end[1] - from[1]) > 0.5) addLine([from, end]); from = null; }
          }
        }
      } else if (it.kind === 'pillar') {
        const [[cx, cy]] = it.pts; const [px, py] = T(cx, cy);
        if (!inS(Math.floor(px), Math.floor(py))) continue;
        const r = it.r * 0.6; const n = it.round ? 6 : 4; const ring = [];
        for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2 + (it.round ? 0 : Math.PI / 4); const rr = it.round ? r : r * Math.SQRT2; ring.push(T(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)); }
        addLine(ring);
      }
    }
    for (const comp of holes) {
      // (audit 25 Dec 2026: only the hole's own box is looked at. It was the whole map for every hole, and a brushed floor has many)
      let x0 = W; let y0 = H; let x1 = 0; let y1 = 0;
      for (const i of comp) { const x = i % W; const y = (i - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const bw = x1 - x0 + 1; const bh = y1 - y0 + 1; const set = new Uint8Array(bw * bh);
      for (const i of comp) { const x = i % W; set[((i - x) / W - y0) * bw + x - x0] = 1; }
      const core = (x, y) => { // (two and a half dots in from its rim)
        if (x < 0 || y < 0 || x >= bw || y >= bh || !set[y * bw + x]) return false;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; const yy = y + dy; if (dx * dx + dy * dy > 6.5) continue; if (xx < 0 || yy < 0 || xx >= bw || yy >= bh || !set[yy * bw + xx]) return false; }
        return true;
      };
      for (const loop of contours(bw, bh, core)) addLine(simplify(loop, TOL).map(([x, y]) => [x + x0, y + y0]));
    }
    await rest();
    // Beta 3.36.1: everything snaps. The walls traced on the small painting lie a little off the lines the picture draws
    // (up to a ninth of a square, their corners cut off): their corners go onto those lines (the middle of the wall band
    // of rooms drawn as a rectangle or a shape, of rock's first half; the middle of wall lines), at a corner onto the
    // crossing of two.
    const snapL = [];
    for (const it of os.items) {
      if (it.kind === 'area' && (it.edge === 'walls' || it.edge === 'rock') && (it.shape === 'rect' || it.shape === 'poly')) {
        const poly = outlineOf(it, g); if (!poly || poly.length < 3) continue;
        const o = halfOf(it.edge, edgeW(it)) * g; const n = poly.length;
        let A2 = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % n]; A2 += p[0] * q[1] - q[0] * p[1]; });
        const sgn = A2 > 0 ? 1 : -1;
        poly.forEach((p, i) => {
          const q = poly[(i + 1) % n]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!L) return;
          const ux = (q[0] - p[0]) / L; const uy = (q[1] - p[1]) / L;
          snapL.push({ x: p[0] + uy * sgn * o, y: p[1] - ux * sgn * o, ux, uy, a: -o - 0.3 * g, b: L + o + 0.3 * g });
        });
      } else if (it.kind === 'line') {
        for (let i = 0; i + 1 < it.pts.length; i++) {
          const [p, q] = [it.pts[i], it.pts[i + 1]]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!L) continue;
          snapL.push({ x: p[0], y: p[1], ux: (q[0] - p[0]) / L, uy: (q[1] - p[1]) / L, a: -it.w / 2 - 0.3 * g, b: L + it.w / 2 + 0.3 * g });
        }
      }
    }
    const snapPt = (x, y) => {
      const near = [];
      for (const l of snapL) {
        const t = (x - l.x) * l.ux + (y - l.y) * l.uy; if (t < l.a || t > l.b) continue;
        const d = Math.abs((x - l.x) * l.uy - (y - l.y) * l.ux); if (d < 0.17 * g) near.push({ l, d });
      }
      if (!near.length) return [x, y];
      near.sort((p, q) => p.d - q.d); const A = near[0].l;
      for (const { l: B } of near.slice(1)) {
        const cr = A.ux * B.uy - A.uy * B.ux; if (Math.abs(cr) < 0.3) continue;
        const t = ((B.x - A.x) * B.uy - (B.y - A.y) * B.ux) / cr; const ix = A.x + A.ux * t; const iy = A.y + A.uy * t;
        if (Math.hypot(ix - x, iy - y) < 0.3 * g) return [ix, iy];
      }
      const t = (x - A.x) * A.ux + (y - A.y) * A.uy; return [A.x + A.ux * t, A.y + A.uy * t];
    };
    const segs = [];
    out.forEach((s2, i) => {
      const c = i < traced ? [...snapPt(s2[0], s2[1]), ...snapPt(s2[2], s2[3])] : s2;
      if (Math.hypot(c[2] - c[0], c[3] - c[1]) > 0.02 * g) segs.push(c);
    });
    await rest();
    // doors: on the line they are drawn on (the middle of the wall: where their leaves hang), the walls cut there; the
    // door is a wall of its own, and from each end the wall goes on to the nearest wall along it (half a square at most):
    // no gap beside a door, nothing overlapping it
    const walls = [];
    const doors = os.doors.map((d) => {
      const pl = placeOf(os, d, g); const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1;
      const nx = -(d.y2 - d.y1) / L; const ny = (d.x2 - d.x1) / L;
      return { ...d, x1: d.x1 + nx * pl.off, y1: d.y1 + ny * pl.off, x2: d.x2 + nx * pl.off, y2: d.y2 + ny * pl.off };
    });
    for (const s2 of segs) for (const piece of cutByDoors(s2, doors, g)) walls.push({ c: piece, key: `s${piece.map((v) => Math.round(v * 100)).join(',')}` });
    // how far along from (x, y) the nearest wall lies (one on the same line: where it starts)
    const hitAlong = (x, y, ux, uy, max, list, skip) => {
      let best = Infinity;
      for (const w of list) {
        if (w === skip) continue;
        const [x1, y1, x2, y2] = w.c; const vx = x2 - x1; const vy = y2 - y1; const den = ux * vy - uy * vx;
        if (Math.abs(den) < 1e-6 * (Math.hypot(vx, vy) || 1)) {
          if (Math.abs((x1 - x) * uy - (y1 - y) * ux) > 0.02 * g) continue;
          const t1 = (x1 - x) * ux + (y1 - y) * uy; const t2 = (x2 - x) * ux + (y2 - y) * uy;
          if (Math.max(t1, t2) < -1e-6) continue;
          best = Math.min(best, Math.max(0, Math.min(t1, t2))); continue;
        }
        const wx = x1 - x; const wy = y1 - y; const t = (wx * vy - wy * vx) / den; const s3 = (wx * uy - wy * ux) / den;
        if (t >= -1e-6 && s3 >= -1e-6 && s3 <= 1 + 1e-6) best = Math.min(best, Math.max(0, t));
      }
      return best <= max ? best : null;
    };
    const solid = walls.slice();
    for (const d of doors) {
      const dw = { c: [d.x1, d.y1, d.x2, d.y2], door: d.kind === 'window' ? 0 : d.door, kind: d.kind === 'window' ? 'window' : undefined, ...(d.door !== 2 && (d.leaf === 'portcullis' || d.leaf === 'wire') ? { thru: true } : {}), key: `d${d.id}` };
      walls.push(dw);
      const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1; const ux = (d.x2 - d.x1) / L; const uy = (d.y2 - d.y1) / L;
      for (const [ex, ey, sg2] of [[d.x1, d.y1, -1], [d.x2, d.y2, 1]]) {
        const t = hitAlong(ex, ey, ux * sg2, uy * sg2, 0.6 * g, solid, null);
        if (t !== null && t > 0.01 * g) walls.push({ c: [ex, ey, ex + ux * sg2 * t, ey + uy * sg2 * t], key: `j${d.id}${sg2 > 0 ? 'b' : 'a'}` });
      }
    }
    await rest();
    // a wall that ends just short of another (a wall line drawn up to a room, a traced wall beside a corner) goes on to it
    const ends = new Map(); const ek = (x, y) => `${Math.round(x / g * 50)},${Math.round(y / g * 50)}`;
    for (const w of walls) for (const [x, y] of [[w.c[0], w.c[1]], [w.c[2], w.c[3]]]) ends.set(ek(x, y), (ends.get(ek(x, y)) || 0) + 1);
    for (const w of walls.slice()) {
      if (w.door !== undefined) continue;
      const [x1, y1, x2, y2] = w.c; const L = Math.hypot(x2 - x1, y2 - y1); if (!L) continue;
      const ux = (x2 - x1) / L; const uy = (y2 - y1) / L;
      for (const [x, y, sg2] of [[x1, y1, -1], [x2, y2, 1]]) {
        if (ends.get(ek(x, y)) > 1) continue; // (it meets another there)
        let t = hitAlong(x, y, ux * sg2, uy * sg2, 0.35 * g, walls, w);
        if (t === null && thickest > 0.45) { // (1 Jan 2027: a thick wall's middle lies further out; only through what is built, never over floor)
          t = hitAlong(x, y, ux * sg2, uy * sg2, (thickest / 2 + 0.13) * g, walls, w);
          if (t !== null) for (let a = 0.06 * g; a < t; a += g / Q) { const X = Math.floor((x + ux * sg2 * a - X0) * k); const Y = Math.floor((y + uy * sg2 * a - Y0) * k); if (X >= 0 && Y >= 0 && X < W && Y < H && floor[Y * W + X]) { t = null; break; } }
        }
        if (t !== null && t > 0.005 * g) walls.push({ c: [x, y, x + ux * sg2 * t, y + uy * sg2 * t], key: `e${Math.round(x * 100)},${Math.round(y * 100)}` });
      }
    }
    // Glinn, 26 Nov 2026 (the cave's rock is hidden by the fog): the fog can uncover what is built behind a wall the
    // party sees (vision.js, widen). For that each wall knows how far it is from itself to the next floor, on its left
    // and on its right (bk, map inches, at most 4 squares): measured here, where the floors are known. The least of
    // five spots along it counts, so nothing behind a wall is uncovered that is floor: not the next room, not the
    // passage on the other side of a thin rock.
    {
      const MAXB = 4 * g; const stepB = g / Q;
      const fAt = (x, y) => { const X = Math.floor((x - X0) * k); const Y = Math.floor((y - Y0) * k); return X < 0 || Y < 0 || X >= W || Y >= H ? 0 : floor[Y * W + X]; };
      for (const w of walls) {
        if (!w.c || w.door) continue;
        const [x1, y1, x2, y2] = w.c; const L = Math.hypot(x2 - x1, y2 - y1); if (L < 1e-6) continue;
        const nx = -(y2 - y1) / L; const ny = (x2 - x1) / L; const bk = [];
        for (const sgn of [1, -1]) {
          let best = MAXB;
          for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
            const px = x1 + (x2 - x1) * f; const py = y1 + (y2 - y1) * f; let t = 0.3 * g;
            for (; t < best; t += stepB) if (fAt(px + nx * sgn * t, py + ny * sgn * t)) break;
            if (t < best) best = t;
          }
          bk.push(best <= 0.3 * g + stepB ? 0 : Math.round(Math.max(0, best - 0.12 * g) * 100) / 100); // (the floor's side: nothing; else up to just short of the next floor)
        }
        if (bk[0] > 0 || bk[1] > 0) w.bk = bk;
      }
    }
    return walls;
  }
  // the outlines of where inside(x, y) is true: closed loops along the dots' edges, the inside on the right
  function contours(W, H, inside) {
    const out = new Map(); // corner → corners its edges lead to
    const add = (ax, ay, bx, by) => { const k = ax * 100003 + ay; let l = out.get(k); if (!l) out.set(k, (l = [])); l.push([bx, by]); };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!inside(x, y)) continue;
        if (!inside(x, y - 1)) add(x, y, x + 1, y);
        if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1);
        if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1);
        if (!inside(x - 1, y)) add(x, y + 1, x, y);
      }
    }
    const loops = [];
    for (const [k0, list0] of out) {
      while (list0.length) {
        const sx = Math.floor(k0 / 100003); const sy = k0 - sx * 100003;
        const loop = [[sx, sy]]; let k = k0; let guard = 0;
        while (guard++ < 4e6) {
          const l = out.get(k); if (!l || !l.length) break;
          const e = l.pop(); loop.push(e); k = e[0] * 100003 + e[1];
          if (k === k0) break;
        }
        if (loop.length > 3) loops.push(loop);
      }
    }
    return loops;
  }
  // Ramer–Douglas–Peucker: fewer points, the same outline (tolerance in dots). A closed loop is cut in two at the
  // point farthest from its start first.
  function simplify(pts, tol) {
    const [sx, sy] = pts[0]; const [ex, ey] = pts[pts.length - 1];
    if (pts.length > 3 && sx === ex && sy === ey) {
      let m = 1; let best = -1;
      for (let i = 1; i < pts.length - 1; i++) { const d = (pts[i][0] - sx) ** 2 + (pts[i][1] - sy) ** 2; if (d > best) { best = d; m = i; } }
      return [...rdp(pts.slice(0, m + 1), tol), ...rdp(pts.slice(m), tol).slice(1)];
    }
    return rdp(pts, tol);
  }
  function rdp(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const st = [[0, pts.length - 1]];
    while (st.length) {
      const [i, j] = st.pop(); const [ax, ay] = pts[i]; const [bx, by] = pts[j];
      const L = Math.hypot(bx - ax, by - ay) || 1e-9; let best = -1; let bi = -1;
      for (let m = i + 1; m < j; m++) { const d = Math.abs((bx - ax) * (ay - pts[m][1]) - (ax - pts[m][0]) * (by - ay)) / L; if (d > best) { best = d; bi = m; } }
      if (best > tol) { keep[bi] = 1; st.push([i, bi], [bi, j]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  // a wall piece minus the doors lying on it
  function cutByDoors(s, doors, g) {
    let pieces = [s];
    for (const d of doors) {
      const next = [];
      for (const [x1, y1, x2, y2] of pieces) {
        const dx = x2 - x1; const dy = y2 - y1; const L = Math.hypot(dx, dy); if (L < 1e-6) continue;
        const ux = dx / L; const uy = dy / L;
        const off = (px, py) => Math.abs((px - x1) * uy - (py - y1) * ux);
        if (off(d.x1, d.y1) > g * 0.2 || off(d.x2, d.y2) > g * 0.2) { next.push([x1, y1, x2, y2]); continue; }
        let a = (d.x1 - x1) * ux + (d.y1 - y1) * uy; let b = (d.x2 - x1) * ux + (d.y2 - y1) * uy; if (a > b) [a, b] = [b, a];
        if (b <= 0 || a >= L) { next.push([x1, y1, x2, y2]); continue; }
        if (a > 0.01) next.push([x1, y1, x1 + ux * a, y1 + uy * a]);
        if (b < L - 0.01) next.push([x1 + ux * b, y1 + uy * b, x2, y2]);
      }
      pieces = next;
    }
    return pieces;
  }

  // ---------- where the pointer is: which area (for the Floor tool) ----------
  let hitC = null;
  // Speed 2 (WB10): each floor's box, worked out once for a drawing. A point outside it cannot be in the floor, so no
  // path is built for it (the test built a path for every floor until one hit: on every move with Fill in hand, nine
  // times for every door, four times for every corner). A passage's box is wide: its mitred bends reach far.
  const hitBoxes = new WeakMap();
  // half the wall a sight line at (x, y) stands for, in squares: of the room whose wall's middle lies there (the lights on
  // it stand off it by that much)
  function wallHalfAt(os, x, y, g) {
    for (const w of new Set(os.items.filter((it) => it.kind === 'area' && it.edge === 'walls' && it.ew).map(edgeW))) for (let n = 0; n < 16; n++) {
      const c = Math.cos((n * Math.PI) / 8) * g; const s = Math.sin((n * Math.PI) / 8) * g; const a = areaAt(os, x + c * (w / 2 + 0.06), y + s * (w / 2 + 0.06));
      if (a && a.edge === 'walls' && edgeW(a) === w && !areaAt(os, x + c * (w / 2 - 0.06), y + s * (w / 2 - 0.06))) return w / 2;
    }
    return 0.225;
  }
  function areaAt(os, x, y) {
    if (os.turn) { const u = uprightOs(os); const p = turnBack(os.turn, x, y); const a = areaAt(u, p[0], p[1]); return a ? os.items[u.items.indexOf(a)] : null; } // (a turned drawing: its jagged edges are where they were drawn)
    let boxes = hitBoxes.get(os);
    if (!boxes || boxes.length !== os.items.length) {
      boxes = os.items.map((it) => { if (it.kind !== 'area' && it.kind !== 'cut' && it.kind !== 'paint') return null; const b = itemBox(it); const pad = (it.shape === 'path' ? 10 * (it.r || 0) : 0) + 1e-6; return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]; });
      hitBoxes.set(os, boxes);
    }
    for (let i = os.items.length - 1; i >= 0; i--) {
      const it = os.items[i];
      if (it.kind !== 'area' && it.kind !== 'cut') continue;
      const q = boxes[i]; if (!api.noHitBox && (x < q[0] || x > q[2] || y < q[1] || y > q[3])) continue;
      if (holds(it, x, y)) return it.kind === 'area' ? it : null;
    }
    return null;
  }
  // 26 Dec 2026: what shows under the pointer, as the picture is painted (whole hexes as hexes): the floor, or with paint
  // the painted texture on top there (null: none, or a floor drawn later lies over it)
  function shownAt(map, x, y, paint) {
    const os = map.os; const t = os.turn; const u = upright(map).os; const [px, py] = t ? turnBack(t, x, y) : [x, y]; areaAt(u, Infinity, Infinity); const boxes = hitBoxes.get(u); // (areaAt: its boxes are made)
    for (let i = u.items.length - 1; i >= 0; i--) {
      const it = u.items[i]; const b = boxes[i]; if (!b || px < b[0] || px > b[2] || py < b[1] || py > b[3]) continue;
      const piece = pieceOf.get(it); if (paint ? piece : it.kind === 'paint' && !piece) continue;
      if (!holds(it, px, py)) continue;
      if (piece && it.kind === 'paint' && !areaAt(u, px, py)) continue; // (a hex at the rim: the part of it that is no floor)
      if (it.kind === 'cut' || (paint && it.kind !== 'paint')) return null;
      if (paint && !shownAt(map, x, y)) return null; // (painted where no floor is: nothing shows)
      return os.items.find((q) => q.id === (piece || it.id)) || null;
    }
    return null;
  }
  // a thing as Draw's preview shows it, kept with the thing (one just drawn stays as it was shown until its picture comes)
  const shownAs = new WeakMap(); const walledAt = new WeakMap(); // (walledAt: a drawing → the floors at its hexes' middles, asked again on every move while erasing)
  function wholeShape(it, map) {
    if (!canWhole(it) || !Geom.isHex(map.grid)) return it;
    const G = hexGrid(map.grid); const key = `${G.type}|${G.size}|${G.ox}|${G.oy}`; let e = shownAs.get(it); if (e && e.key === key) return e.as;
    let m = walledAt.get(map.os); if (!m) walledAt.set(map.os, m = new Map());
    const at = (x, y) => { const k = `${x},${y}`; if (!m.has(k)) m.set(k, shownAt(map, x, y)); return m.get(k); };
    e = { key, as: wholeItem(it, map.os, G, at)[0] }; shownAs.set(it, e); return e.as;
  }
  const asIs = (px, py) => [px, py];
  function holds(it, x, y) { // does the point lie in it?
    const hx = hexSets.get(it.pts); if (hx) { const c = Geom.hexAt(hx.G, x, y); return hx.set.has(`${c.q},${c.r}`); }
    if (it.whole && it.shape === 'brush') return fromStroke(it.pts, x, y) <= it.r;
    hitC = hitC || document.createElement('canvas').getContext('2d');
    if (it.shape === 'brush' && it.rough > 0) return hitC.isPointInPath(roughPath(it), x, y, 'nonzero'); // (XA4)
    if (it.shape === 'path' || it.shape === 'brush') {
      const p = new Path2D(); it.pts.forEach(([px, py], j) => (j ? p.lineTo(px, py) : p.moveTo(px, py)));
      if (it.pts.length === 1) p.lineTo(it.pts[0][0] + 0.001, it.pts[0][1]);
      hitC.lineWidth = it.r * 2; hitC.lineCap = it.shape === 'path' ? 'square' : 'round'; hitC.lineJoin = it.shape === 'path' ? 'miter' : 'round';
      return hitC.isPointInStroke(p, x, y);
    }
    return hitC.isPointInPath(shapePath(it, asIs), x, y);
  }

  // (noSharp: the self-test's software graphics are slow; it switches the sharp tiles off where they are not the point.
  // noPill: and the progress pill, whose running maid would keep its window drawing all the while)
  const api = { wholeOf: (map) => wholeHexes(map).os, /* (for the checks: the things a drawing is painted as) */ MITER, isRing, MAX_SQUARES: 300, /* (XA3: how many squares a drawing may be across; the same number as OS_MAX in mapstate.js, which decides) */ DATA, FLOORS, MATERIALS, EDGES, LIVE_FX, RIPPLE_MAX, relOf, tileInfo, twinOf, flatOf, svgPattern, findJoints, jointsOf, matInfo, bounds, hash, bake, areaAt, holds, shownFloor: (map, x, y) => shownAt(map, x, y), shownPaint: (map, x, y) => shownAt(map, x, y, true), doorPlace, canWhole, wholeShape, WALLKITS, slotsOf, kitsAsRendered: false, keySig: () => `${sharpWant}|${densHas ? `${densHas.P},${densHas.sharpP}` : ''}|${api.noSharp}|${VERSION}`, hashCount: 0, slowBy: 0, noHitBox: false, failNext: false, noBreathe: false, forgetKept: () => { SIGHT.clear(); liveMemo = null; MASKS.clear(); maskPx = 0; }, // (what is kept between pictures and belongs to a drawing: let go when another campaign opens, and by the self-test)
    // (Speed 2, WB9) what a door's place depends on: the floors, the cuts and the wall lines, not the picture
    shapeSig: (os) => fingerprint(JSON.stringify(os.items.filter((it) => it.kind === 'area' || it.kind === 'cut' || it.kind === 'line').map((it) => [it.kind, it.shape, it.pts, it.r, it.w, it.edge, it.mat, it.rough || 0, ...(it.ew ? [it.ew] : [])]))), edgeW, edgeStep, EDGE_W, EDGE_W0, wallHalfAt, shadowOf, setSharp, setHas, warm, rest, rested: 0, glSync: false, restAfter: 60000, progsState, noCull: false, stats, noSharp: false, noPill: false, sharpOf: (map) => { const b = boxOf(upright(map)); return b && b.sharp; }, upright, aside, sharpNow, supported: () => !!gl2(), DEFAULT_MAT, DROP_FACES, RISE_FT, LIQUID, wallTex,
    // (for the self-test: the key of every sharp tile of a drawing, without making a picture)
    tileKeysOf: (map, lib) => {
      map = upright(map);
      const bx = boxOf(map); if (!bx || !bx.sharp) return null;
      const ts = bx.sharp.ts; const keys = {};
      for (let r = Math.floor(bx.sy0 / ts); r <= Math.floor((bx.sy1 - 1) / ts); r++) for (let c = Math.floor(bx.sx0 / ts); c <= Math.floor((bx.sx1 - 1) / ts); c++) { const h = tileKey(map, lib, bx, c, r); if (h) keys[`${c},${r}`] = h; }
      return { P: bx.P, sharpP: bx.sharp.P, ts, squares: bx.nsx * bx.nsy, keys };
    } };
  return api;
})();
