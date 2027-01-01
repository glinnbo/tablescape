// One map: background, view, grid, tokens, overlays, sounds, fog, effects,
// lighting, weather and spell areas. Pure functions over plain JSON, plus a
// small undo/redo history.
//
// Coordinates: everything anchored to the map is stored in "map inches".
// map.view places map space on the table: tableInches = view.xy + mapInches * view.zoom.
// Moving or zooming the map changes only map.view, so fog, grid, tokens and
// effects travel with it. Weather and table-anchored overlays ignore the view.
'use strict';

const { kindOf, treeOf, lightOf } = require('./library');
const Vision = require('./renderer/vision');
const FXDATA = require('./renderer/fx-data');
const Geom = require('./renderer/geom'); // (Enlarged: a token one size bigger snaps on the grid)
const NeonText = require('./renderer/neon-text'); // (7 Dec 2026: a neon sign of letters)
const Plain = require('./renderer/plain-tokens'); // (25 Dec 2026: tokens without a picture)
const FLOORS = require('./renderer/tile-data').tiles.filter((t) => t.kind === 'floor'); // (4.1: which floor of hexes stands for which of squares)
const Hearing = require('./renderer/hearing'); // (Map sounds, 1 Jan 2027)
const Travel = require('./renderer/travel'); // (16 Dec 2026: travel maps, the same sums as the windows)

let seq = 1;
const FRAME0 = { a: 0, tx: 0, ty: 0 }; // no turn: a, degrees; tx, ty, map inches (x' = turn(a)·x + t)
// a campaign.json that can be listed and opened (else it is shown as damaged: one bad file emptied the whole start screen)
const okMeta = (m) => !!(m && m.id && (!m.chapters || (Array.isArray(m.chapters) && m.chapters.every((c) => c && typeof c === 'object' && (!c.maps || Array.isArray(c.maps)))))
  && !(m.cover && m.cover.rel && typeof m.cover.rel !== 'string'));
const newId =(p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// outlines from the windows: rings of numbers, rounded, at least three points each
function cleanRings(rings) {
  if (!Array.isArray(rings)) return [];
  return rings.filter((r) => Array.isArray(r) && r.length >= 6 && r.length % 2 === 0 && r.every(Number.isFinite))
    .slice(0, 64).map((r) => r.slice(0, 20000).map((v) => Math.round(v * 1000) / 1000));
}

// Beta 3.20: the wind in the living trees. auto: it follows the weather (its direction and how hard it blows; no
// weather: a light breeze); else these values. storm: on top of either, until it is switched off again.
// dir: degrees, where it blows to (0 = right, 90 = down, like the weather's). strength 0..3 (1: a breeze, 2.4: a storm),
// lean 0..1, branches and rustle 0..3.
const WIND_RANGE = { dir: [0, 360], strength: [0, 3], lean: [0, 1], branches: [0, 3], rustle: [0, 3] };
function defaultWind() { return { auto: true, storm: false, dir: 30, strength: 1, lean: 0, branches: 1, rustle: 1 }; }
// Beta 3.42, living tiles (water, lava and grass that move on an Oldschool map): on or off for this map, and how the
// grass is: how many blades (amount), how long (length), how soon they show in a light wind (breeze). Each about 1.
// Beta 3.46: what moves on an Oldschool map (living.js), set for the map and for each kind of effect on its own card.
// [what a new map has, the least, the most]
const LIVE_SPEC = {
  grass: { amount: [1, 0, 1.5], length: [1, 0.3, 5], thick: [1, 0.5, 6], calm: [0.35, 0, 1], range: [0.5, 0.05, 1], vary: [0.3, 0, 2] }, // (Beta 3.58: thick, the blades' thickness; XA10, Glinn 26 Nov 2026: Length, Thickness and Colour variety go twice as far, for a comic look if wanted)
  water: { clear: [0.25, 0, 1], speed: [1, 0.3, 2.5] },
  wet: { amount: [0.5, 0, 1], refl: [0.4, 0, 1], clear: [0.55, 0, 1], ripple: [0, 0, 1], speed: [1, 0.3, 2.5], // (6 Dec 2026: Wet floor, how much of the floor floods; 7 Dec 2026: how strongly it mirrors (refl), how much of the floor shows through (clear), slow rings and a wobble (ripple) at their speed. The defaults are the look it had with Amount alone, so a map made before looks as it did)
    // (7 Dec 2026, Glinn: a wet street at night) how dark the wet ground gets (dark), a damp film round the standing
    // water (film); the lights' mirror: how bright (glow, over 1 it burns out white), glittering asphalt (grain), cut into
    // bars (broken), its length and width (len, width); the rain's rings: the largest in squares (drop), how strongly they
    // bend and shine (dropStr). At these defaults it looks as it did; an older app drops them
    dark: [0, 0, 1], film: [0, 0, 1], glow: [1, 0, 2], grain: [0, 0, 1], broken: [0, 0, 1], len: [1, 0.5, 3], width: [1, 0.5, 2.5], drop: [0.3, 0.15, 0.9], dropStr: [1, 0, 2],
    // (8 Dec 2026, Glinn: Neon rain and Wet floor separated) Drops of its own, whatever the weather (drip: 0 none, a few
    // spots that drip, up to heavy rain; renderer/living.js wetDrops), and how deep the bands are that travel down the
    // lights' mirror (bands). "drops" (7 Dec, how many rings the weather's rain made) is gone with the rain's part in it
    drip: [0, 0, 1], bands: [0.6, 0, 1],
    // (8 Dec 2026, Glinn: the mirror itself should ripple) Wobble: the mirrored lights and map colours wobble with the old
    // Neon streets wave and soft rings, the floor seen through the water stays sharp (0: still, as before). Not "wob":
    // scene-view's o.wob is the streaks' shake by Ripples. (8 Dec 2026, Glinn: "Add a Speed slider for the wobble") its
    // own Speed (mwsp, 1: the pace it had at Ripple speed 1×; renderer/living.js clock.wob)
    mwob: [0, 0, 1], mwsp: [1, 0.2, 3] },
  // (15 Dec 2026, Glinn: "Brighter softer light need so to be possible", "Two sliders") light, reach: the soft light a
  // glow throws in the dark, as a placed light's: how much of the darkness it lifts (0 none) and how far (0.5 to 12
  // squares; renderer/living.js softLight). On Ember glow, Shimmer, Pulse, Ripple, Glow smoke, Wisps, Firelight, Neon flicker
  lava: { glow: [1, 0, 2], embers: [1, 0, 2], heat: [0.5, 0, 1], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], light: [0.4, 0, 1], reach: [0.3, 0, 1] },
  shimmer: { power: [1, 0, 2], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], glint: [0.6, 0, 1], light: [0.35, 0, 1], reach: [0.3, 0, 1] }, // (15 Dec 2026: Glints, star glints and a travelling sheen; 0 as before)
  pulse: { power: [1, 0, 2], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], light: [0.35, 0, 1], reach: [0.3, 0, 1] },
  ripple: { power: [1, 0, 2], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], floor: [0.5, 0, 1], light: [0.35, 0, 1], reach: [0.3, 0, 1] }, // (15 Dec 2026: Floor light, the glow's light on the floor round it, running with the rings; 0 as before)
  // (15 Dec 2026, Glinn: more of the kind of Ember glow) Glow smoke, Wisps, Firelight (night: how dark the rest of the
  // painted area gets), Neon flicker, Live wires (often: how often it discharges; sparks), Void tendrils (reach: how far
  // they reach; eyes: how often an eye opens, 0 none). Their colour (LIVE_COLOR): auto or one picked
  gsmoke: { power: [1, 0, 2], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], wind: [1, 0, 1], light: [0.25, 0, 1], reach: [0.15, 0, 1] }, // (15 Dec 2026, Glinn: wind 1 drifts with the map's wind, 0 rises toward the eye)
  wisps: { power: [1, 0, 2], amount: [0.5, 0, 1], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], light: [0.35, 0, 1], reach: [0.3, 0, 1] }, // (15 Dec 2026: radius, each wisp's own pool, is gone: it was cut square)
  firelight: { power: [1, 0, 2], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], light: [0.6, 0, 1], reach: [0.4, 0, 1] }, // (15 Dec 2026: Night is gone, the real darkness has the fire lit; 16 Dec: radius is gone, Reach has it)
  flicker: { power: [1, 0, 2], speed: [1, 0.3, 2.5], range: [0.5, 0, 1], light: [0.35, 0, 1], reach: [0.3, 0, 1] },
  void: { reach: [0.6, 0, 1], eyes: [0.25, 0, 1], amount: [0.6, 0, 1], speed: [1, 0.3, 2.5], range: [0.5, 0, 1] }, // (15 Dec 2026, third round: amount, how many tufts)
  // (9 Dec 2026, Glinn: battlemaps very high up) Drop: how deep, in storeys of two squares; fog a third of the way down;
  // how many gulls (6 at the most). An older app drops it. (9 Dec 2026, Glinn) sun: where the light comes from on a
  // picture map, as Draw's Sun (degrees; 135 the top left). A drawn map's walls take its own os.sun
  // (9 Dec 2026, Glinn: "remove the gulls and make the fog more customizable") the gulls are gone (a map's "birds" is
  // dropped). The fog's details: how deep it floats (fogD, of the way down), how many layers (fogN), how fast it drifts
  // (fogV); its colour fogC (DROP_FOGC). busy: the moving scene's own slider (Traffic, Waves, Heat, Wind)
  drop: { height: [8, 1, 40], fog: [0.5, 0, 1], sun: [135, 0, 359], busy: [0.7, 0, 1], fogD: [0.35, 0.05, 0.95], fogN: [1, 1, 3], fogV: [1, 0, 2], life: [0.5, 0, 1], traffic: [0.5, 0, 1], speed: [1, 0.25, 3], flicker: [0.5, 0, 1], glow: [1, 0, 2], haze: [1, 0, 2], blur: [1, 0, 2], beams: [0.5, 0, 1] }, // (11 Dec 2026: life: how alive the map is far below, with alive; and its details: moving lights, how fast, the lights' flicker and glow, the warm air, how soft, searchlights)
};
const DROP_WALLS = ['towers', 'stone', 'timber', 'rock']; // (9 Dec 2026) what the walls going down were (a map of the first day: read as an Edge and Made of, DROP_OLD)
// (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too. Why set limits") the walls going down: their Edge
// (a building's storeys and windows, a wall's courses and arrow slits, a cliff's ledges, the tile alone) and what they are
// Made of: any tile (a wall's id, a floor's id, or "own:" and the library's rel of the GM's own tile)
const DROP_FACES = ['building', 'wall', 'cliff', 'plain', 'slope']; // (10 Dec 2026: Slope)
const RISE_FT = [5, 10, 15, 20, 30, 50]; // (10 Dec 2026: a rise's height, feet)
const DROP_OLD = { towers: ['building', 'concrete_slabs'], stone: ['wall', 'stone_wall'], timber: ['building', 'timber_frame_wall'], rock: ['cliff', 'rock'] };
const dropMat = (v) => (typeof v === 'string' && v.length <= 400 && (/^[a-z0-9_]{1,60}$/.test(v) || /^own:./.test(v)) ? v : null);
const DROP_BELOW = ['map', 'ground', 'dark', 'clouds', 'streets', 'sea', 'lava', 'void']; // what lies at the bottom: the map picture itself (a street far below; over the map's Ground), the Ground alone, darkness, clouds; (9 Dec 2026) moving scenes: streets with traffic along the gaps, the sea, lava, the void (GROUND_SCENES)
const DROP_FOGC = ['auto', 'mist', 'smog', 'toxic', 'ember', 'neon']; // (9 Dec 2026) the fog's colour: from what lies below (as before), or one of these
const GROUND_SCENES = ['streets', 'sea', 'lava', 'clouds', 'void'];
// (10 Dec 2026, Glinn: people in the streets, and "the floor is quite bright ... maybe we have a darken option") a
// scene's settings: busy (its own slider), people (Streets: how many walk), time (auto: the scene's light; or day, dusk,
// night whatever the light), bright (0.2 … 1.5: what is lit, not what shines), nite (Streets at night: neon or town;
// none: neon in a Cyberpunk RED game, else town). Defaults are not kept
const SCENE_TIMES = ['dawn', 'day', 'dusk', 'night']; // (YF17: and dawn)
function groundSceneOf(p, was) {
  const w = was && was.kind === 'scene' ? was : {};
  const n = (v, d, a, b) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Math.round(Math.min(b, Math.max(a, Number(v))) * 100) / 100 : d);
  const g = { kind: 'scene', scene: p.scene || w.scene, busy: n(p.busy, n(w.busy, 0.7, 0, 1), 0, 1), people: n(p.people, n(w.people, 0.4, 0, 1), 0, 1) };
  const time = 'time' in p ? p.time : w.time; if (SCENE_TIMES.includes(time)) g.time = time;
  const bright = n('bright' in p ? p.bright : w.bright, 1, 0.2, 1.5); if (bright !== 1) g.bright = bright;
  const nite = 'nite' in p ? p.nite : w.nite; if (nite === 'neon' || nite === 'town') g.nite = nite;
  return g;
} // (9 Dec 2026, Glinn: "premade Grounds") the Ground as a moving scene (renderer/living.js)
const GROWS = ['all', 'bright', 'dark', 'colour']; // where grass grows: everywhere, on the floor's bright or dark parts, on a colour of it
const WET_SEES = ['map', 'lights', 'colour']; // (7 Dec 2026) what a wet floor mirrors: the map's own colours softened, only the lights (a dark mirror), one colour
const WET_STREAKS = ['down', 'both', 'round']; // (7 Dec 2026) which way a light's mirror runs: down the map (as before), up and down alike, a round pool
const WET_LIES = ['grid', 'puddles']; // (7 Dec 2026, Glinn: "we want to have the water follow the grid") a Wet floor painted on a picture map: its water in the grid's lines and some of its squares, as a drawn floor's tiles (the default), or in soft puddles
const HEX6 = /^#[0-9a-f]{6}$/;
const LIVE_COLOR = ['gsmoke', 'wisps', 'void']; // (15 Dec 2026) the new lights with a colour: 'auto' (the map's strongest glowing colour; Live wires: pale blue-white) or #rrggbb
function defaultLive() {
  const out = { on: true };
  for (const [fx, spec] of Object.entries(LIVE_SPEC)) { out[fx] = {}; for (const [k, [d]] of Object.entries(spec)) out[fx][k] = d; }
  out.grass.grow = 'all'; out.grass.growColor = '#5c8a34';
  out.wet.sees = 'map'; out.wet.color = '#46c85a'; out.wet.streaks = 'down'; out.wet.lies = 'grid';
  for (const fx of LIVE_COLOR) out[fx].color = 'auto';
  out.drop.face = 'building'; out.drop.mat = 'concrete_slabs'; out.drop.below = 'map'; out.drop.fogC = 'auto'; out.drop.alive = false;
  return out;
}
function cleanLive(v) {
  const out = defaultLive();
  if (!v || typeof v !== 'object') return out;
  out.on = v.on !== false;
  // (a map of Beta 3.42 to 3.45 had a few sliders for the whole map)
  const old = { grass: { amount: v.amount, length: v.length }, shimmer: { power: v.glow, speed: v.speed }, pulse: { power: v.glow, speed: v.speed }, ripple: { power: v.glow, speed: v.speed } };
  for (const [fx, spec] of Object.entries(LIVE_SPEC)) {
    const src = { ...(old[fx] || {}), ...(v[fx] && typeof v[fx] === 'object' ? v[fx] : {}) };
    for (const [k, [, a, b]] of Object.entries(spec)) { const n = Number(src[k]); if (src[k] != null && Number.isFinite(n)) out[fx][k] = Math.round(Math.min(b, Math.max(a, n)) * 100) / 100; }
  }
  const g = v.grass && typeof v.grass === 'object' ? v.grass : {};
  if (GROWS.includes(g.grow)) out.grass.grow = g.grow;
  if (HEX6.test(String(g.growColor || '').toLowerCase())) out.grass.growColor = String(g.growColor).toLowerCase();
  const wt = v.wet && typeof v.wet === 'object' ? v.wet : {};
  if (WET_SEES.includes(wt.sees)) out.wet.sees = wt.sees;
  if (HEX6.test(String(wt.color || '').toLowerCase())) out.wet.color = String(wt.color).toLowerCase();
  if (WET_STREAKS.includes(wt.streaks)) out.wet.streaks = wt.streaks;
  if (WET_LIES.includes(wt.lies)) out.wet.lies = wt.lies;
  for (const fx of LIVE_COLOR) { const c = String((v[fx] && v[fx].color) || '').toLowerCase(); if (HEX6.test(c)) out[fx].color = c; }
  const dr = v.drop && typeof v.drop === 'object' ? v.drop : {};
  if (DROP_WALLS.includes(dr.walls)) [out.drop.face, out.drop.mat] = DROP_OLD[dr.walls];
  if (DROP_FACES.includes(dr.face)) out.drop.face = dr.face;
  if (dropMat(dr.mat)) out.drop.mat = dr.mat;
  if (DROP_BELOW.includes(dr.below)) out.drop.below = dr.below;
  if (DROP_FOGC.includes(dr.fogC)) out.drop.fogC = dr.fogC;
  // (11 Dec 2026, Glinn: "Add an option to toggle 'alive'. It turns the static tiled image into a slightly blury, light
  // flickering scene") Below Map, alive: its own lights flicker, warm air over it
  out.drop.alive = dr.alive === true;
  return out;
}
function cleanWind(w) {
  const out = defaultWind();
  if (!w || typeof w !== 'object') return out;
  out.auto = w.auto !== false; out.storm = !!w.storm;
  for (const [k, [a, b]] of Object.entries(WIND_RANGE)) { const v = Number(w[k]); if (Number.isFinite(v)) out[k] = k === 'dir' ? Math.round(((v % 360) + 360) % 360) : Math.round(Math.min(b, Math.max(a, v)) * 100) / 100; }
  return out;
}
const newSeed = () => 1 + Math.floor(Math.random() * 9998);
// a living tree's own values: its variant, the layer it starts at (its size), the seed its look and movement come from
function cleanTree(t, ref) {
  const k = treeOf(ref);
  if (!k) return null;
  const seed = Math.floor(Number(t && t.seed));
  return { v: k.v, base: k.base, seed: seed >= 1 && seed <= 9999 ? seed : newSeed() };
}

// ---------- Beta 3.22: Oldschool maps (drawn, not a picture) ----------
// map.os: what the GM drew, in drawing order: floors ('area': a shape with its tile, its edge and its height level),
// cuts (what the eraser took away), wall lines, pillars and stairs; doors sit on the walls. The GM screen turns it into
// the map's picture (renderer/oldschool.js) and the line-of-sight walls (os.result); the TV only shows that picture.
const OS_EDGES = ['ledge', 'walls', 'rock', 'cliff', 'fade']; // (Beta 3.28: fade. 10 Dec 2026: drop and rise were edges for a day or two: such a floor is a ledge now; the Drop and Rise tiles do it)
const OS_SHAPES = ['rect', 'poly', 'round', 'path', 'brush'];
const LIVE_FX = ['grass', 'water', 'wet', 'lava', 'shimmer', 'pulse', 'ripple', 'none']; // (Beta 3.43; 3.46: Glow is called Shimmer; 6 Dec 2026: wet, Wet floor. An older version drops a wet floor when it reads the map, as 3.43 drops a ripple)
const OLD_TINT = { green: '#5c8a34', dry: '#9a8f4e', wheat: '#c8a548', autumn: '#a85f28' }; // (Beta 3.43 to 3.45: four colours by name)
// Beta 3.25: ground drawn into an Oldschool map (the Draw tool's Ground): the picture shows the pool, an effect of the
// same kind (fx, key os) makes it move
const GROUND_KINDS = ['water', 'lava', 'acid', 'darkness', 'swamp'];
// Beta 3.33: what fills a door or a window (the pieces of tablescape_doors_windows_dynamic)
const DOOR_LEAVES = ['wood', 'metal', 'stone', 'portcullis', 'wire'];
const THRU_LEAVES = ['portcullis', 'wire']; // (1 Jan 2027: a grid: shut, it stops feet and lets sight and light through)
const WINDOW_LEAVES = ['clear', 'leaded', 'stained', 'shutter', 'bars'];
// Beta 3.27: how a floor mixes into the floor already there, by opacity alone: mixW squares wide (0: not at all), the
// line made uneven by mixU (0–1), squares pushed in or out along the grid by mixT (0–1). (3.26's 'stones' / 'soft'
// become the defaults; 'off' stays off.)
const MIX_DEFAULT = { mixW: 1.5, mixU: 0.5, mixT: 0.5 };
function mixOf(it) {
  const legacy = typeof it.mix === 'string' && it.mixU === undefined;
  if (legacy) return { mixW: it.mix === 'off' ? 0 : MIX_DEFAULT.mixW, mixU: MIX_DEFAULT.mixU, mixT: MIX_DEFAULT.mixT };
  return { mixW: Math.round(osNum(it.mixW, MIX_DEFAULT.mixW, 0, 3) * 2) / 2, mixU: r3(osNum(it.mixU, MIX_DEFAULT.mixU, 0, 1)), mixT: r3(osNum(it.mixT, MIX_DEFAULT.mixT, 0, 1)) };
}
function defaultOs() { return { v: 1, items: [], doors: [], sun: 135, shadowLen: 0.35, shadowAll: 0, sight: true }; } // (Beta 3.25: the depth view of 3.23 is gone; shadows. Beta 3.35: their length and all around)
const SHADOW_LEN = { short: 0.35, long: 0.75, off: 0 }; // (Beta 3.35: what short / long / off of before became)
const osNum = (v, d, a, b) => { const x = Number(v); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; };
const ptsOf = (pts) => (Array.isArray(pts) ? pts.filter((q) => Array.isArray(q) && Number.isFinite(Number(q[0])) && Number.isFinite(Number(q[1]))).slice(0, 4000).map((q) => [r3(Number(q[0])), r3(Number(q[1]))]) : []);
const noWas = (k, v) => (k === 'was' ? undefined : v); // (what a floor was on the other grid makes no other floor)
const refOf = (t) => (t && (t.rel || t.path) ? { ...(t.rel ? { rel: String(t.rel) } : {}), ...(t.path ? { path: String(t.path) } : {}), ...(t.rel && t.was ? { was: String(t.was) } : {}) } : null); // (was: the floor it is on the other kind of grid, swapFloors)
// a thing's furthest reach as a box: its points, wider by its own width (a passage's mitred bends reach far: ten
// times its half width, to be on the safe side)
// (g: with whole hexes also as far as those can reach)
function osBox(it, g = 0) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of it.pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const pad = (it.kind === 'line' ? (it.w || 0) : it.kind === 'pillar' ? (it.r || 0) * 1.5 : it.shape === 'path' ? 10 * (it.r || 0) : it.shape === 'brush' ? (it.r || 0) : 0) + (it.whole ? g * 1.16 : 0);
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}
// 26 Nov 2026 (Glinn: "let's make a maximum size"): a drawn map is OS_MAX squares across and down at most. Its picture
// has at least 16 dots a square, so its size grows with the drawing's outline, not with what is in it: one room
// drawn a thousand squares away from another asked for a picture of 225 million dots, and past 1024 squares a side
// the graphics card cannot make it at all (the picture stood at "Painting the map 94 %"). What would make the
// outline larger than OS_MAX is not added. A drawing that is already larger (from before this) can be worked on inside
// its outline, and cannot grow. Erasing and effects on floors never count (they make no picture of their own).
const OS_MAX = 300;
const osCounts = (it) => it && it.kind !== 'cut' && it.kind !== 'live';
function osSpan(items) { // the outline the picture is made for, as the engine measures it (oldschool.js: itemBox)
  let b = null;
  for (const it of items) {
    if (!osCounts(it) || !it.pts || !it.pts.length) continue;
    const pad = it.kind === 'line' ? (it.w || 0) / 2 : it.kind === 'pillar' ? (it.r || 0) : it.shape === 'path' || it.shape === 'brush' ? (it.r || 0) : 0;
    for (const [x, y] of it.pts) {
      if (!b) b = [x - pad, y - pad, x + pad, y + pad];
      else { if (x - pad < b[0]) b[0] = x - pad; if (y - pad < b[1]) b[1] = y - pad; if (x + pad > b[2]) b[2] = x + pad; if (y + pad > b[3]) b[3] = y + pad; }
    }
  }
  return b;
}
// would the drawing, with these things as they are to be, be too large, and larger than it is now?
function osTooBig(map, next) {
  const now = osSpan(next); if (!now) return false;
  const g = (map.grid && map.grid.size) || 1; const E = 1e-6;
  if ((now[2] - now[0]) / g <= OS_MAX + E && (now[3] - now[1]) / g <= OS_MAX + E) return false;
  const was = osSpan(map.os.items);
  return !was || now[0] < was[0] - E || now[1] < was[1] - E || now[2] > was[2] + E || now[3] > was[3] + E;
}
const osTouch = (it, cut, g) => { const a = osBox(it, g); const b = osBox(cut, g); return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; };
// the things an erasing box or circle covers wholly are left out (a poured effect is not: it runs where its floor does)
function dropCovered(items, cut, g = 1) {
  if (cut.kind !== 'cut' || !(cut.shape === 'rect' || cut.shape === 'round') || cut.pts.length < 2) return items;
  const [[ax, ay], [bx, by]] = cut.pts; const x0 = Math.min(ax, bx); const x1 = Math.max(ax, bx); const y0 = Math.min(ay, by); const y1 = Math.max(ay, by);
  const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const rx = (x1 - x0) / 2; const ry = (y1 - y0) / 2;
  if (!(rx > 0 && ry > 0)) return items;
  const inside = (x, y) => (cut.shape === 'rect' ? x >= x0 && x <= x1 && y >= y0 && y <= y1 : ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1);
  // (a floor that mixes into its neighbours has a soft line that reaches past its own shape, and a mixing floor's line
  // is shaped by the floors around it: with such a pair near, a thing must lie three squares inside the hole)
  const mixes = (it) => (it.kind === 'area' && it.mixW > 0) || it.kind === 'paint';
  const floorish = (it) => it.kind === 'area' || it.kind === 'paint';
  const PAD = 3 * g;
  const padOf = (it, q) => (items.some((o) => o !== it && floorish(o) && (mixes(o) || (floorish(it) && mixes(it))) && (() => { const b = osBox(o); return b[0] - PAD < q[2] && b[2] + PAD > q[0] && b[1] - PAD < q[3] && b[3] + PAD > q[1]; })()) ? PAD : 0);
  const covered = (it) => {
    if (it.kind === 'live' && it.shape === 'fill') return false;
    const q = osBox(it, cut.whole ? 0 : g); const all = (p) => inside(q[0] - p, q[1] - p) && inside(q[2] + p, q[1] - p) && inside(q[0] - p, q[3] + p) && inside(q[2] + p, q[3] + p);
    if (!all(0)) return false;
    const p = padOf(it, q); return p ? all(p) : true;
  };
  const out = items.filter((it) => !covered(it));
  return out.length === items.length ? items : out;
}
const wholeOf = (it, shape) => (it.whole === true && ['rect', 'round', 'poly', 'brush'].includes(shape) ? { whole: true } : {}); // (26 Dec 2026: on hexes its sharp edge goes round whole ones, oldschool.js wholeHexes)
function cleanOsItem(it) {
  if (!it || typeof it !== 'object') return null;
  const id = typeof it.id === 'string' && it.id ? it.id : newId('o');
  const kind = ['area', 'cut', 'line', 'pillar', 'stairs', 'paint', 'live'].includes(it.kind) ? it.kind : null; // (Beta 3.29: no more ground; 3.43: live, an effect drawn over the floors)
  if (!kind) return null;
  const pts = ptsOf(it.pts);
  if (kind === 'live') { // (Beta 3.43) grass, water, lava, glow, pulse or ripple over whatever floor lies there; 'none' takes effects away
    // (3.46: shape 'fill': from one spot over all the floor that lies at its height and is joined to it; a colour of
    // one's own for grass and for water, any colour)
    const shape = it.shape === 'fill' || OS_SHAPES.includes(it.shape) ? it.shape : 'poly';
    const fx = it.fx === 'glow' ? 'shimmer' : it.fx;
    if (pts.length < (shape === 'poly' ? 3 : shape === 'path' || shape === 'brush' || shape === 'fill' ? 1 : 2) || !LIVE_FX.includes(fx)) return null;
    const tint = OLD_TINT[it.tint] || String(it.tint || '').toLowerCase();
    return { id, kind, shape, pts: shape === 'fill' ? pts.slice(0, 1) : pts, r: r3(osNum(it.r, 0.5, 0.05, 50)), fx, ...((fx === 'grass' || fx === 'water') && HEX6.test(tint) ? { tint } : {}), mixW: shape === 'fill' ? 0 : Math.round(osNum(it.mixW, 1.5, 0, 3) * 2) / 2 };
  }
  if (kind === 'paint') { // (Beta 3.26) a floor painted into the floors under a brush
    // (Beta 3.49: Texture with every painting tool: a box, a round or a shape as well as the brush)
    const shape = ['rect', 'round', 'poly'].includes(it.shape) ? it.shape : 'brush';
    if (pts.length < (shape === 'poly' ? 3 : shape === 'brush' ? 1 : 2)) return null;
    const m = mixOf(it);
    // (Beta 3.38: its soft edge as wide as the panel says; a tile painted before has none and keeps the brush's own)
    return { id, kind, shape, pts, r: r3(osNum(it.r, 0.75, 0.05, 50)), ...wholeOf(it, shape), tile: refOf(it.tile), ...(it.mixW !== undefined && it.mixW !== null || shape !== 'brush' ? { mixW: m.mixW } : {}), mixU: m.mixU, mixT: m.mixT };
  }
  if (kind === 'area' || kind === 'cut') {
    const shape = OS_SHAPES.includes(it.shape) ? it.shape : 'poly';
    const need = shape === 'poly' ? 3 : shape === 'path' || shape === 'brush' ? 1 : 2;
    if (pts.length < need) return null;
    const out = { id, kind, shape, pts, r: r3(osNum(it.r, 0.5, 0.05, 50)), ...wholeOf(it, shape) };
    if (shape === 'brush' && Number(it.rough) > 0 && !out.whole) out.rough = r3(osNum(it.rough, 0, 0, 1)); // (XA4: a jagged edge; none is kept as nothing, so old drawings stay as they are)
    if (kind === 'area') {
      Object.assign(out, { tile: refOf(it.tile), edge: it.edge === 'rise' || it.edge === 'drop' ? 'ledge' : OS_EDGES.includes(it.edge) ? it.edge : 'walls', mat: typeof it.mat === 'string' ? it.mat : 'stone_wall', level: Math.round(osNum(it.level, 0, -3, 3)) });
      if ((out.edge === 'walls' || out.edge === 'rock') && Number(it.ew) > 0) out.ew = r3(osNum(it.ew, 0.45, 0.1, 10)); // (1 Jan 2027: how thick its walls or its rock are, in squares; none: as ever)
      Object.assign(out, mixOf(it)); // (Beta 3.27)
    }
    return out;
  }
  if (kind === 'line') return pts.length >= 2 ? { id, kind, pts, w: r3(osNum(it.w, 0.5, 0.05, 10)), h: r3(osNum(it.h, 1, 0.1, 3)), mat: typeof it.mat === 'string' ? it.mat : 'stone_wall' } : null;
  if (kind === 'pillar') return pts.length >= 1 ? { id, kind, pts: pts.slice(0, 1), r: r3(osNum(it.r, 0.3, 0.05, 10)), round: !!it.round, mat: typeof it.mat === 'string' ? it.mat : 'stone_wall' } : null;
  // stairs: a box (two corners) climbing toward dir (0 right, 1 down, 2 left, 3 up), from the floor's level to one higher
  // (Beta 3.29: in a floor tile, tile; stairs from before have only their material)
  return pts.length >= 2 ? { id, kind, pts: pts.slice(0, 2), dir: Math.round(osNum(it.dir, 3, 0, 3)), mat: typeof it.mat === 'string' ? it.mat : 'stone_wall', ...(refOf(it.tile) ? { tile: refOf(it.tile) } : {}) } : null;
}
function cleanOs(o) {
  if (!o || typeof o !== 'object') return null;
  const out = defaultOs();
  out.items = (Array.isArray(o.items) ? o.items : []).map(cleanOsItem).filter(Boolean);
  out.doors = (Array.isArray(o.doors) ? o.doors : []).filter((d) => d && [d.x1, d.y1, d.x2, d.y2].every((v) => Number.isFinite(Number(v)))).map((d) => {
    const win = d.kind === 'window';
    const leaf = (win ? WINDOW_LEAVES : DOOR_LEAVES).includes(d.leaf) ? d.leaf : null; // (Beta 3.33; none: wood, or clear glass)
    return { id: typeof d.id === 'string' && d.id ? d.id : newId('od'), x1: r3(+d.x1), y1: r3(+d.y1), x2: r3(+d.x2), y2: r3(+d.y2), door: d.door === 2 ? 2 : 1, ...(win ? { kind: 'window' } : {}), ...(leaf ? { leaf } : {}) };
  });
  out.sun = Math.round(osNum(o.sun, 135, 0, 359));
  out.shadowLen = r3(osNum(o.shadowLen, SHADOW_LEN[o.shadows] ?? 0.35, 0, 1));
  out.shadowAll = r3(osNum(o.shadowAll, 0, 0, 1));
  out.sight = o.sight !== false;
  const turn = cleanOsTurn(o.turn); if (turn) out.turn = turn;
  if (Array.isArray(o.plan) && o.plan.length) out.plan = o.plan.filter((q) => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite)).slice(-20000).map((q) => q.map(r3)); // (1 Jan 2027: the map's own walls that the bucket drew, where they stood: it finds the same rooms again)
  if (Array.isArray(o.cut) && o.cut.length) out.cut = [...new Set(o.cut.map(String))].slice(-5000); // (YH5: the drawn sight walls the GM removed or changed by hand: not made again)
  return out;
}
// YH5 (audit 12 Dec 2026): a sight wall made from the drawing that the GM removes or changes in Walls stays as he left
// it. Its key goes into os.cut (os.result leaves it out); a changed one becomes his own wall.
function osCut(map, walls) {
  const mine = walls.filter((w) => w && w.os);
  if (!map.os || !mine.length) return;
  map.os.cut = [...new Set([...(map.os.cut || []), ...mine.map((w) => w.os)])].slice(-5000);
  for (const w of mine) { delete w.os; delete w.hand; }
}
// (Glinn 25 Dec 2026: turning a drawn map turns the drawing) os.turn { q, x, y }: how the drawing lies now against how it
// was drawn: q quarter turns clockwise round the map's zero, then moved by x, y. Its picture and its walls for sight are
// made of the drawing as it was drawn and then turned (renderer/oldschool.js, upright): the floors' tiles, the rock and
// the jagged edges turn with it, and every wall keeps its key (os.cut, doors that stand open). None: never turned.
function cleanOsTurn(t) {
  if (!t || typeof t !== 'object') return null;
  const out = { q: ((Math.round(Number(t.q) || 0) % 4) + 4) % 4, x: r3(Number(t.x) || 0) || 0, y: r3(Number(t.y) || 0) || 0 };
  return out.q || out.x || out.y ? out : null;
}
// the drawing turned by n quarters clockwise, about the point that S = [x, y] comes from: a point p goes to n quarters round
// zero, plus S. New things in new lists: the undo steps share the old ones
function turnOs(os, n, S) {
  const rot = (x, y) => (n === 1 ? [-y, x] : n === 2 ? [-x, -y] : n === 3 ? [y, -x] : [x, y]);
  const P = (x, y) => { const [a, b] = rot(x, y); return [r3(a + S[0]) || 0, r3(b + S[1]) || 0]; };
  os.items = os.items.map((it) => ({ ...it, pts: it.pts.map(([x, y]) => P(x, y)), ...(it.kind === 'stairs' ? { dir: (it.dir + n) % 4 } : {}) }));
  os.doors = os.doors.map((d) => { const [x1, y1] = P(d.x1, d.y1); const [x2, y2] = P(d.x2, d.y2); return { ...d, x1, y1, x2, y2 }; });
  if (os.plan) os.plan = os.plan.map(([a, b, c, d]) => [...P(a, b), ...P(c, d)]);
  os.sun = ((((os.sun ?? 135) - 90 * n) % 360) + 360) % 360; // (its degrees run the other way round: 135 the top left, 45 the top right)
  const t = os.turn || { q: 0, x: 0, y: 0 }; const [x, y] = P(t.x, t.y);
  const next = cleanOsTurn({ q: t.q + n, x, y });
  if (next) os.turn = next; else delete os.turn;
}
// (4.1, Glinn 25 Dec 2026) a drawn map changed from squares to hexes or back: rooms and walls stay as they are, and a floor
// that has a version for the other grid becomes it. New things in a new list: the undo steps share the old ones
const floorRel = (t) => `Tiles/Tablescape/${t.name || t.label}.webp`;
const SQUARE_OF = new Map(FLOORS.filter((t) => t.hex).map((t) => [floorRel(t), floorRel(FLOORS.find((x) => x.id === t.hex))]));
const HEX_OF = new Map([...SQUARE_OF].reverse().map(([a, b]) => [b, a])); // (two for one floor: the first of the list)
function swapFloors(os, hex) {
  // (26 Dec 2026: there and back gives the very same floors: a floor keeps which one it was)
  const to = hex ? HEX_OF : SQUARE_OF; const kin = (a, b) => a === b || SQUARE_OF.get(a) === b || SQUARE_OF.get(b) === a;
  os.items = os.items.map((it) => {
    const t = it.tile; if (!t || !t.rel || !(HEX_OF.has(t.rel) || SQUARE_OF.has(t.rel))) return it;
    return { ...it, tile: { rel: t.was && kin(t.was, t.rel) ? t.was : to.get(t.rel) || t.rel, was: t.rel } };
  });
}
// (26 Dec 2026) a drawn door moves: it stays the same door, so its wall for sight keeps its id and whether it is open; one
// the GM had changed by hand in Walls (made secret, say) goes along as it is. d: the door at its new place; false: it is there already
function osDoorTo(map, i, d) {
  const o = map.os.doors[i]; if (['x1', 'y1', 'x2', 'y2'].every((k) => d[k] === o[k])) return false;
  map.os.doors[i] = d;
  if (map.os.cut) {
    // (it lies in the middle of the wall, a little beside the drawn door; hand: os.result puts it at the new place and leaves it the GM's own)
    const s = (map.grid && map.grid.size) || 1; const len = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
    const own = map.os.sight && map.os.cut.includes(`d${d.id}`) && map.walls.find((w) => !w.os && (w.door || w.kind === 'window') && Math.hypot((w.x1 + w.x2 - o.x1 - o.x2) / 2, (w.y1 + w.y2 - o.y1 - o.y2) / 2) < 0.5 * s && Math.abs(Math.hypot(w.x2 - w.x1, w.y2 - w.y1) - len) < 0.1 * s);
    if (own) { own.os = `d${d.id}`; own.hand = true; }
    map.os.cut = map.os.cut.filter((k) => ![`d${d.id}`, `j${d.id}a`, `j${d.id}b`].includes(k)); if (!map.os.cut.length) delete map.os.cut;
  }
  return true;
}
const wallEdit = (p) => ['x1', 'y1', 'x2', 'y2', 'door', 'kind', 'thru'].some((k) => k in p);

// Beta 3.25: each ground drawn has its effect (fx id 'og' + the item's id, os: the item); what the GM set on it in the
// Effects panel (strength, colour, hidden) stays when the ground changes
function syncGround(map) {
  if (!map.os || !Array.isArray(map.fx)) return;
  const g = (map.grid && map.grid.size) || 1;
  const want = new Map(map.os.items.filter((it) => it.kind === 'ground').map((it) => [`og${it.id}`, it]));
  map.fx = map.fx.filter((f) => !f.os || want.has(f.id));
  for (const [id, it] of want) {
    const strokes = groundStrokes(it, g);
    const f = map.fx.find((x) => x.id === id);
    if (!f) map.fx.push({ id, kind: 'region', preset: it.preset, strokes, intensity: 1, hidden: false, color: null, density: 1, speed: 1, os: it.id });
    else { f.preset = it.preset; if (JSON.stringify(f.strokes) !== JSON.stringify(strokes)) f.strokes = strokes; }
  }
}
// Beta 3.41 (Erase in Paint effect): the box a list of strokes covers; whether a point lies in one of the erasing
// strokes; and whether anything of a painted area is left after what was erased from it (looked at in points: along its
// brush lines, on a fine grid in its boxes and rounds)
function strokesBox(strokes) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const st of strokes) { const r = st.r || 0; const q = st.pts || []; for (let i = 0; i + 1 < q.length; i += 2) { x0 = Math.min(x0, q[i] - r); x1 = Math.max(x1, q[i] + r); y0 = Math.min(y0, q[i + 1] - r); y1 = Math.max(y1, q[i + 1] + r); } }
  return x1 >= x0 ? { x0, y0, x1, y1 } : null;
}
function inPoly(q, x, y) { let c = false; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) if ((q[i + 1] > y) !== (q[j + 1] > y) && x < ((q[j] - q[i]) * (y - q[i + 1])) / (q[j + 1] - q[i + 1]) + q[i]) c = !c; return c; }
function inCuts(cuts, x, y) {
  for (const c of cuts) {
    const q = c.pts;
    if (c.poly) { if (inPoly(q, x, y)) return true; continue; }
    const rr = c.r * c.r;
    if (q.length === 2) { if ((x - q[0]) ** 2 + (y - q[1]) ** 2 <= rr) return true; continue; }
    for (let i = 0; i + 3 < q.length; i += 2) {
      const ax = q[i]; const ay = q[i + 1]; const bx = q[i + 2]; const by = q[i + 3]; const L = (bx - ax) ** 2 + (by - ay) ** 2;
      const u = L ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)) : 0;
      if ((x - ax - (bx - ax) * u) ** 2 + (y - ay - (by - ay) * u) ** 2 <= rr) return true;
    }
  }
  return false;
}
function regionLeft(fx, g) {
  const S = fx.strokes || [];
  for (let i = 0; i < S.length; i++) {
    const st = S[i]; if (st.cut || st.nm) continue;
    const cuts = S.slice(i + 1).filter((x) => x.cut);
    if (!cuts.length) return true;
    const q = st.pts;
    if (st.poly) {
      const b = strokesBox([st]); if (!b) continue;
      const step = Math.max(Math.min(g * 0.2, (b.x1 - b.x0) / 6, (b.y1 - b.y0) / 6), Math.sqrt(((b.x1 - b.x0) * (b.y1 - b.y0)) / 900) || 0.01);
      for (let y = b.y0 + step / 2; y < b.y1; y += step) for (let x = b.x0 + step / 2; x < b.x1; x += step) if (inPoly(q, x, y) && !inCuts(cuts, x, y)) return true;
      continue;
    }
    const r = (st.r || 0) * 0.75; const hop = Math.max(2, Math.ceil(q.length / 2 / 150) * 2);
    for (let k = 0; k + 1 < q.length; k += hop) for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) if (!inCuts(cuts, q[k] + dx, q[k + 1] + dy)) return true;
  }
  return false;
}
// the effect's strokes: a corridor or brush is a stroke already; a box, round or shape is its outline (filled: where
// the effect shows) and dots about a square apart inside it (for what moves in it: bubbles, embers), each no bigger
// than its room to the edge
// 11 Dec 2026 (Glinn: "we need the shape tool for Drop and Rise"): the corners of a Shape clicked in Paint effect,
// [x, y, x, y, ...]: at least three, all numbers, with room inside; null when they are not
// YH11 (audit 12 Dec 2026): water, grass and the like can be drawn in Draw → Style (a live item of the drawing) and in
// Effects (a painted area). Each Erase takes the other's too: an erasing stroke `cut` in every painted area it reaches
// (only: the presets it may take, null for all); returns how many it reached and drops the areas with nothing left
const DRAW_LIKE = ['grass', 'water', 'wet', 'ember', 'shimmer', 'pulse', 'ripple']; // (Effects' presets that Draw → Style draws too)
function cutRegions(map, cut, only = null, roofs = true) {
  const cb = strokesBox([cut]); if (!cb) return 0;
  let n = 0; const gone = [];
  for (const fx of map.fx) {
    if (fx.kind !== 'region' || fx.os || !fx.strokes || (only && !(typeof only === 'function' ? only(fx) : only.includes(fx.preset))) || (!roofs && fx.preset === 'roof')) continue;
    const b = strokesBox(fx.strokes.filter((st) => !st.cut));
    if (!b || b.x1 < cb.x0 || b.x0 > cb.x1 || b.y1 < cb.y0 || b.y0 > cb.y1) continue;
    const last = fx.strokes[fx.strokes.length - 1];
    if (!cut.poly && last && last.cut && !last.poly && last.sid === cut.sid && last.n === cut.n - 1) { last.pts.push(...cut.pts.slice(2)); last.n = cut.n; } // (the stroke goes on)
    else fx.strokes.push({ ...cut, pts: cut.pts.slice() });
    n++;
    if (!regionLeft(fx, (map.grid && map.grid.size) || 1)) gone.push(fx.id);
  }
  if (gone.length) map.fx = map.fx.filter((f) => !gone.includes(f.id));
  return n;
}
// and the other way: what Effects' Erase took, taken from the effects drawn in Draw under it (one erasing live item,
// a brush stroke growing piece by piece as the Erase's own does); false when no drawn effect lies under it
function cutDrawn(map, cut, p) {
  if (!map.os || !Array.isArray(map.os.items)) return false;
  const cb = strokesBox([cut]); if (!cb) return false;
  const hit = map.os.items.some((it) => it.kind === 'live' && it.fx !== 'none' && (() => { const b = osBox(it); return b[0] <= cb.x1 && b[2] >= cb.x0 && b[1] <= cb.y1 && b[3] >= cb.y0; })());
  const pairs = []; for (let i = 0; i + 1 < cut.pts.length; i += 2) pairs.push([cut.pts[i], cut.pts[i + 1]]);
  const id = `ofc-${String(p.sid).slice(0, 40)}`;
  const was = !cut.poly ? map.os.items.find((it) => it.id === id) : null;
  if (was) { map.os.items[map.os.items.indexOf(was)] = { ...was, pts: [...was.pts, ...ptsOf(pairs)] }; return true; } // (audit 25 Dec 2026: a new one in its place: the undo steps share the old one, and Undo brought back less than it took)
  if (!hit) return false;
  const shape = cut.poly ? (p.shape === 'poly' ? 'poly' : p.shape === 'round' ? 'round' : 'rect') : 'brush';
  const pts = shape === 'rect' || shape === 'round' ? [[Number(p.x), Number(p.y)], [Number(p.x) + Number(p.w), Number(p.y) + Number(p.h)]] : pairs;
  const it = cleanOsItem({ id: cut.poly ? newId('o') : id, kind: 'live', fx: 'none', shape, pts, r: cut.r || 0.5, mixW: 0 });
  if (!it) return false;
  map.os.items.push(it); return true;
}
function cornersOf(pts) {
  const q = (Array.isArray(pts) ? pts : []).map(Number);
  if (q.length < 6 || q.length > 1200 || q.length % 2 || q.some((v) => !Number.isFinite(v))) return null;
  let a = 0; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) a += q[j] * q[i + 1] - q[i] * q[j + 1];
  return Math.abs(a) > 1e-6 ? q.map(r3) : null;
}
function groundStrokes(it, g) {
  const flat = (pts) => pts.flatMap(([x, y]) => [r3(x), r3(y)]);
  if (it.shape === 'path' || it.shape === 'brush') return [{ sid: 'b', r: it.r, pts: flat(it.pts) }];
  let poly;
  if (it.shape === 'rect') { const [[ax, ay], [bx, by]] = it.pts; poly = [[ax, ay], [bx, ay], [bx, by], [ax, by]]; }
  else if (it.shape === 'round') {
    const [[ax, ay], [bx, by]] = it.pts; const cx = (ax + bx) / 2; const cy = (ay + by) / 2; const rx = Math.abs(bx - ax) / 2; const ry = Math.abs(by - ay) / 2;
    poly = Array.from({ length: 40 }, (_, i) => [cx + Math.cos((i / 40) * Math.PI * 2) * rx, cy + Math.sin((i / 40) * Math.PI * 2) * ry]);
  } else poly = it.pts;
  const out = [{ sid: 'm', r: 0, poly: true, pts: flat(poly) }];
  const inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i]; const [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const edge = (x, y) => { let d = Infinity; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [ax, ay] = poly[j]; const [bx, by] = poly[i]; const L = (bx - ax) ** 2 + (by - ay) ** 2; const t = L ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)) : 0; d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))); } return d; };
  const xs = poly.map((q) => q[0]); const ys = poly.map((q) => q[1]);
  const x0 = Math.min(...xs); const x1 = Math.max(...xs); const y0 = Math.min(...ys); const y1 = Math.max(...ys);
  // (bug hunt FX2, 30 Nov 2026: at most 400 dots, and they were filled in row by row from the top: a big shape had
  // its life and its light only in its upper part. A big shape now has its dots further apart, all over it.)
  let s = g * 0.9; let n = 0;
  const rows = ((x1 - x0) / s) * ((y1 - y0) / s);
  if (rows > 380) s *= Math.sqrt(rows / 380);
  const dotR = (g * 0.55 * s) / (g * 0.9);
  for (let y = y0 + s / 2; y < y1 && n < 400; y += s) {
    for (let x = x0 + s / 2; x < x1 && n < 400; x += s) {
      if (!inside(x, y)) continue;
      const d = edge(x, y); if (d < g * 0.15) continue;
      out.push({ sid: `d${n++}`, r: r3(Math.min(dotR, d)), pts: [r3(x), r3(y)], nm: true });
    }
  }
  if (!n) { const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; out.push({ sid: 'd0', r: r3(Math.max(0.05, Math.min(g * 0.4, (x1 - x0) / 2, (y1 - y0) / 2))), pts: [r3(cx), r3(cy)], nm: true }); }
  return out;
}

  // (17 Dec 2026, Glinn: black lines, 1 px, full; before: white, shadow, 1.5 px) a new map's grid
function defaultGrid() {
  return { type: 'square', size: 1, angle: 0, ox: 0, oy: 0, show: true, color: '#000000', opacity: 1, width: 1, look: 'lines' };
}
// (11 Dec 2026, Glinn: "I want to be able to hide parts of the grid. Brush, soft brush, more options for grid visuals",
// "also add ability to paint grid not only erase") how the lines are drawn (scene-view drawGridLook), and where the grid
// shows: grid.paint { base: 'all' | 'none', ops: [{ id, mode: 'paint' | 'erase', soft (0 … 1), shape: 'brush' (pts, r)
// | 'poly' (rings) }] }, in order, as Fog's; grid.by { trees, roofs, pits }: not on those, without painting
const GRID_LOOKS = ['lines', 'dashes', 'dots', 'crosses', 'shadow', 'bold5', 'ink', 'neon'];
const gridPaint = (map) => (map.grid.paint && Array.isArray(map.grid.paint.ops) ? map.grid.paint : (map.grid.paint = { base: 'all', ops: [] }));
const softOf = (v) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 100) / 100;

// (review 14 Dec 2026, second walkthrough) new weather and a change of the map's light come in over FXDATA.CHANGE_S
// seconds; there is no setting (a weather.fade stored in old maps and snapshots stays in the file, never read). A light
// change asks for it with fade: true. The self-test starts with changes at once, as the maps' old default was; a check
// that wants the real time sets CHANGE.s = FXDATA.CHANGE_S for a while
const CHANGE = { s: process.env.TS_TEST_DIR ? 0 : FXDATA.CHANGE_S };
function emptyMap(name = 'New map') {
  return {
    id: newId('m'), name,
    view: { x: 0, y: 0, zoom: 1 },
    bg: null, layers: [], grid: defaultGrid(),
    fog: { enabled: false, base: 'cover', ops: [] },
    fx: [], spells: [],
    weather: { layers: [], name: 'None' }, // a mix of weather layers over the whole table
    wind: defaultWind(), // (Beta 3.20) the wind in the living trees
    live: defaultLive(), // (Beta 3.42) living tiles
    light: { darkness: 0, tint: '#03040a', memory: false, seen: [] },
    draw: [], // pen strokes and text labels
    marks: [], // pins, crosses, numbered dots, counters, GM notes
    round: { n: null, show: true }, // round counter (null = not counting)
    walls: [], // { id, x1, y1, x2, y2, door: 0 wall | 1 door | 2 secret door, open, kind: (Prototype 14, plain walls only) 'window' | 'invisible', shut: (Beta 3.1) a closed window, thru: (1 Jan 2027, doors only) see-through, a grid gate }
    areas: [], // { id, name, rings } areas the GM marked out to reveal in one click
    vision: { on: true, dim: 0.5 }, // line of sight; dim: explored ground nobody sees right now
    // how far the map was turned since it was made (see turnMap): frame for everything, pframe for what came in the
    // picture's file. Snapshots remember theirs, so a map turned later still gets its snapshots in the right place.
    frame: { ...FRAME0 }, pframe: { ...FRAME0 },
    snaps: [], // snapshots (2.1): the map's scenery saved to come back to, a timeline from left to right
  };
}

// ---------- Map sounds (1 Jan 2027): placed sounds (fx of the kind 'sound') and effects with a sound of their own ----------
// a sound: preset (which, renderer/hearing.js KINDS), file (the GM's own file instead), reach (squares), vol, walls
// ('silence' or 'ignore'; not set: muffle); hidden is its mute
function soundFields(fx, p, media) {
  if ('preset' in p && Hearing.kind(p.preset)) { fx.preset = p.preset; if (p.preset !== 'file') delete fx.file; }
  if (p.path && media) { fx.file = { ...media(p.path) }; fx.file.name = String(p.name || fx.file.name || String(p.path).split(/[\\/]/).pop().replace(/\.[^.]+$/, '')).slice(0, 80); if (!('preset' in p)) fx.preset = 'file'; }
  if ('reach' in p || fx.reach == null) fx.reach = Math.round(Hearing.reachOf(p.reach, (Hearing.kind(fx.preset) || { reach: 10 }).reach) * 100) / 100;
  if ('vol' in p || fx.vol == null) fx.vol = Math.round(Hearing.volOf(p.vol) * 100) / 100;
  if ('walls' in p) { if (p.walls === 'silence' || p.walls === 'ignore') fx.walls = p.walls; else delete fx.walls; }
}
const soundName = (fx) => (fx.file && fx.file.name) || (Hearing.kind(fx.preset) || { label: 'Sound' }).label;
function ownSound(fx, v) {
  const d = Hearing.ownOf(fx);
  if (!d || !v || typeof v !== 'object') { delete fx.snd; return; }
  const o = { ...fx.snd, ...v };
  fx.snd = { vol: Math.round(Hearing.volOf(o.vol) * 100) / 100, reach: Math.round(Hearing.reachOf(o.reach, d.reach) * 100) / 100, ...(o.muted ? { muted: true } : {}) };
}
function cleanHear(h) {
  if (!h || typeof h !== 'object') return undefined;
  const o = {};
  if (h.from === 'one' || h.from === 'table') o.from = h.from;
  if (o.from === 'one' && typeof h.who === 'string') o.who = h.who;
  const v = Hearing.volOf(h.vol, 1); if (v < 1) o.vol = Math.round(v * 100) / 100;
  if (h.muted) o.muted = true;
  return Object.keys(o).length ? o : undefined;
}
function soundsClean(list) {
  return list.filter((f) => f.kind !== 'sound' || (Number.isFinite(f.x) && Number.isFinite(f.y)) || f.attachTo).map((f) => { if (f.kind === 'sound') soundFields(f, { reach: f.reach, vol: f.vol, walls: f.walls }); else if (f.snd) ownSound(f, f.snd); return f; });
}

// Fill in anything missing and upgrade older files.
function normalize(m) {
  const base = emptyMap(m && m.name);
  const out = Object.assign(base, m || {});
  // (audit 25 Dec 2026: what a half-written or hand-made file can hold: an empty entry in a list, a size of 0. One such value
  // kept the whole campaign from opening, or stopped the screen that drew it)
  const things = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const fin = (v, d) => (Number.isFinite(v) ? v : d);
  const g = m && m.grid && typeof m.grid === 'object' ? m.grid : {};
  out.grid = { ...defaultGrid(), ...g };
  if ('inches' in g && !('size' in g)) {
    // 0.2: square grid in table inches, offset as a fraction of a cell
    out.grid.size = g.inches || 1;
    out.grid.ox = (g.offsetX || 0) * out.grid.size;
    out.grid.oy = (g.offsetY || 0) * out.grid.size;
  }
  delete out.grid.inches; delete out.grid.offsetX; delete out.grid.offsetY;
  if (g.opacity != null && !('look' in g)) out.grid.look = 'lines'; // (11 Dec 2026: a map from before the looks keeps its plain lines)
  out.grid.size = out.grid.size > 0 ? fin(out.grid.size, 1) : 1; out.grid.ox = fin(out.grid.ox, 0); out.grid.oy = fin(out.grid.oy, 0);
  out.view = { x: 0, y: 0, zoom: 1, ...((m && m.view) || {}) };
  out.view.x = fin(out.view.x, 0); out.view.y = fin(out.view.y, 0); out.view.zoom = out.view.zoom > 0 ? fin(out.view.zoom, 1) : 1;
  if (out.ground && out.ground.kind === 'scene') out.ground = GROUND_SCENES.includes(out.ground.scene) ? groundSceneOf(out.ground, null) : null; // (9 Dec 2026: a moving scene; 10 Dec: its settings)
  else if (out.ground && !(out.ground.path || out.ground.rel) || out.ground && !(out.ground.w > 0)) out.ground = null; // (9 Dec 2026)
  out.fog = { enabled: false, base: 'cover', ops: [], ...((m && m.fog) || {}) };
  out.fog.ops = things(out.fog.ops);
  out.layers = Array.isArray(out.layers) ? out.layers.filter((l) => l && l.role) : [];
  for (const l of out.layers) if (l.role === 'overlay' && !l.anchor) l.anchor = 'map';
  out.fx = things(out.fx).filter((f) => !(f.kind === 'region' && f.preset === 'zap')); // (15 Dec 2026: Live wires as a painted area are gone, they are placed now; never released)
  foldFixtures(out); // (Beta 3.54: a light of the app is one thing now)
  for (const f of out.fx) if (f.kind === 'region') f.strokes = things(f.strokes).filter((s) => Array.isArray(s.pts) || Array.isArray(s.poly));
  out.spells = things(out.spells);
  if (out.triggers != null) out.triggers = things(out.triggers);
  out.weather = normalizeWeather(m && m.weather);
  out.wind = cleanWind(m && m.wind);
  out.live = cleanLive(m && m.live);
  for (const l of out.layers) { // (Beta 3.20: a living tree is known by its picture; anything else has no "tree")
    if (l.role === 'asset' && treeOf(l)) l.tree = cleanTree(l.tree, l); else if (l.tree) delete l.tree;
  }
  out.light = { darkness: 0, tint: '#03040a', memory: false, ...((m && m.light) || {}) };
  out.light.seen = things(out.light.seen);
  out.draw = things(out.draw).filter((d) => d.kind && (d.kind !== 'pen' || Array.isArray(d.pts)));
  out.marks = things(out.marks).filter((d) => d.kind && (d.kind !== 'route' || (Array.isArray(d.pts) && d.pts.length >= 2)) && (d.kind !== 'jack' || (Array.isArray(d.floors) && d.floors.length)));
  out.round = { n: null, show: true, ...((m && m.round) || {}) };
  out.walls = Array.isArray(out.walls) ? out.walls.filter((w) => w && [w.x1, w.y1, w.x2, w.y2].every(Number.isFinite)) : [];
  out.os = out.os ? cleanOs(out.os) : null; // (Beta 3.22) an Oldschool map's drawing
  if (out.os) syncGround(out); // (Beta 3.29: Ground is gone; pools drawn before go, and their effects with them)
  // (11 Dec 2026, Glinn: "We don't need the ground option here anymore given that we can set everything in the drop and
  // rise effect now. You can leave it for the oldschool tool") a picture map has no Ground: its Drop's Below "Ground" is
  // the scene the Ground was (with its Traffic), else the map. The Ground is kept with the map, not drawn
  const dl = !out.os && out.live && out.live.drop;
  if (dl && dl.below === 'ground') {
    const g = out.ground;
    if (g && g.kind === 'scene' && g.scene) { dl.below = g.scene; if (Number.isFinite(Number(g.busy))) dl.busy = Number(g.busy); } else dl.below = 'map'; // (Below Ground drew the Ground's Traffic)
  }
  out.vision = { on: true, dim: 0.5, ...((m && m.vision) || {}) };
  out.areas = Array.isArray(out.areas) ? out.areas.filter((a) => a && Array.isArray(a.rings) && a.rings.length) : [];
  out.frame = { ...FRAME0, ...((m && m.frame) || {}) };
  out.pframe = { ...FRAME0, ...((m && m.pframe) || {}) };
  out.snaps = Array.isArray(out.snaps) ? out.snaps.filter((s) => s && s.id && s.data) : [];
  // (Floors, batch 3, S24) a floor that does not read right: repaired (n a number, the look's numbers), or dropped
  if (out.floor != null) {
    const f = out.floor;
    if (!f || typeof f !== 'object' || typeof f.stack !== 'string' || !f.stack) delete out.floor;
    else {
      const look = {};
      for (const k of ['dim', 'blur', 'move']) if (f.look && Number.isFinite(Number(f.look[k]))) look[k] = Math.max(0, Math.min(k === 'blur' ? 8 : k === 'move' ? 6 : 0.6, Number(f.look[k])));
      if (['ascend', 'fade', 'instant'].includes(f.look?.style)) look.style = f.look.style;
      if (/^#[a-f0-9]{6}$/i.test(f.look?.air)) look.air = f.look.air;
      for (const k of ['shadow', 'lift', 'desat', 'tint']) if (Number.isFinite(f.look?.[k])) look[k] = Math.min(1, Math.max(0, f.look[k]));
      out.floor = { stack: f.stack, n: Number.isFinite(Number(f.n)) ? Number(f.n) : 0, look };
    }
  }
  out.fx = soundsClean(out.fx); { const h = cleanHear(out.hear); if (h) out.hear = h; else delete out.hear; } // (Map sounds)
  for (const f of out.fx) crowdUpgrade(f); // (6 Dec 2026: a crowd painted before keeps its look; in its snapshots too)
  for (const s of out.snaps) if (Array.isArray(s.data.fx)) { s.data.fx = soundsClean(things(s.data.fx)); for (const f of s.data.fx) crowdUpgrade(f); }
  return out;
}

// ---------- weather: a list of layers (rain, splashes, clouds, lightning ...) ----------
const WEATHER_KEYS = ['amount', 'opacity', 'size', 'speed', 'color', 'dir', 'gust', 'hidden', 'thunder', 'variant', 'haze', 'streak', 'flare']; // (second-birds: variant, the kind of a Birds layer)
// (7 Dec 2026, Glinn: "Let's make Rain effect opacity 50% by default") a new Rain layer starts half see-through, alone
// and in the mix Rain; Thunderstorm asks for its full rain, and a layer that is saved keeps its own
const WEATHER_OPACITY = { rain: 0.5 };
function weatherLayer(p, now) {
  const L = { id: p.id || newId('w'), type: String(p.type || 'rain'), amount: 1, opacity: WEATHER_OPACITY[String(p.type || 'rain')] ?? 1, size: 1, speed: 1, color: null, dir: null, gust: 0, hidden: false, born: now || 0, dying: null };
  Object.assign(L, pick(p, WEATHER_KEYS));
  if (L.type === 'lightning' && L.thunder == null) L.thunder = true;
  return L;
}
// 0.5 and older: one preset with a strength and a left/right wind
function legacyLayers(w) {
  const I = (w.intensity ?? 0.6) / 0.6;
  const wind = w.wind ?? 0.25;
  const fall = Math.round((Math.atan2(1, wind) * 180) / Math.PI);
  const rise = Math.round((Math.atan2(-1, wind * 0.4) * 180) / Math.PI);
  const one = (type, extra = {}) => weatherLayer({ type, amount: I, opacity: 1, dir: type === 'embers' ? rise : fall, ...extra });
  switch (w.preset) {
    case 'rain': return [one('rain')];
    case 'storm': return [one('rain', { amount: I * 1.6 }), one('lightning', { dir: null })];
    case 'snow': case 'ash': case 'embers': case 'leaves': return [one(w.preset)];
    default: return [];
  }
}
function normalizeWeather(w) {
  w = w || {};
  const out = { layers: [], name: 'None', ...w };
  if (!Array.isArray(w.layers)) {
    out.layers = legacyLayers(w);
    out.name = out.layers.length ? String(w.preset).replace(/^./, (c) => c.toUpperCase()) : 'None';
  }
  out.layers = out.layers.filter((l) => l && l.type && !l.dying).map((l) => ({ ...l, born: 0 }));
  delete out.preset; delete out.intensity; delete out.wind;
  return out;
}

const TOKEN_DEFAULTS = { size: 1, rotation: 0, opacity: 1, hidden: false };
const OVERLAY_DEFAULTS = { x: 0, y: 0, scale: 1, fill: true, opacity: 1, blend: 'screen', rate: 1, hidden: false, anchor: 'map' };
const AUDIO_DEFAULTS = { volume: 0.6, muted: false, hidden: false };
// Assets (trees, rocks, furniture): free placement, w = width in map inches
const STRETCH = [0.05, 20]; // (Beta 3.10: an asset's height against its own picture's)
const ASSET_DEFAULTS = { rotation: 0, opacity: 1, hidden: false, flip: false, shadow: false, dark: 0, locked: false };
const LAYER_KEYS = ['front', 'over', 'x', 'y', 'scale', 'fill', 'opacity', 'blend', 'rate', 'size', 'rotation', 'hidden', 'volume', 'muted', 'name', 'anchor', 'w', 'flip', 'shadow', 'dark', 'locked', 'n', 'tag', 'named', 'asVideo', 'pic', 'stretch', 'hue', 'motion', 'motionK']; // (4.8: asVideo; 4.10: pic, a token's own picture size; review 14 Dec 2026, point 17: motion, motionK)
// a token's name tag: 'off' (none), 'gm' (on the GM screen only), 'all' (on the TV too, unless the token is hidden)
const TAGS = ['off', 'gm', 'all'];
// (Beta 3.11, for world and regional maps: 'place', a marker with a title and a line under it that can lead to a
// regional map and bring a note or a handout; 'route', a dotted path from point to point whose length is counted in
// grid cells)
const MARK_KINDS = ['pin', 'x', 'dot', 'counter', 'note', 'place', 'route'];
// (6 Dec 2026, Cyberpunk RED) a jack-in point: a mark of its own kind, not in MARK_KINDS (Clear leaves it). Only what the
// TV shows: its floors (what lies on each: nothing, a password, a file, a control node, Black ICE of a kind), which
// floors the players have seen, the runner (a token) and the floor the runner is on. 7 Dec 2026: for the GM's menu a
// room also has its DV, its state (cracked, read, taken over), a Black ICE's REZ and a file's handout; none of that
// goes to the table or the phones (NETRUN.shown). Up to four runners, each on a floor and in Meatspace or Netspace
const JACK_FLOORS = ['empty', 'password', 'file', 'control', 'ice'];
const ICE_KINDS = ['asp', 'giant', 'hellhound', 'kraken', 'liche', 'raven', 'sabertooth', 'scorpion', 'skunk', 'wisp', 'dragon', 'killer'];
const JACK_MAX = 12;
// (7 Dec 2026: the security devices the NET shows; 8 Dec: and the traps and cover of Cyberpunk RED, security-data.js)
const SECD = require('./renderer/security-data');
const SEC_KINDS = SECD.ids;
// a piece's own settings (8 Dec 2026): its state, hit points, cover material, size, a beam's length, the turret's weapon,
// a shot (fireAt: the TV flashes it), hidden from the players or revealed
function secSet(m, p) {
  const d = SECD.of(m.sec); if (!d) return;
  if (typeof p.hidden === 'boolean') m.hidden = p.hidden;
  if (d.states && d.states.includes(p.st)) m.st = p.st;
  if (d.group === 'cover' && ('mat' in p || 'thick' in p)) {
    if (SECD.MATS.some((x) => x.id === p.mat)) m.mat = p.mat;
    if (typeof p.thick === 'boolean') m.thick = p.thick;
    m.hp = m.hpMax = SECD.coverHp(m.mat, m.thick); // (another material or thickness: as good as new)
  }
  if (Number.isFinite(Number(p.hpMax)) && 'hpMax' in p) m.hpMax = Math.max(0, Math.min(999, Math.round(Number(p.hpMax))));
  if (Number.isFinite(Number(p.hp)) && 'hp' in p && m.hpMax != null) {
    const was = m.hp ?? m.hpMax; m.hp = Math.max(0, Math.min(m.hpMax, Math.round(Number(p.hp))));
    if (m.hp === 0 && was > 0 && d.states && d.states.includes('broken') && !('st' in p)) m.st = 'broken'; // (audit YJ17: shot to 0 it goes dark by itself; healed, it stays broken until the GM switches it)
  }
  if (d.beam && Number.isFinite(Number(p.len))) m.len = Math.max(0.5, Math.min(12, Math.round(Number(p.len) * 4) / 4));
  if (Number.isFinite(Number(p.sz))) m.sz = Math.max(0.4, Math.min(3, Math.round(Number(p.sz) * 100) / 100));
  if (d.weapons && SECD.WEAPONS.some(([k]) => k === p.weapon)) m.weapon = p.weapon;
  if (d.fire && p.fire) m.fireAt = Date.now();
}
const JACK_DV = [6, 8, 10, 12]; const JACK_DVK = ['password', 'file', 'control'];
const JACK_DIFF = { basic: 6, standard: 8, uncommon: 10, advanced: 12 }; // (how hard the architecture is: its rooms' DV)
const JACK_RUNNERS = 4;
// (audit YJ23) a new jack-in point's name: the second one on a map and on are numbered, so they can be told apart
function jackName(map) {
  const n = (map.marks || []).filter((x) => x.kind === 'jack').length;
  if (!n) return 'Jack-in point';
  let i = n + 1; while ((map.marks || []).some((x) => x.kind === 'jack' && x.title === `Jack-in point ${i}`)) i++;
  return `Jack-in point ${i}`;
}
function jackFloor(f) {
  f = f && typeof f === 'object' ? f : {};
  const k = JACK_FLOORS.includes(f.k) ? f.k : 'empty';
  const o = { k };
  if (k === 'ice') { o.ice = ICE_KINDS.includes(f.ice) ? f.ice : 'hellhound'; if (f.dead) { o.dead = true; o.deadAt = Number(f.deadAt) || 0; } if (Number.isFinite(f.rez)) o.rez = Math.max(0, Math.min(99, Math.round(f.rez))); }
  // (7 Dec 2026, for the GM only) its DV, whether it is cracked, read or taken over; a file may carry a handout
  if (JACK_DVK.includes(k)) { if (JACK_DV.includes(f.dv)) o.dv = f.dv; if (f.done) o.done = true; }
  if (k === 'file' && typeof f.hand === 'string' && f.hand && f.hand.length < 600) { o.hand = f.hand; o.handName = String(f.handName || '').slice(0, 80); }
  if (k === 'control') o.links = (Array.isArray(f.links) ? f.links : []).filter((x) => typeof x === 'string' && x.length < 40).slice(0, 8);
  if (f.br) o.br = true; // a branch: beside the floor before it
  if (f.seen) o.seen = true;
  return o;
}
// a new jack-in point's floors: a password at the door, the prize (a file) at the bottom, between them what a standard
// architecture tends to hold, at least one Black ICE and one control node from four floors on (Tablescape's own table)
function rollFloors(n, rnd = Math.random, diff = 'standard') {
  n = Math.max(1, Math.min(JACK_MAX, Math.round(Number(n) || 6)));
  const pickW = (list) => { let t = rnd() * list.reduce((a, x) => a + x[1], 0); for (const [v, w] of list) { t -= w; if (t <= 0) return v; } return list[0][0]; };
  const ice = () => ({ k: 'ice', ice: ICE_KINDS[Math.floor(rnd() * ICE_KINDS.length)] });
  const out = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) out.push({ k: n > 1 ? 'password' : 'file' });
    else if (i === n - 1) out.push({ k: rnd() < 0.7 ? 'file' : 'control' });
    else { const k = pickW([['empty', 2], ['password', 3], ['file', 2], ['control', 2], ['ice', { basic: 2, standard: 3, uncommon: 4, advanced: 5 }[diff] || 3]]); out.push(k === 'ice' ? ice() : { k }); } // (harder: more Black ICE)
  }
  if (n >= 4 && !out.some((f) => f.k === 'ice')) out[1 + Math.floor(rnd() * (n - 2))] = ice();
  if (n >= 4 && !out.some((f) => f.k === 'control')) { const free = out.map((f, i) => (i > 0 && i < n - 1 && f.k !== 'ice' ? i : -1)).filter((i) => i >= 0); if (free.length) out[free[Math.floor(rnd() * free.length)]] = { k: 'control' }; }
  const dv = JACK_DIFF[diff] || 8;
  return out.map((f) => jackFloor(JACK_DVK.includes(f.k) ? { ...f, dv } : f));
}
const short = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const PLACE_STYLES = ['medallion', 'diamond', 'pin']; // (Beta 3.12)
const placeIcon = (v) => (typeof v === 'string' && /^[a-z0-9-]{1,32}$/.test(v) ? v : 'flag');
// Beta 3.12: how a world or regional map shows on the TV, kept with the map so each region has its own air:
//   mist: 'cloud' (white) | 'dark' (black): what the map fades into at its edges; reach: how far it comes in from the
//   map's edges; rim: how far from the TV's rim (0: not at all); weather: cloud shadows, rain, snow, sunshine, storm (0 to 1)
// (Beta 3.14) how a route is drawn: its line, its width (1 thin … 3 bold), an arrow at its end, rounded bends, and how
// much of it the party has walked (0 … 1: that part is drawn solid)
const ROUTE_LOOKS = ['dash', 'dots', 'solid'];
function routeLook(m, p) {
  if ('look' in p && ROUTE_LOOKS.includes(p.look)) m.look = p.look;
  if ('width' in p) m.width = Math.min(3, Math.max(1, Math.round(num(p.width, 2))));
  if ('arrow' in p) m.arrow = !!p.arrow;
  if ('round' in p) m.round = !!p.round;
  if ('walked' in p) m.walked = Math.round(Math.min(1, Math.max(0, num(p.walked, 0))) * 1000) / 1000;
  // Second Builder (second-cartographer-polish): where along it its name plate stands (0 … 1 of its length); null: the
  // TV finds a spot by itself, near the middle, where the plate covers no place
  if ('labelAt' in p) m.labelAt = p.labelAt == null || !Number.isFinite(Number(p.labelAt)) ? null : Math.round(Math.min(0.98, Math.max(0.02, Number(p.labelAt))) * 1000) / 1000;
}
// the middle of a route, measured along it: where its label stands
function routeMid(pts) {
  let len = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) len += Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
  let left = len / 2;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const d = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
    if (d > 0 && left <= d) return { x: r3(pts[i] + ((pts[i + 2] - pts[i]) * left) / d), y: r3(pts[i + 1] + ((pts[i + 3] - pts[i + 1]) * left) / d) };
    left -= d;
  }
  return { x: pts[pts.length - 2], y: pts[pts.length - 1] };
}
const ATLAS_WEATHER = ['sun']; // (Beta 3.13: sunshine only; the rest is the map's own weather, as on a battlemap)
const part = (v, d) => (Number.isFinite(Number(v)) ? Math.round(Math.min(1, Math.max(0, Number(v))) * 100) / 100 : d);
function atlasMapSet(map, p) {
  const a = { mist: 'cloud', reach: 0.5, rim: 0.3, weather: {}, ...(map.atlas || {}) };
  if ('mist' in p) a.mist = p.mist === 'dark' ? 'dark' : 'cloud';
  if ('reach' in p) a.reach = part(p.reach, a.reach);
  if ('rim' in p) a.rim = part(p.rim, a.rim);
  a.weather = Object.fromEntries(Object.entries(a.weather || {}).filter(([k]) => ATLAS_WEATHER.includes(k))); // (what Beta 3.12 kept there besides is gone)
  if (p.weather && typeof p.weather === 'object') { for (const k of ATLAS_WEATHER) if (k in p.weather) { const v = part(p.weather[k], 0); if (v > 0) a.weather[k] = v; else delete a.weather[k]; } }
  map.atlas = a;
}
// what one grid cell stands for (Beta 3.11): { n, name } as in "1 day of travel", "6 miles"; null: 5 ft, as on a battlemap
function gridUnit(u) {
  if (!u || typeof u !== 'object') return null;
  const n = Number(u.n); const name = short(u.name, 30);
  return name && Number.isFinite(n) && n > 0 ? { n: Math.round(Math.min(100000, n) * 100) / 100, name } : null;
}
const r4g = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const pick = (src, keys) => Object.fromEntries(keys.filter((k) => k in src).map((k) => [k, src[k]]));
const num = (v, d) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

function fixStretch(l) {
  fixHue(l);
  fixMotion(l);
  if (!('stretch' in l)) return;
  const k = Number(l.stretch);
  if (l.role !== 'asset' || l.tree || !Number.isFinite(k) || Math.abs(k - 1) < 0.005) delete l.stretch; // (a living tree keeps its shape)
  else l.stretch = Math.round(Math.min(STRETCH[1], Math.max(STRETCH[0], k)) * 1000) / 1000;
}
// (review 14 Dec 2026, point 17) an asset's idle motion: only 'bob' so far (none: no field), and its Strength
// motionK from 0.1 to 1 (0.5 when not set). A living tree has none: it is drawn another way and moves in the wind
function fixMotion(l) {
  if (!('motion' in l) && !('motionK' in l)) return;
  if (l.motion !== 'bob' || l.role !== 'asset' || l.tree) { delete l.motion; delete l.motionK; return; }
  const k = Number(l.motionK);
  if (!('motionK' in l) || !Number.isFinite(k) || Math.abs(k - 0.5) < 0.001) delete l.motionK;
  else l.motionK = Math.round(Math.min(1, Math.max(0.1, k)) * 100) / 100;
}
// Beta 3.10: an asset's colours turned round the colour wheel, in whole degrees from -179 to 180 (a red banner made
// blue, autumn leaves from green ones). Only kept when it is turned at all.
function fixHue(l) {
  if (!('hue' in l)) return;
  const d = Math.round(Number(l.hue));
  const v = Number.isFinite(d) ? ((((d + 180) % 360) + 360) % 360) - 180 : 0;
  if (l.role !== 'asset' || !Number.isFinite(d) || v === 0) delete l.hue;
  else l.hue = v === -180 ? 180 : v;
}
// (Glinn, 14 Dec 2026: "One size bigger") the D&D condition Enlarged makes a token one named size bigger while it is
// on: Tiny, Small / Medium, Large, Huge, Gargantuan (at the top it stays). l.big remembers the size and the place from
// before, so taking it off gives them back; a size set by hand meanwhile stands, and off then steps one size down from it
const BIG_STEPS = [0.5, 1, 2, 3, 4];
const isBig = (cond) => (cond || []).some((c) => FXDATA.condParts(c).name === 'Enlarged');
// (Glinn, 14 Dec 2026: "I want to make sure that that is not happening") growing or shrinking shifts the token's middle
// by half a square, and its sight starts at its middle: the new place is never past a wall or a closed door. Of the
// four fits round the old middle (down and right first) it takes the one whose middle crosses nothing and whose body
// reaches across the fewest walls; with a wall on every side the token keeps its middle and only changes size
const hexOn = (g, x, y) => [1, 2].map((n) => Geom.snap(g, x, y, n)).find((q) => Math.abs(q.x - x) < 2e-3 && Math.abs(q.y - y) < 2e-3) || null; // (4.1: on a hex's middle or a corner, whatever its size: tokens placed before stand on middles)
function bigSnap(map, l, n) {
  const g = map.grid; const q0 = Geom.snap(g, l.x, l.y, n);
  const lists = [Vision.movers(map), Vision.blockers(map)];
  const a = Geom.toLocal(g, l.x, l.y); const b = Geom.toLocal(g, q0.x, q0.y);
  const du = Math.abs(b.u - a.u); const dv = Math.abs(b.v - a.v); // (which of the four equal fits the snap names hangs on rounding: down and right is the rule)
  if (du < 1e-6 && dv < 1e-6) return q0;
  if (!lists[0].length && !lists[1].length) return Geom.isHex(g) ? q0 : Geom.fromLocal(g, a.u + du, a.v + dv);
  const slack = 0.04 * g.size;
  const hits = (px, py) => {
    const rx = px - l.x; const ry = py - l.y;
    for (const s of lists) for (let i = 0; i < s.length; i += 4) {
      const sx = s[i + 2] - s[i]; const sy = s[i + 3] - s[i + 1];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue; // (along a wall is not through it)
      const qx = s[i] - l.x; const qy = s[i + 1] - l.y;
      const t = (qx * sy - qy * sx) / den; const u = (qx * ry - qy * rx) / den;
      // (a place on a wall's line, or a hair short of it, counts as past it: wall ends are rounded, a middle is not)
      const et = slack / (Math.hypot(rx, ry) || 1); const eu = Math.min(0.25, slack / (Math.hypot(sx, sy) || 1)); // (capped: a very short wall is not a long line)
      if (t > -1e-9 && t < 1 + et && u > -eu && u < 1 + eu) return true;
    }
    return false;
  };
  if (Geom.isHex(g)) { // (4.1: from a hex's middle to one of its six corners, or from a corner to one of its three hexes)
    let to = null;
    for (const c of Geom.hexSpots(g, l.x, l.y, n)) {
      if (hits(c.x, c.y)) continue;
      const over = Geom.hexesOf(g, c.x, c.y, n).filter((q) => { const m = Geom.hexCenter(g, q.q, q.r); return hits(m.x, m.y); }).length;
      if (!to || over < to.over) to = { x: c.x, y: c.y, over };
      if (!over) break;
    }
    return to ? { x: to.x, y: to.y } : { x: l.x, y: l.y };
  }
  const half = Math.max(0, n * g.size / 2 - 0.35 * g.size);
  let best = null;
  for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const cu = a.u + su * du; const cv = a.v + sv * dv;
    const c = Geom.fromLocal(g, cu, cv);
    if (hits(c.x, c.y)) continue;
    let over = 0;
    for (const [ku, kv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const k = Geom.fromLocal(g, cu + ku * half, cv + kv * half); if (hits(k.x, k.y)) over++; }
    if (!best || over < best.over) best = { x: c.x, y: c.y, over };
    if (!over) break;
  }
  return best ? { x: best.x, y: best.y } : { x: l.x, y: l.y };
}
function bigStep(l, wasBig, map, hand) {
  if (l.role !== 'token') return;
  const now = isBig(l.cond);
  if (hand && wasBig && now) delete l.big; // (the GM's own size while Enlarged: it stands)
  if (now === wasBig) return;
  const g = map && map.grid;
  const snapped = (x, y, n) => { if (!g || !(g.size > 0)) return null; if (Geom.isHex(g)) return hexOn(g, x, y); const q = Geom.snap(g, x, y, n); return Math.abs(q.x - x) < 1e-3 && Math.abs(q.y - y) < 1e-3 ? q : null; };
  const s0 = Number(l.size) || 1;
  if (now) { // on: one size up; a token that stood on its square snaps as the bigger size (the nearest fit: down and right by half a square from 1 x 1 to 2 x 2)
    const s1 = BIG_STEPS.find((k) => k > s0 + 1e-6) ?? s0;
    l.big = { size: s0, x: l.x, y: l.y };
    l.size = s1;
    if (s1 !== s0 && snapped(l.x, l.y, s0)) { const q = bigSnap(map, l, s1); l.x = r3(q.x); l.y = r3(q.y); }
    l.big.gx = l.x; l.big.gy = l.y;
    return;
  }
  // off: the size from before, and its place when the token has not moved since; a hand-set size steps one down
  const b = l.big; delete l.big;
  if (b && Number(b.size) > 0) {
    const still = Math.abs(l.x - b.gx) < 1e-3 && Math.abs(l.y - b.gy) < 1e-3;
    const wasOn = snapped(l.x, l.y, s0);
    l.size = Number(b.size);
    if (still && Number.isFinite(b.x) && Number.isFinite(b.y)) { l.x = b.x; l.y = b.y; } else if (wasOn) { const q = bigSnap(map, l, l.size); l.x = r3(q.x); l.y = r3(q.y); }
    return;
  }
  const s1 = [...BIG_STEPS].reverse().find((k) => k < s0 - 1e-6) ?? s0;
  const wasOn = snapped(l.x, l.y, s0);
  l.size = s1;
  if (wasOn) { const q = bigSnap(map, l, s1); l.x = r3(q.x); l.y = r3(q.y); }
}
function updateLayer(l, p, map) {
  const wasBig = l.role === 'token' && isBig(l.cond);
  const q = pick(p, LAYER_KEYS);
  for (const k of ['x', 'y']) if (k in q && !Number.isFinite(q[k])) delete q[k]; // (PH1: a place that is no number is no place: the thing stays where it is)
  const ox = l.x; const oy = l.y;
  Object.assign(l, q);
  // (bug hunt MP2, 30 Nov 2026; Glinn: a token standing exactly on a wall sees the side it came from. Where it stood
  // before this move is kept for that: vision.js, eyes)
  if (l.role === 'token' && Number.isFinite(ox) && Number.isFinite(oy) && (Math.abs(l.x - ox) > 1e-6 || Math.abs(l.y - oy) > 1e-6)) { l.px = r3(ox); l.py = r3(oy); }
  if ('tag' in p && !TAGS.includes(l.tag)) l.tag = 'off';
  if ('player' in p) { if (p.player === false) l.player = false; else if (p.player) l.player = String(p.player).slice(0, 40); else delete l.player; } // (Prototype 17: a player token by the DM's word)
  // (17 Dec 2026, travel maps) a travel asset's own look: over the effects (still under the grid), how it moves and
  // whether only while the map moves, its wake or dust
  if (l.role === 'asset') {
    if ('saturation' in p) l.saturation = Math.min(1, Math.max(-1, Number(p.saturation) || 0));
    if ('contrast' in p) l.contrast = Math.min(1, Math.max(-1, Number(p.contrast) || 0));
    if ('tlayer' in p) { if (p.tlayer === 'over') l.tlayer = 'over'; else delete l.tlayer; }
    if ('tmo' in p) { if (Travel.MOTIONS.includes(p.tmo)) l.tmo = p.tmo; else delete l.tmo; }
    if ('tmoAll' in p) { if (p.tmoAll) l.tmoAll = true; else delete l.tmoAll; }
    if ('tsh' in p) { const v = Number(p.tsh); if (Number.isFinite(v) && Math.abs(v - 0.5) > 0.001) l.tsh = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100; else delete l.tsh; } // (in the air: how deep below its shadow lies)
    if ('tfrom' in p) { const v = Number(p.tfrom); if (Number.isFinite(v) && Math.abs(v + 0.6) > 0.001) l.tfrom = Math.round(Math.min(1, Math.max(-1, v)) * 100) / 100; else delete l.tfrom; } // (where its trail comes from: -1 the back, 1 the front)
    if ('ttrail' in p) { if (Travel.TRAILS.includes(p.ttrail)) l.ttrail = p.ttrail; else delete l.ttrail; }
    for (const [k, lo, hi, def] of [['wsz', 0.5, 1.6, 1], ['wfo', 0, 2, 1], ['wwd', 0, 2, 1], ['wox', -0.5, 0.5, 0], ['woy', -0.5, 0.5, 0]]) if (k in p) { const v = Number(p[k]); if (Number.isFinite(v) && Math.abs(v - def) > 0.001) l[k] = Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100; else delete l[k]; } // (17 Dec 2026, Glinn's wake mock-up: the wake's Size, Foam, Width, X and Y)
    for (const k of ['wbr', 'wwv', 'wct']) if (k in p) { const v = Number(p[k]); if (Number.isFinite(v) && Math.abs(v - 1) > 0.001) l[k] = Math.round(Math.min(2, Math.max(0, v)) * 100) / 100; else delete l[k]; } // (its wake's Brightness, Waves, Contrast: 1 as made)
    if ('glow' in p) { const g = Travel.glow(p.glow); if (g) l.glow = g; else delete l.glow; } // (18 Dec 2026: its magic glow)
    if ('tmoOff' in p) { if (p.tmoOff) l.tmoOff = true; else delete l.tmoOff; } // (17 Dec 2026, Glinn: ‖ on its tile pauses its motion)
    if ('tamp' in p) { const v = Number(p.tamp); if (Number.isFinite(v) && Math.abs(v - 1) > 0.001) l.tamp = Math.round(Math.min(2, Math.max(0, v)) * 100) / 100; else delete l.tamp; } // (Strength of its motion, 1: as made)
    if ('wake' in p) { const w = p.wake === null ? NaN : Number(p.wake); if (Number.isFinite(w) && w >= 0) l.wake = Math.round(Math.min(1, w) * 100) / 100; else delete l.wake; } // (D7, Glinn 17 Dec: none set is the default, 0.5; 0 is none)
  }
  if ('name' in p) l.name = String(l.name ?? '').trim().slice(0, 60) || 'Token';
  if ('cond' in p) { const c = [...new Set((Array.isArray(p.cond) ? p.cond : []).map((x) => String(x).trim().slice(0, 24)).filter(Boolean))].slice(0, 12); if (c.length) l.cond = c; else delete l.cond; } // D3: a token's conditions (Poisoned, Prone …)
  if ('cond' in p || 'size' in p) bigStep(l, wasBig, map, 'size' in p); // (Enlarged: one size bigger while it is on)
  // Beta 3.68 (Glinn, the token sheet): a token's own HP { cur, max } and AC (a monster's; a player's are on the character card)
  if ('hp' in p) {
    const n = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.round(Math.min(9999, Math.max(-999, Number(v)))));
    const max = p.hp ? n(p.hp.max) : null; const cur = p.hp ? n(p.hp.cur) : null;
    if (max == null && cur == null) delete l.hp; else l.hp = { cur: cur ?? max, max };
  }
  if ('ac' in p) { const k = Number(p.ac); if (p.ac == null || p.ac === '' || !Number.isFinite(k)) delete l.ac; else l.ac = Math.round(Math.min(40, Math.max(0, k))); }
  if ('pic' in p) { const k = Number(p.pic); if (p.pic == null || !Number.isFinite(k) || Math.abs(k - 1) < 0.001) delete l.pic; else l.pic = Math.round(Math.min(2, Math.max(0.5, k)) * 100) / 100; }
  if ('front' in p) { if (p.front) l.front = true; else delete l.front; } // (Prototype 18: an asset in front of the effects)
  if ('noFight' in p) { if (p.noFight && l.role === 'token') l.noFight = true; else delete l.noFight; } // (YI16: a token that never joins the turn order by itself)
  // (11 Dec 2026, Glinn: a player token's fight picture) a look set by hand: 'fight' or 'normal'; none: the fight decides
  // (main.js tokLooks). Start fight and The fight is over clear it on the fight's map
  if ('look' in p) { if (l.role === 'token' && (p.look === 'fight' || p.look === 'normal')) l.look = p.look; else delete l.look; }
  if ('over' in p) { if (p.over) { l.over = true; delete l.front; } else delete l.over; } // (Prototype 23: above the tokens: tree tops, roofs)
  if (p.front) delete l.over;
  // (17 Dec 2026, Glinn: "the token and where I'm putting it is not at the same point") on a travelling map a token or
  // asset moved by hand lies where it was put on the table now: on the ground from here (a new anchor), or on its boat
  if (map && Travel.active(map.travel) && (l.role === 'token' || l.role === 'asset') && (('x' in q && q.x !== ox) || ('y' in q && q.y !== oy))) travelMoved(map, l);
  if (l.role === 'asset') { l.w = Math.max(0.05, Number(l.w) || 1); l.dark = Math.min(1, Math.max(-1, Number(l.dark) || 0)); }
  // Beta 3.10: an asset's shape: how tall it is drawn against its own picture (1: as the picture is; below: flat, above:
  // long). Its width stays "w", so Bigger and Smaller keep the shape. Only kept when it differs from the picture's own.
  fixStretch(l);
}
// Copies of the same NPC get numbers: Goblin 1, Goblin 2 ... (one renamed on its own, "named", stays out of it)
function numberToken(map, layer) {
  const same = map.layers.filter((l) => l.role === 'token' && l !== layer && l.path === layer.path && !l.named);
  if (!same.length) return;
  let max = Math.max(0, ...same.map((l) => l.n || 0));
  for (const l of same) if (!l.n) l.n = ++max;
  layer.n = max + 1;
}
// (review 14 Dec 2026, point 2) when only one of a kind is left on the map (the others removed, or renamed out of the
// group), its number goes: a lone Goblin 3 is just Goblin. Two that are left keep theirs; a new one makes them 1 and 2
function loneNumbers(map, paths) {
  for (const path of new Set(paths)) {
    const same = map.layers.filter((l) => l.role === 'token' && l.path === path && !l.named);
    if (same.length === 1 && !same[0].plain) delete same[0].n; // (a plain token's number is on its picture)
  }
}
const tokPaths = (ls) => ls.filter((l) => l && l.role === 'token').map((l) => l.path);

// ---------- turning the map ----------
// The picture turns to p.to degrees (any angle). mode 'all': around p.pivot (the middle of the table), with everything
// on the map: grid, fog, walls, tokens, assets, spells, effects, drawings, marks, areas. mode 'picture': around its own
// centre (p.center), with only what came in its file (walls, doors, lights, the grid). The window sends the picture's
// centre because only it knows the picture's size.
// (Glinn 25 Dec 2026) a drawn map turns by quarters only (p.by: 90, 180 or 270 more; or p.to a quarter away), always
// everything together, its drawing too (turnOs): any other angle is refused.
const normDeg = (a) => { let x = ((Number(a) || 0) % 360 + 360) % 360; if (x > 180) x -= 360; return Math.round(x * 1000) / 1000; };
function turnMap(map, p) {
  const bg = map.bg || (map.os && map.os.items.length ? {} : null); // (a drawing whose picture is still to come turns too)
  if (!bg) return { changed: null };
  const os = map.os || null;
  const to = normDeg(p.by != null ? (bg.rotation || 0) + Number(p.by) : p.to);
  const d = normDeg(to - (bg.rotation || 0));
  if (Math.abs(d) < 1e-4) return { changed: null };
  if (os && Math.abs(d / 90 - Math.round(d / 90)) > 1e-6) return { changed: null };
  const all = !!os || p.mode !== 'picture';
  const c = os && bg.nw && bg.scale > 0 ? { x: (bg.x || 0) + (bg.nw * bg.scale) / 2, y: (bg.y || 0) + (bg.nh * bg.scale) / 2 } // (a drawn map's picture says itself where it lies)
    : p.center && Number.isFinite(p.center.x) && Number.isFinite(p.center.y) ? p.center : null;
  let piv = all && p.pivot && Number.isFinite(p.pivot.x) && Number.isFinite(p.pivot.y) ? p.pivot : c;
  if (os) piv = piv ? { x: r3(piv.x), y: r3(piv.y) } : { x: 0, y: 0 }; // (the drawing's points have three places: turned about such a point nothing is rounded, and four quarters give it back exactly)
  bg.rotation = to;
  if (!piv) return { changed: 'all', label: 'Map turned' };
  const quarter = os ? ((Math.round(d / 90) % 4) + 4) % 4 : 0;
  const a = (d * Math.PI) / 180; const cos = os ? [1, 0, -1, 0][quarter] : Math.cos(a); const sin = os ? [0, 1, 0, -1][quarter] : Math.sin(a);
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const R = (x, y) => [r4(piv.x + (x - piv.x) * cos - (y - piv.y) * sin), r4(piv.y + (x - piv.x) * sin + (y - piv.y) * cos)];
  const pt = (o) => { if (o && Number.isFinite(o.x) && Number.isFinite(o.y)) [o.x, o.y] = R(o.x, o.y); };
  const flat = (arr) => { if (!Array.isArray(arr)) return; for (let i = 0; i + 1 < arr.length; i += 2) [arr[i], arr[i + 1]] = R(arr[i], arr[i + 1]); };
  const turnAngle = (v) => normDeg((v || 0) + d);
  // the frames follow (snapshots saved before the turn are placed with them)
  const turnFrame = (F) => { const f = { ...FRAME0, ...F }; const [tx, ty] = R(f.tx, f.ty); return { a: turnAngle(f.a), tx, ty }; };
  map.pframe = turnFrame(map.pframe);
  if (all) map.frame = turnFrame(map.frame);
  // the picture: its centre goes round the pivot
  if (c && piv !== c) { const [cx, cy] = R(c.x, c.y); bg.x = r4((bg.x || 0) + cx - c.x); bg.y = r4((bg.y || 0) + cy - c.y); }
  if (os) {
    turnOs(os, quarter, [r3(piv.x - piv.x * cos + piv.y * sin), r3(piv.y - piv.x * sin - piv.y * cos)]);
    if (map.ground && map.ground.kind === 'tile') pt(map.ground); // (the tile round the drawing starts on the grid: it stays on its lines)
  }
  // what belongs to the picture always turns with it
  for (const w of map.walls) if (all || w.file) { [w.x1, w.y1] = R(w.x1, w.y1); [w.x2, w.y2] = R(w.x2, w.y2); }
  for (const f of map.fx) if ((all || f.imported) && !f.attachTo) { pt(f); if (f.angle != null) f.angle = turnAngle(f.angle); if (f.holder) f.rotation = turnAngle(f.rotation); } // (Beta 2: a light shaft keeps facing the room; audit 25 Dec 2026: a wall torch too, it hung across its wall)
  if (all || map.grid.file) { [map.grid.ox, map.grid.oy] = R(map.grid.ox || 0, map.grid.oy || 0); 
    // (a drawn map's squares are the same ones after a quarter turn; its hex rows are hex columns then, and back)
    if (!os) map.grid.angle = turnAngle(map.grid.angle); else if (Geom.isHex(map.grid) && quarter % 2) map.grid.type = map.grid.type === 'hex-flat' ? 'hex-pointy' : 'hex-flat'; }
  if (all) {
    for (const l of map.layers) {
      if (l.role === 'overlay' || !Number.isFinite(l.x)) continue; // films over the map stay as they are
      pt(l); if (l.big && Number.isFinite(l.big.gx)) { pt(l.big); [l.big.gx, l.big.gy] = R(l.big.gx, l.big.gy); } // (audit 25 Dec 2026: an Enlarged token's own place too)
      if (l.role === 'asset') l.rotation = turnAngle(l.rotation); // tokens stay upright, furniture turns with the room
    }
    for (const f of map.fx) if (f.kind === 'region') { for (const st of f.strokes || []) { flat(st.pts); flat(st.line); } if (f.sign) flat(f.sign.q); } // (a sign of letters: its corners too)
    for (const sp of map.spells) { if (!sp.attachTo) pt(sp); sp.angle = turnAngle(sp.angle); }
    map.fog.ops = structuredClone(map.fog.ops); // (audit 25 Dec 2026: the undo steps share these)
    for (const op of map.fog.ops) {
      if (op.shape === 'mask') { // a folded fog turns round its centre
        const [cx, cy] = R(op.x + op.w / 2, op.y + op.h / 2);
        op.x = r4(cx - op.w / 2); op.y = r4(cy - op.h / 2); op.rot = turnAngle(op.rot);
        continue;
      }
      if (op.shape === 'rect') { // a rectangle becomes a turned outline
        const ring = [op.x, op.y, op.x + op.w, op.y, op.x + op.w, op.y + op.h, op.x, op.y + op.h];
        flat(ring);
        op.shape = 'poly'; op.rings = [ring]; delete op.x; delete op.y; delete op.w; delete op.h;
        continue;
      }
      pt(op); if (op.anim) pt(op.anim);
      for (const r of op.rings || []) flat(r);
      for (const r of op.polys || []) flat(r);
      flat(op.pts);
      for (const r of op.lit || []) flat(r);
    }
    for (const op of (map.grid.paint && map.grid.paint.ops) || []) { flat(op.pts); for (const r of op.rings || []) flat(r); } // (11 Dec 2026: the grid painted on and off)
    for (const s of map.light.seen || []) pt(s);
    for (const dr of map.draw) { flat(dr.pts); pt(dr); }
    for (const m of map.marks) { pt(m); flat(m.pts); } // (Beta 3.11: a route turns with all its points)
    for (const ar of map.areas || []) for (const r of ar.rings || []) flat(r);
    // (bug hunt SV7, 30 Nov 2026: the triggers too. Their marks stayed where they were, and a "reveal" step uncovered the wrong part of the map)
    for (const tr of map.triggers || []) { pt(tr.at); for (const s of tr.steps || []) { if (s.kind === 'reveal') for (const r of s.rings || []) flat(r); if (s.kind === 'moment' && s.at && typeof s.at === 'object') pt(s.at); } }
  }
  return { changed: 'all', fog: true, label: all ? 'Map turned' : 'Picture turned' };
}

// ---------- snapshots (2.1): the map's scenery ----------
// In a snapshot: the picture, assets, films, map sounds, effects and lights, the weather, the light.
// Not in it: tokens (and their lights), the party's light, fog, walls and doors, spell areas, drawings, marks.
// Those are the players' doing or the map's setup, so a snapshot never takes them back. The grid and where the map
// lies on the TV are kept with it (2.3) but only come back with another picture.
const WX_SNAP = ['type', ...WEATHER_KEYS];
const tokenIds = (map) => new Set(map.layers.filter((l) => l.role === 'token').map((l) => l.id));
const sceneryFx = (f, tok) => f.preset !== 'party' && !(f.attachTo && tok.has(f.attachTo));
// (Speed 5, WE5) sceneLook: the same, but sharing the map's own layers and effects: only to be read, never kept
function sceneLook(map) {
  const tok = tokenIds(map);
  return {
    bg: map.bg ? pick(map.bg, ['path', 'rel', 'name', 'kind', 'volume', 'rate', 'x', 'y', 'scale', 'span', 'rotation', 'nw', 'nh']) : null,
    // 2.3: the grid and where the map lies on the TV come back when the snapshot brings another picture
    grid: { ...map.grid }, view: { x: map.view.x, y: map.view.y, zoom: map.view.zoom },
    layers: map.layers.filter((l) => l.role !== 'token'),
    fx: map.fx.filter((f) => sceneryFx(f, tok)),
    weather: { name: map.weather.name, layers: map.weather.layers.filter((l) => !l.dying).map((l) => pick(l, WX_SNAP)) },
    light: { darkness: map.light.darkness, tint: map.light.tint, mood: map.light.mood || null },
    frame: { ...FRAME0, ...map.frame }, pframe: { ...FRAME0, ...map.pframe },
    look: map.look || null, // 4.5: the map's colours (Build → Map)
  };
}
const sceneOf = (map) => structuredClone(sceneLook(map));
// from where things lay when the snapshot was saved to where they lie now (the map may have been turned since)
function frameShift(f1, f2) {
  const A = { ...FRAME0, ...f1 }; const B = { ...FRAME0, ...f2 };
  const d = normDeg(B.a - A.a);
  if (Math.abs(d) < 1e-6 && Math.abs(A.tx - B.tx) < 1e-6 && Math.abs(A.ty - B.ty) < 1e-6) return null;
  const a1 = (-A.a * Math.PI) / 180; const a2 = (B.a * Math.PI) / 180;
  const r4 = (v) => Math.round(v * 10000) / 10000;
  return {
    d,
    pt: (x, y) => {
      const ux = x - A.tx; const uy = y - A.ty;
      const ox = ux * Math.cos(a1) - uy * Math.sin(a1); const oy = ux * Math.sin(a1) + uy * Math.cos(a1);
      return [r4(ox * Math.cos(a2) - oy * Math.sin(a2) + B.tx), r4(ox * Math.sin(a2) + oy * Math.cos(a2) + B.ty)];
    },
  };
}
// a snapshot's scenery placed on the map as it lies now
function placeScene(D, map) {
  const out = structuredClone(D);
  const T = frameShift(D.frame, map.frame); const TP = frameShift(D.pframe || D.frame, map.pframe);
  const mv = (o, t) => { if (t && o && Number.isFinite(o.x) && Number.isFinite(o.y)) [o.x, o.y] = t.pt(o.x, o.y); };
  const flat = (arr, t) => { if (!t || !Array.isArray(arr)) return; for (let i = 0; i + 1 < arr.length; i += 2) [arr[i], arr[i + 1]] = t.pt(arr[i], arr[i + 1]); };
  for (const l of out.layers || []) {
    if (l.role === 'overlay' || !Number.isFinite(l.x)) continue; // films over the map stay as they are
    mv(l, T);
    if (l.role === 'asset' && T) l.rotation = normDeg((l.rotation || 0) + T.d);
  }
  for (const f of out.fx || []) {
    if (!f.attachTo) mv(f, f.imported ? TP : T);
    const TT = f.imported ? TP : T;
    if (f.angle != null && TT && !f.attachTo) f.angle = normDeg(f.angle + TT.d);
    if (f.holder && TT && !f.attachTo) f.rotation = normDeg((f.rotation || 0) + TT.d); // (audit 25 Dec 2026: as turnMap)
    if (f.kind === 'region') { for (const st of f.strokes || []) { flat(st.pts, T); flat(st.line, T); } if (f.sign) flat(f.sign.q, T); }
  }
  // the picture (its centre goes along, it turns by the same angle) and its grid follow every turn of the picture
  const b = out.bg;
  if (b && TP) {
    const w = b.span || (b.nw && b.scale != null ? b.nw * b.scale : null);
    const hh = b.span && b.nw ? (b.span * b.nh) / b.nw : b.nh && b.scale != null ? b.nh * b.scale : null;
    if (w && hh) { const [cx, cy] = TP.pt((b.x || 0) + w / 2, (b.y || 0) + hh / 2); b.x = Math.round((cx - w / 2) * 10000) / 10000; b.y = Math.round((cy - hh / 2) * 10000) / 10000; }
    b.rotation = normDeg((b.rotation || 0) + TP.d);
  }
  const TG = out.grid && out.grid.file ? TP : T;
  if (out.grid && TG) { [out.grid.ox, out.grid.oy] = TG.pt(out.grid.ox || 0, out.grid.oy || 0); out.grid.angle = normDeg((out.grid.angle || 0) + TG.d); }
  return out;
}
// a short fingerprint of the scenery (does the map still look like its snapshot?)
function sceneSig(D) {
  const r = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v ?? null);
  return JSON.stringify([D.bg ? D.bg.path : null,
    (D.layers || []).map((l) => [l.id, l.path, r(l.x), r(l.y), r(l.w), r(l.rotation), !!l.hidden, r(l.opacity), !!l.muted, r(l.volume)]),
    (D.fx || []).map((f) => [f.id, f.preset, r(f.x), r(f.y), r(f.r), !!f.hidden, r(f.intensity), f.color || null, (f.strokes || []).length]),
    D.weather ? D.weather.layers.map((l) => [l.type, r(l.amount), !!l.hidden]) : [], D.light ? [r(D.light.darkness), D.light.tint] : null,
    'look' in D ? JSON.stringify(D.look || null) : '-']);
}
// Speed 5 (WE5): asked after every change of a map that stands at a snapshot. It copied the whole scenery twice
// (every asset, every painted area with all its points) only to read a few numbers of each: now it reads them where
// they are, and the snapshot is only copied when the map was turned or moved since (then its things must be placed).
const sceneStats = { asked: 0, placed: 0 }; // (for the self-test)
const sceneMatches = (map, D) => {
  if (D && D.keep) return true; // (Floors: a placeholder of a stack's snapshot)
  sceneStats.asked++;
  const cur = sceneLook(map); if (!('look' in D)) delete cur.look; // (a snapshot from before 4.5 has no colours)
  if (map.os) cur.bg = D.bg; // (audit 25 Dec 2026: a drawn map's picture is not the snapshot's, see scene.apply: it counted as changed for good once something was drawn)
  const moved = frameShift(D.frame, map.frame) || frameShift(D.pframe || D.frame, map.pframe);
  if (moved) sceneStats.placed++;
  return sceneSig(cur) === sceneSig(moved ? placeScene(D, map) : D);
};

// media(path) is injected by the caller: turns a file path into {path, rel, name, url}
// Beta 3.49 made a light of the app two things: a picture (an asset with .fixture) and its flame (an effect with
// .fixture). Beta 3.54 (Glinn: a flame removed left its holder behind, which could not be removed) makes a light one
// thing: an effect that draws its holder itself (.holder: which light of the app; .rotation; .hs: the holder's size if
// it was made bigger; .wall: the wall it hangs on). Old maps are folded together when they open (and after anything that
// could bring the two pieces back, an undo step or a snapshot from before 3.54): the picture goes, its flame becomes the
// light; a picture whose flame was removed becomes a light that is put out. lit: false is put out (it used to be hidden),
// hidden is now only "not on the TV" (the picture's eye).
const fixtureReach = (v) => Math.min(120, Math.max(5, Math.round((Number(v) || 20) / 5) * 5)); // (bright light in feet, in steps of 5)
function lightFxOf(d, x, y, g) { return { id: newId('x'), kind: 'emitter', preset: d.fx.preset, x, y, r: r3(d.fx.r * g), color: d.fx.color || null, intensity: 1, hidden: false, attachTo: null, density: 1, speed: 1, bright: d.fx.bright, dim: d.fx.dim, flicker: true, holder: d.id, rotation: 0 }; }
function foldFixtures(map) {
  if (!Array.isArray(map.layers) || !Array.isArray(map.fx)) return;
  if (!map.layers.some((l) => l.fixture) && !map.fx.some((f) => f.fixture)) return;
  const g = (map.grid && map.grid.size) || 1;
  const used = new Set();
  for (const l of map.layers) {
    if (!l.fixture) continue;
    const d = lightOf(String(l.fixture.kind || ''));
    if (!d) { delete l.fixture; continue; } // (a light this app no longer knows: its picture stays as an asset)
    let f = map.fx.find((x) => x.id === l.fixture.fx);
    if (f && used.has(f.id)) f = { ...structuredClone(f), id: newId('x') }; // (a copied picture had a flame of its own)
    const lit = !!f && (f.holder ? f.lit !== false : !f.hidden); // (a flame hidden was a light put out)
    if (!f) f = lightFxOf(d, l.x, l.y, g);
    else if (!map.fx.includes(f)) map.fx.push(f);
    used.add(f.id);
    delete f.fixture;
    Object.assign(f, { kind: 'emitter', holder: d.id, x: l.x, y: l.y, rotation: normDeg(Number(l.rotation) || 0), hidden: !!l.hidden });
    if (lit) delete f.lit; else f.lit = false;
    const hs = l.w > 0 ? l.w / (d.w * g) : 1;
    if (Math.abs(hs - 1) > 0.02) f.hs = r3(hs);
    if (!map.fx.includes(f)) map.fx.push(f);
  }
  map.layers = map.layers.filter((l) => !l.fixture);
  map.fx = map.fx.filter((f) => !f.fixture || used.has(f.id)); // (a flame whose picture was gone)
  for (const f of map.fx) delete f.fixture;
}
// a light's name (its holder's, its flame's, its preset's) and the colour it comes in
function lightName(f) {
  if (f.holder) { const d = lightOf(f.holder); if (d) return d.label; }
  const d = (f.kind === 'light' ? FXDATA.LIGHTS : FXDATA.EMITTERS).find((x) => x.id === f.preset);
  return d ? d.label : 'Light';
}
function ownLightColor(f) {
  if (f.holder) { const d = lightOf(f.holder); return (d && d.fx.color) || null; }
  if (f.kind === 'light') { const d = FXDATA.LIGHTS.find((x) => x.id === f.preset); return (d && d.color) || '#ffb45a'; }
  return null;
}
// Beta 3.54: a wall light hangs on its wall. When the walls of a drawn map are made again and its wall is gone, another
// wall right there keeps it (it is hung on that one); none there: the light goes with its wall (Undo brings both back,
// the walls are no undo step of their own). A light of the app that was never hung on a wall gets the one it is at.
function wallLightsFollow(map) {
  const g = (map.grid && map.grid.size) || 1;
  const near = (f) => {
    let best = null;
    for (const w of map.walls) {
      if (w.kind === 'invisible') continue;
      const lx = w.x2 - w.x1; const ly = w.y2 - w.y1; const L2 = lx * lx + ly * ly; if (L2 < 1e-9) continue;
      const u = Math.min(1, Math.max(0, ((f.x - w.x1) * lx + (f.y - w.y1) * ly) / L2));
      const dist = Math.hypot(f.x - w.x1 - lx * u, f.y - w.y1 - ly * u);
      if (dist < g * 0.75 && (!best || dist < best.dist)) best = { dist, w };
    }
    return best && best.w;
  };
  const gone = new Set();
  for (const f of map.fx) {
    if (!f.holder) continue;
    const d = lightOf(f.holder); if (!d || d.wall == null) continue;
    if (f.wall && map.walls.some((w) => w.id === f.wall)) continue;
    const w = near(f);
    if (w) f.wall = w.id; else if (f.wall) gone.add(f.id);
  }
  if (gone.size) map.fx = map.fx.filter((f) => !gone.has(f.id));
}
// I7: a trigger's steps, cleaned: what each kind keeps (unknown kinds and fields go)
// (Glinn: the same every time) a portrait's look and a handout's place on the table, as the step keeps them (main.js withLook)
const tNum = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
function cleanLook(L) {
  if (!L || typeof L !== 'object') return null;
  const fx = L.fx && typeof L.fx === 'object' ? Object.fromEntries(Object.entries(L.fx).filter(([k]) => ['bloodOn', 'blood', 'shadeOn', 'shade', 'hidden'].includes(k))
    .map(([k, v]) => [k, typeof v === 'boolean' ? v : tNum(v, 0, 1, 0)])) : null;
  return { size: tNum(L.size, 0.3, 5, 1), x: tNum(L.x, -1, 1, 0), y: tNum(L.y, -0.8, 0.8, 0), fx: fx && Object.keys(fx).length ? fx : null, mirror: !!L.mirror };
}
const cleanLay = (L) => (L && typeof L === 'object' && Number.isFinite(Number(L.x)) ? { x: tNum(L.x, -3, 4, 0.5), y: tNum(L.y, -3, 4, 0.5), size: tNum(L.size, 0.12, 6, 0.7), rot: tNum(L.rot, 0, 360, 0) } : null);
const STEP_KINDS = {
  talk: (s) => ({ cast: (Array.isArray(s.cast) ? s.cast : []).filter((c) => c && c.path).slice(0, 5).map((c) => ({ path: String(c.path).slice(0, 1000), name: String(c.name || '').slice(0, 80), ...(c.alpha === false ? { alpha: false } : {}), ...(cleanLook(c.look) ? { look: cleanLook(c.look) } : {}) })), mode: s.mode === 'add' ? 'add' : 'replace' }),
  handout: (s) => ({ path: s.path ? String(s.path).slice(0, 1000) : null, name: String(s.name || '').slice(0, 80), to: s.to === 'phones' ? 'phones' : 'table', ...(cleanLay(s.lay) ? { lay: cleanLay(s.lay) } : {}) }),
  snap: (s) => ({ snap: s.snap ? String(s.snap).slice(0, 40) : null, name: String(s.name || '').slice(0, 80) }),
  mood: (s) => ({ mood: String(s.mood || 'day').slice(0, 20) }),
  weather: (s) => ({ name: String(s.name || 'None').slice(0, 60) }),
  moment: (s) => ({ id: s.id ? String(s.id).slice(0, 40) : null, // (YG9: where it goes off, the trigger's mark or a spot, and the pad's look when it was picked)
    ...(s.at === 'mark' ? { at: 'mark' } : s.at && Number.isFinite(Number(s.at.x)) && Number.isFinite(Number(s.at.y)) ? { at: { x: Number(s.at.x), y: Number(s.at.y) } } : {}),
    ...(s.look && typeof s.look === 'object' ? { look: Object.fromEntries([['str', tNum(s.look.str, 0.1, 3, null)], ['len', tNum(s.look.len, 0.1, 3, null)], ['vol', tNum(s.look.vol, 0, 1, null)], ['col', s.look.col ? String(s.look.col).slice(0, 20) : null]].filter(([, v]) => v != null)) } : {}) }),
  lights: (s) => ({ group: String(s.group || '').slice(0, 40), on: s.on === false ? false : s.on === 'toggle' ? 'toggle' : true }),
  room: (s) => ({ scene: s.scene ? String(s.scene).slice(0, 40) : null, name: String(s.name || '').slice(0, 80) }),
  sound: (s) => ({ path: s.path ? String(s.path).slice(0, 1000) : null, name: String(s.name || '').slice(0, 80) }),
  music: (s) => ({ on: s.on !== false }),
  spotify: (s) => ({ mood: s.mood ? String(s.mood).slice(0, 40) : null, name: String(s.name || '').slice(0, 80) }),
  doors: (s) => ({ ids: (Array.isArray(s.ids) ? s.ids : []).map(String).slice(0, 40), open: s.open !== false }),
  reveal: (s) => ({ rings: Array.isArray(s.rings) ? s.rings.slice(0, 20) : [], name: String(s.name || '').slice(0, 80) }),
  tokens: (s) => ({ ids: (Array.isArray(s.ids) ? s.ids : []).map(String).slice(0, 40), hidden: s.hidden === true }),
  fight: (s) => ({ ids: (Array.isArray(s.ids) ? s.ids : []).map(String).slice(0, 40) }),
  timer: (s) => ({ seconds: Math.min(5999, Math.max(5, Math.round(Number(s.seconds) || 60))), mode: s.mode === 'dramatic' ? 'dramatic' : 'normal', label: String(s.label || '').slice(0, 80) }), // (YG19)
  wait: (s) => ({ s: Math.min(30, Math.max(0.5, Math.round((Number(s.s) || 2) * 2) / 2)) }),
};
function cleanSteps(list) {
  return (Array.isArray(list) ? list : []).filter((s) => s && STEP_KINDS[s.kind]).slice(0, 30).map((s) => ({ kind: s.kind, ...STEP_KINDS[s.kind](s) }));
}
// ---------- travel maps (16 Dec 2026) ----------
// Tokens on the ground keep their place on the table plus `at` (travel.js); assets on the ground are scenery: they lie
// on the ground as the map picture does, at their place plus how far the party had come when there were none (pos * g)
// the tokens on the ground set down where the ground comes to rest: their place on the table stays the same
function travelBake(map) {
  const tr = map.travel; const R = Travel.rest(tr); if (!R) return;
  const g = (map.grid && map.grid.size) || 1;
  for (const l of map.layers) {
    if (l.role !== 'token' || Travel.rides(l)) continue;
    const a = Travel.atOf(l, tr); const dx = (R[0] - a[0]) * g; const dy = (R[1] - a[1]) * g;
    if (dx || dy) { l.x = r3(l.x - dx); l.y = r3(l.y - dy); }
    delete l.at;
  }
  // (17 Dec 2026) the scenery too: where it shows now, the copy of the strip nearest the table's middle
  const B = tr.base || [0, 0];
  travelScenery(map, null, -(R[0] - B[0]) * g, -(R[1] - B[1]) * g);
  travelOwnAll(map, R); // (a travel asset at its own speed: set down where it comes to rest)
  tr.base = R;
}
// scenery (one thing, or all of it: an asset on the ground, an effect on the ground) moved by dx, dy and wrapped to the
// copy of the strip nearest the table's middle, as the GM screen last saw it (travel.geo)
function travelScenery(map, one, dx, dy) {
  const G = map.travel && map.travel.geo;
  const wrap = (x, y) => (G ? [Travel.near(x, G.c[0], G.L[0]) - x, Travel.near(y, G.c[1], G.L[1]) - y] : [0, 0]);
  for (const l of one ? (one.role ? [one] : []) : map.layers) {
    if (l.role !== 'asset' || Travel.rides(l) || !Number.isFinite(l.x)) continue;
    const x = l.x + dx; const y = l.y + dy; const w = wrap(x, y);
    l.x = r3(x + w[0]); l.y = r3(y + w[1]);
  }
  for (const f of one ? (one.role ? [] : [one]) : map.fx) {
    if (!Travel.fxGround(f)) continue;
    const q = Travel.refOf(f); if (!q) continue;
    const w = wrap(q[0] + dx, q[1] + dy); const sx = dx + w[0]; const sy = dy + w[1];
    if (sx || sy) Object.assign(f, Travel.shiftFx(f, sx, sy, r3));
  }
}
// (17 Dec 2026) a travel asset with its own speed set down where it shows at p (squares), its riders with it; from
// there it goes on from p
function travelOwnBake(map, l, p) {
  const tr = map.travel; if (!tr || !p) return;
  const o = Travel.ownOff(l, tr, p); const g = (map.grid && map.grid.size) || 1;
  if (o[0] || o[1]) {
    for (const x of map.layers) {
      if (x !== l && !(x.role === 'token' && x.ride === l.id && Travel.rides(x))) continue;
      if (Number.isFinite(x.x)) { x.x = r3(x.x + o[0] * g); x.y = r3(x.y + o[1] * g); }
    }
  }
  if (l.own > 0) l.oref = [p[0], p[1]]; else delete l.oref;
}
function travelOwnAll(map, p) { for (const l of map.layers) if (l.role === 'asset' && l.goes && l.own > 0) travelOwnBake(map, l, p); }
// (Glinn 25 Dec 2026: a map on the way halts when its campaign closes) as Halt does, but at once and where it was at that
// time: nothing eases on while nobody looks. true: it was on the way
function travelHalt(map, at = Date.now()) {
  const tr = map && Travel.clean(map.travel); if (!tr || !tr.go || !Array.isArray(map.layers) || !Array.isArray(map.fx)) return false;
  map.travel = tr; travelOwnAll(map, Travel.pos(tr, at));
  map.travel = { ...Travel.set(tr, { go: false }, at), v0: [0, 0] };
  travelBake(map);
  return true;
}
// (Glinn 25 Dec 2026) a campaign that was just brought in, opened for the first time: its map goes on from where it was at that
// time (the demo's flying map flies, an adventure's ship is under way); the time in between does not count
function travelAnew(map, at, now = Date.now()) {
  if (!travelHalt(map, at)) return false;
  map.travel = Travel.set(map.travel, { go: true }, now);
  return true;
}
// (Glinn 25 Dec 2026: what is set on the Travel card stays over an Undo of something older, and nothing jumps) how far the
// travel itself, no hand, has taken each token and asset on the table, for Undo: a (map inches) up to when the party had
// come p (squares), from there on as the thing goes now; n: when its own speed or what it goes with was last set. Only in
// memory, as the undo steps are
const travelLeds = new WeakMap(); let travelN = 0;
const travelLed = (map) => { let L = travelLeds.get(map); if (!L) travelLeds.set(map, L = {}); return L; };
const goer = (l) => !!l && (l.role === 'token' || l.role === 'asset') && Number.isFinite(l.x) && Number.isFinite(l.y);
const cellOf = (m) => (m.grid && m.grid.size) || 1;
// where it shows on the table at that time, and how far the travel has taken it (m: a map or an undo step)
function travelSeen(m, l, now) { const o = Travel.tokOff(l, m.travel, m.layers, now); const g = cellOf(m); return [l.x + o[0] * g, l.y + o[1] * g]; }
function travelGone(m, led, l, now) {
  const e = led[l.id]; const a = e ? e.a : [0, 0]; const tr = m.travel; if (!tr) return a;
  const b = !Travel.rides(l) ? null : l.role === 'asset' ? l : m.layers.find((x) => x.id === l.ride);
  const k = !Travel.rides(l) ? -1 : b && b.own > 0 && tr.sq > 0 ? b.own / tr.sq - 1 : 0;
  const p = Travel.pos(tr, now); const p0 = e ? e.p : [0, 0]; const g = cellOf(m);
  return [a[0] + (p[0] - p0[0]) * k * g, a[1] + (p[1] - p0[1]) * k * g];
}
// a command of the travel, noted: whatever it changes in where a thing shows is the travel's doing (ids: the things it sets)
function travelNote(map, fn, ids = () => []) {
  const led = travelLed(map); const t0 = Date.now(); const was = new Map();
  for (const l of map.layers) if (goer(l)) was.set(l.id, [travelSeen(map, l, t0), travelGone(map, led, l, t0)]);
  const r = fn();
  const t1 = Date.now(); const p = Travel.pos(map.travel, t1); const n = ids(); travelN += 1;
  for (const l of map.layers) {
    const w = goer(l) && was.get(l.id); if (!w) continue;
    const s = travelSeen(map, l, t1); const e = led[l.id];
    led[l.id] = { a: [w[1][0] + s[0] - w[0][0], w[1][1] + s[1] - w[0][1]], p: [p[0], p[1]], n: n.includes(l.id) ? travelN : e ? e.n : 0 };
  }
  return r;
}
// (17 Dec 2026) before the first Go: where each token and asset is and where each effect on the ground lies
function travelSnap(map) {
  const L = {}; const F = {};
  for (const l of map.layers) if ((l.role === 'token' || l.role === 'asset') && Number.isFinite(l.x)) L[l.id] = [l.x, l.y];
  for (const f of map.fx) { if (!Travel.fxGround(f)) continue; const q = Travel.refOf(f); if (q) F[f.id] = q; }
  map.travelStart = { L, F };
}
// Reset to normal: each thing back to its place before the first Go; a thing that came since to where it shows on the
// picture now (the picture back where it lay: the copy it lies on taken back to it)
function travelUnwind(map) {
  const tr = map.travel; const S = map.travelStart || { L: {}, F: {} }; const g = (map.grid && map.grid.size) || 1;
  const p = tr ? Travel.pos(tr) : [0, 0]; const B = (tr && tr.base) || [0, 0]; const G = tr && tr.geo;
  const ax = tr && (tr.dir === 'n' || tr.dir === 's') ? 1 : 0; const bg = map.bg || {};
  const back = (x, i) => { // (a place on the table now → its place on the picture, along the way it went)
    const X = x + p[i] * g; const L = (i === ax || Math.abs(p[i]) > 1e-6) && G && G.L ? G.L[i] : 0; if (!(L > 0.5)) return r3(X); // (audit TRAVEL-14: every way it went, also before a turn)
    const o = Number(i ? bg.y : bg.x) || 0; return r3(o + (((X - o) % L) + L) % L);
  };
  for (const l of map.layers) {
    if (l.role !== 'token' && l.role !== 'asset') { continue; }
    const s0 = S.L[l.id];
    if (s0) { l.x = s0[0]; l.y = s0[1]; }
    else if (Number.isFinite(l.x) && tr) {
      // where it shows on the table now: a rider where it is; a token on the ground less how far the party came since it
      // was set down; an asset on the ground less how far the party came since base
      let d = [0, 0];
      if (!Travel.rides(l)) d = l.role === 'token' ? Travel.off(l, tr).map((v) => -v * g) : [(B[0] - p[0]) * g, (B[1] - p[1]) * g];
      l.x = back(l.x + d[0], 0); l.y = back(l.y + d[1], 1);
    }
    delete l.at; delete l.ride; delete l.oref;
  }
  for (const f of map.fx) {
    if (!Travel.fxGround(f)) continue; const q = Travel.refOf(f); if (!q) continue;
    let to = S.F[f.id];
    if (!to && tr) to = [back(q[0] + (B[0] - p[0]) * g, 0), back(q[1] + (B[1] - p[1]) * g, 1)];
    if (to && (to[0] !== q[0] || to[1] !== q[1])) Object.assign(f, Travel.shiftFx(f, to[0] - q[0], to[1] - q[1], r3));
  }
}
// an effect placed while the ground slides: where the pointer was on the ground (at rest nothing changes)
function travelFxNew(map, f) {
  const tr = map.travel; if (!Travel.active(tr) || !f) return;
  const p = Travel.pos(tr); const B = tr.base || [0, 0]; const g = (map.grid && map.grid.size) || 1;
  const dx = (p[0] - B[0]) * g; const dy = (p[1] - B[1]) * g;
  if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) travelScenery(map, f, dx, dy);
}
// (17 Dec 2026) the picture's own painted effects (Travel.inBox) lie in the picture's frame: what the GM paints on the
// table goes there by the ground's shift as his screen drew it (p.gs, map inches)
function travelGs(map, p, preset) {
  if (!Travel.active(map.travel) || !Array.isArray(p.gs) || !Travel.inBox({ kind: 'region', preset })) return null;
  const d = p.gs.map(Number); return d.length === 2 && d.every(Number.isFinite) && (d[0] || d[1]) ? d : null;
}
const shiftPts = (pts, d) => (Array.isArray(pts) ? pts.map((v, i) => r3(Number(v) + d[i % 2])) : pts);
function travelSlide(map, n) {
  const tr = Travel.clean(map.travel); if (!tr || !tr.fight || !(tr.sq > 0)) return; // (audit TRAVEL-2, Glinn 17 Dec: only a fight that began on the way, or one where the GM pressed Go)
  const g = map.grid; const across = Geom.isHex(g) && ['n', 's'].includes(tr.dir) !== Geom.hexFlat(g); const two = Math.sqrt(3); // (4.1)
  travelNote(map, () => { map.travel = Travel.slide(tr, n, Date.now(), across ? Math.max(1, Math.round(tr.sq / two)) * two : null); travelBake(map);
    if (Geom.isHex(g)) for (const l of map.layers) { // (4.1: back onto the hex exactly: the rounding of every round added up)
      if (l.role !== 'token' || Travel.rides(l)) continue;
      const q = [1, 2].map((k) => Geom.snap(g, l.x, l.y, k)).find((c) => Math.hypot(c.x - l.x, c.y - l.y) < 0.004 * g.size); if (q) { l.x = r3(q.x); l.y = r3(q.y); }
    }
  });
}
// a thing that starts or stops riding, or is new: q.x, q.y (if given) where it is on the table now, as the GM screen saw it
// (fresh: a new thing; its place is already the table's)
function travelPlace(map, l, q, fresh = false) {
  const has = Number.isFinite(Number(q.x)) && Number.isFinite(Number(q.y));
  if (has) { l.x = r3(Number(q.x)); l.y = r3(Number(q.y)); }
  if (!has && !fresh) return; // (no place seen: it keeps the one it has, in the frame it has)
  delete l.at;
  if (l.role === 'asset' && l.own > 0 && Travel.rides(l) && map.travel) l.oref = Travel.pos(map.travel); // (its own speed goes on from here)
  if (Travel.rides(l) || !map.travel) return;
  const p = Travel.pos(map.travel);
  if (l.role === 'token') { l.at = p; return; }
  // (17 Dec 2026) an asset on the ground: scenery, in the table's frame as of base (as the effects)
  const B = map.travel.base || [0, 0]; const g = (map.grid && map.grid.size) || 1;
  travelScenery(map, l, (p[0] - B[0]) * g, (p[1] - B[1]) * g);
}
function travelMoved(map, l) {
  const tr = map.travel;
  if (l.role === 'token' && Travel.rides(l)) { // (on a boat at its own speed: the place on the table less how far the boat has gone)
    const a = typeof l.ride === 'string' ? map.layers.find((x) => x.id === l.ride) : null;
    if (a && a.own > 0) { const o = Travel.ownOff(a, tr); const g = (map.grid && map.grid.size) || 1; l.x = r3(l.x - o[0] * g); l.y = r3(l.y - o[1] * g); }
    return;
  }
  travelPlace(map, l, { x: l.x, y: l.y });
}
// A continuous gesture may touch two edges or four corners. Translate its whole
// footprint, never individual vertices. Only the picture mask needs stored edge copies.
function routeOffsets(bounds, target, tile) {
  if (!bounds || !target) return [];
  const axis = (lo, hi, start, end, length) => {
    if (!(length > 0.5 && Number.isFinite(length))) return [0];
    const first = Math.ceil((start - hi) / length), last = Math.floor((end - lo) / length);
    if (!Number.isSafeInteger(first) || last < first) return [];
    return Array.from({ length: Math.min(7, last - first + 1) }, (_, i) => (first + i) * length);
  };
  const xs = axis(bounds.x0, bounds.x1, target.x0, target.x1, tile.dx);
  const ys = axis(bounds.y0, bounds.y1, target.y0, target.y1, tile.dy);
  return xs.flatMap((x) => ys.map((y) => [x, y]));
}
function routePaint(fx, made, p) {
  const tile = p.tile;
  if (!tile || !Travel.inBox(fx)) { fx.strokes.push(...made); return; }
  for (const [x, y] of routeOffsets(strokesBox(made), tile, tile)) {
    const shifted = Travel.shiftFx({ strokes: made }, x, y, r3);
    for (const st of shifted.strokes) fx.strokes.push({ ...st, sid: st.sid + '@' + x + ',' + y });
  }
}
function routeCut(map, cut, p, gs) {
  let count = 0;
  for (const f of [...map.fx]) {
    if (f.kind !== 'region' || f.os) continue;
    const base = Travel.inBox(f) ? gs : p.tile.ground;
    const pts = base ? shiftPts(cut.pts, base) : cut.pts;
    const target = strokesBox(f.strokes.filter((st) => !st.cut));
    for (const d of routeOffsets(strokesBox([{ ...cut, pts }]), target, p.tile)) {
      count += cutRegions(map, { ...cut, sid: cut.sid + '@' + d.join(','), pts: shiftPts(pts, d) }, (x) => x === f, p.roof !== false);
    }
  }
  return count;
}
function apply(map, type, p, media) {
  const r = applyRaw(map, type, p, media);
  if (r && r.changed && map && /^(layer|fx|scene|history)\./.test(type)) foldFixtures(map);
  return r;
}
function applyRaw(map, type, p, media) {
  switch (type) {
    // ---------- background ----------
    case 'bg.set': {
      if (map.os) return { changed: null }; // (Glinn 25 Dec 2026: a drawn map's picture is its drawing's, os.result; another one was gone a second later, but its walls and grid stayed)
      const kind = kindOf(p.path);
      if (kind !== 'image' && kind !== 'video') return { changed: null };
      const old = map.bg;
      map.bg = { ...media(p.path), kind, x: 0, y: 0, scale: null, volume: 0, rate: 1 };
      // a variant of the same map (day / night / rain) keeps its place, so grid and fog still fit
      // (audit 25 Dec 2026: as wide as it was, whatever its dots: the 4K video of an 8K picture came at half the size, off its grid, walls and fog. vary: bg.pin turns the width into a scale once the picture's size is known)
      if (p.keep && old && (old.scale != null || old.span)) { const w = old.nw && old.scale != null ? old.nw * old.scale : null; Object.assign(map.bg, { x: old.x, y: old.y, scale: w ? null : old.scale, span: w || old.span || null, volume: old.volume, rate: old.rate, rotation: old.rotation || 0, vary: true }); } // (vary always: a second variant picked before the first one's size was known lost it, and a floor's was then laid over another floor's picture, main.js lined)
      // (YC8) a new picture for the map lies where the old one lay, as wide, so walls, tokens and fog still line up
      else if (p.keepBox && old) { const w = old.nw && old.scale != null ? old.nw * old.scale : old.span || null; if (w) Object.assign(map.bg, { x: old.x || 0, y: old.y || 0, span: w, rotation: old.rotation || 0 }); }
      // (YC33) the first picture of a map still called "New map" or "First map" gives it its name
      if (!old && !map.os && (map.name === 'New map' || map.name === 'First map') && map.bg.name) map.name = String(map.bg.name).trim().slice(0, 120) || map.name;
      return { changed: 'all', label: p.keep ? 'Map variant shown' : 'Map background replaced' };
    }
    case 'bg.pin': // the renderer fixes a "fit" placement once it knows the image size (and tells its pixel size)
    case 'bg.update':
      if (!map.bg) return { changed: null };
      if (type === 'bg.pin' && p.path && p.path !== map.bg.path) return { changed: null }; // (audit 25 Dec 2026: the size of a picture that has been replaced meanwhile: the new one took it for its own and lay there too big or too small for good)
      Object.assign(map.bg, pick(p, ['x', 'y', 'scale', 'volume', 'rate', 'nw', 'nh']));
      if (p.scale != null) map.bg.span = null; // (a width from before does not count beside a scale: walls and the phones went by it)
      if (map.bg.vary && map.bg.nw > 0) { if (map.bg.scale == null && map.bg.span) { map.bg.scale = map.bg.span / map.bg.nw; map.bg.span = null; } delete map.bg.vary; }
      return { changed: 'all' };
    // (9 Dec 2026) the Ground: what lies under and around the map (a Draw tile or a picture, repeated), on both screens;
    // with Drop, far below. w: how wide one repeat is (map units); x, y: where one starts
    case 'ground.set': {
      // (9 Dec 2026, Glinn: "Move all of the Ground/below functions to a new Foldout above Terrain") with below: Drop's
      // Below too, in the same step (Draw → Ground: one pick says what lies around the drawing and far below it)
      const before = JSON.stringify([map.ground || null, map.live && map.live.drop && map.live.drop.below]);
      if (DROP_BELOW.includes(p.below)) map.live = cleanLive({ ...map.live, drop: { ...(map.live && map.live.drop), below: p.below } });
      const same = () => (JSON.stringify([map.ground || null, map.live && map.live.drop && map.live.drop.below]) === before ? { changed: null } : { changed: 'all', label: 'Ground set' });
      // (9 Dec 2026, Glinn: "premade Grounds") a moving scene: { kind: 'scene', scene, busy: its own slider 0 … 1 }
      if (GROUND_SCENES.includes(p.scene)) {
        map.ground = groundSceneOf(p, map.ground); // (its settings kept from the scene before)
        return same();
      }
      if (!p.path) { map.ground = null; const r = same(); return r.changed && !('below' in p) ? { ...r, label: 'Ground removed' } : r; }
      if (kindOf(p.path) !== 'image') return { changed: null };
      const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
      map.ground = { ...media(p.path), kind: p.kind === 'picture' ? 'picture' : 'tile', w: Math.max(0.05, n(p.w, 1)), x: n(p.x, 0), y: n(p.y, 0) };
      return { changed: 'all', label: 'Ground set' };
    }
    case 'ground.update': {
      if (!map.ground) return { changed: null };
      if (map.ground.kind === 'scene') { map.ground = groundSceneOf({ ...p, scene: map.ground.scene }, map.ground); return { changed: 'all' }; }
      for (const k of ['w', 'x', 'y']) if (Number.isFinite(Number(p[k]))) map.ground[k] = k === 'w' ? Math.max(0.05, Number(p[k])) : Number(p[k]);
      return { changed: 'all', label: p.label ? short(p.label, 60) : null };
    }
    case 'bg.turn': return turnMap(map, p);
    // 4.5: the map's look (Build → Map): brightness, contrast, saturation, warmth; it stays with the map, whatever picture it shows
    case 'bg.look': {
      const cur = map.look || {};
      const n = (v, d, a, b) => { const x = Number(v); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; };
      const next = p.reset ? {} : {
        bright: n(p.bright ?? cur.bright, 1, 0.3, 2), contrast: n(p.contrast ?? cur.contrast, 1, 0.3, 2),
        sat: n(p.sat ?? cur.sat, 1, 0, 2.5), warm: n(p.warm ?? cur.warm, 0, -1, 1),
      };
      if (p.preset !== undefined) next.preset = p.preset ? String(p.preset).slice(0, 20) : null; else if (!p.reset && cur.preset && ['bright', 'contrast', 'sat', 'warm'].some((k) => k in p)) next.preset = null;
      const plain = !next.preset && ['bright', 'contrast', 'sat'].every((k) => next[k] == null || Math.abs(next[k] - 1) < 0.005) && Math.abs(next.warm || 0) < 0.005;
      if (JSON.stringify(plain ? null : next) === JSON.stringify(map.look || null)) return { changed: null };
      if (plain) delete map.look; else map.look = next;
      return { changed: 'all', label: p.reset ? 'Map colours back to normal' : 'Map colours changed' };
    }

    // ---------- a snapshot comes back: its scenery replaces the map's (tokens, fog, walls ... stay) ----------
    case 'scene.apply': {
      if (!p.scene || p.scene.keep) return { changed: null }; // (Floors: a floor added after a snapshot of the stack keeps itself as it is)
      const D = placeScene(p.scene, map);
      const now = Date.now();
      const fade = Math.min(60, Math.max(0, Number(p.fade) || 0));
      // the picture: another one takes the place of the one there (like a variant), so grid, walls and fog still fit
      // (audit 25 Dec 2026: not a drawn map's: its picture follows the drawing, which a snapshot does not hold. The old picture
      // stood on the TV until it was made anew, and the map jumped to where it lay then)
      if ('bg' in D && !map.os) {
        const cur = map.bg;
        if (!D.bg) map.bg = null;
        else if (!cur || cur.path !== D.bg.path) {
          // another picture (2.3): it comes back where it lay and as big as it was, with its grid and where the map lay
          // on the TV. (The same picture leaves the map where it is: moving or turning it at the table is kept.)
          map.bg = { ...media(D.bg.path), kind: D.bg.kind || kindOf(D.bg.path), x: 0, y: 0, scale: null, volume: D.bg.volume ?? 0, rate: D.bg.rate ?? 1,
            ...pick(D.bg, ['x', 'y', 'scale', 'span', 'rotation', 'nw', 'nh']) };
          if (D.grid) map.grid = { ...map.grid, ...D.grid };
          if (D.view && [D.view.x, D.view.y, D.view.zoom].every(Number.isFinite)) map.view = { ...map.view, x: D.view.x, y: D.view.y, zoom: D.view.zoom };
        }
      }
      // assets, films and map sounds; the tokens stay where the players put them
      const toks = map.layers.filter((l) => l.role === 'token');
      const tok = new Set(toks.map((l) => l.id));
      const scen = (D.layers || []).filter((l) => l.role !== 'token' && !tok.has(l.id));
      for (const l of scen) if (l.path && !l.url) l.url = media(l.path).url;
      map.layers = [...scen, ...toks];
      // effects and lights; the tokens' own lights and the party's light stay
      const stay = map.fx.filter((f) => !sceneryFx(f, tok));
      const stayIds = new Set(stay.map((f) => f.id));
      map.fx = [...(D.fx || []).filter((f) => !stayIds.has(f.id)), ...stay];
      // the weather, only where it differs (the same rain keeps falling)
      const wsig = (ls) => JSON.stringify(ls.filter((l) => !l.dying).map((l) => pick(l, WX_SNAP)));
      if (D.weather && wsig(map.weather.layers) !== wsig(D.weather.layers || [])) {
        const fsec = fade; // (review 14 Dec, second walkthrough: a snapshot "At once" is at once, its own fade otherwise)
        for (const L of map.weather.layers) if (!L.dying) { L.dying = now; if (fade) L.fs = fade; }
        if (!fsec) map.weather.layers = [];
        map.weather.layers.push(...(D.weather.layers || []).map((q) => Object.assign(weatherLayer({ opacity: 1, ...q, id: null }, fsec ? now : 0), fade ? { fs: fade } : {})));
      }
      if (D.weather) map.weather.name = String(D.weather.name || 'None').slice(0, 40);
      // the light (with a fade, the windows ease into it)
      if (D.light) {
        const L = map.light;
        if (L.darkness !== D.light.darkness || L.tint !== D.light.tint) {
          if (fade) { const cur = Vision.lightNow(L); L.from = { darkness: cur.darkness, tint: cur.tint, t0: now, s: fade }; } else delete L.from;
          L.darkness = Math.min(1, Math.max(0, Number(D.light.darkness) || 0));
          L.tint = D.light.tint || L.tint;
        }
        L.mood = D.light.mood || null;
      }
      // 4.5: the map's colours (snapshots from before 4.5 leave them as they are)
      if ('look' in D) { if (D.look) map.look = { ...D.look }; else delete map.look; }
      return { changed: 'all', label: p.label || null };
    }
    case 'bg.clear':
      map.bg = null;
      return { changed: 'all', label: 'Background removed' };

    // ---------- where the map sits on the table ----------
    case 'view.update':
      Object.assign(map.view, pick(p, ['x', 'y', 'zoom']));
      map.view.zoom = Math.min(20, Math.max(0.05, Number(map.view.zoom) || 1));
      return { changed: 'all' }; // fog lives in map space: it moves with the view, nothing to resend

    // ---------- layers ----------
    case 'layer.add': {
      // (25 Dec 2026) a plain token: plain is its colour; the number goes on by itself, and its picture is known by both
      const plain = /^#[0-9a-f]{6}$/i.test(p.plain || '') ? String(p.plain).toLowerCase() : null;
      const pn = plain ? Plain.next(map.layers, plain) : 0;
      if (plain) p = { ...p, role: 'token', path: Plain.relOf(plain, pn) };
      const kind = kindOf(p.path);
      if (!kind) return { changed: null };
      const role = p.role || (kind === 'audio' ? 'audio' : 'token');
      const layer = { id: newId('l'), role, kind, ...media(p.path) };
      if (role === 'token') {
        Object.assign(layer, TOKEN_DEFAULTS, { x: p.x ?? 0, y: p.y ?? 0 }, pick(p, ['size', 'hidden', 'tag']));
        if (!TAGS.includes(layer.tag)) layer.tag = 'off';
        // a new copy takes the name its group was given (all copies renamed "Goblin archer": the next one too)
        const kin = plain ? null : map.layers.find((l) => l.role === 'token' && l.path === layer.path && !l.named);
        if (kin && kin.name) layer.name = kin.name;
        layer.size = Math.max(0.25, Number(layer.size) || 1);
        layer.hidden = !!layer.hidden;
        if (plain) { layer.plain = plain; layer.pn = pn; layer.n = pn; /* (pn: the one on the picture, also after a rename) */ const nm = String(p.name || '').trim().slice(0, 60); if (nm) layer.name = nm; } else if (p.number !== false) numberToken(map, layer);
      }
      if (role === 'overlay') Object.assign(layer, OVERLAY_DEFAULTS, pick(p, ['blend', 'anchor']));
      if (role === 'audio') Object.assign(layer, AUDIO_DEFAULTS);
      if (role === 'asset') Object.assign(layer, ASSET_DEFAULTS, { x: p.x ?? 0, y: p.y ?? 0, w: Math.max(0.05, p.w ?? 1) }, pick(p, ['rotation', 'flip', 'opacity', 'shadow', 'dark', 'stretch', 'hue', 'contrast', 'saturation']));
      // Beta 3.20: a living tree: a seed of its own (its look and its movement), above the tokens unless told otherwise,
      // and turned only as far as its kind allows (the pictures have a little light baked in from the top)
      if (role === 'asset' && 'saturation' in p) layer.saturation = Math.min(1, Math.max(-1, Number(p.saturation) || 0));
      if (role === 'asset' && 'contrast' in p) layer.contrast = Math.min(1, Math.max(-1, Number(p.contrast) || 0));
      const tk = role === 'asset' ? treeOf(layer) : null;
      if (tk) {
        layer.tree = cleanTree({ seed: p.seed }, layer);
        if (p.over !== false && !p.front) layer.over = true; else if (p.front) layer.front = true;
        const a = ((((Number(layer.rotation) || 0) + 180) % 360) + 360) % 360 - 180;
        layer.rotation = Math.round((a * Math.min(180, tk.turn)) / 180);
        layer.flip = false; layer.shadow = false;
      }
      fixStretch(layer);
      if (Travel.active(map.travel) && (role === 'token' || role === 'asset')) travelPlace(map, layer, {}, true); // (travel maps: set down on the ground where the party is now; a new asset stays on the ground too)
      map.layers.push(layer); // drawing order within each role follows this list
      const what = role === 'audio' ? 'Sound' : role === 'overlay' ? (layer.anchor === 'table' ? 'Weather overlay' : 'Atmosphere overlay') : role === 'asset' ? 'Asset' : `${layer.name}${layer.n ? ` ${layer.n}` : ''}`;
      return { changed: 'all', selected: layer.id, label: `${what} added` };
    }
    case 'layer.update': {
      const l = map.layers.find((x) => x.id === p.id);
      if (!l) return { changed: null };
      updateLayer(l, p, map);
      if (p.named) loneNumbers(map, tokPaths([l])); // (review 14 Dec, point 2: renamed out of its group)
      return { changed: 'all' };
    }
    case 'layer.reroll': { // (Beta 3.20) living trees: another look and movement (a new seed), one or several
      const ids = new Set(p.ids || (p.id ? [p.id] : []));
      const ls = map.layers.filter((x) => ids.has(x.id) && x.tree);
      if (!ls.length) return { changed: null };
      for (const l of ls) { let n = newSeed(); if (n === l.tree.seed) n = (n % 9999) + 1; l.tree.seed = n; }
      return { changed: 'all', label: ls.length === 1 ? 'A new look for the tree' : `A new look for ${ls.length} trees` };
    }
    case 'layer.many': { // several layers in one undo step (moving or turning a group of assets)
      let n = 0;
      const out = [];
      for (const q of p.patches || []) { const l = map.layers.find((x) => x.id === q.id); if (l) { updateLayer(l, q, map); n++; if (q.named) out.push(l); } }
      if (out.length) loneNumbers(map, tokPaths(out)); // (review 14 Dec, point 2)
      return n ? { changed: 'all' } : { changed: null };
    }
    // XA7 (Glinn, 26 Nov 2026: 79 lights, one colour for all): several effects or lights changed alike, one undo step.
    // p.cmd: what is done to each ('fx.update', 'fx.lightSet' or 'fx.lit'), p.ids: to which, p.patch: with what
    case 'fx.many': {
      // (XA7) the same patch for a list of ids; or (several moved on the map) a patch each, `patches: [{ id, x, y }]`;
      // or fx.remove for several. One undo step (YE30: fx.lightSet takes a patch each too: each light one step from its own reach)
      if (!['fx.update', 'fx.lightSet', 'fx.lit', 'fx.remove'].includes(p.cmd)) return { changed: null };
      const list = Array.isArray(p.patches) && (p.cmd === 'fx.update' || p.cmd === 'fx.lightSet') ? p.patches.filter((q) => q && typeof q === 'object' && q.id)
        : Array.isArray(p.ids) && (p.cmd === 'fx.remove' || (p.patch && typeof p.patch === 'object')) ? p.ids.map((id) => ({ ...(p.cmd === 'fx.remove' ? {} : p.patch), id })) : null;
      if (!list) return { changed: null };
      let n = 0; let all = false;
      for (const q of list) { const r = applyRaw(map, p.cmd, q, media); if (r && r.changed) { n++; if (r.changed === 'all') all = true; } }
      return n ? { changed: all ? 'all' : 'fx', label: `${n} ${p.cmd === 'fx.remove' ? 'removed' : 'changed'}` } : { changed: null };
    }
    case 'layer.adopt': { // (D5) a token from another map (a floor of the same stack), as it was there
      const l = p.layer; if (!l || l.role !== 'token' || !l.id || map.layers.some((x) => x.id === l.id)) return { changed: null };
      const layer = JSON.parse(JSON.stringify(l));
      if (Travel.active(map.travel)) travelPlace(map, layer, {}, true);
      map.layers.push(layer);
      return { changed: 'all', selected: layer.id, label: `${layer.name} added` };
    }
    case 'layer.removeMany': {
      const ids = new Set(p.ids || []);
      const gone = map.layers.filter((l) => ids.has(l.id));
      if (!gone.length) return { changed: null };
      map.layers = map.layers.filter((l) => !ids.has(l.id));
      for (const l of gone) detach(map, l);
      loneNumbers(map, tokPaths(gone)); // (review 14 Dec, point 2)
      return { changed: 'all', label: gone.length === 1 ? `${gone[0].name} removed` : `${gone.length} removed` };
    }
    case 'layer.purge': { // things of any kind in one undo step (Layers: remove everything off the table)
      const ids = (k) => new Set(Array.isArray(p[k]) ? p[k] : []);
      const L = ids('layers'); const F = ids('fx'); const Sp = ids('spells'); const M = ids('marks'); const Dr = ids('draw');
      const gone = map.layers.filter((l) => L.has(l.id));
      const n = gone.length + map.fx.filter((f) => F.has(f.id)).length + map.spells.filter((s) => Sp.has(s.id)).length
        + map.marks.filter((m) => M.has(m.id)).length + map.draw.filter((d) => Dr.has(d.id)).length;
      if (!n) return { changed: null };
      map.layers = map.layers.filter((l) => !L.has(l.id));
      for (const l of gone) detach(map, l);
      loneNumbers(map, tokPaths(gone)); // (review 14 Dec, point 2)
      map.fx = map.fx.filter((f) => !F.has(f.id));
      map.spells = map.spells.filter((s) => !Sp.has(s.id));
      map.marks = map.marks.filter((m) => !M.has(m.id));
      map.draw = map.draw.filter((d) => !Dr.has(d.id));
      return { changed: 'all', label: n === 1 ? '1 thing removed' : `${n} things removed` };
    }
    case 'layer.duplicate': {
      const l = map.layers.find((x) => x.id === p.id);
      if (!l) return { changed: null };
      const copy = { ...structuredClone(l), id: newId('l') };
      if (copy.role === 'token' || copy.role === 'asset') { copy.x += p.dx ?? 0; copy.y += p.dy ?? 0; }
      if (copy.plain) { copy.pn = Plain.next(map.layers, copy.plain); if (!copy.named) copy.n = copy.pn; Object.assign(copy, media(Plain.relOf(copy.plain, copy.pn)), { name: l.name }); } else if (copy.role === 'token') { delete copy.n; if (!copy.named) numberToken(map, copy); }
      if (copy.role === 'token') { // (YD23: a copy starts fresh: no conditions, full hit points, its normal look)
        delete copy.cond; delete copy.look;
        if (copy.big) { // (an Enlarged token's copy: the size from before, and the place from before beside it)
          const b = copy.big; delete copy.big;
          if (Number(b.size) > 0) copy.size = Number(b.size);
          if (Math.abs(l.x - b.gx) < 1e-3 && Math.abs(l.y - b.gy) < 1e-3 && Number.isFinite(b.x) && Number.isFinite(b.y)) { copy.x = b.x + (p.dx ?? 0); copy.y = b.y + (p.dy ?? 0); }
        }
        if (Geom.isHex(map.grid) && hexOn(map.grid, l.x, l.y)) { const q = Geom.snap(map.grid, copy.x, copy.y, copy.size); copy.x = r3(q.x); copy.y = r3(q.y); } // (4.1)
        if (copy.hp) { if (copy.hp.max != null) copy.hp.cur = copy.hp.max; else delete copy.hp; }
      }
      if (copy.role === 'asset') copy.locked = false;
      if (copy.tree) copy.tree.seed = newSeed(); // (Beta 3.20: a copy of a living tree is a tree of its own)
      map.layers.splice(map.layers.indexOf(l) + 1, 0, copy);
      return { changed: 'all', selected: copy.id, label: 'Duplicated' };
    }
    case 'layer.remove': {
      const l = map.layers.find((x) => x.id === p.id);
      if (!l) return { changed: null };
      map.layers = map.layers.filter((x) => x.id !== p.id);
      detach(map, l);
      loneNumbers(map, tokPaths([l])); // (review 14 Dec, point 2)
      return { changed: 'all', label: `${l.name} removed` };
    }
    case 'layer.order': {
      const i = map.layers.findIndex((x) => x.id === p.id);
      if (i < 0) return { changed: null };
      const [l] = map.layers.splice(i, 1);
      if (p.to === 'front') map.layers.push(l);
      else if (p.to === 'back') map.layers.unshift(l);
      else map.layers.splice(Math.max(0, Math.min(map.layers.length, i + (p.dir > 0 ? 1 : -1))), 0, l);
      return { changed: 'all' };
    }

    // ---------- grid ----------
    case 'grid.update': {
      const wasHex = Geom.isHex(map.grid);
      Object.assign(map.grid, pick(p, ['type', 'size', 'angle', 'ox', 'oy', 'show', 'color', 'opacity', 'width', 'under']));
      if ('look' in p) map.grid.look = GRID_LOOKS.includes(p.look) ? p.look : 'lines'; // (11 Dec 2026)
      if ('matched' in p) { if (p.matched) map.grid.matched = true; else delete map.grid.matched; } // (YC18, YC20: matched to the print, or found on the picture)
      if ('by' in p) { const b = p.by || {}; const by = {}; for (const k of ['trees', 'roofs', 'pits']) if (b[k]) by[k] = true; if (Object.keys(by).length) map.grid.by = by; else delete map.grid.by; }
      if ('width' in p) map.grid.width = Math.min(4, Math.max(0.5, Number(map.grid.width) || 1));
      if ('unit' in p) { const u = gridUnit(p.unit); if (u) map.grid.unit = u; else delete map.grid.unit; } // (Beta 3.11)
      map.grid.under = !!map.grid.under;
      map.grid.size = Math.max(0.05, Number(map.grid.size) || 1);
      if (map.os && Geom.isHex(map.grid) !== wasHex) swapFloors(map.os, !wasHex); // (4.1)
      return { changed: 'all' };
    }

    // (11 Dec 2026) the grid painted on and off: all of it (base), a stroke of the brush that grows as it is drawn (as
    // fog.stroke), or an outline (a box, a shape, a room)
    case 'grid.base': {
      const cut = p.base === 'none' || !map.grid.paint ? 0 : (map.grid.paint.ops || []).filter((o) => o.mode === 'erase').length; // (YC16: Paint all says how many cut-outs went)
      if (p.base === 'none') map.grid.paint = { base: 'none', ops: [] }; else delete map.grid.paint;
      if (p.base === 'none' && !map.grid.show) map.grid.show = true;
      return { changed: 'all', label: p.base === 'none' ? 'Grid erased everywhere' : cut ? `Grid everywhere: ${cut} cut-out${cut === 1 ? '' : 's'} gone` : 'Grid everywhere' };
    }
    case 'grid.stroke': {
      const P = gridPaint(map);
      let op = P.ops.find((o) => o.id === p.id);
      if (!op) {
        const r = Number(p.r);
        if (!(r > 0) || typeof p.id !== 'string') return { changed: null };
        op = { id: p.id, mode: p.mode === 'paint' ? 'paint' : 'erase', shape: 'brush', soft: softOf(p.soft), r: Math.round(r * 10000) / 10000, pts: [] };
        P.ops.push(op);
      }
      const pts = (Array.isArray(p.pts) ? p.pts : []).map(Number).filter(Number.isFinite);
      op.pts.push(...pts.slice(0, pts.length - (pts.length % 2)).map((v) => Math.round(v * 10000) / 10000));
      if (op.mode === 'paint' && !map.grid.show) map.grid.show = true;
      return { changed: 'all' };
    }
    case 'grid.op': {
      const rings = cleanRings(p.rings);
      if (!rings.length) return { changed: null };
      const op = { id: newId('g'), mode: p.mode === 'paint' ? 'paint' : 'erase', shape: 'poly', soft: softOf(p.soft), rings };
      gridPaint(map).ops.push(op);
      if (op.mode === 'paint' && !map.grid.show) map.grid.show = true;
      return { changed: 'all' };
    }

    // ---------- fog ----------
    case 'fog.enabled': // only shown or hidden: the fog itself is not sent again (2.2)
      if (map.fog.enabled === !!p.enabled) return { changed: null };
      map.fog.enabled = !!p.enabled;
      return { changed: 'all', label: map.fog.enabled ? 'Fog on' : 'Fog off' };
    case 'fog.bake': { // many older fog steps folded into one picture by the GM screen (2.2): same fog, much faster
      const ops = map.fog.ops;
      const n = Math.floor(Number(p.n) || 0);
      const M = p.mask || {};
      if (n < 2 || n > ops.length || ops[0].id !== p.first || ops[n - 1].id !== p.last) return { changed: null };
      if (![M.x, M.y, M.w, M.h].every(Number.isFinite) || M.w <= 0 || M.h <= 0 || !/^data:image\/png;base64,/.test(M.png || '')) return { changed: null };
      const op = { id: newId('f'), mode: 'cover', shape: 'mask', x: M.x, y: M.y, w: M.w, h: M.h, rot: 0, png: M.png };
      map.fog.ops = [op, ...ops.slice(n)];
      return { changed: 'all', fog: true };
    }
    case 'fog.base':
      map.fog.base = p.base === 'clear' ? 'clear' : 'cover';
      map.fog.ops = [];
      map.fog.enabled = true;
      for (const a of map.areas || []) { if (map.fog.base === 'clear') a.open = true; else delete a.open; } // (YE14)
      return { changed: 'all', fog: true, label: p.base === 'clear' ? 'Everything revealed' : 'Everything covered' };
    case 'fog.op': {
      const shape = p.shape === 'circle' ? 'circle' : p.shape === 'poly' ? 'poly' : 'rect';
      const op = { id: newId('f'), mode: p.mode === 'cover' ? 'cover' : 'reveal', shape };
      if (shape === 'rect') Object.assign(op, { x: p.x, y: p.y, w: p.w, h: p.h });
      else if (shape === 'poly') { // a room or a marked area; anim: where the reveal spreads from
        op.rings = cleanRings(p.rings);
        if (!op.rings.length) return { changed: null };
        if (p.anim && Number.isFinite(p.anim.x)) op.anim = { x: p.anim.x, y: p.anim.y };
        if (p.name) op.name = String(p.name).slice(0, 60);
        const ar = p.area && (map.areas || []).find((x) => x.id === p.area); // (YE14: a marked area knows it is open)
        if (ar) { if (op.mode === 'reveal') ar.open = true; else delete ar.open; }
      } else Object.assign(op, { x: p.x, y: p.y, r: p.r });
      if (!map.fog.enabled && !(p.keepOff && op.mode === 'reveal')) map.fog.enabled = true; // (YE2: not a reveal on a live map with the fog off)
      map.fog.ops.push(op);
      return { changed: 'fog', fogDelta: map.fog.enabled ? { op } : { op, off: true }, label: op.name ? `${op.name} ${op.mode === 'cover' ? 'covered' : 'revealed'}` : null };
    }
    // ---------- areas: parts of the map marked out in advance, revealed in one click ----------
    case 'area.add': {
      const rings = cleanRings(p.rings);
      if (!rings.length) return { changed: null };
      const n = map.areas.length + 1;
      const area = { id: newId('a'), name: String(p.name || `Area ${n}`).slice(0, 60), rings };
      map.areas.push(area);
      return { changed: 'all', selected: area.id, label: `${area.name} marked` };
    }
    case 'area.update': {
      const a = map.areas.find((x) => x.id === p.id);
      if (!a) return { changed: null };
      if (p.name != null) a.name = String(p.name).trim().slice(0, 60) || a.name;
      return { changed: 'all' };
    }
    case 'area.remove': {
      const a = map.areas.find((x) => x.id === p.id);
      if (!a) return { changed: null };
      map.areas = map.areas.filter((x) => x !== a);
      return { changed: 'all', label: `${a.name} removed` };
    }
    case 'fog.stroke': {
      let op = map.fog.ops.find((o) => o.id === p.id);
      const polys = Array.isArray(p.polys) ? p.polys.filter((r) => Array.isArray(r) && r.length >= 6 && r.length % 2 === 0 && r.length < 4000 && r.every(Number.isFinite)).slice(0, 2000) : null; // (25 Dec 2026: a brush that stops at walls sends the shape of each dab)
      if (polys && !polys.length) return { changed: null };
      if (!op) {
        op = { id: p.id, mode: p.mode === 'cover' ? 'cover' : 'reveal', shape: polys ? 'dabs' : 'brush', r: p.r };
        if (polys) op.polys = []; else op.pts = [];
        map.fog.ops.push(op);
        if (!map.fog.enabled && !(p.keepOff && op.mode === 'reveal')) map.fog.enabled = true; // (YE2: keepOff, a reveal on a live map; UI audit VF4: the brush turns the fog on, as a box or a room does; its strokes were stored unseen)
      }
      if (!!polys !== !!op.polys) return { changed: null };
      if (polys) { map.fog.ops[map.fog.ops.indexOf(op)] = { ...op, polys: [...op.polys, ...polys] }; /* (a new one in its place: the undo steps share the old one) */ return { changed: 'fog', fogDelta: { stroke: { id: op.id, mode: op.mode, r: op.r, polys } } }; }
      const prev = op.pts.length ? op.pts.slice(-2) : null;
      op.pts.push(...p.pts);
      return { changed: 'fog', fogDelta: { stroke: { id: op.id, mode: op.mode, r: op.r, prev, pts: p.pts } } };
    }

    // ---------- atmosphere effects and lights ----------
    case 'fx.add': {
      if (p.kind === 'sound') { // (Map sounds, 1 Jan 2027) a sound placed on the map, or on a token that carries it
        const fx = { id: newId('x'), kind: 'sound', preset: Hearing.kind(p.preset) ? p.preset : 'file', x: p.x ?? 0, y: p.y ?? 0, hidden: false, attachTo: p.attachTo || null };
        soundFields(fx, p, media);
        if (fx.preset === 'file' && !fx.file) return { changed: null };
        map.fx.push(fx); travelFxNew(map, fx);
        return { changed: 'all', selected: fx.id, label: `${soundName(fx)} placed` };
      }
      const fx = {
        id: newId('x'), kind: p.kind === 'light' ? 'light' : p.kind === 'region' ? 'region' : 'emitter',
        preset: String(p.preset || 'glow'), x: p.x ?? 0, y: p.y ?? 0, r: p.r ?? 1,
        color: p.color || null, intensity: p.intensity ?? 1, hidden: false, attachTo: p.attachTo || null,
        density: p.density ?? 1, speed: p.speed ?? 1,
      };
      if (p.sat != null) fx.sat = Math.min(1, Math.max(0, Number(p.sat) || 0)); // how strongly its light colours the map
      if (p.lit === false) fx.lit = false; // (Beta 3.54: a light placed put out)
      // Beta 2: which way it faces (light shaft, arcs, a bullseye lantern), what kind (a vent), how its light lives
      if (p.angle != null) fx.angle = normDeg(p.angle);
      if (p.variant) fx.variant = String(p.variant).slice(0, 20);
      if (p.spin === -1) fx.spin = -1; // Second Builder (second-water-works): a whirlpool turning anticlockwise
      if (p.swirl === false) fx.swirl = false; // (second-water-works) the map's own water stays still under it
      if (p.wave) fx.wave = ['pulse', 'sputter'].includes(p.wave) ? p.wave : null;
      if (p.cone) fx.cone = Math.min(180, Math.max(10, Number(p.cone) || 53));
      if (p.dust != null) fx.dust = Math.min(12, Math.max(0.05, Number(p.dust) || 1)); // 4.3.2: the dust in a light shaft
      if (p.critter != null) fx.critter = Math.min(2.5, Math.max(0.4, Number(p.critter) || 1)); // C14: Size of the animals
      if (p.height != null) fx.height = Math.min(1, Math.max(0, Number(p.height) || 0)); // C14: how high birds fly
      // 4.9: a window light: the window's shape, its bars, how far it reaches
      if (p.shape) fx.shape = String(p.shape).slice(0, 20);
      if (p.grid) fx.grid = String(p.grid).slice(0, 20);
      if (p.stretch != null) fx.stretch = Math.min(3, Math.max(1, Number(p.stretch) || 1.5));
      sunFields(fx, p); // (review 14 Dec 2026: Daylight's new kinds)
      if (fx.kind === 'light') Object.assign(fx, { bright: p.bright ?? 20, dim: p.dim ?? 40, flicker: p.flicker ?? true, color: p.color || '#ffb45a' });
      // flames also light up a dark map
      if (fx.kind === 'emitter' && p.bright) Object.assign(fx, { bright: p.bright, dim: p.dim ?? p.bright * 2, flicker: p.flicker ?? true });
      if (fx.kind === 'region') fx.strokes = [];
      // the party: what it carries, darkvision, how far it sees, locked to the grid
      if (fx.kind === 'light' && fx.preset === 'party') Object.assign(fx, partyFields(fx, p));
      if (p.byPhone) fx.eye = true; // (Prototype 14: a player's eye: it sits on the token and can't be grabbed off it)
      if (p.snd) ownSound(fx, p.snd); // (Map sounds)
      map.fx.push(fx); travelFxNew(map, fx);
      return { changed: 'all', selected: fx.id, label: FXDATA.isLight(fx) ? `${lightName(fx)} placed` : 'Effect added' };
    }
    // ---------- I7 (Glinn): triggers, a named list of steps run with one click (main.js trigger.run) ----------
    case 'trigger.add': {
      map.triggers = map.triggers || [];
      const tr = { id: newId('t'), name: String(p.name || 'Trigger').trim().slice(0, 60) || 'Trigger', steps: cleanSteps(p.steps) };
      map.triggers.push(tr);
      return { changed: 'all', selected: tr.id, label: `${tr.name} made` };
    }
    case 'trigger.update': {
      const tr = (map.triggers || []).find((x) => x.id === p.id);
      if (!tr) return { changed: null };
      if ('name' in p) tr.name = String(p.name || '').trim().slice(0, 60) || tr.name;
      if ('steps' in p) tr.steps = cleanSteps(p.steps);
      if ('at' in p) { if (p.at && Number.isFinite(Number(p.at.x)) && Number.isFinite(Number(p.at.y))) tr.at = { x: r3(Number(p.at.x)), y: r3(Number(p.at.y)) }; else delete tr.at; } // its mark on the map
      return { changed: 'all' };
    }
    case 'trigger.remove': {
      const tr = (map.triggers || []).find((x) => x.id === p.id);
      if (!tr) return { changed: null };
      map.triggers = map.triggers.filter((x) => x !== tr);
      return { changed: 'all', label: `${tr.name} removed` };
    }
    case 'trigger.duplicate': {
      const tr = (map.triggers || []).find((x) => x.id === p.id);
      if (!tr) return { changed: null };
      const copy = { ...structuredClone(tr), id: newId('t'), name: `${tr.name} (copy)`.slice(0, 60) };
      delete copy.at;
      map.triggers.splice(map.triggers.indexOf(tr) + 1, 0, copy);
      return { changed: 'all', selected: copy.id, label: 'Duplicated' };
    }
    case 'fx.update': {
      const fx = map.fx.find((x) => x.id === p.id);
      if (!fx) return { changed: null };
      if (fx.kind === 'sound') { // (Map sounds)
        Object.assign(fx, pick(p, ['x', 'y', 'hidden', 'attachTo']));
        soundFields(fx, p, media);
        return { changed: 'all', label: 'hidden' in p ? `${soundName(fx)} ${p.hidden ? 'muted' : 'unmuted'}` : undefined };
      }
      if ('snd' in p) ownSound(fx, p.snd); // (its own sound: off, or on with its volume and reach)
      if ('speed' in p && Number(p.speed) !== Number(fx.speed ?? 1)) fx.panc = FXDATA.phaseAnchor(fx, Date.now()); // M2: its clock goes on from here at the new Speed
      if (fx.preset === 'party' && Number.isFinite(fx.x) && Number.isFinite(fx.y) && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)) && (Math.abs(p.x - fx.x) > 1e-6 || Math.abs(p.y - fx.y) > 1e-6)) { fx.px = r3(fx.x); fx.py = r3(fx.y); } // (MP2: where the party's marker stood before this move)
      const crowdWas = fx.preset === 'crowd' ? FXDATA.crowdBase(fx) : null; // (Crowd: its look's 1× before this change)
      Object.assign(fx, pick(p, ['x', 'y', 'r', 'color', 'intensity', 'hidden', 'bright', 'dim', 'flicker', 'attachTo', 'preset', 'density', 'speed', 'sat', 'variant', 'cone']));
      if ('angle' in p) fx.angle = normDeg(p.angle);
      if ('eye' in p) fx.eye = !!p.eye;
      if ('name' in p && fx.preset === 'party') { const nm = String(p.name || '').trim().slice(0, 40); if (nm) fx.name = nm; } // (YD30: a party is renamed)
      if ('lit' in p) { if (p.lit === false) fx.lit = false; else delete fx.lit; } // (Beta 3.54)
      if (fx.holder && 'rotation' in p) fx.rotation = normDeg(Number(p.rotation) || 0);
      if (fx.holder && 'wall' in p) { if (p.wall) fx.wall = String(p.wall); else delete fx.wall; }
      if (fx.holder && 'hs' in p) fx.hs = Math.min(4, Math.max(0.25, Number(p.hs) || 1));
      if ('wave' in p) fx.wave = ['pulse', 'sputter'].includes(p.wave) ? p.wave : null;
      if ('spin' in p) { if (p.spin === -1) fx.spin = -1; else delete fx.spin; } // Second Builder (second-water-works)
      if ('swirl' in p) { if (p.swirl === false) fx.swirl = false; else delete fx.swirl; } // (second-water-works)
      if ('blend' in p && fx.preset === 'turn') fx.blend = Math.min(1, Math.max(0, Number(p.blend) || 0)); // (review 14 Dec, point 15: Turning parts, a Box's Blend where its end meets its start)
      if ('edge' in p && fx.preset === 'turn') fx.edge = Math.min(1, Math.max(0, Number(p.edge) || 0)); // (review 14 Dec, second walkthrough: a Box's Soft edges, its two ends)
      for (const k of ['wkh', 'wkf', 'wkw']) if (k in p) { const v = Number(p[k]); if (Number.isFinite(v) && Math.abs(v - 1) > 0.001) fx[k] = Math.round(Math.min(2, Math.max(0, v)) * 100) / 100; else delete fx[k]; } // (17 Dec 2026: painted water, the wake of the tokens in it: Height, Foam, Width)
      if ('dust' in p) fx.dust = Math.min(12, Math.max(0.05, Number(p.dust) || 1));
      if ('group' in p) { const g = String(p.group || '').trim().slice(0, 40); if (g) fx.group = g; else delete fx.group; } // I7: a light's group (Hall torches), switched by a trigger
      if ('critter' in p) { if (p.critter == null || Math.abs(Number(p.critter) - 1) < 0.001) delete fx.critter; else fx.critter = Math.min(2.5, Math.max(0.4, Number(p.critter) || 1)); } // C14
      if ('height' in p) { if (p.height == null) delete fx.height; else fx.height = Math.min(1, Math.max(0, Number(p.height) || 0)); } // C14
      if (fx.preset === 'crowd') crowdFields(fx, p, { was: crowdWas }); // (Crowd)
      if (fx.preset === 'traffic') trafficFields(fx, p); // (Traffic)
      if (fx.preset === 'neon') neonFields(fx, p); // (Neon sign)
      if (fx.preset === 'rise') riseFields(fx, p); // (Rise)
      if (p.shape) fx.shape = String(p.shape).slice(0, 20);
      if (p.grid) fx.grid = String(p.grid).slice(0, 20);
      if ('stretch' in p) fx.stretch = Math.min(3, Math.max(1, Number(p.stretch) || 1.5));
      sunFields(fx, p); // (review 14 Dec 2026)
      if (fx.preset === 'party') Object.assign(fx, partyFields(fx, p));
      return { changed: 'all' };
    }
    case 'fx.stroke': { // painted areas (mist, water, lava ...)
      let fx = map.fx.find((x) => x.id === p.id);
      { const gs = travelGs(map, p, fx ? fx.preset : String(p.preset || 'mist')); if (gs) p = { ...p, pts: shiftPts(p.pts, gs) }; } // (travel maps)
      if (!fx) {
        fx = { id: p.id, kind: 'region', preset: String(p.preset || 'mist'), strokes: [], intensity: p.intensity ?? 1, hidden: false, color: p.color || null, density: p.density ?? 1, speed: p.speed ?? 1 };
        if (p.variant) fx.variant = String(p.variant).slice(0, 20); // Second Builder (second-water-works): a painted kind (Bubbling pool)
        if (p.spin === -1) fx.spin = -1; // Second Builder (second-sun-sand-gears): Turning parts the other way round
        if (p.critter != null) fx.critter = Math.min(2.5, Math.max(0.4, Number(p.critter) || 1)); // C14: Size of the animals
        if (p.height != null) fx.height = Math.min(1, Math.max(0, Number(p.height) || 0)); // C14: how high birds fly
        if (fx.preset === 'crowd') crowdFields(fx, p, { fresh: true }); // (Crowd)
        if (fx.preset === 'traffic') trafficFields(fx, p); // (Traffic)
        if (fx.preset === 'neon') neonFields(fx, p); // (Neon sign)
        if (fx.preset === 'rise') riseFields(fx, p); // (Rise)
        sunFields(fx, p, true); // (review 14 Dec 2026: Sun through leaves, God rays)
        if (p.snd) ownSound(fx, p.snd); // (Map sounds)
        map.fx.push(fx);
      }
      if (p.tile && Travel.inBox(fx)) {
        const pts = p.tail ? [...shiftPts(p.tail, p.gs || [0, 0]), ...p.pts] : p.pts;
        routePaint(fx, [{ sid: p.sid + '-' + p.part, r: p.r, pts, t0: Date.now() }], p);
        return { changed: 'all' };
      }
      let s = fx.strokes.find((x) => x.sid === p.sid);
      if (!s) { s = { sid: p.sid, r: p.r, pts: [], t0: Date.now() }; fx.strokes.push(s); }
      s.pts.push(...p.pts);
      return { changed: 'all' };
    }
    // 7 Dec 2026: a Neon sign of letters (neon-text.js). p: { id, text, q } — its text and its four corners on the map
    // (top left, top right, bottom right, bottom left), and for a new one its look. The letters become the strokes of
    // a painted sign; the text and the corners are kept beside them (fx.sign), so the same command with a new text
    // types it again (the sign grows or shrinks to the right) and with new corners moves or bends it. Made again,
    // it is whole: what was erased from it comes back.
    case 'fx.sign': {
      const k = (map.grid && map.grid.size) || 1;
      let fx = map.fx.find((x) => x.id === p.id);
      if (fx ? (fx.kind !== 'region' || fx.preset !== 'neon' || !fx.sign) : (typeof p.id !== 'string' || !p.id)) return { changed: null };
      const was = fx ? fx.sign : null;
      const text = p.text != null ? NeonText.clean(p.text) : was ? was.text : '';
      let q = Array.isArray(p.q) ? p.q.map(Number) : was ? was.q : null;
      if (!text || !q) return { changed: null };
      if (was && !Array.isArray(p.q) && text !== was.text) q = NeonText.retyped(was.q, was.text, text, k);
      if (!NeonText.fits(q, k)) return { changed: null };
      const strokes = NeonText.strokes(text, q, k);
      if (!strokes.length) return { changed: null };
      if (!fx) {
        fx = { id: p.id, kind: 'region', preset: 'neon', strokes: [], intensity: p.intensity ?? 1, hidden: false, color: p.color || null, density: p.density ?? 1, speed: p.speed ?? 1 };
        if (p.variant) fx.variant = String(p.variant).slice(0, 20);
        neonFields(fx, p); // (8 Dec 2026)
        map.fx.push(fx);
      }
      fx.sign = { text, face: 'block', q: q.map(r3) };
      fx.strokes = strokes;
      return was ? { changed: 'all' } : { changed: 'all', label: 'Sign placed' };
    }
    case 'fx.shape': { // Beta 3.41: a painted effect as a box or a round, dragged on the grid (11 Dec 2026: or a Shape, p.pts its corners)
      { const f0 = map.fx.find((f) => f.id === p.id); const gs = travelGs(map, p, f0 ? f0.preset : String(p.preset || 'mist')); if (gs) p = { ...p, pts: shiftPts(p.pts, gs), x: Number(p.x) + gs[0], y: Number(p.y) + gs[1] }; } // (travel maps)
      const poly = p.shape === 'poly' ? cornersOf(p.pts) : null;
      if (p.shape === 'poly' && !poly) return { changed: null };
      const pb = poly ? strokesBox([{ pts: poly }]) : null;
      const w = pb ? pb.x1 - pb.x0 : Number(p.w); const hh = pb ? pb.y1 - pb.y0 : Number(p.h); const x = pb ? pb.x0 : Number(p.x); const y = pb ? pb.y0 : Number(p.y);
      if (!(w > 0 && hh > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return { changed: null };
      let fx = map.fx.find((f) => f.id === p.id);
      if (!fx) {
        fx = { id: p.id, kind: 'region', preset: String(p.preset || 'mist'), strokes: [], intensity: p.intensity ?? 1, hidden: false, color: p.color || null, density: p.density ?? 1, speed: p.speed ?? 1 };
        if (p.variant) fx.variant = String(p.variant).slice(0, 20); // (second-water-works)
        if (p.spin === -1) fx.spin = -1; // (second-sun-sand-gears)
        if (fx.preset === 'turn' && p.blend != null) fx.blend = Math.min(1, Math.max(0, Number(p.blend) || 0)); // (review 14 Dec, point 15: a rolling Box's Blend)
        if (fx.preset === 'turn' && p.edge != null) fx.edge = Math.min(1, Math.max(0, Number(p.edge) || 0)); // (review 14 Dec, second walkthrough: a Box's Soft edges)
        if (p.critter != null) fx.critter = Math.min(2.5, Math.max(0.4, Number(p.critter) || 1)); // C14
        if (p.height != null) fx.height = Math.min(1, Math.max(0, Number(p.height) || 0)); // C14
        if (fx.preset === 'crowd') crowdFields(fx, p, { fresh: true }); // (Crowd)
        if (fx.preset === 'traffic') trafficFields(fx, p); // (Traffic)
        if (fx.preset === 'neon') neonFields(fx, p); // (Neon sign)
        if (fx.preset === 'rise') riseFields(fx, p); // (Rise)
        sunFields(fx, p, true); // (review 14 Dec 2026)
        if (p.snd) ownSound(fx, p.snd); // (Map sounds)
        map.fx.push(fx);
      }
      if (fx.kind !== 'region') return { changed: null };
      // (its outline, filled: where it shows; and dots inside it for what moves in it)
      // (no time of painting: a box of blood lies there at once, it does not spread out dab by dab)
      const made = groundStrokes(poly ? { shape: 'poly', pts: poly.reduce((o, v, i) => (i % 2 ? o : [...o, [v, poly[i + 1]]]), []) } : { shape: p.shape === 'round' ? 'round' : 'rect', pts: [[x, y], [x + w, y + hh]] }, (map.grid && map.grid.size) || 1);
      // which way it flows (a river, wind over grass): along its longer side, toward where it was dragged. A line
      // through its middle, as if painted with a brush as wide as the shape
      const horiz = w >= hh; const lr = Math.min(w, hh) / 2; const cx = x + w / 2; const cy = y + hh / 2;
      const half = Math.max((horiz ? w : hh) / 2 - lr, Math.max(w, hh) * 0.25) * ((horiz ? Number(p.dx) : Number(p.dy)) < 0 ? -1 : 1);
      made[0].line = (horiz ? [cx - half, cy, cx + half, cy] : [cx, cy - half, cx, cy + half]).map(r3); made[0].lr = r3(lr);
      routePaint(fx, made.map((st) => ({ ...st, sid: p.sid + '-' + st.sid })), p);
      return { changed: 'all', label: 'Effect painted' };
    }
    case 'fx.cut': { // Beta 3.41: Erase. A brush line (p.pts, piece p.n of the stroke p.sid) or a box or a round takes away
      // what was painted there before, in every painted area it reaches; an area with nothing left goes
      let cut;
      if (p.shape === 'poly') { // (11 Dec 2026: a Shape with Alt)
        const q = cornersOf(p.pts); if (!q) return { changed: null };
        cut = { sid: String(p.sid), r: 0, poly: true, cut: true, pts: q };
      } else if (p.shape) {
        const w = Number(p.w); const hh = Number(p.h); const x = Number(p.x); const y = Number(p.y);
        if (!(w > 0 && hh > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return { changed: null };
        cut = { sid: String(p.sid), r: 0, poly: true, cut: true, pts: groundStrokes({ shape: p.shape === 'round' ? 'round' : 'rect', pts: [[x, y], [x + w, y + hh]] }, 1)[0].pts };
      } else {
        const pts = (Array.isArray(p.pts) ? p.pts : []).map(Number);
        if (pts.length < 2 || pts.length % 2 || pts.some((v) => !Number.isFinite(v)) || !(p.r > 0)) return { changed: null };
        cut = { sid: String(p.sid), r: r3(p.r), cut: true, pts: pts.map(r3), n: Number(p.n) || 0 };
      }
      // (travel maps, 17 Dec 2026) the picture's own painted effects lie in its frame: the cut goes there by the ground's shift
      const gs = travelGs(map, p, 'water');
      const n = p.tile ? routeCut(map, cut, p, gs) : gs ? cutRegions(map, cut, (f) => !Travel.inBox(f), p.roof !== false) + cutRegions(map, { ...cut, pts: shiftPts(cut.pts, gs) }, (f) => Travel.inBox(f), p.roof !== false)
        : cutRegions(map, cut, null, p.roof !== false); // (YF18: the Indoors roofs only while Indoors is in hand)
      const drawn = cutDrawn(map, cut, p); // (YH11: and what Draw → Style drew there)
      if (!n && !drawn) return { changed: null };
      return { changed: 'all', label: 'Effect erased' };
    }
    // Beta 3.49: a light that comes with the app: its unlit picture and what burns on it (the app's own flame or glow,
    // with a light that walls stop). Beta 3.54: one effect that draws its holder (.holder) itself, so it is moved, put
    // out, hidden and removed as one. p: { kind, x, y, rotation, wall, color, lit, bright, intensity, flicker, wave, sat, r }
    case 'fx.fixture': {
      const d = lightOf(String(p.kind || ''));
      if (!d) return { changed: null };
      const g = map.grid.size || 1;
      const fx = lightFxOf(d, r3(+p.x || 0), r3(+p.y || 0), g);
      fx.rotation = normDeg(Number(p.rotation) || 0);
      if (p.wall) fx.wall = String(p.wall);
      if (HEX6.test(String(p.color || '').toLowerCase())) { fx.color = String(p.color).toLowerCase(); fx.sat = 0.7; } // (a colour picked: it colours the map strongly, by day too)
      if (p.bright != null) { fx.bright = fixtureReach(p.bright); fx.dim = fx.bright * 2; } // (Beta 3.51: a reach of its own; dim is twice bright)
      if (p.lit === false) fx.lit = false;
      if (p.intensity != null) fx.intensity = Math.min(1, Math.max(0.1, Number(p.intensity) || 1));
      if (p.flicker === false) fx.flicker = false;
      if (p.wave) fx.wave = ['pulse', 'sputter'].includes(p.wave) ? p.wave : null;
      if (p.sat != null && fx.color) fx.sat = Math.min(1, Math.max(0, Number(p.sat) || 0));
      if (p.r > 0) fx.r = r3(p.r);
      if (p.snd) ownSound(fx, p.snd); // (Map sounds)
      map.fx.push(fx); travelFxNew(map, fx);
      return { changed: 'all', selected: fx.id, label: `${d.label} placed`, id: fx.id };
    }
    // Beta 3.54: any light changed at once (p.id): color ('' its own), bright (ft; dim is twice that), lit
    case 'fx.lightSet': case 'fx.fixtureSet': {
      const fx = map.fx.find((x) => x.id === p.id);
      if (!fx || !FXDATA.isLight(fx)) return { changed: null };
      if ('color' in p) {
        const c = String(p.color || '').toLowerCase();
        if (HEX6.test(c)) { fx.color = c; fx.sat = Math.max(0.7, Number(fx.sat) || 0); } else { fx.color = ownLightColor(fx); delete fx.sat; }
      }
      if (p.bright != null) { fx.bright = fixtureReach(p.bright); fx.dim = fx.bright * 2; }
      if ('lit' in p) { if (p.lit) delete fx.lit; else fx.lit = false; }
      return { changed: 'all', label: `${lightName(fx)} changed` };
    }
    // lit or put out (p.id: the light; p.on: which, else the other of now). The Play tools ask before, as doors do
    case 'fx.lit': case 'fx.fixtureLit': {
      const fx = map.fx.find((x) => x.id === p.id);
      if (!fx || !FXDATA.isLight(fx)) return { changed: null };
      const on = p.on === undefined ? fx.lit === false : !!p.on;
      if ((fx.lit !== false) === on) return { changed: null };
      if (on) delete fx.lit; else fx.lit = false;
      return { changed: 'all', label: `${lightName(fx)} ${on ? 'lit' : 'put out'}` };
    }
    case 'fx.duplicate': { // (Beta 3.54) an effect copied beside it: a light with its holder stays one
      const f = map.fx.find((x) => x.id === p.id);
      if (!f || f.kind === 'region') return { changed: null };
      const copy = { ...structuredClone(f), id: newId('x'), x: r3((f.x || 0) + (Number(p.dx) || 0)), y: r3((f.y || 0) + (Number(p.dy) || 0)), attachTo: null };
      delete copy.wall; delete copy.eye; delete copy.imported;
      map.fx.push(copy);
      return { changed: 'all', selected: copy.id, label: 'Duplicated' };
    }
    case 'fx.remove': {
      const fx = map.fx.find((x) => x.id === p.id);
      if (!fx) return { changed: null };
      map.fx = map.fx.filter((x) => x.id !== p.id);
      if (fx.kind === 'sound') return { changed: 'all', label: `${soundName(fx)} removed` };
      return { changed: 'all', label: FXDATA.isLight(fx) ? `${lightName(fx)} removed` : 'Effect removed' };
    }
    case 'fx.anchor': { // Second Builder (second-sun-sand-gears): a windmill's angle and rate, from the GM (no undo step)
      const fx = map.fx.find((f) => f.id === p.id);
      const A = p.anc || {};
      if (!fx || fx.preset !== 'turn' || ![A.at, A.a, A.r0, A.r1].every((v) => Number.isFinite(Number(v)))) return { changed: null };
      fx.anc = { at: Math.round(Number(A.at)), a: Number(A.a), r0: Math.max(0, Math.min(5, Number(A.r0))), r1: Math.max(0, Math.min(5, Number(A.r1))) };
      return { changed: 'all', label: null };
    }
    case 'light.update': {
      const L = map.light;
      if ('tint' in p) { const c = String(p.tint || '').toLowerCase(); if (/^#[0-9a-f]{6}$/.test(c)) p = { ...p, tint: c }; else { p = { ...p }; delete p.tint; } } // (review 14 Dec, point 13: any colour of the dark, as #rrggbb)
      const changes = 'darkness' in p || 'tint' in p;
      // with fade (seconds) the windows ease from what is shown right now to the new light
      const fade = p.fade === true ? CHANGE.s : Math.min(120, Math.max(0, Number(p.fade) || 0)); // (true: the one time of changes)
      if (changes && fade) { const cur = Vision.lightNow(L); L.from = { darkness: cur.darkness, tint: cur.tint, t0: Date.now(), s: fade }; }
      else if (changes) delete L.from;
      Object.assign(L, pick(p, ['darkness', 'tint', 'memory', 'mood'])); // (review 14 Dec, second walkthrough: Moths round the lights went; a stored light.moths stays in old files, never read)
      if (changes && !('mood' in p)) L.mood = null;
      L.darkness = Math.min(1, Math.max(0, Number(L.darkness) || 0));
      return { changed: 'all', label: p.mood && p.label ? p.label : null };
    }
    case 'light.forget':
      if (!map.light.seen.length) return { changed: null };
      map.light.seen = [];
      return { changed: 'all', label: 'Explored areas forgotten' };
    // ---------- weather ----------
    case 'weather.set': // older single-preset form, still understood
      return apply(map, 'weather.preset', { name: p.preset, layers: legacyLayers({ preset: p.preset, intensity: p.intensity, wind: p.wind }) }, media);
    case 'weather.preset': { // replace the whole mix; with a fade the old layers fade out while the new ones come in
      const now = Date.now();
      const fade = CHANGE.s > 0;
      for (const L of map.weather.layers) if (!L.dying) L.dying = now;
      if (!fade) map.weather.layers = [];
      map.weather.layers.push(...(p.layers || []).map((q) => weatherLayer({ ...q, id: null }, fade ? now : 0)));
      map.weather.name = String(p.name || (p.layers && p.layers.length ? 'Custom' : 'None')).slice(0, 40);
      return { changed: 'all', label: p.layers && p.layers.length ? `Weather: ${map.weather.name}` : 'Weather off' };
    }
    case 'weather.add': {
      const L = weatherLayer(p, CHANGE.s > 0 ? Date.now() : 0);
      map.weather.layers.push(L);
      map.weather.name = 'Custom';
      return { changed: 'all', selected: L.id };
    }
    case 'weather.update': {
      const L = map.weather.layers.find((x) => x.id === p.id);
      if (!L) return { changed: null };
      // a new speed or direction goes on from where the wind has carried things so far (nothing jumps)
      const now = Date.now();
      const was = FXDATA.wxTravel(L, now / 1000 - FXDATA.TBASE);
      const before = [L.speed, L.dir];
      if ('hidden' in p && !!p.hidden !== !!L.hidden) L.hidAt = now; // (YF6: the TV fades it out or in)
      Object.assign(L, pick(p, WEATHER_KEYS));
      if (L.speed !== before[0] || L.dir !== before[1]) L.anc = { at: now, x: was.x, y: was.y, s: was.s };
      return { changed: 'all' };
    }
    case 'weather.remove': {
      const L = map.weather.layers.find((x) => x.id === p.id && !x.dying);
      if (!L) return { changed: null };
      if (CHANGE.s > 0) L.dying = Date.now(); else map.weather.layers = map.weather.layers.filter((x) => x !== L);
      map.weather.name = 'Custom';
      return { changed: 'all' };
    }

    // ---------- the wind in the living trees (Beta 3.20) ----------
    case 'wind.set': {
      const before = JSON.stringify(map.wind);
      map.wind = cleanWind({ ...map.wind, ...pick(p, ['auto', 'storm', 'dir', 'strength', 'lean', 'branches', 'rustle']) });
      if (JSON.stringify(map.wind) === before) return { changed: null };
      return { changed: 'all' };
    }
    case 'live.set': { // (Beta 3.42) what moves on the map: on or off; (3.46) { fx, set }: one kind of effect's own settings
      const before = JSON.stringify(map.live);
      const next = { ...map.live, ...pick(p, ['on']) };
      if (LIVE_SPEC[p.fx] && p.set && typeof p.set === 'object') next[p.fx] = { ...map.live[p.fx], ...p.set };
      map.live = cleanLive(next);
      if (JSON.stringify(map.live) === before) return { changed: null };
      return { changed: 'all' };
    }
    case 'wind.storm': {
      map.wind = cleanWind({ ...map.wind, storm: 'on' in p ? !!p.on : !map.wind.storm });
      return { changed: 'all', label: map.wind.storm ? 'Storm in the trees' : 'The storm has passed' };
    }

    // ---------- spell areas ----------
    case 'spell.add': {
      const now = Date.now();
      const sp = {
        id: newId('s'), name: String(p.name || 'Spell').slice(0, 60),
        shape: ['sphere', 'cylinder', 'cone', 'line', 'cube', 'aura'].includes(p.shape) ? p.shape : 'sphere',
        x: p.x ?? 0, y: p.y ?? 0, angle: p.angle ?? 0, size: Math.max(1, p.size ?? 20), width: Math.max(1, p.width ?? 5), // (5 Dec 2026: a 2 m area under Cyberpunk RED; sizes are in the ruleset's unit)
        skin: String(p.skin || 'arcane'), mode: p.mode === 'stay' || Number.isFinite(p.rounds) || (Number.isFinite(p.duration) && p.duration > 0) ? 'stay' : 'burst', // (YI4: an area that counts rounds stays)
        squares: p.squares === 'only' ? 'only' : p.squares !== false, attachTo: p.attachTo || null, rounds: Number.isFinite(p.rounds) ? p.rounds : null, hidden: !!p.hidden, // (YI26: placed hidden)
        color: p.color || null, muted: !!p.muted,
        duration: Number.isFinite(p.duration) && p.duration > 0 ? Math.round(p.duration) : null, // rounds; Next round ends it
        t0: now, expires: null,
      };
      if (sp.mode !== 'stay') sp.expires = now + (p.hold ?? 8000);
      if (p.shape === 'cone' && p.cone === 'quarter') sp.cone = 'quarter'; // (5 Dec 2026: the PF2 cone, a quarter circle; kept with the area, whatever the rules later)
      if (Number.isInteger(p.rank) && p.rank >= 0 && p.rank <= 10) sp.rank = p.rank; // (PF2: the spell's rank, shown in the layers list)
      if (sp.duration && sp.rounds == null) sp.rounds = 1;
      if (typeof p.turnOf === 'string' && p.turnOf) sp.turnOf = p.turnOf; // (YI12: cast in a fight: its rounds count on the caster's turn)
      map.spells.push(sp);
      return { changed: 'all', selected: sp.id, label: `${sp.name} cast` };
    }
    case 'spell.update': {
      const sp = map.spells.find((x) => x.id === p.id);
      if (!sp) return { changed: null };
      Object.assign(sp, pick(p, ['x', 'y', 'angle', 'size', 'width', 'skin', 'mode', 'squares', 'attachTo', 'rounds', 'hidden', 'name', 'shape', 'color', 'muted']));
      if ('squares' in p) sp.squares = p.squares === 'only' ? 'only' : !!p.squares; // (25 Dec 2026: false the effect, true both, 'only' the squares alone)
      if ('duration' in p) { sp.duration = Number.isFinite(p.duration) && p.duration > 0 ? Math.round(p.duration) : null; if (sp.duration && sp.rounds == null) sp.rounds = 1; }
      if (sp.mode === 'burst' && !('mode' in p) && Number.isFinite(p.rounds)) { sp.mode = 'stay'; sp.expires = null; } // (YI4: an area that counts rounds stays)
      if ('mode' in p) sp.expires = sp.mode === 'stay' ? null : Date.now() + (p.hold ?? 8000);
      return { changed: 'all' };
    }
    case 'spell.burst': { // play the cast animation again
      const sp = map.spells.find((x) => x.id === p.id);
      if (!sp) return { changed: null };
      sp.t0 = Date.now();
      if (sp.mode === 'burst') sp.expires = sp.t0 + (p.hold ?? 8000);
      return { changed: 'all' };
    }
    case 'spell.remove': {
      const sp = map.spells.find((x) => x.id === p.id);
      if (!sp) return { changed: null };
      map.spells = map.spells.filter((x) => x.id !== p.id);
      return { changed: 'all', label: `${sp.name} removed` };
    }
    case 'spell.clear':
      if (p.lasting) { // (YI30: after a fight: only the areas that stay or count rounds; bursts fade by themselves)
        const n = map.spells.filter((x) => x.mode === 'stay' || x.rounds != null).length;
        if (!n) return { changed: null };
        map.spells = map.spells.filter((x) => !(x.mode === 'stay' || x.rounds != null));
        return { changed: 'all', label: `${n} ${FXDATA.areaWord(n)} cleared` };
      }
      if (!map.spells.length) return { changed: null };
      map.spells = [];
      return { changed: 'all', label: `All ${FXDATA.areaWord()} cleared` }; // (5 Dec 2026, the review: the ruleset's word)

    // ---------- drawings: pen strokes (stay with the map) and text labels ----------
    case 'draw.stroke': {
      let d = map.draw.find((x) => x.id === p.id);
      if (!d) {
        d = { id: p.id || newId('d'), kind: 'pen', color: String(p.color || '#ffffff'), w: Math.max(0.005, Number(p.w) || 0.1), pts: [], hidden: false };
        map.draw.push(d);
      }
      if (d.kind !== 'pen') return { changed: null };
      d.pts.push(...(p.pts || []).map((v) => Math.round(v * 1000) / 1000));
      return { changed: 'all' };
    }
    case 'draw.add': {
      const text = String(p.text || '').trim().slice(0, 200);
      if (!text) return { changed: null };
      const d = { id: newId('d'), kind: 'text', x: p.x ?? 0, y: p.y ?? 0, text, color: String(p.color || '#ffffff'), size: Math.max(0.1, Number(p.size) || 0.5), hidden: !!p.hidden };
      map.draw.push(d);
      return { changed: 'all', selected: d.id, label: 'Label added' };
    }
    case 'draw.update': {
      const d = map.draw.find((x) => x.id === p.id);
      if (!d) return { changed: null };
      if (d.kind === 'text' && p.hidden === true && p.asNote) { // Third Builder (third-marks-tool): a label set to "Only me" in the Marks tool becomes a note (size and colour kept for the way back)
        const m = { id: newId('k'), kind: 'note', x: d.x, y: d.y, color: '#e2b44f', hidden: true, text: d.text, size: d.size, ink: d.color };
        map.draw = map.draw.filter((x) => x !== d);
        map.marks.push(m);
        return { changed: 'all', selected: m.id, label: 'Only you see it now' };
      }
      Object.assign(d, pick(p, ['x', 'y', 'text', 'color', 'size', 'hidden', 'w']));
      return { changed: 'all' };
    }
    case 'draw.remove': {
      const ids = new Set(p.ids || [p.id]);
      const before = map.draw.length;
      map.draw = map.draw.filter((d) => !ids.has(d.id));
      const n = before - map.draw.length;
      return n ? { changed: 'all', label: n === 1 ? 'Erased' : `${n} drawings erased` } : { changed: null };
    }
    case 'draw.clear': { // (Third Builder (third-marks-tool): kinds: only these, e.g. Sketch clears only pen lines)
      const keep = p.kinds ? map.draw.filter((d) => !p.kinds.includes(d.kind)) : [];
      if (keep.length === map.draw.length) return { changed: null };
      map.draw = keep;
      return { changed: 'all', label: 'Drawings cleared' };
    }

    // ---------- marks: pins, crosses, numbered dots, counters, GM notes ----------
    case 'mark.add': {
      const kind = MARK_KINDS.includes(p.kind) || p.kind === 'jack' || p.kind === 'sec' ? p.kind : 'pin';
      const m = { id: newId('k'), kind, x: p.x ?? 0, y: p.y ?? 0, color: String(p.color || '#e3963e'), hidden: !!p.hidden };
      if (kind === 'jack') Object.assign(m, { color: '#4fd6ff', hidden: true, title: short(p.title, 40) || jackName(map), floors: Array.isArray(p.floors) && p.floors.length ? p.floors.slice(0, JACK_MAX).map(jackFloor) : rollFloors(6), runner: null, floor: 1, view: false, diff: 'standard', runners: [], meat: false }); // (6 Dec 2026)
      if (kind === 'sec') { // (7 Dec 2026: a security device; the TV showed it only in the NET. 8 Dec: a piece of its own on both screens, hidden until revealed; cover is seen at once)
        const sec = SEC_KINDS.includes(p.sec) ? p.sec : 'camera';
        Object.assign(m, { color: '#ff2e3a', sec, a: ((Math.round(num(p.a, (SECD.of(sec) || {}).beam ? 0 : 90)) % 360) + 360) % 360, sz: 1 }, SECD.fresh(sec));
        secSet(m, { ...p, fire: false });
      }
      if (kind === 'dot') m.n = Number.isFinite(p.n) ? p.n : Math.max(0, ...map.marks.filter((x) => x.kind === 'dot').map((x) => x.n || 0)) + 1;
      if (kind === 'counter') Object.assign(m, { label: String(p.label || 'Counter').slice(0, 40), value: Math.round(num(p.value, 0)), auto: ['up', 'down'].includes(p.auto) ? p.auto : null });
      if (kind === 'note') m.text = String(p.text || '').slice(0, 600);
      if (kind === 'note' && p.size) Object.assign(m, { size: Math.max(0.1, Number(p.size) || 0.5), ink: String(p.ink || '#ffffff') }); // (Third Builder (third-marks-tool): a label made for Only me)
      if ((kind === 'pin' || kind === 'x' || kind === 'dot') && p.text) m.text = short(p.text, 80); // (Third Builder (third-marks-tool): a pin, cross or number can say something)
      if (kind === 'place') Object.assign(m, { style: PLACE_STYLES.includes(p.style) ? p.style : 'medallion', icon: placeIcon(p.icon), title: short(p.title, 60) || 'New place', sub: short(p.sub, 80), to: typeof p.to === 'string' ? p.to : null, note: String(p.note || '').slice(0, 600), ho: p.ho && p.ho.path && media ? media(String(p.ho.path)) : null });
      if (kind === 'route') { Object.assign(m, { title: short(p.title, 60), pts: [r3(m.x), r3(m.y)], look: 'dash', width: 2, arrow: true, round: true, walked: 0 }); routeLook(m, p); }
      map.marks.push(m);
      const what = m.text && kind !== 'note' ? m.text : { pin: 'Pin', x: 'Cross', dot: `Marker ${m.n}`, counter: m.label, note: 'Note', place: m.title, route: 'Route', jack: 'Jack-in point', sec: (SECD.of(m.sec) || { label: 'Security' }).label }[kind];
      return { changed: 'all', selected: m.id, label: `${what} added` };
    }
    case 'mark.update': {
      const m = map.marks.find((x) => x.id === p.id);
      if (!m) return { changed: null };
      if (m.kind === 'note' && p.hidden === false && p.asLabel) { // Third Builder (third-marks-tool): a note put on the table from the Marks tool becomes a label (with its size and colour if it was one)
        const d = { id: newId('d'), kind: 'text', x: m.x, y: m.y, text: short(m.text, 200) || 'Note', color: String(m.ink || '#ffffff'), size: Math.max(0.1, Number(m.size) || 0.5), hidden: false };
        map.marks = map.marks.filter((x) => x !== m);
        map.draw.push(d);
        return { changed: 'all', selected: d.id, label: 'On the table now' };
      }
      const was = { x: m.x, y: m.y };
      if ('value' in p) zeroRounds.delete(m);
      Object.assign(m, pick(p, ['x', 'y', 'color', 'label', 'value', 'auto', 'text', 'hidden', 'n']));
      if ('text' in p && m.kind !== 'note') m.text = short(p.text, 80); // (Third Builder (third-marks-tool))
      if (m.kind === 'counter') { m.value = Math.round(num(m.value, 0)); if (!['up', 'down'].includes(m.auto)) m.auto = null; }
      if (m.kind === 'place') {
        if ('title' in p) m.title = short(p.title, 60) || m.title;
        if ('style' in p && PLACE_STYLES.includes(p.style)) m.style = p.style; // (Beta 3.12: how it looks: a medallion, a diamond or a pin; and its icon)
        if ('icon' in p) m.icon = placeIcon(p.icon);
        if ('sub' in p) m.sub = short(p.sub, 80);
        if ('to' in p) m.to = typeof p.to === 'string' ? p.to : null;
        if ('note' in p) m.note = String(p.note || '').slice(0, 600);
        if ('ho' in p) m.ho = p.ho && p.ho.path && media ? media(String(p.ho.path)) : null; // (a handout from the library: it travels with the campaign)
      }
      if (m.kind === 'sec') {
        if (SEC_KINDS.includes(p.sec) && p.sec !== m.sec) { m.sec = p.sec; for (const k of ['st', 'hp', 'hpMax', 'mat', 'thick', 'len', 'weapon']) delete m[k]; Object.assign(m, SECD.fresh(p.sec), { hidden: m.hidden }); } // (another piece: its own state and HP)
        if (Number.isFinite(Number(p.a))) m.a = ((Math.round(Number(p.a)) % 360) + 360) % 360;
        secSet(m, p);
      }
      if (m.kind === 'jack') { // (6 Dec 2026) its floors, the runner, the floor, the NET shown without a turn order
        const now = Date.now();
        if ('title' in p) m.title = short(p.title, 40) || m.title;
        // (7 Dec 2026) several runners in one architecture, each on a floor of their own and in Meatspace or Netspace.
        // m.runner, m.floor and m.meat are the one the GM follows; m.runners has all of them. who: another one of them
        if (!Array.isArray(m.runners)) m.runners = m.runner ? [{ id: m.runner, floor: m.floor, meat: !!m.meat }] : [];
        const sync = () => { const e = m.runners.find((x) => x.id === m.runner); if (e) { e.floor = m.floor; e.meat = !!m.meat; } };
        const take = (e) => { m.runner = e.id; m.floor = e.floor; m.meat = !!e.meat; m.at = now; };
        const fresh = () => { for (const f of m.floors) { delete f.seen; delete f.dead; delete f.deadAt; delete f.done; delete f.rez; } };
        const allOut = () => { m.outAt = now; m.view = false; m.meat = false; m.runner = null; m.runners = []; m.floor = 1; }; // (jacked out: the next run starts at the top again; audit YJ21: what was cracked, read, taken over and derezzed stays, until "Reset the run")
        if (p.reset === true) fresh();
        if (typeof p.diff === 'string' && JACK_DIFF[p.diff]) { const was = JACK_DIFF[m.diff] || 8; m.diff = p.diff; for (const f of m.floors) if (JACK_DVK.includes(f.k) && (!f.dv || f.dv === was)) f.dv = JACK_DIFF[p.diff]; } // (audit YJ9: a DV set by hand on one floor stays; only those at the old one follow)
        if (Number.isFinite(p.roll)) { m.floors = rollFloors(p.roll, Math.random, m.diff); m.floor = Math.min(m.floor, m.floors.length); }
        if (Array.isArray(p.floors) && p.floors.length) {
          const old = m.floors;
          m.floors = p.floors.slice(0, JACK_MAX).map((f, i) => {
            const o = jackFloor(f);
            if (o.dead && !(old[i] && old[i].dead)) o.deadAt = now; // (Black ICE broken now: the TV shatters it once)
            if (JACK_DVK.includes(o.k) && !o.dv) o.dv = JACK_DIFF[m.diff] || 8;
            return o;
          });
          m.floor = Math.max(1, Math.min(m.floor, m.floors.length));
        }
        for (const e of m.runners) e.floor = Math.max(1, Math.min(m.floors.length, e.floor || 1));
        if ('runner' in p) {
          const r = typeof p.runner === 'string' && map.layers.some((l) => l.id === p.runner) ? p.runner : null;
          if (!r) { if (m.runner) allOut(); } else if (r !== m.runner) {
            sync();
            let e = m.runners.find((x) => x.id === r);
            if (!e && m.runners.length < JACK_RUNNERS) { e = { id: r, floor: 1, meat: false }; m.runners.push(e); m.since = now; } // (a new runner jacks in at the top)
            if (e) take(e);
          }
        }
        if (typeof p.out === 'string') { // one runner jacks out; the last one ends the run
          const i = m.runners.findIndex((x) => x.id === p.out);
          if (i >= 0) { sync(); m.runners.splice(i, 1); if (m.runner === p.out) { if (m.runners.length) take(m.runners[0]); else allOut(); } }
        }
        const who = typeof p.who === 'string' && p.who !== m.runner ? m.runners.find((x) => x.id === p.who) || null : null;
        if (Number.isFinite(p.floor)) { const f = Math.max(1, Math.min(m.floors.length, Math.round(p.floor))); if (who) who.floor = f; else if (f !== m.floor) { m.floor = f; m.at = now; } }
        if ('meat' in p) { if (who) who.meat = !!p.meat; else m.meat = !!p.meat; }
        if ('view' in p) m.view = !!p.view;
        sync();
        m.hidden = true;
      }
      if (m.kind === 'route') {
        if ('title' in p) m.title = short(p.title, 60);
        routeLook(m, p);
        // moved by its label: the whole route goes along
        const dx = m.x - was.x; const dy = m.y - was.y;
        if (dx || dy) { for (let i = 0; i < m.pts.length; i += 2) { m.pts[i] = r3(m.pts[i] + dx); m.pts[i + 1] = r3(m.pts[i + 1] + dy); } Object.assign(m, routeMid(m.pts)); }
      }
      return { changed: 'all' };
    }
    case 'atlasmap.set': atlasMapSet(map, p); return { changed: 'all' }; // (Beta 3.12)
    case 'mark.route': { // (Beta 3.11) a route grows by a point, or loses its last one (back: true). (Beta 3.14) One of its points is moved (at: which one), a point is put in before one (insert: which one), or one is taken out (remove)
      const m = map.marks.find((x) => x.id === p.id && x.kind === 'route');
      if (!m) return { changed: null };
      const n = m.pts.length / 2; const idx = (v) => (Number.isInteger(v) && v >= 0 && v < n ? v : -1);
      const pos = () => [r3(num(p.x, 0)), r3(num(p.y, 0))];
      let label = 'Route drawn';
      if (p.back) { if (m.pts.length <= 2) return { changed: null }; m.pts.length -= 2; label = 'Route shortened'; }
      else if ('at' in p) { const i = idx(p.at); if (i < 0) return { changed: null }; [m.pts[i * 2], m.pts[i * 2 + 1]] = pos(); label = 'Route changed'; }
      else if ('remove' in p) { const i = idx(p.remove); if (i < 0 || n <= 2) return { changed: null }; m.pts.splice(i * 2, 2); label = 'Route changed'; }
      else if ('insert' in p) { const i = Number.isInteger(p.insert) && p.insert >= 0 && p.insert <= n ? p.insert : -1; if (i < 0 || m.pts.length >= 400) return { changed: null }; m.pts.splice(i * 2, 0, ...pos()); label = 'Route changed'; }
      else { if (m.pts.length >= 400) return { changed: null }; m.pts.push(...pos()); }
      Object.assign(m, routeMid(m.pts)); // (its label stands at its middle)
      return { changed: 'all', label };
    }
    case 'mark.remove': {
      const m = map.marks.find((x) => x.id === p.id);
      if (!m) return { changed: null };
      map.marks = map.marks.filter((x) => x.id !== p.id);
      return { changed: 'all', label: m.kind === 'note' ? 'Note removed' : m.kind === 'counter' ? `${m.label} removed` : m.kind === 'place' ? `${m.title} removed` : m.kind === 'route' ? 'Route removed' : m.kind === 'jack' ? 'Jack-in point removed' : m.kind === 'sec' ? `${(SECD.of(m.sec) || { label: 'Piece' }).label} removed` : 'Marker removed' }; // (audit YJ29: the Delete key names the piece, as More, Remove does)
    }
    case 'mark.clear': {
      if (Array.isArray(p.ids)) { // (audit YJ28: Tactical's Clear: the pieces of one chip, in one step)
        const ids = new Set(p.ids); const n0 = map.marks.length;
        map.marks = map.marks.filter((m) => !ids.has(m.id));
        return map.marks.length === n0 ? { changed: null } : { changed: 'all', label: 'Pieces removed' };
      }
      const kinds = new Set(p.kinds || MARK_KINDS);
      const before = map.marks.length + map.draw.length;
      // (UI audit VF6: p.shown: only what is on the table goes; the GM's own notes and "Only me" marks stay)
      map.marks = map.marks.filter((m) => !(kinds.has(m.kind) && !(p.shown && (m.kind === 'note' || m.hidden))));
      if (p.labels) map.draw = map.draw.filter((d) => !(d.kind === 'text' && !(p.shown && d.hidden))); // (Third Builder (third-marks-tool): the Marks tool's one Clear takes the labels too)
      return map.marks.length + map.draw.length === before ? { changed: null } : { changed: 'all', label: p.labels ? 'Marks cleared' : 'Markers cleared' };
    }

    // ---------- Beta 3.22: Oldschool maps: the drawing ----------
    case 'os.add': { // one thing drawn (or erased): p.item, or several: p.items (Beta 3.23: with doors, a ready-made piece)
      if (!map.os) return { changed: null };
      let list = (p.items || [p.item]).map(cleanOsItem).filter(Boolean);
      if (!list.length) return { changed: null };
      if (list.some(osCounts) && osTooBig(map, [...map.os.items, ...list])) return { changed: null, tooBig: OS_MAX }; // (a drawn map's maximum size)
      // Speed 3 (WC7): Erase only added a hole on top, so a room drawn, erased and drawn again stayed in the drawing
      // three times, for good. What lies wholly inside an erasing box or circle shows nowhere: it leaves the drawing,
      // and a hole that then has nothing left to erase is not kept either.
      const n0 = map.os.items.length;
      for (const cut of list) if (cut.kind === 'cut') map.os.items = dropCovered(map.os.items, cut, (map.grid && map.grid.size) || 1);
      const gone = n0 - map.os.items.length;
      if (gone) list = list.filter((cut) => cut.kind !== 'cut' || !(cut.shape === 'rect' || cut.shape === 'round') || map.os.items.some((it) => osTouch(it, cut, (map.grid && map.grid.size) || 1)));
      if (!list.length) { syncGround(map); return { changed: 'all', label: 'Erased' }; }
      map.os.items.push(...list);
      for (const it of list) if (it.kind === 'live' && it.fx === 'none' && it.shape !== 'fill') { // (YH11: Draw → Style's Erase takes what Effects painted there too)
        const st = groundStrokes(it, (map.grid && map.grid.size) || 1)[0];
        if (st) cutRegions(map, { ...st, sid: `os-${it.id}`, cut: true, ...(st.poly ? { r: 0 } : {}) }, DRAW_LIKE);
      }
      if (Array.isArray(p.doors) && p.doors.length) map.os.doors.push(...cleanOs({ doors: p.doors.slice(0, 200).map((d) => ({ ...d, id: newId('od') })) }).doors);
      const k = list[list.length - 1].kind;
      syncGround(map);
      return { changed: 'all', selected: list[list.length - 1].id, label: k === 'cut' ? 'Erased' : k === 'line' ? 'Wall drawn' : k === 'pillar' ? 'Pillar placed' : k === 'stairs' ? 'Stairs placed' : k === 'ground' ? 'Ground drawn' : k === 'paint' ? 'Floor painted' : k === 'live' ? (list[list.length - 1].fx === 'none' ? 'Effect erased' : `${list[list.length - 1].fx[0].toUpperCase()}${list[list.length - 1].fx.slice(1)} drawn`) : 'Floor drawn' };
    }
    case 'os.update': { // an area's tile, edge, material or level; any item's points
      if (!map.os) return { changed: null };
      const i = map.os.items.findIndex((x) => x.id === p.id);
      if (i < 0) return { changed: null };
      const mixing = 'mixW' in p || 'mixU' in p || 'mixT' in p ? { mix: undefined } : {}; // (a 3.26 floor set anew)
      const next = cleanOsItem({ ...map.os.items[i], ...mixing, ...('edge' in p && p.edge !== map.os.items[i].edge ? { ew: null } : {}), ...pick(p, ['tile', 'edge', 'mat', 'ew', 'face', 'level', 'pts', 'r', 'w', 'h', 'round', 'dir', 'preset', 'mixW', 'mixU', 'mixT']), id: p.id });
      if (!next || JSON.stringify(next, noWas) === JSON.stringify(cleanOsItem(map.os.items[i]), noWas)) return { changed: null }; // (26 Dec 2026: the same again is no undo step)
      if (('pts' in p || 'r' in p || 'w' in p) && osTooBig(map, map.os.items.map((x, n) => (n === i ? next : x)))) return { changed: null, tooBig: OS_MAX }; // (a drawn map's maximum size)
      map.os.items[i] = next;
      syncGround(map);
      return { changed: 'all', label: p.label || null };
    }
    case 'os.remove': {
      if (!map.os) return { changed: null };
      const ids = new Set([p.id, ...(p.ids || [])]);
      const n = map.os.items.length + map.os.doors.length;
      map.os.items = map.os.items.filter((x) => !ids.has(x.id));
      map.os.doors = map.os.doors.filter((x) => !ids.has(x.id));
      syncGround(map);
      return n !== map.os.items.length + map.os.doors.length ? { changed: 'all', label: 'Removed' } : { changed: null };
    }
    case 'os.door': { // a door, secret door or window on a drawn wall (the segment it covers)
      if (!map.os) return { changed: null };
      // (26 Dec 2026) p.id: one that is there moves (Draw: dragged along its wall), see osDoorTo
      const i = p.id ? map.os.doors.findIndex((x) => x.id === p.id) : -1; if (p.id && i < 0) return { changed: null };
      const d = cleanOs({ doors: [i < 0 ? { ...p, id: newId('od') } : { ...map.os.doors[i], ...pick(p, ['x1', 'y1', 'x2', 'y2']) }] }).doors[0];
      if (!d) return { changed: null };
      if (i >= 0) {
        if (!osDoorTo(map, i, d)) return { changed: null };
        return { changed: 'all', label: d.kind === 'window' ? 'Window moved' : d.door === 2 ? 'Secret door moved' : 'Door moved' };
      }
      if (Array.isArray(p.replace)) { const gone = new Set(p.replace); map.os.doors = map.os.doors.filter((x) => !gone.has(x.id)); } // (Beta 3.33: the doors it lies over)
      map.os.doors.push(d);
      return { changed: 'all', label: d.kind === 'window' ? 'Window added' : d.door === 2 ? 'Secret door added' : 'Door added' };
    }
    // (1 Jan 2027, Glinn: walls that were placed can be changed) what a drag in Draw moved, in one undo step: items [{ id, pts }],
    // the doors in them (doors: [{ id, x1, y1, x2, y2 }], gone: no room for them any more) and the lights on them
    // (renderer/oldschool-pick.js works out which)
    case 'os.move': {
      if (!map.os || !Array.isArray(p.items)) return { changed: null };
      const to = new Map(p.items.filter((x) => x && Array.isArray(x.pts)).map((x) => [x.id, x.pts])); let n = 0; let bad = false;
      const items = map.os.items.map((x) => { if (!to.has(x.id)) return x; const q = cleanOsItem({ ...x, pts: to.get(x.id) }); if (!q || q.pts.length !== to.get(x.id).length) { bad = true; return x; } if (JSON.stringify(q.pts) !== JSON.stringify(x.pts)) n++; return q; });
      if (bad || !n) return { changed: null };
      if (osTooBig(map, items)) return { changed: null, tooBig: OS_MAX }; // (a drawn map's maximum size)
      map.os.items = items;
      for (const q of p.doors || []) { const i = map.os.doors.findIndex((x) => x.id === q.id); const d = i < 0 ? null : cleanOs({ doors: [{ ...map.os.doors[i], ...pick(q, ['x1', 'y1', 'x2', 'y2']) }] }).doors[0]; if (d) osDoorTo(map, i, d); }
      if (Array.isArray(p.gone) && p.gone.length) { const gone = new Set(p.gone); map.os.doors = map.os.doors.filter((x) => !gone.has(x.id)); }
      for (const q of p.lights || []) { const f = map.fx.find((x) => x.id === q.id && x.holder); if (f && [q.x, q.y].every(Number.isFinite)) { f.x = r3(q.x); f.y = r3(q.y); if (Number.isFinite(q.rotation)) f.rotation = ((Math.round(q.rotation) % 360) + 360) % 360; } }
      syncGround(map);
      return { changed: 'all', label: short(p.label || 'Wall moved', 60) };
    }
    case 'os.set': { // the map's sun (where the light comes from), and whether walls for sight follow the drawing
      if (!map.os) return { changed: null };
      const was = JSON.stringify([map.os.sun, map.os.sight, map.os.shadowLen, map.os.shadowAll]);
      if ('sun' in p) map.os.sun = Math.round(osNum(p.sun, 135, 0, 359));
      if ('sight' in p) map.os.sight = !!p.sight;
      if ('shadows' in p) map.os.shadowLen = SHADOW_LEN[p.shadows] ?? 0.35; // (Beta 3.25; 3.35: a length now)
      if ('shadowLen' in p) map.os.shadowLen = r3(osNum(p.shadowLen, 0.35, 0, 1));
      if ('shadowAll' in p) map.os.shadowAll = r3(osNum(p.shadowAll, 0, 0, 1));
      if (was === JSON.stringify([map.os.sun, map.os.sight, map.os.shadowLen, map.os.shadowAll])) return { changed: null }; // (Speed 1, WA6: the same value again is no change: no state, no undo step)
      return { changed: 'all' };
    }
    case 'os.start': { // (YC13) an empty map (no picture, nothing drawn) becomes a drawn map, as Add map → Oldschool makes one
      if (map.os || map.bg) return { changed: null };
      map.os = defaultOs(); map.grid = { ...map.grid, show: false };
      return { changed: 'all', label: 'A drawn map' };
    }
    // (1 Jan 2027, Glinn: "Load UVTT file -> Fill sections based on walls") Draw over a map that has a picture: the picture
    // becomes the drawing's Ground, once and right where it lay; its walls, doors, lights and tokens stay
    case 'os.over': {
      if (map.os || !map.bg || map.bg.kind !== 'image' || map.bg.rotation || !(p.w > 0) || ![p.x, p.y].every(Number.isFinite)) return { changed: null };
      const { path, rel, name } = map.bg;
      map.ground = { ...(path ? media(path) : { rel, name }), kind: 'picture', once: true, w: r4g(p.w), x: r4g(p.x), y: r4g(p.y) };
      map.bg = null; map.os = defaultOs();
      return { changed: 'all', label: 'Draw over the map' };
    }
    // The bucket: floors (items), the wall lines (lines) and doors made of the map's own walls that stand round them. take:
    // [{ id, a, b, door }]: that wall from a to b (shares of it) is drawn from now on, the rest of it stays as it was. Until
    // the picture is made it goes on as a wall of the drawing's (os), so sight never opens in between; a door keeps its name
    // and whether it stands open or is locked. drop: the bucket's own floors from before in the same rooms
    case 'os.fill': {
      if (!map.os) return { changed: null };
      const floors = (p.items || []).map(cleanOsItem).filter(Boolean); if (!floors.length) return { changed: null };
      const drop = new Set(p.drop || []); const next = [...map.os.items.filter((x) => !drop.has(x.id)), ...floors, ...(p.lines || []).map(cleanOsItem).filter(Boolean)];
      if (osTooBig(map, next)) return { changed: null, tooBig: OS_MAX };
      const take = new Map(); for (const q of p.take || []) if (q && q.b > q.a) { if (!take.has(q.id)) take.set(q.id, []); take.get(q.id).push(q); }
      const doors = []; const plan = [];
      map.walls = map.walls.flatMap((w) => {
        const T = take.get(w.id); if (!T || w.os) return [w];
        if (w.door || w.kind === 'window') { const d = cleanOs({ doors: [{ id: newId('od'), x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, door: w.door, kind: w.kind, ...(w.thru ? { leaf: 'portcullis' } : {}) }] }).doors[0]; doors.push(d); return [{ ...w, os: `d${d.id}` }]; }
        const out = []; let at = 0; const piece = (a, b, more) => { const q = wallOf([w.x1 + (w.x2 - w.x1) * a, w.y1 + (w.y2 - w.y1) * a, w.x1 + (w.x2 - w.x1) * b, w.y1 + (w.y2 - w.y1) * b], 0, w.kind); if (q) out.push({ ...q, ...(a <= 0 && b >= 1 ? { id: w.id } : {}), ...more }); };
        for (const q of T.sort((x, y) => x.a - y.a)) { const a = Math.max(at, Math.min(1, q.a)); const b = Math.max(a, Math.min(1, q.b)); if (a > at) piece(at, a); if (b > a) { piece(a, b, { os: `f${newId('w')}` }); plan.push([w.x1 + (w.x2 - w.x1) * a, w.y1 + (w.y2 - w.y1) * a, w.x1 + (w.x2 - w.x1) * b, w.y1 + (w.y2 - w.y1) * b].map(r3)); } at = b; }
        if (at < 1) piece(at, 1);
        return out;
      });
      for (const q of p.back || []) { const w = wallOf(q, 0); if (w) map.walls.push(w); } // (walls that rock stood for, when its floor gets an edge that stops no sight)
      if (plan.length) map.os.plan = [...(map.os.plan || []), ...plan].slice(-20000);
      map.os.items = next; map.os.doors = [...map.os.doors, ...doors];
      syncGround(map);
      return { changed: 'all', label: floors.length === 1 ? 'Floor filled' : `${floors.length} floors filled` };
    }
    case 'os.clear': {
      if (!map.os || (!map.os.items.length && !map.os.doors.length)) return { changed: null };
      map.os.items = []; map.os.doors = []; delete map.os.cut; delete map.os.plan; delete map.os.turn; // (YH5: a new drawing: nothing of it was changed by hand yet)
      syncGround(map);
      return { changed: 'all', label: 'Drawing cleared' };
    }
    // the GM screen made the picture of the drawing: it becomes the map's picture, and its outlines the walls for sight
    // (doors keep whether they are open). Not an undo step of its own: undo brings the drawing back, and it is made again.
    case 'os.result': {
      if (!map.os) return { changed: null };
      if (p.bg) {
        map.bg = { ...media(p.bg.path), kind: 'image', x: r4g(p.bg.x), y: r4g(p.bg.y), scale: p.bg.scale, nw: p.bg.nw, nh: p.bg.nh, volume: 0, rate: 1, os: String(p.hash || '') };
        if (Array.isArray(p.ids)) map.bg.osIds = p.ids.map(String).slice(0, 200000); // (Beta 3.23) what the picture already shows (the TV inks the rest). (Speed 9, WI4: it was cut at 5000, and the windows now get only what it does not show: main, bgForWindow)
        // (Beta 3.25) the sharp tiles on top of the picture: P dots a square, ts squares across, at whole squares from
        // the grid's origin (c, r)
        if (p.bg.live) map.bg.live = { ...media(p.bg.live), ...(p.bg.liveKey ? { key: String(p.bg.liveKey).slice(0, 40) } : {}) }; // (Beta 3.42) where its living tiles lie; (WC2) key: what is in it
        if (p.bg.sharp && p.bg.sharp.P > 0 && p.bg.sharp.ts > 0 && Array.isArray(p.bg.sharp.tiles)) map.bg.sharp = { P: p.bg.sharp.P, ts: p.bg.sharp.ts, tiles: p.bg.sharp.tiles.map((t) => ({ c: t.c, r: t.r, h: t.h, ...media(t.path) })) };
      }
      else if (p.empty) map.bg = null;
      if (Array.isArray(p.walls)) {
        const was = new Map(map.walls.filter((w) => w.os).map((w) => [w.os, w]));
        map.walls = map.walls.filter((w) => !w.os);
        const cut = new Set(map.os.cut || []); // (YH5)
        if (map.os.sight) {
          for (const q of p.walls) {
            const w = wallOf(q.c || q, q.door || 0, q.kind, q.thru);
            if (!w) continue;
            w.os = String(q.key || w.id);
            if (cut.has(w.os)) continue;
            if (Array.isArray(q.bk) && q.bk.length === 2 && !w.door) w.bk = q.bk.map((v) => r3(Math.min(1000, Math.max(0, Number(v) || 0)))); // (how deep what is built lies behind it, left and right: the fog can uncover that, vision.js)
            const old = was.get(w.os);
            if (old && old.hand) { w.door = old.door; if (old.thru) w.thru = true; else delete w.thru; if (old.kind) w.kind = old.kind; else delete w.kind; delete w.os; map.os.cut = [...(map.os.cut || []), q.key].slice(-5000); } // (26 Dec 2026: a door the GM had changed by hand, dragged in Draw)
            if (old) { w.id = old.id; if (w.door || w.kind === 'window') { w.open = !!old.open; if (old.shut) w.shut = true; if (old.locked && w.door) w.locked = true; } }
            map.walls.push(w);
          }
          wallLightsFollow(map); // (Beta 3.54: a wall light goes with its wall)
        }
      }
      return { changed: 'all' };
    }

    // ---------- walls, doors and line of sight ----------
    case 'wall.add': { // one or more segments [x1, y1, x2, y2] (a chain of walls, a room, a door)
      const door = p.door === 2 ? 2 : p.door ? 1 : 0;
      const added = [];
      for (const q of p.segs || []) {
        const w = wallOf(q, door, p.kind, p.thru);
        if (w) { map.walls.push(w); added.push(w); }
      }
      if (!added.length) return { changed: null };
      const mine = new Set(added.map((w) => w.id));
      for (const w of added) { joinAt(map, w.x1, w.y1, mine); joinAt(map, w.x2, w.y2, mine); } // (Prototype 14: T-joints)
      return { changed: 'all', selected: added[added.length - 1].id, label: door ? (door === 2 ? 'Secret door added' : 'Door added') : null, walls: added.map((w) => w.id) };
    }
    case 'wall.update': {
      const w = map.walls.find((x) => x.id === p.id);
      if (!w) return { changed: null };
      if (wallEdit(p)) osCut(map, [w]); // (YH5)
      const was = w.door;
      updateWall(w, p);
      if (w.door && !was) doorThrough(map, w);
      return { changed: 'all' };
    }
    case 'wall.many': { // moving a corner moves every wall that meets there
      let n = 0;
      for (const q of p.patches || []) { const w = map.walls.find((x) => x.id === q.id); if (w) { if (wallEdit(q)) osCut(map, [w]); updateWall(w, q); n++; } } // (YH5)
      if (n) map.walls = map.walls.filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) >= 0.01); // (bug hunt DR6, 30 Nov 2026: a corner dragged onto the wall's other corner left a wall of no length in the map)
      return n ? { changed: 'all' } : { changed: null };
    }
    case 'wall.remove': {
      const ids = new Set(p.ids || [p.id]);
      const before = map.walls.length;
      osCut(map, map.walls.filter((w) => ids.has(w.id))); // (YH5)
      map.walls = map.walls.filter((w) => !ids.has(w.id));
      const n = before - map.walls.length;
      return n ? { changed: 'all', label: n === 1 ? 'Wall removed' : `${n} walls removed` } : { changed: null };
    }
    case 'wall.clear':
      if (!map.walls.length) return { changed: null };
      osCut(map, map.walls); // (YH5)
      map.walls = [];
      return { changed: 'all', label: 'All walls removed' };
    case 'wall.door': { // open or close a door (Beta 3.1: or a window: closed it stops sight and light, open it lets them through)
      const w = map.walls.find((x) => x.id === p.id && (x.door || x.kind === 'window'));
      if (!w) return { changed: null };
      if (!w.door) {
        const open = 'open' in p ? !!p.open : !!w.shut;
        if (open) delete w.shut; else w.shut = true;
        return { changed: 'all', label: open ? 'Window opened' : 'Window closed' };
      }
      if (w.locked && !('open' in p)) return { changed: null }; // (1 Jan 2027: a locked door only opens when told to, never by a switch)
      w.open = 'open' in p ? !!p.open : !w.open;
      if (w.open) delete w.locked;
      return { changed: 'all', label: w.open ? 'Door opened' : 'Door closed' };
    }
    case 'wall.split': { // put a door into a wall: the wall keeps its two ends, the door sits in between
      const w = map.walls.find((x) => x.id === p.id);
      if (!w || w.door) return { changed: null };
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      const t0 = Math.max(0, Math.min(1, Number(p.t0))); const t1 = Math.max(0, Math.min(1, Number(p.t1)));
      if (!(L > 0) || !(t1 - t0 > 0.01)) return { changed: null };
      osCut(map, [w]); // (YH5: the drawn wall with his door in it is his own now)
      const at = (t) => [w.x1 + (w.x2 - w.x1) * t, w.y1 + (w.y2 - w.y1) * t];
      const [ax, ay] = at(t0); const [bx, by] = at(t1);
      const i = map.walls.indexOf(w);
      const parts = [];
      if (t0 * L > 0.02) parts.push(Object.assign(wallOf([w.x1, w.y1, ax, ay], 0, w.kind), w.shut ? { shut: true } : {}));
      const d = wallOf([ax, ay, bx, by], p.door === 2 ? 2 : 1, null, p.thru);
      parts.push(d);
      if ((1 - t1) * L > 0.02) parts.push(Object.assign(wallOf([bx, by, w.x2, w.y2], 0, w.kind), w.shut ? { shut: true } : {}));
      if (w.file) for (const q of parts) if (q) q.file = true; // (bug hunt SV9, 30 Nov 2026: a wall that came with the picture's walls file still turns with the picture when a door is put into it)
      map.walls.splice(i, 1, ...parts.filter(Boolean));
      rehang(map, w.id, parts);
      doorThrough(map, d);
      return { changed: 'all', selected: d.id, label: p.door === 2 ? 'Secret door added' : 'Door added' };
    }
    case 'wall.import': // walls (and lights) from a file, already in map inches
      if (p.replace) { osCut(map, map.walls); map.walls = []; map.fx = map.fx.filter((f) => !f.imported); } // a new walls file replaces what an older one brought (audit 25 Dec 2026: osCut as in wall.clear, or a drawn map's own walls come back with its next picture)
      for (const q of p.walls || []) { const w = wallOf(q, q[4] || 0, null, q[6]); if (w) { if (q[5]) w.open = true; w.file = true; map.walls.push(w); } }
      for (const L of p.lights || []) map.fx.push({ id: newId('x'), kind: 'light', preset: 'light', x: L.x, y: L.y, r: 1, color: L.color || '#ffd9a0', intensity: L.intensity ?? 1, hidden: false, attachTo: null, density: 1, speed: 1, bright: L.bright, dim: L.dim, flicker: false, imported: true });
      if (p.grid) { const wasHex = Geom.isHex(map.grid); Object.assign(map.grid, pick(p.grid, ['type', 'size', 'angle', 'ox', 'oy']), { file: true }); if (map.os && Geom.isHex(map.grid) !== wasHex) swapFloors(map.os, !wasHex); } // (4.1: the floors as in grid.update)
      if (p.bg && map.bg) Object.assign(map.bg, pick(p.bg, ['x', 'y', 'scale', 'span']));
      map.vision.on = true;
      return { changed: 'all', label: p.label || `${(p.walls || []).length} walls loaded` };
    case 'vision.update':
      Object.assign(map.vision, pick(p, ['on', 'dim', 'rock', 'toks']));
      if (map.vision.toks) map.vision.toks = true; else delete map.vision.toks; // (tokens out of sight stay on the TV)
      map.vision.on = !!map.vision.on;
      map.vision.dim = Math.min(1, Math.max(0, num(map.vision.dim, 0.5)));
      if (map.vision.rock != null) map.vision.rock = Math.round(Math.min(4, Math.max(0, num(map.vision.rock, 2.5))) * 4) / 4; // (squares of rock uncovered behind a wall in sight; 0: none; not set: 2.5)
      return { changed: 'all' };

    // (YL32) the murmur of painted crowds and traffic: the map's own mute and volume (1: as it comes)
    case 'fx.murmur': {
      if (!['crowd', 'traffic'].includes(p.which)) return { changed: null };
      const o = { ...((map.murmur || {})[p.which]) };
      if ('volume' in p) o.vol = Math.round(Math.min(1, Math.max(0, num(p.volume, 1))) * 100) / 100;
      if ('muted' in p) { if (p.muted) o.muted = true; else delete o.muted; }
      map.murmur = { ...map.murmur, [p.which]: o };
      return { changed: 'all', label: 'muted' in p ? `${p.which === 'crowd' ? 'Crowd' : 'Traffic'} ${p.muted ? 'muted' : 'unmuted'}` : null };
    }

    // (Map sounds) who hears the placed sounds (the heroes, one of them, the table's view), and one volume and mute for all
    case 'hear.set': {
      const o = cleanHear({ ...map.hear, ...pick(p, ['from', 'who', 'vol', 'muted']) });
      if (JSON.stringify(o) === JSON.stringify(cleanHear(map.hear))) return { changed: null };
      if (o) map.hear = o; else delete map.hear;
      return { changed: 'all', label: 'muted' in p ? `Placed sounds ${p.muted ? 'muted' : 'unmuted'}` : 'from' in p ? 'Heard from changed' : null };
    }

    // ---------- travel maps (16 Dec 2026) ----------
    // go, dir ('e' 'w' 'n' 's'), sq (squares a round): a new fixed point where the ground is now (travel.js). A Halt sets
    // the things on the ground down where the ground will come to rest
    case 'travel.set': {
      if (p.go && (p.stacked !== undefined ? p.stacked : map.floor)) return { changed: null }; // (a floor of a stack does not travel, phase 1; audit FLOOR-1: main says whether it is still in a stack, a map left over keeps its floor field)
      const was = map.travel;
      const patch = pick(p, ['go', 'dir', 'sq', 'fight', 'wide']);
      if ('fight' in patch) patch.fight = !!patch.fight;
      if ('wide' in patch) patch.wide = !!patch.wide;
      if ('sq' in patch) patch.sq = Math.round(Math.min(120, Math.max(0, Number(patch.sq) || 0)) * 100) / 100;
      if ((patch.sq ?? was?.sq) === 0) { patch.go = false; patch.fight = false; }
      if (p.geo) patch.geo = p.geo; // (the picture's length and the table's middle, for setting the scenery down)
      if (p.go && !map.travelStart) travelSnap(map); // (17 Dec 2026: what Reset to normal brings back)
      travelNote(map, () => {
        if (was) travelOwnAll(map, Travel.pos(was)); // (travel assets at their own speed: set down where they are, then on at the new pace)
        map.travel = Travel.set(was, patch);
        if (!map.travel.go) travelBake(map);
      });
      return { changed: 'all', label: 'go' in p && !!p.go !== !!(was && was.go) ? (map.travel.go ? 'On the way' : 'Halt') : 'fight' in p && !!p.fight !== !!(was && was.fight) ? (map.travel.fight ? 'On the way' : 'Halt') : null };
    }
    // (17 Dec 2026, Glinn: "Back to the start") Reset to normal: travel ends; the tokens, assets and effects there were
    // before the first Go back where they were, what came since where it lies on the picture; fog and walls are back
    // (18 Dec 2026, Glinn) Flying high: the map seen from far above (travel.js sky, sky-gl.js). The first time it is
    // switched on, a map without a picture gets a land drawn by the app
    case 'travel.sky': {
      const was = map.sky ? Travel.sky(map.sky) : null;
      const patch = pick(p, ['on', 'h', 'cover', 'ground', 'land', 'biome', 'seed', 'haze', 'shadow', 'wisps', 'storm']);
      const s = Travel.sky({ ...Travel.SKY, ...(was || { ground: map.bg && map.bg.path ? 'map' : 'gen' }), ...patch });
      if (was && JSON.stringify(s) === JSON.stringify(was)) return { changed: null };
      map.sky = s;
      return { changed: 'all', label: s.on !== !!(was && was.on) ? (s.on ? 'Flying high' : 'Back on the ground') : 'Flying high' };
    }
    // (18 Dec 2026, Glinn's mock-up) terrain that spawns in: its switch, its list (add: a library picture and its width
    // in squares; remove: by its path; w: one's width), how many, how big, the painted area. No undo step, as travel's
    case 'travel.spawn': {
      const was = Travel.spawn(map.spawn) || Travel.spawn(Travel.SPAWN);
      const next = { ...was, ...pick(p, ['on', 'size', 'mixed', 'turn', 'shadow', 'seed', 'area', 'mask', 'spread', 'density', 'every']) };
      let list = was.list.slice();
      if (p.add && typeof p.add.path === 'string' && kindOf(p.add.path) === 'image' && list.length < Travel.SPAWN_MAX) {
        const m = media(p.add.path);
        // (18 Dec 2026, Glinn: living assets in the list) one of the app's living trees keeps its kind: it sways
        const tk = treeOf(m);
        if (!list.some((a) => a.path === m.path)) list.push({ ...m, w: Number(p.add.w) || 3, per: Number.isFinite(Number(p.add.per)) ? Number(p.add.per) : Travel.SPAWN_PER, ...(tk ? { tree: { v: tk.v, base: tk.base } } : {}) });
      }
      if (typeof p.remove === 'string') list = list.filter((a) => a.path !== p.remove);
      if (p.w && typeof p.w.path === 'string' && Number.isFinite(Number(p.w.w))) list = list.map((a) => (a.path === p.w.path ? { ...a, w: Number(p.w.w) } : a));
      if (p.per && typeof p.per.path === 'string' && Number.isFinite(Number(p.per.per))) list = list.map((a) => (a.path === p.per.path ? { ...a, per: Number(p.per.per) } : a)); // (how many of it a minute)
      if ('mixed' in p && !('spread' in p)) next.spread = p.mixed ? 0.35 : 0;
      if ('spread' in p) next.mixed = Number(p.spread) > 0;
      if (p.grade && typeof p.grade === 'object') {
        const { path, change, reset } = p.grade;
        const patch = (v) => Travel.grade(reset ? {} : { ...v, ...change });
        if (typeof path === 'string') list = list.map((a) => a.path === path ? { ...a, grade: patch(a.grade) } : a);
        else if (path === null) next.grade = patch(was.grade);
      }
      next.list = list;
      const s = Travel.spawn(next);
      if (map.spawn && JSON.stringify(s) === JSON.stringify(was)) return { changed: null };
      map.spawn = s;
      return { changed: 'all', label: 'Spawning' };
    }
    case 'travel.reset': {
      if (!map.travel && !map.travelStart) return { changed: null };
      travelUnwind(map);
      delete map.travel; delete map.travelStart; travelLeds.delete(map);
      return { changed: 'all', label: 'Map back to normal' };
    }
    // (17 Dec 2026, Glinn) a travel asset's own speed over the ground, squares a round (own: 0 or none: with the map)
    case 'travel.own': {
      const l = map.layers.find((x) => x.id === p.id && x.role === 'asset');
      if (!l) return { changed: null };
      travelNote(map, () => {
        const at = map.travel ? Travel.pos(map.travel) : null;
        if (at) travelOwnBake(map, l, at);
        const v = Number(p.own);
        if (Number.isFinite(v) && v > 0) l.own = Math.round(Math.min(240, v) * 100) / 100; else delete l.own;
        if (l.own > 0 && at) l.oref = at; else delete l.oref;
      }, () => [l.id]);
      return { changed: 'all', label: l.own > 0 ? 'Own speed' : 'With the map' };
    }
    // a thing set to go with the map or stay on the ground (goes: true, false, or null: a token decides by where it
    // stands). x, y: where it is on the table now, as the GM screen sees it
    case 'travel.layer': {
      const l = map.layers.find((x) => x.id === p.id);
      if (!l || (l.role !== 'token' && l.role !== 'asset')) return { changed: null };
      if (l.role === 'token' && 'mount' in p) {
        if (p.mount && !map.layers.some((a) => a.id === p.mount && a.role === 'asset' && a.goes)) return { changed: null };
      }
      travelNote(map, () => {
        if (l.role === 'token' && 'mount' in p) { if (p.mount) l.ride = p.mount; else delete l.ride; }
        if (p.goes === true || (p.goes === false && l.role === 'token')) l.goes = p.goes; else delete l.goes;
        travelPlace(map, l, p);
      }, () => [l.id]);
      const name = l.role === 'asset' ? 'Asset' : `${l.name || 'Token'}${l.n ? ` ${l.n}` : ''}`;
      return { changed: 'all', label: Travel.rides(l) ? `${name} goes with the map` : `${name} stays on the ground` };
    }
    // tokens that came to stand on a thing that goes with the map, or left it (the GM screen sees where they stand)
    case 'travel.ride': {
      let n = 0;
      if (p.geo && map.travel) { const G = Travel.geo(p.geo); if (G && JSON.stringify(G) !== JSON.stringify(map.travel.geo)) { map.travel.geo = G; n++; } }
      const ids = [];
      travelNote(map, () => {
        for (const q of Array.isArray(p.list) ? p.list : []) {
          const l = q && map.layers.find((x) => x.id === q.id && x.role === 'token');
          if (!l) continue;
          if (q.ride) l.ride = typeof q.ride === 'string' ? q.ride.slice(0, 40) : true; else delete l.ride; // (17 Dec 2026: the thing it stands on, for its own speed)
          travelPlace(map, l, q); n++; ids.push(l.id);
        }
      }, () => ids);
      return n ? { changed: 'all' } : { changed: null };
    }

    // ---------- rounds ----------
    case 'round.set':
      if ('n' in p) map.round.n = p.n == null ? null : Math.max(1, Math.round(Number(p.n) || 1));
      if ('show' in p) map.round.show = !!p.show;
      return { changed: 'all', label: 'n' in p ? (map.round.n == null ? 'Round counter stopped' : `Round ${map.round.n}`) : null };
    case 'round.next': {
      if (p.floor) return floorRounds(map, p, 1); // (audit 25 Dec 2026)
      // the round counter, every spell area that counts rounds and every counter set to follow the rounds
      map.round.n = (map.round.n || 0) + 1;
      if (p.turns && map.travel) travelSlide(map, 1); // (travel maps: a new round of a fight slides the ground on by the speed)
      const ended = [];
      for (const sp of map.spells) {
        if (sp.rounds == null) continue;
        if (p.turns && sp.turnOf && (!Array.isArray(p.alive) || p.alive.includes(sp.turnOf))) continue; // (YI12: in a fight, an area cast on a fighter's turn ages when that turn comes round: spell.turn)
        sp.rounds += 1;
        if (sp.duration && sp.rounds > sp.duration) ended.push(sp);
      }
      if (ended.length) map.spells = map.spells.filter((sp) => !ended.includes(sp));
      for (const m of map.marks) {
        if (m.kind !== 'counter' || !m.auto) continue;
        if (m.auto === 'down' && m.value <= 0) zeroRounds.set(m, zeroAt(m) + 1);
        m.value = m.auto === 'up' ? m.value + 1 : Math.max(0, m.value - 1);
      }
      const tail = ended.length ? ` · ${ended.map((x) => x.name).join(', ')} ended` : '';
      return { changed: 'all', label: `Round ${map.round.n}${tail}`, ended: ended.map((x) => x.name) };
    }
    // (bug hunt MA8, 30 Nov 2026) Previous back across the start of a round: the round, the spell areas that count
    // rounds and the counters that follow them step back. A spell area that ended with the round does not come back.
    case 'round.back': {
      if (p.floor) return floorRounds(map, p, -1); // (audit 25 Dec 2026)
      if (!(map.round.n > 1)) return { changed: null };
      map.round.n -= 1;
      if (p.turns && map.travel) travelSlide(map, -1); // (travel maps: and back)
      for (const sp of map.spells) if (sp.rounds != null && !(p.turns && sp.turnOf && (!Array.isArray(p.alive) || p.alive.includes(sp.turnOf)))) sp.rounds = Math.max(0, sp.rounds - 1);
      for (const m of map.marks) {
        if (m.kind !== 'counter' || !m.auto) continue;
        if (m.auto === 'down' && m.value === 0 && zeroAt(m)) { zeroRounds.set(m, zeroAt(m) - 1); continue; } // (audit 25 Dec 2026: a round it stood at 0 already takes nothing back: Next, then Previous made it 1)
        m.value = m.auto === 'up' ? Math.max(0, m.value - 1) : m.value + 1;
      }
      return { changed: 'all', label: `Back to round ${map.round.n}` };
    }
    // YI12: a fighter's turn begins (ids: that fighter or group): the areas cast on their turn count one round more and
    // end after their last round; back: the turn is taken back (an area that ended does not come back, as with round.back)
    case 'spell.turn': {
      const ids = new Set(Array.isArray(p.ids) ? p.ids : []);
      const mine = map.spells.filter((sp) => sp.rounds != null && sp.turnOf && ids.has(sp.turnOf));
      if (!mine.length) return { changed: null };
      const ended = [];
      for (const sp of mine) {
        if (p.back) { sp.rounds = Math.max(0, sp.rounds - 1); continue; }
        sp.rounds += 1;
        if (sp.duration && sp.rounds > sp.duration) ended.push(sp);
      }
      if (ended.length) map.spells = map.spells.filter((sp) => !ended.includes(sp));
      return { changed: 'all', ended: ended.map((x) => x.name) };
    }

    default:
      return { changed: null };
  }
}

// (audit 25 Dec 2026) a counter that follows the rounds down stops at 0: how many rounds it has stood there, for Previous
const zeroRounds = new WeakMap(); const zeroAt = (m) => zeroRounds.get(m) || 0;
// (audit 25 Dec 2026) a round of a fight on another floor of its stack (floor: true): only the areas that count rounds, by
// the rules of round.next and round.back. The round itself, the ground and the counters stay the fight's own floor
function floorRounds(map, p, by) {
  const mine = map.spells.filter((sp) => sp.rounds != null && !(sp.turnOf && (!Array.isArray(p.alive) || p.alive.includes(sp.turnOf))));
  if (!mine.length) return { changed: null };
  for (const sp of mine) sp.rounds = Math.max(0, sp.rounds + by);
  const ended = by > 0 ? mine.filter((sp) => sp.duration && sp.rounds > sp.duration) : [];
  if (ended.length) map.spells = map.spells.filter((sp) => !ended.includes(sp));
  return { changed: 'all', ended: ended.map((x) => x.name) };
}
const r3 = (v) => Math.round(v * 1000) / 1000;
// Prototype 14: a window lets sight and light through, an invisible wall everything but feet (both stop movement)
const WALL_KINDS = ['window', 'invisible'];
function wallOf(q, door, kind, thru) {
  const c = (Array.isArray(q) ? q.slice(0, 4) : [q.x1, q.y1, q.x2, q.y2]).map(Number);
  if (!c.every(Number.isFinite) || Math.hypot(c[2] - c[0], c[3] - c[1]) < 0.01) return null;
  const w = { id: newId('w'), x1: r3(c[0]), y1: r3(c[1]), x2: r3(c[2]), y2: r3(c[3]), door: door === 2 ? 2 : door ? 1 : 0, open: false };
  if (!w.door && WALL_KINDS.includes(kind)) w.kind = kind;
  if (w.door === 1 && thru) w.thru = true;
  return w;
}
// (audit 25 Dec 2026) a wall is cut up (a door put into it, another wall joined to it): a light hanging on it hangs on the
// piece nearest to it. It kept the old wall's name, and shone through the wall behind it again
function rehang(map, id, parts) {
  const list = parts.filter((w) => w && !w.door);
  const off = (f, w) => { const ex = w.x2 - w.x1; const ey = w.y2 - w.y1; const L2 = ex * ex + ey * ey || 1; const t = Math.max(0, Math.min(1, ((f.x - w.x1) * ex + (f.y - w.y1) * ey) / L2)); return Math.hypot(f.x - w.x1 - ex * t, f.y - w.y1 - ey * t); };
  for (const f of map.fx) if (f.wall === id) { const w = (list.length ? list : parts.filter(Boolean)).sort((a, b) => off(f, a) - off(f, b))[0]; if (w) f.wall = w.id; }
}
// Prototype 14: a new wall that ends on the middle of another one joins it there: that wall is cut in two at that point
function joinAt(map, x, y, skip) {
  for (let i = 0; i < map.walls.length; i++) {
    const w = map.walls[i];
    if (w.door || w.os || skip.has(w.id)) continue;
    const ex = w.x2 - w.x1; const ey = w.y2 - w.y1; const L2 = ex * ex + ey * ey;
    if (!(L2 > 0)) continue;
    const t = ((x - w.x1) * ex + (y - w.y1) * ey) / L2;
    const L = Math.sqrt(L2);
    if (t * L < 0.03 || (1 - t) * L < 0.03) continue; // at its end already
    if (Math.hypot(w.x1 + ex * t - x, w.y1 + ey * t - y) > 0.02) continue;
    const a = wallOf([w.x1, w.y1, x, y], 0, w.kind); const b = wallOf([x, y, w.x2, w.y2], 0, w.kind);
    if (!a || !b) continue;
    if (w.shut) { a.shut = true; b.shut = true; } // (Beta 3.1: a closed window stays closed)
    if (w.file) { a.file = true; b.file = true; }
    map.walls.splice(i, 1, a, b);
    rehang(map, w.id, [a, b]);
    return true;
  }
  return false;
}
// two rooms side by side have two walls on their shared line: a door goes through both, or the second one still stops sight
function doorThrough(map, d) {
  map.walls = map.walls.flatMap((w) => {
    if (w === d || w.door) return [w];
    const ex = w.x2 - w.x1; const ey = w.y2 - w.y1; const L = Math.hypot(ex, ey);
    const off = (x, y) => Math.abs((x - w.x1) * ey - (y - w.y1) * ex) / L;
    if (!(L > 0) || off(d.x1, d.y1) > 0.02 || off(d.x2, d.y2) > 0.02) return [w];
    const along = (x, y) => Math.max(0, Math.min(L, ((x - w.x1) * ex + (y - w.y1) * ey) / L));
    const a = Math.min(along(d.x1, d.y1), along(d.x2, d.y2)); const b = Math.max(along(d.x1, d.y1), along(d.x2, d.y2));
    if (b - a < 0.02) return [w];
    osCut(map, [w]);
    const rest = (p, q) => (q - p > 0.02 ? wallOf([w.x1 + (ex * p) / L, w.y1 + (ey * p) / L, w.x1 + (ex * q) / L, w.y1 + (ey * q) / L], 0, w.kind) : null);
    const left = [rest(0, a), rest(b, L)].filter(Boolean).map((q) => Object.assign(q, w.shut ? { shut: true } : {}, w.file ? { file: true } : {}));
    rehang(map, w.id, left.length ? left : [d]);
    return left;
  });
}
function updateWall(w, p) {
  for (const k of ['x1', 'y1', 'x2', 'y2']) if (k in p && Number.isFinite(Number(p[k]))) w[k] = r3(Number(p[k]));
  if ('door' in p) { w.door = p.door === 2 ? 2 : p.door ? 1 : 0; if (!w.door) w.open = false; if (w.door) delete w.kind; }
  if ('open' in p && w.door) w.open = !!p.open;
  if ('locked' in p && w.door) { if (p.locked) { w.locked = true; w.open = false; } else delete w.locked; } // (1 Jan 2027: a locked door is a shut one; it opens only when the GM says so)
  if (w.open || !w.door) delete w.locked;
  if ('kind' in p && !w.door) { if (WALL_KINDS.includes(p.kind)) w.kind = p.kind; else delete w.kind; }
  if ('thru' in p) { if (p.thru) w.thru = true; else delete w.thru; }
  if (w.door !== 1) delete w.thru; // (a secret door looks like the wall)
  if (w.kind !== 'window') delete w.shut; // (Beta 3.1: only a window is open or closed that way)
}

// What the party sees goes into the fog for good ("reveal and remember").
// Called after every map change: an eye that moved far enough, a door that opened,
// a light that came on (on dark maps) records the view again. last: Map eyeId -> what was recorded.
const sightStats = { made: 0, same: 0 }; // (for the self-test: records made; left out because they said nothing new)
function recordSight(map, last, force, stepK = 0.75) { // (Prototype 23: stepK, how far in squares an eye moves before it sees anew)
  if (!map.fog.enabled) return [];
  const eyes = Vision.eyes(map);
  if (!eyes.length) return [];
  const walled = Vision.on(map);
  const sig = walled ? `${Vision.wallSig(map)}|${Vision.rockOf(map)}` : 'open'; // (with how deep the fog looks behind walls: a change of that is another sight)
  const dark = Vision.isDark(map);
  const litSig = dark ? JSON.stringify(Vision.lights(map, false).map((L) => [Math.round(L.x * 4), Math.round(L.y * 4), Math.round(L.D * 4), ...(L.cone ? [L.cone, Math.round(L.a / 5)] : [])])) : '';
  const step = Math.max(0.2, (map.grid.size || 1) * stepK);
  const ops = [];
  for (const e of eyes) {
    const prev = last.get(e.id);
    const eyeSig = `${e.V}|${e.DV}|${e.D}|${e.cone || 0}`;
    // (audit 25 Dec 2026: turned counts as moved for a bullseye lantern: what its cone lit after a turn on the spot was not remembered)
    const turned = !!prev && dark && e.cone > 0 && Math.abs((((e.a - prev.a) % 360) + 540) % 360 - 180) >= (force ? 0.5 : 15);
    const moved = !prev || turned || Math.hypot(prev.x - e.x, prev.y - e.y) >= (force ? 0.01 : step);
    // still in the fog: not cleared by "Cover all" or taken back by undo
    const kept = prev && map.fog.ops.some((o) => o.id === prev.op);
    if (prev && kept && !moved && prev.sig === sig && prev.lit === litSig && prev.eye === eyeSig) continue;
    const s = Vision.sight(map, e, sig, walled);
    const rnd = (pts) => pts.map((v) => Math.round(v * 100) / 100);
    const pts = rnd(s.pts); const lit = s.lit ? s.lit.map(rnd) : null;
    // Speed 5 (WE6, first half): on a dark map one player's step made every player token record what it sees again,
    // because the list of lights had changed (the stepping token carries one): with four tokens, four records a step,
    // three of them the very same shape as before. An eye that stands still and sees exactly what its last record
    // says adds nothing to the fog, so it records nothing: as long as only reveals came after that record (after the
    // GM covered something it is recorded again, as before, so the fog comes out the same in every case).
    const shape = `${pts.join()}|${lit ? lit.map((q) => q.join()).join(';') : '-'}`;
    if (prev && kept && !moved && prev.eye === eyeSig && prev.shape === shape) {
      const at = map.fog.ops.findIndex((o) => o.id === prev.op);
      let onlyReveals = at >= 0;
      for (let i = at + 1; onlyReveals && i < map.fog.ops.length; i++) if (map.fog.ops[i].mode !== 'reveal') onlyReveals = false;
      if (onlyReveals) { last.set(e.id, { ...prev, sig, lit: litSig }); sightStats.same++; continue; }
    }
    const op = { id: newId('v'), mode: 'reveal', shape: 'sight', pts, lit, eye: e.id }; // (Prototype 14: whose sight)
    map.fog.ops.push(op);
    ops.push(op);
    sightStats.made++;
    last.set(e.id, { x: e.x, y: e.y, a: e.a || 0, sig, lit: litSig, eye: eyeSig, op: op.id, shape });
  }
  return ops;
}

// The party's settings (a party light: kind 'light', preset 'party').
// carry: the light it carries (sets bright and dim), darkvision and range in feet (range 0: as far as walls allow), snap: on the grid.
const CARRY = FXDATA.CARRIES; // (5 Dec 2026: every ruleset's carried lights, id → { bright, dim } in feet: fx-data.js RULE_BASE.light, rules-cpred.js)
// Crowd (6 Dec 2026): which way the people walk ('one' the way it was painted, 'both', 'every'), how many steps a
// second they move in (Walking), how dark their shadows, and for Ink how far a group hops (metres) and how slowly it fades
// (6 Dec 2026) murmur: how loud this crowd murmurs (0 silent … 2 loud). fresh: just painted, so it carries the version
// of what its settings mean (cv); was: its look's 1× before this change (another look runs at another speed: its
// clock is anchored so the time handed on does not jump, animation rule 1). Its people may be down to 0.3× (a crowd
// from before, rewritten, can be).
const CROWD_WAYS = ['both', 'every'];
function crowdFields(fx, p, { fresh = false, was = null } = {}) {
  const num = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v)));
  if (fresh) fx.cv = FXDATA.CROWD.ver;
  if ('way' in p) { if (CROWD_WAYS.includes(p.way)) fx.way = p.way; else delete fx.way; }
  if (p.fps != null && Number.isFinite(Number(p.fps))) fx.fps = Math.round(num(p.fps, 2, 30));
  if (p.shade != null && Number.isFinite(Number(p.shade))) fx.shade = num(p.shade, 0, 1);
  if (p.hop != null && Number.isFinite(Number(p.hop))) fx.hop = num(p.hop, 1, 10);
  if (p.fade != null && Number.isFinite(Number(p.fade))) fx.fade = num(p.fade, 0.4, 4);
  if (p.murmur != null && Number.isFinite(Number(p.murmur))) fx.murmur = num(p.murmur, 0, 2);
  if (p.critter != null && Number.isFinite(Number(p.critter)) && Math.abs(Number(p.critter) - 1) >= 0.001) fx.critter = num(p.critter, 0.3, 2.5);
  const now = FXDATA.crowdBase(fx);
  if (was && was.speed !== now.speed) { const at = Date.now(); fx.panc = { at, p: (FXDATA.phaseT(fx, at / 1000 - FXDATA.TBASE) * was.speed) / now.speed }; }
}
// A crowd painted before 6 Dec 2026 (no cv): its numbers meant the old 1× (Glinn's settings are 1× now). Rewritten
// once, when its map opens, so that it draws as it did: Size, Strength, Amount and Speed divided by its look's new 1×,
// the speed's anchor with them, and the old defaults of Frames a second, Hop and Fade written out. (Strength: Walking
// was black from 1.04 up; the most it can be now, 2, is that black too.)
// Traffic (8 Dec 2026): the way the cars drive ('one' the way it was painted, 'both': each way on its right) and how
// loud their engines hum (0 silent … 2 loud); Headlights (0 … 2), Darkness of the cars (0 … 0.9), Stop for tokens
// Neon sign (8 Dec 2026): Flicker (how often a Flickering sign flickers, 0 – 1) and Parts (each part on its own)
// Rise (10 Dec 2026): a painted Rise's height (feet), its walls (Building, Wall, Cliff, Plain, Slope) and what they are
// made of, each area its own as each drawn floor's
function riseFields(fx, p) {
  if (p.rise != null && RISE_FT.includes(Number(p.rise))) fx.rise = Number(p.rise);
  if (p.face != null && DROP_FACES.includes(p.face)) fx.face = p.face;
  if (p.mat != null && dropMat(p.mat)) fx.mat = p.mat;
}
// (review 14 Dec 2026) Daylight's new kinds: a Lens flare's Streaks (0 – 8), a Sun patch's Warmth (0 – 1), the Spot size of
// Sun through leaves (0.3 – 3), the Spread of God rays (degrees, 0 – 45); fresh: a new painted one, which also takes
// its Direction (a placed one takes it as every turned effect does)
const SUN_KINDS = new Set(['flare', 'glass', 'sunpatch', 'leafsun', 'dapple', 'godrays']);
function sunFields(fx, p, fresh = false) {
  if (!SUN_KINDS.has(fx.preset)) return;
  const num = (k) => p[k] != null && Number.isFinite(Number(p[k]));
  if (num('streaks') && fx.preset === 'flare') fx.streaks = Math.round(Math.min(8, Math.max(0, Number(p.streaks))));
  if (num('warmth') && fx.preset === 'sunpatch') fx.warmth = Math.min(1, Math.max(0, Number(p.warmth)));
  if (num('spot') && fx.preset === 'dapple') fx.spot = Math.min(3, Math.max(0.3, Number(p.spot)));
  if (num('leaf') && fx.preset === 'leafsun') fx.leaf = Math.min(1.8, Math.max(0.3, Number(p.leaf))); // (Sun through leaves: Leaf size)
  if (num('speed') && fx.preset === 'leafsun') fx.speed = Math.min(2, Math.max(0, Number(p.speed))); // (its Wind: 0 is still)
  if (num('blur') && (fx.preset === 'dapple' || fx.preset === 'leafsun')) fx.blur = Math.min(1, Math.max(0, Number(p.blur))); // (14 Dec 2026: Blur, how soft the spots' edges are)
  if (num('hue') && fx.preset !== 'flare') { const v = Math.round(Number(p.hue)); if (v >= 1 && v <= 360) fx.hue = v; else delete fx.hue; } // (review 14 Dec 2026: Hue; 0 is the kind's own colour)
  if (num('spread') && fx.preset === 'godrays') fx.spread = Math.min(45, Math.max(0, Number(p.spread)));
  if (fresh && num('angle')) fx.angle = normDeg(p.angle);
}
function neonFields(fx, p) {
  if (p.flick != null && Number.isFinite(Number(p.flick))) fx.flick = Math.min(1, Math.max(0, Number(p.flick)));
  if ('parts' in p) { if (p.parts === true) fx.parts = true; else delete fx.parts; }
}
function trafficFields(fx, p) {
  if ('way' in p) { if (p.way === 'both') fx.way = 'both'; else delete fx.way; }
  if (p.hum != null && Number.isFinite(Number(p.hum))) fx.hum = Math.min(2, Math.max(0, Number(p.hum)));
  if (p.lights != null && Number.isFinite(Number(p.lights))) fx.lights = Math.min(2, Math.max(0, Number(p.lights))); // (Headlights)
  if (p.dim != null && Number.isFinite(Number(p.dim))) fx.dim = Math.min(0.9, Math.max(0, Number(p.dim))); // (Darkness of the cars)
  if ('stop' in p) { if (p.stop === false) fx.stop = false; else delete fx.stop; } // (Stop for tokens: yes by itself)
  if (p.flare != null && Number.isFinite(Number(p.flare))) { const f = Math.min(1, Math.max(0, Number(p.flare))); if (f > 0) fx.flare = f; else delete fx.flare; } // (Lens flare, 8 Dec 2026)
}
function crowdUpgrade(f) {
  if (!f || f.kind !== 'region' || f.preset !== 'crowd' || f.cv) return;
  const B = FXDATA.crowdBase(f); const O = FXDATA.CROWD.old;
  const c = Math.min(2.5, Math.max(0.4, Number(f.critter) || 1)) / B.size;
  if (Math.abs(c - 1) < 0.001) delete f.critter; else f.critter = c;
  const I = Number(f.intensity ?? 1); if (Number.isFinite(I)) f.intensity = B.I === 1 ? I : Math.min(2, I / B.I);
  const d = Number(f.density ?? 1); f.density = (Number.isFinite(d) ? d : 1) / B.dens;
  const v = Number(f.speed ?? 1); f.speed = (Number.isFinite(v) ? v : 1) / B.speed;
  if (f.panc && Number.isFinite(f.panc.p)) f.panc = { ...f.panc, p: f.panc.p / B.speed };
  for (const k of ['fps', 'hop', 'fade']) if (f[k] == null) f[k] = O[k];
  f.cv = FXDATA.CROWD.ver;
}
function partyFields(base, p) {
  const o = {};
  const ft = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
  if (CARRY[p.carry]) {
    o.carry = p.carry;
    o.bright = CARRY[p.carry].bright; o.dim = CARRY[p.carry].dim;
  } else if (p.carry === 'custom') {
    o.carry = 'custom'; // (Prototype 17: a player's own light: bright and dim come with it)
  } else if (!('carry' in base)) {
    // placed with a light of its own (Effects → Party light): the carried light that matches it, if any
    const hit = Object.keys(CARRY).find((k) => CARRY[k].bright === (base.bright || 0) && CARRY[k].dim === (base.dim || 0));
    o.carry = hit || 'custom';
  }
  if ('darkvision' in p || !('darkvision' in base)) o.darkvision = ft(p.darkvision ?? base.darkvision, FXDATA.DARK_FAR); // (5 Dec 2026: "Sees in the dark" is DARK_FAR)
  if ('range' in p || !('range' in base)) o.range = ft(p.range ?? base.range, 600);
  if ('snap' in p || !('snap' in base)) o.snap = 'snap' in p ? !!p.snap : base.snap !== false;
  if (p.name != null) o.name = String(p.name).trim().slice(0, 40) || base.name || 'Party';
  else if (!base.name) o.name = 'Party';
  return o;
}

// Removing a token leaves attached auras and lights where the token was.
function detach(map, token) {
  map.fx = map.fx.filter((f) => !(f.eye && f.attachTo === token.id)); // (Prototype 17: a player's eye goes with the token)
  for (const it of [...map.fx, ...map.spells]) {
    if (it.attachTo !== token.id) continue;
    it.attachTo = null; it.x = token.x; it.y = token.y; if (token.hidden) it.hidden = true; // (audit 25 Dec 2026: what a hidden token carried was not seen: it stays hidden, and does not light up on the TV)
    // (audit 25 Dec 2026: on a travelling map where the token shows now, in the ground's own frame: its torch jumped as far as the party had come)
    if (Travel.active(map.travel) && Number.isFinite(token.x)) { // (27 Dec 2026: its aura too)
      const o = Travel.tokOff(token, map.travel, map.layers); const g = (map.grid && map.grid.size) || 1;
      it.x = r3(token.x + o[0] * g); it.y = r3(token.y + o[1] * g); if (it.kind && Travel.fxGround(it)) travelFxNew(map, it);
    }
  }
}

// "Remember lit areas": ground a light has reached stays faintly visible in the dark.
// Stores circles (map inches) for every light position; returns true if anything was added.
function recordSeen(map) {
  const L = map.light;
  if (!L || !L.memory || !(L.darkness > 0)) return false;
  const ftIn = (ft) => (ft / 5) * map.grid.size;
  let added = false;
  for (const f of map.fx) {
    if (!FXDATA.givesLight(f) || Vision.offTable(map, f)) continue; // (Beta 3.54: not one that is put out) (audit 25 Dec 2026: nor one a hidden token carries: the TV kept its way through the dark as lit ground)
    let x = f.x; let y = f.y;
    if (f.attachTo) { const t = map.layers.find((l) => l.id === f.attachTo); if (t) { x = t.x; y = t.y; } }
    const r = ftIn(Math.max(f.dim || 0, f.bright || 0));
    if (!(r > 0)) continue;
    const covered = L.seen.some((c) => c.r >= r * 0.9 && Math.hypot(c.x - x, c.y - y) < r * 0.2);
    if (covered) continue;
    L.seen.push({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, r: Math.round(r * 100) / 100 });
    if (L.seen.length > 3000) L.seen.shift();
    added = true;
  }
  return added;
}

// Burst spells fade on their own, and weather layers finish fading out: drop them. Returns true if anything changed.
function expire(map, now = Date.now()) {
  const before = map.spells.length;
  map.spells = map.spells.filter((s) => !s.expires || s.expires > now);
  const w = map.weather;
  const nw = w.layers.length;
  const fadeMs = FXDATA.CHANGE_S * 1000; // (a layer made while CHANGE.s was 0 never fades: it is gone at once)
  w.layers = w.layers.filter((l) => !l.dying || now - l.dying < (l.fs ? l.fs * 1000 : fadeMs)); // fs: a snapshot's own fade
  return map.spells.length !== before || w.layers.length !== nw;
}

// ---------- undo / redo ----------
// One history per map. Continuous gestures (drag, brush, slider) pass a
// `coalesce` key so the whole gesture becomes a single undo step.
const NO_HISTORY = new Set(['bg.pin', 'fog.bake']);
// what an undo step was, in words (the undo and redo arrows say it)
const STEP_WORDS = [
  [/^fog\.|^area\./, 'Fog'], [/^layer\.add/, 'Placing'], [/^layer\.(remove|purge)/, 'Removing'], [/^layer\./, 'Token or asset change'],
  [/^hear\./, 'Placed sounds'], [/^fx\.add/, 'New effect or light'], [/^fx\.remove/, 'Removing an effect'], [/^fx\./, 'Effect or light change'],
  [/^spell\.add|^spell\.burst/, () => `${cap1(FXDATA.current().areas.one)} area`], [/^spell\./, () => `${cap1(FXDATA.current().areas.one)} area change`], // (5 Dec 2026, the review: the ruleset's word)
  [/^wall\.import/, 'Walls from a file'], [/^wall\.(door|split)/, 'Door'], [/^wall\./, 'Walls'], // (YT16: a door opened or put in says Door)
  // (audit YJ29: they sat inside the comment above, so a wall step said "Last change")
  [/^light\./, 'Light'], [/^weather\./, 'Weather'], [/^view\./, 'Moving the map'], [/^grid\./, 'Grid'], [/^bg\./, 'Background'],
  [/^draw\./, 'Drawing'], [/^os\./, 'Drawing the map'], [/^mark\./, 'Marker'], [/^round\./, 'Round counter'], [/^vision\./, 'Line of sight'], [/^scene\./, 'Snapshot'], [/^travel\.spawn/, 'Spawning'],
];
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// (audit YJ29) a mark step in words, after it was done: "Turret added", "Turret removed", "Turret changed", "Netrun"
function markStep(map, type, p, res) {
  if (res && res.label && type !== 'mark.update') return res.label;
  const m = (map.marks || []).find((x) => x.id === p.id); if (!m) return null;
  if (m.kind === 'sec') return `${(SECD.of(m.sec) || { label: 'Piece' }).label} changed`;
  if (m.kind === 'jack') return 'Netrun';
  return null;
}
// (YT16) a token or asset step by its name, after it was done: "Goblin moved", "Goblin removed"
function layerStep(map, type, p, res) {
  if (res && res.label) return res.label;
  const l = type === 'layer.update' && ('x' in p || 'y' in p) ? (map.layers || []).find((x) => x.id === p.id) : null;
  return l && l.name ? `${l.name} moved` : null;
}
const stepWords = (type) => { for (const [re, w] of STEP_WORDS) if (re.test(type || '')) return typeof w === 'function' ? w() : w; return 'Last change'; };
// Q1 (open point): every undo step is a copy of the whole map (its fog picture and drawing too), so the steps are kept
// within a size: 64 MB a map, 256 MB for all the maps of the campaign (the pool). Past that the oldest steps go, first
// those of the maps touched longest ago. (80 steps a map stays the limit too.)
const HIST_MAP_MAX = 64e6;
const HIST_POOL_MAX = 256e6;
function sizeOf(v) { // about how many bytes a copy holds (strings count double: UTF-16)
  if (typeof v === 'string') return 16 + 2 * v.length;
  if (!v || typeof v !== 'object') return 8;
  let n = 32;
  if (Array.isArray(v)) { for (const x of v) n += sizeOf(x); } else for (const k of Object.keys(v)) n += 2 * k.length + sizeOf(v[k]);
  return n;
}
class History {
  constructor(pool = null) {
    this.undo = []; this.redo = []; this.ul = []; this.rl = []; this.ut = []; this.rt = []; this.lastKey = null; this.lastTime = 0; // (Prototype 14: ut / rt: when each copy was taken)
    this.us = []; this.rs = []; this.bytes = 0; this.pool = pool; // (Q1: each step's size)
    this.held = null;
    this.keyOf = new WeakMap(); // (UI audit VD1, VG1: the gesture each undo step was taken for, by its copy)
    this.idOf = new WeakMap(); this.nextId = 1; // (YT1: each step's number, so a toast's Undo takes back its own step and no other)
    this.moved = new WeakSet(); // (YT5: steps whose command moved the map on the table: only these put the old view back)
    this.trv = new WeakSet(); // (audit TRAVEL-3: steps of Reset to normal: only these put the travel back)
    if (pool) pool.list.add(this);
  }
  grow(n) { this.bytes += n; if (this.pool) this.pool.bytes += n; }
  // the oldest undo step goes (its size with it)
  dropOldest() {
    if (!this.undo.length) return false;
    this.undo.shift(); this.ul.shift(); this.ut.shift(); this.grow(-(this.us.shift() || 0));
    return true;
  }
  trim() {
    while (this.undo.length > 1 && this.bytes > HIST_MAP_MAX) this.dropOldest();
    const P = this.pool;
    if (!P) return;
    while (P.bytes > HIST_POOL_MAX) {
      let worst = null; // the history touched longest ago that still has steps to give (this one last)
      for (const h of P.list) if (h !== this && h.undo.length && (!worst || h.lastTime < worst.lastTime)) worst = h;
      if (!worst) { if (this.undo.length > 1) this.dropOldest(); else break; continue; }
      worst.dropOldest();
    }
  }
  // hold: a drag still in progress (4.5.1): the same gesture however long the hand rested
  before(map, key, type, label, hold = false) {
    if (NO_HISTORY.has(type)) return false;
    const now = Date.now();
    if (key && key === this.lastKey && (hold || now - this.lastTime < 2500)) { this.lastTime = now; return false; }
    const snap = type === 'travel.spawn' ? { spawnOnly: true, spawn: map.spawn ?? null } : snapshot(map, type === 'ground.set'); const size = stepSize(snap, this.undo[this.undo.length - 1]);
    if (key) this.keyOf.set(snap, key);
    if (type === 'travel.reset') this.trv.add(snap);
    this.idOf.set(snap, this.nextId++);
    this.undo.push(snap); this.us.push(size); this.grow(size);
    this.ul.push(label || stepWords(type)); this.ut.push(now);
    if (this.undo.length > 80) this.dropOldest();
    this.grow(-this.rs.reduce((a, b) => a + b, 0));
    this.held = this.redo.length ? { snap, redo: this.redo, rl: this.rl, rt: this.rt, rs: this.rs } : null; // (audit 25 Dec 2026: for drop)
    this.redo = []; this.rl = []; this.rt = []; this.rs = [];
    this.lastKey = key || null;
    this.lastTime = now;
    this.trim();
    return true;
  }
  // a step that changed nothing is taken back
  // (bug hunt SV2, 30 Nov 2026: the gesture's key stayed, so the next command of the same gesture, the one that did
  // change something, got no step: Erase begun beside the mist and then drawn over it could not be undone)
  name(label) { if (this.ul.length && label) this.ul[this.ul.length - 1] = label; } // (YJ29: the newest step, named after it was done)
  // (audit 25 Dec 2026: Redo comes back with it: Erase over an empty spot after a Ctrl Z emptied Redo)
  drop() {
    if (!this.undo.length) return;
    const snap = this.undo.pop(); this.ul.pop(); this.ut.pop(); this.grow(-(this.us.pop() || 0)); this.lastKey = null;
    const r = this.held; this.held = null;
    if (r && r.snap === snap) { this.redo = r.redo; this.rl = r.rl; this.rt = r.rt; this.rs = r.rs; this.grow(this.rs.reduce((a, b) => a + b, 0)); }
  }
  // (audit 25 Dec 2026) Redo is emptied, as a new step does
  noRedo() { this.held = null; this.grow(-this.rs.reduce((a, b) => a + b, 0)); this.redo = []; this.rl = []; this.rt = []; this.rs = []; }
  // the gesture the newest undo step was taken for (null: none, or a step without a key)
  topKey() { const s = this.undo[this.undo.length - 1]; return (s && this.keyOf.get(s)) || null; }
  // (YT1) the number of the newest undo step, and whether a step of that number is still there to undo
  topId() { const s = this.undo[this.undo.length - 1]; return (s && this.idOf.get(s)) || null; }
  hasId(id) { return !!id && this.undo.some((s) => this.idOf.get(s) === id); }
  // (YT5) the newest step's command moved the map (Fit to table, another picture): its undo moves it back
  // (Glinn 25 Dec 2026) the newest step gave the map this picture; is it still the newest one?
  markPic(path) { this.pic = { id: this.topId(), path }; }
  isPic(path) { return !!this.pic && this.pic.path === path && this.pic.id === this.topId(); }
  markMoved() { const s = this.undo[this.undo.length - 1]; if (s) this.moved.add(s); }
  // (UI audit VD1) the step just undone is not kept for Redo: a drag that was cancelled never happened
  forget() { if (!this.redo.length) return; this.redo.pop(); this.rl.pop(); this.rt.pop(); this.grow(-(this.rs.pop() || 0)); }
  step(map, dir) {
    const from = dir === 'undo' ? this.undo : this.redo;
    const to = dir === 'undo' ? this.redo : this.undo;
    const fl = dir === 'undo' ? this.ul : this.rl;
    const tl = dir === 'undo' ? this.rl : this.ul;
    const ft = dir === 'undo' ? this.ut : this.rt;
    const tt = dir === 'undo' ? this.rt : this.ut;
    const fs_ = dir === 'undo' ? this.us : this.rs;
    const ts_ = dir === 'undo' ? this.rs : this.us;
    if (!from.length) return false;
    this.held = null;
    const spawnOnly = from[from.length - 1].spawnOnly;
    const now = spawnOnly ? { spawnOnly: true, spawn: map.spawn ?? null } : snapshot(map, !!from[from.length - 1].dropBelow); const size = stepSize(now, to[to.length - 1]);
    const id = this.idOf.get(from[from.length - 1]); if (id) this.idOf.set(now, id); // (YT1: a step undone and redone keeps its number)
    const moved = this.moved.has(from[from.length - 1]); if (moved) this.moved.add(now);
    const trv = this.trv.has(from[from.length - 1]); if (trv) this.trv.add(now);
    to.push(now); ts_.push(size); this.grow(size);
    tl.push(fl.pop() || 'Last change');
    const when = ft.pop() || 1; tt.push(Date.now());
    const view = map.view;
    if (spawnOnly) {
      const saved = from.pop().spawn;
      if (saved) map.spawn = saved; else delete map.spawn;
    } else restore(map, from.pop(), !trv); this.grow(-(fs_.pop() || 0));
    if (!moved && view) map.view = view; // (YT5: moving the map is no undo step: the table stays where the GM looks now)
    this.lastKey = null; this.lastTime = Date.now();
    this.trim();
    return when; // (Prototype 14: when the copy put back was taken: what the phones moved after it stays where it is)
  }
  get state() {
    return { canUndo: this.undo.length > 0, canRedo: this.redo.length > 0, undoLabel: this.ul[this.ul.length - 1] || null, redoLabel: this.rl[this.rl.length - 1] || null };
  }
}

// (UI audit VI3: 'look', the map's colours: Ctrl Z took a step for them and then put nothing back)
// (bug hunt SV3, 30 Nov 2026: 'triggers' and 'wind', for the same reason: Remove trigger → Undo said "Undone" and the trigger stayed gone)
const SNAP_KEYS = ['look', 'bg', 'view', 'layers', 'grid', 'fog', 'fx', 'spells', 'weather', 'light', 'draw', 'marks', 'round', 'walls', 'vision', 'areas', 'frame', 'pframe', 'atlas', 'os', 'triggers', 'wind', 'ground', 'murmur', 'hear', 'travel', 'travelStart']; // (audit 25 Dec 2026: murmur, the crowd's and the traffic's Mute and volume: their Undo said "Undone" and did nothing; 17 Dec 2026: travel, so Undo of Reset to normal puts the travel back with the things it moved; any other step keeps the travel as it is: restore; 9 Dec 2026: ground, the Ground under the map: its Undo did nothing; Beta 3.12: atlas, a world map's mist and weather; Beta 3.22: os, an Oldschool map's drawing)
// Speed 3 (WC5): an undo step was a copy of the whole map, the drawing of an Oldschool map included: a big drawing
// left 6 to 17 steps of its 80, and every command copied all of it before it was known to change anything. The
// things and doors of a drawing are never changed in place (a command puts a new one in the old one's place), so a
// step now shares them with the map and with the steps beside it: it holds its own list, not its own copies.
// In the self-test every shared thing is frozen, so a change in place would fail there.
const OS_SHARED = new Set(['items', 'doors']);
// (audit 25 Dec 2026: the same for the steps of the fog, all but the brush, whose newest stroke grows in place: what the party
// saw is most of a map's weight after an evening, and each step copied all of it: on a dark map 4 times the memory and half the steps kept)
const FOG_SHARED = new Set(['sight', 'mask', 'poly', 'rect', 'circle', 'dabs']); // (audit 25 Dec 2026: dabs, the brush that stops at walls: 40 strokes made every command 18 ms slower and Undo half as long)
const FREEZE_SHARED = !!process.env.TS_TEST_DIR;
const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
function snapshot(map, below = false) {
  const snap = {};
  for (const k of SNAP_KEYS) {
    const os = k === 'os' ? map.os : null;
    if (os && Array.isArray(os.items) && Array.isArray(os.doors)) {
      const copy = {};
      for (const key of Object.keys(os)) {
        if (OS_SHARED.has(key)) { if (FREEZE_SHARED) os[key].forEach(deepFreeze); copy[key] = os[key].slice(); } else copy[key] = structuredClone(os[key]);
      }
      snap.os = copy;
    } else if (k === 'fog' && map.fog && Array.isArray(map.fog.ops)) {
      const { ops, ...rest } = map.fog;
      snap.fog = { ...structuredClone(rest), ops: ops.map((o) => { if (!FOG_SHARED.has(o.shape)) return structuredClone(o); if (FREEZE_SHARED) deepFreeze(o); return o; }) };
    } else snap[k] = structuredClone(map[k]);
  }
  // (9 Dec 2026) Drop's Below, set with the Ground in one step (Draw → Ground): undone with it. The rest of the living
  // settings are sliders and stay out of the steps (live.set makes none)
  // (audit 25 Dec 2026: only a step of the Ground holds it. Every step did, so Ctrl Z of a moved token also turned back a Below picked since)
  if (below && map.live && map.live.drop && map.live.drop.below) snap.dropBelow = map.live.drop.below;
  snap.trip = { n: travelN, at: Date.now(), led: structuredClone(travelLeds.get(map) || {}) }; // (Glinn 25 Dec 2026: for travelStay)
  return snap;
}
// what a step holds on top of the step under it: a shared thing it has in common with that one counts as a pointer
const sharedSize = new WeakMap();
function stepSize(snap, under) {
  let n = 32;
  for (const k of Object.keys(snap)) {
    const os = k === 'os' ? snap.os : null;
    if (os && Array.isArray(os.items) && Array.isArray(os.doors)) {
      const had = new Set(under && under.os ? [...(under.os.items || []), ...(under.os.doors || [])] : []);
      n += 2 * k.length + 32;
      for (const key of Object.keys(os)) {
        n += 2 * key.length;
        if (!OS_SHARED.has(key)) { n += sizeOf(os[key]); continue; }
        n += 32;
        for (const x of os[key]) { if (had.has(x)) { n += 8; continue; } let z = sharedSize.get(x); if (z === undefined) { z = sizeOf(x); sharedSize.set(x, z); } n += z; }
      }
    } else if (k === 'fog' && snap.fog && Array.isArray(snap.fog.ops)) {
      const had = new Set((under && under.fog && under.fog.ops) || []);
      const { ops, ...rest } = snap.fog;
      n += 2 * k.length + 40 + sizeOf(rest);
      for (const x of ops) { if (had.has(x)) { n += 8; continue; } if (!FOG_SHARED.has(x.shape)) { n += sizeOf(x); continue; } let z = sharedSize.get(x); if (z === undefined) { z = sizeOf(x); sharedSize.set(x, z); } n += z; }
    } else n += 2 * k.length + sizeOf(snap[k]);
  }
  return n;
}
// (audit TRAVEL-3, 17 Dec 2026) Go, Halt, the speed and the way make no undo step, so an undo keeps the travel as it is
// now (keepTravel) and only Reset to normal's own step puts it back. The things put back lie in the frame of the travel
// the step was taken with (its base): they are set into the live one's, so each shows where it showed then, or as far
// behind as the ground has come since
function travelRebase(map, sTr, lTr) {
  const S = Travel.clean(sTr); const L = Travel.clean(lTr); if (!L) return;
  const Bs = S ? S.base : [0, 0]; const Bl = L.base; const g = (map.grid && map.grid.size) || 1;
  for (const l of map.layers || []) {
    if (l.role !== 'token' || Travel.rides(l) || !Number.isFinite(l.x)) continue;
    const a = Array.isArray(l.at) ? l.at : Bs; const dx = (Bl[0] - a[0]) * g; const dy = (Bl[1] - a[1]) * g;
    if (dx || dy) { l.x = r3(l.x - dx); l.y = r3(l.y - dy); }
    delete l.at;
  }
  const dx = (Bl[0] - Bs[0]) * g; const dy = (Bl[1] - Bs[1]) * g;
  if (dx || dy) travelScenery(map, null, -dx, -dy);
}
// (Glinn 25 Dec 2026) what was set on the Travel card since the step (its own speed, goes with the map, who rides) stays as
// well, and nothing jumps: a thing no hand has moved since stays where it is seen now; one a hand did move goes back to
// where it was, and from there as far as the travel has taken it since. A token that goes by where it stands (Auto) and was
// moved, or whose boat was, is on its boat again if it was then
function travelBefore(map, snap) { // (read while the map is still as it is now)
  const T = snap.trip; const led = travelLeds.get(map); if (!T || (!map.travel && !led)) return null;
  const now = Date.now(); const V = new Map(); const S = new Map();
  for (const l of map.layers) if (goer(l)) V.set(l.id, { l, at: travelSeen(map, l, now), gone: travelGone(map, led || {}, l, now) });
  for (const l of snap.layers) if (goer(l)) S.set(l.id, { at: travelSeen(snap, l, T.at), gone: travelGone(snap, T.led, l, T.at) });
  return { now, V, S, n: T.n, p0: Travel.pos(snap.travel, T.at) };
}
function travelStay(map, { now, V, S, n, p0 }) {
  const led = travelLed(map); const tr = map.travel; const g = cellOf(map); const at = Travel.pos(tr, now); const p = [at[0], at[1]];
  const went = new Map(); const hand = new Set(); // (how far the travel has taken each since the step; the assets a hand moved)
  const plus = (a, b) => [a[0] + b[0], a[1] + b[1]]; const less = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const put = (l, q) => { const d = less(q, travelSeen(map, l, now)); if (Math.hypot(d[0], d[1]) > 6e-4) { l.x = r3(l.x + d[0]); l.y = r3(l.y + d[1]); } };
  const list = map.layers.filter((l) => goer(l) && S.has(l.id));
  for (const l of [...list.filter((x) => x.role === 'asset'), ...list.filter((x) => x.role === 'token')]) { // (the boats before who rides on them)
    const s = S.get(l.id); const v = V.get(l.id); const L = v && v.l; const e = led[l.id]; const set = !!(e && e.n > n);
    const d = v ? less(v.gone, s.gone) : null; const o = v ? less(v.at, plus(s.at, d)) : null; const moved = !v || Math.hypot(o[0], o[1]) > 0.004;
    const boat = l.role === 'token' && typeof l.ride === 'string' ? map.layers.find((x) => x.id === l.ride && x.role === 'asset') : null;
    let keep = !!L && (set || (l.goes === L.goes && l.own === L.own && l.ride === L.ride));
    if (l.role === 'asset') { if (moved) hand.add(l.id); if (keep && !set && !Travel.rides(l)) keep = false; } // (scenery: travelRebase has set it down)
    else if (keep && l.goes == null && L.goes == null && (moved || (boat && l.ride !== L.ride && hand.has(boat.id)))) keep = false;
    if (keep) {
      for (const k of ['goes', 'own', 'oref', 'ride', 'at']) if (L[k] === undefined) delete l[k]; else l[k] = structuredClone(L[k]);
      if (typeof l.ride === 'string' && !map.layers.some((x) => x.id === l.ride)) delete l.ride;
      put(l, plus(s.at, d)); went.set(l.id, d);
      continue;
    }
    if (boat && !boat.goes && l.goes == null) delete l.ride;
    let w = null;
    if (Travel.rides(l) || boat) {
      const k = l.role === 'asset' && l.own > 0 && tr && tr.sq > 0 ? l.own / tr.sq - 1 : 0;
      w = boat ? went.get(boat.id) || [0, 0] : [(p[0] - p0[0]) * k * g, (p[1] - p0[1]) * k * g];
      put(l, plus(s.at, w));
    } else w = less(travelSeen(map, l, now), s.at);
    went.set(l.id, w); led[l.id] = { a: plus(s.gone, w), p: [p[0], p[1]], n: e ? e.n : 0 };
  }
}
function restore(map, snap, keepTravel = false) {
  const live = keepTravel && map.travel ? { travel: map.travel, travelStart: map.travelStart } : null;
  const stay = keepTravel && (map.travel || !snap.travel); const was = stay ? travelBefore(map, snap) : null;
  for (const k of SNAP_KEYS) if (k in snap) map[k] = snap[k];
  if (live) { map.travel = live.travel; map.travelStart = live.travelStart; travelRebase(map, snap.travel, live.travel); }
  if (was) travelStay(map, was); else if (!stay) travelLeds.set(map, (snap.trip && snap.trip.led) || {});
  if (snap.dropBelow && map.live && map.live.drop) map.live.drop = { ...map.live.drop, below: snap.dropBelow }; }

module.exports = {
  soundName,
  hexOn, bigSnap, CHANGE, travelHalt, travelAnew, markStep, layerStep, dropCovered, cleanLive, defaultOs, cleanOs, emptyMap, normalize, apply, expire, recordSeen, recordSight, newId, History, defaultGrid, okMeta, sceneOf, sceneMatches, sceneStats, sightStats, sizeOf, OS_MAX, HIST_MAP_MAX, HIST_POOL_MAX };
