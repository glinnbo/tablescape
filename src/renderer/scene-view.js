// Renders one map. Used by the GM window (one view, with camera and editing)
// and by the table window (live view + a paused, preloaded prep view).
//
// Two coordinate systems:
//   table inches: the physical TV surface (0,0 = top left of the screen)
//   map inches:   the map's own space. map.view = { x, y, zoom } places it on the table:
//                 tableInches = view.xy + mapInches * zoom
// Everything that belongs to the map (background, tokens, fog, grid, effects,
// spell areas) lives in map inches, so moving the map moves all of it.
// Weather and "table" overlays ignore the view: they cover the whole TV.
//
// Layer order, bottom to top:
//   map background > (grid, when it lies under the assets) > assets, atmosphere overlays > (the water's effects >
//   the sky, while the map is Flying high > travel assets on the water, while a map has one) > atmosphere effects > travel assets over the effects >
//   grid > magical darkness > tokens >
//   darkness and lights > spell areas > pen drawings > labels, markers, counters > spell badges > fog >
//   weather overlays > weather > ink (chalk, ruler, spotlight, round badge, GM notes) > GM handles > pings
'use strict';

const FogCache = new Map(); // mapId -> fog object (fog is only resent when it changed)
const MaskCache = new Map(); // fog op id -> the picture of a folded fog
const FOG_SCALE = 0.5;
const FOG_M = 40; // fog canvas overhangs the table so the soft edge never shows at the border
const FOG_FADE = 600; // (YE10: ms the fog fades on the TV at Reveal all, Cover all and the fog switch)
const GM_FOG_TINT = '#16244a'; // (YE13: the GM's covered fog, told apart from explored ground)
const FOG_BLUR = 6; // the fog's soft edge in table pixels (drawn into the fog picture, 4.4)
const T0 = 1.7e9; // seconds; keeps animation time small so the trig stays smooth

// Beta 3.33: an Oldschool map's door and window leaves, from the pictures in doors/ (made at 140 dots a square):
// strips of any length (an end, the middle as often as it fits, the other end), about 0.24 squares of body (Beta 3.35:
// twice the 0.12 of 3.33); glass a little brighter, so it reads as a window. parts(): the leaves of one opening, in map inches.
const OsLeaves = (() => {
  const DIR = new URL('doors/', document.baseURI).href;
  const leafOf = (pre, more) => ({ pre, ends: ['hinge', 'latch'], ...more });
  const DOOR = { h: 40, end: 18, piv: 5, k: 1.2 }; const WIN = { h: 22, end: 12, piv: 4, k: 1.49 };
  const KIND = {
    wood: leafOf('leaf_wood', DOOR), metal: leafOf('leaf_metal', DOOR), stone: leafOf('leaf_stone', DOOR),
    portcullis: { pre: 'portcullis', ends: ['end_left', 'end_right'], h: 30, end: 14, k: 1.2, lift: true },
    wire: leafOf('leaf_wire', DOOR),
    clear: leafOf('glass_clear', { ...WIN, glass: true }), leaded: leafOf('glass_leaded', { ...WIN, glass: true }), stained: leafOf('glass_stained', { ...WIN, glass: true }),
    shutter: leafOf('shutter_wood', WIN),
    bars: { pre: 'window_bars', ends: ['end_left', 'end_right'], h: 22, end: 12, k: 1.49, fixed: true },
  };
  const imgs = new Map(); let loading = null; const waiting = new Set();
  const names = () => Object.values(KIND).flatMap((K) => [`${K.pre}_${K.ends[0]}`, `${K.pre}_middle`, `${K.pre}_${K.ends[1]}`]);
  function ready(cb) {
    if (imgs.size && [...imgs.values()].every((i) => i.complete && i.naturalWidth)) return true;
    waiting.add(cb);
    if (!loading) {
      loading = Promise.all(names().map((n) => new Promise((res) => { const i = new Image(); i.onload = res; i.onerror = res; i.src = `${DIR}${n}.png`; imgs.set(n, i); })))
        .then(() => { const w = [...waiting]; waiting.clear(); for (const f of w) try { f(); } catch (err) { console.error(err); } });
    }
    return false;
  }
  const urls = new Map();
  function strip(kind, n, mirror) {
    const key = `${kind}|${n}|${mirror ? 1 : 0}`;
    if (urls.has(key)) return urls.get(key);
    const K = KIND[kind]; const H = Math.max(4, Math.round(K.h * K.k));
    const c = document.createElement('canvas'); c.width = Math.max(2, n); c.height = H;
    const g = c.getContext('2d', { willReadFrequently: !!K.glass }); g.imageSmoothingQuality = 'high';
    if (mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
    const a = imgs.get(`${K.pre}_${K.ends[0]}`); const mid = imgs.get(`${K.pre}_middle`); const b = imgs.get(`${K.pre}_${K.ends[1]}`);
    const e = Math.min(K.end, c.width / 2);
    g.drawImage(a, 0, 0, a.naturalWidth, a.naturalHeight, 0, 0, e, H);
    for (let x = e; x < c.width - e; x += mid.naturalWidth) { const w = Math.min(mid.naturalWidth, c.width - e - x); g.drawImage(mid, 0, 0, w, mid.naturalHeight, x, 0, w, H); }
    g.drawImage(b, 0, 0, b.naturalWidth, b.naturalHeight, c.width - e, 0, e, H);
    if (K.glass) {
      const d = g.getImageData(0, 0, c.width, H); const p = d.data;
      for (let i = 0; i < p.length; i += 4) { p[i] = p[i] * 1.18 + 12; p[i + 1] = p[i + 1] * 1.18 + 12; p[i + 2] = p[i + 2] * 1.18 + 12; p[i + 3] = p[i + 3] * 1.15; }
      g.putImageData(d, 0, 0);
    }
    const url = c.toDataURL('image/png'); c.width = c.height = 0;
    if (urls.size > 300) urls.clear();
    urls.set(key, url); return url;
  }
  // one opening of len map inches (sq: a square): [{ url, x, w, h, hinge: [x, 0], turn: 1 | -1 | 0, lift? }]
  function parts(leaf, win, len, sq) {
    const kind = KIND[leaf] ? leaf : win ? 'clear' : 'wood'; const K = KIND[kind];
    const u = sq / 140; const H = Math.max(4, Math.round(K.h * K.k)) * u;
    if (K.lift || K.fixed) return [{ url: strip(kind, Math.round(len / u), false), x: 0, w: len, h: H, hinge: [0, 0], turn: 0, lift: !!K.lift }];
    const gap = 2 * u; const dg = 2 * u;
    if (len / sq < 1.75) { const L = len - 2 * gap; return [{ url: strip(kind, Math.round(L / u), false), x: gap, w: L, h: H, hinge: [gap + K.piv * u, 0], turn: 1 }]; }
    const L = (len - 2 * gap - dg) / 2; const n = Math.round(L / u);
    return [
      { url: strip(kind, n, false), x: gap, w: L, h: H, hinge: [gap + K.piv * u, 0], turn: 1 },
      { url: strip(kind, n, true), x: len - gap - L, w: L, h: H, hinge: [len - gap - K.piv * u, 0], turn: -1 },
    ];
  }
  return { ready, parts, KIND };
})();

const REST_GAP = 250; // (24 Dec 2026) while the map is moved, the light TV draws its effects anew this seldom, see restMove
const LITE_GAP = 1000 / 20; // (ms between two drawings of the light trees, water and glows on the TV: see treeLoop)
const TV_GAP = 1000 / 60; // (ms between two drawings of the effects on the TV: see loop)
// (review 14 Dec 2026, point 17, Glinn: "make the boat kind of bob back and forth just a tiny little bit") Bob, a
// placed asset's idle motion: a slow rock of a degree or two, a drift of a few pixels and a faint rise and fall, four
// slow paces that never line up; ph (from the asset's id) puts each asset out of step. k: its Strength (0.1 to 1).
// The time is wrapped to each pace's own period first (the animation rules: no raw time into a CSS value); the paces
// never change, so no rate times the time. rot in degrees; ax, ay: the drift along and across the asset, in its widths.
const BOB_P = [6.7, 11.3, 9.1, 5.3]; // (seconds: the rock, the drift along, the drift across, the rise and fall)
const BOB_GAP = 32; // (ms: about 30 a second. Its fastest point moves under 0.1 px a frame at that rate)
function bobPose(t, ph, k) {
  const a = (P) => (((t % P) + P) % P) / P * Math.PI * 2;
  return {
    rot: k * 3 * Math.sin(a(BOB_P[0]) + ph),
    ax: k * 0.05 * Math.sin(a(BOB_P[1]) + ph * 1.7),
    ay: k * 0.05 * Math.sin(a(BOB_P[2]) + ph * 2.3),
    sc: 1 + k * 0.03 * Math.sin(a(BOB_P[3]) + ph * 0.7),
  };
}
const TAU_ = Math.PI * 2;
const ph01 = (t, P) => (((t % P) + P) % P) / P; // (0..1 in a fixed period: no rate ever times the time)
const snP = (t, P, o = 0) => Math.sin(ph01(t, P) * TAU_ + o);
const smE = (a, b, x) => { const q = Math.min(1, Math.max(0, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
const PX = 1 / 200; // (the motions page's pixels, for an asset 200 px long)
// (17 Dec 2026, Glinn's motions page 2) the hull each water motion gives the wave field (wake-gl.js): a boat's pointed
// bow, a raft's square, a serpent's body; how deep it presses, how much foam, how long the waves last
const WAKE_SHAPE = { drift: { shape: 0, depth: 0.45, foam: 0.45, fade: 0.984 }, row: { shape: 0, depth: 0.6, foam: 0.6 }, rapids: { shape: 1, depth: 0.7, foam: 0.5, rough: 1 }, sail: { shape: 0, depth: 0.8, foam: 0.8 }, swim: { shape: 2, depth: 0.6, foam: 0.5 } };
// (17 Dec 2026, Glinn: his boat's wake was "in the wrong place, pointing the wrong way") a travel asset's hull: its long
// side, whichever side of the picture that is (an upright boat turned 90° to the way has its length in the picture's
// height), its half length and half width, and the angle its bow points to (an upright picture: its top; a wide one:
// its right, or its left when flipped)
const hullOf = (l, n, g) => {
  const hw = (l.w || g) / 2; const hh = n && n.nw ? (hw * n.nh) / n.nw * (l.stretch || 1) : hw / 2;
  const r = ((l.rotation || 0) * Math.PI) / 180;
  return hh > hw ? { len: hh, wid: hw, ang: r - Math.PI / 2 } : { len: hw, wid: hh, ang: r + (l.flip ? Math.PI : 0) };
};
const WAKE_FLOW = { current: 0.9, rapids: 1.6 }; // (17 Dec 2026, Glinn: "like the demo": the water runs past a still boat; map inches a second, as fast as their streaks)
const WAKE_OUT = { lift: 0.35, hold: 1, end: 3.2, most: 8 }; // (the waves of a token that left the water, seconds: it is out, they begin to fade, they are gone; and how many such at once)
const WAKE_WATER = new Set(['water', 'current', 'rapids']); // (17 Dec 2026, Glinn: a token on painted water leaves a wake)
const wakeOf = (l) => (l.wake == null ? 0.5 : l.wake); // (D7, Glinn 17 Dec 2026: a travel asset's wake, dust or trail: none set is the default)
// (17 Dec 2026, Glinn) a travel asset's motion (l.tmo): each a few paces of its own, fixed (no rate times the time),
// each [size, seconds]; h: a second, quicker pace on top of the rock (the rapids' toss, the rowing stroke's pull)
const TMO = {
  drift: { rot: [2.2, 5.3], ax: [0.012, 7.1], ay: [0.02, 6.1], sc: [0.012, 4.3] },
  row: { rot: [1.2, 3.9], ax: [0.03, 2.1, 0.35], ay: [0.008, 4.7], sc: [0.01, 2.1] },
  rapids: { rot: [4.5, 1.3, 0.45], ax: [0.02, 0.9], ay: [0.035, 1.1], sc: [0.02, 0.8] },
  walk: { rot: [0.8, 1.9], ax: [0.006, 0.95], ay: [0.004, 1.9], sc: [0.012, 0.95] },
  trot: { rot: [1.4, 1.1], ax: [0.012, 0.55], ay: [0.006, 1.1], sc: [0.022, 0.55] },
  gallop: { rot: [2.2, 0.84], ax: [0.03, 0.42, 0.3], ay: [0.008, 0.84], sc: [0.04, 0.42] },
  // (17 Dec 2026, Glinn's motions page 2) shaped paces: a pose for a time (each in a fixed period, every change eased so
  // nothing jumps). ax, ay: shares of its length; rot: degrees; h: how high a flyer is now (0 low .. 1 high)
  sail: { pose: (t) => { const q = ph01(t, 6.5); const gust = smE(0, 0.3, q) * (1 - smE(0.45, 1, q)); return { ax: 5 * gust * PX, ay: (2 * gust + snP(t, 5.2)) * PX, rot: 1.6 * snP(t, 7.3) + 1.2 * gust, sc: 1 }; } }, // (leans and surges in the gusts)
  swim: { pose: (t) => ({ ax: 0, ay: 4 * snP(t, 1.9) * PX, rot: 7 * snP(t, 1.9, -0.6), sc: 1 }) }, // (side to side)
  lumber: { pose: (t) => { // (heavy steps: it sinks at each, leans to the foot it stands on, riders bounce)
    const q = ph01(t, 1.6); const fall = q < 0.12 ? q / 0.12 : 1 - smE(0.12, 0.7, q); const side = ph01(t, 3.2) < 0.5 ? 1 : -1; const env = smE(0, 0.3, q) * (1 - smE(0.75, 1, q));
    return { ax: 0, ay: 1.5 * side * env * PX, rot: 2.4 * side * env, sc: 1 - 0.03 * fall, bounce: Math.max(0, 1 - q / 0.25) };
  } },
  skitter: { pose: (t) => { // (quick jitters, then a still beat)
    const q = ph01(t, 3.1); const still = 1 - 0.85 * smE(0.78, 0.82, q) * (1 - smE(0.96, 1, q));
    return { ax: (2 * snP(t, 0.23) + 1.4 * snP(t, 0.37)) * still * PX, ay: (1.5 * snP(t, 0.31) + snP(t, 0.17)) * still * PX, rot: (3 * snP(t, 0.29) + 2 * snP(t, 0.53)) * still, sc: 1 };
  } },
  wingbeat: { air: true, pose: (t) => { // (three beats lift it, then a long calm glide down)
    const q = ph01(t, 7); const b = ph01(q * 7, 0.6) * TAU_; const gl = smE(0.24, 0.3, q) * (1 - smE(0.96, 1, q)); const bt = 1 - gl;
    const hg = q < 0.27 ? 0.55 + 0.45 * smE(0, 0.27, q) : 1 - 0.45 * smE(0.27, 1, q);
    return { ax: bt * 2 * Math.sin(b) * PX, ay: (bt * -2 * Math.cos(b) + gl * 2 * snP(t, 4.4)) * PX, rot: bt * 0.8 * snP(t, 0.6) + gl * 3 * snP(t, 5.1), sc: 0.92 + 0.14 * hg, h: hg };
  } },
  hover: { air: true, pose: (t) => ({ ax: 1.5 * snP(t, 5.3) * PX, ay: 1.5 * snP(t, 6.1) * PX, rot: 25 * snP(t, 24), sc: 1, h: 0.45 + 0.12 * snP(t, 4) }) }, // (floats up and down, turns slowly)
  sway: { air: true, pose: (t) => ({ ax: 2 * snP(t, 8) * PX, ay: 5 * snP(t, 6.3) * PX, rot: 4 * snP(t, 6.3, 0.4), sc: 1, h: 0.85 + 0.05 * snP(t, 9) }) }, // (a slow pendulum under the balloon)
};
function travelPose(t, ph, kind) {
  const d = TMO[kind]; if (!d) return null;
  if (d.pose) return d.pose(t + ph * 3.1); // (ph: each its own moment in the pace)
  const a = (P) => (((t % P) + P) % P) / P * Math.PI * 2;
  const one = (q, o) => q[0] * (Math.sin(a(q[1]) + ph * o) + (q[2] ? q[2] * Math.sin(a(q[1] / 2.13) + ph * o * 1.3) : 0));
  return { rot: one(d.rot, 1), ax: one(d.ax, 1.7), ay: one(d.ay, 2.3), sc: 1 + one(d.sc, 0.7) };
}
const SURFACE = new Set(['water', 'current', 'rapids', 'bubbling', 'fish', 'surf', 'blood', 'acid', 'lava', 'swamp', 'ice', 'oil', 'caustics']); // (17 Dec 2026) the water's own effects: a travel asset on the water lies on them
const SP_OUT = 600; const SP_IN = 350; // (YI17: a spell area fades away and back in, ms)
class SceneView {
  static alive = new Set(); // (Speed 9, WI7) the views that are not closed
  constructor(host, { gm = false } = {}) {
    SceneView.alive.add(this); // (Speed 9, WI7)
    this.gm = gm;
    // (16 Dec 2026, Glinn: hidden weather is gone on the GM screen too, no longer faint (YF8); only the weather panel shows it is set)
    this.root = div('sv');
    this.world = div('sv-world');
    this.mapA = div('sv-map');
    this.bgLayer = div('sv-bg');
    this.overlaysEl = div('sv-overlays');
    this.assetsEl = div('sv-assets');
    this.mapA.append(this.bgLayer);
    this.mapA2 = div('sv-map'); // assets and atmosphere overlays: the grid can lie between them and the background
    this.mapA2.append(this.assetsEl, this.overlaysEl);
    // Prototype 18: assets "in front of the effects": above the mist and smoke (and the grid), still under the tokens and the light
    this.mapA3 = div('sv-map');
    this.assetsFrontEl = div('sv-assets sv-assets-front');
    this.mapA3.append(this.assetsFrontEl);
    // Prototype 23: assets above the tokens (tree tops, roofs, bridges): on the TV see-through where a token stands under
    // them, on your screen half see-through
    this.mapA4 = div('sv-map sv-overmap');
    this.assetsOverEl = div('sv-assets sv-assets-over');
    this.mapA4.append(this.assetsOverEl);
    // (17 Dec 2026, Glinn: "on the water" put the boat under the water) a travel asset on the water: above the water's
    // own effects (cv.surf: water, current, rapids, lava …), under mist and smoke
    this.mapAW = div('sv-map');
    this.assetsTwEl = div('sv-assets sv-assets-tw');
    this.mapAW.append(this.assetsTwEl);
    // (17 Dec 2026, Glinn) a travel asset over the effects: above the mist and smoke, still under the grid and the light
    this.mapAT = div('sv-map');
    this.assetsTrEl = div('sv-assets sv-assets-tr');
    this.mapAT.append(this.assetsTrEl);
    this.mapB = div('sv-map');
    this.tokensEl = div('sv-tokens');
    this.mapB.append(this.tokensEl);
    // Prototype 14: the name tags in a layer of their own above the light, so darkness never swallows them (under the fog)
    this.mapT = div('sv-map sv-tagmap');
    this.tagsEl = div('sv-tags');
    this.mapT.append(this.tagsEl);
    this.cv = {
      sway: layerCanvas('sv-sway', 3840), // (Beta 3.1) the map picture moving where Sway is painted: as sharp as the map
      sun: layerCanvas('sv-sun', 1280), // (review 14 Dec 2026) Daylight's new kinds: their light, laid on the map in 'color-dodge' mode (daylight.js)
      surf: layerCanvas('sv-surf', 1280), // (17 Dec 2026) the water's effects, under a travel asset on the water: only while the map has one
      atmo: layerCanvas('sv-atmo', 1280),
      crit: layerCanvas('sv-crit', 2560), // Second Builder (second-ground-life): critters, sharper than the effects layer, under the grid
      fly: layerCanvas('sv-fly', 2560), // Second Builder (second-birds): birds, bats, insects: above the tree tops, under the light and the fog
      edge: layerCanvas('sv-edge', 1920), // (Beta 3.64) the GM's outlines of the painted areas, while Effects → Elements is open
      grid: layerCanvas('sv-gridc', 3840),
      veil: layerCanvas('sv-veil', 1280), // magical darkness: above the grid, under the tokens
      light: layerCanvas('sv-light', 960),
      glow: layerCanvas('sv-glow', 960), // the colour lights throw on the map, blended in 'color' mode
      sec: layerCanvas('sv-sec', 1920), // (8 Dec 2026) CPRED security pieces and cover: the pictures, under the tokens
      secg: layerCanvas('sv-secg', 1280), // their camera cones, laser beams and lamps, blended in 'screen' mode above the light
      wet: layerCanvas('sv-wet', 1280), // (6 Dec 2026) the lights mirrored in a wet floor, and Neon fog over them (8 Dec), blended in 'screen' mode
      dv: layerCanvas('sv-dv', 640), // (Prototype 14) where only darkvision sees: grey, blended in 'saturation' mode
      spell: layerCanvas('sv-spell', 1600),
      weather: layerCanvas('sv-weather', 1280),
      moment: layerCanvas('sv-moment', 1280), // screen moments (moments.js): over everything on the map
    };
    // pen drawings: map space, so they stay put on the map
    this.mapC = div('sv-map sv-drawmap');
    this.penSvg = svgEl('svg', { class: 'sv-pen', width: 1, height: 1 });
    this.mapC.append(this.penSvg);
    // text labels, markers and counters: table space at a fixed physical size
    this.annoEl = div('sv-anno');
    // ink: chalk, ruler and spotlight (sent live by the GM), round badge, GM notes
    this.inkEl = div('sv-ink');
    this.spotEl = div('sv-spot');
    this.inkSvg = svgEl('svg', { class: 'sv-ink-svg' });
    this.inkSvg.innerHTML = '<defs><filter id="chalk-grain" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="3"/></filter></defs>';
    this.measureEl = div('sv-measure-label');
    this.notesEl = div('sv-notes');
    this.roundEl = div('sv-round');
    this.roundEl2 = div('sv-round far'); // the same badge turned towards the far side of the table
    // a new round is announced with a banner across the table, once per long side
    this.roundBanners = ['near', 'far'].map((side) => div(`sv-round-banner ${side}`));
    this.inkEl.append(this.spotEl, this.inkSvg, this.measureEl, this.notesEl, ...this.roundBanners, this.roundEl, this.roundEl2);
    this.hud = 1; this.hudBoth = true; // size of text and panels on the TV, players on both long sides
    this.tokLook = { pic: { ...Geom.PIC_DEFAULT }, numbers: true, turnGlow: true, shadow: false, tagSize: 1, conds: true }; // 4.10: Options → Tokens
    this.roundLook = { x: 0.07, y: 0.07, size: 1.4, banner: true, mode: 'auto' }; // where the round sits (near copy), its size
    this.roundSeen = null; // { mapId, n } the round last shown, to announce a new one
    this.labelsEl = div('sv-labels');
    this.fogEl = document.createElement('canvas');
    this.fogEl.className = 'sv-fog';
    this.picks = new Set(); // (GM: doors and lights picked with the Select box, by id: setPicks)
    this.unseen = new Set(); // (the tokens out of the party's sight: markUnseen)
    this.tableOv = div('sv-table-ov');
    this.wallsEl = div('sv-walls'); // GM only: walls and doors (Walls tool), door markers (Select tool)
    this.glassEl = div('sv-walls sv-glass'); // (Prototype 14) TV only: the windows, under the fog
    this.areasEl = div('sv-areas'); // GM only: marked areas, the room under the mouse, an area being drawn (Fog tool)
    this.areaMode = false; this.roomPreview = null; this.areaDraft = null; this.areaSig = '';
    this.wallMode = false; // false | 'doors' | 'edit'
    this.wallSel = null; this.wallPreview = null; this.wallSig = '';
    this.handlesEl = div('sv-handles');
    this.gizmoEl = div('sv-handles sv-gizmos'); // (Beta 3.10: the frame round a picked asset)
    this.gizmoOn = false; this.gizmoId = null; this.gizmoSig = '';
    this.marks = div('sv-marks');
    this.trArrowsEl = div('sv-tr-arrows'); // (17 Dec 2026, travel maps: arrows at the table's edge for tokens left behind)
    this.wakeCv = document.createElement('canvas'); this.wakeCv.className = 'sv-wake'; this.wakeP = []; this.wakeAcc = new Map(); // (travel maps: a wake or dust behind a travel asset, under it)
    // GM only: the map goes on beyond the TV's edge; that part is dimmed (things there can still be reached)
    this.offEl = div('sv-off');
    this.moments = []; this.momentsLive = false; this.momentSig = '';
    // Beta 3.20: living trees: one canvas per level that has any (made when the first tree comes), see drawTrees
    this.tcv = {}; this.treeN = 0; this.treeAt = 0; this.treeWindNow = null; this.treeShadows = true;
    this.unTrees = typeof Trees === 'object' ? Trees.onChange(() => { if (this.map && !this.dead) { this.renderLayers(); this.redrawSoon(); this.updateAnimation(); } }) : null;
    this.world.append(this.mapA, this.cv.sway.el, this.mapA2, this.cv.sun.el, this.cv.surf.el, this.wakeCv, this.mapAW, this.cv.atmo.el, this.cv.crit.el, this.mapAT, this.cv.grid.el, this.mapA3, this.cv.veil.el, this.cv.dv.el, this.cv.sec.el, this.mapB, this.mapA4, this.cv.fly.el, this.cv.light.el, this.cv.glow.el, this.cv.wet.el, this.cv.secg.el, this.cv.spell.el,
      this.mapC, this.mapT, this.annoEl, this.glassEl, this.labelsEl, this.fogEl, this.offEl, this.wallsEl, this.areasEl, this.tableOv, this.cv.weather.el, this.cv.moment.el, this.inkEl, this.cv.edge.el, this.handlesEl, this.gizmoEl, this.marks, this.trArrowsEl);
    seeEl(this.wakeCv, false); for (const c of Object.values(this.cv)) layerSeen(c);
    this.root.appendChild(this.world);
    host.appendChild(this.root);

    this.cam = { s: 1, tx: 0, ty: 0, auto: true };
    this.map = null;
    this.view = null;
    this.playing = true;
    this.nodes = new Map();
    this.broken = new Set();
    this.bgNode = null;
    this.selected = null; // token id
    this.selAssets = new Set();
    this.selectedMark = null; // marker, counter, note or text label
    this.chalk = new Map(); // live chalk strokes: id -> { pts (map inches), color, w (table inches), t, ended, els }
    this.measureState = null;
    this.spot = null;
    this.inkTimer = 0;
    this.penSig = ''; this.annoSig = ''; this.noteSig = ''; this.roundSig = '';
    this.selectedFx = null; this.selectedFxs = new Set(); // (XA7: several picked on the map)
    this.selectedSpell = null;
    this.showHandles = false;
    this.ghost = null; // spell preview while placing
    this.gridPreview = null; // grid preview while matching a printed grid
    this.geoCache = new Map();
    this.fogSig = '';
    this.gridSig = '';
    this.sizeSig = '';
    this.labelSig = '';
    this.handleSig = '';
    this.pinned = null;
    this.raf = 0;
    this.lastFrame = 0;
    this.stats = { frames: 0, spells: 0, emitters: 0, regions: 0, veil: 0, lights: 0, weather: 'none', sight: 0, shadowed: 0 };
    this.handlers = { render: [], broken: [], pin: [], thunder: [], trArrow: [] };
    this.strikeAt = 0;
    this.strikeSeed = 1;
    this.heardFlash = new Set();
    this.turnIds = new Set(); // tokens whose turn it is (initiative)
    this.loop = this.loop.bind(this);
    this.ro = new ResizeObserver(() => (this.cam.auto ? this.fit() : this.applyCamera()));
    this.ro.observe(this.root);
    // 2.3: animated assets drawn from frame sheets (anim.js), their own clock; videos and sheets off the screen rest
    this.baked = new Set();
    this.bakedRaf = 0; this.bakedLast = 0;
    this.animMode = gm ? 'light' : 'smooth'; // the GM screen draws them lighter (Options → Performance)
    this.fxMode = gm ? 'light' : 'smooth'; // Prototype 19: the effects, weather and flickering light on the GM screen too
    this.bakedLoop = this.bakedLoop.bind(this);
    // (point 17) the assets that bob, their own small clock (bobLoop); none while Windows has its animations off
    this.bobs = new Set(); this.bobRaf = 0; this.bobLast = 0; this.bobT = null;
    this.bobLoop = this.bobLoop.bind(this);
    this.calmMq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.calmOn = () => this.updateBob(); if (this.calmMq && this.calmMq.addEventListener) this.calmMq.addEventListener('change', this.calmOn);
    this.treeLoop = this.treeLoop.bind(this); this.treeRaf = 0;
    this.io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((list) => this.onSeen(list), { rootMargin: '64px' }) : null;
    this.unAnim = typeof AnimCache === 'object' ? AnimCache.on((path, what) => this.onSheet(path, what)) : null;
  }

  // ---------- units ----------
  get ppi() { return this.view ? this.view.ppi : 50; }
  get W() { return this.view ? this.view.world.w : 1920; }
  get H() { return this.view ? this.view.world.h : 1080; }
  // (16 Dec 2026, travel maps) while the ground is drawn (drawFrame, drawTrees) the view is the ground's: shifted by how
  // far the party has come, wrapped to the map picture's length (travelTick). Everything else (the grid, the pointer,
  // the fog, labels) keeps the table's own
  get v() { return this.gOn && this.trv ? this.trv.gv : (this.map && this.map.view) || { x: 0, y: 0, zoom: 1 }; }
  // one display pixel (on a 1080p-equivalent screen) in map inches
  get pxMap() { return (this.W / 1920) / (this.ppi * this.v.zoom); }
  mapToTable(x, y) { const v = this.v; return { x: v.x + x * v.zoom, y: v.y + y * v.zoom }; }
  tableToMap(x, y) { const v = this.v; return { x: (x - v.x) / v.zoom, y: (y - v.y) / v.zoom }; }
  mapToPx(x, y) { const t = this.mapToTable(x, y); return { x: t.x * this.ppi, y: t.y * this.ppi }; }
  // the table's rectangle, in map inches
  tableRectInMap() {
    const v = this.v;
    return { x: -v.x / v.zoom, y: -v.y / v.zoom, w: this.W / this.ppi / v.zoom, h: this.H / this.ppi / v.zoom };
  }
  mapXform(ctx, res) {
    const v = this.v;
    const k = this.ppi * v.zoom * res;
    const R = this.R; // (Prototype 5: where the effect layers lie, in table pixels; the table itself unless the view is wide)
    ctx.setTransform(k, 0, 0, k, (v.x * this.ppi - (R ? R.x : 0)) * res, (v.y * this.ppi - (R ? R.y : 0)) * res);
    // (review 14 Dec 2026, point 14) what rises is seen from the eye over the TV's middle, in map inches: the same on
    // the GM screen (the TV's middle, not its window's). Its height: the falling weather's, 1.1 times the TV's longer side
    if (typeof FX === 'object' && FX.setRise) { const tw = this.W / this.ppi; const th = this.H / this.ppi; FX.setRise((tw / 2 - v.x) / v.zoom, (th / 2 - v.y) / v.zoom, (1.1 * Math.max(tw, th)) / v.zoom); }
  }
  // the eye things rise toward, in map inches (for the self-test: the GM screen and the TV agree)
  riseEye() { const v = this.v; const tw = this.W / this.ppi; const th = this.H / this.ppi; return { cx: (tw / 2 - v.x) / v.zoom, cy: (th / 2 - v.y) / v.zoom, eye: (1.1 * Math.max(tw, th)) / v.zoom }; }

  // ---------- Prototype 5: the whole map in the Build tools (GM) ----------
  // The effect layers (atmosphere, magical darkness, light, colour, spells, weather, grid) were as big as the table,
  // so beyond the TV's edge the GM saw the bare picture under a grey veil. Wide: they cover what the window shows
  // (plus a margin, so a small pan needs no new drawing), with the same number of pixels across the screen as before.
  // What keeps it affordable on a big map:
  //   - the layers follow the window, not the map: their size in pixels does not grow with the map
  //   - effects that lie off the table are kept as one picture (drawAtmoWide) that is drawn again now and then: more
  //     seldom the longer it takes, not at all when a grid square is only a few pixels on the screen
  //   - the whole view draws more seldom when a frame takes long (loop)
  setWide(on) {
    on = !!on && this.gm;
    if (on === !!this.wideOn) return;
    this.wideOn = on;
    this.root.classList.toggle('sv-wide', on);
    this.far = null;
    this.layoutLayers(true);
  }
  // what the window shows, in table pixels
  windowRect() {
    const s = this.cam.s || 1;
    return { x: -this.cam.tx / s, y: -this.cam.ty / s, w: (this.root.clientWidth || this.W) / s, h: (this.root.clientHeight || this.H) / s };
  }
  layerRect() {
    if (!this.wideOn) return { x: 0, y: 0, w: this.W, h: this.H };
    const V = this.windowRect(); const R = this.R;
    // the one in use still covers the window and is not much too big or too coarse: it stays (no drawing while panning a little)
    if (R && this.rectWide && V.x >= R.x && V.y >= R.y && V.x + V.w <= R.x + R.w && V.y + V.h <= R.y + R.h && R.w <= V.w * 1.7 && R.h <= V.h * 1.7) return R;
    const m = 0.15;
    return { x: Math.floor(V.x - V.w * m), y: Math.floor(V.y - V.h * m), w: Math.ceil(V.w * (1 + 2 * m)), h: Math.ceil(V.h * (1 + 2 * m)) };
  }
  layoutLayers(force) {
    const R = this.layerRect();
    const sig = `${R.x},${R.y},${R.w},${R.h}|${this.W}x${this.H}|${this.qres || 1}`;
    if (!force && sig === this.rectSig) return;
    this.rectSig = sig; this.R = R; this.rectWide = !!this.wideOn;
    for (const [name, c] of Object.entries(this.cv)) {
      const table = name === 'moment' || !this.wideOn; // (screen moments play on the table)
      if (name !== 'grid') c.maxW = c.baseW * (this.qres || 1) * (table ? 1 : 1.3);
      const r = table ? { x: 0, y: 0, w: this.W, h: this.H } : R;
      sizeCanvas(c, r.w, r.h);
      c.el.style.left = `${r.x}px`; c.el.style.top = `${r.y}px`;
    }
    for (const c of Object.values(this.tcv)) this.sizeTrees(c);
    this.edgeSig = ''; if (this.gm && this.areasOf) this.drawEdges(); // (Beta 3.66: the outlines lie on a layer too: drawn again where the layers now lie; they stayed where they were when the GM zoomed)
    if (this.lcv) this.sizeTrees(this.lcv);
    this.gridSig = ''; this._seen = null;
    if (this.map) { this.renderGrid(true); this.redrawSoon(); }
  }
  // own: the view asks for itself (a wake running out), nobody's hand is on it: on the GM screen no faster than its effects
  redrawSoon(own = false) {
    if (!own) this.redrawOwn = false; else if (!this.redrawRaf) this.redrawOwn = true;
    if (this.redrawRaf || this.dead) return;
    // (WE3: not a second picture in a moment the view's own loop has just drawn; and the loop counts this one as its
    // own, so it does not draw another right after)
    // (WE1: on the TV not sooner after the last picture than its own loop would draw, see TV_GAP: a thing dragged
    // made it draw as often as the screen shows a picture, twice as often as it draws when left alone)
    this.redrawRaf = requestAnimationFrame((ms) => {
      this.redrawRaf = 0;
      if (!this.map || this.lastFrame === ms) return;
      if (this.resting()) { this.rest.moved = true; return; } // (the map is being moved on the light TV: it comes with restMove's next picture, 250 ms at the most)
      const gap = !this.gm ? this.frameGap || TV_GAP : this.redrawOwn ? this.previewGap(false) : 0;
      if (gap && !this.frameDue(ms, 'nextScene', this.lastFrame, gap)) { this.redrawSoon(this.redrawOwn); return; }
      this.lastFrame = ms; this.drawFrame();
      if (!this.raf && this._fadeBusy > Date.now()) this.updateAnimation(); // (the last effect of the map was removed: that picture began its fade, the loop had already stopped and it stayed on the TV)
    });
  }
  // the rectangle the layers cover, in map inches
  layerRectInMap() {
    const v = this.v; const R = this.R || { x: 0, y: 0, w: this.W, h: this.H };
    return { x: (R.x / this.ppi - v.x) / v.zoom, y: (R.y / this.ppi - v.y) / v.zoom, w: R.w / this.ppi / v.zoom, h: R.h / this.ppi / v.zoom };
  }

  // ---------- travel maps (16 Dec 2026; travel.js) ----------
  // The ground's view: the map's own, shifted by how far the party has come (pos, in squares, times the square), less
  // whole lengths of the map picture so the piece under the table's middle is drawn (the picture lies there three times,
  // travelBg). The map's layers (picture, assets, tokens, pen) take it as their place; a token or asset is set right in
  // its node (travelNode): one that rides stays where it is on the table, one on the ground falls behind.
  travelLen() {
    const b = this.bgBox(); if (!b) return [0, 0]; // (audit TRAVEL-13: the picture as it lies, turned)
    return [b.w > 0.5 ? b.w : 0, b.h > 0.5 ? b.h : 0];
  }
  travelTick(now = Date.now()) {
    const m = this.map; const tr = m && m.travel && m.travel.on && typeof Travel === 'object' ? m.travel : this.routeEdit && m ? Travel.clean({ ...m.travel, on: true, go: false }) : null;
    if (!tr) { if (this.trv) this.travelEnd(); return; }
    const v = m.view; const g = (m.grid && m.grid.size) || 1;
    const p = Travel.pos(tr, now); const P = [p[0] * g, p[1] * g]; const B = tr.base || [0, 0];
    const L = this.travelLen(); const b = this.bgBox() || { x: 0, y: 0 };
    const c = [(this.W / this.ppi / 2 - v.x) / v.zoom, (this.H / this.ppi / 2 - v.y) / v.zoom]; // (the table's middle, in map inches)
    const kL = [0, 0]; // (whole lengths of the picture taken off: the copy under the table's middle. Never a big number to a CSS value)
    for (const i of [0, 1]) if (L[i] && m.travel?.on) kL[i] = -Math.floor((c[i] + P[i] - (i ? b.y : b.x)) / L[i]) * L[i];
    const sh = [P[0] + kL[0], P[1] + kL[1]];
    const gv = { ...v, x: v.x - sh[0] * v.zoom, y: v.y - sh[1] * v.zoom };
    // (17 Dec 2026) the copies of the picture the window shows, along the way it goes (0: the one under the middle);
    // the GM's window may show far more than the table
    const ax = tr.dir === 'n' || tr.dir === 's' ? 1 : 0; const J = [0]; let vr = null;
    if (L[ax]) {
      const V = this.gm ? this.windowRect() : { x: 0, y: 0, w: this.W, h: this.H };
      const lo = ((ax ? V.y : V.x) / this.ppi - (ax ? v.y : v.x)) / v.zoom; const hi = lo + (ax ? V.h : V.w) / this.ppi / v.zoom; vr = [lo, hi];
      const o = (ax ? b.y : b.x) - sh[ax];
      // (17 Dec 2026, Glinn: "5 times the map size is more than plenty") the middle copy and two each side at the most
      const j0 = Math.max(-2, Math.floor((Math.min(lo, c[ax]) - o) / L[ax])); const j1 = Math.min(2, Math.floor((Math.max(hi, c[ax]) - o) / L[ax]));
      for (let j = j0; j <= j1; j++) if (j) J.push(j);
    }
    // (audit TRAVEL-4) across the way too: after a turn the picture may lie shifted the other way, so the window can show
    // past its end there; the picture's copies (only the picture) fill it, at most two each side
    const Jo = [0]; const oa = 1 - ax; let vo = null;
    // After turning, cover the exposed edge until the cross-axis offset is gone.
    const cross = tr.wide || Math.abs(sh[oa]) > 1e-6;
    if (L[oa] && cross) { // (Glinn, 17 Dec 2026: an option in the Travel card, off by default)
      const V = this.gm ? this.windowRect() : { x: 0, y: 0, w: this.W, h: this.H };
      const lo = ((oa ? V.y : V.x) / this.ppi - (oa ? v.y : v.x)) / v.zoom; const hi = lo + (oa ? V.h : V.w) / this.ppi / v.zoom;
      const o = (oa ? b.y : b.x) - sh[oa];
      const j0 = Math.max(-2, Math.floor((lo - o) / L[oa])); const j1 = Math.min(2, Math.floor((hi - 1e-6 - o) / L[oa]));
      for (let j = j0; j <= j1; j++) if (j) Jo.push(j);
      vo = [lo, hi];
    }
    this.trv = { tr, cross, p, P, B, s: sh, kL, gv, L, g, c, now, ax, J, Jo, vr, vo };
    const sig = `${gv.x.toFixed(5)},${gv.y.toFixed(5)},${v.zoom}|${L}|${this.ppi}|${J}|${Jo}|${this.cam.s}|${this.routeEdit}`;
    if (sig !== this.trvSig) {
      this.trvSig = sig;
      const t = `translate(${gv.x * this.ppi}px, ${gv.y * this.ppi}px) scale(${gv.zoom})`;
      for (const el of [this.mapA, this.mapA2, this.mapAW, this.mapAT, this.mapA3, this.mapA4, this.mapB, this.mapC, this.mapT]) el.style.transform = t;
      this.travelBg();
      const guard = this.routeGround;
      if (this.groundEl && !this.groundEl.hidden && (!guard || guard.kx !== kL[0] || guard.ky !== kL[1] ||
          Math.abs(sh[0] - guard.x) > guard.w * 0.75 || Math.abs(sh[1] - guard.y) > guard.h * 0.75)) this.renderGround();
      for (const l of [...m.layers, ...(this.holders || [])]) { if (l.role !== 'token' && l.role !== 'asset') continue; const n = this.nodes.get(l.id); if (n) this.travelNode(l, n); }
      if (this.gm && this.routeEdit) this.edgeSig = this.handleSig = '';
    }
    if (this.trClones && this.trClones.length && this.bgNode && this.bgNode.kind === 'video' && now - (this.trSyncT || 0) > 1500) { // (a video map's copies: in step with it)
      this.trSyncT = now; const src = this.bgNode.el;
      for (const c of this.trClones) { if (src.paused !== c.paused) { if (src.paused) c.pause(); else c.play().catch(() => {}); } if (Math.abs(c.currentTime - src.currentTime) > 0.12) { try { c.currentTime = src.currentTime; } catch {} } }
    }
    this.travelArrows();
    this.drawWake(now);
    let gh = 0; for (const n of this.nodes.values()) if (n.ghosts) gh += n.ghosts.length;
    this.stats.travel = { p: p.map((x) => Math.round(x * 100) / 100), s: sh.map((x) => Math.round(x * 100) / 100), moving: Travel.moving(tr, now), copies: J.length, ghosts: gh };
  }
  travelEnd() {
    this.trv = null; this.trvSig = '';
    const v = this.v; const t = `translate(${v.x * this.ppi}px, ${v.y * this.ppi}px) scale(${v.zoom})`;
    for (const el of [this.mapA, this.mapA2, this.mapAW, this.mapAT, this.mapA3, this.mapA4, this.mapB, this.mapC, this.mapT]) el.style.transform = t;
    this.travelBg();
    if (this.routeGround) { this.routeGround = null; this.renderGround(); }
    this.trArrowsEl.replaceChildren(); this.trArrowSig = ''; this.trArrowList = [];
    this.wakeP = []; this.drawWake(0);
    for (const n of this.nodes.values()) { n.rock = null; if (n.box) { n.box.style.rotate = ''; n.box.style.scale = ''; n.box.style.translate = ''; } this.travelGhosts(n, []); n.el.style.translate = ''; n.el.classList.remove('sv-far'); if (n.tagBox) { n.tagBox.style.translate = ''; n.tagBox.classList.remove('sv-far'); } }
    delete this.stats.travel;
  }
  // the map picture once more before and after itself, along the way it travels (audit, 17 Dec 2026: a video map too,
  // each copy a video of its own kept in step with the map's: a video map left the table black past its end)
  travelBg() { this.travelCopies(); this.picSync(); }
  // (22 Dec 2026, pic-levels.js) a big picture and its copies on the GM screen: the size that fits how big it is shown now,
  // close up the full one in tiles over it
  picSync() { this.picAssets(); this.picMap(); }
  picAssets() {
    if (!this.gm || !this.nodes || !this.map || typeof PicLevels !== 'object') return;
    if (!this.picTold) this.picTold = () => { if (!this.dead) this.picSync(); };
    const f = ((this.v && this.v.zoom) || 1) * (this.cam.s || 1) * (window.devicePixelRatio || 1);
    for (const n of this.nodes.values()) {
      const el = n.role === 'asset' ? n.media : null; if (!el || el.tagName !== 'IMG' || !(el.naturalWidth > 0)) continue;
      const s = PicLevels.of(el, el.src, this.picTold, true); if (!s || !s.ready) continue;
      const w = parseFloat(n.el.style.width) || el.offsetWidth; const r = (w * f) / el.naturalWidth;
      const lv = s.small.find((x) => x.k === (r > 1 ? 1 : r > 0.275 ? 2 : r > 0.1375 ? 4 : 8)); const show = lv ? `url("${lv.url}")` : '';
      const all = [el]; for (const g of n.ghosts || []) { const i = g.querySelector && g.querySelector('img'); if (i && i.src === el.src) all.push(i); }
      for (const e of all) if (e.__pic !== show) { e.__pic = show; e.style.content = show; }
    }
  }
  picMap() {
    const n = this.bgNode; const deep = this.picDeep || (this.picDeep = new Map());
    const drop = () => { for (const d of deep.values()) d.remove(); deep.clear(); };
    const m = this.map;
    if (!this.gm || !n || n.kind !== 'image' || !n.nw || !m || !m.bg || m.os || m.bg.os || m.bg.sharp || typeof PicLevels !== 'object') { if (deep.size) drop(); return; }
    if (!this.picTold) this.picTold = () => { if (!this.dead) this.picSync(); };
    const s = PicLevels.of(n.el, n.url, this.picTold); const p = s && s.ready ? this.bgPlacement() : null;
    if (!p) { if (deep.size) drop(); return; }
    const v = this.v || { zoom: 1 }; const r = p.scale * this.ppi * (v.zoom || 1) * (this.cam.s || 1) * (window.devicePixelRatio || 1); // (dots of the screen a dot of the picture)
    const close = r > 0.55; const k = close ? (s.clear || s.whole ? 1 : 2) : r > 0.275 ? 2 : r > 0.1375 ? 4 : 8;
    const lv = s.small.find((x) => x.k === k); const show = lv ? `url("${lv.url}")` : '';
    const all = [n.el, ...(this.trClones || []).filter((c) => c.tagName === 'IMG' && c.src === n.el.src)];
    for (const el of all) if (el.__pic !== show) { el.__pic = show; el.style.content = show; }
    if (!close || s.clear || !s.tiles) { if (deep.size) drop(); return; }
    const box = this.root.getBoundingClientRect();
    for (const [el, d] of deep) if (!all.includes(el) || d.__s !== s) { d.remove(); deep.delete(el); }
    for (const el of all) {
      const b = el.getBoundingClientRect(); let d = deep.get(el);
      const on = el.style.visibility !== 'hidden' && b.right > box.left && b.left < box.right && b.bottom > box.top && b.top < box.bottom;
      if (!on) { if (d) { d.remove(); deep.delete(el); } continue; }
      if (!d) {
        d = div('sv-deep'); d.__s = s;
        for (const t of s.tiles) { const i = document.createElement('i'); i.style.cssText = `left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;background-image:url("${t.url}")`; d.append(i); }
        deep.set(el, d); el.after(d);
      }
      d.style.width = el.style.width; d.style.height = el.style.height;
      if (d.style.transform !== el.style.transform) d.style.transform = el.style.transform;
    }
  }
  travelCopies() {
    const t = this.trv; const n = this.bgNode;
    const want = t && n && (n.kind === 'image' || n.kind === 'video') && n.nw ? t.J.flatMap((j) => (t.Jo || [0]).map((k) => (t.ax ? [k, j] : [j, k]))).filter(([i, j]) => i || j) : [];
    const have = this.trClones || (this.trClones = []);
    const drop = (el) => { if (el.tagName === 'VIDEO') { el.pause(); el.removeAttribute('src'); el.load(); } el.remove(); };
    const keep = t && n?.nw && (n.kind === 'video' || n.kind === 'image') ? 1 : 0;
    while (have.length > Math.max(keep, want.length)) drop(have.pop());
    if (!want.length && have.length) {
      if (have[0].src !== n.el.src) drop(have.pop());
      else have[0].style.visibility = 'hidden';
    }
    want.forEach(([i, j], k) => {
      let el = have[k];
      if (!el || el.src !== n.el.src) {
        if (el) drop(el);
        if (n.kind === 'video') { el = makeMedia('video', n.url, !n.el.paused); el.style.cssText = n.el.style.cssText; el.className = n.el.className; try { el.currentTime = n.el.currentTime; } catch {} } else el = n.el.cloneNode();
        have[k] = el; el.classList.add('sv-bg-copy'); el.style.visibility = ''; this.bgLayer.insertBefore(el, n.el);
      }
      el.style.visibility = '';
      el.style.width = n.el.style.width; el.style.height = n.el.style.height;
      el.style.transform = `translate(${i * t.L[0] * this.ppi}px, ${j * t.L[1] * this.ppi}px) ${n.el.style.transform}`;
    });
    // (17 Dec 2026, Glinn) on the GM screen a thin line where one copy of the picture ends and the next begins, so he
    // sees where the map starts and ends when he places things. Never on the TV
    const b = t && this.gm && want.length ? this.bgBox() : null;
    const at = b ? [...t.J, Math.max(...t.J) + 1].map((j) => (t.ax ? b.y : b.x) + j * t.L[t.ax]) : [];
    if (this.routeEdit && b) {
      const axes = t.ax ? [t.Jo, t.J] : [t.J, t.Jo];
      const guides = this.trSeams || (this.trSeams = []);
      const px = 1.5 / Math.max(0.01, t.gv.zoom * this.cam.s);
      let count = 0;
      for (const axis of [0, 1]) {
        const across = axes[1 - axis];
        for (const j of new Set(axes[axis].flatMap((n) => [n, n + 1]))) {
          let el = guides[count];
          if (!el) el = guides[count] = document.createElement('div');
          count++; el.className = 'sv-seam';
          if (el.parentNode !== this.bgLayer) this.bgLayer.append(el);
          const start = Math.min(...across), span = Math.max(...across) - start + 1;
          const unit = (n) => n * this.ppi + 'px';
          Object.assign(el.style, { left: unit(b.x + (axis ? start : j) * b.w), top: unit(b.y + (axis ? j : start) * b.h),
            width: axis ? unit(span * b.w) : px + 'px', height: axis ? px + 'px' : unit(span * b.h),
            background: 'repeating-linear-gradient(' + (axis ? 90 : 0) + 'deg,#91e3ffba 0 ' + 5 * px + 'px,transparent ' + 5 * px + 'px ' + 9 * px + 'px)' });
        }
      }
      while (guides.length > count) guides.pop().remove();
      return;
    }
    const S = this.trSeams || (this.trSeams = []);
    while (S.length > at.length) S.pop().remove();
    const k1 = 1 / Math.max(0.01, (t ? t.gv.zoom : 1) * (this.cam.s || 1)); const w = 1.5 * k1; const ppi = this.ppi; // (a dot and a half wide, dashes of 7 on 5, on the GM's screen)
    const dash = t ? `repeating-linear-gradient(${t.ax ? 90 : 0}deg, rgba(130, 210, 255, 0.85) 0 ${7 * k1}px, transparent ${7 * k1}px ${12 * k1}px)` : '';
    at.forEach((x, k) => {
      let el = S[k]; if (!el) { el = S[k] = document.createElement('div'); el.className = 'sv-seam'; }
      if (el.parentNode !== this.bgLayer || el.nextSibling) this.bgLayer.append(el);
      el.style.background = dash;
      Object.assign(el.style, t.ax ? { left: `${b.x * ppi}px`, top: `${x * ppi - w / 2}px`, width: `${b.w * ppi}px`, height: `${w}px` } : { left: `${x * ppi - w / 2}px`, top: `${b.y * ppi}px`, width: `${w}px`, height: `${b.h * ppi}px` });
    });
  }
  // a token's or asset's place on the table against where it is kept, in map inches: one that rides 0; a token on the
  // ground minus how far the party came since it was set down; an asset on the ground (scenery) minus how far the party
  // came, the copy nearest the table's middle
  travelOff(l) {
    const t = this.trv; if (!t) return [0, 0];
    if (this.holds && this.holds.has(l.id)) return [0, 0]; // (17 Dec 2026, Glinn: a token in the hand stays under the hand, where it will land)
    if (Travel.rides(l)) { // (17 Dec 2026: a travel asset at its own speed moves on the table, and what stands on it)
      const a = l.role === 'asset' ? l : typeof l.ride === 'string' && this.map ? this.map.layers.find((x) => x.id === l.ride) : null;
      if (!a || !(a.own > 0)) return [0, 0];
      const o = Travel.ownOff(a, t.tr, t.p); return [o[0] * t.g, o[1] * t.g];
    }
    if (l.role === 'token') { const o = Travel.off(l, t.tr, t.now); return [-o[0] * t.g, -o[1] * t.g]; }
    return this.travelWrap([l.x, l.y]);
  }
  // (17 Dec 2026) scenery (an asset on the ground, an effect on the ground) at q: it lies in the table's frame as of base,
  // so it is moved by minus how far the party came since, to the copy of the strip nearest the table's middle
  travelWrap(q) {
    const t = this.trv; const d = [t.B[0] * t.g - t.P[0], t.B[1] * t.g - t.P[1]];
    for (const i of [0, 1]) if (t.L[i] && (i === t.ax || t.cross)) { const x = q[i] + d[i]; d[i] += Travel.near(x, t.c[i], t.L[i]) - x; }
    return d;
  }
  // the same in the ground's frame (what is drawn while gOn), exactly: base, the copy under the middle, whole lengths
  travelWrapG(q) {
    const t = this.trv; const d = [t.B[0] * t.g + t.kL[0], t.B[1] * t.g + t.kL[1]];
    for (const i of [0, 1]) if (t.L[i] && (i === t.ax || t.cross)) { const x = q[i] + t.B[i] * t.g - t.P[i]; d[i] += Travel.near(x, t.c[i], t.L[i]) - x; }
    return d;
  }
  // (17 Dec 2026, Glinn) a token left on the ground past the table's edge: an arrow at that edge, in its colour, with
  // its picture and how far it is; two at one height stack. On the GM screen a click or right-click asks Play (trArrow)
  travelArrows() {
    const t = this.trv; const m = this.map; if (!t || !m) return;
    const r = this.tableRectInMap(); const g = t.g; const a = t.ax; const U = typeof Geom === 'object' ? Geom.unit() : { cell: 5, unit: 'ft' };
    const list = [];
    for (const l of m.layers) {
      if (l.role !== 'token' || Travel.rides(l) || !Number.isFinite(l.x) || (l.hidden && !this.gm)) continue;
      const d = this.travelOff(l); const q = [l.x + d[0], l.y + d[1]];
      const lo = a ? r.y : r.x; const hi = lo + (a ? r.h : r.w); const x = q[a];
      const side = x < lo ? -1 : x > hi ? 1 : 0; if (!side) continue;
      const dist = side < 0 ? lo - x : x - hi; if (dist / g > Travel.FAR_SQ) continue; // (3000 ft behind: gone)
      const across = a ? (q[0] - r.x) / r.w : (q[1] - r.y) / r.h;
      list.push({ id: l.id, side, ft: Math.max(U.cell, Math.round(dist / g) * U.cell), across: Math.min(1, Math.max(0, across)), url: l.url, n: this.nodes.get(l.id) });
    }
    this.trArrowList = list;
    const k = 1 / Math.max(0.05, this.cam.s || 1); const H = a ? this.W : this.H; // (the arrows keep their size on the GM's screen)
    list.sort((p, q) => p.side - q.side || p.across - q.across);
    let last = null;
    for (const it of list) { it.at = Math.min(H - 22 * k, Math.max(22 * k, it.across * H)); if (last && last.side === it.side && it.at - last.at < 42 * k) it.at = last.at + 42 * k; last = it; }
    const sig = `${a}|${k.toFixed(3)}|${list.map((it) => `${it.id}:${it.side}:${it.ft}:${Math.round(it.at)}:${it.n && it.n.media && it.n.media.src ? 1 : 0}`).join(',')}`;
    if (sig === this.trArrowSig) return; this.trArrowSig = sig;
    const box = this.trArrowsEl; const have = new Map([...box.children].map((e) => [e.dataset.id, e]));
    for (const it of list) {
      let e = have.get(it.id); have.delete(it.id);
      if (!e) {
        e = div('sv-tr-arrow'); e.dataset.id = it.id;
        const pic = document.createElement('img'); pic.className = 'sv-tr-pic'; pic.alt = ''; pic.draggable = false;
        const media = it.n && it.n.media; pic.src = media && media.tagName === 'IMG' ? media.src : '';
        const pill = div('sv-tr-pill'); pill.append(div('sv-tr-head'), div('sv-tr-space'), div('sv-tr-ft')); e.append(pill, pic);
        e.style.setProperty('--tc', this.tokColor(it.id));
        if (this.gm) {
          const ask = (ev) => { ev.preventDefault(); ev.stopPropagation(); const one = (this.trArrowList || []).find((x) => x.id === e.dataset.id); if (one) this.emit('trArrow', { id: one.id, side: one.side, ft: one.ft, x: ev.clientX, y: ev.clientY }); };
          e.style.pointerEvents = 'auto'; e.style.cursor = 'pointer';
          e.addEventListener('contextmenu', ask); e.addEventListener('click', ask); e.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        }
        box.append(e);
      }
      // (17 Dec 2026, Glinn: a token put straight off the table had no picture) the picture as soon as there is one
      const pic = e.querySelector('.sv-tr-pic'); if (!pic.getAttribute('src')) { const md = it.n && it.n.media; const src = md && md.tagName === 'IMG' && md.src ? md.src : it.url || ''; if (src) pic.src = src; }
      e.classList.toggle('w', it.side < 0); e.classList.toggle('v', !!a);
      e.querySelector('.sv-tr-ft').textContent = `${it.ft} ${U.unit}`;
      const S = `scale(${k.toFixed(4)})`;
      if (a) Object.assign(e.style, { left: `${it.at}px`, top: it.side < 0 ? '0px' : '', bottom: it.side > 0 ? '0px' : '', right: '', transform: `translateX(-50%) ${S}`, transformOrigin: it.side < 0 ? 'top center' : 'bottom center' });
      else Object.assign(e.style, { top: `${it.at}px`, left: it.side < 0 ? '0px' : '', right: it.side > 0 ? '0px' : '', bottom: '', transform: `translateY(-50%) ${S}`, transformOrigin: it.side < 0 ? 'center left' : 'center right' });
    }
    for (const e of have.values()) e.remove();
  }
  // (17 Dec 2026, Glinn's mock-up) the pointer on a travel asset's tile: the asset outlined on the map
  trHover(id) {
    if ((this.trHov || null) === (id || null)) return;
    const o = this.trHov && this.nodes.get(this.trHov); if (o) o.el.classList.remove('sv-tr-hov');
    this.trHov = id || null; const n = id && this.nodes.get(id); if (n) n.el.classList.add('sv-tr-hov');
  }
  // where a token shows on the table now (map inches, the table's frame) and the table's edges along the way
  travelShown(id) {
    const t = this.trv; const l = this.map && this.map.layers.find((x) => x.id === id); if (!t || !l) return null;
    const d = this.travelOff(l); const r = this.tableRectInMap(); const a = t.ax;
    return { x: l.x + d[0], y: l.y + d[1], lo: a ? r.y : r.x, hi: a ? r.y + r.h : r.x + r.w, ax: a, g: t.g };
  }
  // (17 Dec 2026, Glinn) behind a travel asset that moves: foam on the water (Drift, Row, Rapids) or dust on land (Walk,
  // Trot, Gallop), as much as its Wake and the map's speed. Each puff lies on the ground (it falls behind as the ground
  // slides) and grows and fades; drawn on a canvas of the table under the assets
  drawWake(now) {
    this.wglOn = false; this.drawWake0(now);
    seeEl(this.wakeCv, !!this.wakeDrawn); // (24 Dec 2026: with nothing on them its three canvases are out of the picture)
    if (this.wgl) { seeEl(this.wgl.el, this.wglOn); seeEl(this.wgl.L.bendEl, this.wglOn && !!this.wgl.L.bent); }
  }
  wakeSeen() { this.wglOn = true; seeEl(this.wgl.el, true); }
  drawWake0(now) {
    const cv = this.wakeCv; const t = this.trv; const m = this.map;
    const W = Math.round(this.W); const H = Math.round(this.H);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv.style.width = `${W}px`; cv.style.height = `${H}px`; }
    const ctx = cv.getContext('2d'); const P = this.wakeP;
    if (!m || this.minimal) { if (this.wakeDrawn) { ctx.clearRect(0, 0, W, H); this.wakeDrawn = false; } P.length = 0; if (this.wgl) this.wgl.L.clear(); this.wglBusy = false; return; }
    if (!t) { // (no travel: only tokens on painted water)
      if (this.wakeDrawn) { ctx.clearRect(0, 0, W, H); this.wakeDrawn = false; } P.length = 0;
      const last = this.wakeT || now; const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); this.wakeT = now;
      const has = (m.fx || []).some((f) => f.kind === 'region' && WAKE_WATER.has(f.preset) && this.shown(f));
      this.wetTok = has;
      // Water alone needs no wake layer. Let existing waves run out after the last token leaves.
      const boxes = has && this.wakeAllowed() ? this.wakeTokens(dt) : [];
      const gpu = has && (boxes.length || this.wglBusy) && this.wakeGpu();
      if (gpu && (boxes.length || this.wglBusy)) { this.wakeSeen(); this.wglBusy = this.wgl.L.frame(boxes, W, H, dt, now / 1000 - T0, this.wakeLight(), this.wakeGround(), this.wakeWater()); if (this.wglBusy && !this.raf) this.redrawSoon(true); }
      else if (this.wgl) { this.wgl.L.clear(); this.wglBusy = false; }
      return;
    }
    const g = t.g; const a = t.ax; const d = Travel.DIRS[t.tr.dir] || [1, 0]; const amp = this.travelAmp();
    const last = this.wakeT || now; const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); this.wakeT = now;
    const wet = m.layers.some((l) => l.role === 'asset' && l.goes && WAKE_SHAPE[l.tmo] && wakeOf(l) > 0 && !l.hidden) || (m.fx || []).some((f) => f.kind === 'region' && WAKE_WATER.has(f.preset) && this.shown(f)); // (audit TRAVEL-12: no graphics-card layer without a wake to draw)
    const fly = !!this.skyOf(); // (18 Dec 2026, Flying high: no wake and no dust far above the ground; a flyer's trail stays)
    const gpu = wet && !fly && this.wakeGpu(); const boxes = [];
    if (gpu) for (const l of m.layers) { // (on the water: the wave field on the graphics card, even while its motion rests: the hull still cuts the water)
      if (l.role !== 'asset' || !l.goes || !WAKE_SHAPE[l.tmo] || !(wakeOf(l) > 0) || l.hidden || !Number.isFinite(l.x)) continue;
      const b = this.wakeBox(l, now, d, g, dt); if (b) boxes.push(b);
    }
    if (gpu) boxes.push(...this.wakeTokens(dt));
    if (dt > 0) {
      for (const l of m.layers) {
        if (l.role !== 'asset' || !l.goes || !TMO[l.tmo] || l.tmoOff || !(wakeOf(l) > 0) || l.hidden || !Number.isFinite(l.x)) continue;
        if (gpu && WAKE_SHAPE[l.tmo]) continue; // (drawn on the graphics card)
        if (fly && !TMO[l.tmo].air) continue;
        const air = !!TMO[l.tmo].air; const ka = air && l.tmoAll ? 1 : amp; if (ka <= 0.05) continue; // (a flyer set to Always trails while the map rests too)
        const land = Travel.LAND.has(l.tmo); const n = this.nodes.get(l.id);
        const o = this.travelOff(l); const cx = l.x + o[0]; const cy = l.y + o[1];
        // how far the hull reaches along the way and across it, turned as it lies
        const H = hullOf(l, n, g); const ca = Math.abs(Math.cos(H.ang - Math.atan2(d[1], d[0]))); const sa = Math.abs(Math.sin(H.ang - Math.atan2(d[1], d[0])));
        const half = ca * H.len + sa * H.wid; const wide = sa * H.len + ca * H.wid;
        if (air) { this.airTrail(l, P, now, dt * ka, cx, cy, half, wide, d, g); continue; }
        // (17 Dec 2026, Glinn: "at least twice as much", and still to be seen at the lowest setting)
        const acc = (this.wakeAcc.get(l.id) || 0) + dt * ka * (0.3 + wakeOf(l)) * (land ? 28 : 44); let k = Math.floor(acc); this.wakeAcc.set(l.id, acc - k);
        while (k-- > 0 && P.length < 1000) {
          const side = Math.random() < 0.5 ? -1 : 1; const lat = (0.3 + Math.random() * 0.5) * wide * side;
          const back = half * (0.75 + Math.random() * 0.2);
          const x = cx - d[0] * back - d[1] * lat; const y = cy - d[1] * back + d[0] * lat;
          P.push({ u: [x + t.P[0], y + t.P[1]], t0: now, life: land ? 1800 : 2400, r0: g * (land ? 0.25 : 0.12), r1: g * (land ? 1.1 : 0.55), al: (land ? 0.6 : 0.42) * Math.min(1, 0.45 + wakeOf(l)) * (land ? 1 : Math.min(1.6, l.wbr ?? 1)), land,
            v: [-d[1] * side * g * (land ? 0.1 : 0.35), d[0] * side * g * (land ? 0.1 : 0.35)] });
        }
      }
    }
    if (gpu && (boxes.length || this.wglBusy)) { this.wakeSeen(); this.wglBusy = this.wgl.L.frame(boxes, W, H, dt, now / 1000 - T0, this.wakeLight(), this.wakeGround(), this.wakeWater()); if (this.wglBusy && !this.raf) this.redrawSoon(true); }
    else if (this.wgl && !gpu) { this.wgl.L.clear(); this.wglBusy = false; }
    if (this.wakeDrawn) { ctx.clearRect(0, 0, W, H); this.wakeDrawn = false; } // (audit TRAVEL-21)
    if (!P.length) return;
    const v = this.v; const s = this.ppi;
    let i = 0;
    for (const p of P) {
      const k = (now - p.t0) / p.life; if (k >= 1) continue; P[i++] = p;
      const age = (now - p.t0) / 1000; const x = p.u[0] - t.P[0] + p.v[0] * age; const y = p.u[1] - t.P[1] + p.v[1] * age;
      const X = (v.x + x * v.zoom) * s; const Y = (v.y + y * v.zoom) * s; const R = (p.r0 + (p.r1 - p.r0) * Math.sqrt(k)) * v.zoom * s;
      if (X < -R || Y < -R || X > W + R || Y > H + R) continue;
      const al = p.al * (1 - k) * (1 - k);
      if (p.kind === 'spark' || p.kind === 'ember') { // (a flyer's trail: a twinkling point with its glow)
        const tw = p.kind === 'spark' ? 0.55 + 0.45 * Math.sin(age * 17 + p.ph) : 1; const a2 = Math.min(1, p.al * (1 - k) * tw);
        const gr = ctx.createRadialGradient(X, Y, 0, X, Y, R * 3); gr.addColorStop(0, `hsla(${p.hue}, 100%, 85%, ${a2.toFixed(3)})`); gr.addColorStop(0.25, `hsla(${p.hue}, 95%, 62%, ${(a2 * 0.55).toFixed(3)})`); gr.addColorStop(1, `hsla(${p.hue}, 95%, 55%, 0)`);
        ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(X, Y, R * 3, 0, Math.PI * 2); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'mist') {
        const gr = ctx.createRadialGradient(X, Y, 0, X, Y, R); gr.addColorStop(0, `rgba(232, 238, 244, ${al.toFixed(3)})`); gr.addColorStop(1, 'rgba(232, 238, 244, 0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fill();
      } else if (p.land) {
        const gr = ctx.createRadialGradient(X, Y, 0, X, Y, R); gr.addColorStop(0, `rgba(150, 122, 88, ${al.toFixed(3)})`); gr.addColorStop(1, 'rgba(150, 122, 88, 0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.strokeStyle = `rgba(236, 246, 250, ${al.toFixed(3)})`; ctx.lineWidth = Math.max(1, R * 0.1);
        ctx.fillStyle = `rgba(236, 246, 250, ${(al * 0.35).toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(X, Y, R, R * 0.7, a ? Math.PI / 2 : 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      this.wakeDrawn = true;
    }
    P.length = i;
    if (P.length && !this.raf) this.redrawSoon(true); // (the last puffs fade out after a Halt too)
  }
  // (18 Dec 2026, Glinn's mock-up notes/mockups/flying) Flying high: the map seen from far above (sky-gl.js). One
  // picture of the table under the travel assets (a land drawn by the app, or only what the height adds over the map's
  // own picture: the clouds and their shadows, haze, the far shadow of what flies) and a thin cloud over the deck above
  // the tokens. The ground under the table's middle: the place on the map and how far the party has come, so the land
  // slides with the map and both screens show the same. At rest it is drawn 20 times a second (the clouds only drift)
  skyOf() { const m = this.map; return m && m.sky && m.sky.on && !this.skyDead && typeof SkyGL === 'object' && SkyGL.supported() ? m.sky : null; }
  // (18 Dec 2026, the mock-up's second tab) a travel asset's magic glow lies in the same picture, with or without
  // Flying high: is there one to draw
  glowAny() { const m = this.map; return !!m && !this.skyDead && typeof SkyGL === 'object' && m.layers.some((l) => l.glow && l.role === 'asset' && l.goes && !l.hidden) && SkyGL.supported(); }
  // what glows: every such asset shown, its picture where it lies on the table now (px, its middle; its motion moves it)
  skyGlows(v) {
    const out = []; const k = v.zoom * this.ppi; const C = Travel.GLOW_COLOURS;
    for (const l of this.map.layers) {
      if (!l.glow || l.role !== 'asset' || !l.goes || l.hidden || !Number.isFinite(l.x) || !(l.glow.s > 0)) continue;
      const n = this.nodes.get(l.id); if (!n || !n.nw) continue; // (its picture's shape is not known yet)
      const o = this.travelOff(l); const w = l.w || 1; const h = ((w * n.nh) / n.nw) * (l.stretch || 1);
      const m = n.media || (n.el && n.el.querySelector && n.el.querySelector('img')) || null; const img = m && (m.tagName === 'IMG' || m.tagName === 'CANVAS') ? m : null;
      const ps = n.pose && n.el.style.transform ? n.pose : [0, 0, 0, 1]; const g = l.glow;
      out.push({ key: l.id, img, src: img && img.tagName === 'IMG' ? img.currentSrc || img.src : `cv:${l.id}`, x: (v.x + (l.x + o[0]) * v.zoom) * this.ppi + ps[0] * v.zoom, y: (v.y + (l.y + o[1]) * v.zoom) * this.ppi + ps[1] * v.zoom, w: w * k * ps[3], h: h * k * ps[3],
        rot: (((l.rotation || 0) + ps[2]) * Math.PI) / 180, flip: !!l.flip, col: C[g.c] || C[0], str: g.s, reach: g.r, pulse: g.p, rings: g.k === 'rings' || g.k === 'both', shim: g.k === 'shimmer' || g.k === 'both', motes: g.m, rim: g.rim });
      if (out.length >= 3) break;
    }
    return out;
  }
  // (18 Dec 2026, Glinn's mock-up, its third tab) terrain that spawns in: the map's list of library assets scattered
  // over the ground (Travel.spawnAt: each cell of the ground decides from its own number, so both screens agree and a
  // place looks the same on the way back). One picture of the table under the travel assets; the things slide with the
  // ground and come in over the table's edge. Over a land drawn by Flying high they lie above it (there is no map to
  // lie on), else under the clouds
  spawnOf() { const s = this.map && this.map.spawn; return s && s.on && s.list && s.list.length ? s : null; }
  // where the painted area lies: the map picture's box on the ground (map inches; none: no picture), which ways it
  // repeats, how far the party has come (map inches)
  spawnGeo() {
    const b = this.bgBox(); const t = this.trv;
    return { box: b && b.w > 0.5 && b.h > 0.5 ? { x: b.x, y: b.y, w: b.w, h: b.h } : null, rep: [0, 1].map((i) => !!(t && t.L[i] && (i === t.ax || t.cross))), P: t ? t.P : [0, 0] };
  }
  // (18 Dec 2026, Glinn: living assets in the list) one of the list this window draws alive: a living tree it knows
  // and can draw (no graphics card for the trees: its still picture, with the others)
  spawnLive(a) { return !!(a && a.tree && typeof Trees === 'object' && Trees.supported() && Trees.boxOf(a.tree)); }
  spawnLiving() { const s = this.spawnOf(); return !!(s && s.list.some((a) => this.spawnLive(a))); }
  // what lies on the table now: the things of the scatter (still: drawn as pictures; live: handed to the trees), from
  // the plan for this table (Travel.spawnPlan: a number a minute of each at the set speed). Both screens come to the
  // same: the table, its view and the map are theirs alike. Kept until something it comes from changes
  spawnScatter() {
    const m = this.map; const s = this.spawnOf(); if (!s) return null;
    const W = Math.round(this.W); const H = Math.round(this.H); if (!(W > 1 && H > 1)) return null;
    const v = m.view || { x: 0, y: 0, zoom: 1 }; const g = (m.grid && m.grid.size) || 1; const geo = this.spawnGeo(); const P = geo.P;
    const gx0 = -v.x / v.zoom + P[0]; const gy0 = -v.y / v.zoom + P[1]; const gw = W / this.ppi / v.zoom; const gh = H / this.ppi / v.zoom; // (the table on the ground, map inches)
    const d = s.mask ? s.mask.d : null;
    if (this.spawnBitsD !== d) { this.spawnBitsD = d; this.spawnBits = s.mask ? Travel.maskBits(s.mask) : null; this.spawnBitsV = (this.spawnBitsV || 0) + 1; }
    const tr = m.travel || null; const ax = tr && (tr.dir === 'n' || tr.dir === 's') ? 1 : 0;
    const big = s.list.reduce((a, x) => Math.max(a, x.w), 0) * s.size * Math.max(1.4, 1 + (s.spread || 0) * 8 / 7); const rim = big * 0.75; // (squares: a thing's middle may lie this far off the table and still show)
    const across = (ax ? gw : gh) / g;
    const rate = s.every ? 1 / (s.every * Math.max(1, across)) : Travel.spawnRate(tr, across);
    const patches = s.every ? [] : (tr?.patches || []);
    const key = JSON.stringify([m.id, g, gw, gh, v.x, v.y, v.zoom, ax, rate, patches, s.list.map((a) => [a.path, a.w, a.per, this.spawnLive(a)]), s.size, s.mixed, s.spread, s.density, s.turn, s.seed, s.area, this.spawnBitsV, geo.box, geo.rep]);
    const sig = gx0.toFixed(3) + ',' + gy0.toFixed(3) + '|' + key;
    if (this.spawnSc?.sig === sig) { this.spawnSc.s = s; return this.spawnSc; }
    const x0 = gx0 / g, y0 = gy0 / g, w = gw / g, h = gh / g;
    let cache = this.roadCells;
    if (!cache || cache.key !== key) {
      const planFor = (r) => Travel.spawnPlan(s, r, (w + 2 * rim) * (h + 2 * rim));
      const plan = planFor(rate);
      const zones = patches.map((p) => ({ x: p.x - v.x / v.zoom / g, y: p.y - v.y / v.zoom / g, plan: planFor(Travel.spawnRate(p, across)) }));
      const steps = [...new Set([plan.cs, ...zones.map((z) => z.plan.cs)])];
      cache = this.roadCells = { key, plan, zones, steps, cells: new Map() };
    }
    const { plan, zones, steps } = cache;
    const bounds = steps.map((cs) => [Math.floor((x0 - rim) / cs) - 1, Math.floor((x0 + w + rim) / cs) + 1, Math.floor((y0 - rim) / cs) - 1, Math.floor((y0 + h + rim) / cs) + 1]);
    const band = JSON.stringify(bounds);
    if (cache.band !== band) {
      const still = [], live = [], kinds = s.list.map(() => 0), cells = new Map();
      for (const [i, cs] of steps.entries()) {
        const [a, b, c, d] = bounds[i];
        for (let ix = a; ix <= b; ix++) for (let iy = c; iy <= d; iy++) {
          const id = cs + ':' + ix + ':' + iy;
          let o = cache.cells.get(id);
          if (o === undefined) {
            // A speed edit preserves cells inside the old view, including its apron.
            const cx = (ix + 0.5) * cs, cy = (iy + 0.5) * cs;
            const z = zones.find((z) => cx >= z.x - rim - 1 && cx <= z.x + w + rim + 1 && cy >= z.y - rim - 1 && cy <= z.y + h + rim + 1);
            const owner = z?.plan || plan;
            o = owner.cs === cs ? Travel.spawnAt(s, owner, ix, iy) : null;
            if (o && !Travel.spawnIn(s, this.spawnBits, geo.box, geo.rep, o.x * g, o.y * g)) o = null;
          }
          cells.set(id, o);
          if (o) { kinds[o.i]++; (this.spawnLive(s.list[o.i]) ? live : still).push(o); }
        }
      }
      const by = (a, b) => b.size - a.size || a.y - b.y || a.x - b.x;
      Object.assign(cache, { band, cells, still: still.sort(by), live: live.sort(by), kinds });
    }
    this.spawnSc = { sig, s, plan, still: cache.still, live: cache.live, kinds: cache.kinds, g, P, geo, gx0, gy0, gw, gh, rate };
    return this.spawnSc;
  }
  // the living ones of the scatter: a canvas of their own right over the picture of the others, drawn as the map's
  // living trees are (drawTrees0: the same wind, the map's colours); they slide with the ground
  drawSpawnTrees(dt, look) {
    const sc = this.spawnLiving() ? this.spawnScatter() : null; let c = this.tcv.spawn; const st = this.stats.spawn;
    if (!sc || !sc.live.length) { if (c) c.L.clear(); if (st) { st.live = 0; st.liveDrawn = 0; } return; }
    if (!c) c = this.treeCanvas('spawn');
    if (!c) return;
    if (c.step !== this.cam.s) { c.step = this.cam.s; this.sizeTrees(c); }
    const v = this.map.view || { x: 0, y: 0, zoom: 1 }; const g = sc.g; const rad = Math.PI / 180;
    if (sc.treeSource !== sc.s) {
    const grades = sc.s.list.map((a) => Travel.gradeOf(sc.s, a));
    sc.trees = sc.live.map((o) => { const a = sc.s.list[o.i], t = grades[o.i]; return { // (on the table: the ground less how far the party has come; small numbers for the graphics card)
      id: `sp${sc.plan.salt[o.i]}:${o.ix}:${o.iy}`, variant: a.tree.v, base: a.tree.base, seed: 1 + Math.floor(o.n * 9998), x: o.x * g - sc.P[0], y: o.y * g - sc.P[1], size: o.size * g,
      rotation: (o.rr - 0.5) * 2 * Trees.turnOf(a.tree.v) * rad, opacity: t.opacity, hue: t.hue * rad, bright: 1 + t.brightness, contrast: t.contrast, saturation: t.saturation,
    }; });
    sc.treeSource = sc.s;
    }
    const trees = sc.trees;
    const k = this.ppi * v.zoom * c.res; const R = c.rect;
    const ok = c.L.frame(trees, { dt, wind: this.treeWindNow, shadows: this.treeShadows, lite: this.treePics(), animate: true, look, matrix: [k, 0, 0, k, (v.x * this.ppi - R.x) * c.res, (v.y * this.ppi - R.y) * c.res] });
    if (st) { st.live = trees.length; st.liveDrawn = ok ? c.L.ready(trees) : 0; }
  }
  // an asset's picture, small, and its soft shadow (made once it has loaded)
  spawnPic(a) {
    const C = this.spawn.pics; let e = C.get(a.url);
    if (e) return e.ok ? e : null;
    e = { ok: false, img: null, sh: null, w: 1, h: 1 }; C.set(a.url, e);
    if (C.size > 64) { const k = C.keys().next().value; C.delete(k); }
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight, 1)); const w = Math.max(1, Math.round(img.naturalWidth * k)); const h = Math.max(1, Math.round(img.naturalHeight * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
      const pad = Math.ceil(Math.max(w, h) * 0.1); const sh = document.createElement('canvas'); sh.width = w + 2 * pad; sh.height = h + 2 * pad; const g = sh.getContext('2d');
      g.filter = `blur(${(Math.max(w, h) * 0.03).toFixed(1)}px)`; g.drawImage(c, pad, pad); g.filter = 'none'; g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, sh.width, sh.height);
      Object.assign(e, { ok: true, img: c, sh, w, h, pad }); this.spawnSig = ''; if (!this.dead) this.redrawSoon();
    };
    img.src = a.url; return null;
  }
  drawSpawn(now) {
    const m = this.map; const s = this.spawnOf(); const sp0 = m && m.spawn; const tint = !!(this.gm && this.spawnShow && sp0 && sp0.area === 'paint' && sp0.mask);
    const repeatTint = tint && this.editPaused();
    if (!repeatTint && this.routeMasks) { for (const c of this.routeMasks) c.remove(); this.routeMasks = null; }
    if (!s && !tint) { if (this.spawn && !this.spawn.el.hidden) { this.spawn.el.hidden = true; this.spawnSig = ''; } this.stats.spawn = null; return; }
    if (!this.spawn) { const el = document.createElement('canvas'); el.className = 'sv-sky sv-spawn'; this.spawn = { el, pics: new Map(), tintV: -1, tint: null, where: '' }; }
    const sp = this.spawn; const el = sp.el; const sky = this.skyOf();
    // its place among the layers: under the sky's picture; over it when that is a drawn land
    const where = `${sky && sky.ground === 'gen' ? 'over' : 'under'}|${this.sky ? 1 : 0}`;
    if (sp.where !== where || !el.parentNode) { if (this.sky && where.startsWith('under')) this.sky.el.before(el); else this.wakeCv.before(el); sp.where = where; }
    if (this.tcv.spawn && el.nextSibling !== this.tcv.spawn.el) el.after(this.tcv.spawn.el); // (the living ones right over it)
    const W = Math.round(this.W); const H = Math.round(this.H); if (!(W > 1 && H > 1)) return;
    const v = m.view || { x: 0, y: 0, zoom: 1 }; const g = (m.grid && m.grid.size) || 1; const geo = this.spawnGeo(); const P = geo.P;
    const sc = s ? this.spawnScatter() : null;
    const kq = Math.min(1, ({ high: 1920, medium: 1600, low: 1280 }[this.quality] || 1920) / Math.max(W, H));
    const k = v.zoom * this.ppi * kq; // (canvas px a map inch)
    const gx0 = -v.x / v.zoom + P[0]; const gy0 = -v.y / v.zoom + P[1]; const gw = W / this.ppi / v.zoom; const gh = H / this.ppi / v.zoom; // (the table on the ground, map inches)
    const S = sp0; if (!sc) { const d = S.mask ? S.mask.d : null; if (this.spawnBitsD !== d) { this.spawnBitsD = d; this.spawnBits = S.mask ? Travel.maskBits(S.mask) : null; this.spawnBitsV = (this.spawnBitsV || 0) + 1; } } // (only the painted area shows)
    const sig = (repeatTint ? this.trvSig : "") + `${W}x${H}|${k.toFixed(4)}|${gx0.toFixed(3)},${gy0.toFixed(3)}|${g}|${sc ? sc.sig : ''}|${JSON.stringify([S.grade, S.list.map((a) => [a.url, a.grade])])}|${S.shadow}|${this.spawnBitsV || 0}|${JSON.stringify(geo.box)}|${geo.rep}|${tint}|${this.quality}`;
    if (sig === this.spawnSig && !el.hidden) return;
    this.spawnSig = sig;
    const cw = Math.max(2, Math.round(W * kq)); const ch = Math.max(2, Math.round(H * kq));
    if (el.width !== cw || el.height !== ch) { el.width = cw; el.height = ch; }
    if (el.style.width !== `${W}px`) el.style.width = `${W}px`; if (el.style.height !== `${H}px`) el.style.height = `${H}px`;
    el.hidden = false;
    const ctx = el.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cw, ch);
    if (sp.tintV !== (this.spawnBitsV || 0)) { sp.tintV = this.spawnBitsV || 0; sp.tint = null; }
    const X = (gx) => (gx - gx0) * k; const Y = (gy) => (gy - gy0) * k;
    // the GM's look at the painted area: a tint over it, as often as the picture repeats
    if (tint && geo.box) {
      if (!sp.tint) { const c = document.createElement('canvas'); c.width = S.mask.w; c.height = S.mask.h; const q = c.getContext('2d'); const im = q.createImageData(c.width, c.height);
        for (let i = 0; i < c.width * c.height; i++) if (this.spawnBits[i >> 3] & (1 << (i & 7))) { im.data[i * 4] = 240; im.data[i * 4 + 1] = 166; im.data[i * 4 + 2] = 64; im.data[i * 4 + 3] = 255; }
        q.putImageData(im, 0, 0); sp.tint = c; }
      if (repeatTint) {
        const t = this.trv, b = geo.box;
        const masks = this.routeMasks || (this.routeMasks = []);
        let n = 0;
        for (const j of t.J) for (const l of t.Jo) {
          let c = masks[n];
          if (!c) { c = masks[n] = document.createElement('canvas'); c.style.cssText = 'opacity:.35;pointer-events:none;position:absolute'; }
          if (c.parentNode !== this.bgLayer) this.bgLayer.append(c);
          c.width = sp.tint.width; c.height = sp.tint.height;
          c.getContext('2d').drawImage(sp.tint, 0, 0);
          Object.assign(c.style, { left: (b.x + (t.ax ? l : j) * b.w) * this.ppi + 'px', top: (b.y + (t.ax ? j : l) * b.h) * this.ppi + 'px',
            width: b.w * this.ppi + 'px', height: b.h * this.ppi + 'px' });
          n++;
        }
        while (masks.length > n) masks.pop().remove();
      } else {
      const b = geo.box; const span = (i, lo, len, size) => (geo.rep[i] ? [Math.floor((lo - (i ? b.y : b.x)) / size), Math.floor((lo + len - (i ? b.y : b.x)) / size)] : [0, 0]);
      const jx = span(0, gx0, gw, b.w); const jy = span(1, gy0, gh, b.h);
      ctx.globalAlpha = 0.3; ctx.imageSmoothingEnabled = true;
      for (let a = jx[0]; a <= jx[1]; a++) for (let c = jy[0]; c <= jy[1]; c++) ctx.drawImage(sp.tint, X(b.x + a * b.w), Y(b.y + c * b.h), b.w * k, b.h * k);
      ctx.globalAlpha = 1;
      }
    }
    let shown = 0;
    if (s) {
      const out = [];
      const pics = s.list.map((a) => {
        if (this.spawnLive(a)) return null;
        const pic = this.spawnPic(a); if (!pic) return null;
        const t = Travel.gradeOf(s, a), filter = Travel.gradeFilter(t);
        if (filter !== 'none' && pic.gradeKey !== filter) {
          const c = pic.graded || document.createElement('canvas');
          c.width = pic.w; c.height = pic.h;
          const ctx = c.getContext('2d'); ctx.filter = filter; ctx.drawImage(pic.img, 0, 0);
          pic.graded = c; pic.gradeKey = filter;
        }
        return { pic, alpha: t.opacity, image: filter === 'none' ? pic.img : pic.graded };
      });
      for (const o of sc ? sc.still : []) { const rec = pics[o.i]; if (rec) out.push({ o, ...rec }); }
      const put = (e, img, dx, dy, w, h) => { ctx.setTransform(1, 0, 0, 1, X(e.o.x * g) + dx, Y(e.o.y * g) + dy); ctx.rotate(e.o.rot); if (e.o.flip) ctx.scale(-1, 1); ctx.drawImage(img, -w / 2, -h / 2, w, h); };
      for (const e of out) {
        const w = e.o.size * g * k; const h = (w * e.pic.h) / e.pic.w;
        if (s.shadow) { const f = (e.pic.w + 2 * e.pic.pad) / e.pic.w; const fh = (e.pic.h + 2 * e.pic.pad) / e.pic.h; ctx.globalAlpha = 0.5 * e.alpha; put(e, e.pic.sh, w * 0.04, w * 0.065, w * f, h * fh); ctx.globalAlpha = 1; }
        ctx.globalAlpha = e.alpha; put(e, e.image, 0, 0, w, h); ctx.globalAlpha = 1;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); shown = out.length;
    }
    const was = this.stats.spawn; // (kinds: how many of each of the list lie on the table; live: the living ones, see drawSpawnTrees)
    this.stats.spawn = { shown, cell: sc ? sc.plan.cs : 0, kinds: sc ? sc.kinds : [], cap: sc ? sc.plan.cap : 1, live: was ? was.live || 0 : 0, liveDrawn: was ? was.liveDrawn || 0 : 0, over: where.startsWith('over'), tint, at: [Math.round(gx0 / g * 100) / 100, Math.round(gy0 / g * 100) / 100] };
  }
  // in the dark a glow lifts the dark round its hull and throws its colour: lights along its length (drawLight)
  glowLights() {
    const out = []; if (!this.glowAny()) return out; const C = Travel.GLOW_COLOURS;
    for (const l of this.map.layers) {
      if (!l.glow || l.role !== 'asset' || !l.goes || l.hidden || !Number.isFinite(l.x) || !(l.glow.s > 0)) continue;
      const n = this.nodes.get(l.id); if (!n || !n.nw) continue;
      const o = this.travelCorr(l); const w = l.w || 1; const h = ((w * n.nh) / n.nw) * (l.stretch || 1); // (travelCorr: the darkness is drawn in the ground's frame)
      const long = Math.max(w, h); const short = Math.min(w, h); const unit = long / 5.2; const a = (((l.rotation || 0) + (h > w ? 90 : 0)) * Math.PI) / 180;
      const N = Math.min(5, Math.max(1, Math.round(long / Math.max(short, 1e-6)))); const g = l.glow;
      for (let i = 0; i < N; i++) { const d = N > 1 ? (i / (N - 1) - 0.5) * (long - short) : 0;
        out.push({ x: l.x + o[0] + Math.cos(a) * d, y: l.y + o[1] + Math.sin(a) * d, B: short * 0.5 + unit * 0.3 * g.r, D: short * 0.5 + unit * 1.5 * g.r, color: C[g.c] || C[0], sat: 0.6, flicker: false, strength: Math.min(1, 0.75 * g.s), s: 0, poly: null }); }
      if (out.length >= 15) break;
    }
    return out;
  }
  drawSky(now, force) {
    const s = this.skyOf(); const m = this.map; const glowing = this.glowAny();
    if (this.minimal || (!s && !glowing)) { if (this.sky && !this.sky.el.hidden) { this.sky.L.clear(); this.sky.el.hidden = true; this.sky.L.wispEl.hidden = true; this.skySig = ''; } this.skyFar(false); return; }
    if (!this.sky) {
      const el = document.createElement('canvas'); el.className = 'sv-sky';
      const L = SkyGL.layer(el, () => { this.skyDead = true; if (this.sky) { this.sky.el.remove(); this.sky.L.wispEl.remove(); this.sky = null; } this.redrawSoon(); }, () => { if (!this.dead) { this.skySig = ''; this.redrawSoon(); } });
      if (!L) { this.skyDead = true; return; }
      this.wakeCv.before(el); this.cv.light.el.before(L.wispEl); this.sky = { el, L };
    }
    if (this.sky.L.pending) return;
    const { el, L } = this.sky; const W = Math.round(this.W); const H = Math.round(this.H); if (!(W > 1 && H > 1)) return;
    const v = m.view || { x: 0, y: 0, zoom: 1 }; const g = (m.grid && m.grid.size) || 1; const t = this.trv; const P = t ? t.P : [0, 0];
    const c = [((this.W / this.ppi / 2 - v.x) / v.zoom + P[0]) / g, ((this.H / this.ppi / 2 - v.y) / v.zoom + P[1]) / g];
    const dark = m.light && typeof Vision === 'object' ? Vision.lightNow(m.light).darkness : 0;
    const flyers = s && s.shadow ? this.skyFlyers(v) : []; const glows = glowing ? this.skyGlows(v) : [];
    // a shimmer over the map's own picture: where the table's middle lies in it, and a square's step
    let pic = null;
    if (glows.some((x) => x.shim) && !(s && s.ground === 'gen')) {
      const gd = this.wakeGround(); const sh = t ? t.s : [0, 0];
      if (gd && gd.w > 0 && gd.h > 0) pic = { img: gd.img, u0: ((this.W / this.ppi / 2 - v.x) / v.zoom + sh[0] - gd.x) / gd.w, v0: ((this.H / this.ppi / 2 - v.y) / v.zoom + sh[1] - gd.y) / gd.h, du: g / gd.w, dv: g / gd.h, rep: [0, 1].map((i) => !!(t && t.L[i] && (i === t.ax || t.cross))) };
    }
    // over the map's own picture the sky ends where the picture ends (beyond it the table is bare); the way it repeats: no end
    let clip = null; const b = s && s.ground !== 'gen' ? this.bgBox() : null;
    if (b && b.w > 0.5 && b.h > 0.5) {
      const pps = g * v.zoom * this.ppi; const sh = t ? t.s : [0, 0];
      const toP = (mi, i) => (((i ? v.y : v.x) + mi * v.zoom) * this.ppi - (i ? H : W) / 2) / pps;
      const lim = (i) => (t && t.L[i] && (i === t.ax || t.cross) ? [-1e6, 1e6] : [toP((i ? b.y : b.x) - sh[i], i), toP((i ? b.y + b.h : b.x + b.w) - sh[i], i)]);
      const lx = lim(0); const ly = lim(1); clip = [lx[0], ly[0], lx[1], ly[1]];
    }
    const sig = `${W}x${H}|${this.ppi}|${v.x},${v.y},${v.zoom}|${g}|${JSON.stringify(s)}|${dark.toFixed(3)}|${this.quality}|${clip ? clip.map((x) => x.toFixed(3)) : ''}|${flyers.map((f) => `${f.key}:${f.x.toFixed(1)},${f.y.toFixed(1)},${f.w.toFixed(1)},${f.rot.toFixed(2)},${f.flip}`).join(';')}`;
    const still = !(t && Travel.moving(t.tr, now)) && !glows.length; // (a glow breathes: every picture)
    if (!force && still && sig === this.skySig && now - (this.skyT || 0) < 50 && !el.hidden) return;
    this.skySig = sig; this.skyT = now;
    el.hidden = false; L.wispEl.hidden = !(s && s.wisps) && !glows.some((x) => x.rim); this.skyFar(!!(s && s.shadow));
    for (const cv of [el, L.wispEl]) { if (cv.style.width !== `${W}px`) cv.style.width = `${W}px`; if (cv.style.height !== `${H}px`) cv.style.height = `${H}px`; }
    L.frame({ W, H, pps: g * v.zoom * this.ppi, c, t: (this.freezeAt || now) / 1000 - T0, sky: s, dark, flyers, clip, glows, pic, long: { high: 1600, medium: 1280, low: 960 }[this.quality] || 1600 });
    this.stats.sky = { w: el.width, h: el.height, on: !!s, flyers: flyers.length, glows: L.glowN || 0, c: c.map((x) => Math.round(x * 100) / 100) };
  }
  // the far shadow comes or goes: a flyer's own near shadow gives way to it (airShadow), also while its motion rests
  skyFar(on) { if (on === !!this.skyFarOn) return; this.skyFarOn = on; if (this.bobs && this.bobs.size) { const t = (this.freezeAt || Date.now()) / 1000 - T0; for (const n of this.bobs) if (n.bob && n.bob.air) this.bobDraw(n, t); } }
  // what flies, for its far shadow: every travel asset shown, its picture where it lies on the table (px, its middle)
  skyFlyers(v) {
    const out = []; const k = v.zoom * this.ppi;
    for (const l of this.map.layers) {
      if (l.role !== 'asset' || !l.goes || l.hidden || !Number.isFinite(l.x)) continue;
      const n = this.nodes.get(l.id); if (!n) continue;
      const o = this.travelOff(l); const w = l.w || 1; const h = n.nw ? ((w * n.nh) / n.nw) * (l.stretch || 1) : w / 2;
      const img = n.media || (n.el && n.el.querySelector && n.el.querySelector('img')) || null;
      out.push({ key: l.id, img: img && img.tagName === 'IMG' ? img : null, x: (v.x + (l.x + o[0]) * v.zoom) * this.ppi, y: (v.y + (l.y + o[1]) * v.zoom) * this.ppi, w: w * k, h: h * k, rot: ((l.rotation || 0) * Math.PI) / 180, flip: !!l.flip });
    }
    return out;
  }
  // (17 Dec 2026, Glinn: "consider using shaders") the wake on the graphics card where it can (wake-gl.js): not on a
  // view set to Low, not on a GM screen standing still, not where the card cannot or has lost its context (then the
  // puffs of foam as before)
  wakeAllowed() {
    return !this.wglDead && (this.quality !== 'low' || this.lite || this.fullFx) && !(this.gm && this.fxMode === 'still') && typeof WakeGL === 'object';
  }
  wakeGpu() {
    if (!this.wakeAllowed() || !WakeGL.supported()) return false;
    if (this.wgl && this.wgl.lite !== !!this.lite) { this.wgl.L.destroy(); this.wgl.el.remove(); this.wgl.L.bendEl.remove(); this.wgl = null; }
    if (!this.wgl) {
      const el = document.createElement('canvas'); el.className = 'sv-wake sv-wakegl';
      const L = WakeGL.layer(el, () => { this.wglDead = true; if (this.wgl) { this.wgl.el.remove(); this.wgl.L.bendEl.remove(); this.wgl = null; } this.redrawSoon(); }, this.lite);
      if (!L) { this.wglDead = true; return false; }
      this.wakeCv.after(L.bendEl, el); this.wgl = { el, L, lite: !!this.lite }; seeEl(el, false); seeEl(L.bendEl, false); // (the bent map under the waves' light and foam)
    }
    return true;
  }
  // one travel asset's box for the wave field (17 Dec 2026, Glinn's wake mock-up 3): its texel (a 14th of a square; for
  // a big asset more, so its hull is 125 texels long at most, as the mock-up's), turned to the way, its picture's
  // outline where its picture is now (its own motion moves it: the bob stirs the water too), its Size, Height, Foam,
  // Width and X / Y (where the outline sits on the picture)
  wakeBox(l, now, d, g, dt) {
    const t = this.trv; const n = this.nodes.get(l.id); const S = WAKE_SHAPE[l.tmo]; const SW = WakeGL.SW; const SH = WakeGL.SH;
    const o = this.travelOff(l); const cx = l.x + o[0]; const cy = l.y + o[1];
    const H = hullOf(l, n, g); const wsz = Number.isFinite(l.wsz) ? l.wsz : 1;
    const ang = Math.atan2(d[1], d[0]); const ca = Math.abs(Math.cos(H.ang - ang)); const sa = Math.abs(Math.sin(H.ang - ang));
    const half = (ca * H.len + sa * H.wid) * wsz; const wide = (sa * H.len + ca * H.wid) * wsz; // (along the way and across it)
    const tex = Math.max(g / 14, (2 * half) / 125, (2 * wide) * 3.4 / SH);
    // its own motion, as the picture moves (bobDraw): along its length and across, turned as it is
    const amp = l.tmoOff ? 0 : (l.tmoAll ? 1 : this.travelAmp()) * (Number.isFinite(l.tamp) ? l.tamp : 1);
    const ts = now / 1000 - T0; const ph = n && n.bobPh != null ? n.bobPh : 0;
    const q = amp > 0.002 ? travelPose(ts, ph, l.tmo) : null;
    const base = ((l.rotation || 0) * Math.PI) / 180; const w = l.w || g; const tall = !!(n && n.nw && n.nh > n.nw * 1.02);
    const pw = w; const ph2 = n && n.nw ? (w * n.nh) / n.nw * (l.stretch || 1) : w / 2; // (the picture's own width and height)
    const bl = tall ? ph2 : pw; const ax = q ? q.ax * amp : 0; const ay = q ? q.ay * amp : 0;
    let bx = tall ? ay * bl : ax * bl; let by = tall ? -ax * bl : ay * bl;
    // X / Y: the outline moved along the hull (to the bow) and across it, in the picture's frame
    const bow = tall ? [0, -1] : [l.flip ? -1 : 1, 0]; const side = [-bow[1], bow[0]]; const len = 2 * H.len;
    const oy = Number.isFinite(l.woy) ? l.woy : 0; const ox = Number.isFinite(l.wox) ? l.wox : 0;
    bx += bow[0] * oy * len + side[0] * ox * len * 0.5; by += bow[1] * oy * len + side[1] * ox * len * 0.5;
    const wx = bx * Math.cos(base) - by * Math.sin(base); const wy = bx * Math.sin(base) + by * Math.cos(base);
    // (where the water has run since: the thing goes through the water, not the ground. While the map goes, the way it
    // goes makes the wake, whatever the current: a boat going down a fast river would else leave no wake, or one ahead
    // of it; the current takes over as the map halts)
    const fo = this.wakeFlow(l.id, cx, cy, dt, 1 - this.travelAmp());
    const gx = cx + wx + (t ? t.P[0] : 0) - fo[0]; const gy = cy + wy + (t ? t.P[1] : 0) - fo[1]; // (on the water)
    const pp = [-d[1], d[0]];
    const at = [(gx * d[0] + gy * d[1]) / tex, (gx * pp[0] + gy * pp[1]) / tex];
    const q0 = q ? [(tall ? ay * bl : ax * bl), (tall ? -ax * bl : ay * bl)] : [0, 0]; // (the bob alone: not a way through the water)
    const ux = gx - (q0[0] * Math.cos(base) - q0[1] * Math.sin(base)); const uy = gy - (q0[0] * Math.sin(base) + q0[1] * Math.cos(base));
    const way = [(ux * d[0] + uy * d[1]) / tex, (ux * pp[0] + uy * pp[1]) / tex];
    const sc = q ? 1 + (q.sc - 1) * amp : 1;
    const rot = base + (q ? (q.rot * amp * Math.PI) / 180 : 0) - ang;
    const room = [half / tex + Math.max(18, (half / tex) * 0.45), wide / tex + 30]; // (how near the box's ends it may sit)
    const img = n && (n.media || (n.el && n.el.querySelector && n.el.querySelector('img'))) || null;
    // (Height at 100 %: the mock-up's 0.28, for Sail; Drift presses a little less deep: 0.83 of it)
    const look = { height: 0.28 * 2 * wakeOf(l) * (0.6 + 0.5 * S.depth), foam: (Number.isFinite(l.wfo) ? l.wfo : 1) * (S.foam / 0.8), width: Number.isFinite(l.wwd) ? l.wwd : 1 };
    return Object.assign(this.wakeOut(l.id, `${tex.toFixed(5)}|${d}`, at, room, rot, [pw / 2 / tex * wsz * sc, ph2 / 2 / tex * wsz * sc], img && img.tagName === 'IMG' ? img : undefined, !!l.flip, d, tex, g, look, dt, [cx + wx, cy + wy], !!(q && amp > 0.05), way), { fo, clip: this.wakeClip(l.id, this.wakeWet(cx, cy), dt) });
  }
  // (17 Dec 2026, Glinn: "also tokens on water") a token on painted water (Water, River current, Rapids): its disc, as
  // big as the token shows; the water's own Wake set (Height, Foam, Width). Where it is: where its picture is now (it
  // glides to a new square, it is dragged)
  wakeTokens(dt) {
    const m = this.map; const out = [];
    const wet = (m.fx || []).filter((f) => f.kind === 'region' && WAKE_WATER.has(f.preset) && f.strokes && f.strokes.length && this.shown(f));
    this.wetTok = wet.length > 0; const on = this.wakeOn || (this.wakeOn = new Map());
    if (!wet.length || this.wakeMap !== m.id) { on.clear(); this.wakeOff = []; this.wakeMap = m.id; } // (wakeOn: who is in the water, and where; wakeOff: what those who left it left behind)
    if (!wet.length) return out;
    const seen = new Set();
    const cvr = this.world.getBoundingClientRect(); if (!cvr.width) return out; // (as wide as the table; the wake's own canvas may be hidden)
    const kx = this.W / cvr.width; const v = this.v; const s = this.ppi; const t = this.trv; const g = (m.grid && m.grid.size) || 1;
    for (const l of m.layers) {
      if (l.role !== 'token' || this.gone(l)) continue;
      const n = this.nodes.get(l.id); if (!n || !n.el || !n.el.isConnected) continue;
      const r = n.el.getBoundingClientRect(); if (!r.width) continue;
      const X = (r.left + r.width / 2 - cvr.left) * kx; const Y = (r.top + r.height / 2 - cvr.top) * kx;
      const far = (WakeGL.SW / 2) * (g / 20) * v.zoom * s; if (X < -far || Y < -far || X > this.W + far || Y > this.H + far) continue; // (far off the table, a token left behind on a travel map: none of its waves would be seen)
      const mx = (X / s - v.x) / v.zoom; const my = (Y / s - v.y) / v.zoom; // (map inches, as the table shows)
      const f = this.wakeAreaAt(mx, my);
      if (!f || this.wakeOnDeck(l, mx, my)) { if (on.has(l.id)) this.wakeLeave(l.id); continue; }
      if (f.wkh === 0 && f.wkf === 0) continue;
      // (its texel: the token's disc 11 texels' radius, as the mock-up's token; in whole steps, so it does not change by a hair)
      const tex = g / Math.min(30, Math.max(8, Math.round((11 * g) / Math.max(1e-3, ((r.width * kx) / s / v.zoom) * 0.45)))); const rad = ((r.width * kx) / s / v.zoom) * 0.45; const fo = this.wakeFlow(`tok:${l.id}`, mx, my, dt, t && Travel.rides(l) ? 1 - this.travelAmp() : 1); const gx = mx + (t ? t.P[0] : 0) - fo[0]; const gy = my + (t ? t.P[1] : 0) - fo[1];
      const look = { height: 0.28 * 0.8 * (Number.isFinite(f.wkh) ? f.wkh : 1), foam: (Number.isFinite(f.wkf) ? f.wkf : 1) * 0.8, width: Number.isFinite(f.wkw) ? f.wkw : 1 }; // (the mock-up's token: 0.8 of the boat's)
      out.push(Object.assign(this.wakeOut(`tok:${l.id}`, `${tex.toFixed(5)}`, [gx / tex, gy / tex], [rad / tex + 40, rad / tex + 40], 0, [rad / tex, rad / tex], null, false, [1, 0], tex, g, look, dt, [mx, my], false), { fo, clip: 1 })); // (its waves stay on the painted water)
      on.set(l.id, { at: [mx + (t ? t.P[0] : 0), my + (t ? t.P[1] : 0)], tex, rad, g, look }); seen.add(l.id);
    }
    for (const id of on.keys()) if (!seen.has(id)) on.delete(id); // (taken off the map, hidden, far off the table: its waves go with it)
    // (1 Jan 2027, Glinn: "Effect disappears after token is out of water") the waves of one who left the water run out
    // where it left: nothing pushes them any more, the river still takes them along
    this.wakeOff = this.wakeOff.filter((e) => { e.t += dt; if (e.t < WAKE_OUT.end) return true; this.wakeForget(e.id); return false; });
    for (const e of this.wakeOff) {
      const mx = e.at[0] - (t ? t.P[0] : 0); const my = e.at[1] - (t ? t.P[1] : 0);
      const fo = this.wakeFlow(e.id, mx, my, dt); const tex = e.tex; const r = e.rad / tex; const k = Math.max(0, 1 - e.t / WAKE_OUT.lift);
      const half = Math.max(1e-3, r * k); const u = Math.min(1, Math.max(0, (e.t - WAKE_OUT.hold) / (WAKE_OUT.end - WAKE_OUT.hold)));
      out.push(Object.assign(this.wakeOut(e.id, tex.toFixed(5), [(e.at[0] - fo[0]) / tex, (e.at[1] - fo[1]) / tex], [r + 40, r + 40], 0, [half, half], null, false, [1, 0], tex, e.g, e.look, dt, [mx, my], false), { fo, clip: 1, a: 1 - u * u * (3 - 2 * u) }));
    }
    return out;
  }
  // a token is out of the water: its field of waves goes on under a name of its own (the token has a new one when it comes
  // back, beside the old waves)
  wakeLeave(id) {
    const e = this.wakeOn.get(id); this.wakeOn.delete(id);
    const from = `tok:${id}`; const to = `off:${this.wakeNo = (this.wakeNo || 0) + 1}`;
    for (const M of [this.wakeV, this.wakeFl, this.wgl && this.wgl.L.F]) if (M && M.has(from)) { M.set(to, M.get(from)); M.delete(from); }
    this.wakeOff.push({ ...e, id: to, t: 0 });
    if (this.wakeOff.length > WAKE_OUT.most) this.wakeForget(this.wakeOff.shift().id);
  }
  wakeForget(id) { if (this.wakeV) this.wakeV.delete(id); if (this.wakeFl) this.wakeFl.delete(id); } // (its field goes with the next picture)
  // a box as WakeGL takes it: how fast it goes through the water (texels a second, smoothed), its water's pace and its
  // waves' speed (WakeGL.pace: any speed leaves the mock-up's V, wider as Width grows; a crawl a small one, down to
  // rings), where it is on the screen. room: [along, across] how near the box's ends the thing may sit (texels). It
  // sits in the middle at rest and toward the end it goes to when it moves through the water, so its waves have the
  // room behind it, whichever way that is (a boat halted on a river: downstream); eased: the box slides over the
  // ground, the water in it stays where it is
  wakeOut(id, key, at, room, rot, half, img, flip, d, tex, g, look, dt, shown, stir, way = at) {
    const V = this.wakeV || (this.wakeV = new Map()); let was = V.get(id); if (was && was.key !== key) was = null;
    let vel = [0, 0];
    if (was && dt > 0) { const raw = [(way[0] - was.way[0]) / dt, (way[1] - was.way[1]) / dt]; const k = Math.min(1, dt * 8); vel = [was.vel[0] + (raw[0] - was.vel[0]) * k, was.vel[1] + (raw[1] - was.vel[1]) * k]; }
    else if (was) vel = was.vel;
    const sp = Math.hypot(vel[0], vel[1]); const K = WakeGL.K; const SW = WakeGL.SW; const SH = WakeGL.SH;
    const P = WakeGL.pace(sp, look.width, was, dt);
    const go = Math.min(1, sp / (0.5 * K.K0 * K.V0)); // (from a crawl on it sits all the way to its end)
    const want = [SW / 2 + (sp > 1e-3 ? vel[0] / sp : 0) * go * Math.max(0, SW / 2 - room[0]), SH / 2 + (sp > 1e-3 ? vel[1] / sp : 0) * go * Math.max(0, SH / 2 - room[1])];
    const ks = was && was.sit ? Math.min(1, dt * 0.9) : 0; const sit = was && was.sit ? [was.sit[0] + (want[0] - was.sit[0]) * ks, was.sit[1] + (want[1] - was.sit[1]) * ks] : [SW / 2, SH / 2];
    V.set(id, { at, way, vel, key, sit, clock: P.clock, cq: P.cq, seen: performance.now() });
    const v = this.v; const s = this.ppi;
    const sq = Math.min(4, sp / (g / tex)); // (squares a second; a jump is not a speed)
    // the wake thins out to the box's edges: far to the ends that are far from the thing, hardly to one it sits at
    const far = (x) => 0.04 + 0.21 * Math.min(1, Math.max(0, (x - 0.3) / 0.4)); const side = (x) => 0.04 + 0.16 * Math.min(1, Math.max(0, (x - 0.2) / 0.3));
    const edge = [far(sit[0] / SW), far(1 - sit[0] / SW), side(sit[1] / SH), side(1 - sit[1] / SH)];
    // (the foam: as much as it is fast through the water, half of it at a crawl; a thing that only rocks pushes harder)
    return { id, key, at, sit, rot, half, img, flip, vel, clock: P.clock, cw: P.cw, rest: P.rest, boost: 1 + (K.REST - 1) * P.rest, tex, gd: d, height: look.height, foam: look.foam * (0.5 + 0.5 * Math.min(1, sq / 2.5)), stir, edge,
      S: [(v.x + shown[0] * v.zoom) * s, (v.y + shown[1] * v.zoom) * s], tp: tex * v.zoom * s, ang: Math.atan2(d[1], d[0]), a: 1 };
  }
  // (17 Dec 2026, Glinn: "like the demo"; its waves are high enough to be seen running up the banks) the painted water
  // (Water, River current, Rapids) as one picture for the wave field: a thing that lies on painted water makes waves
  // only where water is painted. In the ground's own frame, where the table's point x lies at x + how far the party
  // came; on a travel map each length of the strip alike (rep), the picture's own water as it is painted, the scenery
  // (River current, Rapids) as of the travel's base. Made anew only when the painting changes. null: no painted water
  wakeWater() {
    const m = this.map; const t = this.trv;
    const Wt = ((m && m.fx) || []).filter((f) => f.kind === 'region' && WAKE_WATER.has(f.preset) && f.strokes && f.strokes.length && this.shown(f));
    if (!Wt.length || typeof FX !== 'object' || !FX.drawStrokes) return null;
    const a = t ? t.ax : 0; const b = t ? this.bgBox() : null; const L = t && b ? t.L[a] : 0;
    const off = (f) => (t && !Travel.inBox(f) ? [t.B[0] * t.g, t.B[1] * t.g] : [0, 0]);
    const sig = `${Wt.map((f) => `${f.id}:${FX.strokeSig(f)}:${off(f)}`).join('|')}|${a}|${L}|${L ? (a ? b.y : b.x) : ''}`;
    let c = this.wakeWt;
    if (c && c.sig === sig) return c.cv ? c : null;
    const ver = ((c && c.ver) || 0) + 1; const old = c && c.cv;
    c = this.wakeWt = { sig, ver, cv: null };
    const box = (f) => { const o = off(f); let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const st of f.strokes) { if (st.cut || st.nm || !st.pts) continue; const rr = st.r || 0; for (let i = 0; i + 1 < st.pts.length; i += 2) { const x = st.pts[i] + o[0]; const y = st.pts[i + 1] + o[1]; if (x - rr < x0) x0 = x - rr; if (x + rr > x1) x1 = x + rr; if (y - rr < y0) y0 = y - rr; if (y + rr > y1) y1 = y + rr; } }
      return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null; };
    const B = Wt.map(box); const have = B.filter(Boolean); if (!have.length) return null;
    // the picture's box: round all of it with room for the soft edge (beyond it there is no water); along a travel
    // map's way exactly one length of the strip
    let x0 = Math.min(...have.map((q) => q[0])) - 1; let y0 = Math.min(...have.map((q) => q[1])) - 1; let x1 = Math.max(...have.map((q) => q[2])) + 1; let y1 = Math.max(...have.map((q) => q[3])) + 1;
    if (L) { if (a) { y0 = b.y; y1 = b.y + L; } else { x0 = b.x; x1 = b.x + L; } }
    const k = Math.min(24, 640 / Math.max(x1 - x0, y1 - y0)); // (px a map inch)
    const cw = Math.max(8, Math.round((x1 - x0) * k)); const ch = Math.max(8, Math.round((y1 - y0) * k));
    const cv = old || document.createElement('canvas'); cv.width = cw; cv.height = ch; const g2 = cv.getContext('2d', { willReadFrequently: true });
    const sc = document.createElement('canvas'); sc.width = cw; sc.height = ch; const g1 = sc.getContext('2d');
    Wt.forEach((f, i) => {
      const q = B[i]; if (!q) return; const o = off(f);
      // each length of the strip its strokes reach, on a sheet of its own (what was erased takes only its own away)
      const lo = L ? Math.ceil(((a ? y0 : x0) - (a ? q[3] : q[2])) / L) : 0; const hi = L ? Math.floor(((a ? y1 : x1) - (a ? q[1] : q[0])) / L) : 0;
      for (let n = lo; n <= hi; n++) {
        g1.setTransform(1, 0, 0, 1, 0, 0); g1.globalCompositeOperation = 'source-over'; g1.clearRect(0, 0, cw, ch);
        g1.setTransform(cw / (x1 - x0), 0, 0, ch / (y1 - y0), (o[0] + (a ? 0 : n * L) - x0) * (cw / (x1 - x0)), (o[1] + (a ? n * L : 0) - y0) * (ch / (y1 - y0)));
        g1.fillStyle = '#fff'; g1.strokeStyle = '#fff'; g1.lineCap = 'round'; g1.lineJoin = 'round';
        FX.drawStrokes(g1, f.strokes, 0);
        g2.drawImage(sc, 0, 0);
      }
    });
    try { c.data = g2.getImageData(0, 0, cw, ch).data; } catch { c.data = null; }
    Object.assign(c, { cv, W: cw, H: ch, x: x0, y: y0, w: x1 - x0, h: y1 - y0, rep: [!!L && a === 0, !!L && a === 1] });
    return c;
  }
  // is this point on the table (map inches) on painted water, as the wave field sees it?
  wakeWet(x, y) {
    const c = this.wakeWater(); if (!c || !c.data) return false; const t = this.trv;
    let u = (x + (t ? t.P[0] : 0) - c.x) / c.w; let v = (y + (t ? t.P[1] : 0) - c.y) / c.h;
    if (c.rep[0]) u -= Math.floor(u); if (c.rep[1]) v -= Math.floor(v);
    if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return false;
    return c.data[(Math.floor(v * c.H) * c.W + Math.floor(u * c.W)) * 4 + 3] > 127;
  }
  // which painted water lies under a point on the table (map inches), where it is drawn now: the picture's own (Water)
  // in the ground's frame, the scenery (River current, Rapids) in each length of the strip. test: only such
  wakeAreaAt(x, y, test) {
    if (!this.wakeWet(x, y)) return null;
    const m = this.map; const t = this.trv;
    const Wt = m.fx.filter((f) => f.kind === 'region' && WAKE_WATER.has(f.preset) && f.strokes && f.strokes.length && this.shown(f));
    if (Wt.length === 1) return !test || test(Wt[0]) ? Wt[0] : null;
    for (const f of Wt) {
      if (test && !test(f)) continue;
      if (!t) { if (FX.hits(f, x, y)) return f; continue; }
      // (the picture's own water lies with the picture; the scenery as of the travel's base; both in each length of the strip)
      const box = Travel.inBox(f); const X = x + (box ? t.s[0] : t.P[0] - t.B[0] * t.g); const Y = y + (box ? t.s[1] : t.P[1] - t.B[1] * t.g); const a = t.ax; const L = t.L[a];
      if (!L) { if (FX.hits(f, X, Y)) return f; continue; }
      let lo = Infinity; let hi = -Infinity; // (how far its strokes reach along the way: it lies in every length of the strip they touch)
      for (const st of f.strokes) { if (st.cut || st.nm || !st.pts) continue; const rr = st.r || 0; for (let i = a; i < st.pts.length; i += 2) { if (st.pts[i] - rr < lo) lo = st.pts[i] - rr; if (st.pts[i] + rr > hi) hi = st.pts[i] + rr; } }
      const p = a ? Y : X;
      for (let n = Math.ceil((lo - p) / L); n <= Math.floor((hi - p) / L); n++) if (a ? FX.hits(f, X, Y + n * L) : FX.hits(f, X + n * L, Y)) return f;
    }
    return null;
  }
  // does a token stand on something that lies on the water (a boat's deck, a bridge, a rock: any asset's picture under
  // its middle)? Then it makes no waves of its own
  wakeOnDeck(l, x, y) {
    if (l.ride) return true;
    for (const a of this.map.layers) {
      if (a.role !== 'asset' || a.hidden || !Number.isFinite(a.x) || !Number.isFinite(a.w)) continue;
      const n = this.nodes.get(a.id); if (!n || !n.nw) continue;
      const o = this.trv ? this.travelOff(a) : [0, 0]; const hw = a.w / 2; const hh = (hw * n.nh) / n.nw * (a.stretch || 1);
      const rr = (-(a.rotation || 0) * Math.PI) / 180; const dx = x - (a.x + o[0]); const dy = y - (a.y + o[1]);
      const lx = dx * Math.cos(rr) - dy * Math.sin(rr); const ly = dx * Math.sin(rr) + dy * Math.cos(rr);
      if (Math.abs(lx) <= hw * 0.85 && Math.abs(ly) <= hh * 0.85) return true;
    }
    return false;
  }
  // how much the painted water holds a thing's waves (0..1): all of them while it lies on painted water, none while it
  // lies elsewhere (a river that is only a picture: its waves run as far as they run); eased, so nothing jumps
  wakeClip(id, wet, dt) {
    const C = this.wakeCl || (this.wakeCl = new Map()); const was = C.get(id);
    const v = was == null ? (wet ? 1 : 0) : was + ((wet ? 1 : 0) - was) * Math.min(1, dt * 2.5);
    C.set(id, v); return v;
  }
  // the map picture on the ground, for the bent map under the waves (a still picture, not turned): where it lies (map
  // inches; on a travel map it lies on the ground and repeats along the way)
  wakeGround() {
    const n = this.bgNode; const bg = this.map && this.map.bg; const p = n && n.el && n.el.tagName === 'IMG' && bg && !((bg.rotation || 0) % 360) ? this.bgPlacement() : null;
    if (!p) return null;
    const t = this.trv; return { img: n.el, x: p.x, y: p.y, w: p.w, h: p.h, rep: [!!t && t.ax === 0, !!t && t.ax === 1] };
  }
  // (17 Dec 2026, Glinn: "with no movement nothing happens; in the demo the river slides under it") the water's own
  // flow where a thing is: River current and Rapids run the way they were painted (there, as the line bends), other
  // water stands. Gives how far the water has run past the thing since it came (map inches), eased in and out
  wakeFlow(id, x, y, dt, share = 1) {
    const W = this.wakeFl || (this.wakeFl = new Map()); let e = W.get(id); if (!e) { e = { off: [0, 0], v: [0, 0] }; W.set(id, e); }
    let want = [0, 0];
    const f = this.wakeAreaAt(x, y, (r) => WAKE_FLOW[r.preset]);
    if (f && FX.flowLines) {
      // (a travel map: River current and Rapids are scenery on the strip, as of the travel's base, in each of its lengths)
      const t = this.trv; const px = x + (t ? t.P[0] - t.B[0] * t.g : 0); const py = y + (t ? t.P[1] - t.B[1] * t.g : 0); const L = t ? t.L : [0, 0];
      const nr = (dv, len) => (len > 0 ? dv - Math.round(dv / len) * len : dv);
      let best = Infinity; let dir = null;
      for (const ln of FX.flowLines(f)) {
        if (!ln || !ln.P) continue;
        for (let i = 0; i < ln.P.length; i++) { const q = ln.P[i]; const dd = nr(q[0] - px, t && !t.ax ? L[0] : 0) ** 2 + nr(q[1] - py, t && t.ax ? L[1] : 0) ** 2; if (dd < best) { best = dd; dir = ln.T && ln.T[i]; } }
      }
      const l = dir ? Math.hypot(dir[0], dir[1]) : 0;
      if (l > 0) { const sp = WAKE_FLOW[f.preset] * (Number.isFinite(f.speed) ? f.speed : 1); want = [(dir[0] / l) * sp * share, (dir[1] / l) * sp * share]; }
    }
    const k = Math.min(1, dt * 1.5); e.v = [e.v[0] + (want[0] - e.v[0]) * k, e.v[1] + (want[1] - e.v[1]) * k];
    e.off = [e.off[0] + e.v[0] * dt, e.off[1] + e.v[1] * dt];
    return e.off;
  }
  // the light on the waves: the map's own (Glinn, 17 Dec 2026): white by day, warm as it darkens, dim and cool at night
  wakeLight() {
    const dk = this.map && this.map.light && typeof Vision === 'object' ? Vision.lightNow(this.map.light).darkness : 0;
    const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
    const warm = smE(0.1, 0.45, dk); const night = smE(0.5, 0.85, dk);
    return { sun: mix(mix([0.92, 0.96, 1], [1, 0.8, 0.58], warm), [0.55, 0.65, 0.85], night).map((x) => x * (1 - 0.5 * night)), dark: dk };
  }
  // (17 Dec 2026, Glinn's motions page 2) a flyer leaves sparkles, embers or mist instead of a wake: from where its
  // Trail from says (the back .. the front), as much as its Trail (0: none at all)
  airTrail(l, P, now, dt, cx, cy, half, wide, d, g) {
    const t = this.trv; const kind = Travel.TRAILS.includes(l.ttrail) ? l.ttrail : l.tmo === 'hover' ? 'sparkles' : 'mist';
    const acc = (this.wakeAcc.get(l.id) || 0) + dt * wakeOf(l) * (kind === 'mist' ? 20 : 68); let k = Math.floor(acc); this.wakeAcc.set(l.id, acc - k);
    const from = Number.isFinite(l.tfrom) ? l.tfrom : -0.6; const bx = cx + d[0] * from * half; const by = cy + d[1] * from * half;
    const rnd = (a, b) => a + Math.random() * (b - a);
    while (k-- > 0 && P.length < 1000) {
      const along = kind === 'sparkles' ? rnd(-0.45, 0.45) * half : -rnd(0, 0.4) * half; const lat = rnd(-1, 1) * wide * (kind === 'mist' ? 1.1 : 0.9);
      const x = bx + d[0] * along - d[1] * lat; const y = by + d[1] * along + d[0] * lat;
      const side = Math.sign(lat) || 1;
      if (kind === 'mist') P.push({ kind, u: [x + t.P[0], y + t.P[1]], t0: now, life: rnd(2600, 3800), r0: g * 0.25, r1: g * rnd(0.7, 1.2), al: 0.32, v: [-d[1] * side * g * 0.12, d[0] * side * g * 0.12] });
      else if (kind === 'embers') P.push({ kind: 'ember', u: [x + t.P[0], y + t.P[1]], t0: now, life: rnd(900, 1800), r0: g * 0.05, r1: g * 0.07, al: 1, hue: rnd(18, 38), ph: 0, v: [-d[0] * g * 0.2, -g * rnd(0.2, 0.6)] });
      else P.push({ kind: 'spark', u: [x + t.P[0], y + t.P[1]], t0: now, life: rnd(900, 1700), r0: g * 0.06, r1: g * 0.035, al: 1, hue: Math.random() < 0.6 ? 48 : 195, ph: rnd(0, 6.28), v: [0, g * rnd(0.15, 0.4)] });
    }
  }
  // (17 Dec 2026, Glinn: "the default grey, so it doesn't look that extreme"; a player's token in the colour set for that
  // player) the colour of a token's arrow at the table's edge
  setTokCols(c) { const sig = JSON.stringify(c || {}); if (sig === this.tokColSig) return; this.tokColSig = sig; this.tokCols = c || {}; if (this.trArrowsEl) for (const e of this.trArrowsEl.children) e.style.setProperty('--tc', this.tokColor(e.dataset.id)); }
  tokColor(id) { return (this.tokCols && this.tokCols[id]) || '#5a5d63'; }
  // (17 Dec 2026, Glinn: a fireplace popped out on the left and in on the right, its light all at once) the scenery
  // repeats with the picture: besides the copy nearest the table's middle, one on every other copy of the strip that
  // lies in sight or within reach of it (15 squares and its own size: a fire's light comes in before the fire does).
  // x: where the nearest copy lies on the table (map inches, along the way); gives the other copies, in whole lengths
  // (Glinn, 17 Dec 2026: with Repeat sideways a light dragged to the bottom flickered: its copies were only along the
  // way) p: where the nearest copy lies on the table (map inches); gives the other copies as offsets, across too
  travelKs(p, ext = 0) {
    const t = this.trv; const out = []; if (!t || !t.vr || !t.L[t.ax]) return out;
    const a = t.ax; const o = 1 - a; const R = 15 * t.g + ext;
    const along = []; for (let k = -2; k <= 2; k++) { const y = p[a] + k * t.L[a]; if (!k || (y > t.vr[0] - R && y < t.vr[1] + R)) along.push(k); } // (Glinn: no further than the picture's own copies, two each side)
    const across = [0]; if (t.vo && t.L[o]) for (let k = -2; k <= 2; k++) { if (!k) continue; const y = p[o] + k * t.L[o]; if (y > t.vo[0] - R && y < t.vo[1] + R) across.push(k); }
    for (const k of along) for (const ko of across) { if (!k && !ko) continue; const v = [0, 0]; v[a] = k * t.L[a]; v[o] = ko * t.L[o]; out.push(v); }
    return out;
  }
  // an asset's copies on the table: a picture of it, nothing to click, that follows it (its frames drawn as well)
  travelGhosts(n, offs) {
    const G = n.ghosts || (offs.length ? (n.ghosts = []) : null); if (!G) return;
    while (G.length > offs.length) { const ghost = G.pop(); freeClips(ghost); ghost.remove(); }
    offs.forEach((o, i) => {
      let g = G[i];
      if (!g || g.parentNode !== n.el.parentNode) {
        if (g) { freeClips(g); g.remove(); }
        g = G[i] = n.el.cloneNode(true); g.classList.remove('sv-tr-hov', 'is-selected'); g.classList.add('sv-tr-copy'); delete g.dataset.id; // (audit TRAVEL-1: not sv-ghost, the phone's move ghost: the copy looks exactly like the original)
        const a = n.el.querySelectorAll('canvas'); g.querySelectorAll('canvas').forEach((c, j) => { try { c.getContext('2d').drawImage(a[j], 0, 0); } catch {} });
        const source = n.el.querySelectorAll('video');
        g.routeVideos = Array.from(g.querySelectorAll('video'), (clip, j) => [clip, source[j]]);
        n.el.after(g);
      }
      if (g.routeVideos?.length) {
        const now = performance.now();
        if (!g.routeSync || now >= g.routeSync) {
          g.routeSync = now + 500;
          for (const [clip, src] of g.routeVideos) {
            if (!src) continue;
            clip.muted = true;
            clip.playbackRate = src.playbackRate;
            if (Math.abs(clip.currentTime - src.currentTime) > 0.08) try { clip.currentTime = src.currentTime; } catch {}
            if (src.paused) clip.pause(); else if (clip.paused) clip.play().catch(() => {});
          }
        }
      }
      const val = `${(o[0] * this.ppi).toFixed(2)}px ${(o[1] * this.ppi).toFixed(2)}px`;
      if (this.gm && n.el.dataset.id) g.dataset.id = n.el.dataset.id;
      if (g.style.translate !== val) g.style.translate = val;
    });
    if (!G.length) n.ghosts = null;
  }
  // the map as the ground's pass draws it: each effect on the ground moved to its copy (travelWrapG), the party's marker
  // and an eye kept on the table; the picture's own painted effects and those on a token as they are (fxPos sets these).
  // The same objects while nothing changes, so what the layers keep of an effect stays
  travelMap() {
    const t = this.trv; const m = this.map; if (!t || !m) return m;
    const C = this.trFxC || (this.trFxC = new WeakMap()); const Q = this.trRefC || (this.trRefC = new WeakMap());
    const shifted = (f, d) => {
      const copy = Travel.shiftFx(f, d[0], d[1]);
      copy.routeSeed = f.id;
      if (f.kind === 'region' && f.strokes && Travel.fxGround(f)) {
        copy.routeOrigin = { x: d[0], y: d[1], strokes: f.strokes };
      }
      return copy;
    };
    const out = []; const a = t.ax;
    for (const f of m.fx) {
      let d = null; let ks = null;
      if (Travel.fxGround(f)) { let q = Q.get(f); if (q === undefined) { q = Travel.refOf(f); Q.set(f, q); } if (q) { d = this.travelWrapG(q); ks = this.travelKs([q[0] + d[0] - t.s[0], q[1] + d[1] - t.s[1]], f.kind === "region" ? Math.max(...t.L) : f.r || 0); } }
      else if (!f.attachTo && !Travel.inBox(f)) d = t.s;
      let e = C.get(f);
      if (!d || (!d[0] && !d[1])) out.push(f);
      else {
        const k = `${d[0].toFixed(4)},${d[1].toFixed(4)}`;
        if (!e || e.k !== k) { e = { k, f: shifted(f, d), x: e ? e.x : null }; C.set(f, e); }
        out.push(e.f);
      }
      // its copies further along the strip (an id of their own: what the layers keep of each stays its own)
      if (ks && ks.length) {
        if (!e) { e = { k: '', f, x: null }; C.set(f, e); } const X = e.x || (e.x = new Map());
        for (const kv of ks) {
          const kk = `${Math.round(kv[0] * 1000)},${Math.round(kv[1] * 1000)}`; const dd = [d[0] + kv[0], d[1] + kv[1]];
          const key = `${dd[0].toFixed(4)},${dd[1].toFixed(4)}`; let c = X.get(kk);
          if (!c || c.k !== key) { const cf = shifted(f, dd); cf.id = `${f.id}~${kk}`; c = { k: key, f: cf }; X.set(kk, c); }
          out.push(c.f);
        }
      }
    }
    const T = this.trMap;
    if (T && T.src === m && T.fx.length === out.length && T.fx.every((x, i) => x === out[i])) return T.map;
    const mm = { ...m, fx: out }; this.trMap = { src: m, fx: out, map: mm };
    return mm;
  }
  // the ground's pass (drawFrame, drawTrees): its view and its map; once, however deep
  groundPass(fn) {
    if (this.gOn) return fn();
    const m0 = this.map; if (this.trv) this.map = this.travelMap();
    this.gOn = true; try { return fn(); } finally { this.gOn = false; this.map = m0; }
  }
  // inside it, what lies on the table (spell areas)
  tablePass(fn) { const g = this.gOn; this.gOn = false; try { return fn(); } finally { this.gOn = g; } }
  // for the GM screen: the ground's shift as drawn now (map inches; painting the picture's own effects), and the picture's
  // length and the table's middle (main sets the scenery down with them at a Halt)
  groundShift() { return this.trv ? this.trv.s.slice() : null; }
  travelGeo() {
    const m = this.map; if (!m || !m.view) return null; const v = m.view;
    return { L: this.travelLen(), c: [(this.W / this.ppi / 2 - v.x) / v.zoom, (this.H / this.ppi / 2 - v.y) / v.zoom] };
  }
  // where an effect shows on the table (map inches): its place, else the middle of what is painted (the self-test)
  fxShown(id) {
    const t = this.trv; const f = (t ? this.travelMap() : this.map).fx.find((x) => x.id === id); if (!f) return null;
    const q = Travel.refOf(f); if (!q) return null;
    return t ? { x: q[0] - t.s[0], y: q[1] - t.s[1] } : { x: q[0], y: q[1] };
  }
  // the same in the frame things are drawn in now: the ground's while gOn, else the table's
  travelCorr(l) {
    const t = this.trv; if (!t) return [0, 0];
    const d = this.travelOff(l); return this.gOn ? [d[0] + t.s[0], d[1] + t.s[1]] : d;
  }
  travelNode(l, n) {
    const t = this.trv; if (!t && !n.el.style.translate) return;
    const d = t ? this.travelOff(l) : [0, 0]; const ppi = this.ppi;
    const x = t ? (d[0] + t.s[0]) * ppi : 0; const y = t ? (d[1] + t.s[1]) * ppi : 0;
    const val = Math.abs(x) > 0.004 || Math.abs(y) > 0.004 ? `${x.toFixed(2)}px ${y.toFixed(2)}px` : '';
    // (3000 ft behind, a token on the ground goes from the table)
    const far = !!t && l.role === 'token' && Math.hypot(d[0], d[1]) / t.g > Travel.FAR_SQ;
    for (const el of [n.el, n.tagBox]) { if (!el) continue; if (el.style.translate !== val) el.style.translate = val; el.classList.toggle('sv-far', far); }
    // an asset on the ground: its copies along the strip (a living tree is drawn on its canvas, drawTrees)
    const ks = t && l.role === 'asset' && !n.tree && !Travel.rides(l) ? this.travelKs([l.x + d[0], l.y + d[1]], l.holder ? 0 : Math.max(l.w || 0, l.h || 0) / 2) : [];
    this.travelGhosts(n, ks.map((k) => [d[0] + t.s[0] + k[0], d[1] + t.s[1] + k[1]]));
  }

  // ---------- state ----------
  setView(view) {
    this.view = view;
    this.root.style.setProperty('--ppi', `${this.ppi}px`);
    const sig = `${this.W}x${this.H}`;
    if (sig !== this.sizeSig) {
      this.sizeSig = sig;
      this.world.style.width = `${this.W}px`;
      this.world.style.height = `${this.H}px`;
      this.layoutLayers(true);
      if (this.map) this.renderGround();
      this.inkSvg.setAttribute('width', this.W);
      this.inkSvg.setAttribute('height', this.H);
      this.gridSig = '';
      this.fit();
    }
  }

  setMap(map) {
    if (!map) { this.clear(); return; }
    if (this.wglDead && this.map && this.map.id !== map.id) this.wglDead = false; // (audit TRAVEL-20: a lost wake layer is tried again on the next map)
    if (this.skyDead && this.map && this.map.id !== map.id) this.skyDead = false; // (audit 25 Dec 2026: and a lost sky layer: Flying high's clouds and the glows stayed away until a restart)
    this.mapRev = (this.mapRev || 0) + 1;
    if (!map.fog) {
      if (!FogCache.has(map.id)) SceneView.needResync();
      map.fog = FogCache.get(map.id) || { enabled: false, base: 'cover', ops: [] };
      if (typeof map.fogOn === 'boolean') map.fog.enabled = map.fogOn; // fog on or off: only that comes, the fog itself stays (2.2)
    }
    FogCache.set(map.id, map.fog);
    const switched = !this.map || this.map.id !== map.id;
    this.map = map;
    if (switched && this.lcv && this.lcv.L.sharpDrop) this.lcv.L.sharpDrop(); // (10 Dec 2026: the sharp tiles under the other map's rises are not this one's)
    if (switched) { this.fogSig = ''; this.gridSig = ''; this.geoCache.clear(); this.pinned = null; const keep = new Set(); for (const v of SceneView.alive) for (const f of (v.map && v.map.fx) || []) keep.add(f.id); /* (Speed 9, WI7: every view's map counts: the hidden view of the map you edit threw away the picture copies of the live map's Sway and Swirl, which were then made anew) */ FX.forget(keep); if (typeof Creatures === 'object' && Creatures.forget) Creatures.forget(keep); } // (Q3)
    if (this.live) this.endLive(); // 4.4: the map stopped moving: everything is drawn anew for where it is
    const t = `translate(${this.v.x * this.ppi}px, ${this.v.y * this.ppi}px) scale(${this.v.zoom})`;
    this.tagSize();
    this.mapA.style.transform = t;
    this.mapA2.style.transform = t;
    this.mapA3.style.transform = t;
    this.mapA4.style.transform = t; this.mapAW.style.transform = t; this.mapAT.style.transform = t; // (24 Dec 2026: the travel assets' two were left at the place and zoom of the map before)
    this.holdMap();
    this.mapB.style.transform = t;
    this.mapC.style.transform = t;
    this.mapT.style.transform = t;
    if (switched) { this.chalkOff(); this.measureState = null; this.spot = null; }
    // (bug hunt MP7, 30 Nov 2026: the map before's water and grass are let go at once. They were drawn on the new map,
    // at the old map's place, until the new map's own had loaded)
    if (switched && this.lcv) { this.lcv.L.clear(); this.lcv.L.source(null); this.lcv.src = null; }
    // 4.8: the Map tool is in hand: the fog keeps its wide margin (ready for a move)
    if (this.keepWide && !this.live && this.map.fog && this.map.fog.enabled && this.fogM !== this.wideM()) { this.fogM = this.wideM(); this.fogSig = ''; }
    this.renderBg();
    this.renderGround();
    this.renderLook();
    this.renderLayers();
    this.editCache = null;
    this.trvSig = ''; this.travelTick();
    this.renderRest();
  }
  // everything a state sets up after the picture and the layers; each part knows by itself whether its own changed
  // draw: false: nothing on the canvases changed (a picture moved, which is an element of its own)
  renderRest(draw = true) {
    const map = this.map;
    this.renderGrid();
    this.renderFog();
    for (const id of this.geoCache.keys()) if (!map.spells.some((s) => s.id === id)) this.geoCache.delete(id);
    this.renderLabels();
    this.renderPen();
    this.renderAnno();
    this.renderNotes();
    this.renderRound();
    this.renderInk();
    this.renderHandles();
    this.renderGizmo();
    this.renderWalls();
    this.renderOsDoors();
    this.renderAreas();
    this.renderTrails();
    this.renderCursors();
    // Speed 5 (WE3, stage 1 of the plan of 26 Nov): a state that arrived drew a picture of every moving layer at once,
    // on top of the ones the view draws anyway: 190 states in a three second drag meant 190 extra pictures (3 to 10 ms
    // each on a big map: all painted areas, and all lights for a slider). The picture now comes with the next one the
    // screen shows, one however many states came in between, and it counts as the view's own picture of that moment.
    if (draw) this.redrawSoon();
    this.updateAnimation();
    this.emit('render');
  }
  // Speed 5 (WE1): a thing of the map as it is now, sent alone while it is moved (main.js softLive). It takes the place
  // of the one this view has. For a layer only its own node is laid out (a state lays out every one of them: 2 ms on a
  // map of 400 assets); the rest is what a state does. → false: not known here (the whole state brings it)
  // value: a part of the map as it is now (its light, weather, wind, grid …: the map's own sliders)
  // more.add: a thing this view does not have yet is added at the end (a stroke just begun);
  // more.grow: { id, sid, pts }: the new piece of a stroke being painted (sid: which stroke of the area) or drawn
  patch(kind, items, value, more = {}) {
    if (kind === 'fx') this.editCache = null;
    const m = this.map;
    if (m && more.grow && Array.isArray(m[kind])) {
      const it = m[kind].find((q) => q.id === more.grow.id);
      const st = it && (more.grow.sid != null ? (it.strokes || []).find((x) => x.sid === more.grow.sid) : it);
      if (!st || !Array.isArray(st.pts)) return false;
      st.pts.push(...more.grow.pts);
      this.mapRev = (this.mapRev || 0) + 1;
      this.stats.patched = (this.stats.patched || 0) + 1;
      this.renderRest();
      return true;
    }
    if (m && more.add && Array.isArray(m[kind]) && Array.isArray(items)) for (const it of items) if (!m[kind].some((q) => q.id === it.id)) m[kind].push(it);
    if (m && value && typeof value === 'object' && !Array.isArray(m[kind]) && kind in m) {
      m[kind] = value;
      this.mapRev = (this.mapRev || 0) + 1;
      this.stats.patched = (this.stats.patched || 0) + 1;
      if (kind === 'grid') { this.gridSig = ''; this.renderLayers(); } // (a token is as large as its squares)
      this.renderRest();
      return true;
    }
    if (!m || !Array.isArray(m[kind]) || !Array.isArray(items)) return false;
    const done = [];
    for (const it of items) {
      const i = m[kind].findIndex((q) => q.id === it.id);
      if (i < 0) continue;
      done.push([m[kind][i], it]); m[kind][i] = it;
    }
    if (!done.length) return false;
    this.mapRev = (this.mapRev || 0) + 1;
    this.stats.patched = (this.stats.patched || 0) + 1;
    if (kind === 'layers') {
      let all = false;
      for (const [was, l] of done) {
        const n = this.nodes.get(l.id);
        const parent = l.role === 'overlay' ? (l.anchor === 'table' ? this.tableOv : this.overlaysEl) : l.role === 'asset' ? this.assetParent(l) : null;
        // (anything that makes a state build the node anew, or changes where it stands among the others: as a state does it)
        if (!n || n.url !== l.url || n.role !== l.role || (parent && n.el.parentNode !== parent) || (l.role === 'asset' && !!n.tree !== this.liveTree(l)) || !!was.front !== !!l.front || !!was.over !== !!l.over) { all = true; break; }
      }
      if (all) this.renderLayers();
      else {
        for (const [, l] of done) this.updateNode(l, this.nodes.get(l.id));
        this.canopiesSoon();
        if (this.treeN || Object.keys(this.tcv).length) this.redrawSoon();
      }
    } else if (kind === 'fx' && done.some(([was, f]) => was.holder || f.holder)) this.renderLayers(); // (a light's holder stands among the layers)
    // a layer is an element of its own: the canvases (effects, light, spells) are only drawn anew when one of them
    // hangs on it (a light or a spell that goes with it) or it is a living tree
    const draw = kind !== 'layers' || done.some(([, l]) => this.liveTree(l) || m.fx.some((x) => x.attachTo === l.id) || (m.spells || []).some((x) => x.attachTo === l.id));
    this.renderRest(draw);
    return done.length === items.length;
  }

  // ---------- 4.4: the map moving (a drag, Alt + wheel, the size slider) ----------
  // Moving a big map used to draw everything anew for every step (the fog stroke by stroke, then blurred again over the
  // whole table). Now, while it moves: the map's own layers take the new place at once (one transform each); what is
  // drawn in table space (fog, grid, markers, walls, notes …) slides along as a picture, drawn for the view it had
  // when the move began; the animated canvases (effects, light) draw with the new place in their next frame. The next
  // full state (main sends it when the move ends) draws it all anew. The fog is drawn once with a wide margin, so
  // it still covers the table while the map slides; when the map has moved beyond that, it is drawn once more.
  liveEls() { return [this.cv.grid.el, this.annoEl, this.glassEl, this.labelsEl, this.wallsEl, this.areasEl, this.handlesEl, this.notesEl, this.marks]; }
  setViewLive(view) {
    if (!this.map || !view) return;
    if (!this.live) {
      this.live = { base: { ...this.v }, fogBase: { ...this.v } };
      // 4.5.1: the moving layers stay layers of their own on the graphics card for the whole move, also while the
      // hand rests (without this the browser may flatten them at rest and has to lift them out again: a stutter)
      for (const el of [this.mapA, this.mapA2, this.mapAW, this.mapAT, this.mapA3, this.mapA4, this.mapB, this.mapC, this.mapT, this.fogEl, ...this.liveEls()]) el.style.willChange = 'transform';
      // the fog with a wide margin, so it still covers the table while it slides (4.8: already there when the Map tool
      // prepared it, so the first step does not stutter)
      if (this.map.fog && this.map.fog.enabled && (this.fogM !== this.wideM() || this.fogSig !== this.fogSignature())) { this.fogM = this.wideM(); this.fogSig = ''; this.renderFog(true); }
    }
    this.map.view = { ...this.map.view, ...view };
    const v = this.v; const ppi = this.ppi;
    const t = `translate(${v.x * ppi}px, ${v.y * ppi}px) scale(${v.zoom})`;
    for (const el of [this.mapA, this.mapA2, this.mapAW, this.mapAT, this.mapA3, this.mapA4, this.mapB, this.mapC, this.mapT]) el.style.transform = t;
    this.editCache = null;
    this.trvSig = ''; this.travelTick(); // (travel maps: the ground's place on the moved table)
    this.tagSize();
    for (const l of this.map.layers || []) if (l.cond && l.cond.length) { const n = this.nodes.get(l.id); if (n) this.condAim(n, l); } // (point 14: the TV's middle moved over the map)
    const delta = (b) => { const k = v.zoom / b.zoom; return { k, x: ppi * (v.x - b.x * k), y: ppi * (v.y - b.y * k) }; };
    const a = delta(this.live.base);
    const tf = `translate(${a.x}px, ${a.y}px) scale(${a.k})`;
    // (bug hunt MP8, 30 Nov 2026: the grid's canvas does not start at the map's corner in the wide view (it lies at
    // R.x, R.y), so it has to grow about that corner, not about its own: it drifted from the picture while zooming)
    const gridEl = this.cv.grid.el; const gx = parseFloat(gridEl.style.left) || 0; const gy = parseFloat(gridEl.style.top) || 0;
    for (const el of this.liveEls()) { el.style.transformOrigin = el === gridEl && (gx || gy) ? `${-gx}px ${-gy}px` : '0 0'; el.style.transform = tf; }
    if (this.map.fog && this.map.fog.enabled && this.fogOps) {
      const f = delta(this.live.fogBase); const M = this.fogM || FOG_M; const pad = 24; // (the blur at the fog's edge)
      const covers = f.x - M * f.k <= -pad && f.y - M * f.k <= -pad && f.x + (this.W + M) * f.k >= this.W + pad && f.y + (this.H + M) * f.k >= this.H + pad;
      if (covers) { this.fogEl.style.transformOrigin = `${M}px ${M}px`; this.fogEl.style.transform = `translate(${f.x}px, ${f.y}px) scale(${f.k})`; }
      else { this.fogSig = ''; this.renderFog(true); } // moved beyond the margin: drawn once more where the map is now
    }
    // nothing animated: the effects and the light are drawn once for the new place (4.8: held still, at most a few times a second)
    if (this.restMove()) { /* (24 Dec 2026: the light TV: the effects slide along as they are) */ }
    else if (!this.raf) { const now = performance.now(); if (!this.stillHold || now - (this.stillDrawAt || 0) > 160) { this.stillDrawAt = now; this.drawFrame(); } }
    this.stats.liveMoves = (this.stats.liveMoves || 0) + 1;
    this.sharpFollow(); // (WC1)
    this.picSync();
  }
  // (24 Dec 2026) The light versions on the TV: while the GM moves the map the effects rest. Their canvases slide with it as
  // the pictures they are and are drawn anew four times a second (what comes in at the edge). The darkness, the lights and
  // their mirror are drawn at every step as always: nothing hidden may show at the edge. Not with magical darkness on the map
  // for the same reason, and not on a map that travels by itself: there they would stand still for the whole journey.
  restMove() {
    const m = this.map; const now = performance.now();
    const on = !this.gm && this.restLite && this.playing && !this.dark && !(m.travel && m.travel.on) && !(m.fx || []).some((f) => f.kind === 'region' && f.preset === 'darkness') && !(m.spells || []).some((s) => s.skin === 'darkness');
    if (!on) { if (this.rest) this.drawFrame(); return false; }
    const q = this.rest || (this.rest = { base: null, at: 0, step: 0, moved: false, timer: 0, n: 0 });
    q.step = now; clearTimeout(q.timer);
    q.timer = setTimeout(() => { if (this.rest === q && !this.dead && this.map && q.moved) this.drawFrame(); }, REST_GAP + 10); // (the hand rests on the map: drawn where it is now, and the effects go on)
    if (!q.base || now - q.at >= REST_GAP) { this.drawFrame(); q.at = performance.now(); return true; }
    const v = this.v; const b = q.base; const k = v.zoom / b.zoom; const tf = `translate(${this.ppi * (v.x - b.x * k)}px, ${this.ppi * (v.y - b.y * k)}px) scale(${k})`;
    for (const el of this.restEls()) { el.style.transformOrigin = '0 0'; el.style.transform = tf; }
    q.moved = true; q.n++;
    this.groundPass(() => this.drawLight(Date.now() / 1000 - T0));
    return true;
  }
  restEls() {
    const c = this.cv; const out = [c.sway, c.sun, c.surf, c.atmo, c.crit, c.fly, c.sec, c.secg, c.spell, this.lcv, this.dgl, this.lgl, ...Object.values(this.tcv)].filter(Boolean).map((x) => x.el);
    out.push(this.wakeCv); if (this.wgl) out.push(this.wgl.el, this.wgl.L.bendEl); if (this.sky) out.push(this.sky.el, this.sky.L.wispEl);
    return out;
  }
  resting() { const q = this.rest; return !!(q && (q.moved || this.live) && performance.now() - q.step < REST_GAP); }
  // every full picture: the canvases are back in their place, drawn for the view as it is now
  restDrawn() {
    const q = this.rest; if (!q) return;
    if (q.moved) for (const el of this.restEls()) el.style.transform = '';
    q.moved = false; q.base = { ...this.v };
    if (!this.live) { clearTimeout(q.timer); this.rest = null; }
  }
  endLive() {
    if (this.rest) { this.rest.step = 0; this.redrawSoon(); }
    for (const el of this.liveEls()) el.style.transform = '';
    for (const el of [this.mapA, this.mapA2, this.mapAW, this.mapAT, this.mapA3, this.mapA4, this.mapB, this.mapC, this.mapT, this.fogEl, ...this.liveEls()]) if (el !== this.mapA) el.style.willChange = '';
    this.fogEl.style.transform = '';
    this.live = null; this.holdMap();
    if (this.fogM && this.fogM !== FOG_M && !this.keepWide) { this.fogM = FOG_M; this.fogSig = ''; }
  }
  // (24 Dec 2026) the map picture's layer stays lifted out on the TV between two moves. Put back and lifted out again it was
  // painted anew, and after about half a minute's rest the browser had dropped the decoded picture: the first move stood
  // still while it was decoded (216 ms for 6000 x 3400 dots). A lifted layer keeps the sharpness it was painted with, so
  // after a zoom it is put back for a moment and painted for the new size
  holdMap() {
    const b = this.bgNode; const on = !this.gm && !!this.map && !!b && b.kind === 'image' && !!b.nw && this.playing && !(this.map.travel && this.map.travel.on);
    const key = on ? `${(this.v.zoom * this.ppi).toFixed(4)}|${b.url}` : '';
    if (this.live || (key && key === this.heldKey)) return;
    this.heldKey = key; cancelAnimationFrame(this.heldRaf); this.mapA.style.willChange = '';
    if (key) this.heldRaf = requestAnimationFrame(() => { this.heldRaf = requestAnimationFrame(() => { if (!this.dead && this.heldKey === key) this.mapA.style.willChange = 'transform'; }); });
  }
  wideM() { return Math.round(Math.max(this.W, this.H) * 0.4); }
  // 4.8: the Map tool is in hand: the fog is kept with its wide margin, so a drag starts without drawing it first
  prepareMove(on) {
    on = !!on;
    if (on === !!this.keepWide) return;
    this.keepWide = on;
    if (on && this.map && this.map.fog && this.map.fog.enabled && !this.live && this.fogM !== this.wideM()) { this.fogM = this.wideM(); this.fogSig = ''; this.renderFog(true); }
    if (!on && !this.live && this.fogM && this.fogM !== FOG_M) { this.fogM = FOG_M; this.fogSig = ''; if (this.map) this.renderFog(true); }
  }
  // 4.8: while the GM drags the map, everything on this screen stands still (effects, light, weather, animated assets,
  // videos); it plays on when the map is let go. The TV keeps playing.
  holdStill(on) {
    on = !!on;
    if (on === !!this.stillHold) return;
    if (on) { this.stillHold = { playing: this.playing }; this.setPlaying(false); return; }
    const was = this.stillHold.playing;
    this.stillHold = null;
    this.setPlaying(was);
    if (this.map) this.drawFrame();
  }

  clear() {
    if (this.picDeep) { for (const d of this.picDeep.values()) d.remove(); this.picDeep.clear(); }
    if (this.live) this.endLive(); // (audit 25 Dec 2026: cleared in the middle of a move, the layers kept their shift)
    this.restDrawn();
    this.map = null;
    if (this.trClones) { for (const c of this.trClones) { if (c.tagName === 'VIDEO') { c.pause(); c.removeAttribute('src'); c.load(); } c.remove(); } this.trClones = []; }
    if (this.trSeams) { for (const c of this.trSeams) c.remove(); this.trSeams = []; } this.trv = null; this.trvSig = ''; // (travel maps)
    if (this.bgNode) { freeBg(this.bgNode); this.bgNode = null; }
    this.dropOldBg();
    this.dropSharp();
    if (this.osDoorSvg) { this.osDoorSvg.remove(); this.osDoorSvg = null; this.osDoorEls = null; }
    this.osInkClear();
    for (const n of this.nodes.values()) this.dropNode(n);
    this.nodes.clear();
    this.broken.clear();
    // (audit 25 Dec 2026: what came after MP6 stayed behind "no maps yet" too: a drawn map's Ground, the sky, terrain that
    // spawns in, the wake, the travel arrows, the marked areas and the frame round a picked asset)
    if (this.groundEl) this.groundEl.hidden = true;
    this.routeGround = null; this.drawSky(0); this.drawSpawn(0); this.drawWake(0);
    this.trArrowsEl.replaceChildren(); this.trArrowSig = ''; this.trArrowList = [];
    this.renderAreas(true); this.renderGizmo();
    const ctx = this.fogEl.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.fogEl.width, this.fogEl.height);
    this.fogSig = ''; this.sightSig = ''; this.fogWhere = '';
    this.wallsEl.innerHTML = ''; this.wallSig = ''; this.glassEl.innerHTML = ''; this.glassSig = '';
    // (bug hunt MP6, 30 Nov 2026: really all of them. The grid is drawn without its canvas being marked as drawn on, so
    // it was skipped here; the living trees and the trail were not cleared at all: they showed behind "no maps yet")
    for (const c of Object.values(this.cv)) { c.empty = false; clearCanvas(c); }
    for (const c of Object.values(this.tcv || {})) { try { c.L.clear(); } catch { /* (its graphics context is gone) */ } }
    if (this.trailBox) this.trailBox.innerHTML = '';
    this.labelsEl.innerHTML = '';
    this.handlesEl.innerHTML = '';
    this.penSvg.innerHTML = '';
    this.annoEl.innerHTML = '';
    this.notesEl.innerHTML = '';
    this.roundEl.innerHTML = ''; this.roundEl2.innerHTML = '';
    this.chalkOff(); this.measureState = null; this.spot = null;
    this.renderInk();
    this.gridSig = ''; this.labelSig = ''; this.handleSig = ''; this.penSig = ''; this.annoSig = ''; this.noteSig = ''; this.roundSig = '';
    this.updateAnimation();
  }

  destroy() {
    this.dead = true;
    if (this.picTold && typeof PicLevels === 'object') for (const s of PicLevels.sets.values()) s.tellers.delete(this.picTold);
    if (this.net) { this.net.destroy(); this.net = null; } // (6 Dec 2026: the NET)
    this.setPlaying(false);
    clearInterval(this.inkTimer); clearInterval(this.condT);
    this.ro.disconnect();
    if (this.io) this.io.disconnect(); if (this.calmMq && this.calmMq.removeEventListener) this.calmMq.removeEventListener('change', this.calmOn); // (4.0: it kept every closed view, its fog canvases too, in memory)
    if (this.unAnim) this.unAnim();
    if (this.unTrees) this.unTrees();
    if (this.unGlint) this.unGlint(); // (7 Dec 2026, wet-glint.js)
    cancelAnimationFrame(this.treeRaf); this.treeRaf = 0;
    for (const c of Object.values(this.tcv)) { c.L.free(); c.el.remove(); }
    this.tcv = {};
    if (this.lcv) { this.lcv.L.destroy(); this.lcv.el.remove(); this.lcv = null; } // (Beta 3.42: the living tiles)
    if (this.wgl) { this.wgl.L.destroy(); this.wgl.el.remove(); this.wgl = null; } // (travel maps: the wake on the graphics card)
    if (this.sky) { this.sky.L.destroy(); this.sky.el.remove(); this.sky.L.wispEl.remove(); this.sky = null; } // (Flying high)
    if (this.spawn) { this.spawn.el.remove(); this.spawn = null; } // (terrain that spawns in)
    this.dropGlow(null); // (9 Dec 2026: and Drop's lit windows with them)
    if (this.sunSig) Daylight.free(); // (24 Dec 2026: and the kept pictures of the light Sun through leaves)
    cancelAnimationFrame(this.bakedRaf); this.bakedRaf = 0;
    for (const n of this.nodes.values()) { this.dropSheet(n); if (n.media) { n.media.removeAttribute('src'); n.media.load?.(); } }
    // (WC1: every picture of the map lets go of its file, the sharp tiles too, and the view of its map)
    if (this.bgNode) { freeBg(this.bgNode, this.retainBackground); this.bgNode = null; }
    this.dropOldBg(); this.dropSharp();
    freeClips(this.root); // (audit 25 Dec 2026: the videos of a travel map's copies)
    for (const el of this.root.querySelectorAll('img')) freeImg(el); // (4.0: before the view leaves the page, see freeImg)
    this.root.remove();
    // Speed 9 (WI7): a closed view kept the memory of its canvases (up to 3840 dots wide each) until the browser
    // tidied up some time later, and a redraw still waiting could draw on it once more. It draws no more, and its
    // canvases are emptied at once.
    SceneView.alive.delete(this);
    cancelAnimationFrame(this.redrawRaf); this.redrawRaf = 0;
    cancelAnimationFrame(this.raf); this.raf = 0;
    for (const c of Object.values(this.cv)) { c.el.width = 0; c.el.height = 0; }
    for (const el of this.root.querySelectorAll('canvas')) { el.width = 0; el.height = 0; }
    this.map = null;
  }

  // videos play while the view plays, unless the GM screen shows them as still pictures (Effects quality: Low)
  videoOn() { return this.playing && !this.stillVideo; }
  // (audit 25 Dec 2026) the videos of a travel map's copies: only its running loop kept them in step, so once the view
  // rested, stood frozen or showed stills they played on unseen
  copyVideos() {
    const out = (this.trClones || []).filter((c) => c.tagName === 'VIDEO');
    for (const n of this.nodes.values()) if (!n.off) for (const g of n.ghosts || []) for (const [clip] of g.routeVideos || []) out.push(clip);
    return out;
  }
  setPlaying(on) {
    this.playing = on;
    const all = [];
    if (this.bgNode && this.bgNode.kind === 'video') all.push(this.bgNode.el);
    for (const n of this.nodes.values()) if (n.media && (n.media.tagName === 'VIDEO' || n.media.tagName === 'AUDIO') && !n.off) all.push(n.media);
    all.push(...this.copyVideos());
    for (const m of all) { if (on && !(m.tagName === 'VIDEO' && this.stillVideo)) m.play().catch(() => {}); else m.pause(); }
    this.updateAnimation();
    this.updateBaked();
    this.holdMap();
  }

  // Effects quality: resolution of the effect layers, frames per second on the TV, still videos on the GM screen
  // Keep the fractional frame deadline on displays whose rate isn't a multiple of the cap.
  frameDue(ms, key, last, gap) {
    if (!gap) return true;
    if (last === ms || ms + 0.6 < (this[key] || 0)) return false;
    if (gap === this.evenGap) { this[key] = ms + gap; return true; } // (whole refreshes: a late picture is not made up for)
    const due = this[key] || ms;
    this[key] = (ms - due >= gap ? ms : due) + gap;
    return true;
  }
  // (25 Dec 2026, Glinn: "limit to 60") smooth on the GM screen: not as fast as the monitor. In whole refreshes, the first
  // rate that is not under 60 (144 Hz: every second one, 72): 60 on 144 Hz took two and three refreshes in turn, and a
  // travelling map shuddered. The refresh: the shortest time between two of the last 40. What the hand moves has no limit (redrawSoon)
  beat(ms) {
    const b = this.beats || (this.beats = []); const d = ms - (this.beatAt ?? ms); this.beatAt = ms;
    if (d <= 2) return;
    b.push(d); if (b.length > 40) b.shift(); if (b.length < 5) return;
    const p = Math.min(...b); const gap = p * Math.max(1, Math.floor(TV_GAP / p + 0.05));
    if (Math.abs(gap - (this.evenGap || 0)) > 0.3) this.evenGap = gap;
  }
  previewGap(sliding) {
    if (sliding && this.potato && (!this.travelRate || this.travelRate === 'auto')) return this.brief(this.map) ? 1000 / 12 : 5000; // (Potato PC: the ground stands, and catches up every 5 s or when something is done)
    const m = sliding && this.travelRate && this.travelRate !== 'auto' ? this.travelRate : this.fxMode;
    // (22 Dec 2026, Glinn: the party preview or a window moved over a travelling map lagged) Balanced too: the map went in
    // 12 steps a second under a thing that followed the mouse at full speed. Only No cliffs (Light, Low) stays at 12
    if (sliding && (!this.travelRate || this.travelRate === 'auto') && (m === 'light' || (m === 'still' && !this.minimal))) return 1000 / 30;
    return m === 'smooth' ? this.evenGap || TV_GAP : m === '20' ? 50 : m === '30' ? 1000 / 30 : 1000 / 12;
  }
  setQuality(q, p = {}) {
    const level = q === 'low' ? 'low' : q === 'medium' ? 'medium' : 'high';
    const detail = (this.gm ? p.dmDetail : p.tvDetail) ?? 100;
    const sig = [detail, level, p.tvFps, p.fxRes, p.particles, p.treeShade, p.travelRate, p.gmAnim, p.fxLight, p.fxSteps, p.mapRest].join('|');
    if (sig === this.perfSig) return;
    this.perfSig = sig;
    this.detail = detail;
    this.minimal = detail <= 0;
    // (24 Dec 2026, Glinn's comparison films) the light versions of the trees, the water and glows and the wake: at 50 %,
    // and on the TV at 25 % too, where they were flat and still. A map limited to Medium or Low is as light as the slider
    // there. Not for a view that only makes a picture (floors.js: no settings given)
    // (Glinn 26 Dec 2026: "why do we not have the same slider for the GM screen?") 25 % means the same on both screens
    const low = detail <= 25 || level === 'low';
    const engine = typeof Living === 'object' && Living.supported();
    this.flatPreview = this.minimal || (low && !engine);
    this.flatCliffs = this.flatPreview; this.calmCliffs = low; // (24 Dec 2026: Drop and Rise are real at 25 % too, drawn once and kept; what moves far down stands still)
    const auto = !this.flatPreview && (p.tvDetail != null || p.dmDetail != null) && (detail <= 50 || level !== 'high');
    this.potato = detail < 0; // (24 Dec 2026: Potato PC, the stop left of 0 %: nothing moves by itself)
    this.root.classList.toggle('sv-potato', this.potato);
    // (24 Dec 2026, Glinn: by hand, under Advanced) on the TV each can be told apart from the slider: trees, water, glows,
    // wake, sunlight and wet floor (fxLight); crowds and conditions (fxSteps); the rest while the map is moved (mapRest)
    const own = (k, on, off) => (p[k] === on ? true : p[k] === off ? false : null);
    const lite = !this.flatPreview && (own('fxLight', 'light', 'full') ?? auto); this.fullFx = !this.flatPreview && own('fxLight', 'light', 'full') === false;
    this.crowdLite = own('fxSteps', 'steps', 'smooth') ?? auto; this.restLite = own('mapRest', 'rest', 'move') ?? auto;
    this.condSteps(own('fxSteps', 'steps', 'smooth') ?? (auto || detail <= 50));
    if (this.flatPreview && this.lcv) {
      this.lcv.L.destroy(); this.lcv.el.remove(); this.lcv = null;
      this.livingKey = ''; this.dropGlow(null); this.softL = null; this.softN = 0;
    }
    this.quality = level;
    this.travelRate = p.travelRate;
    this.tvFps = p.tvFps || (level === 'low' ? 30 : 60);
    this.frameGap = 1000 / this.tvFps;
    this.nextBaked = this.nextScene = this.nextTree = 0;
    const res = p.fxRes ? p.fxRes / 100 : this.minimal ? 0.5 : { high: detail === 75 ? 0.875 : 1, medium: 0.8, low: 0.6 }[level];
    const changed = res !== this.qres || lite !== !!this.lite || !!p.fxRes !== !!this.resSet;
    this.qres = res; this.lite = lite; this.resSet = !!p.fxRes; // (resSet: Effects resolution set by hand)
    this.treeShadows = this.minimal ? false : p.treeShade === 'ground' ? 'ground' : p.treeShade === 'off' ? false : p.treeShade === 'full' || level !== 'low' || lite || this.fullFx; // (the light trees carry their shadows in their picture)
    if (changed && this.W) this.layoutLayers(true);
    const still = this.gm ? (this.minimal && p.gmAnim !== 'smooth') || (level === 'low' && p.gmAnim === 'still') : this.potato;
    if (still !== !!this.stillVideo) {
      this.stillVideo = still;
      const vids = [];
      if (this.bgNode && this.bgNode.kind === 'video') vids.push(this.bgNode.el);
      for (const n of this.nodes.values()) if (n.media && n.media.tagName === 'VIDEO' && !n.off) vids.push(n.media);
      vids.push(...this.copyVideos());
      for (const v of vids) { if (this.videoOn()) v.play().catch(() => {}); else v.pause(); }
      this.updateBaked();
    }
    this.gridSig = '';
    if (this.map) { this.drawFrame(); this.updateAnimation(); }
  }

  // Resolves when the background has a frame to show (or after a timeout).
  ready(timeout = 2500) {
    return new Promise((resolve) => {
      const b = this.bgNode;
      if (!b) return resolve();
      const ok = b.kind === 'video' ? b.el.readyState >= 2 : b.el.complete && b.el.naturalWidth > 0;
      if (ok) return resolve();
      const done = () => { clearTimeout(t); resolve(); };
      const t = setTimeout(done, timeout);
      b.el.addEventListener(b.kind === 'video' ? 'loadeddata' : 'load', done, { once: true });
      b.el.addEventListener('error', done, { once: true });
    });
  }
  // What of this map is not there yet, by name (Glinn, 29 Nov 2026: a map change opens only on a map that is ready):
  //   picture  the map picture loaded, decoded and in its place (a video: its first picture)
  //   tiles    an Oldschool map's sharp tiles
  //   overlay, asset, token   their pictures loaded and decoded (a video: its first picture; one resting off the table
  //            or waiting for its frame sheet does not count)
  //   fog      the fog's painted masks
  //   living   the living layer has read its map (water, lava, grass)
  //   trees    the living trees' pictures
  // A file that is broken or gone never comes: it does not count. `seen` remembers between two looks which pictures
  // were decoded.
  notReady(seen = { done: new WeakSet(), asked: new WeakSet() }, resting = false) {
    const out = [];
    if (!this.map || this.dead) return out;
    const img = (el) => {
      if (!el.complete) return false;
      if (!el.naturalWidth || seen.done.has(el)) return true; // (broken, or decoded)
      if (!seen.asked.has(el)) { seen.asked.add(el); const ok = () => seen.done.add(el); (el.decode ? el.decode() : Promise.resolve()).then(ok, ok); }
      return false;
    };
    const there = (el) => (el.tagName === 'VIDEO' ? el.readyState >= 2 || !!el.error || !el.getAttribute('src') : el.tagName === 'IMG' ? img(el) : true);
    const b = this.bgNode;
    if (b && this.map.bg && !this.broken.has('bg') && (b.kind === 'video' ? !there(b.el) : !b.nw || b.el.style.visibility === 'hidden')) out.push('picture');
    if (this.sharpTiles) for (const e of this.sharpTiles.values()) if (e.next) { out.push('tiles'); break; }
    for (const [id, n] of this.nodes) {
      if (this.broken.has(id) || n.tree || n.off || n.sheet || n.role === 'audio' || !n.media || n.media.nodeType !== 1) continue;
      if (!there(n.media)) out.push(n.role);
    }
    const fog = this.map.fog;
    if (fog && fog.enabled) for (const op of fog.ops) if (op.shape === 'mask' && op.png) { const im = MaskCache.get(op.id); if (im && !im.complete) { out.push('fog'); break; } }
    if ((this.playing || resting) && !this.dark) { // (resting: a map that waits hidden is asked too, see warm)
      if (this.livingOn() && !this.livingDead && (!this.lcv || this.lcv.L.state === 'loading' || this.lcv.L.state === 'off')) {
        // On a switch the previous picture has gone, but the next one may only start on the next frame.
        out.push('living');
        if (!this.lcv || this.lcv.L.state === 'off') this.redrawSoon();
      }
      if (this.treeN > 0 && typeof Trees === 'object' && Trees.supported()) {
        const cs = Object.values(this.tcv); const st = this.stats.trees;
        if (!st || (st.n > 0 && !cs.length) || cs.some((c) => c.L.loading && c.L.loading.size > 0)) { out.push('trees'); if (!cs.length) this.redrawSoon(); }
      }
    }
    return out;
  }
  // (29 Nov 2026, evening. Glinn: "every map transition has a small lag right before it opens again") A map that waits
  // hidden (the one the GM is preparing) is made ready all the way while it waits: its living layer and its trees are
  // made and loaded, its layers drawn once. That used to happen when it went on the table, under the closed cover:
  // 50 to 60 ms in one piece on a fast PC (about 200 ms slowed four times), in which the cover stood still.
  warm(timeout = 6000) {
    if (this.dead || !this.map) return Promise.resolve({ ok: false, ms: 0, missing: ['closed'] });
    const rev = this.mapRev;
    if (this.warmJob?.rev === rev && this.warmJob?.timeout === timeout) return this.warmJob.promise;
    this.redrawSoon();
    const job = this.warmJob = { rev, timeout };
    job.promise = this.whenReady(timeout, true).then((r) => {
      if (this.warmJob === job && this.mapRev === rev && !this.dead) this.warmed = r.ok;
      return r;
    }).finally(() => { if (this.warmJob === job) this.warmJob = null; });
    return job.promise;
  }
  // Resolves once nothing of the above is missing and the view has drawn its layers, or after `timeout` (a file that
  // never loads must not keep the table covered). → { ok, ms, missing: what was still not there }
  whenReady(timeout = 8000, resting = false, presenting = false) {
    const t0 = performance.now(); const seen = { done: new WeakSet(), asked: new WeakSet() };
    return new Promise((resolve) => {
      let waitingFrame = null, waitingRev;
      let settled = false; let limit = timeout; let builtAt = 0;
      const look = () => {
        const ms = Math.round(performance.now() - t0);
        if (this.dead || !this.map) { resolve({ ok: false, ms, missing: ['closed'] }); return; }
        const missing = this.notReady(seen, resting);
        // An upload can finish seconds before the first picture with water and grass.
        // Keep the table covered through that draw. Editing and floor moves have their own timing.
        if (presenting && this.playing && !this.dark) {
          const L = this.lcv && this.lcv.L;
          if (L && !L.lost && !this.livingDead && this.livingOn()) { // (lost: the graphics card dropped it, the map shows without it)
            const st = this.stats.living;
            if (L.state === 'off' || (L.state === 'ready' && (!st || !st.on || st.state !== 'ready'))) {
              missing.push('effects');
              if (!L.mbuild) this.redrawSoon();
            } else if (L.state === 'ready') {
              const d = st.drop;
              if (d && !L.richOff && !(this.stats.travel && this.stats.travel.moving) && // (a map on its way never stands still long enough for the full cliffs)
                  !(L.dbuild && L.dbuild.failed) &&
                  ((L.dbuild && !L.bkp) || d.baking || d.stale || (d.both && (d.both.baking || d.both.stale)))) missing.push('terrain');
              if (L.gbuild && !L.gbuild.failed && !L.gsp && this.groundScene()) missing.push('ground');
            }
          }
          if (this.wglBusy && this.wgl && this.wgl.L.parallel) missing.push('wake');
        }
        if (this.sky && this.sky.L.pending && (this.skyOf() || this.glowAny())) missing.push('sky');
        // A moving scene can queue its next picture inside every draw. Wait for
        // one completed draw after the assets are ready for this map revision.
        if (missing.length || waitingRev !== this.mapRev) waitingFrame = null;
        if (!missing.length && this.redrawRaf) {
          if (waitingFrame === null) { waitingFrame = this.stats.frames; waitingRev = this.mapRev; }
          if (waitingFrame === this.stats.frames) missing.push('drawing');
        }
        // Give the completed picture a frame behind the cover before opening it.
        // A first shader build can take longer than a missing file gets, and a video shows nothing while the graphics card is
        // busy with it: the longer limit as long as one is made, then 3 s for what it held up. Still bound a stuck driver.
        const compiling = presenting && missing.some((part) => ['effects', 'terrain', 'ground', 'wake', 'sky'].includes(part));
        if (compiling) { limit = Math.max(timeout, 30000); builtAt = ms; }
        else if (missing.some((part) => part !== 'drawing')) limit = builtAt ? Math.max(timeout, builtAt + 3000) : timeout;
        if (presenting && ms < limit) {
          if (missing.length) settled = false;
          else if (!settled) { settled = true; missing.push('presenting'); }
        }
        if (!missing.length || ms >= limit) { resolve({ ok: !missing.length, ms, missing }); return; }
        // (29 Nov 2026, evening: again with the screen's next picture, or after 60 ms where no pictures come. It looked every
        // 30 ms: a map that was ready one picture later kept the table covered two or three pictures longer.)
        // Hidden views may get no frame. Cancel the losing callback on either path.
        let frame, timer;
        const go = () => {
          if (frame === null) return;
          cancelAnimationFrame(frame); clearTimeout(timer); frame = null;
          look();
        };
        frame = requestAnimationFrame(go); timer = setTimeout(go, 60);
      };
      look();
    });
  }

  // ---------- 4.5: the map's look: brightness, contrast, saturation, warmth (Build → Map) ----------
  // One colour matrix (an SVG filter) on the picture and the assets on it; tokens, effects, light and fog stay as they are.
  // A colour matrix works pixel by pixel on the graphics card, so a big map still moves as smoothly.
  renderLook() {
    const L = this.peek ? null : SceneView.lookOf(this.map && this.map.look);
    const sig = L ? L.join(',') : '';
    if (sig === this.lookSig) return;
    this.lookSig = sig; this.lookM = L; // (5 Dec 2026: the engine layer takes it in its shaders, see drawLiving; a CSS filter on its canvas wiped the light of Ember glow, Shimmer, Pulse and Ripple)
    // (Beta 3.28: the living trees take it in their own drawing; standing still, they are drawn again once)
    if (this.treeN && !this.treeRaf) requestAnimationFrame(() => { if (!this.dead && !this.treeRaf && this.map) this.drawTrees(); });
    // (Beta 3.2: the Sway layer too: it shows the map picture moving, and showed it without the look)
    if (!L) { this.bgLayer.style.filter = ''; this.cv.sway.el.style.filter = ''; this.assetsEl.style.filter = ''; this.assetsFrontEl.style.filter = ''; this.assetsOverEl.style.filter = ''; return; }
    if (!this.lookEl) {
      SceneView.lookN = (SceneView.lookN || 0) + 1;
      this.lookId = `sv-look-${SceneView.lookN}`;
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
      svg.style.position = 'absolute';
      const f = document.createElementNS(NS, 'filter');
      f.id = this.lookId;
      f.setAttribute('color-interpolation-filters', 'sRGB');
      this.lookEl = document.createElementNS(NS, 'feColorMatrix');
      this.lookEl.setAttribute('type', 'matrix');
      f.append(this.lookEl); svg.append(f); this.root.append(svg);
    }
    this.lookEl.setAttribute('values', L.join(' '));
    const url = `url(#${this.lookId})`;
    this.bgLayer.style.filter = url; this.cv.sway.el.style.filter = url; this.assetsEl.style.filter = url; this.assetsFrontEl.style.filter = url; this.assetsOverEl.style.filter = url;
  }
  // hold to see the map without its look (the Map tool's "Original" button)
  // (5 Dec 2026: letting go of Original left the engine layer off until the next change arrived: Ember glow and the
  // others stood dark. The loops are asked again, as after any change)
  setPeek(on) { if (this.peek === !!on) return; this.peek = !!on; this.renderLook(); this.redrawSoon(); this.updateAnimation(); }
  // the colour matrix for a look (null when it changes nothing)
  static lookOf(look) {
    if (!look) return null;
    const n = (v, d, a, b) => { const x = Number(v); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; };
    const bri = n(look.bright, 1, 0.3, 2); const con = n(look.contrast, 1, 0.3, 2); const sat = n(look.sat, 1, 0, 2.5); const w = n(look.warm, 0, -1, 1);
    if (Math.abs(bri - 1) < 0.005 && Math.abs(con - 1) < 0.005 && Math.abs(sat - 1) < 0.005 && Math.abs(w) < 0.005) return null;
    const lr = 0.2126; const lg = 0.7152; const lb = 0.0722;
    const S = [[lr, lg, lb], [lr, lg, lb], [lr, lg, lb]].map((row, i) => row.map((v, j) => v * (1 - sat) + (i === j ? sat : 0)));
    const W = [1 + 0.14 * w, 1 + 0.03 * w, 1 - 0.18 * w]; // warmer: more red, less blue
    const k = bri * con; const off = bri * 0.5 * (1 - con);
    const out = [];
    for (let i = 0; i < 3; i++) out.push(...S[i].map((v) => +(v * W[i] * k).toFixed(4)), 0, +off.toFixed(4));
    out.push(0, 0, 0, 1, 0);
    return out;
  }

  // ---------- background (map space) ----------
  renderBg() {
    const bg = this.map.bg;
    if (!bg) { if (this.bgNode) { freeBg(this.bgNode); this.bgNode = null; } this.dropOldBg(); this.renderSharp(); this.osInkSync(); this.broken.delete('bg'); return; }
    if (!this.bgNode || this.bgNode.url !== bg.url) {
      // Beta 3.22: a picture that follows a picture stays until the new one is there (a drawn map gets a new one with
      // every change: no blink in between)
      const old = this.bgNode;
      // (YC14) on the table, a new picture for the same map (Replace, a day/night variant) fades in over the old one;
      // a drawn map keeps changing without a fade, and another map has its own sweep or fade
      const fade = !this.gm && !!old && old.kind === 'image' && !!old.nw && bg.kind === 'image' && old.mapId === this.map.id && !bg.os && !this.map.os
        && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (old && !old.nw && this.bgOld && bg.kind === 'image') freeBg(old); // (one that never showed: the one on screen stays)
      else {
        this.dropOldBg();
        if (old && old.kind === 'image' && bg.kind === 'image' && old.nw) this.bgOld = old; else if (old) freeBg(old);
      }
      const el = makeMedia(bg.kind, bg.url, bg.kind === 'video' ? this.videoOn() : this.playing);
      // The new img uses the browser's shared resource. Drop our extra reference after it loads.
      if (recentMaps.has(bg.url)) el.addEventListener('load', () => {
        const held = recentMaps.get(bg.url);
        if (held) { recentMaps.delete(bg.url); freeImg(held.image); }
      }, { once: true });
      const node = { el, url: bg.url, kind: bg.kind, nw: 0, nh: 0, mapId: this.map.id };
      if (bg.kind !== 'video') el.style.visibility = 'hidden'; // (until it is decoded and in its place)
      this.bgNode = node;
      this.pinned = null; // a new background is fitted (and fixed) again
      el.addEventListener(bg.kind === 'video' ? 'loadedmetadata' : 'load', async () => {
        // Beta 3.25: a big picture is decoded before it takes over, and the old one goes only once the new one has
        // been shown (it used to go at once: the table was empty, black or white, while the new one was decoded)
        if (bg.kind !== 'video' && el.decode) await el.decode().catch(() => {});
        if (!el.isConnected) return; // (replaced or cleared meanwhile)
        node.nw = bg.kind === 'video' ? el.videoWidth : el.naturalWidth;
        node.nh = bg.kind === 'video' ? el.videoHeight : el.naturalHeight;
        this.broken.delete('bg');
        this.layoutBg();
        const fadeIn = fade && !!this.bgOld && this.bgNode === node && !!el.animate;
        el.style.visibility = '';
        if (this.bgNode === node) {
          this.holdMap();
          const old = this.bgOld;
          if (fadeIn) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease' }); setTimeout(() => { if (this.bgOld === old) this.dropOldBg(); }, 650); } // (YC14)
          else if (old) requestAnimationFrame(() => requestAnimationFrame(() => { if (this.bgOld === old) this.dropOldBg(); }));
          this.osInkPictured();
        }
        this.layoutOverlays();
        this.emit('broken');
        this.emit('render');
      });
      el.addEventListener('error', () => { if (this.bgNode === node) this.dropOldBg(); this.broken.add('bg'); this.emit('broken'); });
      // (under the sharp tiles and the ink, over the picture it replaces)
      this.bgLayer.insertBefore(el, [this.sharpEl, this.osDoorSvg, this.osInkSvg].find((x) => x && x.parentNode === this.bgLayer) || null);
    }
    if (bg.kind === 'video') {
      const v = this.bgNode.el;
      const vol = this.gm ? 0 : (bg.volume || 0);
      v.muted = vol === 0;
      v.volume = clamp(vol, 0, 1);
      if (v.playbackRate !== (bg.rate || 1)) v.playbackRate = bg.rate || 1;
    }
    // (audit 25 Dec 2026: the same picture set once more, or its own variant picked again: its size is gone from the map, and this
    // screen, whose picture is the old one, never told it again: it followed the table instead of staying where it lay)
    if (this.bgSized && !bg.nw) this.pinned = null;
    this.bgSized = !!bg.nw;
    this.layoutBg();
    this.renderSharp();
    this.osInkSync();
  }

  // ---------- Beta 3.25: an Oldschool map's sharp tiles, on top of its picture ----------
  // The picture (the base) has at most 80 dots a square; the tiles have as many as the TV shows. They lie on whole
  // squares from the grid's origin. A tile with a new key loads hidden and takes its place once it is decoded (the old
  // one goes a moment later), so nothing blinks; one that is no longer there goes at once.
  renderSharp() {
    const m = this.map; const bg = m && m.bg; const sh = bg && bg.kind === 'image' && bg.sharp;
    if (!sh || !Array.isArray(sh.tiles) || !sh.tiles.length || this.bgTurn()) { this.dropSharp(); return; }
    if (!this.sharpEl) { this.sharpEl = document.createElement('div'); this.sharpEl.className = 'sv-sharp'; this.sharpTiles = new Map(); }
    // over the picture(s), under the doors and the ink
    const above = [this.osDoorSvg, this.osInkSvg].find((x) => x && x.parentNode === this.bgLayer) || null;
    if (this.sharpEl.parentNode !== this.bgLayer || this.sharpEl.nextSibling !== above) this.bgLayer.insertBefore(this.sharpEl, above);
    const g0 = m.grid || {}; const ppi = this.ppi; const TD = sh.ts * sh.P;
    this.sharpEl.style.transform = `translate(${(g0.ox || 0) * ppi}px, ${(g0.oy || 0) * ppi}px) scale(${((g0.size || 1) * ppi) / sh.P})`;
    // Speed 3 (WC1, 1 Dec 2026): only the tiles near what this screen shows (sharpBox). Both windows loaded and unpacked
    // every tile of the map, 4 MB each, also those nobody looked at: one big drawn map took the GM window from 157 to
    // about 700 MB and the TV to 567 MB.
    const box = this.sharpBoxFor(bg); const s = (g0.size || 1) * sh.ts;
    const near = (t) => { if (!box) return false; const x = (g0.ox || 0) + t.c * s; const y = (g0.oy || 0) + t.r * s; return x < box.x + box.w && x + s > box.x && y < box.y + box.h && y + s > box.y; };
    const want = new Map(sh.tiles.filter((t) => t && t.url && near(t)).map((t) => [`${t.c},${t.r}`, t]));
    for (const [pos, e] of this.sharpTiles) if (!want.has(pos)) { freeImg(e.el); if (e.next) freeImg(e.next.el); this.sharpTiles.delete(pos); }
    for (const [pos, t] of want) {
      let e = this.sharpTiles.get(pos);
      if (e && e.h === t.h && e.td === TD) { if (e.next) { e.next.el.remove(); e.next = null; } continue; }
      if (e && e.next && e.next.h === t.h && e.next.td === TD) continue; // (already coming)
      const img = document.createElement('img'); img.draggable = false; img.alt = '';
      img.style.cssText = `left:${t.c * TD}px;top:${t.r * TD}px;width:${TD}px;height:${TD}px;visibility:hidden`;
      const n = { el: img, h: t.h, td: TD, ts: sh.ts }; // (10 Dec 2026: ts: the squares it spans, sharpFor)
      if (e) { if (e.next) e.next.el.remove(); e.next = n; } else { e = { el: null, h: null, td: 0, next: n }; this.sharpTiles.set(pos, e); }
      img.addEventListener('load', async () => {
        if (img.decode) await img.decode().catch(() => {});
        const cur = this.sharpTiles && this.sharpTiles.get(pos);
        if (!cur || cur.next !== n) return; // (replaced meanwhile)
        img.style.visibility = '';
        const old = cur.el; Object.assign(cur, { el: img, h: n.h, td: n.td, ts: n.ts, next: null });
        if (this.lcv && this.map && this.anyRise(this.map)) { this.redrawSoon(); this.updateAnimation(); } // (10 Dec 2026: a rise's top takes it, sharpFor)
        if (old) requestAnimationFrame(() => requestAnimationFrame(() => old.remove()));
      });
      img.addEventListener('error', () => { const cur = this.sharpTiles && this.sharpTiles.get(pos); if (cur && cur.next === n) { cur.next = null; img.remove(); } });
      img.src = t.url;
      this.sharpEl.appendChild(img);
    }
  }

  // WC1: the part of the map (map inches) whose sharp tiles this screen loads, or null for none. The part it shows, and
  // as much again on every side (Glinn: one screen around); it stays while what is shown keeps half a screen inside
  // it and it is not much bigger than needed, so a small pan or zoom loads nothing. On the GM screen none while it shows
  // fewer dots than the picture under the tiles has (zoomed out on a big map): there they add nothing.
  sharpBoxFor(bg) {
    const v = this.v; const was = this.sharpBox;
    const dots = this.ppi * v.zoom * (this.cam.s || 1) * (window.devicePixelRatio || 1); // the screen's dots per map inch
    const base = bg && bg.scale > 0 ? 1 / bg.scale : 0; // the picture's own
    if (this.gm && !(dots > base * (was ? 0.95 : 1.05))) { this.sharpBox = null; return null; } // (a little room both ways: no flicker at the edge. The TV's tiles are made for its dots)
    const V = this.gm ? this.windowRect() : { x: 0, y: 0, w: this.W, h: this.H }; // (table pixels)
    const S = { x: (V.x / this.ppi - v.x) / v.zoom, y: (V.y / this.ppi - v.y) / v.zoom, w: V.w / this.ppi / v.zoom, h: V.h / this.ppi / v.zoom };
    if (was && S.x - S.w / 2 >= was.x && S.y - S.h / 2 >= was.y && S.x + S.w * 1.5 <= was.x + was.w && S.y + S.h * 1.5 <= was.y + was.h && was.w <= S.w * 4.5 && was.h <= S.h * 4.5) return was;
    this.sharpBox = { x: S.x - S.w, y: S.y - S.h, w: S.w * 3, h: S.h * 3 };
    return this.sharpBox;
  }
  // (10 Dec 2026, Glinn: "The top Textures are blurry") the sharp tiles a rise's top needs, for the engine (living.js
  // sharpOf): a rise's top is the map picture there, standing up toward the eye, and the picture under the tiles has
  // half their dots at best. Those this screen has loaded that lie under a painted Rise and in what the screen shows
  // (a tenth more on every side), the ones nearest its middle first. L: a tile's dots a side on the graphics card: its
  // own, halved while the canvas shows fewer on a top (which stands up to two thirds bigger than the ground; kept
  // while that is within 15 %: no change at every small zoom). At most 128 MB of them at Effects quality High (82 at
  // Medium, 46 at Low): as many as fit, the nearest; halved once more where far more are wanted than fit
  sharpFor(m, c) {
    const bg = m.bg; const sh = bg && bg.kind === 'image' && bg.sharp;
    if (!sh || !(sh.ts > 0) || !(sh.P > 0) || !this.sharpTiles || !this.sharpTiles.size || this.bgTurn()) return null;
    const g0 = m.grid || {}; const g = g0.size || 1; const ox = g0.ox || 0; const oy = g0.oy || 0; const s = g * sh.ts; const TD = sh.ts * sh.P;
    const boxes = this.riseAreas(m).map((f) => riseBox(f, g)).filter(Boolean);
    if (!boxes.length) return null;
    const v = this.v; const V = this.gm ? this.windowRect() : { x: 0, y: 0, w: this.W, h: this.H }; // (table pixels)
    const A = { x: (V.x / this.ppi - v.x) / v.zoom, y: (V.y / this.ppi - v.y) / v.zoom, w: V.w / this.ppi / v.zoom, h: V.h / this.ppi / v.zoom };
    const mg = Math.max(g, 0.1 * Math.max(A.w, A.h)); const S = { x: A.x - mg, y: A.y - mg, w: A.w + 2 * mg, h: A.h + 2 * mg }; const mx = A.x + A.w / 2; const my = A.y + A.h / 2;
    const hit = (x, y, B) => x < B.x + B.w && x + s > B.x && y < B.y + B.h && y + s > B.y;
    let tiles = []; let n = 0; // (n: with those that are still coming)
    for (const [pos, e] of this.sharpTiles) {
      const [tc, tr] = pos.split(',').map(Number); const x = ox + tc * s; const y = oy + tr * s;
      if (!hit(x, y, S) || !boxes.some((B) => hit(x, y, B))) continue;
      n++;
      if (e.el && e.td === TD && e.ts === sh.ts) tiles.push({ c: tc, r: tr, h: e.h, img: e.el, d: Math.hypot(x + s / 2 - mx, y + s / 2 - my) }); // (else not there yet, or of a drawing with other dots or other squares a tile)
    }
    if (!tiles.length) return null;
    tiles = tiles.sort((a, b) => a.d - b.d || a.r - b.r || a.c - b.c).slice(0, 64);
    const need = this.ppi * v.zoom * c.res * g * 1.67; // (the canvas's dots a square on a top)
    const pick = (n) => { let L = TD; while (L / 2 / sh.ts >= n && L / 2 >= 128) L = Math.round(L / 2); return L; };
    let L = pick(need); const was = this.shL;
    if (was && was.TD === TD && was.L !== L && was.L >= pick(need * 0.85) && was.L <= pick(need * 1.15)) L = was.L;
    this.shL = { TD, L };
    const fit = (n) => Math.floor((128e6 * (this.qres || 1) ** 2) / (n * n * 5.34));
    while (n > fit(L) * 1.5 && L > 128) L = Math.round(L / 2);
    const most = Math.max(1, Math.min(64, fit(L))); tiles = tiles.slice(0, most);
    return { key: `${L}|${sh.ts}|${ox},${oy},${g}|${n}|${tiles.map((t) => `${t.c},${t.r},${t.h}`).join(';')}`, L, ts: sh.ts, ox: ox / g, oy: oy / g, n: Math.min(n, most), tiles };
  }
  // WC1: the view moved (the GM's pan and zoom, the table's view): tiles that came near are loaded, far ones let go
  sharpFollow() {
    const bg = this.map && this.map.bg;
    if (!bg || !bg.sharp || this.dead) return;
    const was = this.sharpBox;
    if (this.sharpBoxFor(bg) !== was) this.renderSharp();
  }

  dropOldBg() { if (this.bgOld) { freeImg(this.bgOld.el); this.bgOld = null; } }
  dropSharp() {
    if (this.sharpTiles) for (const e of this.sharpTiles.values()) { freeImg(e.el); if (e.next) freeImg(e.next.el); }
    if (this.sharpEl) this.sharpEl.remove();
    this.sharpEl = null; this.sharpTiles = null; this.sharpBox = null;
  }

  // ---------- Beta 3.25: an Oldschool map's doors, drawn live: shut across the doorway, or swung open ----------
  // The picture has the doorway (Beta 3.34: the wall opened, a window's niche); the leaves, on the wall's middle, follow the
  // door's wall (open or shut) and swing when it changes, into the room. Beta 3.33: the leaves are pictures (doors/:
  // wood, iron, stone, a portcullis that is gone when open; windows: glass, leaded, stained, shutters, bars), any
  // length, two leaves from 1.75 squares on. Under the fog like the picture. Secret doors stay in the picture alone.
  renderOsDoors() {
    const m = this.map; const os = m && m.os;
    const doors = os && m.bg ? os.doors.filter((d) => d.door !== 2) : [];
    if (!doors.length || typeof Oldschool === 'undefined') { if (this.osDoorSvg) { this.osDoorSvg.remove(); this.osDoorSvg = null; this.osDoorEls = null; } return; }
    if (!OsLeaves.ready(() => this.renderOsDoors())) return; // (their pictures first)
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
    const sq = (m.grid && m.grid.size) || 1;
    if (!this.osDoorSvg) {
      this.osDoorSvg = mk('svg', { class: 'sv-osdoors' }); this.osDoorEls = new Map(); this.osDoorPl = new Map();
      const defs = mk('defs', {}); const f = mk('filter', { id: 'osdoor-sh', x: '-1', y: '-1', width: '3', height: '3', 'color-interpolation-filters': 'sRGB' });
      this.osDoorSh = mk('feDropShadow', { dx: '0', dy: '0', stdDeviation: '0', 'flood-color': '#000', 'flood-opacity': '0.5' });
      f.append(this.osDoorSh); defs.append(f); this.osDoorG = mk('g', {}); this.osDoorSvg.append(defs, this.osDoorG);
    }
    // over the picture and its sharp tiles, under the ink
    const before = this.osInkSvg && this.osInkSvg.parentNode === this.bgLayer ? this.osInkSvg : null;
    if (this.osDoorSvg.parentNode !== this.bgLayer || (before && this.osDoorSvg.nextSibling !== before)) this.bgLayer.insertBefore(this.osDoorSvg, before);
    this.osDoorG.setAttribute('transform', `scale(${this.ppi})`);
    // their shadows fall away from the map's sun
    const sun = ((os.sun ?? 135) * Math.PI) / 180;
    this.osDoorSh.setAttribute('dx', (-Math.cos(sun) * sq * 0.035).toFixed(4)); this.osDoorSh.setAttribute('dy', (Math.sin(sun) * sq * 0.035).toFixed(4));
    this.osDoorSh.setAttribute('stdDeviation', (sq * 0.025).toFixed(4));
    const open = new Map(m.walls.filter((w) => w.os && w.os[0] === 'd' && w.door).map((w) => [w.os.slice(1), !!w.open]));
    const seen = new Set();
    for (const d of doors) {
      seen.add(d.id);
      const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1); if (len < 1e-3) continue;
      // where the door is: on the wall's middle (as the picture, made for the same drawing)
      // (Speed 2, WB9: a new picture of the same floors and wall lines keeps every door's place. The key was the
      // picture's own name, so every edit of anything made both screens place every door again)
      if (this.osShapeFor !== (m.bg.os || '')) { this.osShapeFor = m.bg.os || ''; this.osShape = Oldschool.shapeSig ? Oldschool.shapeSig(os) : this.osShapeFor; }
      const pk = `${this.osShape}|${d.x1},${d.y1},${d.x2},${d.y2},${sq}`;
      let pl = this.osDoorPl.get(d.id);
      if (!pl || pl.key !== pk) { try { pl = { key: pk, ...Oldschool.doorPlace(os, d, sq) }; } catch { pl = { key: pk, off: 0, side: 0 }; } this.osDoorPl.set(d.id, pl); }
      const win = d.kind === 'window'; const leaf = d.leaf || (win ? 'clear' : 'wood');
      const geo = `${pk}|${pl.off}|${leaf}|${win}`;
      let e = this.osDoorEls.get(d.id);
      if (!e || e.geo !== geo) {
        if (e) e.w.remove();
        const ux = (d.x2 - d.x1) / len; const uy = (d.y2 - d.y1) / len; const ox = -uy * pl.off; const oy = ux * pl.off;
        const w = mk('g', { class: 'osdoor-w', filter: 'url(#osdoor-sh)' });
        // (into the room: away from the wall's outer side)
        const g = mk('g', { transform: `translate(${d.x1 + ox} ${d.y1 + oy}) rotate(${(Math.atan2(uy, ux) * 180) / Math.PI})${pl.side > 0 ? ' scale(1 -1)' : ''}`, class: 'osdoor' });
        const parts = OsLeaves.parts(leaf, win, len, sq);
        const els = parts.map((pt) => {
          const lg = mk('g', { transform: `rotate(0 ${pt.hinge[0]} 0)` });
          lg.append(mk('image', { href: pt.url, x: pt.x, y: -pt.h / 2, width: pt.w, height: pt.h, preserveAspectRatio: 'none' }));
          g.append(lg); return { g: lg, ...pt };
        });
        w.append(g); this.osDoorG.append(w);
        e = { w, g, parts: els, geo, angle: null };
        this.osDoorEls.set(d.id, e);
      }
      const want = !win && open.get(d.id) ? 80 : 0;
      if (e.angle === null) { e.angle = want; this.leafAt(e, want); }
      else if (e.target !== want && e.angle !== want) this.swingDoor(e, want);
      e.target = want;
    }
    for (const [id, e] of this.osDoorEls) if (!seen.has(id)) { e.w.remove(); this.osDoorEls.delete(id); }
  }
  // the leaves at an angle (0: shut, 80: open); the right one of a pair turns the other way; a portcullis is raised:
  // gone, not turned
  leafAt(e, a) {
    for (const p of e.parts) {
      if (p.lift) { p.g.setAttribute('transform', `rotate(0 ${p.hinge[0]} 0)`); p.g.style.opacity = String(1 - a / 80); continue; }
      p.g.setAttribute('transform', `rotate(${Math.round(a * p.turn * 100) / 100} ${p.hinge[0]} 0)`);
    }
  }
  swingDoor(e, want) {
    const from = e.angle; const t0 = performance.now(); const ms = 420; e.target = want;
    const step = (now) => {
      if (e.target !== want) return; // (turned again meanwhile)
      const u = Math.min(1, (now - t0) / ms); const k = u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
      e.angle = from + (want - from) * k;
      this.leafAt(e, e.angle);
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- (9 Dec 2026) the Ground: what lies under and around the map ----------
  // A Draw tile or a picture, repeated (one repeat w map units wide, one starting at x, y). It lies at the bottom of the
  // map picture's own layer (so the map's colours colour it too), over the table and one table more on every side: it
  // shows where a drawn map has no floor and past a picture's edge. With Drop on the map it is not shown flat: the
  // ground lies far below, and the engine draws it there (Living, dropPass)
  // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too") what the walls going down are made of: place 0
  // the Drop card's (10 Dec 2026: a drawing's floors had places of their own while Draw had an edge Drop). The GM's own
  // tiles are found in the library (asked again now and then while one is not there)
  // (10 Dec 2026) rise: painted Rises alone (place 0 a 20 ft cliff); both: Drop and Rises (place 0 the Drop card's). Then
  // the painted Rises'
  dropWalls(m, rise, both) {
    if (typeof Oldschool !== 'object' || !Oldschool.wallTex) return [];
    const d = (m.live && m.live.drop) || {};
    const list = [rise ? { face: 'cliff', mat: 'cliff', h: 4 } : { face: d.face || 'building', mat: d.mat || 'concrete_slabs' }, ...(rise || both ? this.riseSlots(m).looks : [])];
    rise = rise || both;
    const g = (m.grid && m.grid.size) || 1;
    const out = list.map((s) => {
      const o = { face: s.face, style: dropStyle(s.mat), h: s.h || 0 };
      if (s.face === 'slope') return o; // (10 Dec 2026: a painted Rise's slope: the map's own ground goes on down its bank)
      const t = Oldschool.wallTex(s.mat, this.tileLib); return t ? { ...t, ...o, ...(t.fronts ? { style: 'fronts' } : {}) } : o; // (11 Dec 2026: a set of fronts is a style of its own)
    });
    const lost = list.some((s, i) => String(s.mat).startsWith('own:') && !out[i].url);
    if (lost && !this.tileLibAsk && Date.now() - (this.tileLibAt || 0) > 10000 && window.ts && window.ts.library) {
      this.tileLibAsk = true; this.tileLibAt = Date.now();
      window.ts.library('list').then((l) => { this.tileLib = (l || []).filter((x) => x.cat === 'tiles'); }).catch(() => {}).finally(() => { this.tileLibAsk = false; });
    }
    return out;
  }
  // (10 Dec 2026) Rise: painted Rises (the Rise tile), ground that stands up. anyRise: with a Drop on the map or not;
  // hasRise: rises alone; bothDrop (10 Dec 2026, Glinn: "I cannot use rise and drop together"): Drop and rises, the pits
  // drawn first and the rises over them (living.js dropPass)
  anyRise(m) { return !!(m && this.livingOn() && this.riseAreas(m).length); }
  hasRise(m) { return this.anyRise(m) && !this.hasDrop(m); }
  bothDrop(m) { return this.anyRise(m) && this.hasDrop(m); }
  // (10 Dec 2026, Glinn: the Rise tile, Effects → Nature) a painted Rise: each area its own height, walls and Made of, as
  // a drawn floor's. riseSlots: each different look a place after the drawing's own (at most 8 in all), and which
  // place each area takes
  riseAreas(m) { return ((!this.flatCliffs && m && m.fx) || []).filter((f) => f.kind === 'region' && f.preset === 'rise' && f.strokes && f.strokes.length && this.shown(f)); }
  riseSlots(m) {
    const first = 1;
    const looks = []; const keys = []; const of = new Map();
    for (const f of this.riseAreas(m)) {
      const L = riseLook(f); const key = `${L.face}|${L.face === 'slope' ? '' : L.mat}|${L.h}`;
      let i = keys.indexOf(key);
      if (i < 0) { if (first + looks.length >= 8) i = looks.length - 1; else { i = looks.length; keys.push(key); looks.push(L); } }
      of.set(f.id, Math.max(0, first + i));
    }
    return { looks, of, first };
  }
  hasDrop(m) {
    if (!m || this.flatCliffs || !this.livingOn()) return false;
    return (m.fx || []).some((f) => f.kind === 'region' && LIVE_FX[f.preset] === 'drop' && f.strokes && f.strokes.length && this.shown(f));
  }
  // (11 Dec 2026, Glinn: "We don't need the ground option here anymore ... You can leave it for the oldschool tool") a
  // drawn map's Ground; a picture map has none (one set before is kept with it, not drawn)
  groundOf(m) { return m && m.os && m.ground ? m.ground : null; }
  renderGround() {
    const m = this.map; const gd = this.groundOf(m);
    const show = !!(gd && gd.url && !gd.missing && gd.w > 0 && !this.hasDrop(m));
    let e = this.groundEl;
    if (gd && gd.kind === 'scene') { if (e) e.hidden = true; if (!this.lcv || this.hasDrop(m)) this.stats.ground = null; return; } // (9 Dec 2026: a scene: the engine draws it, drawLiving)
    if (!show) { if (e) e.hidden = true; this.stats.ground = null; return; }
    if (!e) { e = this.groundEl = document.createElement('div'); e.className = 'sv-ground'; }
    if (this.bgLayer.firstChild !== e) this.bgLayer.insertBefore(e, this.bgLayer.firstChild);
    e.hidden = false;
    if (!this.groundPic || this.groundPic.url !== gd.url) {
      const gp = this.groundPic = { url: gd.url, nw: 0, nh: 0 }; const img = new Image();
      img.onload = () => { if (this.groundPic !== gp) return; gp.nw = img.naturalWidth; gp.nh = img.naturalHeight; this.renderGround(); this.emit('render'); };
      img.onerror = () => { if (this.groundPic === gp) { this.broken.add('ground'); this.emit('broken'); } };
      img.src = gd.url; this.broken.delete('ground');
      e.style.backgroundImage = `url("${String(gd.url).replace(/"/g, '%22')}")`;
    }
    const gp = this.groundPic; const ppi = this.ppi; const tr = this.tableRectInMap();
    const route = this.trv;
    if (route) {
      if (!this.gOn) { tr.x += route.s[0]; tr.y += route.s[1]; }
      this.routeGround = { x: route.s[0], y: route.s[1], kx: route.kL[0], ky: route.kL[1], w: tr.w, h: tr.h };
    }
    const X = tr.x - tr.w; const Y = tr.y - tr.h; const W = tr.w * 3; const H = tr.h * 3;
    const w = gd.w; const h = gp.nw ? (gd.w * gp.nh) / gp.nw : gd.w;
    e.style.backgroundRepeat = gd.once ? 'no-repeat' : ''; // (1 Jan 2027) a map's old picture, drawn over: once, where it lay
    if (gd.once) {
      e.style.transform = `translate(${(gd.x + (route?.kL[0] || 0)) * ppi}px, ${(gd.y + (route?.kL[1] || 0)) * ppi}px)`; e.style.width = `${w * ppi}px`; e.style.height = `${h * ppi}px`;
      e.style.backgroundSize = '100% 100%'; e.style.backgroundPosition = '0 0'; e.style.visibility = gp.nw ? '' : 'hidden'; this.stats.ground = { kind: gd.kind, w, h, once: true, shown: !!gp.nw };
      return;
    }
    const md = (a, b) => ((a % b) + b) % b;
    e.style.transform = `translate(${X * ppi}px, ${Y * ppi}px)`;
    e.style.width = `${W * ppi}px`; e.style.height = `${H * ppi}px`;
    e.style.backgroundSize = `${w * ppi}px ${h * ppi}px`;
    e.style.backgroundPosition = `${md(gd.x + (route?.kL[0] || 0) - X, w) * ppi}px ${md(gd.y + (route?.kL[1] || 0) - Y, h) * ppi}px`;
    e.style.visibility = gp.nw ? '' : 'hidden';
    this.stats.ground = { kind: gd.kind, w, h, shown: !!gp.nw };
  }

  // Placement in map inches. scale = map inches per source pixel.
  bgPlacement() {
    const bg = this.map && this.map.bg;
    const n = this.bgNode;
    if (!bg || !n || !n.nw) return null;
    if (bg.scale == null && bg.span) {
      // placed by its width (maps with walls from a file): the same on every screen, whatever the pixel size
      const sc = bg.span / n.nw;
      return { x: bg.x || 0, y: bg.y || 0, scale: sc, w: bg.span, h: n.nh * sc, nw: n.nw, nh: n.nh, fit: false };
    }
    if (bg.scale == null) {
      // not placed yet: fit the table as it is now
      const r = this.tableRectInMap();
      const s = Math.min(r.w / n.nw, r.h / n.nh);
      return { x: r.x + (r.w - n.nw * s) / 2, y: r.y + (r.h - n.nh * s) / 2, scale: s, w: n.nw * s, h: n.nh * s, nw: n.nw, nh: n.nh, fit: true };
    }
    return { x: bg.x, y: bg.y, scale: bg.scale, w: n.nw * bg.scale, h: n.nh * bg.scale, nw: n.nw, nh: n.nh, fit: false };
  }
  // the picture's turn (degrees) and the box it takes up turned: for Fit to table, overlays that cover the map
  bgTurn() { return (this.map && this.map.bg && this.map.bg.rotation) || 0; }
  bgBox() {
    const p = this.bgPlacement();
    if (!p) return null;
    const a = (this.bgTurn() * Math.PI) / 180;
    if (!a) return { x: p.x, y: p.y, w: p.w, h: p.h, cx: p.x + p.w / 2, cy: p.y + p.h / 2 };
    const c = Math.abs(Math.cos(a)); const sn = Math.abs(Math.sin(a));
    const w = p.w * c + p.h * sn; const h = p.w * sn + p.h * c;
    const cx = p.x + p.w / 2; const cy = p.y + p.h / 2;
    return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
  }
  layoutBg() {
    const p = this.bgPlacement();
    if (!p) return;
    const e = this.bgNode.el;
    const ppi = this.ppi;
    e.style.width = `${p.nw}px`;
    e.style.height = `${p.nh}px`;
    const turn = this.bgTurn();
    // turned around its own centre (any angle: the graphics card draws it)
    e.style.transform = turn ? `translate(${p.x * ppi}px, ${p.y * ppi}px) translate(${(p.w * ppi) / 2}px, ${(p.h * ppi) / 2}px) rotate(${turn}deg) translate(${(-p.w * ppi) / 2}px, ${(-p.h * ppi) / 2}px) scale(${p.scale * ppi})`
      : `translate(${p.x * ppi}px, ${p.y * ppi}px) scale(${p.scale * ppi})`;
    // The GM window fixes a fitted placement once, so later moves keep the map where it is.
    if (p.fit && this.gm && this.pinned !== this.map.id) {
      this.pinned = this.map.id;
      this.emit('pin', { mapId: this.map.id, path: this.map.bg.path, x: p.x, y: p.y, scale: p.scale, nw: p.nw, nh: p.nh }); // (audit 25 Dec 2026: of which map and picture: another one may be there by the time main reads it)
    } else if (!p.fit && this.gm && this.map.bg && !this.map.bg.nw && this.pinned !== `${this.map.id}|size`) {
      // older maps: tell main the picture's size once, so walls from a file can be placed on it
      this.pinned = `${this.map.id}|size`;
      this.emit('pin', { mapId: this.map.id, path: this.map.bg.path, nw: p.nw, nh: p.nh });
    }
    if (this.trv || (this.map && this.map.travel && this.map.travel.on)) { this.trvSig = ''; this.travelTick(); } // (travel maps: the picture's copies, and its length)
    this.picSync();
  }

  // ---------- Beta 3.23: an Oldschool map inks onto the table (TV) ----------
  // What the GM draws reaches the TV as a drawing first: a pen traces its outline (a corridor, a wall line is painted
  // along), then its tile fills in. When the new picture is there and the pen has finished, the ink fades and the
  // picture shows it. Under the fog like the picture. The GM screen has its own preview (oldschool-tool.js).
  // the map's picture is on the screen now: what it shows needs no ink any more
  osInkPictured() {
    if (this.gm) return;
    this.osInkLoaded = true;
    this.osInkSync();
  }
  osInkClear() {
    if (this.osInkSvg) this.osInkSvg.remove();
    this.osInkSvg = null; this.osInk = new Map(); this.osInkShown = null; this.osInkMap = null;
  }
  osInkSync() {
    if (this.gm) return;
    const m = this.map; const os = m && m.os;
    if (!os || typeof Oldschool !== 'object') { if (this.osInkSvg) this.osInkClear(); return; }
    // Speed 9 (WI4): the state says which things the map's picture does not show yet (bg.osNew, from main), not which
    // it shows (that list was cut at 5000). Counted as drawn, and so not inked: without a picture, nothing; at the
    // first sight of a map and when its picture has come onto the screen, all but those; while that picture is on the
    // screen, the same with every state. While a new picture is still loading the old count stays, as the old
    // picture does. A picture from before 3.23 says nothing (no osNew): all of it, at first sight and when it comes.
    const first = this.osInkMap !== m.id;
    if (first) { this.osInkClear(); this.osInkMap = m.id; }
    const loaded = !!this.osInkLoaded; this.osInkLoaded = false;
    const told = !!(m.bg && Array.isArray(m.bg.osNew));
    const onScreen = !!(m.bg && this.bgNode && this.bgNode.nw && this.bgNode.url === m.bg.url);
    if (!m.bg) this.osInkShown = new Set();
    else if (first || loaded || !this.osInkShown || (told && onScreen)) {
      const fresh = new Set(told ? m.bg.osNew : []);
      this.osInkShown = new Set(); for (const x of os.items) if (!fresh.has(x.id)) this.osInkShown.add(x.id); for (const x of os.doors) if (!fresh.has(x.id)) this.osInkShown.add(x.id);
    }
    if (!this.osInk) this.osInk = new Map();
    const NS = 'http://www.w3.org/2000/svg';
    if (!this.osInkSvg) {
      this.osInkSvg = document.createElementNS(NS, 'svg'); this.osInkSvg.setAttribute('class', 'sv-osink');
      this.osInkDefs = document.createElementNS(NS, 'defs'); this.osInkG = document.createElementNS(NS, 'g');
      this.osInkSvg.append(this.osInkDefs, this.osInkG);
    }
    if (this.osInkSvg.parentNode !== this.bgLayer) this.bgLayer.appendChild(this.osInkSvg);
    this.osInkG.setAttribute('transform', `scale(${this.ppi})`);
    // (a secret door never shows on the table)
    const all = [...os.items, ...os.doors.filter((d) => d.door !== 2).map((d) => ({ ...d, kind: 'door', win: d.kind === 'window' }))];
    const ids = new Set(all.map((x) => x.id));
    for (const [id, e] of this.osInk) if (!ids.has(id)) { e.el.remove(); this.osInk.delete(id); } // (taken back)
    const now = performance.now();
    for (const it of all) {
      if (this.osInkShown.has(it.id) || this.osInk.has(it.id)) continue;
      const el = this.osInkEl(it); if (!el) continue;
      this.osInkG.append(el); this.osInk.set(it.id, { el, t0: now });
    }
    for (const [id, e] of this.osInk) {
      if (!this.osInkShown.has(id) || e.out) continue;
      e.out = true;
      setTimeout(() => { e.el.classList.add('ink-out'); setTimeout(() => { e.el.remove(); if (this.osInk && this.osInk.get(id) === e) this.osInk.delete(id); }, 340); }, Math.max(0, 1150 - (now - e.t0)));
    }
  }
  osInkEl(it) {
    if (it.kind === 'live' || (it.kind === 'cut' && !this.map.bg)) return null; // (Beta 3.43: an effect is not inked: it simply starts to move)
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) if (v != null) e.setAttribute(k, v); return e; };
    const g0 = this.map.grid || {}; const sq = g0.size || 1;
    const pen = { class: 'ink-pen', pathLength: 1, 'stroke-width': sq * 0.06 };
    const shape = (cls, extra) => {
      const P = it.pts || [];
      if (it.kind === 'pillar') { const [[x, y]] = P; return it.round ? mk('circle', { cx: x, cy: y, r: it.r, ...cls, ...extra }) : mk('rect', { x: x - it.r, y: y - it.r, width: it.r * 2, height: it.r * 2, ...cls, ...extra }); }
      if (it.shape === 'rect' || it.kind === 'stairs') { const [[ax, ay], [bx, by]] = P; return mk('rect', { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay), ...cls, ...extra }); }
      if (it.shape === 'round') { const [[ax, ay], [bx, by]] = P; return mk('ellipse', { cx: (ax + bx) / 2, cy: (ay + by) / 2, rx: Math.abs(bx - ax) / 2, ry: Math.abs(by - ay) / 2, ...cls, ...extra }); }
      if (it.shape === 'poly') return mk('polygon', { points: P.map((q) => q.join(',')).join(' '), ...cls, ...extra });
      return null;
    };
    const fillOf = () => {
      if (it.kind === 'cut') return '#000';
      if (it.kind === 'ground') return { water: '#2c6f7c', lava: '#c4501c', acid: '#6aa82a', darkness: '#050308', swamp: '#46522a' }[it.preset] || '#2c6f7c'; // (Beta 3.25)
      if (it.kind !== 'area' && it.kind !== 'paint') return '#8c877f';
      const t = Oldschool.tileInfo(it.tile, []);
      if (!t || !t.url) return '#7d7466';
      const at = Oldschool.svgPattern(t, this.map, sq); const tq = Number((/rotate\((\d+)/.exec(at.patternTransform || '') || [])[1]) || 0; // (turned with a turned drawing, and on hex columns)
      const id = `ink-${t.id || 'x'}-${String(t.squares)}${tq ? `-q${tq}` : ''}`;
      if (!this.osInkDefs.querySelector(`#${id}`)) {
        const p = mk('pattern', { id, patternUnits: 'userSpaceOnUse', ...at }); // (Beta 3.24: its joints on the grid)
        p.append(mk('image', { href: t.url, x: 0, y: 0, width: at.width, height: at.height, preserveAspectRatio: 'none' }));
        this.osInkDefs.append(p);
      }
      return `url(#${id})`;
    };
    const g = mk('g', { class: 'ink-item' });
    if (it.kind === 'door') {
      g.append(mk('line', { x1: it.x1, y1: it.y1, x2: it.x2, y2: it.y2, class: 'ink-paint', pathLength: 1, stroke: it.win ? '#a8d4ee' : '#b98a55', 'stroke-width': sq * (it.win ? 0.16 : 0.28) }));
      return g;
    }
    // painted along: corridors, brush strokes, wall lines
    if (it.shape === 'path' || it.shape === 'brush' || it.kind === 'line') {
      const P = it.pts.length === 1 ? [...it.pts, [it.pts[0][0] + 0.001, it.pts[0][1]]] : it.pts;
      const w = it.kind === 'line' ? it.w : it.r * 2;
      g.append(mk('polyline', { points: P.map((q) => q.join(',')).join(' '), class: 'ink-paint', pathLength: 1, fill: 'none', stroke: fillOf(), 'stroke-width': w, 'stroke-linecap': it.shape === 'brush' ? 'round' : 'square', 'stroke-linejoin': it.shape === 'brush' ? 'round' : 'miter' }));
      return g;
    }
    // traced, then filled
    const f = shape({ class: 'ink-fill' }, { fill: fillOf() }); const o = shape(pen, { fill: 'none' });
    if (!f || !o) return null;
    g.append(f, o);
    return g;
  }

  // ---------- grid ----------
  setGridPreview(g) { this.gridPreview = g; this.renderGrid(true); }
  renderGrid(force) {
    if (!this.map) return;
    const g = this.gridPreview || this.map.grid;
    // over everything, or under the assets (trees and furniture cover the lines)
    const under = !!this.map.grid.under;
    if (under !== this.gridUnder) {
      this.gridUnder = under;
      this.world.insertBefore(this.cv.grid.el, under ? this.mapA2 : this.mapA3);
    }
    const v = this.v;
    const G = this.map.grid; const by = this.gridBy(G);
    const sig = JSON.stringify([g, v, this.W, this.H, this.ppi, this.rectSig, by ? by.key : 0]);
    if (!force && sig === this.gridSig) return;
    this.gridSig = sig;
    const c = this.cv.grid;
    const ctx = c.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.el.width, c.el.height);
    const pre = !!this.gridPreview;
    // (11 Dec 2026) Auto: the lines take the opposite of what lies under them, light on dark ground, dark on light
    const blend = !pre && g.color === 'auto' ? 'difference' : '';
    if (c.el.style.mixBlendMode !== blend) c.el.style.mixBlendMode = blend;
    c.empty = true; layerSeen(c); // (no lines: out of the picture)
    if (!g.show && !pre) return;
    if (g.size * v.zoom * this.ppi < 4) return;
    if (this.wideOn && g.size * v.zoom * this.ppi * this.cam.s < 5) return; // (wide and far out: the lines would be a grey film)
    c.empty = false; layerSeen(c);
    this.mapXform(ctx, c.res);
    const r = this.wideOn ? this.layerRectInMap() : this.tableRectInMap();
    const px = 1 / (this.ppi * v.zoom); // (one pixel of the table, in map units)
    drawGridLook(ctx, g, r, {
      look: pre ? 'lines' : g.look || 'lines', color: pre ? '#e3963e' : g.color === 'auto' ? '#ffffff' : g.color,
      alpha: pre ? Math.max(0.75, g.opacity) : g.opacity, width: Math.max(0.5, g.width || 1) * (pre ? 2 : 1), px, dev: this.ppi * v.zoom * c.res,
    });
    ctx.globalAlpha = 1;
    if (pre) return;
    // (11 Dec 2026) where it shows: painted on and off, and not on what hides it by itself. The GM's screen shows it
    // as the TV does (Glinn: "Still having lines when you erase it is confusing while working")
    const mask = this.gridMask(G, by, c);
    if (!mask) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  // (self-test, 11 Dec 2026) the strongest grid line within a part of a square round a map point: 0 (none) … 255
  gridAlphaAt(x, y, part = 0.6) {
    const c = this.cv.grid; const v = this.v; const res = c.res || 1; const R = this.R || { x: 0, y: 0 };
    const k = this.ppi * v.zoom * res; const X = (v.x * this.ppi - R.x) * res + x * k; const Y = (v.y * this.ppi - R.y) * res + y * k;
    const r = Math.max(2, Math.round(part * ((this.map && this.map.grid.size) || 1) * k));
    const d = c.ctx.getImageData(Math.round(X - r), Math.round(Y - r), 2 * r, 2 * r).data;
    let m = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > m) m = d[i];
    return m;
  }
  gridScratch(name, w, h) {
    const S = this.gridScr || (this.gridScr = {});
    let e = S[name]; if (!e) { const c = document.createElement('canvas'); e = S[name] = { c, ctx: c.getContext('2d') }; }
    if (e.c.width !== w || e.c.height !== h) { e.c.width = w; e.c.height = h; } else { e.ctx.setTransform(1, 0, 0, 1, 0, 0); e.ctx.clearRect(0, 0, w, h); }
    e.ctx.filter = 'none'; e.ctx.globalCompositeOperation = 'source-over'; e.ctx.globalAlpha = 1;
    return e;
  }
  // (11 Dec 2026) By itself: what the grid is not drawn on: the trees among the assets (a round as wide as the tree),
  // painted Roofs, Drop's pits. key: what it is made of (renderGrid draws again when it changes)
  gridBy(G) {
    const B = G.by; const m = this.map;
    if (!B || !m) return null;
    const trees = B.trees ? m.layers.filter((l) => l.role === 'asset' && !l.hidden && Number.isFinite(l.x) && (l.tree || /tree|oak|pine|willow|birch|palm|canopy/i.test(`${l.name || ''} ${l.label || ''} ${l.url || ''}`))) : [];
    const roofs = B.roofs ? m.fx.filter((f) => f.kind === 'region' && f.preset === 'roof' && this.shown(f) && f.strokes && f.strokes.length) : [];
    const pits = B.pits ? m.fx.filter((f) => f.kind === 'region' && LIVE_FX[f.preset] === 'drop' && this.shown(f) && f.strokes && f.strokes.length) : [];
    if (!trees.length && !roofs.length && !pits.length) return null;
    const r3 = (x) => Math.round(x * 1000) / 1000;
    const key = [trees.map((l) => [r3(l.x), r3(l.y), r3(l.w || 1)].join(',')).join(';'), [...roofs, ...pits].map((f) => `${f.id}:${FX.strokeSig(f)}`).join(';')].join('|');
    return { trees, areas: [...roofs, ...pits], key };
  }
  // the mask of where the grid shows, in the grid layer's pixels (null: everywhere). The strokes before the last are
  // kept as a picture while the last one grows under the brush
  gridMask(G, by, c) {
    const P = G.paint && Array.isArray(G.paint.ops) ? G.paint : null;
    if (!by && !(P && (P.base === 'none' || P.ops.length))) return null;
    const W = c.el.width; const H = c.el.height; const v = this.v;
    const k = this.ppi * v.zoom * c.res; const cell = G.size || 1;
    const ops = P ? P.ops : [];
    const view = `${W}x${H}|${JSON.stringify(v)}|${this.rectSig}|${c.res}`;
    const baseKey = `${view}|${P ? P.base : 'all'}|${JSON.stringify(ops.slice(0, -1))}`;
    const M = this.gridScratch('mask', W, H); const m = M.ctx;
    const C = this.gridMaskBase;
    if (C && C.key === baseKey) m.drawImage(C.c, 0, 0);
    else {
      if (!P || P.base !== 'none') { m.fillStyle = '#fff'; m.fillRect(0, 0, W, H); }
      this.mapXform(m, c.res);
      for (const op of ops.slice(0, -1)) gridOp(m, op, k, cell);
      const keep = this.gridScratch('maskBase', W, H); keep.ctx.drawImage(M.c, 0, 0);
      this.gridMaskBase = { key: baseKey, c: keep.c };
    }
    this.mapXform(m, c.res);
    if (ops.length) gridOp(m, ops[ops.length - 1], k, cell);
    if (by) {
      m.globalCompositeOperation = 'destination-out'; m.fillStyle = '#000'; m.strokeStyle = '#000'; m.lineCap = 'round'; m.lineJoin = 'round';
      m.filter = `blur(${Math.max(0.5, cell * 0.12 * k)}px)`;
      for (const l of by.trees) { m.beginPath(); m.arc(l.x, l.y, (l.w || cell) * 0.46, 0, Math.PI * 2); m.fill(); }
      for (const f of by.areas) FX.drawStrokes(m, f.strokes || []);
      m.filter = 'none'; m.globalCompositeOperation = 'source-over';
    }
    m.setTransform(1, 0, 0, 1, 0, 0);
    return M.c;
  }

  // ---------- layers: tokens and overlays in map space, sounds ----------
  // Beta 3.54: the holders of the app's lights (a wall torch, a lamp post …) are drawn like assets, from the light
  // itself (fx.holder): there is no picture of their own to move, hide or remove apart from the light
  holderLayers() {
    const out = [];
    if (typeof LIGHT_DATA !== 'object') return out;
    const g = this.map.grid.size || 1;
    for (const f of this.map.fx) {
      if (!f.holder) continue;
      const d = LIGHT_DATA.lights.find((x) => x.id === f.holder);
      if (d && !d.file) continue; // (5 Dec 2026: a holder whose picture is still to come: only its light shows)
      if (!d) continue;
      out.push({ id: `h-${f.id}`, role: 'asset', kind: 'image', url: new URL(`lights/${d.file}`, document.baseURI).href, x: f.x, y: f.y, w: d.w * g * (f.hs || 1), rotation: f.rotation || 0, hidden: !!f.hidden, opacity: 1, holder: f.id });
    }
    return out;
  }
  layerOf(id) { return this.map ? this.map.layers.find((x) => x.id === id) || (this.holders || []).find((x) => x.id === id) || null : null; }
  renderLayers() {
    this.markUnseen(); // (before the first picture: a token out of sight never flashes up)
    const seen = new Set(); const moved = this.shareChange();
    if (this.trv) { for (const n of this.nodes.values()) this.travelGhosts(n, []); this.trvSig = ''; } // (travel maps: its copies are made afresh from it as it now is)
    const hs = this.holderLayers(); this.holders = hs;
    const all = hs.length ? [...this.map.layers, ...hs] : this.map.layers;
    for (const l of all) {
      seen.add(l.id);
      let n = this.nodes.get(l.id);
      const parent = l.role === 'overlay' ? (l.anchor === 'table' ? this.tableOv : this.overlaysEl) : l.role === 'asset' ? this.assetParent(l) : null; // (Prototype 18: in front of the effects; 23: above the tokens)
      if (n && n.url !== l.url) this.broken.delete(l.id); // (audit 25 Dec 2026: another file now: after Locate the list went on saying "missing")
      if (n && l.role === 'token' && n.role === 'token' && n.url !== l.url && !!n.fightLook !== !!l.fightLook && n.media && n.box) this.flipTok(n, l); // (11 Dec 2026; YD35: a video token flips too)
      if (n && (n.url !== l.url || n.role !== l.role || (parent && n.el.parentNode !== parent) || (l.role === 'asset' && !!n.tree !== this.liveTree(l)))) { this.dropNode(n); this.nodes.delete(l.id); n = null; }
      if (!n) n = this.createNode(l);
      if (n) this.updateNode(l, n);
    }
    for (const [id, n] of this.nodes) {
      if (!seen.has(id)) { if (n.role === 'token' && !this.gm && !this.noTokFade && n.el.style.display !== 'none') this.tokFadeOut(n); else this.dropNode(n); this.nodes.delete(id); this.broken.delete(id); } // (YD17: a token taken off fades on the TV)
    }
    this.shareGlide(moved);
    // Prototype 3: put them in layer order only where the order is off. (Re-attaching every element on every state
    // cancelled CSS transitions (a phone step never slid), restarted the turn glow, and cost a DOM move per layer.)
    const want = new Map(); // parent → its elements in layer order
    for (const l of all) {
      const n = this.nodes.get(l.id);
      const par = n && n.el.parentNode;
      if (!par) continue;
      if (!want.has(par)) want.set(par, []);
      want.get(par).push(n.el);
    }
    for (const [par, els] of want) {
      const mine = new Set(els);
      let i = 0; let same = true;
      for (let c = par.firstChild; c; c = c.nextSibling) { if (!mine.has(c)) continue; if (c !== els[i]) { same = false; break; } i++; }
      if (same && i === els.length) continue;
      for (const el of els) par.appendChild(el);
    }
    this.canopiesSoon();
    const trees = this.map.layers.reduce((k, l) => k + (this.liveTree(l) ? 1 : 0), 0);
    if (trees !== this.treeN) { this.treeN = trees; this.updateAnimation(); }
    if (trees || Object.keys(this.tcv).length) this.redrawSoon();
  }
  assetParent(l) { return l.goes ? (l.tlayer === 'over' ? this.assetsTrEl : this.assetsTwEl) : l.over ? this.assetsOverEl : l.front ? this.assetsFrontEl : this.assetsEl; } // (17 Dec 2026: a travel asset is always under the tokens)
  // Prototype 23: an asset above the tokens opens where a token stands under it (a soft round window). Second Builder:
  // on your screen too (it used to be half see-through there instead); there tokens hidden from the table open it as well
  canopiesSoon() { if (this.canopyRaf) return; this.canopyRaf = requestAnimationFrame(() => { this.canopyRaf = 0; this.canopies(); }); }
  canopies() {
    if (!this.map) return;
    const over = this.map.layers.filter((l) => l.role === 'asset' && l.over);
    if (!over.length) return;
    const ppi = this.ppi; const g = this.map.grid.size || 1;
    const toks = this.map.layers.filter((l) => l.role === 'token' && !this.gone(l)).map((l) => ({ x: l.x * ppi, y: l.y * ppi, r: this.spanOf(l) * ppi * 0.78 }));
    for (const a of over) {
      const n = this.nodes.get(a.id);
      if (!n || !n.el || n.tree) continue; // (a living tree: its canvas opens, see drawTrees)
      const x0 = parseFloat(n.el.style.left) || 0; const y0 = parseFloat(n.el.style.top) || 0;
      const w = parseFloat(n.el.style.width) || 0; const hgt = parseFloat(n.el.style.height) || 0;
      // Beta 3.10: the asset as it lies. Its box stands upright round its middle while its picture is turned inside
      // it, and a mask the size of that box cut a turned asset down to it as soon as a token stood under it (a long
      // bridge turned a quarter lost both ends). The tokens are looked for under the turned picture, and the mask is
      // a square big enough for any turn, with the windows placed in it.
      const cx = x0 + w / 2; const cy = y0 + hgt / 2;
      const th = ((a.rotation || 0) * Math.PI) / 180; const co = Math.cos(th); const si = Math.sin(th);
      const holes = toks.filter((t) => { const dx = t.x - cx; const dy = t.y - cy; return Math.abs(dx * co + dy * si) < w / 2 + t.r && Math.abs(-dx * si + dy * co) < hgt / 2 + t.r; });
      const D = Math.ceil(Math.hypot(w, hgt) * 1.3); // (with room for its shadow)
      const ox = cx - D / 2; const oy = cy - D / 2;
      const mask = holes.length ? holes.map((t) => `radial-gradient(circle ${Math.round(t.r)}px at ${Math.round(t.x - ox)}px ${Math.round(t.y - oy)}px, rgba(0,0,0,0.18) 0, rgba(0,0,0,0.18) 58%, #000 100%)`).join(', ') : '';
      const key = mask ? `${mask}|${D}|${Math.round(w)}x${Math.round(hgt)}` : '';
      if (n.el.dataset.mask === key) continue;
      n.el.dataset.mask = key;
      n.el.style.maskImage = mask || '';
      n.el.style.maskComposite = holes.length > 1 ? 'intersect' : '';
      Object.assign(n.el.style, mask ? { maskSize: `${D}px ${D}px`, maskPosition: `${round3((w - D) / 2)}px ${round3((hgt - D) / 2)}px`, maskClip: 'no-clip', maskOrigin: 'border-box' } : { maskSize: '', maskPosition: '', maskClip: '', maskOrigin: '' });
    }
  }

  createNode(l) {
    let n;
    const fail = () => { this.broken.add(l.id); this.emit('broken'); };
    if (l.role === 'audio') {
      // a map's sounds are played by the sound window (sound-engine.js), not here
      n = { el: document.createComment('sound'), url: l.url, role: l.role };
    } else if (l.role === 'overlay') {
      const m = makeMedia(l.kind, l.url, l.kind === 'video' ? this.videoOn() : this.playing);
      m.classList.add('sv-overlay');
      m.addEventListener('error', fail);
      n = { el: m, media: m, url: l.url, role: l.role, nw: 0, nh: 0 };
      m.addEventListener(l.kind === 'video' ? 'loadedmetadata' : 'load', () => {
        n.nw = m.videoWidth || m.naturalWidth;
        n.nh = m.videoHeight || m.naturalHeight;
        const cur = this.map && this.map.layers.find((x) => x.id === l.id);
        if (cur) this.updateNode(cur, n);
      });
      (l.anchor === 'table' ? this.tableOv : this.overlaysEl).appendChild(m);
    } else if (l.role === 'asset') {
      const wrap = div(l.holder ? 'sv-asset sv-holder' : 'sv-asset');
      wrap.dataset.id = l.id;
      // (4.8: "Play as video (sharp)": an asset the GM wants at the video's own sharpness is never baked)
      n = { id: l.id, el: wrap, media: null, url: l.url, role: l.role, nw: 0, nh: 0, path: l.path || null, anim: l.kind === 'video' && !!l.path && !l.asVideo, vid: l.kind === 'video' && !!l.path };
      this.assetParent(l).appendChild(wrap);
      // Beta 3.20: a living tree is drawn on its level's canvas (drawTrees); here only its box, to click and to frame
      const tb = this.liveTree(l) ? Trees.boxOf(l.tree) : null;
      // 2.3: an animated asset already baked is drawn from its frame sheet (no video at all); one not baked yet
      // plays as a video until its sheet comes
      const ready = n.anim && typeof AnimCache === 'object' && !AnimCache.videosOnly ? AnimCache.peek(n.path) : null;
      if (tb) { n.tree = true; n.nw = tb.w; n.nh = tb.h; n.box = div('sv-treebox'); wrap.classList.add('is-tree'); wrap.append(n.box); }
      else if (ready && ready.ready) this.useSheet(n, ready, l);
      else if (n.anim && typeof AnimCache === 'object' && !AnimCache.videosOnly) {
        n.wait = setTimeout(() => { n.wait = 0; if (!n.sheet && !n.media && !n.dead) this.assetMedia(n, l); }, 1500);
      } else this.assetMedia(n, l);
      if (n.anim) { if (this.io) this.io.observe(wrap); this.wantSheet(n, l); }
    } else {
      // 4.10: the token takes its squares (wrap: what is clicked, where the selection ring goes); its picture, with
      // its number and name tag, is drawn bigger or smaller around that (Options → Tokens)
      const wrap = div('sv-token');
      wrap.dataset.id = l.id;
      const box = div('sv-token-pic');
      const m = makeMedia(l.kind, l.url, l.kind === 'video' ? this.videoOn() : this.playing);
      m.addEventListener('error', fail);
      const badge = document.createElement('b');
      badge.className = 'sv-token-n';
      const tag = svgEl('svg', { class: 'sv-token-tag', overflow: 'visible' }); // (Prototype 15: the name along the rim)
      box.append(m, badge);
      wrap.append(box);
      this.tokensEl.appendChild(wrap);
      const tagBox = div('sv-tagbox'); // (Prototype 14: in the tag layer, over the token's picture)
      tagBox.dataset.id = l.id;
      // D3: the token's conditions as small animations (drawConds). (17 Dec 2026, Glinn: they shone in the dark) on the
      // token itself, under the light as its picture; only the name stays above the darkness, in the tag box
      const conds = div('sv-conds');
      wrap.append(conds);
      tagBox.append(tag);
      this.tagsEl.appendChild(tagBox);
      n = { el: wrap, box, media: m, url: l.url, role: l.role, badge, tag, tagBox, conds, fightLook: !!l.fightLook };
      // 4.10: (GM) how far the picture's visible part reaches, so the selection ring goes round the creature, not its margin
      if (m.tagName === 'IMG') { // (Prototype 15: on the TV too: the name follows the picture's rim)
        const nn = n;
        m.addEventListener('load', () => { nn.art = artReach(m); const cur = this.map && this.map.layers.find((x) => x.id === l.id); if (cur && this.nodes.get(l.id) === nn) { this.updateNode(cur, nn); this.auraSoon(l.id); } });
      }
    }
    this.nodes.set(l.id, n);
    return n;
  }

  // (11 Dec 2026, Glinn: a player token's fight picture, from Start fight to its end, main.js tokLooks) the token turns
  // over like a coin: it narrows to a line, the other picture comes, it widens again with a short glint. The node stays
  // (its ring, name tag, conditions and place are the same token's)
  flipTok(n, l) {
    n.url = l.url; n.fightLook = !!l.fightLook;
    const box = n.box;
    if (n.flip) { n.flip.cancel(); n.flip = null; }
    // (YD35) the other picture at half-way: the same element when both are pictures or both videos, else a new one in its place
    let swap = () => {
      const m = n.media; const vid = l.kind === 'video';
      if (m && (m.tagName === 'VIDEO') === vid) { if (m.getAttribute('src') !== l.url) m.src = l.url; return; }
      const nm = makeMedia(l.kind, l.url, vid ? this.videoOn() : this.playing);
      if (m) { if (m.tagName === 'VIDEO') { m.pause(); m.removeAttribute('src'); m.load(); } m.replaceWith(nm); } else box.prepend(nm);
      n.media = nm;
    };
    const swapped = swap; const ringNow = () => { const cur = this.map && this.map.layers.find((x) => x.id === l.id); this.ringMedia(n, cur || l); };
    n.flipPre = true; swap = () => { n.flipPre = false; swapped(); ringNow(); this.auraSoon(l.id); }; // (point 21: the other picture has its own ring, from half-way)
    if (!box.animate) { swap(); return; }
    const a = box.animate([{ scale: '1 1' }, { scale: '0.04 1' }], { duration: 210, easing: 'ease-in' });
    n.flip = a;
    a.onfinish = () => {
      swap();
      const g = document.createElement('i'); g.className = 'sv-flip-glint'; n.el.appendChild(g);
      g.animate([{ opacity: 0, scale: '0.6' }, { opacity: 1, scale: '1', offset: 0.35 }, { opacity: 0, scale: '1.25' }], { duration: 520, easing: 'ease-out' }).onfinish = () => g.remove();
      const b = box.animate([{ scale: '0.04 1' }, { scale: '1 1' }], { duration: 260, easing: 'ease-out' });
      n.flip = b;
      b.onfinish = () => { if (n.flip === b) n.flip = null; };
    };
    // (cancelled: a newer flip took over, and its own swap comes at its half-way)
  }

  // (25 Dec 2026, Glinn: "shared square") two to four tokens of one size on the same place are drawn at half size beside each
  // other, so each can be seen and picked; the last one alone is as big as ever. Only how they are drawn: where they stand
  // stays the same. One in the hand or on its way does not count; the TV counts only what it shows
  sharesNow() {
    const out = new Map(); const g = this.map && this.map.grid.size; if (!g) return out;
    const free = (l) => { const n = this.nodes.get(l.id); return !(this.holds && this.holds.has(l.id)) && !(n && (n.walk || n.el.classList.contains('sv-drag'))); };
    const list = this.map.layers.filter((l) => l.role === 'token' && !this.gone(l) && free(l)); const done = new Set();
    // (audit 25 Dec 2026: on a travelling map by where they are seen: left behind on the ground at another time they lie far apart, though their kept places are the same; while it goes only those that move alike)
    const tr = Travel.active(this.map.travel) ? this.map.travel : null; const go = !!tr && Travel.moving(tr); const now = Date.now();
    const at = new Map(list.map((l) => { const d = tr ? Travel.tokOff(l, tr, this.map.layers, now) : [0, 0]; return [l, { x: l.x + d[0] * g, y: l.y + d[1] * g, m: !go ? '' : Travel.rides(l) ? `r${typeof l.ride === 'string' ? l.ride : ''}` : 'g' }]; }));
    const nth = new Map(list.map((l, i) => [l, i])); list.sort((a, b) => at.get(a).x - at.get(b).x); // (left to right: each token looks only at those beside it, however many there are)
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (done.has(a)) continue;
      const near = (a.size || 1) * g * 0.05; const A = at.get(a); const here = [];
      for (let k = i; k < list.length && at.get(list[k]).x - A.x < near; k++) { const b = list[k]; if (!done.has(b) && (b.size || 1) === (a.size || 1) && Math.abs(at.get(b).y - A.y) < near && at.get(b).m === A.m) here.push(b); }
      here.sort((p, q) => nth.get(p) - nth.get(q)); for (const b of here) done.add(b);
      const pl = Geom.isHex(this.map.grid) ? hexShare(this.map.grid, here.length, a) : SHARE[here.length]; if (pl) here.forEach((b, i) => out.set(b.id, pl[i]));
    }
    return out;
  }
  // whose place in a shared square is another one now: [element, how it lay], for shareGlide after they are drawn
  shareChange(draw) {
    const was = this.shares || new Map(); const now = this.shares = this.sharesNow(); const out = [];
    if (!this.gm) for (const [id, at] of was) if (!now.has(id)) { const l = this.token(id); if (this.gone(l)) now.set(id, at); } // (audit 25 Dec 2026: one that is hidden fades out as it lay, it grew to its full size over the others while it went)
    for (const id of new Set([...was.keys(), ...now.keys()])) {
      if (was.get(id) === now.get(id)) continue;
      const n = this.nodes.get(id); if (!n) continue;
      for (const el of [n.el, n.tagBox]) if (el && el.style.width) out.push([el, { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height }]);
      if (draw) { const l = this.token(id); if (l) this.updateNode(l, n); }
    }
    if (out.length) this.auraSoon();
    if (draw) { this.shareGlide(out); if (out.length && this.cv && this.cv.wet && !this.cv.wet.empty) this.redrawSoon(); } // (the wet floor's mirror is cut round them where they lie now)
    return out;
  }
  // once for all that change in the same moment: a crowd picked up together worked it out for each of them
  shareSoon() {
    if (this.shareQ) return; this.shareQ = true;
    setTimeout(() => { this.shareQ = false; if (!this.dead && this.map) this.shareChange(true); }, 0);
  }
  shareGlide(list) {
    if (!list.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [el, from] of list) if (el.isConnected && el.animate) el.animate([{ ...from, offset: 0 }], { duration: 180, easing: 'ease-out', id: 'sv-share' }); // (only where it starts: it ends where the element is by then; a fixed end held a token in the hand for 180 ms)
  }
  updateNode(l, n) {
    if (l.role === 'audio') return;
    const held = this.holds && this.holds.get(l.id); // (Prototype 23: a token you are dragging stays under the mouse)
    if (held) { l.x = held.x; l.y = held.y; } else if (n.walk) { // (a phone's walk under way: slideIn)
      const p = n.walk.pos; if (l.x !== p.x || l.y !== p.y) n.walk.real = { x: l.x, y: l.y };
      l.x = p.x; l.y = p.y;
    }
    if (l.role === 'token' && this.wetTok) this.redrawSoon(); // (17 Dec 2026: a token on painted water may stir it)
    if (l.role === 'token' && !this.gm) this.tokFade(n, this.gone(l)); else n.el.style.display = l.hidden && !this.gm ? 'none' : '';
    n.el.classList.toggle('is-hidden', !!l.hidden);
    const ppi = this.ppi;
    if (l.role === 'overlay') {
      const e = n.el;
      e.style.opacity = l.opacity ?? 1;
      e.style.mixBlendMode = l.blend || 'normal';
      let r;
      if (l.anchor === 'table') {
        // table space, in table pixels
        r = l.fill || !n.nw ? { x: 0, y: 0, w: this.W, h: this.H, cover: true }
          : { x: (l.x || 0) * ppi, y: (l.y || 0) * ppi, w: this.W * (l.scale || 1), h: (this.W * (l.scale || 1) * n.nh) / n.nw };
      } else {
        // map space, in map pixels; "fill" covers the map's background
        const p = this.bgBox();
        const base = p ? { x: p.x, y: p.y, w: p.w, h: p.h } : this.tableRectInMap();
        r = l.fill || !n.nw ? { x: base.x * ppi, y: base.y * ppi, w: base.w * ppi, h: base.h * ppi, cover: true }
          : { x: (l.x || 0) * ppi, y: (l.y || 0) * ppi, w: base.w * ppi * (l.scale || 1), h: (base.w * ppi * (l.scale || 1) * n.nh) / n.nw };
      }
      Object.assign(e.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, objectFit: r.cover ? 'cover' : 'fill' });
      if (n.media.tagName === 'VIDEO' && n.media.playbackRate !== (l.rate || 1)) n.media.playbackRate = l.rate || 1;
      return;
    }
    if (l.role === 'asset' && n.tree) { // (Beta 3.20) a living tree: its box; the tree itself is drawn in drawTrees
      const w = (l.w || 1) * ppi; const hgt = (w * n.nh) / n.nw;
      Object.assign(n.el.style, { width: `${w}px`, height: `${hgt}px`, left: `${l.x * ppi - w / 2}px`, top: `${l.y * ppi - hgt / 2}px`, opacity: '', filter: '' });
      n.box.style.transform = `rotate(${l.rotation || 0}deg)`;
      n.el.classList.toggle('is-selected', this.selAssets.has(l.id));
      n.el.classList.toggle('is-locked', !!l.locked);
      if (this.gizmoId === l.id) this.renderGizmo();
      this.redrawSoon();
      return;
    }
    if (l.role === 'asset') {
      // 4.8: switched to "Play as video (sharp)" or back to baked frames
      if (n.vid && !!l.asVideo === n.anim) {
        n.anim = !l.asVideo;
        if (l.asVideo) { if (n.sheet || !n.media) { n.asked = 0; this.unbake(n, l); return; } } else { n.asked = 0; if (this.io) this.io.observe(n.el); this.wantSheet(n, l); }
      }
      const w = (l.w || 1) * ppi;
      const st = l.stretch || 1; // (Beta 3.10: flat or long: the box takes the shape, the picture fills it, then it turns)
      const hgt = (n.nw ? (w * n.nh) / n.nw : w) * st;
      const turn = `rotate(${l.rotation || 0}deg) scaleX(${l.flip ? -1 : 1})`;
      // the picture turns; its shadow keeps falling the same way (light from the top left). A baked animation
      // brings its shadow worked out once (anim.js); everything else gets it drawn by the browser.
      const baked = n.sheet ? this.placeShadow(n, l, w, turn, st) : false;
      const filter = [];
      if (l.hue) filter.push(`hue-rotate(${l.hue}deg)`); // (Beta 3.10: its colours turned; before the shadow, which stays black)
      if (l.saturation) filter.push(`saturate(${round3(1 + l.saturation)})`);
      if (l.contrast) filter.push(`contrast(${round3(1 + l.contrast)})`);
      if (l.dark > 0) filter.push(`brightness(${round3(1 - l.dark)})`);
      else if (l.dark < 0) filter.push(`invert(1) brightness(${round3(1 + l.dark)}) invert(1)`);
      if (l.shadow && !baked) filter.push(`drop-shadow(${round3(w * 0.05)}px ${round3(w * 0.08)}px ${round3(w * 0.06)}px rgba(0, 0, 0, 0.7))`);
      n.baseFilter = filter.join(' '); // (a flyer's shadow goes on top of it, airShadow)
      Object.assign(n.el.style, {
        width: `${w}px`, height: `${hgt}px`, left: `${l.x * ppi - w / 2}px`, top: `${l.y * ppi - hgt / 2}px`,
        opacity: l.opacity ?? 1, filter: n.baseFilter,
      });
      if (n.media) n.media.style.transform = turn;
      this.bobOf(n, l, w);
      n.el.classList.toggle('is-selected', this.selAssets.has(l.id));
      n.el.classList.toggle('is-locked', !!l.locked);
      if (this.gizmoId === l.id) this.renderGizmo();
      if (n.anim && this.animTier(l) > (n.asked || 0)) this.wantSheet(n, l); // made bigger: a sharper sheet
      this.travelNode(l, n);
      return;
    }
    if (n.rock && !(typeof l.ride === 'string' && this.map.layers.some((a) => a.id === l.ride))) { n.rock = null; n.box.style.translate = ''; n.box.style.rotate = ''; } // (27 Dec 2026: off the boat, or the boat gone: it stands straight on its square)
    const full = this.spanOf(l) * ppi; const sh = this.shares && this.shares.get(l.id); // (its place in a shared square)
    const size = sh ? full * (sh[2] || 0.5) : full; const X = l.x * ppi + (sh ? sh[0] * full : 0); const Y = l.y * ppi + (sh ? sh[1] * full : 0);
    const e = n.el;
    e.style.width = `${size}px`;
    e.style.height = `${size}px`;
    e.style.left = `${X - size / 2}px`;
    e.style.top = `${Y - size / 2}px`;
    e.style.opacity = l.opacity ?? 1;
    if (n.media) n.media.style.transform = l.rotation ? `rotate(${l.rotation}deg)` : '';
    { // (audit YM29) a quarter turn (the phone's Turn) glides over 0.25 s, the short way round (180 to -90 goes on by 90)
      const rot = l.rotation || 0; const was = n.rotWas; n.rotWas = rot;
      const d = was == null ? 0 : ((((rot - was) % 360) + 540) % 360) - 180;
      if (n.media && n.rotMedia === n.media && Math.abs(Math.abs(d) - 90) < 0.01 && n.media.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        n.media.animate([{ transform: `rotate(${rot - d}deg)` }, { transform: `rotate(${rot}deg)` }], { duration: 250, easing: 'ease-out', id: 'sv-turn' });
      }
      n.rotMedia = n.media;
    }
    e.classList.toggle('is-selected', l.id === this.selected || !!(this.selToks && this.selToks.has(l.id)));
    e.classList.toggle('is-turn', this.turnIds.has(l.id));
    if (this.onShow) { const on = this.onShow.has(l.id); e.classList.toggle('on-show', on); if (n.tagBox) n.tagBox.classList.toggle('on-show', on); } // (Beta 3.2)
    // 4.10: the picture's own size around its squares, and (Options → Tokens) a shadow under it
    const k = this.picOf(l);
    const pic = size * k;
    if (n.box) {
      const inset = `${round3(-(k - 1) * 50)}%`;
      if (n.box.style.inset !== inset) n.box.style.inset = inset;
      if (n.conds && n.conds.style.inset !== inset) n.conds.style.inset = inset; // (as big as the picture)
      this.ringMedia(n, l);
      // the selection ring: round what shows of the picture, never inside the token's squares
      const ringK = String(round3(Math.max(1, (n.ringed ? 1 : n.art ?? 1) * k)));
      if (e.style.getPropertyValue('--ring-k') !== ringK) e.style.setProperty('--ring-k', ringK);
      const sh = this.tokLook.shadow ? `drop-shadow(${round3(pic * 0.03)}px ${round3(pic * 0.06)}px ${round3(pic * 0.045)}px rgba(0, 0, 0, 0.7))` : '';
      if (n.media && n.media.style.filter !== sh) n.media.style.filter = sh;
    }
    // copies of the same NPC carry a number (players see it too, unless Options → Tokens says no)
    if (n.badge) {
      n.badge.textContent = l.n ? String(l.n) : '';
      const named = (this.gm ? (l.tag || 'off') !== 'off' : l.tag === 'all' && !l.hidden) && !!(l.name || l.n); // (Prototype 15: the name on the rim carries the number)
      n.badge.style.display = l.n && !l.plain && (this.gm || this.tokLook.numbers) && !named ? '' : 'none'; // (a plain token's number is its picture)
      n.badge.style.fontSize = `${Math.max(ppi * 0.2, Math.min(ppi * 0.42, pic * 0.26))}px`;
    }
    if (n.tagBox) n.tagBox.classList.toggle('is-hidden', !!l.hidden);
    if (n.tagBox) Object.assign(n.tagBox.style, { left: `${X - pic / 2}px`, top: `${Y - pic / 2}px`, width: `${pic}px`, height: `${pic}px`, display: e.style.display });
    // the name tag: on the GM screen for 'gm' and 'all', on the TV only for 'all' and never for a hidden token
    if (n.tag) { n.tagGeo = { pic, size }; this.drawTag(n, l); }
    if (n.conds) this.drawConds(n, l, pic);
    this.travelNode(l, n);
    this.canopiesSoon();
  }
  // (review 14 Dec 2026, point 21) a token's own middle and ring (l.ring from the Library: fractions of the square its
  // picture sits in): the picture is drawn bigger and shifted in its box so that the ring fills the box, its middle on the
  // token's middle; what lies outside hangs out over the neighbouring squares (not clipped, not clickable). No ring: as always.
  ringMedia(n, l) {
    if (n.flipPre && n.flip) return; // (turning over: the old picture keeps its ring until half-way)
    const m = n.media; const R = ringOk(l.ring);
    n.ringed = !!R;
    if (!m) return;
    const sig = R ? `${R.cx},${R.cy},${R.r}` : '';
    if ((m.dataset.ring || '') === sig) return;
    m.dataset.ring = sig;
    if (!R) { for (const k of ['position', 'left', 'top', 'width', 'height', 'maxWidth', 'maxHeight', 'transformOrigin', 'pointerEvents']) m.style[k] = ''; return; }
    const S = 100 / (2 * R.r);
    Object.assign(m.style, { position: 'absolute', width: `${round3(S)}%`, height: `${round3(S)}%`, left: `${round3(50 - R.cx * S)}%`, top: `${round3(50 - R.cy * S)}%`, maxWidth: 'none', maxHeight: 'none', transformOrigin: `${round3(R.cx * 100)}% ${round3(R.cy * 100)}%`, pointerEvents: 'none' });
  }
  // D3 (open point): a token's conditions as small looping animations on it (CSS, styles.css .cd-*), on both screens.
  // They are built to sit together; some change the picture itself (grey, lying down, shaking, see-through)
  // (24 Dec 2026, the light versions) at 50 % and less the conditions move 12 times a second, all in the same picture, as
  // fast as ever: smooth, each of them had the whole screen painted anew for every picture it shows
  condSteps(on) {
    if (!!on === !!this.condT || (on && this.dead)) return;
    const anims = () => this.root.getAnimations({ subtree: true }).filter((a) => /^cd-/.test(a.animationName || '') && a.effect && a.effect.getTiming().iterations === Infinity);
    if (!on) { clearInterval(this.condT); this.condT = 0; for (const a of anims()) a.play(); return; }
    let last = performance.now();
    this.condT = setInterval(() => {
      const now = performance.now(); const d = Math.min(1000, now - last); last = now;
      if (!this.map || this.dark || !this.tokLook.conds || !this.map.layers.some((l) => l.cond && l.cond.length)) return;
      for (const a of anims()) { if (a.playState === 'running') a.pause(); a.currentTime = (Number(a.currentTime) || 0) + d; }
    }, 1000 / 12);
  }
  drawConds(n, l, pic) {
    // (5 Dec 2026: Pathfinder's valued conditions come as "Clumsy 2": the name's drawing, the value as a badge in its colour)
    const list = this.tokLook.conds ? (l.cond || []).map((c) => ({ c, ...FXDATA.condParts(c) })).filter((x) => condFx(x.name)) : [];
    if (list.length && !document.getElementById('cd-defs')) document.body.insertAdjacentHTML('beforeend', COND_DEFS);
    const fs = `${Math.round(pic * 0.2 * 10) / 10}px`;
    if (n.conds.style.fontSize !== fs) n.conds.style.fontSize = fs;
    const sig = `${document.body.dataset.rules || ''}:${list.map((x) => x.c).join('|')}`; // (the game on: a look may differ by it, COND_RULES)
    // (12 Dec 2026) a condition may draw UNDER the token's picture (Rage's fire): a box of its own in the token, as big as
    // the picture's box, its drawing shrunk to where the picture really reaches
    const under = list.map((x) => condFx(x.name).under || '').join('');
    if (under && !n.under && n.box) { n.under = div('sv-conds sv-conds-under'); n.el.prepend(n.under); }
    if (n.under) {
      if (n.under.style.inset !== n.box.style.inset) n.under.style.inset = n.box.style.inset;
      const art = String(round3(Math.min(1, Math.max(0.5, n.ringed ? 1 : n.art ?? 1))));
      if (n.under.style.getPropertyValue('--cd-art') !== art) n.under.style.setProperty('--cd-art', art);
    }
    this.condAim(n, l);
    if (n.conds.dataset.sig === sig) return;
    n.conds.dataset.sig = sig;
    const fresh = n.condRules !== (document.body.dataset.rules || ''); n.condRules = document.body.dataset.rules || '';
    if (n.under) condMarks(n.under, list.map((x) => [x.c, condFx(x.name).under || '']), fresh);
    for (const k of COND_CLASSES) n.el.classList.remove(k);
    for (const x of list) for (const k of condFx(x.name).on || []) n.el.classList.add(k);
    condMarks(n.conds, list.map((x) => { const L = condFx(x.name); return [x.c, (L.html || '') + (x.value ? COND_BADGE(x.value, L.badge || '#5a5a62') : '')]; }), fresh);
  }
  // (review 14 Dec 2026, point 14) what rises from a token's conditions (flames, hearts, smoke, Z's) rises outward from
  // the TV's middle, its drops fall inward (styles.css cd-rise, cd-zz, cd-fall): their way as --ox, --oy, a unit away
  // from the middle, shorter within a tenth of the eye's height of it (none right at it), the same on both screens
  condAim(n, l) {
    if (!n.conds || !(l.cond && l.cond.length)) return;
    const E = this.riseEye(); const dx = l.x - E.cx; const dy = l.y - E.cy; const k = 1 / Math.max(Math.hypot(dx, dy), E.eye * 0.1);
    const ox = String(round3(dx * k)); const oy = String(round3(dy * k)); const st = n.conds.style;
    if (st.getPropertyValue('--ox') !== ox) st.setProperty('--ox', ox);
    if (st.getPropertyValue('--oy') !== oy) st.setProperty('--oy', oy);
  }
  // Prototype 15: the name written along the token's rim on a thin band, centred under it. The TV writes it twice:
  // along the bottom for the near long side and upside down along the top for the far side (one side only: once).
  drawTag(n, l) {
    const svg = n.tag; const G = n.tagGeo;
    const tag = l.tag || 'off';
    const show = (this.gm ? tag !== 'off' : tag === 'all' && !l.hidden) && !!(l.name || l.n) && G;
    if (!show) { if (svg.style.display !== 'none') svg.style.display = 'none'; return; }
    svg.style.display = '';
    const text = `${l.name || ''}${l.n ? ` ${l.n}` : ''}`.trim();
    const fs = this.tagPx || 10;
    const both = !this.gm && this.hudBoth;
    const gmOnly = this.gm && tag === 'gm';
    const edge = this.gm ? (this.tagPx1 || 1) : fs * 0.07;
    const c = G.pic / 2;
    const R = Math.max(G.size * 0.42, c * Math.min(1, n.ringed ? 1 : n.art ?? 0.95));
    const r2 = (v) => Math.round(v * 100) / 100;
    const sig = [text, r2(R), r2(c), Math.round(fs * 20) / 20, both, gmOnly, r2(edge * 20)].join('|');
    svg.dataset.name = text; svg.dataset.both = both ? '1' : '';
    if (svg.dataset.sig === sig) return;
    svg.dataset.sig = sig;
    svg.classList.toggle('gm-only', gmOnly);
    const bw = fs * 1.38; const rb = R + fs * 0.1 + bw / 2; const rt = rb + fs * 0.36;
    TAG_M.font = `600 ${fs}px ${tagFont(this.root)}`;
    let tw = TAG_M.measureText(text).width;
    const maxW = rt * (150 * Math.PI / 180);
    const squeeze = tw > maxW;
    if (squeeze) tw = maxW;
    const half = (tw / rt + (fs * 0.3) / rb) / 2;
    const P = (r, a) => `${r2(c + r * Math.cos(a))} ${r2(c + r * Math.sin(a))}`;
    const arc = (r, a0, a1) => `M${P(r, a0)} A${r2(r)} ${r2(r)} 0 ${a0 - a1 > Math.PI ? 1 : 0} 0 ${P(r, a1)}`; // the angle falling: anticlockwise
    const id = n.tagId || (n.tagId = `tg${++TAG_UID}`);
    const side = (mid, key) => { // mid: the band's middle (π/2 the bottom, -π/2 the top)
      const tp = `${id}${key}`;
      return `<path id="${tp}" d="${arc(rt, mid + 1.5, mid - 1.5)}" fill="none"/>`
        + `<path class="tg-edge" d="${arc(rb, mid + half, mid - half)}" stroke-width="${r2(bw + edge * 2)}"/>`
        + `<path class="tg-band" d="${arc(rb, mid + half, mid - half)}" stroke-width="${r2(bw)}"/>`
        + `<text font-size="${r2(fs)}" text-anchor="middle"><textPath href="#${tp}" startOffset="50%"${squeeze ? ` textLength="${r2(maxW)}" lengthAdjust="spacingAndGlyphs"` : ''}></textPath></text>`;
    };
    let html = `<g class="tg-b">${side(Math.PI / 2, 'b')}</g>`;
    if (both) html += `<g class="tg-t">${side(-Math.PI / 2, 't')}</g>`;
    if (gmOnly && typeof ICON_PATHS !== 'undefined' && ICON_PATHS['eye-off']) { // only you see it: a small crossed-out eye after the band
      const a = Math.PI / 2 - half - (bw * 1.05) / rb; const ex = c + rb * Math.cos(a); const ey = c + rb * Math.sin(a); const er = bw * 0.48;
      html += `<g class="tg-eye"><circle cx="${r2(ex)}" cy="${r2(ey)}" r="${r2(er)}" stroke-width="${r2(edge)}"/><svg x="${r2(ex - er * 0.68)}" y="${r2(ey - er * 0.68)}" width="${r2(er * 1.36)}" height="${r2(er * 1.36)}" viewBox="0 0 24 24">${ICON_PATHS['eye-off']}</svg></g>`;
    }
    svg.setAttribute('width', r2(G.pic)); svg.setAttribute('height', r2(G.pic));
    svg.innerHTML = html;
    for (const t of svg.querySelectorAll('textPath')) t.textContent = text;
  }
  layoutOverlays() {
    if (!this.map) return;
    for (const l of this.map.layers) if (l.role === 'overlay') { const n = this.nodes.get(l.id); if (n) this.updateNode(l, n); }
  }

  setSelectedAsset(id) { this.setSelectedAssets(id ? [id] : []); }
  setSelectedAssets(ids) {
    this.selAssets = new Set(ids);
    for (const [lid, n] of this.nodes) if (n.role === 'asset') n.el.classList.toggle('is-selected', this.selAssets.has(lid));
    this.renderGizmo();
  }
  // ---------- the frame round a picked asset (Beta 3.10, GM only) ----------
  // One asset picked in the Assets tool gets a frame that lies and turns with it: pull a side to make it flat or long
  // (the other side stays where it is), a corner to size it (its shape stays), the knob above it to turn it.
  // The frame lies on the handle layer (screen pixels), so its dots keep their size at any zoom.
  setGizmo(on) { on = !!on; if (this.gizmoOn === on) return; this.gizmoOn = on; this.renderGizmo(); }
  // where an asset lies, in map inches: its centre, its own width and height, its turn; null until its picture's size is known
  assetBox(id) {
    const l = this.map && this.map.layers.find((x) => x.id === id && x.role === 'asset');
    const n = l && this.nodes.get(id);
    if (!l || !n || !n.nw || !n.nh) return null;
    const w = l.w || 1; const own = (w * n.nh) / n.nw;
    const shown = this.trv && this.travelShown(id);
    let x = shown ? shown.x : l.x, y = shown ? shown.y : l.y;
    if (this.trv && this.routePick?.id === id && !Travel.rides(l)) {
      const t = this.trv;
      if (t.ax === 0 || t.cross) x = Travel.near(x, this.routePick.x, t.L[0]);
      if (t.ax === 1 || t.cross) y = Travel.near(y, this.routePick.y, t.L[1]);
    }
    return { id, x, y, w, h: own * (l.stretch || 1), own, stretch: l.stretch || 1, rot: l.rotation || 0, locked: !!l.locked, fixed: !!n.tree };
  }
  renderGizmo() {
    if (!this.gm || !this.gizmoEl) return;
    const id = this.gizmoOn && this.selAssets.size === 1 ? [...this.selAssets][0] : null;
    const b = id ? this.assetBox(id) : null;
    const show = b && !b.locked;
    if (this.gizmoId && this.gizmoId !== (show ? id : null)) { const o = this.nodes.get(this.gizmoId); if (o && o.el) o.el.classList.remove('has-gizmo'); }
    this.gizmoId = show ? id : (id || null); // (still waiting for the picture's size: asked again when it is placed)
    if (!show) { if (this.gizmoEl.firstChild) this.gizmoEl.innerHTML = ''; this.gizmoSig = ''; return; }
    const n = this.nodes.get(id); if (n && n.el) n.el.classList.add('has-gizmo');
    const at = this.mapToPx(b.x, b.y); const s = this.ppi * this.v.zoom;
    const small = Math.min(b.w, b.h) * s * ((this.cam && this.cam.s) || 1) < 44; // (UI audit VK11: on a small asset the side grips covered it: corners and the knob only)
    const sig = [id, round3(at.x), round3(at.y), round3(b.w * s), round3(b.h * s), b.rot, b.fixed ? 1 : 0, small ? 1 : 0].join('|');
    if (sig === this.gizmoSig && this.gizmoEl.firstChild) return;
    this.gizmoSig = sig;
    let f = this.gizmoEl.firstChild;
    if (!f) {
      f = div('sv-gizmo');
      for (const g of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { const d = div(`sv-grip ${g.length === 1 ? 'side' : 'corner'} g-${g}`); d.dataset.grip = g; f.append(d); }
      const stem = div('sv-grip-stem'); const knob = div('sv-grip knob'); knob.dataset.grip = 'turn'; knob.innerHTML = icon('rotate-clockwise');
      f.append(stem, knob);
      this.gizmoEl.append(f);
    }
    f.dataset.id = id;
    f.classList.toggle('no-sides', !!b.fixed || small); // (a living tree keeps its shape: corners and the knob only; VK11: a small asset too)
    Object.assign(f.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${b.w * s}px`, height: `${b.h * s}px`, transform: `translate(-50%, -50%) rotate(${b.rot}deg)` });
    // the pointer over a dot shows which way it pulls, as the asset lies now
    const CUR = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
    const base = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
    for (const d of f.querySelectorAll('.sv-grip[data-grip]')) { const a = base[d.dataset.grip]; if (a != null) d.style.cursor = CUR[((Math.round((a + b.rot) / 45) % 4) + 4) % 4]; }
  }
  assetRect(id) {
    const n = this.nodes.get(id);
    return n && n.role === 'asset' ? n.el.getBoundingClientRect() : null;
  }
  // (17 Dec 2026, Glinn: a token rode by the boat's whole box, its clear corners too) is the asset's picture solid at
  // this point of the screen: the point taken back through its turn and flip into its picture, read in a small copy of
  // what is see-through. A picture it cannot read: its box
  assetSolidAt(id, sx, sy) {
    const n = this.nodes.get(id); const l = this.layerOf(id); if (!n || !l || n.role !== 'asset') return false;
    const r = n.el.getBoundingClientRect(); if (!r.width || !r.height) return false;
    const th = (-(l.rotation || 0) * Math.PI) / 180; const dx = sx - (r.left + r.width / 2); const dy = sy - (r.top + r.height / 2);
    let u = (dx * Math.cos(th) - dy * Math.sin(th)) / r.width + 0.5; const v = (dx * Math.sin(th) + dy * Math.cos(th)) / r.height + 0.5;
    if (l.flip) u = 1 - u;
    if (u < 0 || u > 1 || v < 0 || v > 1) return false;
    const a = this.alphaMask(n); if (!a) return true;
    return a.d[Math.min(a.h - 1, Math.floor(v * a.h)) * a.w + Math.min(a.w - 1, Math.floor(u * a.w))] > 40;
  }
  alphaMask(n) {
    const src = n.media && n.media.tagName === 'IMG' && n.media.naturalWidth ? n.media : n.frameCv && n.frameCv.width ? n.frameCv : null;
    if (!src) return null;
    const key = src.tagName === 'IMG' ? src.src : `cv:${n.sheet && n.sheet.meta ? n.sheet.meta.fw : 0}`;
    if (n.amask && n.amask.key === key) return n.amask;
    const sw = src.naturalWidth || src.width; const sh = src.naturalHeight || src.height; const k = Math.min(1, 96 / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * k)); const h = Math.max(1, Math.round(sh * k));
    try {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(src, 0, 0, w, h); const px = x.getImageData(0, 0, w, h).data; const d = new Uint8Array(w * h);
      for (let i = 0; i < d.length; i++) d[i] = px[i * 4 + 3];
      n.amask = { key, w, h, d }; return n.amask;
    } catch { return null; }
  }

  setSelected(id) {
    if (this.selToks && this.selToks.size && !this.selToks.has(id)) this.selToks = new Set(); // (D5: picking outside the group lets it go)
    this.selected = id;
    for (const [lid, n] of this.nodes) if (n.el.classList) n.el.classList.toggle('is-selected', lid === id || !!(this.selToks && this.selToks.has(lid)));
  }
  // (1 Jan 2027) the doors and lights picked beside them: a ring round each
  setPicks(ids, lights = []) { // (lights: where they stand, map inches)
    this.picks = new Set(ids || []);
    if (!this.pickBox && lights.length) { this.pickBox = div('sv-picks'); this.marks.appendChild(this.pickBox); }
    if (this.pickBox) this.pickBox.replaceChildren(...lights.map((p) => { const q = this.mapToPx(p.x, p.y); const e = div('sv-pick'); e.style.left = `${q.x}px`; e.style.top = `${q.y}px`; return e; }));
    for (const el of this.wallsEl.querySelectorAll('.sv-door')) el.classList.toggle('picked', this.picks.has(el.dataset.id));
  }
  // (D5, Glinn 17 Dec 2026) several tokens picked at once (Shift-click): they move together
  setTokenGroup(ids) { this.selToks = new Set(ids || []); for (const [lid, n] of this.nodes) if (n.el.classList) n.el.classList.toggle('is-selected', lid === this.selected || this.selToks.has(lid)); }

  tokenRect(id) {
    const n = this.nodes.get(id);
    return n && n.el.getBoundingClientRect ? n.el.getBoundingClientRect() : null;
  }
  // 4.10: the token's picture (it can be bigger than its squares)
  tokenPicRect(id) {
    const n = this.nodes.get(id);
    const el = n && (n.box || n.el);
    if (!el || !el.getBoundingClientRect) return null;
    const r = el.getBoundingClientRect();
    // with its name tag below it (a toolbar below the token goes under the tag)
    const tb = n.tag && n.tag.style.display !== 'none' ? n.tag.querySelector('.tg-b .tg-band') : null; // (Prototype 15: the band under the token)
    const t = tb ? tb.getBoundingClientRect() : null;
    if (!t || !t.width) return r;
    const left = Math.min(r.left, t.left); const top = Math.min(r.top, t.top); const right = Math.max(r.right, t.right); const bottom = Math.max(r.bottom, t.bottom);
    return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top };
  }
  // (1 Jan 2027) the tokens out of the party's sight (vision.js outOfSight), by where the gliding ones show right now.
  // On the TV they are gone, as hidden ones are (gone); the GM screen shows them as ever.
  gone(l) { return !this.gm && !!l && (!!l.hidden || this.unseen.has(l.id)); }
  markUnseen(sights = this.liveSights()) {
    const m = this.map; const was = this.unseen; const at = sights ? this.glidingAt() : null;
    const now = this.unseen = sights ? Vision.outOfSight(m, (l) => !!l.pc, sights, at ? m.layers.map((l) => (at.has(l.id) ? { ...l, ...at.get(l.id) } : l)) : null) : new Set();
    return [...new Set([...was, ...now])].filter((id) => was.has(id) !== now.has(id));
  }
  unseenChanged(ids) {
    if (!ids.length || this.gm) return;
    for (const id of ids) { const l = this.token(id); const n = l && this.nodes.get(id); if (n) this.updateNode(l, n); }
    this.shareSoon(); this.canopiesSoon(); this.renderLabels(); this.redrawSoon(); this.updateAnimation();
  }
  token(id) { return this.map ? this.map.layers.find((l) => l.id === id && l.role === 'token') : null; }
  // on the TV: an effect, light or spell that isn't hidden and isn't carried by a hidden token (the GM sees all)
  // (16 Dec 2026, Glinn: hidden means gone on the GM screen too, for every effect and light (x.kind); a spell (no kind) stays
  // faint there, and an effect on a hidden token still shows there. Its outline in the Effects tool stays, to pick it)
  shown(x) { if (x.hidden && (!this.gm || x.kind)) return false; if (this.gm || !x.attachTo) return true; const t = this.token(x.attachTo); return !t || !(t.hidden || (this.unseen.has(t.id) && !FXDATA.givesLight({ ...x, lit: true }))); } // (a light carried out of sight still lights: seen round the corner)
  // (22 Dec 2026, Glinn: "Show a simple stand-in") an effect the GM screen does not draw at its detail level shows as a
  // still tint where it lies: at 25 % what lights up the map picture itself (it needs the engine), at 0 % all of them.
  // Not what is put out, a light (it has its icon), a roof and the magical darkness (drawn as ever)
  standIn(f) {
    if (f.kind === 'light' || f.lit === false || f.preset === 'roof' || f.preset === 'darkness') return false;
    return this.minimal || (f.kind === 'region' && LIVE_ONLY.has(f.preset));
  }
  // (YF6) on the TV a fire, smoke or painted area fades over 0.6 s when it is shown, hidden, placed or removed: how far
  // each is in (0 – 1), from the time its state last changed (wall-clock ms, no rate times the time). cands: the
  // effects that could be drawn, hidden or not. Returns [[f, k]] with k > 0 (one removed is drawn as it last was)
  atmoCand(f, eng) { return f.kind !== 'light' && f.kind !== 'sound' && f.preset !== 'sway' && f.preset !== 'roof' && f.lit !== false && !eng(f) && !(f.kind === 'emitter' && FLY.has(f.preset)) && !(f.kind === 'region' && (f.preset === 'critters' || f.preset === 'crowd' || f.preset === 'traffic' || f.preset === 'neon' || FLY_AREAS.has(f.preset))); }
  fxFade(cands, now) {
    const FADE = 600; const mid = this.map ? this.map.id : null;
    if (this._fadeMap !== mid) { this._fadeMap = mid; this._vis = new Map(); this._fadeSeed = true; }
    const vis = this._vis; const cur = (s) => s.from + (s.want - s.from) * Math.min(1, Math.max(0, (now - s.at) / FADE));
    const here = new Set(); const out = []; this._fadeBusy = 0;
    for (const f of cands) {
      here.add(f.id);
      const want = this.shown(f) ? 1 : 0;
      let s = vis.get(f.id);
      if (!s) { s = { want, from: this._fadeSeed ? want : 0, at: now }; vis.set(f.id, s); } else if (s.want !== want || s.gone) { s.from = cur(s); s.want = want; s.at = now; s.gone = false; }
      s.f = f;
      const k = cur(s); if (k > 0.002) out.push([f, k]);
      if (now - s.at < FADE + 200) this._fadeBusy = s.at + FADE + 200;
    }
    for (const [id, s] of vis) {
      if (here.has(id)) continue;
      if (!s.gone) { s.from = cur(s); s.want = 0; s.at = now; s.gone = true; }
      const k = cur(s);
      if (k > 0.002 && this.map.fx.every((g) => g.id !== id)) out.push([s.f, k]); else if (now - s.at > FADE + 200) vis.delete(id);
      if (now - s.at < FADE + 200) this._fadeBusy = Math.max(this._fadeBusy, s.at + FADE + 200);
    }
    this._fadeSeed = false;
    return out;
  }

  // ---------- fog (map space, drawn on a table-sized canvas) ----------
  // Two steps: the fog itself (what was revealed or covered, kept in fogOps) and on top of it,
  // with line of sight, what the party sees right now (clear) and explored ground nobody sees (dimmed).
  fogSignature() {
    const f = this.map.fog;
    let pts = 0;
    for (const o of f.ops) pts += o.pts ? o.pts.length : o.polys ? o.polys.length : 1;
    const v = this.v;
    return `${this.map.id}|${f.base}|${f.ops.length}|${pts}|${this.W}x${this.H}|${this.ppi.toFixed(3)}|${v.x},${v.y},${v.zoom}|${this.fogM || FOG_M}`;
  }
  fogSize() {
    const M = this.fogM || FOG_M;
    const cw = Math.round((this.W + 2 * M) * FOG_SCALE);
    const ch = Math.round((this.H + 2 * M) * FOG_SCALE);
    return { cw, ch };
  }
  renderFog(force) {
    const sig = this.fogSignature();
    // a fog object fresh from main always means new content (main only resends fog when it changed)
    if (this.map.fog !== this.fogObj) {
      const was = this.fogObj; const f = this.map.fog;
      // (YE10: Reveal all and Cover all fade on the TV instead of popping)
      if (!this.gm && was && this.fogObjMap === this.map.id && this.fogOnNow && f.enabled && !f.ops.length && (was.ops.length || was.base !== f.base)) this.fogCrossfade();
      this.fogObj = f; this.fogObjMap = this.map.id; force = true;
    }
    // (audit 25 Dec 2026) the fog has just been folded (fog.bake) and its picture is still being read: the fog as it was drawn stays
    // until then (maskImg draws it again). Without, all that was explored went black for a moment, or what was covered lay open
    const where = `${this.map.id}|${sig.slice(sig.indexOf(`|${this.W}x${this.H}|`))}`;
    if ((force || sig !== this.fogSig) && this.fogOps && this.fogWhere === where && this.map.fog.ops.some((o) => o.shape === 'mask' && !this.maskImg(o) && !MaskCache.get(o.id).complete)) this.fogSig = sig;
    else if (force || sig !== this.fogSig) {
      this.fogSig = sig; this.fogWhere = where;
      const c = this.fogEl;
      const f = this.map.fog;
      const { cw, ch } = this.fogSize();
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      const M = this.fogM || FOG_M;
      Object.assign(c.style, { left: `${-M}px`, top: `${-M}px`, width: `${this.W + 2 * M}px`, height: `${this.H + 2 * M}px` });
      const o = this.fogOps || (this.fogOps = document.createElement('canvas'));
      if (o.width !== cw || o.height !== ch) { o.width = cw; o.height = ch; }
      const ctx = o.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, cw, ch);
      // drawn whether the fog is on or not: switching it on and off only shows or hides it (2.2)
      if (f.base === 'cover') { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch); }
      for (const op of f.ops) this.drawFogOp(op);
      this.sightSig = '';
      if (this.live) { this.live.fogBase = { ...this.v }; c.style.transform = ''; } // (4.4: drawn for the view the map has now)
    }
    this.fogShown();
    this.composeFog();
  }
  // (9 Dec 2026, the map's wheel) is the fog the GM laid still over this spot of the screen? null: no fog on this map
  fogCoveredAt(cx, cy) {
    const f = this.map && this.map.fog; const o = this.fogOps;
    if (!f || !f.enabled || !o || !o.width) return null;
    const r = this.fogEl.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const x = Math.floor(((cx - r.left) / r.width) * o.width); const y = Math.floor(((cy - r.top) / r.height) * o.height);
    if (x < 0 || y < 0 || x >= o.width || y >= o.height) return null;
    return o.getContext('2d').getImageData(x, y, 1, 1).data[3] > 127;
  }
  fogShown() {
    const on = !!(this.map && this.map.fog && this.map.fog.enabled && !(this.map.travel && this.map.travel.on)); // (travel maps: no fog once the ground has moved)
    const at = this.map ? this.map.id : null; const first = this.fogOnNow === undefined || at !== this.fogOnMap; this.fogOnMap = at; // (audit 25 Dec 2026: another map in this view, a floor on a big TV: its fog lies there at once, it faded in over what is covered)
    if (this.fogOnNow === on) return;
    this.fogOnNow = on;
    const el = this.fogEl;
    if (this.fogSwitchAnim) { this.fogSwitchAnim.cancel(); this.fogSwitchAnim = null; }
    if (this.gm || first || !el.animate) el.style.display = on ? '' : 'none';
    else { // (YE10: the fog switch fades the fog in or out on the TV over 0.6 s)
      el.style.display = '';
      const a = this.fogSwitchAnim = el.animate(on ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: FOG_FADE, easing: 'ease-in-out' });
      a.onfinish = () => { if (this.fogSwitchAnim !== a) return; this.fogSwitchAnim = null; if (!on) el.style.display = 'none'; };
    }
    this.sightSig = '';
  }
  // (YE10) the fog as it was fades out over the new one, which fades in: Reveal all and Cover all on the TV
  fogCrossfade() {
    const el = this.fogEl;
    if (!el.width || !el.height || !el.parentNode || !el.animate) return;
    const c = document.createElement('canvas');
    c.width = el.width; c.height = el.height;
    c.className = 'sv-fog sv-fog-old';
    c.style.cssText = el.style.cssText;
    c.getContext('2d').drawImage(el, 0, 0);
    el.after(c);
    // (audit 25 Dec 2026: Cover all: the old one stays whole until the new one lies there. With both half way, a quarter of the map came through where it had been covered all along)
    c.animate([{ opacity: 1 }, { opacity: this.map.fog.base === 'cover' ? 1 : 0 }], { duration: FOG_FADE, easing: 'ease-in-out' }).onfinish = () => c.remove();
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FOG_FADE, easing: 'ease-in-out' });
  }
  fogCtx(mode, canvas = this.fogOps) {
    const ctx = canvas.getContext('2d');
    const v = this.v;
    const k = FOG_SCALE * this.ppi * v.zoom;
    const M = this.fogM || FOG_M;
    ctx.setTransform(k, 0, 0, k, (M + v.x * this.ppi) * FOG_SCALE, (M + v.y * this.ppi) * FOG_SCALE);
    ctx.globalCompositeOperation = mode === 'reveal' ? 'destination-out' : 'source-over';
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    return ctx;
  }
  drawStroke(ctx, r, pts, prev) {
    const all = prev ? prev.concat(pts) : pts;
    if (all.length === 2) { ctx.beginPath(); ctx.arc(all[0], all[1], r, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.lineWidth = r * 2;
    ctx.beginPath();
    ctx.moveTo(all[0], all[1]);
    for (let i = 2; i < all.length; i += 2) ctx.lineTo(all[i], all[i + 1]);
    ctx.stroke();
  }
  // a brush that stops at walls (25 Dec 2026): the shape of each dab, on top of one another
  drawDabs(ctx, polys) { for (const r of polys || []) { ctx.beginPath(); polyPath(ctx, r); ctx.fill(); } }
  // a view of the party: the view cut by walls; on dark maps only the lit parts of it
  drawSight(ctx, pts, lit) {
    if (!pts || pts.length < 6) return;
    if (!lit) { ctx.beginPath(); polyPath(ctx, pts); ctx.fill(); return; }
    ctx.save();
    ctx.beginPath(); polyPath(ctx, pts); ctx.clip();
    ctx.beginPath();
    for (const q of lit) if (q && q.length >= 6) polyPath(ctx, q);
    ctx.fill();
    ctx.restore();
  }
  drawFogOp(op) {
    if (!this.fogOps) return;
    this.paintFogOp(this.fogCtx(op.mode), op);
  }
  // one fog step on a context already set up in map inches (the fog canvas, or a picture of the fog being folded)
  paintFogOp(ctx, op) {
    ctx.globalCompositeOperation = op.mode === 'reveal' ? 'destination-out' : 'source-over';
    if (op.shape === 'rect') ctx.fillRect(op.x, op.y, op.w, op.h);
    else if (op.shape === 'circle') { ctx.beginPath(); ctx.arc(op.x, op.y, op.r, 0, Math.PI * 2); ctx.fill(); }
    else if (op.shape === 'sight') this.drawSight(ctx, op.pts, op.lit);
    else if (op.shape === 'poly') fillRings(ctx, op.rings);
    else if (op.shape === 'dabs') this.drawDabs(ctx, op.polys);
    else if (op.shape === 'mask') { // many older steps folded into one picture: it replaces the fog where it lies
      const img = this.maskImg(op);
      if (!img) return;
      ctx.save();
      ctx.translate(op.x + op.w / 2, op.y + op.h / 2);
      if (op.rot) ctx.rotate((op.rot * Math.PI) / 180);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillRect(-op.w / 2, -op.h / 2, op.w, op.h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(img, -op.w / 2, -op.h / 2, op.w, op.h);
      ctx.restore();
    } else if (op.pts && op.pts.length) this.drawStroke(ctx, op.r, op.pts);
  }
  // the picture of a folded fog (null until it has loaded: then the fog is drawn again)
  maskImg(op) {
    let img = MaskCache.get(op.id);
    if (!img) {
      img = new Image(); img.src = op.png; MaskCache.set(op.id, img);
      // (bug hunt MP10, 30 Nov 2026: every fold of the fog makes a new one, and they were all kept. Past 24, those this map no longer uses go)
      if (MaskCache.size > 24) { const keep = new Set(((this.map && this.map.fog && this.map.fog.ops) || []).map((o) => o.id)); for (const k of [...MaskCache.keys()]) { if (MaskCache.size <= 24) break; if (!keep.has(k)) MaskCache.delete(k); } }
    }
    if (img.complete && img.naturalWidth) return img;
    // (by id: the fog may have been sent again meanwhile, with new objects)
    img.addEventListener('load', () => { if (this.map && this.map.fog.ops.some((o) => o.id === op.id)) { this.fogSig = ''; this.renderFog(true); } }, { once: true });
    return null;
  }
  // Fold the first n fog steps into one picture (map inches; 2.2): a long fog (every step the party took leaves
  // one) draws and travels much faster that way. Returns { x, y, w, h, png } or null.
  bakeFog(fog, n) {
    const ops = fog.ops.slice(0, n);
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    const add = (x, y, r = 0) => { if (!Number.isFinite(x) || !Number.isFinite(y)) return; x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    const flat = (a, r) => { for (let i = 0; i + 1 < (a || []).length; i += 2) add(a[i], a[i + 1], r); };
    for (const op of ops) {
      if (op.shape === 'rect') { add(op.x, op.y); add(op.x + op.w, op.y + op.h); } else if (op.shape === 'circle') add(op.x, op.y, op.r);
      else if (op.shape === 'mask') { if (!this.maskImg(op)) return null; add(op.x + op.w / 2, op.y + op.h / 2, Math.hypot(op.w, op.h) / 2); } else if (op.shape === 'poly') for (const r of op.rings || []) flat(r);
      else if (op.shape === 'dabs') for (const r of op.polys || []) flat(r);
      else flat(op.pts, op.r || 0);
    }
    if (!Number.isFinite(x0)) return null;
    x0 -= 0.5; y0 -= 0.5; x1 += 0.5; y1 += 0.5;
    const w = x1 - x0; const h = y1 - y0;
    const k = Math.min(24, 4096 / Math.max(w, h)); // pixels per map inch (the TV draws fog at about 20)
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * k)); c.height = Math.max(1, Math.ceil(h * k));
    const ctx = c.getContext('2d');
    if (fog.base === 'cover') { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
    Object.assign(ctx, { fillStyle: '#000', strokeStyle: '#000', lineCap: 'round', lineJoin: 'round' });
    for (const op of ops) this.paintFogOp(ctx, op);
    const r = (v) => Math.round(v * 1000) / 1000;
    return { x: r(x0), y: r(y0), w: r(c.width / k), h: r(c.height / k), png: c.toDataURL('image/png') };
  }
  // a room or an area opens up from where it was clicked, over most of a second
  // (YE10: a Box and a circle grow from their middle on the TV)
  animateReveal(op) {
    const a = op.anim || (op.shape === 'rect' ? { x: op.x + op.w / 2, y: op.y + op.h / 2 } : { x: op.x, y: op.y });
    let R = 0.1;
    if (op.shape === 'rect') R = Math.max(R, Math.hypot(op.w, op.h) / 2);
    else if (op.shape === 'circle') R = Math.max(R, op.r);
    else for (const r of op.rings) for (let i = 0; i < r.length; i += 2) R = Math.max(R, Math.hypot(r[i] - a.x, r[i + 1] - a.y));
    const mapId = this.map.id;
    const t0 = performance.now(); const D = 900;
    this.stats.reveals = (this.stats.reveals || 0) + 1;
    const step = () => {
      if (!this.map || this.map.id !== mapId || !this.fogOps || !this.map.fog.ops.includes(op)) return;
      const ops = this.map.fog.ops;
      if (ops[ops.length - 1] !== op) { this.renderFog(true); return; } // (a newer step came: all drawn at once, in order)
      const u = Math.min(1, (performance.now() - t0) / D);
      const e = 1 - (1 - u) ** 3;
      const ctx = this.fogCtx(op.mode);
      ctx.save();
      ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(0.01, R * e * 1.02), 0, Math.PI * 2); ctx.clip();
      this.paintFogOp(ctx, op);
      ctx.restore();
      this.sightSig = '';
      this.composeFog();
      if (u < 1) requestAnimationFrame(step);
    };
    step();
  }
  drawFogDelta(d) {
    if (!this.map || !this.fogOps || this.live) { if (this.map) this.renderFog(true); return; }
    this.fogShown();
    if (d.op && d.op.shape === 'sight' && this.glides && this.glides.size) { this.glideFogLate = true; d = { ...d, op: null }; } // (YE11: drawn when the token has arrived)
    if (d.op) { if ((d.op.shape === 'poly' && d.op.anim) || (!this.gm && (d.op.shape === 'rect' || d.op.shape === 'circle') && Number.isFinite(d.op.x))) this.animateReveal(d.op); else this.drawFogOp(d.op); }
    if (d.stroke && d.stroke.polys) this.drawDabs(this.fogCtx(d.stroke.mode), d.stroke.polys);
    else if (d.stroke) this.drawStroke(this.fogCtx(d.stroke.mode), d.stroke.r, d.stroke.pts, d.stroke.prev);
    this.fogSig = this.fogSignature();
    this.sightSig = '';
    this.composeSoon(); // 4.4: many steps at once (a brush, a burst) are put together once a frame
  }
  composeSoon() {
    if (this.composeRaf) return;
    this.composeRaf = requestAnimationFrame(() => { this.composeRaf = 0; if (this.map) this.composeFog(); });
  }
  // what the party sees right now (line of sight); null when nobody looks
  liveSights() {
    const m = this.map;
    if (!m || !m.fog.enabled) return null;
    const at = this.glidingAt();
    const list = Vision.sights(at ? { ...m, layers: m.layers.map((l) => (at.has(l.id) ? { ...l, ...at.get(l.id) } : l)) } : m); // with walls: line of sight; without: a circle around each party light
    return list.length ? list : null;
  }
  composeFog() {
    const out = this.fogEl;
    const f = this.map && this.map.fog;
    if (!f || !f.enabled || !this.fogOps) { this.stats.sight = 0; if (this.map) this.unseenChanged(this.markUnseen(null)); return; }
    const sights = this.liveSights();
    this.unseenChanged(this.markUnseen(sights));
    const dim = f.base === 'clear' ? 0 : (this.map.vision && this.map.vision.dim) ?? 0.5; // (YE3: after Reveal all the whole map is bright, also with a party on it)
    const sig = `${this.fogSig}|${f.base}|${dim}|${sights ? sights.map((x) => `${x.eye.x.toFixed(3)},${x.eye.y.toFixed(3)},${ptsSum(x.pts)},${x.lit ? x.lit.map(ptsSum).join('.') : '-'}`).join(';') : 'none'}|${this.map.walls.length}`; // (audit 25 Dec 2026: the shapes themselves, not only how many points they have: a light moved or made bigger kept its old lit patch in the fog)
    if (sig === this.sightSig) return;
    this.sightSig = sig;
    // 4.4: put together off screen, then copied with the soft edge drawn into the picture (it used to be a CSS blur,
    // worked out anew for every frame the map moved)
    const c = this.fogMix || (this.fogMix = document.createElement('canvas'));
    if (c.width !== out.width || c.height !== out.height) { c.width = out.width; c.height = out.height; }
    this.composeFogInto(c, sights, dim);
    const o = out.getContext('2d');
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = 'copy';
    o.filter = `blur(${FOG_BLUR * FOG_SCALE}px)`;
    o.drawImage(c, 0, 0);
    o.filter = 'none';
    o.globalCompositeOperation = 'source-over';
  }
  composeFogInto(c, sights, dim) {
    const ctx = c.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.fogOps, 0, 0);
    if (this.gm) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = GM_FOG_TINT; ctx.fillRect(0, 0, c.width, c.height); } // (YE13: on the GM screen covered ground is cool blue, explored ground stays grey)
    ctx.globalCompositeOperation = 'source-over';
    this.stats.sight = sights ? sights.length : 0;
    if (!sights) return;
    // the party's view, as a mask
    const mask = this.sightMask || (this.sightMask = document.createElement('canvas'));
    if (mask.width !== c.width || mask.height !== c.height) { mask.width = c.width; mask.height = c.height; }
    const mc = mask.getContext('2d');
    mc.setTransform(1, 0, 0, 1, 0, 0);
    mc.clearRect(0, 0, mask.width, mask.height);
    const sc = this.fogCtx('cover', mask);
    for (const x of sights) this.drawSight(sc, x.pts, x.lit);
    // seen right now: no fog at all
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask, 0, 0);
    // explored but out of sight: dimmed, under the fog that still covers the rest
    if (dim > 0) {
      const dc = this.dimC || (this.dimC = document.createElement('canvas'));
      if (dc.width !== c.width || dc.height !== c.height) { dc.width = c.width; dc.height = c.height; }
      const d2 = dc.getContext('2d');
      d2.setTransform(1, 0, 0, 1, 0, 0);
      d2.globalCompositeOperation = 'copy';
      d2.fillStyle = `rgba(0,0,0,${dim})`;
      d2.fillRect(0, 0, dc.width, dc.height);
      d2.globalCompositeOperation = 'destination-out';
      d2.drawImage(mask, 0, 0);
      d2.globalCompositeOperation = 'source-over';
      ctx.globalCompositeOperation = 'destination-over';
      ctx.drawImage(dc, 0, 0);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // the fog a state brings is remembered at once, also when its map is only shown later (table.js, under a cover)
  static keepFog(map) { if (map && map.fog) FogCache.set(map.id, map.fog); }
  // A map arrived without its fog (a message was missed): ask for a full state once.
  static needResync() {
    if (SceneView._resyncing) return;
    SceneView._resyncing = true;
    setTimeout(async () => {
      try { const s = await window.ts.state(); if (SceneView.onResync) SceneView.onResync(s); } finally { SceneView._resyncing = false; }
    }, 0);
  }

  // Apply a fog delta to the shared cache once, then redraw every view showing that map.
  static fogDelta(d, views) {
    const f = FogCache.get(d.mapId);
    const wasOn = !!(f && f.enabled);
    if (f) {
      if (d.op) { if (!d.off) f.enabled = true; f.ops.push(d.op); } // (YE2: off, a reveal kept while the fog stays off)
      if (d.stroke) {
        let op = f.ops.find((o) => o.id === d.stroke.id);
        const dabs = d.stroke.polys;
        if (!op) { op = { id: d.stroke.id, mode: d.stroke.mode, shape: dabs ? 'dabs' : 'brush', r: d.stroke.r, ...(dabs ? { polys: [] } : { pts: [] }) }; f.ops.push(op); }
        if (dabs) op.polys.push(...dabs); else op.pts.push(...d.stroke.pts);
      }
    }
    // fog that was off has no covered base drawn yet: draw it all
    for (const v of views) if (v && v.map && v.map.id === d.mapId) { if (wasOn) v.drawFogDelta(d); else v.renderFog(true); }
  }

  // =====================================================================
  // Effects, lights, spells and weather (canvas, animated)
  // =====================================================================
  fxPos(f) {
    if (f.attachTo) { const t = this.token(f.attachTo); if (t) { const c = this.travelCorr(t); return { x: t.x + c[0], y: t.y + c[1] }; } }
    return { x: f.x, y: f.y };
  }
  // which way an effect faces (degrees); carried by a token, it turns with the token
  facing(f) {
    let a = f.angle ?? 0;
    if (f.attachTo) { const t = this.token(f.attachTo); if (t) a += t.rotation || 0; }
    return a;
  }

  spanOf(l) { const g = this.map.grid; return Geom.tokenSpan(g, l.size || 1) * (g.size || 1); } // (how wide a token is, in map inches; its picture: times picOf)
  spellGeom(sp) {
    const g = this.map.grid;
    let at = null; let tokenR = 0;
    if (sp.attachTo) {
      const t = this.token(sp.attachTo);
      if (t) { const c = this.travelCorr(t); at = { x: t.x + c[0], y: t.y + c[1], size: t.size || 1 }; /* (27 Dec 2026: on a travelling map with its token, as a light it carries) */ tokenR = this.spanOf(t) / 2; }
    }
    const key = JSON.stringify([g.type, g.size, g.angle, g.ox, g.oy, sp.shape, sp.x, sp.y, sp.angle, sp.size, sp.width, at && at.x, at && at.y, tokenR]);
    let e = this.geoCache.get(sp.id);
    if (!e || e.key !== key) {
      const tpl = Geom.template(g, sp, at, tokenR);
      e = { key, tpl, cells: Geom.affected(g, tpl) };
      this.geoCache.set(sp.id, e);
    }
    return e;
  }
  spellAt(x, y) {
    if (!this.map) return null;
    for (let i = this.map.spells.length - 1; i >= 0; i--) {
      const sp = this.map.spells[i];
      if (this.spellGeom(sp).tpl.contains(x, y)) return sp.id;
    }
    return null;
  }
  setGhost(sp, at = null, tokenR = 0) {
    if (sp && this.map) {
      const tpl = Geom.template(this.map.grid, sp, at, tokenR);
      this.ghost = { sp, geo: { tpl, cells: Geom.affected(this.map.grid, tpl) } };
    } else this.ghost = null;
    if (this.map) this.drawSpells(Date.now());
    this.updateAnimation();
  }
  selectSpell(id) { this.selectedSpell = id; this.labelSig = ''; this.renderLabels(); this.drawSpells(Date.now()); }
  selectFx(id) { this.selectedFx = id; this.selectedFxs = new Set(); this.handleSig = ''; this.renderHandles(); }
  // XA7: several effects picked at once (Shift-click, a box): each shows as picked
  selectFxs(ids) { this.selectedFx = null; this.selectedFxs = new Set(ids || []); this.handleSig = ''; this.renderHandles(); this.redrawSoon(); }
  fxPicked(id) { return id === this.selectedFx || this.selectedFxs.has(id); }
  get fxPickSig() { return this.selectedFxs.size ? [...this.selectedFxs].join() : this.selectedFx || ''; }
  // Beta 3.64: the GM sees where every painted area ends while Effects → Elements is open. which: null (none), or a
  // test for the areas to outline; hover: the area a click would pick
  setAreas(which) { this.areasOf = which || null; this.edgeSig = ''; this.drawEdges(); }
  hoverFx(id) { if ((this.hoverArea || null) === (id || null)) return; this.hoverArea = id || null; this.drawEdges(); }
  // (YE30) a light pointed at in Layers: a ring round its reach on the GM's map, gone when the mouse leaves the row
  peekLight(id) {
    if (this.peekEl) { this.peekEl.remove(); this.peekEl = null; }
    const f = id && this.map ? this.map.fx.find((x) => x.id === id) : null;
    if (!f || !this.gm) return;
    const p = this.fxPos(f); const at = this.mapToPx(p.x, p.y);
    const d = Math.max(24, 2 * Geom.ftToIn(this.map.grid, Math.max(f.dim || 0, f.bright || 0)) * this.ppi * this.v.zoom);
    this.peekEl = div('sv-light-ring on sv-peek');
    Object.assign(this.peekEl.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${d}px`, height: `${d}px` });
    this.handlesEl.after(this.peekEl);
  }
  // the painted areas under a point (map units), the smallest first
  // GM overlays use the original ids. Keep UI offsets out of the saved scene.
  editEffects() {
    const t = this.trv;
    if (!t || !this.gm || this.gOn || Travel.moving(t.tr)) return this.map.fx;
    const key = this.trvSig;
    if (this.editCache?.src === this.map.fx && this.editCache.key === key) return this.editCache.items;
    const items = [];
    for (const f of this.map.fx) {
      const picture = Travel.inBox(f);
      const q = Travel.refOf(f);
      if (!q || (!picture && !Travel.fxGround(f))) { items.push(f); continue; }
      const d = picture ? [-t.s[0], -t.s[1]] : this.travelWrap(q);
      const copies = picture ? t.J.flatMap((j) => t.Jo.map((k) => t.ax ? [k * t.L[0], j * t.L[1]] : [j * t.L[0], k * t.L[1]]))
        : [[0, 0], ...this.travelKs([q[0] + d[0], q[1] + d[1]], Math.max(t.L[0], t.L[1]))];
      for (const [x, y] of copies) items.push(Travel.shiftFx(f, x + d[0], y + d[1]));
    }
    this.editCache = { src: this.map.fx, key, items };
    return items;
  }
  editPaused() { return this.trv && this.gm && !this.gOn && !Travel.moving(this.trv.tr); }
  routeBounds() {
    const t = this.trv, b = this.bgBox();
    if (!t || !b) return null;
    return [0, 1].map((i) => {
      const start = (i ? b.y : b.x) - t.s[i], len = i ? b.h : b.w, n = (i === t.ax || t.cross) ? 2 : 0;
      return [start - n * len, start + (n + 1) * len];
    });
  }
  areasAt(x, y, test) {
    if (!this.map) return [];
    if (this.editPaused()) {
      const hits = new Map();
      for (const f of this.editEffects()) if (f.kind === 'region' && (!test || test(f)) && FX.hits(f, x, y)) hits.set(f.id, f);
      return [...hits.values()].sort((a, b) => FX.areaOf(a, 'pick') - FX.areaOf(b, 'pick')).map((f) => this.map.fx.find((o) => o.id === f.id));
    }
    const s = this.trv ? this.trv.s : null; // (travel maps: the picture's own painted effects lie in the ground's frame)
    return this.map.fx.filter((f) => f.kind === 'region' && (!test || test(f)) && (s && Travel.inBox(f) ? FX.hits(f, x + s[0], y + s[1]) : FX.hits(f, x, y))).map((f) => [f, FX.areaOf(f, 'pick')]).sort((a, b) => a[1] - b[1]).map((e) => e[0]);
  }
  drawEdges() {
    const c = this.cv.edge;
    const list = this.gm && this.map && this.areasOf ? this.editEffects().filter((f) => f.kind === 'region' && (f.strokes || []).length && this.areasOf(f)) : [];
    if (!list.length) { if (!c.empty) clearCanvas(c); showLayer(c, false); this.edgeSig = ''; return; }
    const sig = JSON.stringify([list.map((f) => [f.id, f.preset, FX.strokeSig(f), !!f.hidden, f.sign ? f.sign.q : 0]), this.v, this.ppi, c.el.width, c.el.height, this.R, this.fxPickSig, this.hoverArea, this.trvSig]);
    if (sig === this.edgeSig) return;
    this.edgeSig = sig;
    showLayer(c, true);
    const ctx = startCanvas(c);
    this.mapXform(ctx, c.res);
    const fam = (f) => { const e = FXDATA.ELEMENTS.find((x) => x.kind === 'region' && x.id === f.preset); const m = e && FXDATA.FAMILIES.find((x) => x.id === e.family); return m ? m.color : '#96beff'; };
    for (const f of list) {
      const on = this.fxPicked(f.id); const hov = f.id === this.hoverArea;
      if (f.sign) { // (7 Dec 2026) a sign of letters: the box its four corners span
        const m = ctx.getTransform(); const q = f.sign.q; const col = on ? '#ffd27a' : fam(f);
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath();
        for (let i = 0; i < 8; i += 2) ctx[i ? 'lineTo' : 'moveTo'](m.a * q[i] + m.c * q[i + 1] + m.e, m.b * q[i] + m.d * q[i + 1] + m.f);
        ctx.closePath();
        if (on || hov) { ctx.globalAlpha = on ? 0.08 : 0.12; ctx.fillStyle = col; ctx.fill(); }
        ctx.globalAlpha = on || hov ? 1 : f.hidden ? 0.4 : 0.75; ctx.strokeStyle = col; ctx.lineWidth = on || hov ? 2.5 : 1.5; ctx.setLineDash(on ? [] : [7, 5]); ctx.stroke();
        ctx.restore(); continue;
      }
      FX.edge(ctx, f, { color: on ? '#ffd27a' : fam(f), w: on || hov ? 2.5 : 1.5, alpha: on || hov ? 1 : f.hidden ? 0.4 : 0.75, fill: on ? 0.1 : hov ? 0.14 : 0 });
    }
  }
  // 'all' (Effects tool), 'party' (only party lights, for the select tool) or false
  setHandles(on) {
    if (this.showHandles === on) return;
    this.showHandles = on;
    this.handlesEl.innerHTML = '';
    this.handleSig = '';
    this.renderHandles();
    if (this.map && this.map.fx.some((f) => f.preset === 'roof')) this.redrawSoon(); // (Beta 3.1: the Roof tint comes and goes with the Effects tool)
  }

  // ---------- animated assets: video or frame sheet (2.3) ----------
  // the asset as a picture or a video (an animation not baked yet)
  assetMedia(n, l) {
    clearTimeout(n.wait); n.wait = 0;
    const m = makeMedia(l.kind, l.url, l.kind === 'video' ? this.videoOn() && !n.off : this.playing);
    m.addEventListener('error', () => { this.broken.add(l.id); this.emit('broken'); });
    m.addEventListener(l.kind === 'video' ? 'loadedmetadata' : 'load', () => {
      if (n.media !== m) return;
      n.nw = m.videoWidth || m.naturalWidth;
      n.nh = m.videoHeight || m.naturalHeight;
      const cur = this.layerOf(n.id);
      if (cur) this.updateNode(cur, n);
      this.picSync();
      this.emit('render');
    });
    n.media = m;
    n.el.appendChild(m);
    const cur = this.layerOf(n.id);
    if (cur) this.updateNode(cur, n);
  }
  // how sharp a sheet this asset needs: its size on the TV in screen pixels
  animTier(l) {
    const px = (l.w || 1) * Math.max(1, l.stretch || 1) * this.v.zoom * this.ppi * ((this.view && this.view.dpr) || 1); // (stretched long: as sharp as its longer side needs)
    return [128, 256, 384, 512, 768, 1024].find((t) => t >= px * 0.9) || 1024; // (4.8: up to 1024)
  }
  wantSheet(n, l) {
    if (!n.anim || typeof AnimCache !== 'object' || AnimCache.videosOnly) return;
    const tier = this.animTier(l);
    n.asked = Math.max(n.asked || 0, tier);
    AnimCache.get(n.path, tier).then((en) => {
      if (n.dead || this.nodes.get(n.id) !== n) return;
      if (en && en.ready && en !== n.sheet && (!n.sheet || en.tier >= n.sheet.tier)) {
        const cur = this.map && this.map.layers.find((x) => x.id === n.id);
        this.useSheet(n, en, cur || l);
      } else if (!en && !n.sheet && !n.media) this.assetMedia(n, l); // not baked yet: the video plays meanwhile
    });
  }
  // a sheet came (or a sharper one): the video goes, a canvas shows the frames
  useSheet(n, en, l) {
    clearTimeout(n.wait); n.wait = 0;
    if (n.media && n.media.tagName === 'VIDEO') { n.media.pause(); n.media.removeAttribute('src'); n.media.load(); n.media.remove(); }
    else if (n.media && n.media !== n.frameCv) n.media.remove();
    if (n.sheet !== en) { AnimCache.drop(n.sheet); AnimCache.hold(en); }
    n.sheet = en;
    const m = en.meta;
    if (!n.frameCv) { n.frameCv = this.newCanvas('sv-aframe'); n.fctx = null; }
    if (n.frameCv.width !== m.fw || n.frameCv.height !== m.fh) { n.frameCv.width = m.fw; n.frameCv.height = m.fh; }
    if (!n.frameCv.parentNode) n.el.appendChild(n.frameCv);
    n.media = n.frameCv;
    n.nw = m.sw; n.nh = m.sh;
    let hsh = 0; for (const ch of String(n.id)) hsh = (hsh * 31 + ch.charCodeAt(0)) | 0;
    n.hash = Math.abs(hsh);
    // copies of the same torch do not flicker in step (a long one: within one piece, so they share the pieces kept)
    n.phase = n.hash % (en.whole ? m.n : (m.per || m.n));
    n.lightNext = 0;
    n.frame = -1; n.sframe = -1;
    this.baked.add(n);
    this.broken.delete(n.id);
    if (l) this.updateNode(l, n);
    this.drawBakedNode(n, this.freezeAt || Date.now(), true);
    this.updateBaked();
    this.emit('render');
  }
  // the shadow canvas of a baked asset, at the frame's place; false while its shadow is still being worked out
  placeShadow(n, l, w, turn, st = 1) {
    const sh = l.shadow ? AnimCache.shadow(n.sheet) : null;
    if (!sh) { if (n.shadowCv) n.shadowCv.style.display = 'none'; return false; }
    if (!n.shadowCv) { n.shadowCv = this.newCanvas('sv-ashadow'); n.sctx = null; }
    if (n.shadowCv.width !== sh.cw || n.shadowCv.height !== sh.ch) { n.shadowCv.width = sh.cw; n.shadowCv.height = sh.ch; n.sframe = -1; }
    if (n.shadowCv.parentNode !== n.el) n.el.insertBefore(n.shadowCv, n.el.firstChild);
    if (n.shadowCv.style.display === 'none') n.sframe = -1;
    const k = w / sh.fw; // window pixels per shadow pixel
    const ky = k * st;   // (Beta 3.10: a stretched asset's shadow takes its shape)
    Object.assign(n.shadowCv.style, {
      display: '', left: `${round3(w * 0.05 - sh.pad * k)}px`, top: `${round3(w * 0.08 - sh.pad * ky)}px`,
      width: `${round3(sh.cw * k)}px`, height: `${round3(sh.ch * ky)}px`, transform: turn,
    });
    if (n.sframe < 0) this.drawBakedNode(n, this.freezeAt || Date.now(), true);
    return true;
  }
  // ---------- (review 14 Dec 2026, point 17) Bob ----------
  // The whole asset element moves (its picture, the CSS drop-shadow on it, a baked asset's shadow canvas inside it), so
  // the graphics card moves what was drawn once: the shadow is not worked out again. At a degree or two the shadow
  // turning along with the picture is not to be seen. The drift goes along the asset's own length and across it.
  bobOf(n, l, w) {
    const tmo = l.goes && TMO[l.tmo] && !l.tmoOff ? l.tmo : null; // (17 Dec 2026: a travel asset's motion, on top of its idle bob; ‖ on its tile pauses it)
    if (!tmo && n.bob && n.bob.tmo) this.riderRock(n.bob.id, 0, 1); // (its riders stand still again)
    if (l.motion === 'bob' || tmo) {
      if (n.bobPh == null) { let hs = 0; for (const ch of String(l.id)) hs = (hs * 31 + ch.charCodeAt(0)) | 0; n.bobPh = (Math.abs(hs) % 1000) / 1000 * Math.PI * 2; }
      const k = Number(l.motionK); n.bob = { k: Number.isFinite(k) ? Math.min(1, Math.max(0.1, k)) : 0.5, w, tall: !!(n.nw && n.nh > n.nw * 1.02), rot: ((l.rotation || 0) * Math.PI) / 180, idle: l.motion === 'bob', tmo, all: !!l.tmoAll, amp: Number.isFinite(l.tamp) ? l.tamp : 1, air: !!(tmo && TMO[tmo].air), sh: Number.isFinite(l.tsh) ? l.tsh : 0.5, id: l.id };
      this.bobs.add(n);
      this.updateBob(n);
    } else if (n.bob) { n.bob = null; this.bobs.delete(n); n.el.style.transform = ''; n.el.style.willChange = ''; this.updateBob(); }
  }
  bobCalm() { return !!(this.calmMq && this.calmMq.matches); }
  // how much a travel asset's motion shows: the map's speed now against its set speed (it eases with Go and Halt); a
  // round of a fight sliding the ground: all of it
  travelAmp() {
    const t = this.trv; if (!t) return 0; const tr = t.tr;
    if (tr.slide) return Travel.moving(tr) ? 1 : 0;
    const sp = (tr.sq || 0) / Travel.ROUND_S; if (!(sp > 0)) return 0;
    const v = Travel.vel(tr); return Math.min(1, Math.hypot(v[0], v[1]) / sp);
  }
  // (17 Dec 2026, Glinn: the tokens must go with the boat's bobbing) the tokens standing on a travel asset go with its
  // whole movement (its sway, its surge, its turn about its middle, its size), so they stay on the deck; they lean a
  // third as much themselves. bounce: how far they hop up now (Lumber)
  riderMove(id, tx, ty, rot, sc, bounce = 0) {
    const m = this.map; if (!m) return;
    const a = m.layers.find((x) => x.id === id); if (!a) return;
    const oa = this.trv ? this.travelOff(a) : [0, 0]; const ppi = this.ppi;
    const ax = (a.x + oa[0]) * ppi; const ay = (a.y + oa[1]) * ppi;
    const r = (rot * Math.PI) / 180; const c = Math.cos(r) * sc; const s = Math.sin(r) * sc;
    const tilt = Math.abs(rot) > 0.01 ? `${(rot * 0.33).toFixed(3)}deg` : '';
    for (const l of m.layers) {
      if (l.role !== 'token' || l.ride !== id || !Travel.rides(l)) continue;
      const n = this.nodes.get(l.id); if (!n || !n.box) continue;
      let val = ''; let tl = tilt; n.rock = null; // (rock: for the cut in its aura)
      if (!(this.holds && this.holds.has(l.id))) { // (one in the hand goes with the hand)
        const ot = this.trv ? this.travelOff(l) : [0, 0];
        const rx = (l.x + ot[0]) * ppi - ax; const ry = (l.y + ot[1]) * ppi - ay;
        const dx = tx + (rx * c - ry * s) - rx; const dy = ty + (rx * s + ry * c) - ry - bounce;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) val = `${dx.toFixed(2)}px ${dy.toFixed(2)}px`;
        if (val || tl) n.rock = [dx / ppi, dy / ppi, rot * 0.33];
      } else tl = '';
      if (n.box.style.translate !== val) n.box.style.translate = val;
      if (n.box.style.rotate !== tl) n.box.style.rotate = tl;
      if (n.box.style.scale) n.box.style.scale = '';
    }
  }
  riderRock(id) { this.riderMove(id, 0, 0, 0, 1); } // (still again)
  // (17 Dec 2026, Glinn: "a slider for how deep down the shadow is") a flyer's shadow on the ground below it: further
  // off and softer the higher it is, as deep as its Shadow depth
  airShadow(n, b, h) {
    const w = b.w; const d = this.skyFarOn ? 0 : b.sh; // (18 Dec 2026, Flying high: its shadow lies far below, drawn there)
    const off = Math.round(w * (0.03 + 0.25 * h) * d); const blur = Math.round(w * (0.012 + 0.028 * h));
    const al = ((0.82 - 0.3 * h) * Math.min(1, 0.4 + d)).toFixed(2);
    const f = d > 0 ? `${n.baseFilter || ''} drop-shadow(${Math.round(off * 0.55)}px ${off}px ${blur}px rgba(0, 0, 0, ${al}))`.trim() : n.baseFilter || '';
    if (n.el.style.filter !== f) n.el.style.filter = f;
  }

  // its loop runs while this view plays and something bobs; otherwise they stand at the moment's pose, or (Windows
  // animations off) at rest
  updateBob(one) {
    const calm = this.bobCalm();
    const on = this.bobs.size > 0 && !this.dead && this.playing && !this.freezeAt && !this.bakedStill() && !calm;
    if (on && !this.bobRaf) this.bobRaf = requestAnimationFrame(this.bobLoop);
    if (!on && this.bobRaf) { cancelAnimationFrame(this.bobRaf); this.bobRaf = 0; }
    if (calm) { for (const n of this.bobs) if (n.el.style.transform) { n.el.style.transform = ''; n.el.style.willChange = ''; if (n.bob && n.bob.tmo) this.riderRock(n.bob.id); } return; }
    const t = (this.freezeAt || Date.now()) / 1000 - T0;
    if (one) this.bobDraw(one, t); else if (!on) for (const n of this.bobs) this.bobDraw(n, t);
  }
  bobDraw(n, t) {
    const b = n.bob; if (!b) return;
    const p = b.idle ? bobPose(t, n.bobPh, b.k) : { rot: 0, ax: 0, ay: 0, sc: 1 };
    let hq = 0.5; let bounce = 0;
    if (b.tmo) { // (17 Dec 2026) a travel asset's motion: as strong as the map is fast (it comes and goes with Go and Halt), or always
      const k = (b.all ? 1 : this.travelAmp()) * b.amp; const q = k > 0.002 ? travelPose(t, n.bobPh, b.tmo) : null; // (amp: its Strength)
      if (q) { p.rot += q.rot * k; p.ax += q.ax * k; p.ay += q.ay * k; p.sc *= 1 + (q.sc - 1) * k; if (q.h != null) hq = 0.5 + (q.h - 0.5) * Math.min(1, k); if (q.bounce) bounce = q.bounce * k; }
    }
    // (17 Dec 2026, Glinn's upright boat turned to the way) the surge goes along the hull: an upright picture's length is
    // its height, its bow its top
    const bl = b.tall ? (b.w * n.nh) / n.nw : b.w; const dx = b.tall ? p.ay * bl : p.ax * bl; const dy = b.tall ? -p.ax * bl : p.ay * bl; const c = Math.cos(b.rot); const s = Math.sin(b.rot);
    const tx = dx * c - dy * s; const ty = dx * s + dy * c;
    n.el.style.willChange = 'transform';
    n.el.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${p.rot.toFixed(3)}deg) scale(${p.sc.toFixed(4)})`;
    n.pose = [tx, ty, p.rot, p.sc]; // (its glow goes with it, skyGlows)
    if (b.air) this.airShadow(n, b, hq);
    if (b.tmo) this.riderMove(b.id, tx, ty, p.rot, p.sc, bounce * b.w * 0.015); // (Glinn: the riders go with all of it, they stay on the deck)
    this.bobT = t;
  }
  bobLoop(ms) {
    this.bobRaf = 0;
    if (this.dead || !this.bobs.size || !this.playing || this.freezeAt || this.bakedStill() || this.bobCalm()) return;
    this.bobRaf = requestAnimationFrame(this.bobLoop);
    const gap = this.gm && this.fxMode !== 'smooth' ? this.previewGap(false) : BOB_GAP; // (the GM screen: as its effects, about 12 a second on Lighter)
    if (ms - this.bobLast < gap) return;
    this.bobLast = ms;
    const t = Date.now() / 1000 - T0;
    for (const n of this.bobs) if (n.el.style.display !== 'none') this.bobDraw(n, t);
    this.stats.bobs = this.bobs.size;
  }
  static bobPose(t, ph, k) { return bobPose(t, ph, k); } // (for the self-test)
  dropSheet(n) {
    clearTimeout(n.wait); n.wait = 0;
    if (n.sheet && typeof AnimCache === 'object') AnimCache.drop(n.sheet);
    n.sheet = null;
    this.baked.delete(n);
  }
  // (YD17) on the TV a token shown or hidden fades (with a slight scale) instead of blinking; one put there with the
  // map, or there from the start, just stands. The first state of a node only sets it.
  // (14 Dec 2026) its name tag and condition marks (the tag box) fade with it, and go with it once hidden
  tokFade(n, hide) {
    const el = n.el; const was = n.fadeHid;
    n.fadeHid = hide;
    const tb = n.tagBox;
    const stop = () => { if (n.fade) { n.fade.cancel(); n.fade = null; } if (n.fadeTag) { n.fadeTag.cancel(); n.fadeTag = null; } };
    // (15 Dec 2026, Floors: noTokFade, a view that is only copied from. A token fading there was copied at full strength)
    if (was === undefined || was === hide || this.noTokFade || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { if (was !== hide) stop(); if (!n.fade) el.style.display = hide ? 'none' : ''; return; }
    stop();
    el.style.display = '';
    const k = { duration: 280, easing: hide ? 'ease-in' : 'ease-out' };
    const a = el.animate(hide ? [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.85' }] : [{ opacity: 0, scale: '0.85' }, { opacity: 1, scale: '1' }], k);
    n.fade = a;
    if (tb) n.fadeTag = tb.animate(hide ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], k);
    a.onfinish = () => { if (n.fade !== a) return; n.fade = null; n.fadeTag = null; if (n.fadeHid) { el.style.display = 'none'; if (tb) tb.style.display = 'none'; } };
  }
  tokFadeOut(n) {
    if (n.fade) { n.fade.cancel(); n.fade = null; }
    if (n.fadeTag) { n.fadeTag.cancel(); n.fadeTag = null; }
    if (!n.el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.dropNode(n); return; }
    n.el.style.pointerEvents = 'none';
    const k = { duration: 280, easing: 'ease-in' };
    if (n.tagBox) n.tagBox.animate([{ opacity: 1 }, { opacity: 0 }], k);
    n.el.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.85' }], k).onfinish = () => this.dropNode(n);
  }
  dropNode(n) {
    n.dead = true; this.travelGhosts(n, []);
    this.dropSheet(n);
    this.bobs.delete(n);
    if (this.io && n.anim) this.io.unobserve(n.el);
    if (n.media && n.media.tagName === 'VIDEO') { n.media.pause(); n.media.removeAttribute('src'); n.media.load(); }
    n.el.remove();
    if (n.tagBox) n.tagBox.remove();
  }
  // back to a video (the benchmark's "as videos" half)
  unbake(n, l) {
    this.dropSheet(n);
    for (const c of [n.frameCv, n.shadowCv]) if (c) c.remove();
    n.frameCv = null; n.fctx = null; n.shadowCv = null; n.sctx = null; n.media = null; n.asked = 0;
    this.assetMedia(n, l);
  }
  // a sheet was baked (or its shadow is done): the assets with that file take it
  onSheet(path, what) {
    if (!this.map) return;
    if (what === 'mode') { // animations as videos for a while, or baked again
      for (const n of [...this.nodes.values()]) {
        if (!n.anim || n.dead) continue;
        const l = this.map.layers.find((x) => x.id === n.id);
        if (!l) continue;
        if (AnimCache.videosOnly) { if (n.sheet || !n.media) this.unbake(n, l); } else { n.asked = 0; this.wantSheet(n, l); }
      }
      this.updateBaked();
      return;
    }
    for (const n of this.nodes.values()) {
      if (!n.anim || n.path !== path || n.dead) continue;
      const l = this.map.layers.find((x) => x.id === n.id);
      if (!l) continue;
      if (what === 'shadow') { if (n.sheet) this.updateNode(l, n); } else { n.asked = 0; this.wantSheet(n, l); }
    }
  }
  // assets off the screen rest (the TV: off the table; the GM screen: out of the window)
  onSeen(list) {
    for (const en of list) {
      const n = this.nodes.get(en.target.dataset.id);
      if (!n || n.el !== en.target) continue;
      const off = !en.isIntersecting;
      if (off === !!n.off) continue;
      n.off = off;
      if (n.media && n.media.tagName === 'VIDEO') { if (!off && this.videoOn() && !this.freezeAt) n.media.play().catch(() => {}); else if (off) n.media.pause(); }
      if (!off && n.sheet) { n.frame = -1; n.sframe = -1; this.drawBakedNode(n, this.freezeAt || Date.now(), true); }
    }
    this.updateBaked();
  }
  // Smooth, Light (about 12 frames a second) or Still (the first frame): how the GM screen draws them
  // Prototype 19: effects on the GM screen: 'smooth' (every frame), 'light' (about 12 a second), 'still' (drawn when
  // something changes, standing still in between). The TV always plays them at full speed.
  setFxMode(mode) {
    const m = ['smooth', 'light', 'still', '20', '30'].includes(mode) ? mode : 'light';
    if (m === this.fxMode) return;
    this.previewTime = null; this.fxMode = m; this.nextScene = this.nextTree = 0;
    this.updateAnimation();
    this.redrawSoon();
  }
  setAnimMode(mode) {
    const m = ['smooth', 'light', 'still', '20', '30'].includes(mode) ? mode : 'light';
    if (m === this.animMode) return;
    this.animMode = m;
    for (const n of this.baked) n.frame = -1;
    this.updateBaked();
  }
  animInfo() {
    const all = [...this.nodes.values()].filter((n) => n.role === 'asset' && n.anim);
    const vids = all.filter((n) => n.media && n.media.tagName === 'VIDEO');
    return {
      animated: all.length, baked: all.filter((n) => n.sheet).length, videos: vids.length, playing: vids.filter((n) => !n.media.paused).length,
      off: all.filter((n) => n.off).length, shadows: all.filter((n) => n.shadowCv && n.shadowCv.style.display !== 'none').length,
      tiers: all.filter((n) => n.sheet).map((n) => n.sheet.tier), draws: this.stats.bakedDraws || 0, running: !!this.bakedRaf, mode: this.animMode,
      fps: all.filter((n) => n.sheet).map((n) => n.sheet.meta.fps), blended: 0, streamed: all.filter((n) => n.sheet && !n.sheet.whole).length, drawMode: this.drawMode || 'gpu',
      cssShadow: all.filter((n) => /drop-shadow/.test(n.el.style.filter)).length,
    };
  }
  bakedStill() { return this.stillVideo || (this.gm && this.animMode === 'still'); }
  // 2.5: the frames drawn by the processor ('cpu') or the graphics card ('gpu', the default): Options → Performance
  newCanvas(cls) { const c = document.createElement('canvas'); c.className = cls; return c; }
  ctxOf(c) { return c.getContext('2d', { willReadFrequently: this.drawMode === 'cpu', alpha: true }); }
  setDrawMode(mode) {
    const m = mode === 'cpu' ? 'cpu' : 'gpu';
    if (m === (this.drawMode || 'gpu')) return;
    this.drawMode = m;
    // a canvas keeps how it was first drawn: new ones
    for (const n of this.baked) {
      for (const k of ['frameCv', 'shadowCv']) {
        const old = n[k];
        if (!old) continue;
        const c = this.newCanvas(old.className); c.width = old.width; c.height = old.height; c.style.cssText = old.style.cssText;
        old.replaceWith(c); n[k] = c;
        if (k === 'frameCv') { n.media = c; n.fctx = null; } else n.sctx = null;
      }
      n.frame = -1; n.sframe = -1;
      this.drawBakedNode(n, this.freezeAt || Date.now(), true);
    }
  }
  // where in its loop an asset is
  bakedFrame(n, now) {
    const m = n.sheet.meta;
    if (this.bakedStill()) return n.phase % m.n;
    return (Math.floor((now / 1000) * m.fps) + n.phase) % m.n;
  }
  // one frame of a piece onto a canvas (cell j of the piece's grid)
  blit(ctx, img, cols, cw, ch, j) {
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(img, (j % cols) * cw, Math.floor(j / cols) * ch, cw, ch, 0, 0, cw, ch);
  }
  drawBakedNode(n, now, force) {
    const en = n.sheet;
    if (!en || !en.ready) return;
    const m = en.meta;
    const per = m.per || m.n;
    const i = this.bakedFrame(n, now);
    const p = Math.floor(i / per); const j = i % per;
    if (i !== n.frame || force) {
      const img = AnimCache.piece(en, p);
      if (img) { // (a piece still on its way: the frame shown stays a moment)
        n.frame = i;
        const ctx = n.fctx || (n.fctx = this.ctxOf(n.frameCv));
        this.blit(ctx, img, m.cols, m.fw, m.fh, j);
        if (n.ghosts) for (const g of n.ghosts) { const c = g.querySelector('canvas.sv-aframe'); const x = c && (c._x || (c._x = c.getContext('2d'))); if (x) { x.clearRect(0, 0, c.width, c.height); x.drawImage(n.frameCv, 0, 0); } }
        this.stats.bakedDraws = (this.stats.bakedDraws || 0) + 1;
        if (this.am) this.amTick(n);
      }
    }
    if (n.shadowCv && n.shadowCv.style.display !== 'none' && (i !== n.sframe || force)) {
      const sc = AnimCache.shadowPiece(en, p);
      const g = AnimCache.shadow(en);
      if (sc && g) {
        n.sframe = i;
        const ctx = n.sctx || (n.sctx = this.ctxOf(n.shadowCv));
        this.blit(ctx, sc, m.cols, g.cw, g.ch, j);
      }
    }
  }
  // the sheets' own clock: runs while this view plays and something baked is on the screen
  updateBaked() {
    let any = false;
    for (const n of this.baked) if (!n.off) { any = true; break; }
    const on = any && this.playing && !this.freezeAt && !this.bakedStill();
    if (on && !this.bakedRaf) this.bakedRaf = requestAnimationFrame(this.bakedLoop);
    if (!on && this.bakedRaf) { cancelAnimationFrame(this.bakedRaf); this.bakedRaf = 0; }
    if (!on) { const now = this.freezeAt || Date.now(); for (const n of this.baked) if (!n.off) this.drawBakedNode(n, now); }
    this.updateBob(); // (point 17: the bobbing assets rest and go on with the sheets)
  }
  bakedLoop(ms) {
    this.bakedRaf = 0;
    if (!this.playing || this.freezeAt || this.bakedStill() || !this.baked.size) return;
    this.bakedRaf = requestAnimationFrame(this.bakedLoop);
    // Stagger the assets on the GM screen. The TV uses one clock for all its sheets.
    // over the frames instead of all of them at once (2.5: bursts like that could hold up the TV)
    if (!this.gm && !this.frameDue(ms, 'nextBaked', this.lastBaked, this.frameGap)) return;
    this.lastBaked = ms;
    const light = this.gm && this.animMode !== 'smooth';
    const interval = 1000 / (Number(this.animMode) || 12);
    const now = Date.now();
    let shown = 0;
    for (const n of this.baked) {
      if (n.off) continue;
      shown++;
      if (light) {
        if (!n.lightNext) n.lightNext = ms + ((n.hash || 0) % interval);
        if (ms < n.lightNext) continue;
        n.lightNext = Math.max(n.lightNext + interval, ms + interval / 2);
      }
      this.drawBakedNode(n, now);
    }
    this.stats.baked = this.baked.size; this.stats.bakedShown = shown;
  }
  // ---------- benchmark (2.5): how many pictures each animation really shows a second, its longest stand-still ----------
  animMeasureStart() {
    const t0 = performance.now();
    this.am = { t0, recs: new Map() };
    for (const n of this.nodes.values()) {
      if (!n.anim || n.dead || n.off) continue;
      const rec = { frames: 0, last: t0, gap: 0, min: Infinity, lastMedia: null };
      this.am.recs.set(n, rec);
      const v = n.media;
      if (v && v.tagName === 'VIDEO' && v.requestVideoFrameCallback) { // a video: the pictures it presents
        const am = this.am;
        const cb = (now, md) => {
          if (this.am !== am || n.media !== v) return;
          this.amTick(n);
          if (rec.lastMedia != null) { const d = md.mediaTime - rec.lastMedia; if (d > 0.004 && d < rec.min) rec.min = d; }
          rec.lastMedia = md.mediaTime;
          v.requestVideoFrameCallback(cb);
        };
        v.requestVideoFrameCallback(cb);
      }
    }
  }
  amTick(n) {
    const rec = this.am && this.am.recs.get(n);
    if (!rec) return;
    const now = performance.now();
    rec.frames++;
    rec.gap = Math.max(rec.gap, now - rec.last);
    rec.last = now;
  }
  animMeasureStop() {
    const am = this.am;
    this.am = null;
    if (!am) return null;
    const end = performance.now();
    const secs = Math.max(0.001, (end - am.t0) / 1000);
    const list = [];
    for (const [n, rec] of am.recs) {
      if (n.dead || n.off) continue;
      const l = this.map && this.map.layers.find((x) => x.id === n.id);
      const baked = !!n.sheet;
      // what it should show: its own frames a second (a video's from the steps between its pictures), at most the screen's
      let want = baked ? n.sheet.meta.fps : rec.min < Infinity ? Math.min(60, 1 / rec.min) : null;
      if (want && baked && !this.gm && this.tvFps) want = Math.min(want, this.tvFps);
      if (want && baked && this.gm && this.animMode !== 'smooth') want = Math.min(want, Number(this.animMode) || 12); // Lighter: about 12 a second
      if (baked && this.bakedStill()) want = null;
      const fps = rec.frames / secs;
      list.push({ name: l ? l.name : '?', baked, fps: Math.round(fps * 10) / 10, want: want ? Math.round(want * 10) / 10 : null, still: Math.round(Math.max(rec.gap, end - rec.last)) });
    }
    if (!list.length) return { count: 0 };
    const rated = list.filter((x) => x.want);
    const ratio = rated.length ? rated.reduce((a, x) => a + Math.min(1, x.fps / x.want), 0) / rated.length : null;
    const slow = rated.slice().sort((a, b) => a.fps / a.want - b.fps / b.want)[0] || null;
    const stuck = list.slice().sort((a, b) => b.still - a.still)[0];
    return {
      count: list.length, baked: list.filter((x) => x.baked).length, ratio: ratio == null ? null : Math.round(ratio * 1000) / 10,
      fps: Math.round((list.reduce((a, x) => a + x.fps, 0) / list.length) * 10) / 10,
      slowest: slow ? { name: slow.name, fps: slow.fps, want: slow.want } : null, still: stuck ? { name: stuck.name, ms: stuck.still } : null,
      misses: typeof AnimCache === 'object' ? AnimCache.stats.misses : 0,
    };
  }

  // (Speed 6, WF6) the map cannot be seen (a blackout on the TV): nothing of it is drawn until it can. Sounds and
  // videos go on: only the drawing rests.
  setDark(on) {
    on = !!on; if (!!this.dark === on) return;
    this.dark = on;
    this.updateAnimation();
    if (!on) this.redrawSoon();
  }
  // What is over in a moment plays on a GM screen that stands still too: an area arriving, running out or fading away, a
  // lightning strike, the light changing. (22 Dec 2026: only the first instant was drawn, so an area just placed was not to be
  // seen until the view was moved, and one taken away stayed)
  brief(m) {
    const now = Date.now();
    if (m.spells.some((s) => this.shown(s) && (now - s.t0 < 2500 || (s.expires && s.expires - now < 1400)))) return true;
    const F = this.spellFades(); if (F.gone.size || F.back.size) return true;
    if (this.strikeAt && now - this.strikeAt < 1200) return true;
    if (this.net && this.net.changing()) return true; // (audit 25 Dec 2026: the NET came up faint and stayed after the turn, until the view was moved)
    return !!(m.light.from && now - m.light.from.t0 < m.light.from.s * 1000 + 400);
  }
  hasAnimation(sun = true) { // (sun false: apart from Daylight's kinds, see loop)
    const m = this.map;
    if (!m || !this.playing || this.dark) return false;
    if (m.travel && m.travel.on && Travel.moving(m.travel)) return true; // (16 Dec 2026: the ground slides, also on a GM screen that stands still)
    if (this.potato && !this.gm) { const on = this.brief(m); if (on) this.briefOn = true; return on || this.momentsOn() || !!(this.net && this.net.moving()); }
    if (this.minimal && !this.gm) return this.momentsOn() || m.spells.some((s) => this.shown(s)) || this.spellFades().gone.size > 0 || !!(this.net && this.net.moving()) || !!(m.light.from && Date.now() - m.light.from.t0 < m.light.from.s * 1000 + 400);
    if (this.gm && this.fxMode === 'still') { const on = this.brief(m); if (on) this.briefOn = true; return on; } // (Prototype 19: standing still on the GM screen)
    if (this.skyOf() || this.glowAny()) return true; // (18 Dec 2026: Flying high, the clouds drift; a magic glow breathes)
    if (this.momentsOn()) return true;
    if (this.net && this.net.moving()) return true; // (6 Dec 2026: a runner jacked in, netrun-view.js)
    if (typeof Security === 'object' && Security.moving(m.marks || [], Date.now())) return true; // (8 Dec 2026: a turret's shot)
    if (FX.weatherOn(m.weather)) return true;
    if (this.strikeAt && Date.now() - this.strikeAt < 1200) return true;
    if (m.spells.some((s) => this.shown(s)) || this.ghost) return true;
    if (this.spellFades().gone.size) return true; // (YI17: an area fading away)
    const eng = this.engineTest();
    const tint = (f) => this.flatCliffs && f.kind === 'region' && f.lit !== false && (this.flatPreview || CLIFFS.has(f.preset)) && (f.preset === 'water' || f.preset === 'grass' || LIVE_ONLY.has(f.preset)); // (drawn as a still tint, see drawAtmo)
    if (!this.gm && this._vis && this._fadeMap === m.id && (m.fx.some((f) => !this._vis.has(f.id) && this.shown(f) && tint(f)) || [...this._vis].some(([id, s]) => !s.gone && m.fx.every((g) => g.id !== id)))) return true; // (one just painted or just removed still has its fade to play)
    if (!this.gm && (this._fadeBusy > Date.now() || (this._vis && m.fx.some((f) => { const s = this._vis.get(f.id); return s ? s.want !== (this.shown(f) ? 1 : 0) : this.atmoCand(f, eng); })))) return true; // (YF6: an effect fading in or out on the TV, or one whose state just changed)
    if (m.fx.some((f) => f.kind !== 'light' && f.kind !== 'sound' && f.preset !== 'roof' && f.lit !== false && this.shown(f) && !eng(f) && !tint(f) && (sun || !Daylight.isSun(f)))) return true; // (a flat tint stands still; Beta 3.1: a Roof alone doesn't move; Beta 3.58: blades move in the trees' loop; K6: a fire put out draws nothing, as drawAtmo)
    if (m.light.from && Date.now() - m.light.from.t0 < m.light.from.s * 1000 + 400) return true; // the light is changing
    if (m.light.darkness > 0 && this.softL && this.softL.fire) return true; // (15 Dec 2026: Firelight's soft light flickers)
    return m.light.darkness > 0 && m.fx.some((f) => f.kind === 'light' && f.lit !== false && (f.flicker || f.wave));
  }
  updateAnimation() {
    this.updateTreeLoop();
    const on = !this.dead && this.hasAnimation();
    if (on && !this.raf) this.raf = requestAnimationFrame(this.loop);
    if (!on && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; if (this.briefOn) { this.briefOn = false; this.redrawSoon(true); } if (this.map) this.drawMoments(Date.now()); this.finishWetFrame(); }
  }
  // (7 Dec 2026) the loop has stopped: a wet floor's mirror whose three pictures were drawn in turn (drawWetGlint) is
  // drawn once more, all three of one moment
  finishWetFrame() {
    // Wakes and dust share the normal animation loop. When it stops, let them fade.
    if (this.map && !this.dead && ((this.wetRot && this.wetRot.part) || (this.wetK && this.wetK.part) || this.wglBusy || this.wakeP.length)) this.redrawSoon(true);
  }
  loop(ms) {
    this.raf = 0;
    if (!this.hasAnimation()) { const last = this.briefOn; this.briefOn = false; if (last || (this.stats.travel && this.stats.travel.moving) || (this._vis && [...this._vis.values()].some((s) => s.gone))) this.drawFrame(); /* (travel maps: the ground's last place, at rest) */ this.drawMoments(Date.now()); this.finishWetFrame(); return; } // a moment that just ended lets go of the picture
    this.raf = requestAnimationFrame(this.loop);
    if (this.gm) this.beat(ms);
    if (this.resting()) return; // (the map is being moved: restMove draws)
    // Keep the route moving for the GM even on Still. Pointer edits use redrawSoon separately.
    const sliding = this.stats.travel && this.stats.travel.moving;
    const base = this.gm ? this.previewGap(sliding) : 0;
    if (this.gm && this.potato && this.nextScene > ms + base) this.nextScene = ms; // (an area just placed does not wait for the ground's next step)
    const gap = this.gm ? (this.wideOn ? Math.min(500, Math.max(base || 16, (this.wideMs || 0) * 2.5)) : base) : this.frameGap || TV_GAP;
    // (24 Dec 2026) the light versions: with nothing but daylight moving, 20 pictures a second; a change by hand comes at
    // once (redrawSoon: nextScene stays as it is)
    if (!this.gm && this.lite && !sliding && ms - this.lastFrame < LITE_GAP - 2 && !this.hasAnimation(false)) return;
    if (!this.frameDue(ms, 'nextScene', this.lastFrame, gap)) return;
    this.lastFrame = ms;
    if (!this.wideOn) { this.drawFrame(); return; }
    const t0 = performance.now();
    this.drawFrame();
    this.wideMs = (this.wideMs || 0) * 0.8 + (performance.now() - t0) * 0.2; // (Prototype 5: a wide view that takes long draws more seldom)
  }

  drawFrame() {
    if (!this.map || this.dead) return;
    this.restDrawn();
    this.travelTick();
    if (this.trv || this.labTrv) { this.labTrv = !!this.trv; this.labelsMove(); }
    this.drawSky(Date.now());
    this.drawSpawn(Date.now());
    if (!this.trv && (this.wglBusy || (this.map.fx || []).some((f) => f.kind === 'region' && WAKE_WATER.has(f.preset)))) this.drawWake(Date.now()); // (17 Dec 2026: tokens on painted water, no travel)
    this.groundPass(() => this.drawFrame0());
  }
  drawFrame0() {
    const real = Date.now();
    // Time stop: every effect stands still where it was
    const ms = this.freezeAt || real;
    const t = ms / 1000 - T0;
    // Keep the terrain stationary through camera redraws. Game clocks still run.
    const previewTime = this.potato || (this.gm && this.fxMode === 'still') ? (this.previewTime ??= t) : t;
    this.drawSway(previewTime);
    this.drawAtmo(previewTime);
    this.drawCrit(t); // (second-ground-life)
    this.drawFly(t); // (second-birds)
    this.drawLight(t);
    this.drawSec(t, real); // (8 Dec 2026: CPRED security pieces and cover)
    this.tablePass(() => this.drawSpells(ms)); // (travel maps: spell areas lie on the table)
    this.drawWeather(previewTime);
    this.drawMoments(real);
    if (this.net && this.net.moving()) this.net.draw(t); // (6 Dec 2026)
    this.stats.net = this.net ? this.net.stats : null;
    if (!this.treeRaf || this.rest || (this.gm && this.stats.travel && this.stats.travel.moving)) this.drawTrees();
    this.stats.frames++;
  }

  // (8 Dec 2026) CPRED security pieces and cover (security.js): marks of kind 'sec', drawn at map scale. The GM sees the
  // hidden ones faint; the TV draws only the revealed ones. Their cones stop at walls.
  drawSec(t, now) {
    const b = this.cv.sec; const gl = this.cv.secg; const m = this.map;
    const list = typeof Security === 'object' ? (m.marks || []).filter((x) => x.kind === 'sec' && (this.gm || !x.hidden)) : [];
    // (Traffic, 8 Dec 2026) the cars' head and tail lights share the glow layer, when it is dark
    const cars = this.stats.traffic && typeof Traffic === 'object' ? m.fx.filter((f) => f.kind === 'region' && f.preset === 'traffic' && this.shown(f)) : [];
    const dark = cars.length ? Vision.lightNow(m.light).darkness : 0; const lit = cars.length && dark > 0.12;
    const k = this.cellK();
    if (!list.length) {
      clearCanvas(b); showLayer(b, false); this.stats.sec = 0;
      if (!lit) { clearCanvas(gl); showLayer(gl, false); this.stats.carLights = 0; return; }
      showLayer(gl, true); startCanvas(gl); this.mapXform(gl.ctx, gl.res);
      this.stats.carLights = Traffic.glow(gl.ctx, cars, { k, dark });
      return;
    }
    for (const c of [b, gl]) { showLayer(c, true); startCanvas(c); this.mapXform(c.ctx, c.res); }
    this.stats.carLights = lit ? Traffic.glow(gl.ctx, cars, { k, dark }) : 0;
    const cb = this.secCb || (this.secCb = () => { if (!this.dead && this.map) { this.annoSig = ''; this.renderAnno(); this.drawFrame(); } });
    const px = 1 / Math.max(1e-6, this.ppi * ((this.v && this.v.zoom) || 1)); // (one pixel on the screen, in map units: the thinnest a line gets)
    const mps = Geom.metresPerCell(m.grid); // (8 Dec 2026: real sizes by the metres of one square)
    const n = Security.drawBodies(b.ctx, list, { k, gm: this.gm, cb, px, mps });
    const segs = (m.walls || []).length ? Vision.blockers(m) : null;
    const s2 = Security.drawGlow(gl.ctx, list, { k, gm: this.gm, t, now, segs, wsig: segs ? Vision.wallSig(m) : '', px, mps, emps: this.empAreas(), empNow: this.freezeAt || now }); // (YJ5: an EMP puts them out)
    this.stats.sec = { n, ...s2 };
    this.blinkSoon(list, t);
  }
  // (8 Dec 2026) the lamps' flashes (Security.blink): when nothing else moves, only the pieces' layers are drawn again,
  // just when the next lamp turns on or off (a few times a second), not the whole map sixty times a second
  blinkSoon(list, t) {
    clearTimeout(this.blinkTimer); this.blinkTimer = 0;
    if (!list.length || this.dead || !this.playing || this.dark || this.freezeAt || (this.gm && this.fxMode === 'still')) return;
    const w = Security.nextBlink(list, t, this.gm); if (!Number.isFinite(w)) return;
    this.blinkTimer = setTimeout(() => {
      this.blinkTimer = 0; if (this.raf || this.dead || !this.map) return; // (the loop draws them anyway)
      const real = Date.now(); this.drawSec(real / 1000 - T0, real);
    }, Math.max(16, Math.ceil(w * 1000) + 5));
  }

  // ---------- living trees (Beta 3.20) ----------
  // An asset with a "tree" (trees.js) where the graphics card can draw it. Each level of assets that has any gets a
  // canvas of its own, right above that level: on the ground (under the grid), in front of the effects, above the
  // tokens. All of them lie under the light, the darkness and the fog, like any asset.
  liveTree(l) { return !!(l && l.role === 'asset' && l.tree && typeof Trees === 'object' && Trees.supported() && Trees.boxOf(l.tree)); }
  // Living trees never stand still, but they must not make the rest draw: a map with trees and nothing else that moves
  // (its light, its mist, its weather all still) would otherwise draw every layer sixty times a second. So the trees
  // have a loop of their own that draws only them; the other layers keep drawing only when something of theirs moves.
  treesMove() { return !this.flatPreview && (this.treeN > 0 || this.livingOn() || this.spawnLiving()) && this.playing && !this.dark && !!this.map && !(this.gm && this.fxMode === 'still'); }
  updateTreeLoop() {
    const on = this.treesMove();
    if (on && !this.treeRaf) this.treeRaf = requestAnimationFrame(this.treeLoop);
    if (!on && this.treeRaf) { cancelAnimationFrame(this.treeRaf); this.treeRaf = 0; }
    if (!on && this.lcv && !this.livingOn()) this.drawLiving(0); // (living tiles turned off: nothing of them stays on the picture)
  }
  treeLoop(ms) {
    this.treeRaf = 0;
    if (this.dead) return;
    if (!this.treesMove()) { if (this.lcv && !this.livingOn()) this.drawLiving(0); return; }
    this.treeRaf = requestAnimationFrame(this.treeLoop);
    if (this.gm) this.beat(ms);
    if (this.rest && (this.rest.moved || this.resting())) return;
    const sliding = this.stats.travel && this.stats.travel.moving;
    // During travel the light GM preview draws its water on the same tick as the ground.
    if (this.gm && this.raf && this.stats.travel && this.stats.travel.moving) return;
    // (on the TV with the scene's own pictures, while it draws some: two clocks of 60 a second fell on different refreshes)
    // (the light versions: 20 a second on a clock of their own, but with the ground while it slides)
    if (!this.gm && this.lite && !sliding) { if (!this.frameDue(ms, 'nextTree', this.treeFrame, LITE_GAP)) return; }
    else if (this.raf && (!this.gm || (this.fxMode === 'smooth' && !this.wideOn))) {
      if (this.lastFrame !== ms && ms + 0.6 < (this.nextScene || 0)) return;
      this.nextTree = 0;
    } else if (!this.frameDue(ms, 'nextTree', this.treeFrame, this.gm ? this.previewGap(false) : this.frameGap || TV_GAP)) return;
    this.treeFrame = ms; this.stats.treeFrames = (this.stats.treeFrames || 0) + 1; // (counted for the live display)
    this.drawTrees();
  }
  // ---------- living effects (Beta 3.42; 3.43: drawn over the floors) ----------
  // Water, lava, glow and grass of an Oldschool map that move (living.js): one canvas right above the map picture, under
  // the grid, the assets and the tokens, drawn in the trees' loop and in their wind.
  livingOn() {
    if (this.flatPreview) return false;
    const m = this.map; const b = m && m.bg;
    if (!b || this.peek || this.livingDead || this.broken.has('bg') || (m.live && m.live.on === false) || typeof Living !== 'object' || !Living.supported()) return false; // (5 Dec 2026: a turned map picture is drawn turned, see drawLiving; it switched the layer off, and Ember glow, Shimmer, Pulse and Ripple have no other drawing)
    if (b.os && b.live && b.live.url) return true;
    if (this.groundScene() && (b.os || b.kind === 'image')) return true; // (9 Dec 2026: a moving scene as the Ground, drawn by the engine)
    return (b.os || b.kind === 'image' || b.kind === 'video') && this.livingAreas().length > 0; // (Beta 3.58: grass painted in Effects → Paint, on any map; Beta 3.65: every painted surface of the engine)
  }
  // Beta 3.58 (Glinn): the grass areas painted in Effects → Paint; with a graphics card they grow living blades (the
  // ones of Oldschool maps) instead of the waves of light FX draws for them
  // (9 Dec 2026, Glinn: "premade Grounds") the map's Ground when it is a moving scene: { kind: 'scene', scene, busy }
  groundScene() { const gd = this.groundOf(this.map); return gd && gd.kind === 'scene' && gd.scene ? gd : null; }
  grassAreas() { const m = this.map; return m ? m.fx.filter((f) => f.kind === 'region' && f.preset === 'grass' && f.strokes && f.strokes.length && this.shown(f)) : []; }
  bladesOn() { return this.livingOn() && this.grassAreas().length > 0; }
  // Beta 3.65: every painted area the engine draws: grass, and the surfaces that move the map's own picture (water,
  // ember glow, shimmer, pulse, ripple). Those need a still picture under them: not on a video map
  livingPreset(preset, still = this.stillBg()) { return preset === 'grass' || !!(still && LIVE_FX[preset]); }
  livingAreas() {
    const m = this.map; if (!m) return [];
    const still = this.stillBg();
    return m.fx.filter((f) => f.kind === 'region' && f.strokes && f.strokes.length && this.shown(f) && this.livingPreset(f.preset, still) && !(this.flatCliffs && CLIFFS.has(f.preset)));
  }
  stillBg() { const b = this.map && this.map.bg; return !!(b && (b.os || b.kind === 'image')); }
  // which painted areas the engine draws right now (so fx.js leaves them alone): the map's own light effects always;
  // grass and Water where the living layer runs (Water: over a still picture; else it is drawn as before)
  engineTest() {
    const failed = !!(this.lcv && (/^failed/.test(String(this.lcv.L.state || '')) || this.lcv.L.lost)); // (the layer could not show this map, or its context is lost: drawn as before)
    const on = this.livingOn() && !failed; const still = this.stillBg();
    return (f) => f.kind === 'region' && (LIVE_ONLY.has(f.preset) || (on && (f.preset === 'grass' || (f.preset === 'water' && still))));
  }
  // what the living layer shows: the baked living map of an Oldschool map, and the painted grass drawn over it (or alone)
  livingSource(c, m, p, g) {
    const P = g / (m.bg.scale || 1); const baked = m.bg.os && m.bg.live && m.bg.live.url ? m.bg.live.url : null;
    const areas = this.livingAreas();
    const ground = !!this.groundScene(); // (9 Dec 2026: the engine also reads where the picture is, for the Ground's scene)
    // (WC2: maskKey: the living map by what is in it and where it lies. The same as before: the layer takes the new
    // picture and keeps its masks and, where the floor under the grass is the same, its blades)
    if (!areas.length && baked) return { key: `${m.bg.url}|${baked}|${ground ? 'g' : ''}`, pic: m.bg.url, mask: baked, maskKey: m.bg.live.key ? `${m.bg.live.key}|${[p.x, p.y, p.w, p.h, g, P].map((n) => Math.round(n * 1000)).join(',')}` : null, x: p.x, y: p.y, w: p.w, h: p.h, g, P, ground };
    if (!areas.length) { // (a Ground scene alone: an empty living map of the picture)
      const key = `${m.bg.url}|ground|${[p.x, p.y, p.w, p.h, g].map((n) => Math.round(n * 1000)).join(',')}`;
      if (c.src && c.src.key === key) return c.src;
      return { key, x: p.x, y: p.y, w: p.w, h: p.h, g, P, ground, make: (wanted) => Living.paint({ wanted, pic: m.bg.url, baked: null, regions: [], x: p.x, y: p.y, w: p.w, h: p.h, g, P, turn: this.bgTurn() }) };
    }
    const turn = this.bgTurn(); // (5 Dec 2026: the areas lie on the table where they were painted; the picture under them may be turned, so they go into its living map unturned)
    // (7 Dec 2026, Glinn: "we want to have the water follow the grid") a painted Wet floor's water lies along the map's
    // square grid (living.js puddles), unless its card says Puddles; made again when the grid is moved
    const g0 = m.grid || {}; const wetGrid = areas.some((f) => f.preset === 'wet') && (g0.type || 'square') === 'square' && g0.size > 0 ? { ox: g0.ox || 0, oy: g0.oy || 0, size: g0.size, angle: g0.angle || 0, on: !(m.live && m.live.wet && m.live.wet.lies === 'puddles') } : null;
    const cliff = ((m.live && m.live.drop && m.live.drop.face) || 'building') === 'cliff'; // (9 Dec 2026: a Drop's Edge a cliff: its rim ragged)
    const rs = areas.some((f) => f.preset === 'rise') ? (this.anyRise(m) ? this.riseSlots(m) : null) : null; // (10 Dec 2026: Rise: each area's place; with a Drop on the map too)
    const riseKey = (f) => (f.preset !== 'rise' ? '' : rs ? `:${rs.of.get(f.id)}${riseLook(f).face === 'cliff' ? 'c' : ''}` : ':off');
    const repeat = this.depthTiles().repeat; const key = `${repeat}|${m.bg.url}|${baked || ''}|${cliff ? 'cliff|' : ''}${areas.map((f) => `${f.id}:${f.preset}:${FX.strokeSig(f)}:${f.color || ''}${riseKey(f)}`).join(';')}|${[p.x, p.y, p.w, p.h, g].map((n) => Math.round(n * 1000)).join(',')}|${turn}|${wetGrid && wetGrid.on ? [wetGrid.ox, wetGrid.oy, wetGrid.size, wetGrid.angle].map((n) => Math.round(n * 1000)).join(',') : wetGrid ? 'puddles' : ''}|${ground ? 'g' : ''}`;
    if (c.src && c.src.key === key) return c.src;
    // (while a stroke is being painted: grown again at most every 300 ms)
    // (10 Dec 2026: and looked at again when that time is up. A stroke now comes in one piece: nothing came after it
    // to ask again, so a second one within the 300 ms would have waited for the next thing to move)
    if (c.src && c.src.make && performance.now() - (c.srcAt || 0) < 300) {
      clearTimeout(c.srcT); c.srcT = setTimeout(() => { if (!this.dead) { this.redrawSoon(); this.updateAnimation(); } }, 310 - (performance.now() - (c.srcAt || 0)));
      return c.src;
    }
    const el = this.bgNode && this.bgNode.url === m.bg.url ? this.bgNode.el : null;
    const pic = m.bg.kind === 'video' ? el : m.bg.url;
    if (!pic) return null;
    const regions = areas.filter((f) => f.preset !== 'rise' || rs).map((f) => ({ strokes: this.depthStrokes(f), color: f.color || null, fx: LIVE_FX[f.preset] || 'grass', ...(cliff && LIVE_FX[f.preset] === 'drop' ? { cliff: true } : {}), ...(f.preset === 'rise' ? { slot: rs.of.get(f.id) || 0, cliff: riseLook(f).face === 'cliff' } : {}) }));
    c.srcAt = performance.now();
    return { key, x: p.x, y: p.y, w: p.w, h: p.h, g, P, ground, make: (wanted) => Living.paint({ wanted, pic, baked, regions, x: p.x, y: p.y, w: p.w, h: p.h, g, P, turn, repeat, wetGrid }) };
  }
  // Older brush marks can extend beyond the original picture. Fold their overhang
  // into the mask in stroke order, including erasers. Route marks already have copies.
  depthStrokes(f) {
    const t = this.trv, strokes = f.strokes;
    if (!t || !strokes?.length || (f.preset !== 'drop' && f.preset !== 'rise')) return strokes;
    const b = this.bgBox();
    if (!b || Math.abs(this.bgTurn() % 90) > 1e-6) return strokes;
    const out = [];
    for (const st of strokes) {
      out.push(st);
      if (!st.pts?.length || /@[-+.0-9e]+,[-+.0-9e]+$/.test(st.sid || '')) continue;
      const axis = (i, start, len) => {
        if (!(t.ax === i || t.cross) || !(len > 0)) return [0];
        let lo = Infinity, hi = -Infinity;
        for (let j = i; j < st.pts.length; j += 2) { lo = Math.min(lo, st.pts[j]); hi = Math.max(hi, st.pts[j]); }
        const r = st.r || 0, offsets = [0];
        if (hi + r < start || lo - r > start + len) return offsets;
        for (let n = 1; n <= 3; n++) {
          if (lo - r < start - (n - 1) * len) offsets.push(n * len);
          if (hi + r > start + n * len) offsets.push(-n * len);
        }
        return offsets;
      };
      const xs = axis(0, b.x, b.w), ys = axis(1, b.y, b.h);
      for (const x of xs) for (const y of ys) if (x || y) out.push(Travel.shiftFx({ strokes: [st] }, x, y).strokes[0]);
    }
    return out;
  }
  // Visible repeats in the source picture's axes. The TV and GM share an eye,
  // but each window needs coverage of its own visible neighbours.
  depthTiles() {
    const t = this.trv;
    if (!t) return { tiles: [0, 0, 0, 0], repeat: [0, 0] };
    const quarter = this.bgTurn() / 90;
    const x = t.ax ? t.Jo : t.J, y = t.ax ? t.J : t.Jo;
    const rx = Number(!t.ax || t.cross), ry = Number(t.ax || t.cross);
    if (Math.abs(quarter - Math.round(quarter)) > 1e-8) {
      const angle = quarter * Math.PI / 2, c = Math.cos(angle), s = Math.sin(angle);
      const offsets = x.flatMap((i) => y.map((j) => [c * i * t.L[0] + s * j * t.L[1], c * j * t.L[1] - s * i * t.L[0]]));
      return { offsets, repeat: [0, 0] };
    }
    const k = ((Math.round(quarter) % 4) + 4) % 4;
    const u = [x, y, x.map((n) => -n), y.map((n) => -n)];
    const a = u[k], b = u[(k + 1) % 4];
    // The renderer recentres on a whole tile. Undo only that translation for
    // procedural rock coordinates, in picture axes and grid squares.
    const [dx, dy] = t.kL || [0, 0], g = t.g || 1;
    const stone = [[-dx, -dy], [-dy, dx], [dx, dy], [dy, -dx]][k].map((v) => v / g);
    return { stone, tiles: [Math.min(...a), Math.min(...b), Math.max(...a), Math.max(...b)], repeat: k % 2 ? [ry, rx] : [rx, ry] };
  }
  drawLiving(dt) {
    // (10 Dec 2026) keyN: counts up whenever another living map is wanted (gm-play waits for a painted cliff by it)
    const st = { on: false, blades: 0, kinds: null, keyN: this.livingKeyN || 0 }; this.stats.living = st;
    const on = this.livingOn(); const p = on ? this.bgPlacement() : null;
    if (!on) { if (this.livingKey) { this.livingKey = ''; st.keyN = this.livingKeyN = (this.livingKeyN || 0) + 1; } if (this.lcv) { this.lcv.L.clear(); this.lcv.L.source(null); } this.dropGlow(null); return; }
    // (WC2: wanted, but the map picture is being changed for a new one: nothing to draw on for a moment. What the
    // layer holds stays: letting it go here made the TV read the living map and grow the grass again at every edit)
    if (!p || !this.bgNode) { if (this.lcv) this.lcv.L.clear(); this.dropGlow(null); return; }
    if (!this.lcv) {
      const el = document.createElement('canvas'); el.className = 'sv-canvas sv-living';
      // (5 Dec 2026) a context the graphics card took away and did not give back within a few seconds: the layer goes,
      // and the next picture makes a new one (a new canvas gets a new context). Meanwhile Water and grass are drawn as
      // without the engine (engineTest)
      const gone = () => { const c0 = this.lcv; if (this.dead || !c0 || c0.L !== L) return; this.stats.livingLost = (this.stats.livingLost || 0) + 1; c0.L.destroy(); c0.el.remove(); this.lcv = null; this.dropGlow(null); this.redrawSoon(); this.updateAnimation(); };
      const L = Living.layer(el, () => { if (!this.dead) { this.redrawSoon(); this.updateAnimation(); } }, gone);
      if (!L) { this.livingDead = true; this.redrawSoon(); return; } // (Beta 3.58: no living layer after all: painted grass shows its waves)
      L.onDropGlow = (src, r) => this.dropGlow(src, src ? r : 'drop'); // (9 Dec 2026: Drop's lit windows and neon, over the night's darkness)
      L.onLitGlow = (src, r) => this.dropGlow(src, r, 'lgl'); // (15 Dec 2026: Firelight, Wisps, Neon flicker, Live wires: their light, the same way)
      this.world.insertBefore(el, this.cv.sway.el.nextSibling);
      this.lcv = { el, L, res: 1 }; this.sizeTrees(this.lcv);
    }
    const c = this.lcv; const m = this.map; const v = this.v;
    const whole = this.hasDrop(m) || this.anyRise(m); if (whole !== !!c.whole) { c.whole = whole; c.step = 0; }
    if (c.step !== this.cam.s) { c.step = this.cam.s; this.sizeTrees(c); }
    const g = m.grid && m.grid.size > 0 ? m.grid.size : 1;
    const src = this.livingSource(c, m, p, g);
    if (!src) { c.L.clear(); return; }
    if (src.key !== this.livingKey) { this.livingKey = src.key; st.keyN = this.livingKeyN = (this.livingKeyN || 0) + 1; }
    // Start cliff shaders alongside the base programs only for a map that uses them.
    if (c.src !== src && c.L.mbuild?.ext && !c.L.dbuild && !c.L.bkp && !c.L.richOff && !c.L.lost &&
        m.fx.some((f) => (f.preset === 'drop' || f.preset === 'rise') && this.shown(f))) {
      try { c.L.dropProgs(true); } catch (err) { console.error(err); }
    }
    c.src = src; c.L.source(src);
    const k = this.ppi * v.zoom * c.res; const R = c.rect;
    // (5 Dec 2026) the picture's turn: the layer is placed turned about the picture's centre, as the picture is (layoutBg).
    // Map units → canvas dots, as a canvas setTransform takes it; the whirlpools go to the shader in the picture's own,
    // unturned space, since it reads the bed there
    const E = (v.x * this.ppi - R.x) * c.res; const F = (v.y * this.ppi - R.y) * c.res;
    const th = (this.bgTurn() * Math.PI) / 180; const cs = Math.cos(th); const sn = Math.sin(th); const cx = p.x + p.w / 2; const cy = p.y + p.h / 2;
    const M = th ? [k * cs, k * sn, -k * sn, k * cs, E + k * (cx - cs * cx + sn * cy), F + k * (cy - sn * cx - cs * cy)] : [k, 0, 0, k, E, F];
    const toDots = (x, y) => ({ x: k * x + E, y: k * y + F }); // (a point of the table, in map units, to canvas dots: the turn is the picture's alone)
    const unturn = (x, y) => (th ? { x: cx + (x - cx) * cs + (y - cy) * sn, y: cy - (x - cx) * sn + (y - cy) * cs } : { x, y });
    // (Beta 3.65) whirlpools that swirl the water: under the engine's water the map picture turned on the Sway layer is
    // covered, so the water itself is drawn turned there (the same turn at the same moment, see Creatures.swirl)
    const tNow = (this.freezeAt || Date.now()) / 1000 - T0;
    const whirls = c.L.kinds && c.L.kinds.water && typeof Creatures === 'object' ? m.fx.filter((f) => f.kind === 'emitter' && f.preset === 'whirl' && f.swirl !== false && !f.hidden && this.shown(f)).slice(0, 4).map((f) => {
      const q0 = this.fxPos(f); const q = unturn(q0.x, q0.y); return { x: q.x, y: q.y, r: f.r || 1, twist: Creatures.twistOf(f, tNow) };
    }) : [];
    // (9 Dec 2026) Drop looks down from straight above the middle of the TV, on both screens
    const tr = this.tableRectInMap(); const vc = unturn(tr.x + tr.w / 2, tr.y + tr.h / 2);
    const g0 = this.groundOf(m); const gd = g0 && ((g0.url && !g0.missing) || g0.kind === 'scene') ? g0 : null; // (9 Dec 2026: the Ground, far below; or its scene, round the map)
    // (9 Dec 2026, Glinn) its walls in the sun: a drawn map's Sun, else the Drop card's; the scene's light (where it goes)
    const lt = m.light || {}; const dsun = m.os ? m.os.sun ?? 135 : (m.live && m.live.drop && m.live.drop.sun) ?? 135;
    // (10 Dec 2026, Glinn: "The top floats true combined with the old setting for the drop would be best") one eye over the
    // middle of the TV for Drop and Rise alike: the ground stays on its squares, Drop's pits sink below it, Rise's tops
    // stand up toward the eye (living.js). (For a day Rise looked from over the map's middle: "nothing moves anymore")
    const rOnly = this.hasRise(m); const both = this.bothDrop(m);
    const along = (x, y) => (th ? [cs * x + sn * y, cs * y - sn * x] : [x, y]); // (audit 25 Dec 2026: a travelling map's copies lie along the table, the layer draws in the picture's own axes: on a turned picture its water and glows lay beside the copies)
    const ok = c.L.frame({ dt, wind: this.treeWindNow || { dir: 30, strength: 1 }, matrix: M, copies: this.trv && this.trv.J.length * (this.trv.Jo || [0]).length > 1 ? this.trv.J.flatMap((j) => (this.trv.Jo || [0]).map((k) => along(...(this.trv.ax ? [k * this.trv.L[0], j * this.trv.L[1]] : [j * this.trv.L[0], k * this.trv.L[1]])))) : null, set: m.live || {}, quality: this.lite ? 'medium' : this.fullFx ? 'high' : this.quality, few: this.quality === 'low' && !this.fullFx, sharp: rOnly || both ? this.sharpFor(m, c) : null, parts: this.lite && whole ? (this.resSet ? 1 : 0.5 / (this.qres || 1)) : 0, glows: this.lite && !this.resSet ? 0.25 / this.resOf(c) : 0, whirls, look: this.lookM || null, grainOn: this.stats.wetGL ? this.stats.wetGrain || 0 : 0, force: !!this.livingProbe || !!this.glForce, dark: this.map && this.map.light ? Vision.lightNow(this.map.light).darkness : 0, drop: { ...this.depthTiles(), x: vc.x, y: vc.y, span: tr.w, eye: 1.1 * Math.max(tr.w, tr.h), ground: gd, rise: rOnly, both, calm: this.calmCliffs, walls: this.hasDrop(m) ? this.dropWalls(m, false, both) : rOnly ? this.dropWalls(m, true) : [], sun: dsun, dark: Math.round((Number(lt.darkness) || 0) * 20) / 20, mood: lt.mood || '', cyber: document.body.dataset.rules === 'cpred' } }); // (10 Dec 2026: the Ground's streets at night: neon in a Cyberpunk RED game)
    if (!(ok && c.L.kinds && (c.L.kinds.drop || c.L.groundOn))) this.dropGlow(null, 'drop'); // (Drop's alone: the new lights' stays)
    // (15 Dec 2026, Glinn: "Brighter softer light need so to be possible") the glows' soft light: the engine makes its
    // picture (living.js softLight), drawLight lays it into the darkness as a placed light's. Another one: the light is drawn again
    const sf = ok && c.L.softLight ? c.L.softLight(m.live || {}, m.light ? Vision.lightNow(m.light).darkness : 0) : null;
    if ((sf ? sf.n : 0) !== (this.softN || 0)) { this.softN = sf ? sf.n : 0; this.softL = sf ? { layers: sf.layers, fire: sf.layers.some((l) => l.fire) } : null; this.stats.soft = (this.stats.soft || 0) + 1; this.redrawSoon(); this.updateAnimation(); }
    if (this.softL) Object.assign(this.softL, { x: p.x, y: p.y, w: p.w, h: p.h, th });
    st.drop = c.L.kinds && c.L.kinds.drop ? c.L.dropInfo || null : null;
    st.ground = ok && c.L.groundOn ? c.L.groundInfo || null : null;
    if (gd && gd.kind === 'scene') this.stats.ground = this.hasDrop(m) ? null : { kind: 'scene', scene: gd.scene, shown: !!st.ground };
    st.whirls = whirls.length;
    st.on = !!ok; st.state = c.L.state || ''; st.blades = c.L.shown || 0; st.kinds = ok ? { ...c.L.kinds } : null; st.time = c.L.time;
    if (ok && this.livingProbe) st.px = [].concat(this.livingProbe).map((q) => { const d = toDots(q.x, q.y); return c.L.read(d.x, d.y); }); // (the self-test: the layer's colour at some spots)
  }
  // (9 Dec 2026, Glinn: the night city) Drop's lit windows and neon: the engine hands what glows of its walls (its canvas,
  // drawn alone) once for each drawing of them; it is kept here in a canvas over the darkness, blended in 'screen' mode,
  // as strong as the night is (dropGlowLevel). null: none (by day, the view moved, no Drop). r: { w, h }, only that much of
  // its lower left corner (9 Dec 2026: what moves, a glowing fog, drawn each frame at half the size; stretched to fit)
  // (15 Dec 2026) slot 'lgl': the light of Firelight, Wisps, Neon flicker and Live wires, each frame, in a canvas of its own
  // beside Drop's, made and shown the same way. dropGlow(null) takes both away (the living layer is gone or off)
  dropGlow(src, r, slot = 'dgl') {
    let c = this[slot];
    if (!src) { if (c && c.on) { c.on = false; c.el.style.display = 'none'; } if (slot === 'dgl' && r !== 'drop') { this.dropGlow(null, null, 'lgl'); if (this.softL) { this.softL = null; this.softN = 0; this.redrawSoon(); } } return; } // (15 Dec 2026: and the glows' soft light)
    const L = this.lcv; if (!L) return;
    if (!c) {
      const el = document.createElement('canvas'); el.className = 'sv-canvas sv-dropglow';
      this.cv.glow.el.after(el);
      c = this[slot] = { el, ctx: el.getContext('2d'), on: false };
    }
    const el = c.el; const w = r ? r.w : src.width; const h = r ? r.h : src.height;
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    if (el.style.cssText !== L.el.style.cssText) el.style.cssText = L.el.style.cssText;
    el.style.display = '';
    c.ctx.clearRect(0, 0, w, h); c.ctx.drawImage(src, 0, src.height - h, w, h, 0, 0, w, h);
    c.on = true; c.lvl = -1; this.dropGlowLevel();
    if (slot === 'dgl') this.stats.dropGlow = (this.stats.dropGlow || 0) + 1; else this.stats.litGlow = (this.stats.litGlow || 0) + 1;
  }
  dropGlowLevel(level) {
    if (!this.map) return;
    for (const c of [this.dgl, this.lgl]) {
      if (!c || !c.on) continue;
      const v = level ?? Vision.lightNow(this.map.light).darkness;
      const k = Math.round(Math.min(1, Math.max(0, (v - 0.08) / 0.5)) * (this.gm ? 0.6 : 1) * 100) / 100;
      if (k !== c.lvl) { c.lvl = k; c.el.style.opacity = String(k); }
    }
  }
  treeCanvas(lev) {
    if (this.tcv[lev]) return this.tcv[lev];
    const el = document.createElement('canvas');
    el.className = `sv-canvas sv-trees sv-trees-${lev}`;
    const L = Trees.level(el, () => { if (!this.dead) { this.redrawSoon(); this.updateAnimation(); } });
    if (!L) return null; // (no graphics card after all: trees.js tells every view, the still pictures show)
    const below = lev === 'over' ? this.mapA4 : lev === 'front' ? this.mapA3 : this.mapA2;
    if (lev === 'spawn') { if (this.spawn && this.spawn.el.parentNode) this.spawn.el.after(el); else this.wakeCv.before(el); } // (living assets that spawn in: over the picture of the others, drawSpawn)
    else this.world.insertBefore(el, below.nextSibling);
    const c = { el, L, lev, res: 1, mask: '' };
    this.tcv[lev] = c;
    this.sizeTrees(c);
    return c;
  }
  // as sharp as the screen shows it (the map picture is), up to 4K; Effects quality lowers it like the other layers
  sizeTrees(c) {
    const r = this.wideOn && this.R ? this.R : { x: 0, y: 0, w: this.W, h: this.H };
    const want = this.cam.s * (window.devicePixelRatio || 1);
    const step = [0.25, 0.35, 0.5, 0.7, 1, 1.4, 2].find((k) => k >= want * 0.98) || 2;
    const res = Math.min(step, (this.gm ? 2560 : 3840) / Math.max(1, r.w), 2160 / Math.max(1, r.h)) * this.resOf(c);
    const w = Math.max(1, Math.round(r.w * res)); const h = Math.max(1, Math.round(r.h * res));
    if (c.el.width !== w || c.el.height !== h) { c.el.width = w; c.el.height = h; }
    c.res = w / r.w; c.rect = r;
    Object.assign(c.el.style, { width: `${r.w}px`, height: `${r.h}px`, left: `${r.x}px`, top: `${r.y}px` });
  }
  // the light water and glows at half the dots a side (with cliffs, whose walls would blur, living.js parts); the light trees hardly
  // cost more for being sharp. Effects resolution set by hand wins
  resOf(c) {
    const q = this.qres || 1; if (this.resSet) return q;
    if (c.lev && this.flatPreview) return 1; // (Glinn 26 Dec 2026: at 0 % the trees were very blurry, drawn at half the dots)
    if (!this.lite) return q;
    return c === this.lcv ? (c.whole ? q : 0.5) : c.lev ? Math.max(0.8, q) : q;
  }
  // the trees as pictures (tree-lite.js): the light versions, and the TV where trees stand still (0 % and Potato PC): sharp, and
  // still cheaper than the engine at half the dots
  treePics() { return this.lite || this.flatPreview; }
  drawTrees() { this.groundPass(() => this.drawTrees0()); }
  drawTrees0() {
    const m = this.map;
    const now = performance.now();
    const moving = !this.flatPreview && this.playing && !this.freezeAt && !(this.gm && this.fxMode === 'still');
    const dt = moving && this.treeAt ? Math.min(0.1, (now - this.treeAt) / 1000) : 0;
    this.treeAt = now;
    const st = { n: 0, drawn: 0, levels: [], cover: 0 }; // cover: how much of the table the trees take, layers and all (what they cost)
    this.stats.trees = st;
    if (!m) { if (this.lcv) this.drawLiving(0); return; }
    const list = m.layers.filter((l) => this.liveTree(l) && (this.gm || !l.hidden));
    st.n = list.length;
    // the wind: the map's own or the weather's, never with a jump
    const to = Trees.windOf(m);
    this.treeWindNow = moving && this.treeWindMap === m.id ? Trees.ease(this.treeWindNow, to, dt) : Trees.ease(null, to, 0);
    this.treeWindMap = m.id;
    this.drawLiving(dt); // (Beta 3.42: living tiles, in the same wind)
    this.drawSpawnTrees(dt, this.peek ? null : SceneView.lookOf(m.look)); // (18 Dec 2026: living assets that spawn in)
    if (!list.length && !Object.keys(this.tcv).length) return;
    { const k = this.ppi * this.v.zoom; const all = this.W * this.H; const T = this.tableRectInMap();
      for (const l of list) {
        const w = l.w || 1; if (l.x + w < T.x || l.y + w < T.y || l.x - w > T.x + T.w || l.y - w > T.y + T.h) continue; // (off the table)
        const vv = Trees.variant(l.tree.v); st.cover += ((w * k) ** 2 / all) * (vv ? (vv.layers.length - l.tree.base) / 6 : 1);
      } }
    st.wind = { ...to, now: this.treeWindNow.strength };
    const rad = Math.PI / 180;
    const v = this.v;
    const treeLook = this.peek ? null : SceneView.lookOf(m.look); // (Beta 3.28: living trees take the map's colours too)
    for (const lev of ['ground', 'front', 'over']) {
      const mine = list.filter((l) => (l.over ? 'over' : l.front ? 'front' : 'ground') === lev);
      let c = this.tcv[lev];
      if (!mine.length) { if (c) { c.L.clear(); if (c.mask) { c.mask = ''; c.el.style.maskImage = ''; } } continue; }
      if (!c) c = this.treeCanvas(lev);
      if (!c) return;
      if (c.step !== this.cam.s) { c.step = this.cam.s; this.sizeTrees(c); } // (zoomed in on your screen: sharper)
      const trees = mine.map((l) => { const tc = this.travelCorr(l); return { // (travel maps: a tree on the ground or riding, where its asset is)
        id: l.id, variant: l.tree.v, base: l.tree.base, seed: l.tree.seed, x: l.x + tc[0], y: l.y + tc[1], size: l.w || 1, rotation: (l.rotation || 0) * rad,
        opacity: (l.opacity ?? 1) * (l.hidden ? 0.4 : 1), hue: (l.hue || 0) * rad, bright: 1 - (l.dark || 0), contrast: l.contrast || 0, saturation: l.saturation || 0,
      }; });
      const k = this.ppi * v.zoom * c.res;
      const R = c.rect;
      const t0 = performance.now();
      const ok = c.L.frame(trees, { dt, wind: this.treeWindNow, shadows: this.treeShadows, lite: this.treePics(), animate: true, look: treeLook, matrix: [k, 0, 0, k, (v.x * this.ppi - R.x) * c.res, (v.y * this.ppi - R.y) * c.res] });
      this.treeMs = (this.treeMs || 0) * 0.9 + (performance.now() - t0) * 0.1; st.ms = Math.round(this.treeMs * 100) / 100; // (what handing them to the graphics card costs this window, per frame)
      if (ok) { st.drawn += c.L.ready(trees); st.levels.push(lev); st.time = c.L.tw ? c.L.tw.time : 0; }
      if (ok && this.treeProbe) { // (the self-test asks what is drawn at a point of the map)
        const q = this.treeProbe; const px = c.L.read(q.x * k + (v.x * this.ppi - R.x) * c.res, q.y * k + (v.y * this.ppi - R.y) * c.res);
        if (px && (px[3] > 0 || !st.px)) st.px = px;
      }
      if (lev === 'over') this.treeWindows(c, mine); // (Second Builder: on your screen too)
    }
  }
  // Prototype 23, for living trees: on the TV the canvas above the tokens opens where a token stands under a tree
  treeWindows(c, trees) {
    const ppi = this.ppi; const g = this.map.grid.size || 1; const z = this.v.zoom;
    const holes = [];
    for (const t of this.map.layers) {
      if (t.role !== 'token' || this.gone(t)) continue;
      const r = this.spanOf(t) * 0.78;
      if (!trees.some((a) => Math.hypot(t.x - a.x, t.y - a.y) < (a.w || 1) * 0.55 + r)) continue;
      const p = this.mapToPx(t.x, t.y);
      holes.push(`radial-gradient(circle ${Math.round(r * ppi * z)}px at ${Math.round(p.x - c.rect.x)}px ${Math.round(p.y - c.rect.y)}px, rgba(0,0,0,0.18) 0, rgba(0,0,0,0.18) 58%, #000 100%)`);
    }
    const mask = holes.join(', ');
    if (mask === c.mask) return;
    c.mask = mask;
    c.el.style.maskImage = mask;
    c.el.style.maskComposite = holes.length > 1 ? 'intersect' : '';
  }

  // ---------- screen moments (moments.js) ----------
  // list: the moments playing on the TV; live: this view shows the map on the table (the TV, or the GM editing it)
  setMoments(list, live) {
    this.moments = Array.isArray(list) ? list : [];
    this.momentsLive = !!live;
    this.updateAnimation();
    if (!this.momentsOn()) this.drawMoments(Date.now());
  }
  // the ones this view draws: those over the whole table where the TV is, those at a spot on their own map
  myMoments(now) {
    if (!this.map) return [];
    return this.moments.filter((m) => Moments.alive(m, now) && (m.x != null ? m.mapId === this.map.id : this.momentsLive));
  }
  momentsOn() { return this.myMoments(Date.now()).length > 0; }
  drawMoments(now) {
    const c = this.cv.moment;
    const list = this.myMoments(now);
    this.stats.moments = list.map((m) => m.id);
    // the whole picture: shake, colour and stillness (on the TV; the GM's view stays calm)
    const sc = list.length ? Moments.screen(list, now) : { x: 0, y: 0, shake: 0, filter: '', freeze: null };
    if (!this.gm) {
      const k = this.ppi * this.cam.s;
      // (7 Dec 2026) a grenade, a charge or a blast that goes off jolts the picture for a moment (Grenades.shake); its zoom
      // is only as large as the jolt, so it comes and goes with it and nothing jumps
      const gs = typeof Grenades === 'object' && Grenades.shake && this.map ? Grenades.shake(this.map.spells.filter((s) => this.shown(s) && s.squares !== 'only'), now) : null;
      if (gs && gs.k > 0) { sc.x += gs.x; sc.y += gs.y; }
      this.stats.jolt = gs ? gs.k : 0;
      const zoom = Math.max(1 + 0.04 * (sc.shake || 0), gs && gs.k > 0 ? 1 + (2.6 * gs.k * k) / Math.max(200, Math.min(this.W, this.H)) : 1); // (YG14: no jump at the start, no flicker at the end)
      const shaking = (sc.shake || 0) > 0.0005 || (gs && gs.k > 0) || Math.abs(sc.x) + Math.abs(sc.y) > 0.002;
      const tf = shaking ? `translate(${round3(sc.x * k)}px, ${round3(sc.y * k)}px) scale(${round3(zoom)})` : '';
      if (this.root.style.transform !== tf) this.root.style.transform = tf;
      if (this.root.style.filter !== sc.filter) this.root.style.filter = sc.filter;
      this.setFreeze(sc.freeze);
    }
    if (!list.length) { clearCanvas(c); return; }
    const ctx = startCanvas(c);
    const k = this.ppi * c.res;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const at = (m) => this.tablePass(() => this.mapToTable(m.x, m.y)); // (27 Dec 2026: on a travelling map where it was set off on the table)
    if (typeof Creatures === 'object') Creatures.scene({ dark: Vision.lightNow(this.map.light).darkness, cell: this.cellK() }); // (second-birds: Birds take flight)
    Moments.draw(ctx, this.W / this.ppi, this.H / this.ppi, list, now, at, { gm: this.gm, sq: this.cellK() * this.v.zoom, lights: () => (this.map.fx || []).filter((f) => FXDATA.isLight(f) && f.x != null).map((f) => this.mapToTable(f.x, f.y)) }); // (I8: Lights out, smoke from each flame)
    if (typeof Creatures === 'object') Creatures.scene(null);
  }
  // videos and effects stand still while time stops; they go on from there afterwards
  setFreeze(at) {
    if ((at || null) === (this.freezeAt || null)) return;
    this.freezeAt = at || null;
    const vids = [];
    if (this.bgNode && this.bgNode.kind === 'video') vids.push(this.bgNode.el);
    for (const n of this.nodes.values()) if (n.media && n.media.tagName === 'VIDEO' && !n.off) vids.push(n.media);
    vids.push(...this.copyVideos());
    for (const v of vids) { if (this.freezeAt) v.pause(); else if (this.videoOn()) v.play().catch(() => {}); }
    this.updateBaked();
  }

  // GM: what lies off the table is dimmed; the camera can show everything at once
  fitRect(r, pad = 40) {
    const b = this.root.getBoundingClientRect();
    if (!b.width || !b.height || !(r.w > 0) || !(r.h > 0)) return;
    const p = { t: 64 + pad / 2, r: pad, b: pad, l: pad };
    const aw = b.width - p.l - p.r; const ah = b.height - p.t - p.b;
    const s = clamp(Math.min(aw / r.w, ah / r.h), 0.03, 8);
    this.cam.s = s;
    this.cam.tx = p.l + (aw - r.w * s) / 2 - r.x * s;
    this.cam.ty = p.t + (ah - r.h * s) / 2 - r.y * s;
    this.cam.auto = false;
    this.applyCamera();
  }

  // YE9: a light put out gutters away over about 0.6 s, one lit catches and rises (it popped in one frame). The time
  // runs from the change (not t × a rate, CLAUDE.md animation rule 1); a light seen for the first time does not fade.
  litK(f) {
    const on = f.lit !== false;
    const W = this._litWas || (this._litWas = new Map());
    const now = Date.now();
    let e = W.get(f.id);
    if (!e) { if (W.size > 600) W.clear(); e = { on, t0: 0, from: on ? 1 : 0 }; W.set(f.id, e); }
    const ease = (x) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
    const kAt = (q) => { const u = (now - q.t0) / 600; if (u >= 1) return q.on ? 1 : 0; const age = (now - q.t0) / 1000; return q.on ? q.from + (1 - q.from) * ease(u) : q.from * (1 - ease(u)) * (0.7 + 0.3 * Math.abs(Math.sin(age * 37 + FX.seedOf(f.routeSeed || f.id || 'l')))); };
    if (e.on !== on) { const k = kAt(e); e.on = on; e.t0 = now; e.from = k; }
    return kAt(e);
  }
  // Beta 2: Lights out (a moment): every light and flame gutters and dies, one after another; when the moment is
  // stopped they catch again. 1 = burning as usual, 0 = out.
  outK(f) {
    const m = this._lo;
    if (!m || !f) return 1;
    const now = Date.now();
    const sd = FX.seedOf(f.routeSeed || f.id || 'l');
    const fr = (x) => x - Math.floor(x);
    const at = 0.2 + 2.6 * fr(Math.sin(sd * 12.9898) * 43758.5453); // when this one goes
    const age = (now - m.t0) / 1000;
    const u = Math.min(1, Math.max(0, (age - at) / 0.7));
    let k = u <= 0 ? 1 : (1 - u) * (0.55 + 0.45 * Math.abs(Math.sin(age * 37 + sd)));
    if (m.stop) {
      const back = Math.min(1, Math.max(0, ((now - m.stop) / 1000 - 0.1 - at * 0.35) / 0.3));
      k = k + (1 - k) * back;
    }
    return k;
  }
  // 4.5: the size of one grid square (map units): painted areas are drawn in squares
  cellK() { const g = this.map && this.map.grid; const k = g && g.size > 0 ? g.size : 1; return Math.min(20, Math.max(0.05, k)); }
  // Beta 3.1: Sway moves the map picture itself, on its own layer right above it (under the grid, assets and tokens)
  drawSway(t) {
    const c = this.cv.sway;
    if (this.minimal) { clearCanvas(c); return; }
    const items = this.map.fx.filter((f) => f.kind === 'region' && f.preset === 'sway' && this.shown(f));
    // Second Builder (second-water-works): a whirlpool turns the map's own water under it, on this sharp layer too
    const swirls = typeof Creatures === 'object' ? this.map.fx.filter((f) => f.kind === 'emitter' && f.preset === 'whirl' && f.swirl !== false && !f.hidden && this.shown(f)) : [];
    // Second Builder (second-sun-sand-gears): Turning parts turn (a Round) or roll (a Box) the map picture here too
    const parts = typeof Creatures === 'object' ? this.map.fx.filter((f) => f.kind === 'region' && f.preset === 'turn' && this.shown(f)) : [];
    this.stats.sway = items.length + swirls.length + parts.length;
    const p = items.length || swirls.length || parts.length ? this.bgPlacement() : null;
    if (!p || !this.bgNode) { clearCanvas(c); return; }
    const ctx = startCanvas(c);
    this.mapXform(ctx, c.res);
    const bg = { el: this.bgNode.el, x: p.x, y: p.y, w: p.w, h: p.h, turn: this.bgTurn(), key: this.bgNode.url };
    for (const f of items) FX.sway(ctx, f.hidden ? { ...f, intensity: (f.intensity ?? 1) * 0.35 } : f, t, this.cellK(), bg);
    for (const f of swirls) { const q = this.fxPos(f); Creatures.swirl(ctx, f, q.x, q.y, t, bg); } // (second-water-works)
    this.stats.turning = 0;
    for (const f of parts) this.stats.turning += Creatures.turnPart(ctx, f.hidden ? { ...f, intensity: (f.intensity ?? 1) * 0.35 } : f, t, bg, this.cellK()); // (second-sun-sand-gears)
  }
  // Second Builder (second-birds): the fly layer: Birds (a weather layer, in table space) and what flies from the map
  // (Circling birds, in map space). Above the tree tops, under the light (night darkens them) and the fog; Indoors
  // does not cut it.
  drawFly(t) {
    const c = this.cv.fly;
    if (this.minimal) { showLayer(c, false); this.stats.fly = 0; return; }
    if (typeof Creatures !== 'object') { showLayer(c, false); this.stats.fly = 0; return; }
    const w = this.map.weather;
    const sky = ((w && w.layers) || []).some((l) => (l.type === 'birds' || l.type === 'tumble') && !l.hidden); // (one being removed still fades out; second-sun-sand-gears: and Tumbleweeds)
    const items = this.map.fx.filter((f) => f.kind === 'emitter' && FLY.has(f.preset) && this.shown(f));
    const over = this.map.fx.filter((f) => f.kind === 'region' && FLY_AREAS.has(f.preset) && f.strokes && f.strokes.length && this.shown(f)); // (Beta 3.66: Bats painted over an area)
    const dark = Vision.lightNow(this.map.light).darkness;
    if (!sky && !items.length && !over.length) { if (!c.empty) clearCanvas(c); showLayer(c, false); this.stats.fly = 0; return; } // (review 14 Dec, second walkthrough: Moths round the lights went)
    showLayer(c, true);
    const ctx = startCanvas(c);
    let n = 0;
    if (sky) {
      const k = this.ppi * c.res;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      const W = (this.wideOn && this.R ? this.R.w : this.W) / this.ppi; const H = (this.wideOn && this.R ? this.R.h : this.H) / this.ppi;
      n += Creatures.tumble(ctx, w, W, H, t, Date.now(), { sq: this.cellK() * this.v.zoom, dark }); // (second-sun-sand-gears: on the ground, under the birds)
      n += Creatures.sky(ctx, w, W, H, t, Date.now(), { sq: this.cellK() * this.v.zoom, dark });
    }
    if (items.length) {
      Creatures.scene({ dark, cell: this.cellK() });
      this.mapXform(ctx, c.res);
      for (const f of items) { const p = this.fxPos(f); FX.emitter(ctx, f.hidden ? { ...f, intensity: (f.intensity ?? 1) * 0.35 } : f, p.x, p.y, t); n++; }
      Creatures.scene(null);
    }
    if (over.length) { // (painted areas, in squares as the effects)
      Creatures.scene({ dark, cell: 1 });
      this.mapXform(ctx, c.res);
      for (const f of over) { FX.region(ctx, f.hidden ? { ...f, intensity: (f.intensity ?? 1) * 0.35 } : f, t, this.cellK()); n++; }
      Creatures.scene(null);
    }
    this.stats.fly = n;
  }
  // Second Builder (second-ground-life): Critters on their own sharp layer (painted areas, in squares like the effects)
  drawCrit(t) {
    const c = this.cv.crit;
    const items = typeof Creatures === 'object' ? this.map.fx.filter((f) => f.kind === 'region' && ((!this.potato && (f.preset === 'critters' || f.preset === 'crowd' || f.preset === 'traffic')) || f.preset === 'neon') && this.shown(f)) : [];
    this.stats.critters = items.filter((f) => f.preset === 'critters').length;
    this.stats.crowd = items.filter((f) => f.preset === 'crowd').length; // (Crowd, 6 Dec 2026: people on the same sharp layer)
    this.stats.traffic = items.filter((f) => f.preset === 'traffic').length; // (Traffic, 8 Dec 2026: cars on the same sharp layer)
    this.stats.neon = items.length - this.stats.critters - this.stats.crowd - this.stats.traffic; // (6 Dec 2026: neon signs too, their tubes sharp)
    if (!items.length) { this.stats.crowdPeople = 0; if (!c.empty) clearCanvas(c); showLayer(c, false); return; }
    showLayer(c, true);
    if (this.crowdLite && this.stats.crowd) { // (24 Dec 2026, the light version: a crowd 20 times a second, at once when anything about it changes)
      const v = this.v; const R = this.R || {}; const now = performance.now();
      const sig = JSON.stringify([v.x.toFixed(4), v.y.toFixed(4), v.zoom, this.ppi, R.x, R.y, c.el.width, c.el.height, items], (n, x) => (n === 'strokes' ? FX.strokeSig({ strokes: x }) : x));
      if (!c.empty && sig === this.critSig && now - this.critAt < LITE_GAP - 2) return;
      this.critSig = sig; this.critAt = now;
    }
    const ctx = startCanvas(c);
    this.mapXform(ctx, c.res);
    if (this.stats.crowd && typeof Crowd === 'object') { // (they make room where a token stands; in squares)
      const g = this.map.grid.size || 1;
      // (6 Dec 2026) and how much it rains here (a Rain layer in the weather, as it fades in and out): more umbrellas
      const w = this.map.weather; const wnow = this.freezeAt || Date.now(); let rain = 0;
      for (const L of (w && Array.isArray(w.layers) && w.layers) || []) if (L.type === 'rain' && !L.hidden) rain = Math.max(rain, FX.layerAlpha({ ...L, opacity: 1 }, wnow, FXDATA.CHANGE_S * 1000)); // (8 Dec 2026: how far it has faded in, not how see-through it is drawn: Rain starts at 50 % opacity since 7 Dec)
      this.stats.crowdRain = rain;
      Crowd.scene({ rain, quality: this.quality, mps: Geom.metresPerCell(this.map.grid), tokens: this.map.layers.filter((l) => l.role === 'token' && !l.hidden && !this.unseen.has(l.id)).map((l) => ({ x: l.x / g, y: l.y / g, r: (this.spanOf(l) / g) * 0.5 })) }); // (YD34: a hidden token stops nobody, on both screens alike)
    }
    if (this.stats.traffic && typeof Traffic === 'object') { // (Traffic: a token on the road stops the cars; in squares)
      const g = this.map.grid.size || 1;
      Traffic.scene({ dark: Vision.lightNow(this.map.light).darkness, mps: Geom.metresPerCell(this.map.grid), tokens: this.map.layers.filter((l) => l.role === 'token' && !l.hidden && !this.unseen.has(l.id)).map((l) => ({ x: l.x / g, y: l.y / g, r: (this.spanOf(l) / g) * 0.5 })) }); // (YD34: a hidden token stops nobody, on both screens alike)
    }
    const order = (f) => (f.preset === 'neon' ? 3 : f.preset === 'crowd' ? 2 : f.preset === 'traffic' ? 1 : 0);
    items.sort((a, b) => order(a) - order(b)); // (critters under the cars, the cars under the people, signs over them)
    const emps = this.stats.neon ? this.empAreas() : []; const now = this.freezeAt || Date.now();
    for (const f of items) {
      let fx = f.hidden ? { ...f, intensity: (f.intensity ?? 1) * 0.35 } : f;
      if (emps.length && f.preset === 'neon') { const q = (f.strokes || []).find((st) => !st.cut && st.pts && st.pts.length >= 2); if (q) { const e = Grenades.empK(emps, q.pts[0], q.pts[1], now, FX.seedOf(f.routeSeed || f.id)); if (e !== 1) fx = { ...fx, intensity: (fx.intensity ?? 1) * Math.min(1.3, e) }; } } // (an EMP puts a sign out too)
      FX.region(ctx, fx, t, this.cellK());
    }
    if (this.stats.traffic && typeof Traffic === 'object') { this.stats.trafficCars = Traffic.stats.cars; this.stats.trafficWaiting = Traffic.stats.waiting; this.stats.trafficLanes = Traffic.stats.lanes; }
    if (this.stats.crowd && typeof Crowd === 'object') { this.stats.crowdPeople = Crowd.stats.people; this.stats.crowdGroups = Crowd.stats.groups; this.stats.crowdFaded = Crowd.stats.faded; this.stats.crowdUmbrellas = Crowd.stats.umbrellas; }
  }
  drawAtmo(t) {
    this._lo = this.myMoments(Date.now()).find((m) => m.id === 'lightsout') || null;
    if (typeof Daylight === 'object') Daylight.wind(Trees.windOf(this.map)); // (review 14 Dec 2026: Sun through leaves bends and waves along the map's wind)
    if (typeof Creatures === 'object') Creatures.wind(Trees.windOf(this.map)); // Second Builder (second-water-works): steam and gas drift with the map's wind
    const eng = this.engineTest(); // (Beta 3.58: painted grass grows blades on the living layer instead; Beta 3.65: Water and the map's light effects are drawn there too)
    const flat = (f) => (this.flatCliffs && !this.minimal && f.kind === 'region' && CLIFFS.has(f.preset)) || (this.flatPreview && ((f.kind === 'region' && (f.preset === 'water' || f.preset === 'grass' ||
      (!this.minimal && (f.preset === 'drop' || f.preset === 'rise')))) || ((this.gm || !this.minimal || TV_FLAT.has(f.preset)) && this.standIn(f) && !(!this.gm && this.minimal && TV_REAL.has(f.preset)))));
    const cand = (f) => flat(f) || (this.minimal ? f.kind === 'region' && (f.preset === 'darkness' || (!this.gm && TV_REAL.has(f.preset))) : this.atmoCand(f, eng));
    // (YF6: on the TV what is shown, hidden, placed or removed fades; drawn at a part of its strength meanwhile)
    const all = this.gm || this.minimal ? this.map.fx.filter((f) => this.shown(f) && cand(f)) : this.fxFade(this.map.fx.filter(cand), Date.now()).map(([f, k]) => (k < 0.998 ? { ...f, intensity: (f.intensity ?? 1) * k } : f)); // (second-birds: what flies has the fly layer; second-ground-life: critters their own; Beta 3.65: the engine's surfaces theirs)
    all.sort((a, b) => (b.preset === 'fish') - (a.preset === 'fish')); // (second-ground-life: fish first, under any water painted here today. Fish look submerged by themselves; once Water is on the living layer this has no effect) // (Sway has a layer of its own; Roof only cuts the weather; Beta 3.54: a light put out has no flame)
    this.stats.emitters = all.filter((f) => f.kind === 'emitter').length;
    this.stats.regions = all.filter((f) => f.kind === 'region').length;
    // magical darkness goes on its own layer above the grid, so grid lines don't show through it
    const veil = all.filter((f) => f.kind === 'region' && f.preset === 'darkness');
    this.stats.veil = veil.length;
    // (Speed 6, WF5: on the TV, what lies far outside the table is not drawn at all. Every fire, smoke and painted area
    // of the whole map was worked out for every frame, also on a map many times the table's size. Far: more than six
    // times its own size and eight squares outside for a thing with a place; for a painted area, no point of it within
    // its brush and four squares of the table.)
    let seen = all;
    if (!this.gm) {
      const tr = this.tableRectInMap(); const cell = this.cellK();
      if (tr && tr.w > 0 && tr.h > 0 && cell > 0) {
        const inside = (x, y, pad) => x > tr.x - pad && x < tr.x + tr.w + pad && y > tr.y - pad && y < tr.y + tr.h + pad;
        seen = all.filter((f) => {
          if (this.trv && flat(f)) return true;
          if (f.kind !== 'region') { const p = this.fxPos(f); return inside(p.x, p.y, (f.r || 1) * 6 + cell * 8); }
          // (bug hunt MP3, 30 Nov 2026: by the stroke's box, not by its points. A big Box of mist over the whole map has
          // its corners and its dots far from the table, and was missing on the TV where the table showed its middle)
          for (const st of f.strokes || []) {
            const q = st.pts || []; const pad = (st.r || 0) + cell * 4;
            let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
            for (let i = 0; i + 1 < q.length; i += 2) { if (q[i] < x0) x0 = q[i]; if (q[i] > x1) x1 = q[i]; if (q[i + 1] < y0) y0 = q[i + 1]; if (q[i + 1] > y1) y1 = q[i + 1]; }
            if (x1 > tr.x - pad && x0 < tr.x + tr.w + pad && y1 > tr.y - pad && y0 < tr.y + tr.h + pad) return true;
          }
          return !(f.strokes && f.strokes.length); // (an area without strokes: left to the drawing, as before)
        });
      }
    }
    this.stats.offTable = all.length - seen.length;
    this.drawSun(seen, t);
    // (17 Dec 2026, Glinn: the wake did not show on painted water) the water goes under the wake whenever something on it
    // makes one: a travel asset (also one set Over) or a token on painted water
    const onWater = !this.wideOn && this.map && (this.wetTok || this.map.layers.some((l) => l.role === 'asset' && l.goes));
    const surf = (f) => onWater && f.kind === 'region' && SURFACE.has(f.preset);
    const layers = [[this.cv.surf, seen.filter((f) => surf(f))], [this.cv.atmo, seen.filter((f) => !veil.includes(f) && !surf(f))], [this.cv.veil, seen.filter((f) => veil.includes(f))]];
    const one = (ctx, f) => {
      let fx = f.hidden ? { ...f, intensity: (f.intensity ?? 1) * 0.35 } : f;
      if (this._lo && f.kind === 'emitter' && (f.bright > 0 || f.preset === 'shaft' || f.preset === 'window' || (typeof Daylight === 'object' && Daylight.isSun(f)))) fx = { ...fx, outK: this.outK(f) }; // a flame (a beam) goes out with the lights
      if (flat(f)) {
        const tr = this.trv;
        if (f.kind !== 'region') { const p = this.fxPos(f); FX.flatSpot(ctx, fx, p.x, p.y); }
        else if (!tr || !Travel.inBox(f)) FX.flatPreview(ctx, fx);
        else for (const j of tr.J) for (const k of tr.Jo || [0]) {
          ctx.save(); ctx.translate((tr.ax ? k : j) * tr.L[0], (tr.ax ? j : k) * tr.L[1]);
          FX.flatPreview(ctx, fx); ctx.restore();
        }
      }
      else if (f.kind === 'region') FX.region(ctx, fx, t, this.cellK());
      else { const p = this.fxPos(f); FX.emitter(ctx, fx, p.x, p.y, t); }
    };
    for (const [c, items] of layers) {
      if (!items.length) { clearCanvas(c); continue; }
      if (this.wideOn && c === this.cv.atmo && this.drawAtmoWide(c, items, one)) continue;
      const ctx = startCanvas(c);
      this.mapXform(ctx, c.res);
      for (const f of items) one(ctx, f);
    }
  }
  // (review 14 Dec 2026) Daylight's new kinds brighten the map itself: their light on a layer of its own, laid over the
  // map picture in 'color-dodge' mode (styles.css .sv-sun), so the floor's own colour is multiplied up; the layer is
  // out of the picture while none is on the map. What lies on top of them (a flare's sparks, dust, the leaves' shade)
  // is drawn with the other effects
  drawSun(items, t) {
    const c = this.cv.sun;
    const list = typeof Daylight === 'object' ? items.filter((f) => Daylight.isSun(f)) : [];
    this.stats.sun = list.length;
    if (!list.length) { if (!c.empty) { clearCanvas(c); Daylight.free(); } showLayer(c, false); return; }
    showLayer(c, true);
    const k = this.cellK(); const lite = !!this.lite && (this.trv ? [this.trv.B[0] * this.trv.g, this.trv.B[1] * this.trv.g] : [0, 0]);
    if (lite) { // (24 Dec 2026) the light version: 20 times a second beside faster effects, at once when anything about it changes
      const v = this.v; const R = this.R || {}; const now = performance.now();
      const sig = JSON.stringify([v.x.toFixed(4), v.y.toFixed(4), v.zoom, this.ppi, R.x, R.y, c.el.width, c.el.height, k, list, this._lo ? list.map((f) => this.outK(f)) : 0, list.map((f) => (f.attachTo ? this.fxPos(f) : 0))], (n, x) => (n === 'strokes' ? FX.strokeSig({ strokes: x }) : x));
      if (!c.empty && sig === this.sunSig && now - this.sunAt < LITE_GAP - 2) return;
      this.sunSig = sig; this.sunAt = now;
    } else if (this.sunSig) { this.sunSig = ''; Daylight.free(); }
    const ctx = startCanvas(c); this.mapXform(ctx, c.res);
    for (const f of list) {
      let fx = f.hidden ? { ...f, intensity: (f.intensity ?? 1) * 0.35 } : f;
      if (this._lo) fx = { ...fx, outK: this.outK(f) }; // (it goes out with the lights, as a light shaft)
      Daylight.light(ctx, fx, t, k, f.kind === 'region' ? null : this.fxPos(f), lite);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  // Prototype 5: wide. Effects on the table (and the selected one) are drawn every frame as always. The ones off the
  // table are kept as one picture, drawn again when something changed and otherwise now and then: about 15 times a
  // second when that is cheap, more seldom the longer it takes, and not at all when a grid square is only a few pixels
  // on the screen (nobody sees them move at that size). While the camera moves, the picture is shown where it belongs
  // until the next one is ready. Returns false when nothing lies off the table (the usual drawing does it).
  drawAtmoWide(c, items, one) {
    // A throttled snapshot would lag behind the ground and jump when the tile origin wraps.
    if (this.trv && Travel.moving(this.trv.tr)) {
      this.far = null;
      this.stats.far = 0;
      return false;
    }
    const tr = this.tableRectInMap(); const cell = this.cellK();
    const onTable = (f) => {
      if (this.fxPicked(f.id)) return true;
      if (f.kind !== 'region') { const p = this.fxPos(f); const r = (f.r || 1) * 3 + cell * 2; return p.x > tr.x - r && p.x < tr.x + tr.w + r && p.y > tr.y - r && p.y < tr.y + tr.h + r; }
      const pad = cell * 2;
      for (const s of f.strokes || []) { const q = s.pts || []; for (let i = 0; i + 1 < q.length; i += 2) if (q[i] > tr.x - pad && q[i] < tr.x + tr.w + pad && q[i + 1] > tr.y - pad && q[i + 1] < tr.y + tr.h + pad) return true; }
      return false;
    };
    const near = []; const far = [];
    for (const f of items) (onTable(f) ? near : far).push(f);
    this.stats.far = far.length;
    if (!far.length) { this.far = null; return false; }
    const B = this.far || (this.far = { el: document.createElement('canvas'), sig: '', at: 0, ms: 0, rect: null, res: 1 });
    const v = this.v; const R = this.R;
    // did one of them change? (looked at once per state from main, not per frame)
    if (B.rev !== this.mapRev) { B.rev = this.mapRev; const j = JSON.stringify(far); if (j !== B.json) { B.json = j; B.n = (B.n || 0) + 1; } }
    const sig = `${B.n || 0}|${this.quality || ''}|${this.rectSig}|${c.el.width}x${c.el.height}|${v.x},${v.y},${v.zoom}|${this.fxPickSig}|${this._lo ? 1 : 0}`;
    const now = performance.now();
    const small = cell * v.zoom * this.ppi * this.cam.s < 10;
    const every = Math.max(66, B.ms * 6);
    const due = B.sig !== sig ? now - B.at >= Math.max(40, B.ms * 2.5) || !B.rect : !small && !this.freezeAt && every <= 2000 && now - B.at >= every;
    if (due) {
      if (B.el.width !== c.el.width || B.el.height !== c.el.height) { B.el.width = c.el.width; B.el.height = c.el.height; }
      const bc = B.el.getContext('2d');
      bc.setTransform(1, 0, 0, 1, 0, 0); bc.globalAlpha = 1; bc.globalCompositeOperation = 'source-over';
      bc.clearRect(0, 0, B.el.width, B.el.height);
      this.mapXform(bc, c.res);
      for (const f of far) one(bc, f);
      bc.setTransform(1, 0, 0, 1, 0, 0); bc.globalAlpha = 1; bc.globalCompositeOperation = 'source-over';
      const took = performance.now() - now;
      B.ms = B.ms ? B.ms * 0.7 + took * 0.3 : took;
      B.sig = sig; B.at = now; B.rect = { ...R }; B.res = c.res;
      this.stats.farDraws = (this.stats.farDraws || 0) + 1;
    }
    const ctx = startCanvas(c);
    if (B.rect) {
      const same = B.rect.x === R.x && B.rect.y === R.y && B.rect.w === R.w && B.rect.h === R.h;
      if (same) ctx.drawImage(B.el, 0, 0);
      else ctx.drawImage(B.el, (B.rect.x - R.x) * c.res, (B.rect.y - R.y) * c.res, B.rect.w * c.res, B.rect.h * c.res);
    }
    this.mapXform(ctx, c.res);
    for (const f of near) one(ctx, f);
    return true;
  }

  drawLight(t) {
    const c = this.cv.light;
    const now = Vision.lightNow(this.map.light); // eases over some seconds after a change of mood
    let level = now.darkness;
    this.stats.darkness = Math.round(level * 1000) / 1000;
    this.dropGlowLevel(level); // (9 Dec 2026: Drop's lit windows, as strong as the night)
    const g = this.map.grid;
    // lights, plus flames (torches, campfires, candles) that carry their own light, in their own colour
    const idle = Vision.markersIdle(this.map); // (Prototype 17: the party marker rests while player tokens see for themselves)
    const lights = this.map.fx.filter((f) => FXDATA.givesLight({ ...f, lit: true }) && this.litK(f) > 0.004 && this.shown(f) && !Vision.idleMarker(f, idle)).map((f) => { // (Beta 3.54: not one that is put out; YE9: one just put out while it gutters)
      const p = this.fxPos(f);
      const D = Math.max(0.05, Geom.ftToIn(g, Math.max(f.dim || 0, f.bright || 0)));
      const color = f.color || (f.kind === 'light' ? '#ffcf8a' : '#ffb45a');
      // with line of sight the light stops at walls and closed doors
      const poly = Vision.lightPoly(this.map, p.x, p.y, D * 1.04, f); // (Beta 3.68: one on a wall lights only its own side)
      // (Beta 3.51: own: a colour picked away from the light's own. A light in its own colour throws no colour by day)
      const L = { x: p.x, y: p.y, B: Geom.ftToIn(g, f.bright || 0), D, color, sat: f.eye ? 0 : lightSat(f), own: ownColour(f, this.map), flicker: f.flicker, strength: (f.intensity ?? 1) * FX.waveOf(f, t) * this.outK(f) * this.litK(f), s: FX.seedOf(f.routeSeed || f.id), poly };
      // Beta 2: a bullseye lantern lights a cone, the way it faces (carried: the way the token faces)
      if (f.kind === 'light' && f.cone) { const a = this.facing(f); L.shapes = [[-14, 1], [-6, 0.55], [0, 0.4], [7, 0.25], [15, 0.15]].map(([dw, k]) => ({ poly: conePoly(p.x, p.y, a, Math.max(6, f.cone + dw), D * 1.05), k })); }
      return L;
    });
    // Beta 2: a light shaft lights its beam; a fire vent lights up while it bursts
    for (const f of this.map.fx) {
      if (f.kind !== 'emitter' || !this.shown(f)) continue;
      const p = this.fxPos(f);
      if (f.preset === 'shaft' || f.preset === 'window') { // 4.9: a soft picture of where the light falls, no hard steps
        const mask = FX.lightMask(f, f.r || 1);
        const sun = f.preset === 'window';
        lights.push({ x: p.x, y: p.y, B: mask.reach * 0.55, D: mask.reach, color: f.color || (sun ? '#ffe2ae' : '#fff1c9'), sat: f.color ? 0.6 : sun ? 0.3 : 0.25, flicker: false, strength: (f.intensity ?? 1) * this.outK(f), s: FX.seedOf(f.routeSeed || f.id), poly: null, mask });
      } else if (typeof Daylight === 'object' && Daylight.isSun(f)) { // (review 14 Dec 2026: Daylight's new kinds, as a window light: they lift the dark where they fall; no sight)
        for (const L of Daylight.lights(f, this.cellK(), p.x, p.y)) lights.push({ ...L, strength: L.strength * this.outK(f) });
      } else if (GLOWS[f.preset]) { // magic that glows: it shows in the dark
        const G = GLOWS[f.preset]; const r = f.r || 1;
        lights.push({ x: p.x, y: p.y, B: r * G.b, D: r * G.d, color: f.color || G.color, sat: 0.6, flicker: !!G.flicker, strength: G.k * (f.intensity ?? 1), s: FX.seedOf(f.routeSeed || f.id), poly: null, twin: FXDATA.givesLight(f) }); // (twin: it is in the list as a light already; the wet floor mirrors it once, neon.js)
      } else if (f.preset === 'vent' && f.variant === 'fire') {
        const v = FX.ventLevel(f, t);
        if (v > 0.02) { const r = f.r || 1; lights.push({ x: p.x, y: p.y, B: r * 1.6 * v, D: r * 3.2 * v + 0.3, color: f.color || '#ff8a2a', sat: 0.5, flicker: true, strength: v * (f.intensity ?? 1), s: FX.seedOf(f.routeSeed || f.id), poly: null }); }
      } else if (f.preset === 'wire') { // (15 Dec 2026) Live wires: a flash of light while it discharges
        const v = FX.wireLevel(f, t);
        if (v > 0.02) { const r = f.r || 1; lights.push({ x: p.x, y: p.y, B: r * 0.7, D: r * 2.2 + 0.3, color: f.color || '#9fc8ff', sat: 0.6, flicker: true, strength: 0.75 * v * (f.intensity ?? 1), s: FX.seedOf(f.routeSeed || f.id), poly: null }); }
        const e = FX.wireEmbers(f, t); // (its sparks lying on the floor: a faint warm light that goes with them)
        if (e > 0.02) { const r = f.r || 1; lights.push({ x: p.x, y: p.y, B: r * 0.35, D: r * 1.5 + 0.2, color: '#ff9a3c', sat: 0.6, flicker: false, strength: 0.42 * e * (f.intensity ?? 1), s: FX.seedOf(f.routeSeed || f.id), poly: null }); }
      }
    }
    // Beta 2: lava and burning ground light up a dark map along where they are painted
    for (const f of this.map.fx) if (f.kind === 'region' && (f.preset === 'lava' || f.preset === 'burning' || f.preset === 'glow') && this.shown(f)) lights.push(...FX.regionLights(f, this.cellK()));
    if (typeof Daylight === 'object') for (const f of this.map.fx) if (f.kind === 'region' && Daylight.isSun(f) && this.shown(f)) for (const L of Daylight.lights(f, this.cellK())) lights.push({ ...L, strength: L.strength * this.outK(f) }); // (review 14 Dec 2026: Sun through leaves, God rays)
    if (level > 0) for (const L of this.glowLights()) lights.push(L); // (18 Dec 2026: a travel asset's magic glow shows in the dark)
    // (6 Dec 2026) a neon sign lights the map along its tubes, as bright as they are now (neon.js)
    if (typeof Neon === 'object') for (const f of this.map.fx) if (f.kind === 'region' && f.preset === 'neon' && this.shown(f)) lights.push(...this.neonPolys(f, Neon.lights(f, t, this.cellK())));
    // darkvision: around the party the dark lifts to a cool, colourless dim light
    // (YE19: only where sight needs light, from just under 50 %: Dawn and Dusk look like day round an elf, as the fog has it)
    const dvK = Math.max(0, Math.min(1, (level - (Vision.DARK - 0.05)) / 0.1));
    for (const f of dvK > 0 ? this.map.fx : []) {
      if (f.kind !== 'light' || f.preset !== 'party' || !(f.darkvision > 0) || !this.shown(f) || Vision.idleMarker(f, idle)) continue;
      const p = this.fxPos(f);
      const D = Geom.ftToIn(g, f.darkvision);
      // (Prototype 14: brighter than before, colourless (the grey layer below) and fading dark towards its edge)
      lights.push({ x: p.x, y: p.y, B: D * 0.55, D, color: '#9aa3b0', sat: 0, flicker: false, strength: 0.72 * dvK, s: 0, poly: Vision.lightPoly(this.map, p.x, p.y, D * 1.02), dv: true });
    }
    // (15 Dec 2026) the glows' soft light: a picture of where it falls, over the whole map picture (turned as it is); the
    // fire's layer flickers. soft: no place of its own, so an EMP, the darkvision and the wet floor's mirror leave it be
    const sf = this.softL;
    if (sf && sf.w > 0) for (const ly of sf.layers) {
      const fl = ly.fire ? 0.93 + 0.045 * Math.sin(t * 9.1) + 0.025 * Math.sin(t * 23.3 + 1.7) * Math.sin(t * 3.7) : 1;
      for (const o of this.wetCopies() || [[0, 0]]) lights.push({ x: sf.x + sf.w / 2 + o[0], y: sf.y + sf.h / 2 + o[1], B: 0, D: Math.hypot(sf.w, sf.h) / 2, // (audit 25 Dec 2026: on every copy of a travelling map's picture, it was on one)
        color: '#ffffff', sat: 0.55, own: false, flicker: false, strength: fl, s: 0, poly: null, soft: true,
        mask: { img: ly.img, tint: ly.tint, ang: sf.th || 0, u0: -sf.w / 2, v0: -sf.h / 2, len: sf.w, wid: sf.h, reach: Math.hypot(sf.w, sf.h) / 2 } });
    }
    // (6 Dec 2026) an EMP's ring puts out the lights it passes for a moment (grenades.js)
    const emps = this.empAreas();
    if (emps.length) { const now = this.freezeAt || Date.now(); for (const L of lights) if (!L.dv && !L.soft) { const f = Grenades.empK(emps, L.x, L.y, now, L.s); if (f !== 1) L.strength = (L.strength ?? 1) * f; } }
    this.stats.empCut = emps.length ? lights.filter((L) => !L.dv && L.strength < 0.05).length : 0;
    this.drawDarkvision(sf ? lights.filter((L) => !L.soft) : lights, level);
    // the colour the lights throw on the map (also in daylight, more gently)
    const gc = this.cv.glow;
    const coloured = lights.filter((L) => L.sat > 0.02);
    this.stats.glows = coloured.length;
    if (coloured.length) FX.glow(startCanvas(gc), gc.el.width, gc.el.height, level, coloured, t, () => this.mapXform(gc.ctx, gc.res));
    else clearCanvas(gc);
    const hard = sf ? lights.filter((L) => !L.soft) : lights;
    this._wetLights = hard; // (the rain near a light takes its colour, drawWeather)
    this.drawWet(hard, level, t);
    // Lights out: the whole scene sinks a little darker too
    const lo = this._lo ? Moments.level(this._lo, Date.now()) : 0;
    if (lo > 0) level = Math.min(1, level + (1 - level) * 0.28 * lo);
    this.stats.lightsOut = lo > 0 ? Math.round(lights.reduce((a, L) => a + (L.strength < 0.05 ? 1 : 0), 0)) : null;
    if (level <= 0) { clearCanvas(c); this.stats.lights = 0; return; }
    this.stats.lights = hard.length; // (15 Dec 2026: the glows' soft light is not counted)
    this.stats.shadowed = lights.filter((L) => L.poly).length;
    const ctx = startCanvas(c);
    const L = this.map.light;
    FX.darkness(ctx, c.el.width, c.el.height, level, lights, t, () => this.mapXform(ctx, c.res),
      { tint: now.tint, seen: L.memory && L.seen && L.seen.length ? this.seenMask(c) : null });
  }

  // (6 Dec 2026, Glinn: "the wet floor effect from neon rain goes beyond walls") With line of sight a neon sign's light
  // stops at walls and closed doors as a lamp's does, and so do its mirror in a wet floor, its haze in Neon fog and its tinted drops: every point
  // of its tube gets its lit shape (a little longer than its light, for the mirror), kept until the sign or the walls change.
  neonPolys(f, L) {
    if (!L.length || !Vision.on(this.map)) return L;
    const m = this.map; const k = this.cellK();
    const sig = `${m.id}|${Vision.wallSig(m)}|${Vision.rockOf(m)}|${k}|${L.length}|${L.reduce((a, x) => a + x.x * 31 + x.y * 17 + x.D, 0)}`;
    const C = this._neonPolys || (this._neonPolys = new Map());
    let e = C.get(f.id);
    if (!e || e.sig !== sig) {
      if (C.size > 64) C.clear();
      e = { sig, polys: L.map((x) => Vision.lightPoly(m, x.x, x.y, Math.max(x.D * 1.04, x.D + 3 * k))) };
      C.set(f.id, e);
    }
    for (let i = 0; i < L.length; i++) L[i].poly = e.polys[i];
    return L;
  }
  // 6 Dec 2026: the EMPs shown on this map, where they are (Grenades.empK)
  empAreas() {
    if (typeof Grenades !== 'object' || !this.map) return [];
    return this.map.spells.filter((s) => s.skin === 'emp' && this.shown(s)).map((s) => { const g = this.spellGeom(s); const T = g.tpl; return { id: s.id, t0: s.t0, skin: 'emp', _O: { x: T.cx ?? T.origin.x, y: T.cy ?? T.origin.y }, _R: T.R || T.extent / 2 }; });
  }
  // 8 Dec 2026 (Glinn: "They collide in their function at the moment. I want them to be sepperated"): Draw's Wet floor
  // mirrors the lights by itself, whatever the weather (drawWetFloor). Neon fog, the weather layer that was Wet ground
  // (6 Dec), lays its haze, streaks and flares over that on the same layer (neon.js fog): it mirrors nothing
  fogLayer() { const w = this.map.weather; return w && Array.isArray(w.layers) ? w.layers.find((l) => l.type === 'neon' && !l.hidden) || null : null; }
  // (24 Dec 2026) the light version (50 % and 25 %): the mirror 20 times a second, as the living layer under it, and at once
  // when the view, a token or anything else of the map changed or its ground slides; in between it stays as it is. Each
  // light's streaks are kept (neon.js keptFor) and drawn anew in turn, each about 3 times a second (6 with strong
  // ripples, the soft film 2). true: nothing to draw now. Traffic's cars and Crowd's people are cut from it in every picture
  wetStep() {
    const c = this.cv.wet; const K = this.wetK || (this.wetK = { sig: '', at: 0, step: 0, floor: false, part: false, m: [0, 1, 2, 3].map(() => ({ m: new Map(), pass: 0 })) });
    const v = this.v; const R = this.R; let s = 0; for (const l of this.map.layers) if (l.role === 'token') s += l.x * 31 + l.y * 17 + (l.rotation || 0) + (l.size || 1) * 7;
    const sig = [this.map.id, this.mapRev, c.el.width, c.el.height, c.res, v.x, v.y, v.zoom, this.ppi, R ? R.x : 0, R ? R.y : 0, s].join('|');
    const now = performance.now(); const due = now - K.at >= LITE_GAP - 2;
    if (this.raf && K.floor && !c.empty && !due && sig === K.sig && !this.stats.traffic && !this.stats.crowd) { K.part = true; return true; }
    if (due) { K.at = now; K.step++; }
    K.sig = sig; K.part = false;
    return false;
  }
  // what Neon.wet needs to keep the streaks of picture i (0 water, 1 film, 2 middles, 3 the plain ones); null: not light
  wetKeep(i, o) {
    const K = this.lite ? this.wetK : null; if (!K) return null;
    const mv = o.move ?? 1; const speed = Number((this.map.live && this.map.live.wet && this.map.live.wet.speed) ?? 1) || 0;
    return Object.assign(K.m[i], { step: K.step, every: i === 1 ? 12 : mv * (o.wob ?? 1) * speed > 3 ? 3 : 6, moves: mv > 0.001 || o.broken > 0 || (i === 0 && o.bands > 0) }); // (still water: its film and middles stand)
  }
  drawWet(lights, level, t) {
    if (!this.lite) this.wetK = null; else if (this.wetStep()) return;
    const c = this.cv.wet; const L = this.fogLayer(); const w = this.map.weather; const neon = typeof Neon === 'object';
    const A = L && neon && lights.length ? FX.layerAlpha(L, Date.now(), FXDATA.CHANGE_S * 1000) : 0;
    this.stats.fog = 0; this.stats.wetFloor = 0; this.stats.wetCut = 0; this.stats.wetCutSec = 0; this.stats.wetCutCars = 0; this.stats.wetCutPeople = 0;
    const floor = neon && (lights.length || this.mapGlowGrain()) && this.drawWetFloor(lights, level, t); if (this.wetK) this.wetK.floor = !!floor;
    if (A <= 0.003) { if (!floor) { if (!c.empty) clearCanvas(c); showLayer(c, false); } if (this.fogPic && this.fogPic.sig) { this.fogPic.el.width = this.fogPic.el.height = 1; this.fogPic.sig = ''; this.fogPic.n = 0; } return; } // (no fog: its kept picture is let go)
    let ctx;
    if (floor) { ctx = c.ctx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; } // (over the floor's mirror, which is drawn)
    else { showLayer(c, true); ctx = startCanvas(c); }
    // (8 Dec 2026) the fog stands still: its picture is kept and laid over each frame, and drawn anew only when the view,
    // the layer, the darkness or a light changed. A light's strength counts from 0.04 on: a slow flicker draws it now and
    // then, a stutter at once
    const F = this.fogPic || (this.fogPic = { el: document.createElement('canvas'), g: null, sig: '', s: [], n: 0 }); if (!F.g) F.g = F.el.getContext('2d');
    const v = this.v; const R = this.R; const fo = { A: Math.round(A * 100) / 100, amt: L.amount ?? 1, size: L.size ?? 1, haze: L.haze, streak: L.streak, flare: L.flare, level: Math.round(level * 100) / 100, k: this.cellK() };
    let sum = 0; for (const x of lights) { sum += x.x * 31 + x.y * 17 + x.D * 7 + (x.neon ? 3 : 0); if (typeof x.color === 'string') for (let i = 0; i < x.color.length; i++) sum += x.color.charCodeAt(i) * (i + 1); if (x.poly) for (let i = 0; i < x.poly.length; i++) sum += x.poly[i] * ((i & 7) + 1); }
    const sig = [c.el.width, c.el.height, c.res, v.x, v.y, v.zoom, this.ppi, R ? R.x : 0, R ? R.y : 0, fo.A, fo.amt, fo.size, fo.haze, fo.streak, fo.flare, fo.level, fo.k, lights.length, sum].join('|');
    let anew = sig !== F.sig || F.s.length !== lights.length;
    if (!anew) for (let i = 0; i < lights.length; i++) if (Math.abs((lights[i].strength ?? 1) - F.s[i]) > 0.04) { anew = true; break; }
    if (anew) {
      if (F.el.width !== c.el.width || F.el.height !== c.el.height) { F.el.width = c.el.width; F.el.height = c.el.height; }
      F.g.setTransform(1, 0, 0, 1, 0, 0); F.g.globalAlpha = 1; F.g.globalCompositeOperation = 'source-over'; F.g.clearRect(0, 0, F.el.width, F.el.height);
      this.mapXform(F.g, c.res);
      F.n = Neon.fog(F.g, lights, fo); F.sig = sig; F.s = lights.map((x) => x.strength ?? 1);
      this.stats.fogDrawn = (this.stats.fogDrawn || 0) + 1;
    }
    this.stats.fog = F.n;
    if (F.n) { ctx.globalCompositeOperation = 'screen'; ctx.drawImage(F.el, 0, 0); ctx.globalCompositeOperation = 'source-over'; } // (laid over as its pieces were drawn: 'screen', which gives the same whether piece by piece or all at once)
    this.mapXform(ctx, c.res);
    this.wetUnderTokens(ctx);
  }
  // (7 Dec 2026, Glinn: "Effect is on top of token") The mirror lies on the ground, but its layer is above the tokens
  // (it must stay bright in the dark, so it is blended over the light): a token standing in it was covered by the streaks
  // of the light it carries. Where a token's picture is, the mirror is cut out, with a soft edge (the token glides to a
  // new place, the cut jumps there). ctx: the wet layer's, in map units.
  // (8 Dec 2026, Glinn: "Rain effect is on top of a placed car") the same round the pieces of Tactical (devices, traps,
  // cover, vehicles, wrecks: security.js places, where drawBodies draws them; a hidden one only on the GM screen, where
  // it is drawn) and, unless cars is false, round Traffic's cars where they are this frame (wetUnderCars)
  // a token's picture cut from a layer above it by its own outline (ctx in map units, 'destination-out' set; d: the side of
  // its picture's box, a: how much); false: a picture not loaded yet, a video
  cutToken(ctx, l, x, y, d, a, tilt = 0) {
    const nd = this.nodes.get(l.id); const im = nd && nd.media && nd.media.tagName === 'IMG' && nd.media.complete && nd.media.naturalWidth ? nd.media : null;
    const cut = im ? tokenCut(im) : null; if (!cut) return false;
    const R = ringOk(l.ring); const D = R ? d / (2 * R.r) : d; // (point 21: with its own ring the picture is bigger and shifted)
    const f = im.naturalWidth / im.naturalHeight; const w = f >= 1 ? D : D * f; const hh = f >= 1 ? D / f : D; // (object-fit: contain)
    ctx.globalAlpha = a; ctx.save(); ctx.translate(x, y); const turn = (l.rotation || 0) + tilt; if (turn) ctx.rotate((turn * Math.PI) / 180);
    if (R) ctx.translate((0.5 - R.cx) * D, (0.5 - R.cy) * D);
    ctx.drawImage(cut.c, -w / 2 - cut.px * w, -hh / 2 - cut.py * hh, w * (1 + 2 * cut.px), hh * (1 + 2 * cut.py));
    ctx.restore(); return true;
  }
  // (27 Dec 2026, Glinn: "for auras, make it so the token is not hidden below the effect") a token shows above its own
  // aura: its outline and its number are cut from what the aura paints. Where it shows now (on the TV it glides behind a
  // drag), the side of its picture's box
  auraAt(l) {
    const n = this.nodes.get(l.id); const sh = this.shares && this.shares.get(l.id); const f1 = this.spanOf(l); const c = this.travelCorr(l);
    let x = l.x + (sh ? sh[0] * f1 : 0); let y = l.y + (sh ? sh[1] * f1 : 0);
    if (n && n.el.classList.contains('sv-drag')) {
      const cs = getComputedStyle(n.el); const X = (parseFloat(cs.left) + parseFloat(cs.width) / 2) / this.ppi; const Y = (parseFloat(cs.top) + parseFloat(cs.height) / 2) / this.ppi;
      if (Number.isFinite(X) && Number.isFinite(Y)) { x = X; y = Y; }
    }
    const r = (n && n.rock) || [0, 0, 0]; // (on a boat: it rocks)
    return { x: x + c[0] + r[0], y: y + c[1] + r[1], tilt: r[2], d: f1 * (sh ? sh[2] || 0.5 : 1) * this.picOf(l), badge: n && n.badge && n.badge.offsetWidth ? n.badge : null };
  }
  auraShape(ctx, l, at, op) { // (ctx in map units)
    const { x, y, d, badge: b } = at; const a = l.opacity ?? 1; const k = this.ppi;
    ctx.save(); ctx.globalCompositeOperation = op; ctx.fillStyle = '#000';
    if (!this.cutToken(ctx, l, x, y, d, a, at.tilt)) { ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, d / 2, 0, Math.PI * 2); ctx.fill(); }
    if (b) { const w = b.offsetWidth / k; const h = b.offsetHeight / k; ctx.globalAlpha = a; ctx.beginPath(); ctx.roundRect(x - d / 2 + b.offsetLeft / k, y - d / 2 + b.offsetTop / k, w, h, h / 2); ctx.fill(); }
    ctx.restore();
  }
  // what other areas have painted over the token so far, in its outline: put back once its aura is cut there
  auraKeep(ctx, l, at) {
    const m = ctx.getTransform(); const R = ringOk(l.ring); const half = (R ? at.d / (2 * R.r) : at.d) * 1.2 * m.a;
    const X = Math.floor(at.x * m.a + m.e - half); const Y = Math.floor(at.y * m.d + m.f - half); const w = Math.ceil(2 * half) + 2;
    const c = this.auraCv || (this.auraCv = document.createElement('canvas')); if (c.width < w) c.width = c.height = w;
    const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, c.width, c.height);
    g.setTransform(m.a, 0, 0, m.d, m.e - X, m.f - Y); this.auraShape(g, l, at, 'source-over');
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-in'; g.drawImage(ctx.canvas, -X, -Y);
    return () => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(c, 0, 0, w, w, X, Y, w, w); ctx.restore(); };
  }
  // a token's look or place changed by itself: its aura is painted anew (a still screen paints nothing on its own)
  auraSoon(id) { if (this.map && (this.map.spells || []).some((x) => x.shape === 'aura' && x.attachTo && (!id || x.attachTo === id))) this.redrawSoon(); }
  wetUnderTokens(ctx, cars = true) {
    const g = this.map.grid.size || 1; let n = 0; let shaped = 0;
    ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000';
    for (const l of this.map.layers) {
      if (l.role !== 'token' || this.gone(l)) continue;
      const to = this.gOn && this.trv ? this.travelOff(l) : null; const sh = this.shares && this.shares.get(l.id); const f1 = this.spanOf(l); // (a shared square: half the size, beside the others)
      const lx = l.x + (to ? to[0] + this.trv.s[0] : 0) + (sh ? sh[0] * f1 : 0); const ly = l.y + (to ? to[1] + this.trv.s[1] : 0) + (sh ? sh[1] * f1 : 0); // (24 Dec 2026: on a travelling map where it shows, travelNode)
      const d = f1 * (sh ? sh[2] || 0.5 : 1) * this.picOf(l); // (the side of its picture's box: a round token fills its circle, a square one all of it)
      // (8 Dec 2026, Glinn: a square showed round a see-through token) cut by the picture's own outline, soft and a
      // little wider; a picture not loaded yet (or a video) as before: a soft rounded square
      if (this.cutToken(ctx, l, lx, ly, d, 1)) shaped++;
      else for (const [k, a] of [[1.14, 0.4], [1.07, 0.6], [1, 1]]) { ctx.globalAlpha = a; ctx.beginPath(); ctx.roundRect(lx - (d * k) / 2, ly - (d * k) / 2, d * k, d * k, d * k * 0.3); ctx.fill(); }
      n++;
    }
    let ns = 0;
    const marks = typeof Security === 'object' && Security.places ? (this.map.marks || []).filter((x) => x.kind === 'sec' && (this.gm || !x.hidden)) : [];
    if (marks.length) for (const p of Security.places(marks, { k: this.cellK(), gm: this.gm, mps: Geom.metresPerCell(this.map.grid) })) { picCut(ctx, p.im, p.x, p.y, p.rot, p.w, p.h, 1); ns++; }
    ctx.restore();
    this.stats.wetCut = n; this.stats.wetCutShaped = shaped; this.stats.wetCutSec = ns;
    if (cars) this.wetUnderCars(ctx);
  }
  // (8 Dec 2026) Traffic's cars drive on while the mirror's pictures are kept (drawWetGlint): they are cut from the wet
  // layer's finished picture every frame, where drawCrit has just drawn them (Traffic.shownCars), as faint as they show.
  // ctx: the wet layer's, in map units
  wetUnderCars(ctx) {
    let n = 0;
    if (this.stats.traffic && typeof Traffic === 'object' && Traffic.shownCars) {
      const list = Traffic.shownCars(this.map.fx.filter((f) => f.kind === 'region' && f.preset === 'traffic' && this.shown(f)));
      const k = this.cellK(); // (the cars are in squares)
      if (list.length) {
        ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000';
        for (const c of list) if (c.a > 0.01) { picCut(ctx, c.im, c.x * k, c.y * k, c.ang - Math.PI / 2, c.wid * k, c.len * k, c.a); n++; } // (a picture's front faces down)
        ctx.restore();
      }
    }
    this.stats.wetCutCars = n;
    // (8 Dec 2026, Glinn: "Yes, fix Crowd") Crowd's people too, where drawCrit has just drawn them
    let np = 0;
    if (this.stats.crowd && typeof Crowd === 'object' && Crowd.cutPeople) {
      ctx.save(); ctx.globalCompositeOperation = 'destination-out';
      np = Crowd.cutPeople(ctx, this.map.fx.filter((f) => f.kind === 'region' && f.preset === 'crowd' && this.shown(f)), this.cellK());
      ctx.restore();
    }
    this.stats.wetCutPeople = np;
  }

  // (6 Dec 2026) Draw's Wet floor (living.js) mirrors the lights as the wet street does, but only in its water: the same
  // streaks (Neon.wet), kept where the wet floor stands at the map's Amount, whatever the weather (8 Dec 2026:
  // the weather has no mirror of its own any more). false: there is no wet floor to show them in
  // (7 Dec 2026) a wet floor with Grain on a map whose own lights it mirrors (living.js makeGlow): its mirror is drawn
  // though no light is placed on the map, for those lights to glitter in the grain
  mapGlowGrain() { const L = this.lcv && this.lcv.L; const Wf = this.map && this.map.live && this.map.live.wet; return !!(L && L.glowCv && L.kinds && L.kinds.wet && Wf && Wf.grain > 0 && Wf.sees !== 'colour'); }
  // (24 Dec 2026) on a travelling map the picture lies several times side by side, and its wet floor with it: the mirror is
  // kept to it on every copy (it was on one). null: the picture lies once, all as before
  wetCopies() {
    const t = this.gOn ? this.trv : null; if (!t) return null;
    const J = t.J; const Jo = t.Jo || [0]; if (J.length * Jo.length < 2) return null;
    return J.flatMap((j) => Jo.map((k) => (t.ax ? [k * t.L[0], j * t.L[1]] : [j * t.L[0], k * t.L[1]])));
  }
  // g (in map units) is kept to the map picture, on every copy (a hair over each edge, so no seam shows between two)
  wetClip(g, s, turn, copies) {
    const m0 = g.getTransform(); const e = copies ? 1 / Math.max(1e-6, Math.abs(m0.a)) : 0; g.beginPath();
    for (const o of copies || [[0, 0]]) { g.setTransform(m0); if (copies) g.translate(o[0], o[1]); turn(g); g.rect(s.x - e, s.y - e, s.w + 2 * e, s.h + 2 * e); }
    g.setTransform(m0); g.clip();
  }
  // what is on g stays only where the mask is, on every copy (all of them in one picture first: one after the other each
  // would take away what the others keep)
  wetKeepIn(g, mask, s, turn, copies) {
    const m0 = g.getTransform(); g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 1; g.imageSmoothingEnabled = true;
    if (!copies) { turn(g); g.drawImage(mask, s.x, s.y, s.w, s.h); return; }
    const w = g.canvas.width; const h = g.canvas.height; const K = this.wetTile || (this.wetTile = (() => { const el = document.createElement('canvas'); return { el, g: el.getContext('2d') }; })());
    if (K.el.width !== w || K.el.height !== h) { K.el.width = w; K.el.height = h; }
    const q = K.g; q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, w, h); q.imageSmoothingEnabled = true;
    for (const o of copies) { q.setTransform(m0); q.translate(o[0], o[1]); turn(q); q.drawImage(mask, s.x, s.y, s.w, s.h); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(K.el, 0, 0); g.setTransform(m0);
  }
  drawWetFloor(lights, level, t) {
    const c = this.cv.wet; const L0 = this.lcv && this.lcv.L; const s = L0 && L0.src;
    if (!s || !L0.kinds || !L0.kinds.wet || typeof L0.wetMask !== 'function' || !this.livingOn()) return false;
    const Wf = (this.map.live && this.map.live.wet) || {}; const rr = Math.max(0, Math.min(1, Wf.refl ?? 0.4)) / 0.4;
    const th = (this.bgTurn() * Math.PI) / 180; const cx = s.x + s.w / 2; const cy = s.y + s.h / 2;
    const turn = (g) => { if (th) { g.translate(cx, cy); g.rotate(th); g.translate(-cx, -cy); } }; // (a turned map picture: its wet floor turns with it, the lights stay where they are)
    // (7 Dec 2026) the streaks as strong as the floor's Reflection (0.85 at its default, as before), and the longer the
    // more it mirrors; with Reflects Lights they are all it shows, so a third stronger. Ripples shake them as they bend
    // the picture under them (the streaks are drawn here and do not bend with it)
    // (7 Dec 2026, Glinn: "Ripple speed didn't seem to do anything") the streaks move by the floor's own clock, which
    // runs at Ripple speed (living.js clock.wet: time added up at that speed, never time times the speed); they had a
    // clock of their own at one speed, and with Reflects Lights they are nearly all that moves
    const wt = L0.clock && Number.isFinite(L0.clock.wet) ? L0.clock.wet : t % 6283.2;
    const o = { A: 0.85 * rr ** 0.85 * (Wf.sees === 'lights' ? 1.35 : 1), amt: 1, size: 0.9 * (0.75 + 0.25 * rr), ts: wt * 0.35, wob: 1 + 3 * Math.max(0, Math.min(1, Wf.ripple || 0)), calm: Math.max(0, rr - 1) / 1.5, pool: Math.max(0, rr - 1.1) / 1.4, level, k: this.cellK() };
    // (7 Dec 2026, a wet street at night) its length, width, way and bars (Neon.wet: not handed at their defaults, so it
    // draws as before); with Grain, a Damp film or another Glow the mirror is drawn by its own small program (wet-glint.js)
    const W = wetLookOf(Wf); Object.assign(o, W.geo);
    o.bands = W.bands; // (8 Dec 2026, Glinn: "We lost the moving stripe in the floor function") Moving bands: how deep the bands are that travel down each streak, at Ripple speed; they are the floor's own, with or without Ripples
    // (8 Dec 2026, Glinn: the mirror itself should ripple) Wobble: the plain streaks wave sideways as the old Neon streets
    // did, by the floor's clock (Neon.wet); with its own program they are bent in the program instead (drawWetGlint)
    // (8 Dec 2026, Glinn: "Add a Speed slider for the wobble") by Wobble's own clock instead, at its Speed (living.js
    // clock.wob; at 1× and Ripple speed 1× the floor's, as before), as the map's mirror is
    W.clock = L0.clock && Number.isFinite(L0.clock.wob) ? L0.clock.wob : wt;
    o.mwob = W.mwob; o.mts = W.clock * 0.35;
    this.stats.wetGL = false; this.stats.wetTs = o.ts; this.stats.wetWobT = W.clock; this.stats.wetBent = 0; this.stats.wetGrain = W.grain; this.stats.wetMwob = W.mwob;
    if (W.gl && typeof WetGlint === 'object' && typeof L0.wetMasks === 'function') {
      if (!this.unGlint) this.unGlint = WetGlint.on(() => { if (!this.dead && this.map) this.redrawSoon(); });
      if (WetGlint.ready()) {
        const M2 = L0.wetMasks(this.map.live || {});
        if (!M2 || !M2.n) return false;
        if (this.drawWetGlint(lights, t, s, turn, M2, o, W)) return true;
      }
    }
    if (!lights.length) return false; // (no light placed: the plain streaks have nothing to draw)
    const M = L0.wetMask(this.map.live || {});
    if (!M || !M.n) return false;
    if (W.gl) o.A *= Math.min(1.5, W.glow); // (no program for it here: the plain streaks, as bright as Glow says)
    showLayer(c, true);
    const ctx = startCanvas(c);
    this.mapXform(ctx, c.res);
    const m0 = ctx.getTransform();
    ctx.save(); // (only over the map picture: what is drawn into it is then cut to the wet floor)
    const copies = this.wetCopies(); this.stats.wetCopies = copies ? copies.length : 1;
    this.wetClip(ctx, s, turn, copies);
    this.wetReach(lights);
    // (7 Dec 2026, Glinn: "The reflection pattern here are very straight lines. Can we make them a bit wavy?") the lines
    // are the seams where two slices of a streak overlap, each dead straight. The streaks are drawn aside and brought
    // over in thin upright strips, each a little higher or lower than the one beside it: two slow waves across the map,
    // travelling with the floor's clock. (Bending every slice by itself cost 10 to 50 ms a frame: measured, dropped.)
    // Asphalt's mirror has no seams (its slices meet without overlap) and stays as it is
    o.keep = this.wetKeep(3, o);
    const amp = 0.07 * o.k * Math.abs(m0.d); let n = 0; // (the wave's height in the layer's dots)
    if (amp >= 0.4) {
      const W = c.el.width; const H = c.el.height; const B = this.wetWave || (this.wetWave = (() => { const el = document.createElement('canvas'); return { el, g: el.getContext('2d') }; })());
      if (B.el.width !== W || B.el.height !== H) { B.el.width = W; B.el.height = H; }
      const g = B.g; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H); g.setTransform(m0);
      n = Neon.wet(g, lights, o);
      if (n) {
        // only where streaks can be: from the leftmost light to the rightmost, and a streak's half width more
        let xa = Infinity; let xb = -Infinity; for (const x of lights) if (x.color && !x.mask && !x.dv) { xa = Math.min(xa, x.x); xb = Math.max(xb, x.x); }
        const far = 10 * o.k; const p0 = Math.max(0, Math.floor((xa - far) * m0.a + m0.e)); const p1 = Math.min(W, Math.ceil((xb + far) * m0.a + m0.e)); const sw = 3; // (3 dots: at 4 the steps from strip to strip showed as small teeth on the lines)
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = true;
        for (let px = p0; px < p1; px += sw) {
          const u = (px + sw / 2 - m0.e) / (m0.a * o.k); // (where on the map, in squares: the waves stay with the map as the view moves)
          const dy = amp * (0.7 * Math.sin(4.6 * u + 0.9 * o.ts) + 0.3 * Math.sin(-8.3 * u - 1.4 * o.ts + 1.7)); // (waves 1.4 and 0.75 squares long: a streak shows about one of them)
          ctx.drawImage(B.el, px, 0, sw, H, px, dy, sw, H);
          this.stats.wetBent++;
        }
        ctx.setTransform(m0);
      }
    } else n = Neon.wet(ctx, lights, o); // (too small to see on this screen: drawn straight in)
    this.wetKeepIn(ctx, M.c, s, turn, copies);
    ctx.restore();
    this.wetUnderTokens(ctx);
    this.stats.wetFloor = n;
    return true;
  }
  // (7 Dec 2026, a wet street at night) the mirror with grain, a damp film and Glow: the streaks in the standing water
  // (sharp) and on the damp film (broad), each drawn at half the layer's dots, cut to where it lies, at the picture's edge
  // and round the tokens, then made into the layer's picture by WetGlint. false: it could not draw (the caller draws
  // the plain streaks)
  drawWetGlint(lights, t, s, turn, M2, o, W) {
    const c = this.cv.wet; const v = this.v; const R = this.R;
    const w2 = Math.max(1, Math.ceil(c.el.width / 2)); const h2 = Math.max(1, Math.ceil(c.el.height / 2));
    const B = this.wetBufs || (this.wetBufs = [0, 1, 2].map(() => { const el = document.createElement('canvas'); return { el, ctx: el.getContext('2d') }; }));
    const dr = typeof Living === 'object' && Living.wetDrops ? Living.wetDrops(W.drip) : { rain: 0, drip: 0 }; const rain = dr.rain; // (8 Dec 2026: the floor's own Drops, not the weather's rain)
    const mv = Math.min(1, 2.5 * W.ripple + 0.6 * Math.min(1, rain)); // (how much the water moves: it shakes the streaks sideways; how deep their bands are is Moving bands, o.bands)
    // (8 Dec 2026) Wobble: the program bends the mirror (the three pictures as one, every frame, as living.js bends the
    // map's), so the pictures are drawn without it; bent, they would reach past the floor and over the tokens, so they
    // are cut there afterwards instead (below)
    const wob = W.mwob > 0.001; const copies = this.wetCopies(); this.stats.wetCopies = copies ? copies.length : 1;
    this.wetReach(lights);
    const into = (b, mask, opts) => {
      if (b.el.width !== w2 || b.el.height !== h2) { b.el.width = w2; b.el.height = h2; }
      const g = b.ctx; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w2, h2);
      this.mapXform(g, c.res / 2);
      const m0 = g.getTransform();
      g.save(); this.wetClip(g, s, turn, copies);
      const n = Neon.wet(g, lights, opts);
      // (7 Dec 2026) the map's own lights (living.js makeGlow) glitter in the grain as the placed lights do: laid into
      // the standing water's picture, the more the grainier (the engine shows the rest of them smooth)
      if (opts.mapGlow > 0.01 && glowPic) { g.save(); g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true; const times = Math.ceil(opts.mapGlow); g.globalAlpha = opts.mapGlow / times; for (const q of copies || [[0, 0]]) { g.setTransform(m0); if (copies) g.translate(q[0], q[1]); turn(g); for (let i = 0; i < times; i++) g.drawImage(glowPic, s.x, s.y, s.w, s.h); } g.restore(); }
      if (mask) this.wetKeepIn(g, mask, s, turn, copies);
      g.restore();
      if (!wob) this.wetUnderTokens(g, false); // (Traffic's cars move on: they are cut from the finished picture, below)
      return n;
    };
    // (at half strength: the program doubles it, so where streaks overlap they can add up past their colour to white)
    const sees = (this.map.live && this.map.live.wet && this.map.live.wet.sees) || 'map';
    const glowPic = sees !== 'colour' && this.lcv && this.lcv.L.glowCv ? this.lcv.L.glowCv : null; const rr0 = Math.max(0, Math.min(1, (this.map.live && this.map.live.wet && this.map.live.wet.refl) ?? 0.4)) / 0.4;
    const mapGlow = 1.6 * rr0 * Math.max(0, Math.min(1, W.grain)) * Math.min(1.5, W.glow);
    // (7 Dec 2026, Glinn: "Many lights cause bad framedrops"; measured on his alley, 33 lights: these three pictures took
    // 21 of a frame's 21.4 ms, about 13,700 slices a frame.) While the view's own loop draws and nothing but time moves,
    // only one of the three is drawn anew a frame, in turn: their slow wobble (seconds a wave) does not show the
    // difference, the grain and the rings are the program's and move every frame as before. All three at once when the
    // view, the look or a light's place or colour changed, and when no loop draws on (a single picture must be whole).
    // A light's strength (flicker, an EMP), the tokens' cuts and the floor's own edits follow within two frames
    const hue = (h) => { let a = 0; for (let i = 0; i < h.length; i++) a = (a * 31 + h.charCodeAt(i)) % 65521; return a; };
    const hasFilm = W.film > 0; const act = hasFilm ? [0, 1, 2] : [0, 2];
    const sig = [w2, h2, c.res, v.x, v.y, v.zoom, this.ppi, R ? R.x : 0, R ? R.y : 0, this.bgTurn(), s.x, s.y, s.w, s.h, copies ? copies.join() : '', o.A, o.size, o.len, o.wid, o.dir, o.broken, o.pool, o.wob, o.bands, W.film, W.grain, W.glow, W.mwob, sees, lights.length,
      lights.reduce((a, x) => a + x.x * 31 + x.y * 17 + x.D * 7 + (typeof x.color === 'string' ? hue(x.color) : 0), 0)].join('|');
    const rot = this.wetRot || (this.wetRot = { sig: null, i: 0, n: 0, part: false });
    const all = !this.raf || rot.sig !== sig || !!this.wetK; // (the light version keeps the streaks themselves: wetStep)
    const pick = all ? -1 : act[rot.i % act.length];
    rot.sig = sig; rot.i = all ? 0 : (rot.i + 1) % act.length; rot.part = !all;
    const due = (i) => all || pick === i;
    const keep = (i) => this.wetKeep(i, { ...o, move: mv });
    if (due(0)) rot.n = into(B[0], M2.water, { ...o, keep: keep(0), mwob: 0, A: o.A * 0.5, move: mv, seamless: true, mapGlow });
    if (hasFilm && due(1)) into(B[1], M2.film, { ...o, keep: keep(1), mwob: 0, A: o.A * 0.5, film: true, pool: 0, move: mv, seamless: true, mapGlow: mapGlow * W.film }); // (the damp film glitters most: the map's lights lie in it too, or the water's would be held down to its darkness)
    if (due(2)) into(B[2], null, { ...o, keep: keep(2), mwob: 0, A: o.A * 1.6, core: true, pool: 0, move: mv, seamless: true }); // (each streak's narrow middle: where it burns out white; the program keeps it to the wet floor)
    const n = rot.n; this.stats.wetPart = all ? act.length : 1;
    // the layer's dots → map squares, and one grain: about 1.7 dots of the screen, at least one of the layer, a power of
    // the square root of two of a square (so it changes only now and then as the zoom changes)
    const dpu = this.ppi * v.zoom * c.res; const g0 = this.cellK(); const dps = dpu * g0;
    const e = (v.x * this.ppi - (R ? R.x : 0)) * c.res; const f = (v.y * this.ppi - (R ? R.y : 0)) * c.res;
    const screen = ((this.cam && this.cam.s) || 1) * (window.devicePixelRatio || 1) / (c.res || 1); // (screen dots a layer's dot)
    const want = Math.max(1, 1.7 / screen) / dps; const cell = 2 ** (Math.round(2 * Math.log2(Math.max(1e-4, want))) / 2);
    showLayer(c, true);
    const ctx = startCanvas(c);
    const ok = WetGlint.draw(ctx, { water: B[0].el, filmC: W.film > 0 ? B[1].el : null, cores: B[2].el, w: c.el.width, h: c.el.height, half: [w2, h2], map: [dps, e, f], cell, glow: W.glow, grain: W.grain, film: W.film, rain, tw: t % 6283.2, ringT: (this.lcv && this.lcv.L.time) || 0, drops: dr.drip, drop: W.drop, dropStr: W.dropStr, wob: W.mwob, wobT: W.clock || 0, who: this, fresh: [due(0), hasFilm && due(1), due(2)] });
    if (!ok) { clearCanvas(c); rot.sig = null; return false; }
    if (wob) { // (bent by Wobble: cut to the wet floor, water and damp film, and round the tokens where they are now)
      ctx.save(); this.mapXform(ctx, c.res); const m0 = ctx.getTransform();
      this.wetKeepIn(ctx, this.wetAll(M2), s, turn, copies); ctx.setTransform(m0);
      this.wetUnderTokens(ctx);
      ctx.restore();
    } else if (this.stats.traffic || this.stats.crowd) { ctx.save(); this.mapXform(ctx, c.res); this.wetUnderCars(ctx); ctx.restore(); } // (the tokens and pieces were cut in the pictures, the cars where they are now)
    this.stats.wetFloor = n; this.stats.wetGL = true;
    return true;
  }
  // (8 Dec 2026) where a wet floor's mirror may lie: its standing water and its damp film together, as good as whole
  // inside (the mirror was cut to each already: cut once more, it would fade twice), kept while the masks are the same
  wetAll(M2) {
    const u = this.wetAllMem;
    if (u && u.m === M2) return u.c;
    const c = (u && u.c) || document.createElement('canvas');
    c.width = M2.water.width; c.height = M2.water.height;
    const g = c.getContext('2d'); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 8; i++) { g.drawImage(M2.water, 0, 0); g.drawImage(M2.film, 0, 0); } // (alpha added up: whole from an eighth on)
    this.wetAllMem = { m: M2, c };
    return c;
  }
  // (6 Dec 2026) A light without a lit shape (line of sight is off, or it is a glow, a vent, lava …) shines through walls,
  // but its mirror in the wet street must not run through a wall into the next room: it ends at the first wall straight
  // above and straight below the light (Neon.wet fades it out there). A wall the light sits on is not counted. Kept per
  // place until the walls change.
  wetReach(lights) {
    const m = this.map; if (!m.walls || !m.walls.length) return;
    const sig = Vision.wallSig(m); const S = Vision.blockers(m, sig); const eps = 0.02 * this.cellK();
    const C = this._wetReach && this._wetReach.sig === sig ? this._wetReach : (this._wetReach = { sig, at: new Map() });
    if (C.at.size > 600) C.at.clear();
    for (const x of lights) {
      if (x.poly && x.poly.length >= 6) continue;
      const key = `${Math.round(x.x * 64)}|${Math.round(x.y * 64)}`;
      let r = C.at.get(key);
      if (!r) {
        let up = Infinity; let dn = Infinity;
        for (let i = 0; i < S.length; i += 4) {
          const a = Vision.raySeg(x.x, x.y, 0, 1, S[i], S[i + 1], S[i + 2], S[i + 3]); if (a > eps && a < dn) dn = a;
          const b = Vision.raySeg(x.x, x.y, 0, -1, S[i], S[i + 1], S[i + 2], S[i + 3]); if (b > eps && b < up) up = b;
        }
        r = { up, dn }; C.at.set(key, r);
      }
      x.reach = r;
    }
  }

  // Prototype 14: darkvision sees in shades of grey. Where only darkvision reaches, a grey layer in 'saturation' mode
  // takes the colour out of the map below (soft towards the edge); where a real light shines, colour stays.
  // Drawn only when something in it changes.
  drawDarkvision(lights, level) {
    const c = this.cv.dv;
    const dv = lights.filter((L) => L.dv); // (YE19: only there from near 50 %, see above)
    if (!dv.length) { if (!c.empty) clearCanvas(c); this._dvSig = ''; return; }
    const lit = lights.filter((L) => !L.dv && L.strength > 0.15 && L.D > 0.05);
    const r = (v) => Math.round(v * 20);
    const sig = `${this.rectSig}|${this.v.x},${this.v.y},${this.v.zoom}|${Math.round(level * 40)}|${dv.map((L) => [r(L.x), r(L.y), r(L.D), L.poly ? ptsSum(L.poly) : 0].join(',')).join(';')}|${lit.map((L) => [r(L.x), r(L.y), r(L.D), Math.round(L.strength * 3)].join(',')).join(';')}`;
    if (sig === this._dvSig && !c.empty) return;
    this._dvSig = sig;
    const ctx = startCanvas(c);
    this.mapXform(ctx, c.res);
    const path = (L) => { ctx.beginPath(); if (L.poly && L.poly.length >= 6) { ctx.moveTo(L.poly[0], L.poly[1]); for (let i = 2; i < L.poly.length; i += 2) ctx.lineTo(L.poly[i], L.poly[i + 1]); ctx.closePath(); } else ctx.arc(L.x, L.y, L.D, 0, Math.PI * 2); };
    const k = Math.max(0, Math.min(1, (level - (Vision.DARK - 0.05)) / 0.1)); // in daylight there is nothing to see in grey (YE19: it fades in over 45-55 %, with sight)
    for (const L of dv) {
      const g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.D);
      g.addColorStop(0, `rgba(128,128,128,${k})`); g.addColorStop(0.7, `rgba(128,128,128,${k})`); g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g; path(L); ctx.fill();
    }
    // real light: its colour comes back
    ctx.globalCompositeOperation = 'destination-out';
    for (const L of lit) {
      const g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.D);
      const a = Math.min(1, L.strength);
      g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.75, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; path(L); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Explored ground as a soft mask in canvas pixels (only redrawn when it changes).
  seenMask(c) {
    const seen = this.map.light.seen;
    // (Speed 9, WI3: by its newest record too. At its limit of 3000 the number of records stops changing: the oldest
    // goes for each new one, and the picture of the explored ground stopped following)
    const last = seen[seen.length - 1];
    const sig = `${this.map.id}|${seen.length}:${last ? `${last.x},${last.y},${last.r}` : ''}|${c.el.width}x${c.el.height}|${this.v.x},${this.v.y},${this.v.zoom}|${this.rectSig}`;
    if (this._seen && this._seen.sig === sig) return this._seen.el;
    // K3 (open point): both canvases are kept and only resized when the layer's size changes (a map dragged with
    // explored ground made a new one and reallocated the other at every frame)
    const W = c.el.width; const H = c.el.height;
    const tmp = this._seenTmp || (this._seenTmp = document.createElement('canvas'));
    if (tmp.width !== W || tmp.height !== H) { tmp.width = W; tmp.height = H; }
    const tc = tmp.getContext('2d');
    tc.setTransform(1, 0, 0, 1, 0, 0); tc.clearRect(0, 0, W, H);
    this.mapXform(tc, c.res);
    tc.beginPath();
    for (const o of seen) { tc.moveTo(o.x + o.r, o.y); tc.arc(o.x, o.y, o.r, 0, Math.PI * 2); }
    tc.fillStyle = '#fff';
    tc.fill();
    const el = (this._seen && this._seen.el) || document.createElement('canvas');
    if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
    const ec = el.getContext('2d');
    ec.setTransform(1, 0, 0, 1, 0, 0); ec.clearRect(0, 0, W, H);
    ec.filter = `blur(${Math.max(2, Math.round(c.el.width / 160))}px)`;
    ec.drawImage(tmp, 0, 0);
    ec.filter = 'none';
    this._seen = { sig, el };
    return el;
  }

  // (YI17) a lasting area that is removed, hidden or runs out with the rounds fades away (SP_OUT ms) instead of going in
  // one frame; one shown again fades in (SP_IN ms). What was drawn is kept by id; a new map starts afresh
  spellFades() {
    const now = Date.now(); const m = this.map;
    const F = this.spF && this.spF.map === (m && m.id) ? this.spF : (this.spF = { map: m && m.id, last: null, gone: new Map(), back: new Map() });
    const list = m ? m.spells.filter((s) => this.shown(s)) : [];
    const ids = new Set(list.map((s) => s.id));
    if (F.last) {
      for (const [id, e] of F.last) if (!ids.has(id) && !F.gone.has(id) && !(e.sp.expires && e.sp.expires <= now + 200)) F.gone.set(id, { ...e, at: now }); // (one that ran out by its own time has faded already)
      for (const sp of list) if (!F.last.has(sp.id) && now - sp.t0 > 1000) { F.back.set(sp.id, now); F.gone.delete(sp.id); } // (shown again; a new cast has its own way in)
    }
    for (const [id, e] of F.gone) if (now - e.at >= SP_OUT || ids.has(id)) { F.gone.delete(id); if (!F.gone.size) this.redrawSoon(); }
    for (const [id, at] of F.back) if (now - at >= SP_IN) F.back.delete(id);
    F.last = new Map(list.map((sp) => [sp.id, { sp, geo: this.spellGeom(sp), alpha: sp.hidden ? 0.4 : 1 }]));
    return F;
  }
  drawSpells(ms) {
    const c = this.cv.spell;
    if (!this.map) return;
    const F = this.spellFades(); const now = Date.now();
    const list = this.map.spells.filter((s) => this.shown(s));
    this.stats.spells = list.length;
    if (!list.length && !this.ghost && !F.gone.size) { clearCanvas(c); this.auraCv = null; return; }
    const ctx = startCanvas(c);
    this.mapXform(ctx, c.res);
    const px = this.pxMap;
    const ease = (k) => k * k * (3 - 2 * k);
    // an aura leaves its own token free; what other areas painted there before it stays
    let some = false;
    const paint = (sp, geo, o) => {
      const tk = sp.shape === 'aura' && sp.attachTo ? this.token(sp.attachTo) : null; const at = tk && this.auraAt(tk);
      const back = tk && some ? this.auraKeep(ctx, tk, at) : null; some = true;
      FX.spell(ctx, sp, geo.tpl, geo.cells, ms, o);
      if (tk) this.auraShape(ctx, tk, at, 'destination-out');
      if (back) back();
    };
    for (const [, e] of F.gone) {
      const k = 1 - ease(Math.min(1, (now - e.at) / SP_OUT));
      paint(e.sp, e.geo, { flat: this.potato, squares: e.sp.squares, px, alpha: e.alpha * k, cell: this.cellK(), dark: this.stats.darkness || 0, gm: this.gm });
    }
    for (const sp of list) {
      const geo = this.spellGeom(sp);
      const back = F.back.has(sp.id) ? ease(Math.min(1, (now - F.back.get(sp.id)) / SP_IN)) : 1;
      paint(sp, geo, {
        flat: this.potato, squares: sp.squares, px, selected: this.gm && sp.id === this.selectedSpell, alpha: (sp.hidden ? 0.4 : 1) * back, cell: this.cellK(), // (Second Builder: the shader's patterns are sized in squares)
        dark: this.stats.darkness || 0, gm: this.gm, // (6 Dec 2026: smoke is darker on a dark map, grenades.js; audit YJ18: a Flashbang whites out the TV only)
      });
    }
    if (this.ghost) FX.ghost(ctx, this.ghost.sp, this.ghost.geo.tpl, this.ghost.geo.cells, px);
  }

  drawWeather(t) {
    const c = this.cv.weather;
    if (this.minimal) { clearCanvas(c); this.stats.weather = 'none'; return; }
    const w = this.map.weather;
    const now = Date.now();
    const layers = (w && w.layers) || [];
    this.stats.weather = layers.filter((l) => !l.hidden && !l.dying).map((l) => l.type).join('+') || 'none';
    const strikeAge = this.strikeAt ? (now - this.strikeAt) / 1000 : 99;
    // Beta 3.1: Roof areas keep the weather off (the GM screen also shows where they are, with or without weather)
    const roofs = this.map.fx.filter((f) => f.kind === 'region' && f.preset === 'roof' && this.shown(f));
    if (!layers.length && strikeAge > 1 && !(this.gm && this.showHandles === 'all' && roofs.length)) { clearCanvas(c); return; }
    const ctx = startCanvas(c);
    const k = this.ppi * c.res;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const W = (this.wideOn && this.R ? this.R.w : this.W) / this.ppi; const H = (this.wideOn && this.R ? this.R.h : this.H) / this.ppi;
    FX.weather(ctx, w, W, H, t, now, layers.length ? this.weatherGround() : null);
    const wetL = this.fogLayer(); // (6 Dec 2026: with Neon fog the weather's drops near a light take on its colour)
    if (wetL && this._wetLights && this._wetLights.length && typeof Neon === 'object') {
      this.mapXform(ctx, c.res);
      this.stats.wetTint = Neon.tint(ctx, this._wetLights, FX.layerAlpha(wetL, now, FXDATA.CHANGE_S * 1000));
      ctx.setTransform(k, 0, 0, k, 0, 0);
    }
    if (roofs.length) {
      this.mapXform(ctx, c.res);
      for (const f of roofs) FX.roof(ctx, f, this.cellK(), this.gm && this.showHandles === 'all'); // (the tint only while effects are being edited)
      ctx.setTransform(k, 0, 0, k, 0, 0);
    }
    if (strikeAge <= 1) FX.strike(ctx, W, H, strikeAge, this.strikeSeed);
    // thunder follows lightning (only the table plays it)
    if (!this.gm && this.playing) {
      for (const f of FX.flashes(w, t, now)) {
        if (this.heardFlash.has(f.id)) continue;
        this.heardFlash.add(f.id);
        if (this.heardFlash.size > 200) this.heardFlash.clear();
        this.emit('thunder', f);
      }
    }
  }
  // (11 Dec 2026, Glinn: "we also have to look at effects that affect ground. Like rain. It's hitting an invisible floor
  // right now") with Drop or Rise on the map (drawn by the engine) the weather lands where the ground is: at the bottom
  // of a pit, on a rise's top. Seen from their eye, over the middle of the TV on both screens (FX.weather's own height:
  // 1.1 times the TV's longer side); a pit is as deep and a top as high as the engine draws them (its D and Z, Living's
  // dropPass). What lies where, kept in map space (pits -1, a rise its height in squares), made again only when the
  // painted areas change; looked up in the weather's units (inches of the table). null: the ground is flat, as before
  weatherGround() {
    this.stats.wxGround = null;
    const m = this.map; const L = this.stats.living; const d = L && L.on && L.drop;
    if (!m || !d || !(this.hasDrop(m) || this.anyRise(m))) return null;
    const drop = d.rise ? null : d; const rise = d.rise ? d : d.both || null;
    const pits = drop ? m.fx.filter((f) => f.kind === 'region' && LIVE_FX[f.preset] === 'drop' && f.strokes && f.strokes.length && this.shown(f)) : [];
    const rises = rise ? this.riseAreas(m) : [];
    if (!pits.length && !rises.length) return null;
    const key = (this.trv ? [this.depthTiles().repeat, this.trv.L, this.bgTurn()].join('|') : '') + '|' + [...pits, ...rises].map((f) => `${f.id}:${FX.strokeSig(f)}:${f.preset === 'rise' ? riseLook(f).h : ''}`).join(';');
    let K = this.wxGround;
    if (!K || K.key !== key) {
      const wrapped = new Map([...pits, ...rises].map((f) => [f, this.depthStrokes(f)]));
      // the areas' box, in squares; four cells a square, at most 640 across
      const g = (m.grid && m.grid.size) || 1; let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const f of [...pits, ...rises]) for (const st of wrapped.get(f)) { if (st.cut || st.nm) continue; for (let i = 0; i < st.pts.length; i += 2) { const r = st.r || 0; x0 = Math.min(x0, st.pts[i] - r); x1 = Math.max(x1, st.pts[i] + r); y0 = Math.min(y0, st.pts[i + 1] - r); y1 = Math.max(y1, st.pts[i + 1] + r); } }
      if (!(x1 > x0 && y1 > y0)) return null;
      const ck = Math.min(4 / g, 640 / (x1 - x0), 640 / (y1 - y0)); const gw = Math.max(1, Math.ceil((x1 - x0) * ck)); const gh = Math.max(1, Math.ceil((y1 - y0) * ck));
      const c = this.wxGroundCv || (this.wxGroundCv = document.createElement('canvas')); c.width = gw; c.height = gh;
      const gx = c.getContext('2d', { willReadFrequently: true }); const el = new Float32Array(gw * gh);
      const paint = (list, val) => {
        gx.setTransform(1, 0, 0, 1, 0, 0); gx.clearRect(0, 0, gw, gh); gx.globalCompositeOperation = 'source-over';
        gx.setTransform(ck, 0, 0, ck, -x0 * ck, -y0 * ck); gx.fillStyle = '#fff'; gx.strokeStyle = '#fff'; gx.lineCap = 'round'; gx.lineJoin = 'round';
        for (const f of list) FX.drawStrokes(gx, wrapped.get(f) || []);
        const a = gx.getImageData(0, 0, gw, gh).data; for (let i = 0; i < el.length; i++) if (a[i * 4 + 3] > 127) el[i] = val;
      };
      if (pits.length) paint(pits, -1);
      for (const f of [...rises].sort((a, b) => riseLook(a).h - riseLook(b).h)) paint([f], riseLook(f).h); // (the higher over the lower)
      K = this.wxGround = { key, el, gw, gh, x0, y0, ck, hMax: rises.length ? Math.max(...rises.map((f) => riseLook(f).h)) : 0 };
    }
    // the weather's units (inches of the layer) to map units; the TV's middle; the eye; how deep a pit, how high a top
    const v = this.v; const ppi = this.ppi; const R = this.wideOn && this.R ? this.R : null; const ox = R ? R.x / ppi : 0; const oy = R ? R.y / ppi : 0;
    const tw = this.W / ppi; const th = this.H / ppi; const eye = 1.1 * Math.max(tw, th);
    const pit = drop ? -drop.D * eye : 0; const Dg = rise ? rise.D / (1 + rise.D) : 0; const upK = rise ? (eye * Dg) / Math.max(1, rise.Z || 1) : 0;
    const box = this.trv && this.bgBox(), travel = this.trv;
    const local = (x, i) => {
      if (!box || !(i === travel.ax || travel.cross) || !travel.L[i]) return x;
      const start = i ? box.y : box.x;
      return x - Math.floor((x - start) / travel.L[i]) * travel.L[i];
    };
    const { el, gw, gh, x0, y0, ck } = K;
    const at = (x, y) => {
      const i = Math.floor((local((x + ox - v.x) / v.zoom, 0) - x0) * ck); const j = Math.floor((local((y + oy - v.y) / v.zoom, 1) - y0) * ck);
      if (i < 0 || j < 0 || i >= gw || j >= gh) return 0;
      const e = el[j * gw + i]; return e < 0 ? pit : e * upK;
    };
    this.stats.wxGround = { pit: Math.round(pit * 100) / 100, top: Math.round(K.hMax * upK * 100) / 100, eye: Math.round(eye * 100) / 100, cells: [gw, gh] };
    return { eye, cx: tw / 2 - ox, cy: th / 2 - oy, zHi: K.hMax * upK, at };
  }
  // "Strike now": one lightning flash, whatever the weather
  strike(seed) {
    this.strikeAt = Date.now();
    this.strikeSeed = seed || 1 + Math.random() * 1000;
    this.updateAnimation();
  }
  // 4.11.1: a small picture of what the map shows, drawn by the window itself, for the room lights: the map picture and
  // its overlays, then the effect, light, colour, spell, fog and weather layers where they lie on the screen. (Before, the
  // main process took a screen capture of the TV window several times a second; behind Talk's blur that made the TV flicker.)
  ambientSample(g, w, h) {
    const sx = w / (innerWidth || 1); const sy = h / (innerHeight || 1);
    const draw = (el, op = 'source-over') => {
      if (!el || !el.isConnected) return;
      if (el.tagName === 'VIDEO' && el.readyState < 2) return;
      if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth)) return;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.01) return;
      g.globalCompositeOperation = op;
      g.globalAlpha = Math.min(1, Number(cs.opacity) || 1);
      try { g.drawImage(el, r.left * sx, r.top * sy, r.width * sx, r.height * sy); } catch {}
    };
    for (const el of this.bgLayer.querySelectorAll('img, video, canvas')) draw(el);
    for (const el of this.overlaysEl.querySelectorAll('img, video, canvas')) draw(el, getComputedStyle(el).mixBlendMode === 'screen' ? 'screen' : 'source-over');
    draw(this.cv.sun.el, 'color-dodge'); // (review 14 Dec 2026: Daylight's light)
    draw(this.cv.surf.el);
    if (this.sky && this.skyOf()) { this.drawSky(Date.now(), true); draw(this.sky.el); } // (Flying high: drawn afresh, a picture of the graphics card is gone once shown)
    for (const k of ['atmo', 'veil', 'light']) draw(this.cv[k].el);
    draw(this.cv.glow.el, 'color');
    draw(this.cv.wet.el, 'screen');
    draw(this.cv.dv.el, 'saturation');
    draw(this.cv.spell.el);
    draw(this.fogEl);
    draw(this.cv.weather.el);
    draw(this.cv.moment.el);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }
  // 4.10: Options → Tokens: picture size per 5e size, numbers, turn glow and name tag size on the TV, shadows
  picOf(l) { return ringOk(l.ring) ? (Number(l.pic) > 0 ? Number(l.pic) : 1) : Geom.tokenPic(l.size || 1, this.tokLook.pic, l.pic); } // (point 21: a token with its own ring: the ring fills its squares)
  setTokenLook(look) {
    if (!look) return;
    const L = { pic: { ...Geom.PIC_DEFAULT, ...(look.pic || {}) }, numbers: look.numbers !== false, turnGlow: look.turnGlow !== false, shadow: !!look.shadow, tagSize: Number(look.tagSize) || 1, conds: look.conds !== false };
    const sig = JSON.stringify(L);
    if (sig === this.tokSig) return;
    this.tokSig = sig;
    this.tokLook = L;
    this.root.classList.toggle('no-turn-glow', !this.gm && !L.turnGlow);
    this.tagSize();
    if (this.map) for (const l of this.map.layers) if (l.role === 'token') { const n = this.nodes.get(l.id); if (n) this.updateNode(l, n); }
    this.auraSoon();
  }
  // tokens whose turn it is glow softly (initiative)
  // ribbon: the turn order is on the TV, which already shows the round
  // Beta 3.2: tokens shown to the table (table-show.js). On the TV the token itself steps aside while its picture flies
  // (only one of it at a time); on the GM screen it gets a turning ring.
  setOnShow(ids) {
    this.onShow = ids;
    for (const [id, n] of this.nodes) if (n.role === 'token') { const on = ids.has(id); n.el.classList.toggle('on-show', on); if (n.tagBox) n.tagBox.classList.toggle('on-show', on); }
  }
  // where a token's picture is on the screen (client pixels), also for a hidden one
  tokenScreen(id) {
    const n = this.dead ? null : this.nodes.get(id);
    if (!n || !n.box || !n.el.isConnected) return null;
    const e = n.el; const off = e.style.display === 'none';
    if (off) { e.style.visibility = 'hidden'; e.style.display = ''; }
    const r = n.box.getBoundingClientRect();
    if (off) { e.style.display = 'none'; e.style.visibility = ''; }
    return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width } : null;
  }
  // its picture's own size in pixels (the longer side), 0 while it loads
  tokenNatural(id) {
    const m = (this.nodes.get(id) || {}).media;
    return m ? Math.max(m.naturalWidth || m.videoWidth || 0, m.naturalHeight || m.videoHeight || 0) : 0;
  }
  // (6 Dec 2026, Cyberpunk RED) the jack-in points with a runner on this map, as main.js sends them (netrunInfo)
  setNet(info) {
    if (!info && !this.net) return;
    if (!this.net) this.net = new NetView(this);
    this.net.set(info);
    this.updateAnimation();
    if (this.map && !this.raf && !this.net.moving()) this.net.clearDrawn();
  }
  setTurn(ids, ribbon) {
    this.turnIds = new Set(ids || []);
    for (const [id, n] of this.nodes) {
      if (n.role !== 'token') continue;
      const on = this.turnIds.has(id); const was = n.el.classList.contains('is-turn');
      n.el.classList.toggle('is-turn', on);
      if (was && !on) { const el = n.el; el.classList.add('turn-off'); clearTimeout(el._turnOff); el._turnOff = setTimeout(() => el.classList.remove('turn-off'), 260); } // (YI20.3: its glow fades out)
    }
    if (!!ribbon !== !!this.ribbon) { this.ribbon = !!ribbon; this.renderRound(); }
  }

  // ---------- spell badges (rounds) and, for the GM, spell names ----------
  renderLabels() {
    if (!this.map) return;
    const items = this.map.spells.filter((s) => this.shown(s) && (this.gm || s.rounds != null));
    const sig = JSON.stringify([items.map((s) => [s.id, s.name, s.rounds, s.duration, s.hidden, s.x, s.y, s.angle, s.size, s.width, s.shape, s.attachTo && this.fxPos({ attachTo: s.attachTo }), this.shown(s)]), this.v, this.map.grid, this.selectedSpell, this.W, this.ppi]);
    if (sig === this.labelSig) return;
    this.labelSig = sig;
    this.labelsEl.innerHTML = '';
    for (const sp of items) {
      const { tpl } = this.spellGeom(sp);
      const top = this.mapToPx(tpl.cx, tpl.bbox[1]);
      const el = div(`sv-spell-label ${sp.id === this.selectedSpell ? 'on' : ''} ${sp.hidden ? 'is-hidden' : ''}`);
      el.dataset.id = sp.id;
      el.style.left = `${top.x}px`;
      el.style.top = `${top.y}px`;
      if (this.gm) { const n = document.createElement('span'); n.textContent = sp.name; el.append(n); }
      if (sp.rounds != null) { const r = document.createElement('b'); r.textContent = sp.duration ? `${sp.rounds}/${sp.duration}` : String(sp.rounds); r.dataset.tip = 'Rounds'; el.append(r); }
      if (!this.gm) el.classList.add('badge-only');
      this.labelsEl.append(el);
    }
  }

  // (27 Dec 2026) while the ground of a travelling map slides, the label of an aura goes with it
  labelsMove() {
    const v = this.live ? this.live.base : this.v; // (while the map is dragged or zoomed the whole layer is carried along from there)
    for (const el of this.labelsEl.children) {
      const sp = this.map.spells.find((s) => s.id === el.dataset.id); if (!sp || !sp.attachTo) continue;
      const { tpl } = this.spellGeom(sp); const x = `${(v.x + tpl.cx * v.zoom) * this.ppi}px`; const y = `${(v.y + tpl.bbox[1] * v.zoom) * this.ppi}px`;
      if (el.style.left !== x) el.style.left = x; if (el.style.top !== y) el.style.top = y;
    }
  }

  // ---------- GM handles for effects and lights ----------
  renderHandles() {
    if (!this.gm) return;
    this.drawEdges(); // (Beta 3.64: the outlines follow the map, the view and the pick as the markers do)
    if (!this.map || !this.showHandles) { if (this.handlesEl.firstChild) this.handlesEl.innerHTML = ''; this.handleSig = ''; return; }
    const g = this.map.grid;
    const list = this.showHandles === 'party' ? this.map.fx.filter((f) => f.kind === 'light' && f.preset === 'party') : this.editEffects().filter((f) => this.showHandles !== 'sounds' || f.kind === 'sound' || f.preset === 'party' || (f.snd && Hearing.ownOf(f))); // (Map sounds: Effects → Sounds shows those alone)
    const ears = this.sounds ? this.soundEars() : null;
    const idle = Vision.markersIdle(this.map); // (Prototype 17)
    const sig = JSON.stringify([this.showHandles, this.trvSig, list.map((f) => [f.id, f.kind, f.preset, f.hidden, f.lit, f.bright, f.dim, f.r, this.fxPos(f), f.kind === 'region' ? f.strokes.length : 0, f.sign ? f.sign.q : 0, f.eye, f.attachTo && this.token(f.attachTo) ? [this.token(f.attachTo).size, this.picOf(this.token(f.attachTo))] : 0]), this.v, g.size, g.type, this.fxPickSig, this.ppi, idle, this.map.vision && this.map.vision.on ? Vision.wallSig(this.map) : 0]); // (YE12: the rings follow the walls)
    const sig2 = ears ? `${sig}|${JSON.stringify([ears, this.map.hear, Hearing.sources(this.map).filter((x) => this.fxPicked(x.id)), Vision.wallSig(this.map), this.soundPicN])}` : sig;
    if (sig2 === this.handleSig) return;
    this.handleSig = sig2;
    this.handlesEl.innerHTML = '';
    if (ears) this.drawSounds(ears);
    const scale = this.ppi * this.v.zoom;
    // a light a token carries: its marker sits on the token's rim, upper left (the number is lower right), not on
    // its face; two or more side by side along the rim
    const rim = new Map();
    for (const f of list) if (f.attachTo) { const tk = this.token(f.attachTo); if (tk) { if (!rim.has(tk.id)) rim.set(tk.id, []); rim.get(tk.id).push(f.id); } }
    const rimAt = (f) => {
      const tk = this.token(f.attachTo); const ids = tk && rim.get(tk.id);
      if (!ids) return null;
      const c = this.mapToPx(tk.x, tk.y);
      const r = (this.spanOf(tk) * this.picOf(tk) * scale) / 2 * 0.86;
      const a = (225 + (ids.indexOf(f.id) - (ids.length - 1) / 2) * 26) * (Math.PI / 180);
      return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
    };
    for (const f of list) {
      let p = this.fxPos(f);
      if (f.kind === 'region') { const a0 = FX.anchor(f); if (!a0) continue; p = a0; } // (Beta 3.41: not where it was erased)
      let at = this.mapToPx(p.x, p.y);
      if (f.sign) { // (7 Dec 2026) a sign of letters: its marker above the middle of its upper side; picked, its four corners to pull
        const C = [0, 2, 4, 6].map((i) => this.mapToPx(f.sign.q[i], f.sign.q[i + 1]));
        const mid = { x: (C[0].x + C[1].x) / 2, y: (C[0].y + C[1].y) / 2 }; const low = { x: (C[2].x + C[3].x) / 2, y: (C[2].y + C[3].y) / 2 };
        const d = Math.hypot(mid.x - low.x, mid.y - low.y) || 1;
        at = { x: mid.x + ((mid.x - low.x) / d) * 22, y: mid.y + ((mid.y - low.y) / d) * 22 };
        if (this.fxPicked(f.id) && this.selectedFx === f.id) C.forEach((c, i) => { const el = div('sv-handle sign-corner'); el.dataset.id = f.id; el.dataset.corner = String(i); el.style.left = `${c.x}px`; el.style.top = `${c.y}px`; this.handlesEl.append(el); });
      }
      if ((f.kind === 'light' && this.showHandles === 'all') || (f.kind === 'emitter' && f.bright > 0 && this.fxPicked(f.id))) {
        for (const [ft, cls] of [[f.dim, 'dim'], [f.bright, 'bright']]) {
          const d = 2 * Geom.ftToIn(g, ft || 0) * scale;
          if (d <= 0) continue;
          // (YE12: with line of sight on, the ring stops at the walls as the light does)
          const shape = Vision.lightPoly(this.map, p.x, p.y, Geom.ftToIn(g, ft || 0), f);
          if (shape && shape.length >= 6) {
            const NS = 'http://www.w3.org/2000/svg';
            const svg = document.createElementNS(NS, 'svg');
            svg.setAttribute('class', `sv-light-poly ${cls} ${this.fxPicked(f.id) ? 'on' : ''}`);
            const path = document.createElementNS(NS, 'path');
            let dd = '';
            for (let i = 0; i + 1 < shape.length; i += 2) { const q = this.mapToPx(shape[i], shape[i + 1]); dd += `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`; }
            path.setAttribute('d', `${dd}Z`);
            svg.append(path);
            this.handlesEl.append(svg);
            continue;
          }
          const ring = div(`sv-light-ring ${cls} ${this.fxPicked(f.id) ? 'on' : ''}`);
          Object.assign(ring.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${d}px`, height: `${d}px` });
          this.handlesEl.append(ring);
        }
      }
      const el = div(`sv-handle kind-${f.kind} ${f.preset === 'party' ? 'party' : ''} ${this.fxPicked(f.id) ? 'on' : ''} ${f.hidden ? 'is-hidden' : ''} ${f.lit === false ? 'is-unlit' : ''} ${f.attachTo ? 'attached' : ''} ${f.eye && f.attachTo ? 'eye' : ''} ${Vision.idleMarker(f, idle) ? 'idle' : ''}`);
      el.dataset.id = f.id;
      if (f.kind === 'sound') el.style.setProperty('--c', (Hearing.kind(f.preset) || {}).c || '#e2b36a'); // (Map sounds)
      if (Vision.idleMarker(f, idle)) el.dataset.tip = 'The party marker rests: the player tokens on this map see for themselves';
      const onRim = f.attachTo ? rimAt(f) : null;
      if (onRim) el.classList.add('rim');
      el.style.left = `${(onRim || at).x}px`;
      el.style.top = `${(onRim || at).y}px`;
      el.innerHTML = icon(SceneView.fxIcon(f));
      this.handlesEl.append(el);
    }
  }
  // ---------- Map sounds (1 Jan 2027): who listens, and the area the picked sound fills, its way to the best ear ----------
  setSounds(o) { const s = JSON.stringify(o || null); if (s === this.soundsSig) return; this.soundsSig = s; this.sounds = o || null; this.handleSig = ''; this.renderHandles(); }
  soundEars() { const t = this.tableRectInMap(); return Hearing.listeners(this.map, this.sounds.heroes, { x: t.x + t.w / 2, y: t.y + t.h / 2, h: t.h }); }
  drawSounds(L) {
    const src = Hearing.sources(this.map).filter((x) => this.fxPicked(x.id)); const scale = this.ppi * this.v.zoom;
    for (const s of src.slice(0, 4)) {
      const pic = this.soundPic(s, L); const a = this.mapToPx(pic.x, pic.y);
      Object.assign(pic.el.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${pic.w * scale}px`, height: `${pic.h * scale}px` }); this.handlesEl.append(pic.el);
      if (L.mode !== 'heroes' || s.off) continue;
      let best = null; for (const e of L.ears) { const r = Hearing.hear(this.map, s, e.x, e.y); if (r.g > 0.004 && (!best || r.g > best.r.g)) best = { e, r }; }
      if (!best) continue;
      const way = (s.walls === 'muffle' && best.r.w !== 'wall' && best.r.w !== 'clear' && Hearing.route(this.map, s, best.e.x, best.e.y)) || [[best.e.x, best.e.y], s.pts.reduce((m, p) => (Math.hypot(p[0] - best.e.x, p[1] - best.e.y) < Math.hypot(m[0] - best.e.x, m[1] - best.e.y) ? p : m))];
      const NS = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', `sv-snd-way is-${best.r.w}`);
      const line = document.createElementNS(NS, 'polyline'); line.setAttribute('points', way.map((p) => { const q = this.mapToPx(p[0], p[1]); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(' ')); svg.append(line); this.handlesEl.append(svg);
    }
    for (const e of L.mode === 'heroes' ? L.ears : [{ x: L.x, y: L.y }]) {
      const c = this.mapToPx(e.x, e.y); const t = e.id ? this.token(e.id) : null; const r = t ? (this.spanOf(t) * this.picOf(t) * scale) / 2 * 0.72 : 0;
      const el = div(`sv-ear${t ? '' : ' table'}`); el.innerHTML = icon('ear'); el.style.left = `${c.x + r}px`; el.style.top = `${c.y - r}px`; this.handlesEl.append(el);
    }
  }
  // the area's picture is kept; while a sound is dragged over a map with many walls it is made anew only as often as it is cheap
  soundPic(s, L) {
    if (!this.soundPics) this.soundPics = new Map();
    const key = JSON.stringify([s.pts, s.rad, s.reach, s.walls, s.off, L.mode, Vision.wallSig(this.map), this.map.id, this.cellK()]); let p = this.soundPics.get(s.id);
    if (p && p.key === key) return p;
    if (p && p.ms > 12 && performance.now() - p.at < p.ms * 5) { if (!this.soundPicT) this.soundPicT = setTimeout(() => { this.soundPicT = null; this.soundPicN = (this.soundPicN || 0) + 1; this.renderHandles(); }, p.ms * 5); return p; }
    const t0 = performance.now(); const q = Hearing.picture(this.map, s, L); const el = document.createElement('canvas'); el.className = `sv-snd-area${s.off ? ' off' : ''}`; el.width = q.nx; el.height = q.ny;
    const g = el.getContext('2d'); const im = g.createImageData(q.nx, q.ny);
    for (let i = 0; i < q.v.length; i++) { const v = q.v[i]; im.data[i * 4] = 104; im.data[i * 4 + 1] = 178; im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = v > 0 ? Math.round(165 * Math.pow(v, 0.55)) : 0; }
    g.putImageData(im, 0, 0);
    p = { key, el, x: q.x, y: q.y, w: q.w, h: q.h, at: performance.now(), ms: performance.now() - t0 };
    if (this.soundPics.size > 12) this.soundPics.clear();
    this.soundPics.set(s.id, p); return p;
  }
  static fxIcon(f) {
    if (f.kind === 'sound') return (Hearing.kind(f.preset) || { icon: 'music' }).icon; // (Map sounds)
    if (f.holder) { const e = FXDATA.EMITTERS.find((x) => x.id === f.preset); return e && e.light ? e.icon : 'bulb'; } // (Beta 3.54: a light of the app: its flame's icon, else a bulb)
    if (f.kind === 'light') return f.preset === 'party' ? 'users-group' : f.preset === 'moon' ? 'moon' : 'bulb';
    const list = f.kind === 'region' ? FXDATA.REGIONS : FXDATA.EMITTERS;
    const d = list.find((x) => x.id === f.preset);
    return d ? d.icon : 'sparkles';
  }

  // ---------- walls and doors (GM only) ----------
  // mode: false (nothing), 'doors' (door markers to click), 'edit' (every wall, its ends and the doors), 'draw' (Draw in
  // hand: the map's own walls, doors and windows as lines, nothing to click; the drawing's are in its picture, but for secret doors)
  setWallMode(mode) { if (this.wallMode === mode) return; this.wallMode = mode; this.renderWalls(); }
  // ---------- areas (GM only, Fog tool) ----------
  setAreaMode(on) { if (this.areaMode === !!on) return; this.areaMode = !!on; this.renderAreas(); }
  setRoomPreview(p) { this.roomPreview = p; this.renderAreas(); }   // { rings, mode } or null
  setAreaDraft(pts) { this.areaDraft = pts; this.renderAreas(); }   // [x, y, ...] being drawn, or null
  renderAreas(force) {
    if (!this.gm) return;
    const m = this.map;
    const areas = (m && m.areas) || [];
    const show = !!m && this.areaMode;
    const sig = show ? JSON.stringify([areas.map((a) => [a.id, a.name, a.rings.length, a.rings[0].length]), this.roomPreview && [this.roomPreview.mode, this.roomPreview.rings.length, this.roomPreview.rings[0].slice(0, 4), this.roomPreview.n], this.areaDraft, this.v, this.ppi, this.W]) : '';
    if (!force && sig === this.areaSig) return;
    this.areaSig = sig;
    if (!show) { this.areasEl.innerHTML = ''; return; }
    const P = (x, y) => this.mapToPx(x, y);
    const d = (rings) => rings.map((r) => { let t = ''; for (let i = 0; i < r.length; i += 2) { const q = P(r[i], r[i + 1]); t += `${i ? 'L' : 'M'}${round3(q.x)} ${round3(q.y)}`; } return `${t}Z`; }).join('');
    const parts = [`<svg class="sv-areas-svg" width="${this.W}" height="${this.H}" viewBox="0 0 ${this.W} ${this.H}">`];
    for (const a of areas) parts.push(`<path class="area" fill-rule="evenodd" d="${d(a.rings)}"/>`);
    if (this.roomPreview) parts.push(`<path class="room ${this.roomPreview.mode || ''}" fill-rule="evenodd" d="${d(this.roomPreview.rings)}"/>`);
    if (this.areaDraft && this.areaDraft.length >= 2) {
      let t = '';
      for (let i = 0; i < this.areaDraft.length; i += 2) { const q = P(this.areaDraft[i], this.areaDraft[i + 1]); t += `${i ? 'L' : 'M'}${round3(q.x)} ${round3(q.y)}`; }
      parts.push(`<path class="draft" d="${t}"/>`);
    }
    parts.push('</svg>');
    this.areasEl.innerHTML = parts.join('');
    // names in the middle of each area
    for (const a of areas) {
      let x = 0; let y = 0; let n = 0;
      for (let i = 0; i < a.rings[0].length; i += 2) { x += a.rings[0][i]; y += a.rings[0][i + 1]; n++; }
      const q = P(x / n, y / n);
      const el = div('sv-area-name');
      el.textContent = a.name;
      el.style.left = `${q.x}px`; el.style.top = `${q.y}px`;
      this.areasEl.append(el);
    }
  }
  setWallSelected(id) { this.wallSel = id; this.renderWalls(); }
  // what is being drawn right now: [[x1, y1, x2, y2], ...] in map inches, plus the point under the pointer
  setWallPreview(p) { this.wallPreview = p; this.renderWalls(true); }
  renderWalls(force) {
    if (!this.gm) { if (this.glassEl.firstChild) this.glassEl.innerHTML = ''; return; } // (Beta 3.1: windows don't show on the TV)
    const m = this.map;
    const mode = this.wallMode;
    if (!m || !mode || (m.travel && m.travel.on) || !m.walls.length && !this.wallPreview) { if (this.wallsEl.firstChild) this.wallsEl.innerHTML = ''; this.wallSig = ''; return; } // (audit TRAVEL-25: off while travelling, the door markers too)
    const sig = `${mode}|${Vision.wallSig(m)}|${mode === 'draw' ? m.walls.filter((w) => w.os).length : ''}|${m.walls.filter((w) => w.locked).map((w) => w.id).join()}|${this.wallSel}|${this.v.x},${this.v.y},${this.v.zoom}|${this.ppi}|${this.W}`;
    // (audit 25 Dec 2026: only the preview moved: only the preview is made anew. Every move of the mouse made every wall and
    // door marker of the map again, thousands of them on a map with a walls file)
    const svg0 = this.wallsEl.firstChild; const same = sig === this.wallSig && this.wallsDrawn === m.walls && !!svg0 && !!svg0.lastChild;
    if (!force && sig === this.wallSig) return;
    this.wallSig = sig; this.wallsDrawn = m.walls;
    const P = (x, y) => this.mapToPx(x, y);
    const parts = same ? [] : [`<svg class="sv-walls-svg" width="${this.W}" height="${this.H}" viewBox="0 0 ${this.W} ${this.H}">`];
    if ((mode === 'edit' || mode === 'draw') && !same) {
      const ends = new Map();
      for (const w of m.walls) {
        if (mode === 'draw' && w.os && w.door !== 2) continue; // (a secret door shows nowhere in the picture)
        const a = P(w.x1, w.y1); const b = P(w.x2, w.y2);
        const cls = `w ${w.door ? (w.door === 2 ? 'secret' : w.thru ? 'door thru' : 'door') : w.kind || ''} ${w.open ? 'open' : ''} ${w.shut ? 'shut' : ''} ${w.id === this.wallSel ? 'on' : ''}`;
        parts.push(`<line class="${cls}" x1="${round3(a.x)}" y1="${round3(a.y)}" x2="${round3(b.x)}" y2="${round3(b.y)}"/>`);
        if (mode === 'edit') for (const q of [a, b]) ends.set(`${Math.round(q.x * 10)},${Math.round(q.y * 10)}`, q);
      }
      for (const q of ends.values()) parts.push(`<circle class="end" cx="${round3(q.x)}" cy="${round3(q.y)}" r="4"/>`);
    }
    if (!same) parts.push('<g class="pv">');
    const pv = this.wallPreview;
    if (pv) {
      for (const sg of pv.segs || []) {
        const a = P(sg[0], sg[1]); const b = P(sg[2], sg[3]);
        parts.push(`<line class="w preview ${pv.door ? 'door' : pv.kind || ''} ${pv.hot ? `hot hot-${pv.hot}` : ''}" x1="${round3(a.x)}" y1="${round3(a.y)}" x2="${round3(b.x)}" y2="${round3(b.y)}"/>`); // (hot: UI audit VG6, the wall a click would take)
      }
      if (pv.at) { const q = P(pv.at.x, pv.at.y); parts.push(`<circle class="snap ${pv.snapped ? 'on' : ''} ${pv.onWall ? 'wall' : ''}" cx="${round3(q.x)}" cy="${round3(q.y)}" r="${pv.onWall ? 6 : 5}"/>`); }
      if (pv.box) {
        const a = P(pv.box.x, pv.box.y); const b = P(pv.box.x + pv.box.w, pv.box.y + pv.box.h);
        parts.push(`<rect class="box" x="${round3(Math.min(a.x, b.x))}" y="${round3(Math.min(a.y, b.y))}" width="${round3(Math.abs(b.x - a.x))}" height="${round3(Math.abs(b.y - a.y))}"/>`);
      }
    }
    if (same) { svg0.lastChild.innerHTML = parts.join(''); return; }
    parts.push('</g></svg>');
    this.wallsEl.innerHTML = parts.join('');
    if (mode === 'draw') return;
    // door markers: click to open or close (Beta 3.1: windows too, with a window icon)
    for (const w of m.walls) {
      const win = !w.door && w.kind === 'window';
      if (!w.door && !win) continue;
      const open = win ? !w.shut : w.open;
      const c = P((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2);
      const el = div(`sv-door ${mode === 'edit' ? '' : 'lock'} ${win ? 'win' : ''} ${open ? 'open' : ''} ${w.door === 2 ? 'secret' : ''} ${w.locked ? 'locked' : ''} ${w.id === this.wallSel ? 'on' : ''} ${this.picks.has(w.id) ? 'picked' : ''}`);
      el.dataset.id = w.id;
      el.style.left = `${c.x}px`;
      el.style.top = `${c.y}px`;
      el.innerHTML = icon(win ? (open ? 'window' : 'window-off') : w.locked ? 'lock' : w.open ? 'door-enter' : w.thru ? 'grid-4x4' : 'door'); // (1 Jan 2027: the padlock is a locked door's; every door had one while playing)
      this.wallsEl.append(el);
    }
  }
  // the wall or door under a screen point (GM)
  wallAtScreen(clientX, clientY, px = 9, filter) {
    if (!this.map) return null;
    const p = this.toMap(clientX, clientY);
    const tol = px / (this.cam.s * this.ppi * this.v.zoom);
    return Vision.wallAt(this.map, p.x, p.y, tol, filter);
  }
  // for the self-test: what line of sight is doing in this window
  visionInfo() {
    const m = this.map;
    if (!m) return null;
    const sights = Vision.sights(m);
    return {
      on: Vision.on(m), walls: m.walls.length, doors: m.walls.filter((w) => w.door).length, open: m.walls.filter((w) => w.open).length, windows: m.walls.filter((w) => !w.door && w.kind === 'window').length, glass: this.glassEl.childElementCount,
      eyes: sights.length, area: sights.map((x) => Math.round(Vision.area(x.pts) * 10) / 10), lit: sights.map((x) => (x.lit ? x.lit.length : 0)),
      sightOps: m.fog.ops.filter((o) => o.shape === 'sight').length, composed: this.stats.sight, shadowed: this.stats.shadowed,
    };
  }
  // is a point (map inches) seen by the party right now?
  seesPoint(x, y) {
    const m = this.map;
    if (!m || !Vision.eyes(m).length) return null;
    return Vision.sights(m).some((s) => Vision.inPoly(s.pts, x, y) && (!s.lit || s.lit.some((q) => Vision.inPoly(q, x, y))));
  }

  // ---------- pings (map inches) ----------
  // Prototype 2: a player pushes the stick: an arrow from the token to where the step would land, the square tinted
  // (red: blocked). Gone when the stick is let go, or after a few seconds without word from the phone.
  // (26 Dec 2026) the line round the hexes a token takes at a place, in the marks' pixels: null on squares
  hexMark(cls, x, y, cells) {
    const g = this.map && this.map.grid; if (!g || !Geom.isHex(g)) return null;
    const L = Geom.hexOutline(g, Geom.hexesOf(g, x, y, cells || 1)); const NS = 'http://www.w3.org/2000/svg'; let d = '';
    const left = new Set(); for (let i = 0; i < L.length; i += 4) left.add(i); // (its sides, end to end: one closed line)
    let at = null;
    while (left.size) {
      let i = at == null ? left.values().next().value : [...left].find((k) => Math.hypot(L[k] - at[0], L[k + 1] - at[1]) < 1e-3 * g.size);
      if (i == null) { d += 'Z'; at = null; continue; }
      const p = this.mapToPx(L[i], L[i + 1]); const q = this.mapToPx(L[i + 2], L[i + 3]);
      if (at == null) d += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      d += `L${q.x.toFixed(1)} ${q.y.toFixed(1)}`; at = [L[i + 2], L[i + 3]]; left.delete(i);
    }
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', cls); const path = document.createElementNS(NS, 'path'); path.setAttribute('d', `${d}Z`);
    path.setAttribute('stroke-width', Math.max(2, g.size * this.ppi * this.v.zoom * 0.05).toFixed(1)); svg.append(path);
    return svg;
  }
  aimIn(msg) {
    if (!this.aims) this.aims = new Map();
    const old = this.aims.get(msg.id);
    if (old) {
      clearTimeout(old.t); this.aims.delete(msg.id);
      // (audit YM29) let go: the arrow and the square fade out over 150 ms instead of blinking off
      if (!msg.to && old.el.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) old.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' }).onfinish = () => old.el.remove();
      else old.el.remove();
    }
    if (!msg.to) return;
    const g = (this.map && this.map.grid && this.map.grid.size) || 1;
    const a = this.mapToPx(msg.x, msg.y); const b = this.mapToPx(msg.to.x, msg.to.y);
    const cell = Geom.tokenSpan(this.map.grid, msg.cells || 1) * g * this.ppi * this.v.zoom; // (audit YM5: as big as the token at any zoom)
    const el = div(`sv-aim ${msg.ok ? 'ok' : 'no'}`);
    if (msg.color) el.style.setProperty('--pcc', msg.color);
    const sq = this.hexMark('sv-aim-hex', msg.to.x, msg.to.y, msg.cells) || div('sv-aim-cell');
    if (sq.tagName === 'DIV') Object.assign(sq.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${cell}px`, height: `${cell}px` });
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    const ar = div('sv-aim-arrow'); // (26 Dec 2026: a big token's one step is shorter than a third of it: its arrow had no length and pointed back)
    Object.assign(ar.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${Math.max(0, len - Math.min(cell * 0.32, len * 0.4))}px`, transform: `rotate(${ang}deg)` });
    ar.style.setProperty('--w', `${Math.max(2, this.ppi * this.v.zoom * 0.18)}px`);
    el.append(sq, ar);
    this.marks.appendChild(el);
    this.aims.set(msg.id, { el, t: setTimeout(() => { el.remove(); this.aims.delete(msg.id); }, 4500) });
  }
  // Prototype 6: the squares a player's token walked this turn (players.js trails()): a dot on each in their colour,
  // and how far that is, next to the token. Gone when the turn is over. (Glinn, 12 Dec 2026) In a fight the stick steers a
  // ghost: the token's picture, see-through, in a dashed ring of their colour (red where it may not stop), and a dotted
  // line from the token through its squares. The count, walked and planned against the speed, sits by the ghost: amber
  // past the speed, red past twice that. Never a limit.
  setTrails(list) { this.trails = Array.isArray(list) ? list : []; this.renderTrails(); }
  renderTrails() {
    const mine = this.map ? (this.trails || []).filter((t) => t.mapId === this.map.id) : [];
    const sig = mine.length ? JSON.stringify([mine, this.v, this.ppi, this.map.grid.type, mine.map((t) => { const l = this.map.layers.find((x) => x.id === t.id); return l ? [l.x, l.y, l.size] : null; })]) : '';
    if (sig === this.trailSig) return;
    this.trailSig = sig;
    if (!this.trailBox) { this.trailBox = div('sv-trails'); this.marks.prepend(this.trailBox); }
    // (audit YM13) a ghost stays the same element from step to step and glides to its new square (its ring keeps breathing);
    // only when the view stayed (a zoom or a pan puts it there at once)
    const view = JSON.stringify([this.v, this.ppi]); const sameView = view === this.trailView; this.trailView = view;
    const ghosts = new Map([...this.trailBox.querySelectorAll('.sv-ghost[data-id]')].map((x) => [x.dataset.id, x]));
    for (const x of [...this.trailBox.children]) if (!x.matches('.sv-ghost[data-id]')) x.remove();
    const under = this.trailBox.firstChild; const low = (x) => this.trailBox.insertBefore(x, under); // (dots and lines under the ghosts kept)
    const g = (this.map && this.map.grid && this.map.grid.size) || 1;
    for (const t of mine) {
      const cell = g * this.ppi * this.v.zoom;
      const d = Math.max(7, cell * 0.36);
      const l = this.map.layers.find((x) => x.id === t.id);
      const n = this.nodes.get(t.id);
      const pts = t.pts || [];
      const lastPt = pts[pts.length - 1];
      const drawn = new Set(lastPt ? [`${Math.round(lastPt.x * 100)},${Math.round(lastPt.y * 100)}`] : []); // (the token stands on the last one; a square walked twice gets one dot)
      pts.forEach((p, i) => {
        const k = `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
        if (drawn.has(k)) return;
        drawn.add(k);
        const at = this.mapToPx(p.x, p.y);
        const dot = div(`sv-trail-dot ${i === 0 ? 'start' : ''}`);
        if (t.color) dot.style.setProperty('--pcc', t.color);
        Object.assign(dot.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${d}px`, height: `${d}px` });
        low(dot);
      });
      const tokAt = l ? { x: l.x, y: l.y } : lastPt;
      if (!tokAt) continue;
      const half = Math.max(0.5, Geom.tokenSpan(this.map.grid, (l && l.size) || 1)) * cell / 2;
      let tagAt = this.mapToPx(tokAt.x, tokAt.y);
      if (t.ghost && t.ghost.pts && t.ghost.pts.length) {
        const way = [tokAt, ...t.ghost.pts].map((p) => this.mapToPx(p.x, p.y));
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', `sv-ghost-path ${t.ghost.stop ? 'stop' : ''}`);
        const line = document.createElementNS(NS, 'polyline');
        line.setAttribute('points', way.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
        line.setAttribute('stroke-width', Math.max(2, cell * 0.08).toFixed(1));
        line.setAttribute('stroke-dasharray', `${(cell * 0.02).toFixed(1)} ${(cell * 0.18).toFixed(1)}`);
        svg.append(line);
        if (t.color) svg.style.setProperty('--pcc', t.color);
        low(svg);
        const end = t.ghost.pts[t.ghost.pts.length - 1]; const e = way[way.length - 1];
        const size = half * 1.84; // (the token's squares, a little inside them, like its ring)
        let gh = ghosts.get(t.id); ghosts.delete(t.id);
        const was = gh && sameView ? { x: parseFloat(gh.style.left), y: parseFloat(gh.style.top) } : null;
        if (!gh) { gh = div('sv-ghost'); this.trailBox.append(gh); }
        gh.className = `sv-ghost ${t.ghost.stop ? 'stop' : ''}`;
        Object.assign(gh.dataset, { id: t.id, x: String(end.x), y: String(end.y) });
        if (t.color) gh.style.setProperty('--pcc', t.color); else gh.style.removeProperty('--pcc');
        const pic = n && (n.el.querySelector('.sv-token-pic img') || n.el.querySelector('img'));
        const had = gh.querySelector('img');
        if (pic && pic.src) { if (!had || had.src !== pic.src) { const im = document.createElement('img'); im.src = pic.src; im.alt = ''; im.draggable = false; if (had) had.replaceWith(im); else gh.append(im); } } else { if (had) had.remove(); gh.classList.add('blank'); }
        Object.assign(gh.style, { left: `${e.x}px`, top: `${e.y}px`, width: `${size}px`, height: `${size}px` });
        if (was && Number.isFinite(was.x) && (Math.abs(was.x - e.x) > 0.5 || Math.abs(was.y - e.y) > 0.5) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          if (gh.svBump) { gh.svBump.cancel(); gh.svBump = null; }
          if (gh.svGlide) gh.svGlide.cancel();
          gh.svGlide = gh.animate([{ translate: `${(was.x - e.x).toFixed(1)}px ${(was.y - e.y).toFixed(1)}px` }, { translate: '0px 0px' }], { duration: 150, easing: 'ease-out', id: 'sv-ghost-glide' });
        }
        tagAt = e;
      }
      const state = t.ghost && t.ghost.stop ? 'stop' : t.speed && t.total > 2 * t.speed ? 'over' : t.speed && t.total > t.speed ? 'past' : '';
      const tag = div(`sv-trail-total ${state}`);
      if (t.color) tag.style.setProperty('--pcc', t.color);
      tag.textContent = t.speed ? `${t.total} / ${t.speed} ${t.unit || 'ft'}` : `${t.total} ${t.unit || 'ft'}`;
      Object.assign(tag.style, { left: `${tagAt.x}px`, top: `${tagAt.y - half * 1.05}px`, fontSize: `${Math.max(11, cell * 0.3)}px` }); // (audit YM29: centred above the ghost, off the token beside it)
      this.trailBox.append(tag);
    }
    for (const x of ghosts.values()) x.remove(); // (a ghost walked, undone or dropped)
  }
  // (Glinn, 12 Dec 2026) a phone's cursor: a ring on the square under it in the player's colour (red: no way there) and the
  // pins the player tapped; with Aim a thin straight line from the token to it, its length beside it. They come by ping
  // as the thumb slides (cursorIn) and with every state (setCursors); each carries a number that counts up, and the newer
  // one wins. A cursor the state no longer has is gone (unless a ping newer than that state is still showing it).
  setCursors(list) {
    if (!this.curs) this.curs = new Map();
    const ids = new Set();
    for (const c of Array.isArray(list) ? list : []) { ids.add(c.id); this.cursorIn(c, true); }
    for (const [id, c] of this.curs) if (!ids.has(id) && Date.now() - (c.at || 0) > 600) this.curs.delete(id);
    this.renderCursors();
  }
  cursorIn(msg, quiet = false) {
    if (!this.curs) this.curs = new Map();
    if (!this.curOff) this.curOff = new Map();
    if ((this.curOff.get(msg.id) || 0) >= (msg.seq || 0) && !msg.off) return;
    const was = this.curs.get(msg.id);
    if (was && (was.seq || 0) > (msg.seq || 0)) return;
    if (msg.off) { this.curOff.set(msg.id, msg.seq || 0); this.curs.delete(msg.id); } else this.curs.set(msg.id, { ...msg, at: quiet ? (was ? was.at : 0) : Date.now() });
    if (!quiet) this.renderCursors();
  }
  renderCursors() {
    const mine = this.map && this.curs ? [...this.curs.values()].filter((c) => c.mapId === this.map.id) : [];
    const sig = mine.length ? JSON.stringify([mine.map(({ at, ...c }) => c), this.v, this.ppi]) : '';
    if (sig === this.curSig) return;
    this.curSig = sig;
    if (!this.curBox) { this.curBox = div('sv-cursors'); this.marks.appendChild(this.curBox); }
    this.curBox.innerHTML = '';
    const g = (this.map && this.map.grid && this.map.grid.size) || 1;
    const cell = g * this.ppi * this.v.zoom;
    const NS = 'http://www.w3.org/2000/svg';
    for (const c of mine) {
      const at = this.mapToPx(c.x, c.y); const side = Math.max(0.5, Geom.tokenSpan(this.map.grid, c.cells || 1)) * cell;
      if (c.mode === 'aim' && c.from) {
        const a = this.mapToPx(c.from.x, c.from.y);
        const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'sv-cur-line');
        const ln = document.createElementNS(NS, 'line');
        for (const [k, v] of [['x1', a.x], ['y1', a.y], ['x2', at.x], ['y2', at.y]]) ln.setAttribute(k, v.toFixed(1));
        ln.setAttribute('stroke-width', Math.max(2, cell * 0.05).toFixed(1));
        svg.append(ln);
        if (c.color) svg.style.setProperty('--pcc', c.color);
        this.curBox.append(svg);
        if (c.text) {
          const tag = div('sv-cur-tag'); tag.textContent = c.text;
          if (c.color) tag.style.setProperty('--pcc', c.color);
          Object.assign(tag.style, { left: `${at.x}px`, top: `${at.y - side * 0.62}px`, fontSize: `${Math.max(11, cell * 0.3)}px` });
          this.curBox.append(tag);
        }
      }
      for (const p of c.pins || []) {
        const q = this.mapToPx(p.x, p.y);
        const pin = div('sv-pin');
        pin.innerHTML = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31 C12 31 2 18.5 2 11 A10 10 0 0 1 22 11 C22 18.5 12 31 12 31 Z"/><circle cx="12" cy="11" r="4"/></svg>';
        if (c.color) pin.style.setProperty('--pcc', c.color);
        const w = Math.max(14, cell * 0.42);
        Object.assign(pin.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${w}px`, height: `${w * 4 / 3}px` });
        this.curBox.append(pin);
      }
      const hex = this.hexMark(`sv-cur-hex ${c.ok ? '' : 'no'}`, c.x, c.y, c.cells);
      if (hex) { if (c.color) hex.style.setProperty('--pcc', c.color); this.curBox.append(hex); }
      const ring = div(`sv-cur ${hex ? 'on-hex' : ''} ${c.ok ? '' : 'no'} ${c.mode === 'aim' ? 'aim' : ''}`);
      if (c.color) ring.style.setProperty('--pcc', c.color);
      Object.assign(ring.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${side}px`, height: `${side}px` });
      ring.style.setProperty('--bw', `${Math.max(2, cell * 0.06).toFixed(1)}px`);
      this.curBox.append(ring);
    }
  }
  // Prototype 2: the next position change of this token slides (a step from a phone)
  // Prototype 14: a token dragged on the GM screen: only its new place comes, many times a second; it glides there
  // (the next full state, when it is let go, brings the light, the sight and everything else)
  // (Prototype 23: on your screen, glide false: the token sticks to the mouse, and a state that arrives meanwhile
  // doesn't pull it back until you let go: hold(id, null))
  dragLive(id, x, y, glide = true, at) {
    if (!this.map) return;
    const l = this.map.layers.find((q) => q.id === id);
    const n = this.nodes.get(id);
    if (!l || !n) return;
    n.walk = null; l.x = x; l.y = y; // (the GM takes it: no walk any more)
    if (at !== undefined) { if (at) l.at = at; else delete l.at; } // (audit TOKEN-1: a travel map that goes: where main anchored it)
    if (!glide) { const first = !(this.holds && this.holds.has(id)); this.hold(id, { x, y }); if (first) this.shareSoon(); this.updateNode(l, n); this.canopiesSoon(); return; }
    const els = [n.el, n.tagBox].filter(Boolean);
    const first = !n.el.classList.contains('sv-drag');
    for (const el of els) el.classList.add('sv-drag');
    clearTimeout(n.dragT);
    n.dragT = setTimeout(() => { for (const el of els) el.classList.remove('sv-drag'); this.shareSoon(); this.auraSoon(id); }, 400);
    if (first) this.shareSoon();
    this.updateNode(l, n);
    this.canopiesSoon();
  }
  hold(id, pos) { if (!this.holds) this.holds = new Map(); if (pos) this.holds.set(id, pos); else if (this.holds.delete(id)) this.shareSoon(); }
  // A phone moves a token: msg.path [{x, y}] in map inches, walked in msg.ms (a fight's whole path, or one step: ease
  // 'out'); stop: the walk ended early, the token goes to where it stands. (Glinn, 23 Dec 2026: "the reflection jumps
  // square by square") The token's place itself moves, picture by picture, as when the mouse drags it: its light, the
  // light's reflection and all that hangs on it go along. An animation of the element alone left them behind. The places
  // the states bring meanwhile, a square at a time, are kept in walk.real (updateNode)
  slideIn(msg) {
    const n = this.nodes.get(msg.id); const l = this.token(msg.id);
    if (!n || !l) return;
    const w0 = n.walk; let path = msg.path;
    if (msg.stop) { if (!w0) return; path = [w0.pos, w0.real || w0.path[0]]; }
    if (!path || path.length < 2) return;
    if (w0) path = [w0.pos, ...path.slice(1)]; // (the next step came before the last one was over: on from where it is)
    const first = !w0;
    const w = n.walk = { path, ms: msg.stop ? 200 : msg.ms, out: !!msg.stop || msg.ease === 'out', t0: performance.now(), pos: { ...path[0] }, real: null };
    l.x = w.pos.x; l.y = w.pos.y;
    if (first) this.shareSoon();
    this.glideFog(msg.id, w.ms);
    const step = () => {
      if (n.walk !== w) return;
      const q = this.map && this.nodes.get(msg.id) === n ? this.token(msg.id) : null;
      if (!q) { n.walk = null; return; }
      const u = Math.min(1, (performance.now() - w.t0) / w.ms); const A = 0.15; const k = 1 / (1 - A);
      const e = w.out ? 1 - (1 - u) ** 3 : u < A ? (k * u * u) / (2 * A) : u > 1 - A ? 1 - (k * (1 - u) ** 2) / (2 * A) : k * (u - A / 2); // (sets off and stops gently, an even pace between)
      const at = e * (path.length - 1); const i = Math.min(path.length - 2, Math.floor(at)); const g = at - i;
      w.pos = { x: path[i].x + (path[i + 1].x - path[i].x) * g, y: path[i].y + (path[i + 1].y - path[i].y) * g };
      q.x = w.pos.x; q.y = w.pos.y;
      if (u >= 1) n.walk = null;
      this.updateNode(q, n); this.canopiesSoon();
      if (this.map.fx.some((x) => x.attachTo === q.id) || (this.map.spells || []).some((x) => x.attachTo === q.id)) this.redrawSoon();
      if (u < 1) { requestAnimationFrame(step); return; }
      // (it was put somewhere else meanwhile, off its way: there. A square of its way is only a state that is still behind)
      this.shareSoon();
      const r = w.real; if (r && !path.some((p) => Math.hypot(p.x - r.x, p.y - r.y) < 0.001)) this.slideIn({ id: msg.id, path: [w.pos, r], ms: 200, ease: 'out' });
    };
    requestAnimationFrame(step);
  }
  // (YE11) a token gliding on the TV: the party's live sight follows where the token is shown, not where it is going;
  // the sight recorded into the fog meanwhile is drawn once it has arrived
  glideFog(id, ms) {
    if (this.gm) return;
    (this.glides || (this.glides = new Map())).set(id, performance.now() + ms + 60);
    if (this.glideRaf) return;
    const step = () => {
      this.glideRaf = 0;
      if (!this.map) { this.glides.clear(); this.glideFogLate = false; return; }
      const now = performance.now();
      for (const [k, t] of this.glides) if (t < now) this.glides.delete(k);
      if (!this.glides.size && this.glideFogLate) { this.glideFogLate = false; this.renderFog(true); return; }
      this.sightSig = '';
      this.composeFog();
      if (this.glides.size) this.glideRaf = requestAnimationFrame(step);
    };
    this.glideRaf = requestAnimationFrame(step);
  }
  // (YE11) where gliding tokens are shown right now, in map inches
  glidingAt() {
    if (!this.glides || !this.glides.size) return null;
    const out = new Map();
    for (const id of this.glides.keys()) {
      const n = this.nodes.get(id);
      if (!n || !n.el || !n.el.isConnected) continue;
      if (n.walk) { out.set(id, { x: n.walk.pos.x, y: n.walk.pos.y }); continue; } // (on its way: from its place, not from where it is drawn while it grows out of a shared square)
      if (this.shares && this.shares.has(id)) continue; // (audit 25 Dec 2026: arrived, in a shared square: it sees from its place, not from where it is drawn)
      const cs = getComputedStyle(n.el);
      const x = (parseFloat(cs.left) + parseFloat(cs.width) / 2) / this.ppi; const y = (parseFloat(cs.top) + parseFloat(cs.height) / 2) / this.ppi;
      if (Number.isFinite(x) && Number.isFinite(y)) out.set(id, { x, y });
    }
    return out.size ? out : null;
  }
  // (Glinn, 11 Dec 2026) a phone's step that a wall, a door, another token or the map's edge stops: the token runs a
  // fifth of a square at it, squashes a little against it and springs back (with its name tag); a new bump starts over
  bumpIn(msg) {
    if (msg.ghost) { this.bumpGhost(msg); return; } // (12 Dec 2026: in a fight it is the ghost that runs into it)
    const n = this.nodes.get(msg.id);
    const l = this.map && this.map.layers.find((q) => q.id === msg.id);
    if (!n || !l || !msg.to) return;
    // (Glinn, 17 Dec 2026: on a travel map the bump went off somewhere else) the phones go by where the token shows, so
    // the way is from there; the run is added onto the travel's own shift (composite add), not put in its place
    const s = this.trv ? this.travelShown(msg.id) : null; const fx = s ? s.x : l.x; const fy = s ? s.y : l.y;
    const dx = msg.to.x - fx; const dy = msg.to.y - fy; const len = Math.hypot(dx, dy);
    if (!(len > 0)) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const d = (calm ? 0.1 : 0.2) * ((this.map.grid && this.map.grid.size) || 1) * this.ppi; // (the token sits in the zoomed map layer: no zoom here)
    const at = (k) => `${((dx / len) * d * k).toFixed(1)}px ${((dy / len) * d * k).toFixed(1)}px`;
    // squashed along the way it ran: across a side when straight, a little both ways on a diagonal
    const sx = Math.abs(dx / len); const sy = Math.abs(dy / len);
    const squash = calm ? '1 1' : `${(1 - 0.12 * sx + 0.05 * sy).toFixed(3)} ${(1 - 0.12 * sy + 0.05 * sx).toFixed(3)}`;
    for (const el of [n.el, n.tagBox].filter(Boolean)) {
      if (el.svBump) el.svBump.cancel(); if (el.svSquash) el.svSquash.cancel();
      const pic = el === n.el;
      el.svBump = el.animate([
        { translate: '0px 0px', easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
        { translate: at(1), offset: 0.3, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
        { translate: at(-0.12), offset: 0.68, easing: 'ease-in-out' },
        { translate: '0px 0px' },
      ], { duration: 360, id: 'sv-bump', composite: 'add' });
      if (pic) el.svSquash = el.animate([{ scale: '1 1', easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }, { scale: squash, offset: 0.3, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }, { scale: '1 1', offset: 0.68 }, { scale: '1 1' }], { duration: 360, id: 'sv-bump' });
    }
  }
  bumpGhost(msg) {
    const gh = this.trailBox && this.trailBox.querySelector(`.sv-ghost[data-id="${msg.id}"]`);
    if (!gh || !msg.to || !this.map) return;
    const dx = msg.to.x - Number(gh.dataset.x); const dy = msg.to.y - Number(gh.dataset.y); const len = Math.hypot(dx, dy);
    if (!(len > 0)) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const d = (calm ? 0.1 : 0.2) * ((this.map.grid && this.map.grid.size) || 1) * this.ppi * this.v.zoom;
    const at = (k) => `${((dx / len) * d * k).toFixed(1)}px ${((dy / len) * d * k).toFixed(1)}px`;
    if (gh.svBump) gh.svBump.cancel();
    gh.svBump = gh.animate([
      { translate: '0px 0px', easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
      { translate: at(1), offset: 0.3, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
      { translate: at(-0.12), offset: 0.68, easing: 'ease-in-out' },
      { translate: '0px 0px' },
    ], { duration: 360, id: 'sv-bump' });
  }
  ping(msg) {
    if (msg.kind === 'aim') { this.aimIn(msg); return; }
    if (msg.kind === 'slide') { this.slideIn(msg); return; }
    if (msg.kind === 'bump') { this.bumpIn(msg); return; }
    if (msg.kind === 'cursor') { this.cursorIn(msg); return; } // (12 Dec 2026: a phone's cursor or Aim)
    if (msg.kind === 'chalk') { this.chalkIn(msg); return; }
    if (msg.kind === 'spot') { this.spotIn(msg); return; }
    if (msg.kind === 'measure') { this.measureIn(msg); return; }
    const { x, y, kind } = msg;
    const p = div(kind === 'laser' ? 'sv-laser' : 'sv-ping');
    const size = kind === 'laser' ? Math.max(18, this.ppi * 0.45) : Math.max(60, this.ppi * 3);
    const at = this.mapToPx(x, y);
    Object.assign(p.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${size}px`, height: `${size}px` });
    this.marks.appendChild(p);
    setTimeout(() => p.remove(), kind === 'laser' ? 700 : 1500);
    // the laser leaves a short glowing trail between its points
    if (kind === 'laser') {
      const now = Date.now();
      const last = this.lastLaser;
      if (last && now - last.t < 180) {
        const line = svgEl('line', { x1: round3(last.x), y1: round3(last.y), x2: round3(at.x), y2: round3(at.y), class: 'sv-laser-trail', 'stroke-width': round3(size * 0.28) });
        this.inkSvg.append(line);
        setTimeout(() => line.remove(), 650);
      }
      this.lastLaser = { x: at.x, y: at.y, t: now };
    }
  }

  // =====================================================================
  // Drawings, labels, markers, counters, notes, round badge
  // =====================================================================
  // pen strokes, in map pixels (map inches * ppi) inside the map-space layer
  renderPen() {
    if (!this.map) return;
    const pens = this.map.draw.filter((d) => d.kind === 'pen' && (this.gm || !d.hidden));
    // (Beta 3.11) routes: dotted from point to point, as thick on the screen at any zoom
    const routes = this.map.marks.filter((m) => m.kind === 'route' && m.pts && (this.gm || !m.hidden));
    const sig = JSON.stringify([pens.map((d) => [d.id, d.pts.length, d.color, d.w, d.hidden]), this.ppi, routes.length ? [routes.map((m) => [m.id, m.pts, m.color, m.hidden]), this.v.zoom] : 0]);
    if (sig === this.penSig) return;
    this.penSig = sig;
    const k = this.ppi;
    let html = '';
    for (const m of routes) {
      const w = round3((0.07 * k) / this.v.zoom);
      let d = ''; let dots = '';
      for (let i = 0; i + 1 < m.pts.length; i += 2) { d += `${i ? 'L' : 'M'}${round3(m.pts[i] * k)} ${round3(m.pts[i + 1] * k)}`; dots += `<circle cx="${round3(m.pts[i] * k)}" cy="${round3(m.pts[i + 1] * k)}" r="${round3(w * 1.1)}" fill="${esc(m.color)}" stroke="rgba(0,0,0,0.55)" stroke-width="${round3(w * 0.35)}"/>`; }
      html += `<g data-id="${m.id}" class="sv-route ${m.hidden ? 'is-hidden' : ''}"><path d="${d}" stroke="rgba(0,0,0,0.5)" stroke-width="${round3(w * 1.7)}" stroke-dasharray="0.01 ${round3(w * 2.6)}"/><path d="${d}" stroke="${esc(m.color)}" stroke-width="${w}" stroke-dasharray="0.01 ${round3(w * 2.6)}"/>${dots}</g>`;
    }
    for (const d of pens) {
      const path = smoothPath(d.pts, k, k);
      const w = Math.max(0.5, d.w * k);
      html += `<g data-id="${d.id}" class="${d.hidden ? 'is-hidden' : ''}"><path d="${path}" stroke="rgba(0,0,0,0.5)" stroke-width="${round3(w + Math.max(2, w * 0.6))}"/><path d="${path}" stroke="${esc(d.color)}" stroke-width="${round3(w)}"/></g>`;
    }
    this.penSvg.innerHTML = html;
  }

  // labels, markers and counters keep a physical size on the TV
  renderAnno() {
    if (!this.map) return;
    const texts = this.map.draw.filter((d) => d.kind === 'text' && (this.gm || !d.hidden));
    const red = document.body.dataset.rules === 'cpred'; // (audit YJ33: jack-in points rest outside Cyberpunk RED and come back with it)
    const marks = this.map.marks.filter((m) => m.kind !== 'note' && (this.gm || !m.hidden) && (this.gm || m.kind !== 'sec') && (red || m.kind !== 'jack')); // (8 Dec 2026: a security piece is drawn on the map layers; the TV has nothing to click)
    const sig = JSON.stringify([texts, marks, red, this.v, this.ppi, this.W, this.selectedMark, marks.some((m) => m.kind === 'route' || m.kind === 'sec') ? this.map.grid : 0]);
    if (sig === this.annoSig) return;
    this.annoSig = sig;
    this.annoEl.innerHTML = '';
    const ppi = this.ppi;
    for (const d of texts) {
      const at = this.mapToPx(d.x, d.y);
      const el = div(`sv-text ${d.hidden ? 'is-hidden' : ''} ${d.id === this.selectedMark ? 'on' : ''}`);
      el.dataset.id = d.id;
      el.textContent = d.text;
      Object.assign(el.style, { left: `${at.x}px`, top: `${at.y}px`, fontSize: `${round3(d.size * ppi)}px`, color: d.color });
      this.annoEl.append(el);
    }
    for (const m of marks) {
      const at = this.mapToPx(m.x, m.y);
      const el = div(`sv-mark kind-${m.kind} ${m.hidden ? 'is-hidden' : ''} ${m.id === this.selectedMark ? 'on' : ''}`);
      el.dataset.id = m.id;
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
      el.style.setProperty('--c', m.color || '#e3963e');
      el.style.fontSize = `${round3(ppi * 0.42)}px`;
      if (m.kind === 'pin') el.innerHTML = PIN_SVG;
      else if (m.kind === 'x') el.innerHTML = X_SVG;
      else if (m.kind === 'dot') { const b = document.createElement('b'); b.textContent = String(m.n ?? ''); el.append(b); }
      else if (m.kind === 'sec') { // (8 Dec 2026) a security piece or cover: an empty box over its picture, to pick and drag it
        if (typeof Security === 'object') {
          const bx = Security.box(m, this.cellK(), Geom.metresPerCell(this.map.grid)); const o = this.mapToPx(0, 0); const e = this.mapToPx(1, 0); const s = e.x - o.x;
          const c = this.mapToPx(bx.cx, bx.cy);
          el.classList.add('piece');
          Object.assign(el.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${round3(Math.max(14, bx.w * s))}px`, height: `${round3(Math.max(14, bx.h * s))}px` });
          el.style.setProperty('--rot', `${round3(bx.rot)}deg`);
        } else el.innerHTML = icon('device-cctv');
      }
      else if (m.kind === 'jack') { el.innerHTML = icon('plug-connected'); el.classList.toggle('live', !!m.runner); const t = document.createElement('span'); t.className = 'sv-mark-cap'; t.textContent = m.title || 'Jack-in point'; el.append(t); } // (6 Dec 2026: the GM's jack-in point; the TV never sees it, see netrun-view.js)
      else if (m.kind === 'counter') {
        const label = document.createElement('span');
        label.className = 'sv-counter-label';
        label.textContent = m.label;
        const val = document.createElement('b');
        val.className = 'sv-counter-val';
        val.textContent = String(m.value);
        if (this.gm) {
          const btn = (d, t) => { const b = document.createElement('button'); b.className = 'sv-counter-btn'; b.dataset.d = String(d); b.textContent = t; b.setAttribute('aria-label', d > 0 ? 'Count up' : 'Count down'); return b; };
          el.append(label, btn(-1, '−'), val, btn(1, '+'));
        } else el.append(label, val);
        if (m.auto) { const a = document.createElement('i'); a.className = 'sv-counter-auto'; a.textContent = m.auto === 'up' ? '▲' : '▼'; a.dataset.tip = 'Follows the rounds'; el.append(a); }
        if (m.auto === 'down' && m.value === 0) el.classList.add('zero');
      } else if (m.kind === 'place') { // (Beta 3.11) a place on a world map: its name, a line under it, a pointer
        const t = document.createElement('b'); t.className = 'sv-place-title'; t.textContent = m.title || '';
        el.append(t);
        if (m.sub) { const s = document.createElement('span'); s.className = 'sv-place-sub'; s.textContent = m.sub; el.append(s); }
        const p = document.createElement('i'); p.className = 'sv-place-tip'; el.append(p);
        el.classList.toggle('leads', !!m.to); el.classList.toggle('has-note', !!(m.note || m.ho));
      } else if (m.kind === 'route') { // its label stands at its end: its name, and how far it is
        if (m.title) { const t = document.createElement('b'); t.className = 'sv-place-title'; t.textContent = m.title; el.append(t); }
        const far = Geom.routeLabel(this.map.grid, m);
        const s = document.createElement('span'); s.className = 'sv-place-sub'; s.textContent = far || 'Route'; el.append(s);
      }
      if (m.text && (m.kind === 'pin' || m.kind === 'x' || m.kind === 'dot')) { const t = document.createElement('span'); t.className = 'sv-mark-cap'; t.textContent = m.text; el.append(t); } // Third Builder (third-marks-tool): what a mark says
      this.annoEl.append(el);
    }
  }
  setSelectedMark(id) { if (this.selectedMark === id) return; this.selectedMark = id; this.annoSig = ''; this.noteSig = ''; this.renderAnno(); this.renderNotes(); }

  // GM notes: only on the GM screen, always readable
  renderNotes() {
    if (!this.gm || !this.map) return;
    const notes = this.map.marks.filter((m) => m.kind === 'note');
    const sig = JSON.stringify([notes, this.v, this.ppi, this.selectedMark]);
    if (sig === this.noteSig) return;
    this.noteSig = sig;
    this.notesEl.innerHTML = '';
    for (const m of notes) {
      const at = this.mapToPx(m.x, m.y);
      const el = div(`sv-note ${m.id === this.selectedMark ? 'on' : ''}`);
      el.dataset.id = m.id;
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
      el.style.setProperty('--c', m.color || '#e2b44f');
      el.innerHTML = `${icon('note')}<span></span>`;
      el.lastChild.textContent = m.text || 'Note';
      this.notesEl.append(el);
    }
  }

  // the round on the TV where the GM put it, and the same badge turned around (mirrored through the middle)
  // for the far side; a new round is announced with a short banner
  renderRound() {
    if (!this.map) return;
    const r = this.map.round || {};
    const L = this.roundLook;
    if (!this.gm) {
      const seen = this.roundSeen;
      if (r.n != null && r.show && seen && seen.mapId === this.map.id && (seen.n == null ? r.n === 1 : r.n > seen.n) && L.banner !== false && L.mode !== 'off') this.announceRound(r.n); // (YI20.4: when the round goes up, also to 1 at Start; none on a step back)
      this.roundSeen = { mapId: this.map.id, n: r.show ? r.n : null };
    }
    // 4.6.3: the badge as Options → Looks says: beside the turn order too (badge, both), only there (order) or never (off)
    const mode = L.mode || 'auto';
    const on = !this.gm && r.n != null && r.show && mode !== 'off' && mode !== 'order' && (mode === 'badge' || mode === 'both' || !this.ribbon);
    const sig = `${on}|${r.n}|${this.ppi}|${this.hud}|${this.hudBoth}|${L.x},${L.y},${L.size}|${this.W}x${this.H}`;
    if (sig === this.roundSig) return;
    this.roundSig = sig;
    const fs = round3(this.ppi * 0.55 * this.hud * (L.size || 1));
    for (const [el, show, far] of [[this.roundEl, on, false], [this.roundEl2, on && this.hudBoth, true]]) {
      // (YI20.5) the badge fades in (300 ms) and out (400 ms) like the ribbon, instead of popping
      const was = el.style.display !== 'none' && !!el.firstChild;
      if (el._out) { el._out.cancel(); el._out = null; }
      if (!show) {
        if (!was || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.innerHTML = ''; el.style.display = 'none'; continue; }
        const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, easing: 'ease-in', fill: 'forwards' });
        el._out = a;
        a.onfinish = () => { if (el._out !== a) return; el._out = null; el.innerHTML = ''; el.style.display = 'none'; a.cancel(); };
        continue;
      }
      el.innerHTML = '';
      el.style.display = '';
      if (!was) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
      el.style.fontSize = `${fs}px`;
      el.innerHTML = `<span>Round</span><b>${r.n}</b>`;
      // keep the whole badge on the table
      const w = el.offsetWidth || fs * 5; const hh = el.offsetHeight || fs * 1.8;
      const x = clamp((far ? 1 - L.x : L.x) * this.W, w / 2 + 4, Math.max(w / 2 + 4, this.W - w / 2 - 4));
      const y = clamp((far ? 1 - L.y : L.y) * this.H, hh / 2 + 4, Math.max(hh / 2 + 4, this.H - hh / 2 - 4));
      el.style.left = `${round3(x)}px`;
      el.style.top = `${round3(y)}px`;
    }
  }
  setRoundLook(look) {
    if (!look) return;
    const L = { x: clamp(Number(look.x) || 0, 0, 1), y: clamp(Number(look.y) || 0, 0, 1), size: clamp(Number(look.size) || 1, 0.5, 3), banner: look.banner !== false, mode: look.mode || 'auto' };
    if (L.x === this.roundLook.x && L.y === this.roundLook.y && L.size === this.roundLook.size && L.banner === this.roundLook.banner && L.mode === this.roundLook.mode) return;
    this.roundLook = L;
    this.renderRound();
  }
  // "ROUND 4" sweeps across the table (once per long side), then the badge pulses
  announceRound(n) {
    const both = this.hudBoth;
    const fs = round3(this.ppi * 0.7 * this.hud * Math.max(1, this.roundLook.size || 1));
    this.roundBanners.forEach((b, i) => {
      b.classList.remove('go');
      if (i === 1 && !both) return;
      b.innerHTML = `<div class="rb-band"><span>Round</span><b>${n}</b></div>`;
      b.style.fontSize = `${fs}px`;
      b.style.top = `${both ? (i ? 28 : 72) : 50}%`;
      void b.offsetWidth;
      b.classList.add('go');
    });
    this.stats.banners = (this.stats.banners || 0) + 1;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      for (const b of this.roundBanners) b.classList.remove('go');
      for (const el of [this.roundEl, this.roundEl2]) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
    }, 2100);
  }
  // size of text and panels on the TV, and whether players sit on both long sides
  setHud(scale, seats) {
    const sc = Math.min(2, Math.max(0.5, Number(scale) || 1));
    const both = seats !== 'one';
    if (sc === this.hud && both === this.hudBoth) return;
    this.hud = sc; this.hudBoth = both;
    this.root.style.setProperty('--hud', String(sc));
    if (this.map) this.renderLayers(); // name tags: their size and which side they face
    this.applyCamera();
    this.roundSig = '';
    this.renderRound();
  }

  // ---------- ink sent live by the GM: chalk, ruler, spotlight ----------
  // (bug hunt MP4, 30 Nov 2026: the lines were forgotten but stayed in the picture: a chalk line drawn just before a
  // map change lay over every map on the GM screen until the app was started again)
  chalkOff() { for (const c of this.chalk.values()) c.g.remove(); this.chalk.clear(); }
  chalkIn(p) {
    let c = this.chalk.get(p.id);
    if (!c) {
      const g = svgEl('g', { class: 'sv-chalk', filter: 'url(#chalk-grain)' });
      const under = svgEl('path', { stroke: 'rgba(0,0,0,0.35)' });
      const line = svgEl('path', { stroke: p.color || '#ffffff' });
      g.append(under, line);
      this.inkSvg.append(g);
      c = { pts: [], color: p.color || '#ffffff', w: p.w || 0.1, g, under, line, t: Date.now(), ended: false };
      this.chalk.set(p.id, c);
    }
    if (p.pts && p.pts.length) c.pts.push(...p.pts);
    c.t = Date.now();
    if (p.end) c.ended = true;
    this.drawChalk(c);
    this.inkTick();
  }
  drawChalk(c) {
    const pts = [];
    for (let i = 0; i < c.pts.length; i += 2) { const q = this.mapToPx(c.pts[i], c.pts[i + 1]); pts.push(q.x, q.y); }
    const d = smoothPath(pts, 1, 1);
    const w = Math.max(1, c.w * this.ppi);
    c.line.setAttribute('d', d); c.line.setAttribute('stroke-width', round3(w));
    c.under.setAttribute('d', d); c.under.setAttribute('stroke-width', round3(w + Math.max(2, w * 0.5)));
  }
  spotIn(p) {
    this.spot = p.off ? null : { ...p, t: Date.now() };
    this.renderSpot();
    this.inkTick();
  }
  renderSpot() {
    const s = this.spot;
    const el = this.spotEl;
    if (!s || !this.map) { el.style.display = 'none'; return; }
    const at = this.mapToPx(s.x, s.y);
    const r = Math.max(10, (s.r || 6) * this.ppi);
    const dim = Math.min(0.97, Math.max(0.2, s.dim ?? 0.85)) * (this.gm ? 0.4 : 1);
    el.style.display = 'block';
    el.style.background = `radial-gradient(circle at ${round3(at.x)}px ${round3(at.y)}px, transparent ${round3(r * 0.78)}px, rgba(0, 0, 0, ${round3(dim)}) ${round3(r)}px)`;
    el.classList.toggle('gm-ring', this.gm);
    el.style.setProperty('--sx', `${round3(at.x)}px`);
    el.style.setProperty('--sy', `${round3(at.y)}px`);
    el.style.setProperty('--sr', `${round3(r)}px`);
  }
  measureIn(p) {
    this.measureState = p.off ? null : { ...p, t: Date.now() };
    this.renderMeasure();
    this.inkTick();
  }
  renderMeasure() {
    let g = this.inkSvg.querySelector('.sv-ruler');
    const m = this.measureState;
    if (!m || !this.map) { if (g) g.remove(); this.measureEl.style.display = 'none'; return; }
    if (!g) { g = svgEl('g', { class: 'sv-ruler' }); this.inkSvg.append(g); }
    const a = this.mapToPx(m.a.x, m.a.y); const b = this.mapToPx(m.b.x, m.b.y);
    const ring = m.ring ? Geom.distToIn(this.map.grid, m.ft) * this.v.zoom * this.ppi : 0;
    const k = this.gm ? 1 : Math.max(1, this.ppi / 40);
    g.innerHTML = `${ring > 2 ? `<circle cx="${round3(a.x)}" cy="${round3(a.y)}" r="${round3(ring)}" class="ring"/>` : ''}`
      + `<line x1="${round3(a.x)}" y1="${round3(a.y)}" x2="${round3(b.x)}" y2="${round3(b.y)}" class="under" stroke-width="${round3(7 * k)}"/>`
      + `<line x1="${round3(a.x)}" y1="${round3(a.y)}" x2="${round3(b.x)}" y2="${round3(b.y)}" class="line" stroke-width="${round3(3 * k)}" stroke-dasharray="${round3(10 * k)} ${round3(6 * k)}"/>`
      + `<circle cx="${round3(a.x)}" cy="${round3(a.y)}" r="${round3(5 * k)}" class="end"/><circle cx="${round3(b.x)}" cy="${round3(b.y)}" r="${round3(5 * k)}" class="end"/>`;
    g.style.transition = m.fading ? 'opacity .35s ease-out' : ''; // (YI37.2: a ruler let go fades out, not gone in one frame)
    g.style.opacity = m.fading ? '0' : m.done ? '0.85' : '1';
    const el = this.measureEl;
    el.style.display = 'block';
    el.textContent = m.label || `${m.ft} ${m.unit || 'ft'}`;
    if (this.gm && m.shared != null && typeof UI !== 'undefined') { const i = UI.iconEl(m.shared ? 'eye' : 'eye-off'); i.classList.add('sv-measure-eye'); el.prepend(i); } // (YI37.3: on the GM's screen: do the players see it)
    el.classList.toggle('fading', !!m.fading);
    el.style.left = `${round3(b.x)}px`;
    el.style.top = `${round3(b.y)}px`;
    el.style.fontSize = this.gm ? '' : `${round3(this.ppi * 0.42)}px`;
    el.classList.toggle('done', !!m.done);
  }
  renderInk() {
    for (const c of this.chalk.values()) this.drawChalk(c);
    this.renderSpot();
    this.renderMeasure();
  }
  // chalk fades a few seconds after it was drawn; a ruler fades after it was let go;
  // a spotlight the GM stopped sending (window closed, tool changed) goes away on its own
  inkTick() {
    if (this.inkTimer) return;
    this.inkTimer = setInterval(() => {
      const now = Date.now();
      for (const [id, c] of this.chalk) {
        const age = now - c.t - (c.ended ? 0 : 6000);
        const fade = clamp(1 - (age - CHALK_HOLD) / CHALK_FADE, 0, 1);
        c.g.style.opacity = String(round3(fade));
        if (fade <= 0) { c.g.remove(); this.chalk.delete(id); }
      }
      if (this.measureState && this.measureState.done && now - this.measureState.t > 2600) { // (YI37.2: then it fades for .35 s)
        if (!this.measureState.fading) { this.measureState.fading = true; this.renderMeasure(); } else if (now - this.measureState.t > 3000) { this.measureState = null; this.renderMeasure(); }
      }
      if (this.spot && now - this.spot.t > 3200) { this.spot = null; this.renderSpot(); }
      if (!this.chalk.size && !this.measureState && !this.spot) { clearInterval(this.inkTimer); this.inkTimer = 0; }
    }, 120);
  }

  // ---------- camera (GM window only moves this; the table is always fitted) ----------
  fit() {
    // (Floors, 14 Dec 2026, Glinn: after going down the map lay small in the top left of the TV.) The size on the
    // screen is not the view's own size while something above it is scaled (the zoom between floors): its own size counts
    const r0 = this.root.getBoundingClientRect(); const cw = this.root.clientWidth; const ch = this.root.clientHeight;
    const r = cw && ch && (Math.abs(r0.width - cw) > 1 || Math.abs(r0.height - ch) > 1) ? { width: cw, height: ch } : r0;
    if (!r.width || !r.height) return;
    const p = this.gm ? { t: 64, r: 24, b: 18, l: 24 } : { t: 0, r: 0, b: 0, l: 0 };
    const aw = r.width - p.l - p.r;
    const ah = r.height - p.t - p.b;
    const s = Math.min(aw / this.W, ah / this.H);
    this.cam.s = s > 0 ? s : 1;
    this.cam.tx = p.l + (aw - this.W * this.cam.s) / 2;
    this.cam.ty = p.t + (ah - this.H * this.cam.s) / 2;
    this.cam.auto = true;
    this.applyCamera();
  }
  // name tags keep their size on the table however the map is scaled; on the GM screen they stay readable when zoomed out
  tagSize() {
    if (!this.v || !this.tokensEl) return;
    const z = this.v.zoom || 1;
    const px = this.gm ? Math.max((0.2 * this.ppi) / z, 12 / (z * (this.cam.s || 1))) : (0.26 * this.ppi * this.hud * ((this.tokLook && this.tokLook.tagSize) || 1)) / z; // (Prototype 14: a bit bigger on the TV)
    this.tokensEl.style.setProperty('--tag', `${Math.round(px * 100) / 100}px`);
    this.tagsEl.style.setProperty('--tag', `${Math.round(px * 100) / 100}px`);
    this.tagPx = px; this.tagPx1 = 1 / (z * (this.cam.s || 1)); // (Prototype 15: the rim tags are drawn in these sizes)
    if (this.map && this.nodes) for (const l of this.map.layers) { if (l.role !== 'token') continue; const n = this.nodes.get(l.id); if (n && n.tag && n.tagGeo) this.drawTag(n, l); }
    // 4.10: one pixel on the screen, in the tokens' own pixels (the selection ring stays thin at any zoom)
    this.tokensEl.style.setProperty('--px', String(Math.round((1 / (z * (this.cam.s || 1))) * 10000) / 10000));
    this.tagsEl.style.setProperty('--px', String(Math.round((1 / (z * (this.cam.s || 1))) * 10000) / 10000));
  }
  // Keep the dimmer in screen pixels, independent of scrolling map copies.
  layoutOffscreen() {
    const { tx, ty, s } = this.cam;
    const w = this.root.clientWidth, h = this.root.clientHeight;
    const left = clamp(tx, 0, w), right = clamp(tx + this.W * s, 0, w);
    const top = clamp(ty, 0, h), bottom = clamp(ty + this.H * s, 0, h);
    const hole = [left + 'px ' + top + 'px', left + 'px ' + bottom + 'px',
      right + 'px ' + bottom + 'px', right + 'px ' + top + 'px'];
    Object.assign(this.offEl.style, {
      width: w + 'px', height: h + 'px',
      transform: 'scale(' + (1 / s) + ') translate(' + (-tx) + 'px,' + (-ty) + 'px)',
      clipPath: 'polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ' + hole.join(', ') + ', ' + hole[0] + ')'
    });
  }
  applyCamera() {
    if (this.gm && this.trv && this.map) {
      const bounds = this.routeBounds();
      if (bounds) for (const i of [0, 1]) {
        const dim = i ? this.root.clientHeight : this.root.clientWidth, axis = i ? 'ty' : 'tx';
        const off = i ? this.v.y : this.v.x;
        const [lo, hi] = bounds[i].map((x) => (x * this.v.zoom + off) * this.ppi * this.cam.s);
        const margin = Math.min(dim * 0.35, (hi - lo) / 2);
        this.cam[axis] = clamp(this.cam[axis], margin - hi, dim - margin - lo);
      }
    }
    if (this.gm) this.layoutOffscreen();
    this.tagSize();
    this.world.style.transform = `translate(${this.cam.tx}px, ${this.cam.ty}px) scale(${this.cam.s})`;
    this.root.style.setProperty('--inv', String(1 / this.cam.s));
    // markers stay big enough to click on the GM screen
    this.root.style.setProperty('--anno-k', String(this.gm ? Math.max(1, 0.75 / this.cam.s) : this.hud));
    if (this.wideOn) this.layoutLayers(); // (Prototype 5: the effect layers follow the window)
    this.sharpFollow(); // (WC1: the sharp tiles near what the window now shows)
    this.picSync();
    if (this.gm && this.trv) {
      this.travelTick();
      if (this.editPaused()) { this.renderHandles(); this.renderGizmo(); }
      this.redrawSoon();
    }
    this.emit('render');
  }
  setCamera(c) { Object.assign(this.cam, c, { auto: false }); this.applyCamera(); }
  zoomAt(clientX, clientY, factor) {
    const r = this.root.getBoundingClientRect();
    const px = clientX - r.left;
    const py = clientY - r.top;
    const ns = clamp(this.cam.s * factor, 0.05, 8);
    this.cam.tx = px - ((px - this.cam.tx) * ns) / this.cam.s;
    this.cam.ty = py - ((py - this.cam.ty) * ns) / this.cam.s;
    this.cam.s = ns;
    this.cam.auto = false;
    this.applyCamera();
  }
  panBy(dx, dy) { this.cam.tx += dx; this.cam.ty += dy; this.cam.auto = false; this.applyCamera(); }
  // screen point -> table inches
  toTable(clientX, clientY) {
    const r = this.root.getBoundingClientRect();
    return { x: (clientX - r.left - this.cam.tx) / this.cam.s / this.ppi, y: (clientY - r.top - this.cam.ty) / this.cam.s / this.ppi };
  }
  // screen point -> map inches
  toMap(clientX, clientY) { const t = this.toTable(clientX, clientY); return this.tableToMap(t.x, t.y); }
  // table inches -> screen point
  toScreen(x, y) {
    const r = this.root.getBoundingClientRect();
    return { x: r.left + this.cam.tx + x * this.ppi * this.cam.s, y: r.top + this.cam.ty + y * this.ppi * this.cam.s };
  }
  mapToScreen(x, y) { const t = this.mapToTable(x, y); return this.toScreen(t.x, t.y); }
  frameRect() {
    const r = this.root.getBoundingClientRect();
    return { left: r.left + this.cam.tx, top: r.top + this.cam.ty, width: this.W * this.cam.s, height: this.H * this.cam.s };
  }

  on(evt, fn) { this.handlers[evt].push(fn); }
  emit(evt, arg) { for (const fn of this.handlers[evt]) fn(arg); }
}

function div(cls) { const d = document.createElement('div'); d.className = cls; return d; }
// Beta 2: placed magic that glows in the dark (a small light of its own colour): r × b bright, r × d dim
const GLOWS = {
  glow: { b: 0.9, d: 2.4, k: 0.6, color: '#7fa8ff' },
  runes: { b: 0.8, d: 2, k: 0.55, color: '#7fb2ff' },
  portal: { b: 0.9, d: 2.2, k: 0.65, color: '#a070ff' },
  arcs: { b: 0.5, d: 1.6, k: 0.6, color: '#9fc8ff', flicker: true },
};
// Beta 2: the cone a bullseye lantern lights: from the lantern, cone degrees wide, as far as r
function conePoly(x, y, deg, cone, r) {
  const a0 = ((deg - cone / 2) * Math.PI) / 180; const a1 = ((deg + cone / 2) * Math.PI) / 180;
  const out = [x, y];
  for (let i = 0; i <= 16; i++) { const a = a0 + ((a1 - a0) * i) / 16; out.push(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  return out;
}
// Beta 3.51 (Glinn: "when the torches are lit during the day they still cast the full radius of their light"): has this
// light a colour picked away from its own? A preset's own colour, a flame without a colour and a light of the app in
// the colour it comes with are "its own": those throw no colour on the map in daylight (FX.glow lets it come in with the
// dark). A picked colour always shows: it is there for the mood.
function ownColour(f, map) {
  if (!f.color) return false;
  const c = String(f.color).toLowerCase();
  if (f.kind === 'light') { const d = typeof FXDATA !== 'undefined' ? FXDATA.LIGHTS.find((x) => x.id === f.preset) : null; return !(d && String(d.color).toLowerCase() === c); }
  if (f.holder && typeof LIGHT_DATA === 'object') { // (Beta 3.54: a light of the app knows its holder)
    const d = LIGHT_DATA.lights.find((x) => x.id === f.holder);
    return !(d && String(d.fx.color || '').toLowerCase() === c);
  }
  return true;
}
// how strongly a light colours the map: chosen, or strong for a colour picked away from the light's own
function lightSat(f) {
  if (f.sat != null) return Math.min(1, Math.max(0, f.sat));
  if (f.kind === 'light') {
    const d = typeof FXDATA !== 'undefined' ? FXDATA.LIGHTS.find((x) => x.id === f.preset) : null;
    return d && f.color && f.color.toLowerCase() !== d.color.toLowerCase() ? 0.7 : 0.25;
  }
  return f.color ? 0.7 : 0.25;
}
function polyPath(ctx, pts) { ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); }
// outlines of a room or area (holes, like pillars, stay out)
function fillRings(ctx, rings) {
  ctx.beginPath();
  for (const r of rings || []) if (r && r.length >= 6) polyPath(ctx, r);
  ctx.fill('evenodd');
}
const SVGNS = 'http://www.w3.org/2000/svg';
// (YD35, 14 Dec 2026) a token's condition marks by condition: one that comes is made (and fades in, styles.css cd-in),
// one that stays keeps its elements (no new fade, its loops go on), one that goes is taken out. items: [key, html]
function condMarks(box, items, fresh) {
  const old = (!fresh && box.cdMarks) || new Map(); if (fresh) box.textContent = '';
  const next = new Map(); const seen = new Map(); let after = null;
  for (const [c, html] of items) {
    const k = `${c}#${seen.set(c, (seen.get(c) || 0) + 1).get(c)}`;
    let els = old.get(k);
    if (els && els.html !== html) { for (const e of els) e.remove(); els = null; }
    if (!els) {
      const t = document.createElement('template'); t.innerHTML = html;
      els = [...t.content.childNodes]; els.html = html;
      const ref = after ? after.nextSibling : box.firstChild;
      for (const e of els) box.insertBefore(e, ref);
    }
    old.delete(k); next.set(k, els);
    if (els.length) after = els[els.length - 1];
  }
  for (const els of old.values()) for (const e of els) e.remove();
  box.cdMarks = next;
}
// Prototype 15: measuring a name for its band along the rim
// D3: what each condition adds to a token (styles.css .cd-*): elements over it (html) and classes on it (on)
const COND_DEFS = '<svg id="cd-defs" width="0" height="0" style="position:absolute"><defs><filter id="cd-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="0.9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter><filter id="cd-blur"><feGaussianBlur stdDeviation="0.8"/></filter><filter id="cd-stone"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="3"/><feColorMatrix type="matrix" values="0 0 0 0 0.56  0 0 0 0 0.53  0 0 0 0 0.48  0 0 0 1 0"/><feComposite in2="SourceGraphic" operator="in"/></filter><filter id="cd-flame" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency="0.16 0.3" numOctaves="2" seed="2" result="n"><animate attributeName="seed" dur="0.9s" values="1;2;3;4;5;6" calcMode="discrete" repeatCount="indefinite"/></feTurbulence><feDisplacementMap in="SourceGraphic" in2="n" scale="3.2" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="1.1" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="d"/></feMerge></filter><linearGradient id="cd-fire" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff0a8"/><stop offset="0.3" stop-color="#ffb02e"/><stop offset="0.68" stop-color="#ff4a14"/><stop offset="1" stop-color="#c0140c" stop-opacity="0"/></linearGradient><linearGradient id="cd-fcore" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fffbe6"/><stop offset="0.5" stop-color="#ffe07a"/><stop offset="1" stop-color="#ffb030" stop-opacity="0"/></linearGradient><radialGradient id="cd-lick" cx="0.5" cy="0.78" r="0.62" fx="0.5" fy="0.9"><stop offset="0" stop-color="#fff6d0" stop-opacity="0.95"/><stop offset="0.28" stop-color="#ffd060" stop-opacity="0.85"/><stop offset="0.58" stop-color="#ff7a1a" stop-opacity="0.5"/><stop offset="1" stop-color="#c8200a" stop-opacity="0"/></radialGradient><linearGradient id="cd-ftongue" gradientUnits="userSpaceOnUse" x1="0" y1="88" x2="0" y2="34"><stop offset="0" stop-color="#ffe08a" stop-opacity="0.9"/><stop offset="0.22" stop-color="#ffaa30" stop-opacity="0.88"/><stop offset="0.55" stop-color="#ff5010" stop-opacity="0.68"/><stop offset="1" stop-color="#c01a08" stop-opacity="0"/></linearGradient><linearGradient id="cd-fheart" gradientUnits="userSpaceOnUse" x1="0" y1="88" x2="0" y2="54"><stop offset="0" stop-color="#fff6d0" stop-opacity="0.85"/><stop offset="0.4" stop-color="#ffe07a" stop-opacity="0.6"/><stop offset="1" stop-color="#ffb030" stop-opacity="0"/></linearGradient><clipPath id="cd-tokclip"><circle cx="50" cy="50" r="36.5"/></clipPath><radialGradient id="cd-fa"><stop offset="0" stop-color="#ff9a2e"/><stop offset="1" stop-color="#ff9a2e" stop-opacity="0"/></radialGradient><radialGradient id="cd-fb"><stop offset="0" stop-color="#ffd36b"/><stop offset="1" stop-color="#ffd36b" stop-opacity="0"/></radialGradient><radialGradient id="cd-fglow"><stop offset="0" stop-color="#ff8a2a"/><stop offset="1" stop-color="#ff8a2a" stop-opacity="0"/></radialGradient><radialGradient id="cd-fhot"><stop offset="0" stop-color="#ffd27a"/><stop offset="0.2" stop-color="#ffd27a" stop-opacity="0.9"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient><radialGradient id="cd-smoke"><stop offset="0" stop-color="#8a8a8e" stop-opacity="0.8"/><stop offset="1" stop-color="#8a8a8e" stop-opacity="0"/></radialGradient><radialGradient id="cd-ember"><stop offset="0" stop-color="#fffbe0"/><stop offset="0.35" stop-color="#ffc040" stop-opacity="0.9"/><stop offset="1" stop-color="#ff6010" stop-opacity="0"/></radialGradient><radialGradient id="cd-shade" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse"><stop offset="0.7" stop-color="#000" stop-opacity="0.55"/><stop offset="0.94" stop-color="#000" stop-opacity="0"/></radialGradient><radialGradient id="cd-fury" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse"><stop offset="0.66" stop-color="#ff3a10" stop-opacity="0"/><stop offset="0.74" stop-color="#ff3a10" stop-opacity="0.55"/><stop offset="0.86" stop-color="#ff6a1a" stop-opacity="0.22"/><stop offset="1" stop-color="#ff6a1a" stop-opacity="0"/></radialGradient><radialGradient id="cd-venom" cx="0.45" cy="0.4" r="0.65"><stop offset="0" stop-color="#c8ff8a" stop-opacity="0.95"/><stop offset="0.45" stop-color="#7fd84a" stop-opacity="0.85"/><stop offset="1" stop-color="#2f7a1a" stop-opacity="0.75"/></radialGradient><radialGradient id="cd-bubble" fx="0.36" fy="0.34"><stop offset="0" stop-color="#f4ffe8" stop-opacity="0.95"/><stop offset="0.22" stop-color="#b8f58a" stop-opacity="0.35"/><stop offset="0.72" stop-color="#78d44a" stop-opacity="0.3"/><stop offset="0.92" stop-color="#d4ffb0" stop-opacity="0.85"/><stop offset="1" stop-color="#d4ffb0" stop-opacity="0"/></radialGradient><radialGradient id="cd-gore" cx="0.45" cy="0.42" r="0.6"><stop offset="0" stop-color="#3a0306" stop-opacity="0.95"/><stop offset="0.6" stop-color="#5a080c" stop-opacity="0.85"/><stop offset="1" stop-color="#7a1014" stop-opacity="0.55"/></radialGradient><radialGradient id="cd-blood" cx="0.5" cy="0.62" r="0.55" fx="0.4" fy="0.55"><stop offset="0" stop-color="#ff6a5a"/><stop offset="0.35" stop-color="#c0141c"/><stop offset="1" stop-color="#5a0408"/></radialGradient><linearGradient id="cd-bleed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a0a10" stop-opacity="0.95"/><stop offset="0.7" stop-color="#b0141c" stop-opacity="0.85"/><stop offset="1" stop-color="#d02028" stop-opacity="0.6"/></linearGradient><linearGradient id="cd-pdmg" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#e0180e" stop-opacity="0.62"/><stop offset="0.35" stop-color="#e0281a" stop-opacity="0.3"/><stop offset="0.72" stop-color="#e0281a" stop-opacity="0"/></linearGradient><radialGradient id="cd-fog"><stop offset="0" stop-color="#e2e8ec" stop-opacity="0.7"/><stop offset="0.5" stop-color="#cdd5dc" stop-opacity="0.38"/><stop offset="1" stop-color="#c3ccd3" stop-opacity="0"/></radialGradient><linearGradient id="cd-trace" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff9a2a" stop-opacity="0"/><stop offset="0.7" stop-color="#ffc35a" stop-opacity="0.55"/><stop offset="1" stop-color="#fff4c8"/></linearGradient><radialGradient id="cd-muzz"><stop offset="0" stop-color="#fff6d8" stop-opacity="0.9"/><stop offset="0.4" stop-color="#ffc040" stop-opacity="0.45"/><stop offset="1" stop-color="#ff8a20" stop-opacity="0"/></radialGradient><linearGradient id="cd-glass" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#f4fbff" stop-opacity="0.95"/><stop offset="0.45" stop-color="#a9c4d4" stop-opacity="0.6"/><stop offset="0.55" stop-color="#7e98a8" stop-opacity="0.55"/><stop offset="1" stop-color="#dcefff" stop-opacity="0.85"/></linearGradient><linearGradient id="cd-bone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf5e6"/><stop offset="0.55" stop-color="#e2d6bc"/><stop offset="1" stop-color="#a8987a"/></linearGradient><radialGradient id="cd-hurt"><stop offset="0" stop-color="#ffd0b0" stop-opacity="0.95"/><stop offset="0.25" stop-color="#ff3a20" stop-opacity="0.85"/><stop offset="0.6" stop-color="#c0100c" stop-opacity="0.45"/><stop offset="1" stop-color="#8a0606" stop-opacity="0"/></radialGradient><linearGradient id="cd-iron" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d8d4cc"/><stop offset="0.45" stop-color="#8a867e"/><stop offset="1" stop-color="#3a3834"/></linearGradient><radialGradient id="cd-pit"><stop offset="0" stop-color="#000" stop-opacity="0.75"/><stop offset="0.6" stop-color="#1a1612" stop-opacity="0.45"/><stop offset="1" stop-color="#1a1612" stop-opacity="0"/></radialGradient><radialGradient id="cd-glint"><stop offset="0" stop-color="#fffdf0"/><stop offset="0.4" stop-color="#ffe08a" stop-opacity="0.9"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient><radialGradient id="cd-hexrim" cx="50" cy="50" r="42" gradientUnits="userSpaceOnUse"><stop offset="0.6" stop-color="#8fd0ff" stop-opacity="0"/><stop offset="0.92" stop-color="#8fd0ff" stop-opacity="0.22"/><stop offset="1" stop-color="#cfeaff" stop-opacity="0.45"/></radialGradient><radialGradient id="cd-hexfade" cx="50" cy="50" r="41" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#bfe6ff" stop-opacity="0.03"/><stop offset="0.5" stop-color="#bfe6ff" stop-opacity="0.05"/><stop offset="0.8" stop-color="#bfe6ff" stop-opacity="0.3"/><stop offset="1" stop-color="#d8f0ff" stop-opacity="0.6"/></radialGradient><radialGradient id="cd-venomwash" cx="50" cy="50" r="36.5" gradientUnits="userSpaceOnUse"><stop offset="0.35" stop-color="#5ad23c" stop-opacity="0"/><stop offset="0.75" stop-color="#5ad23c" stop-opacity="0.12"/><stop offset="1" stop-color="#4cc032" stop-opacity="0.38"/></radialGradient><linearGradient id="cd-slowdn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4edf7" stop-opacity="0.5"/><stop offset="0.55" stop-color="#c4d6ec"/><stop offset="1" stop-color="#8aa8cc"/></linearGradient><radialGradient id="cd-eyewhite" cx="0.5" cy="0.45" r="0.6"><stop offset="0" stop-color="#fbf6ee"/><stop offset="0.7" stop-color="#e6dccd"/><stop offset="1" stop-color="#b8a690"/></radialGradient><radialGradient id="cd-iris" fx="0.4" fy="0.35"><stop offset="0" stop-color="#6a4a2a"/><stop offset="0.7" stop-color="#3a2414"/><stop offset="1" stop-color="#1a0e06"/></radialGradient><linearGradient id="cd-xslash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0303a"/><stop offset="0.5" stop-color="#b8101a"/><stop offset="1" stop-color="#7a0610"/></linearGradient><clipPath id="cd-hexclip"><circle cx="50" cy="50" r="41"/></clipPath><linearGradient id="cd-streak" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff4e0" stop-opacity="0"/><stop offset="1" stop-color="#fff4e0" stop-opacity="0.75"/></linearGradient><radialGradient id="cd-dust"><stop offset="0" stop-color="#cbbd9e" stop-opacity="0.55"/><stop offset="1" stop-color="#cbbd9e" stop-opacity="0"/></radialGradient><radialGradient id="cd-dread"><stop offset="0" stop-color="#ff2a3a" stop-opacity="0.55"/><stop offset="0.5" stop-color="#8a0a1c" stop-opacity="0.35"/><stop offset="1" stop-color="#3a0008" stop-opacity="0"/></radialGradient><filter id="cd-skull" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0.4 0.8 0.13 0 0  0.29 0.58 0.1 0 0  0.27 0.54 0.09 0 0  0.9 1.8 0.3 0 -0.04"/></filter><radialGradient id="cd-mute"><stop offset="0" stop-color="#0a0b10" stop-opacity="0.7"/><stop offset="0.7" stop-color="#0a0b10" stop-opacity="0.45"/><stop offset="1" stop-color="#0a0b10" stop-opacity="0"/></radialGradient></defs></svg>';
const COND_SVG = (inner) => `<svg class="cd-ov" viewBox="0 0 100 100">${inner}</svg>`;
const COND_FX = { // (5 Dec 2026, Glinn: "most of the ones used are pretty basic"; the mock-up in notes/mockups/conditions) each a drawing in a
  // 100 x 100 box over the token (the token a circle of r 36 at 50 50), on: classes on the token that change its picture
  Blinded: { on: ['cd-dim'], html: COND_SVG('<image href="looks/conds/blinded.webp" x="30.2" y="31.8" width="39.6" height="18.4"/>') }, // (review 14 Dec 2026, Glinn: "two eyes that have like a scar over them … a bit more brutal": a painted picture over the eye line, looks/conds; second pass: "just make them smaller", about 1.1 r wide, soft edges)
  Charmed: { on: ['cd-rose'], html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="rgba(255,120,190,0.1)"/><circle cx="50" cy="50" r="37.5" fill="none" stroke="#ff8fc0" stroke-width="1.6" opacity="0.85" filter="url(#cd-glow)"/><g transform="translate(30 24) scale(1.1)"><path class="cd-rise" style="--d:0s" d="M0 3 C-4 -2 -9 1 -4 6 L0 10 L4 6 C9 1 4 -2 0 3Z" fill="#ff8fc0" stroke="#5a1030" stroke-width="0.7"/></g><g transform="translate(52 16) scale(1.4)"><path class="cd-rise" style="--d:0.8s" d="M0 3 C-4 -2 -9 1 -4 6 L0 10 L4 6 C9 1 4 -2 0 3Z" fill="#ff8fc0" stroke="#5a1030" stroke-width="0.7"/></g><g transform="translate(73 26) scale(0.9)"><path class="cd-rise" style="--d:1.6s" d="M0 3 C-4 -2 -9 1 -4 6 L0 10 L4 6 C9 1 4 -2 0 3Z" fill="#ff8fc0" stroke="#5a1030" stroke-width="0.7"/></g>') },
  Concentrating: { on: [], html: COND_SVG('<circle class="cd-rune" cx="50" cy="50" r="39.5" fill="none" stroke="#9fc3ff" stroke-width="1.5" stroke-dasharray="7 2.5 2 2.5 11 2.5 3 2.5" opacity="0.9" filter="url(#cd-glow)"/><g class="cd-rune"><line x1="89.6" y1="62.3" x2="92.5" y2="63.2" stroke="#cfe4ff" stroke-width="1.1"/><line x1="72.5" y1="84.9" x2="74.1" y2="87.4" stroke="#cfe4ff" stroke-width="1.1"/><line x1="44.8" y1="91.2" x2="44.4" y2="94.2" stroke="#cfe4ff" stroke-width="1.1"/><line x1="19.6" y1="78.2" x2="17.4" y2="80.2" stroke="#cfe4ff" stroke-width="1.1"/><line x1="8.5" y1="52.0" x2="5.6" y2="52.2" stroke="#cfe4ff" stroke-width="1.1"/><line x1="16.9" y1="24.9" x2="14.5" y2="23.1" stroke="#cfe4ff" stroke-width="1.1"/><line x1="40.8" y1="9.5" x2="40.1" y2="6.6" stroke="#cfe4ff" stroke-width="1.1"/><line x1="69.0" y1="13.1" x2="70.3" y2="10.4" stroke="#cfe4ff" stroke-width="1.1"/><line x1="88.3" y1="33.9" x2="91.0" y2="32.7" stroke="#cfe4ff" stroke-width="1.1"/></g><path d="M50 3 l4.5 6 -4.5 6 -4.5 -6z" fill="#e8f2ff" stroke="#6ea0ff" stroke-width="0.8" filter="url(#cd-glow)"/><g class="cd-orbit"><circle cx="83" cy="24" r="1.4" fill="#e8f2ff"/><circle cx="14" cy="60" r="1.1" fill="#e8f2ff"/></g>') },
  Exhausted: { on: ['cd-tired'], html: COND_SVG('<path d="M14 22 Q50 8 86 22 L86 44 Q74 50 62 44 Q50 50 38 44 Q26 50 14 44 Z" fill="rgba(16,18,30,0.55)"/><g transform="translate(76 30)"><path class="cd-drop" style="--d:0s" d="M0 -3 q3 4 3 6 a3 3 0 0 1 -6 0 q0 -2 3 -6z" fill="#9fd0ff" stroke="#2a4a70" stroke-width="0.5"/></g><g transform="translate(24 38)"><path class="cd-drop" style="--d:1.3s" d="M0 -3 q3 4 3 6 a3 3 0 0 1 -6 0 q0 -2 3 -6z" fill="#9fd0ff" stroke="#2a4a70" stroke-width="0.5"/></g>') },
  Frightened: { on: ['cd-shake'], html: COND_SVG('<ellipse class="cd-rise" style="--d:0s" cx="20" cy="28" rx="2.2" ry="5" fill="rgba(150,112,228,0.85)" filter="url(#cd-blur)"/><ellipse class="cd-rise" style="--d:0.9s" cx="82" cy="34" rx="2.2" ry="5" fill="rgba(150,112,228,0.85)" filter="url(#cd-blur)"/><ellipse class="cd-rise" style="--d:1.6s" cx="70" cy="14" rx="2.2" ry="5" fill="rgba(150,112,228,0.85)" filter="url(#cd-blur)"/>') },
  Grappled: { on: [], html: COND_SVG('<g class="cd-grip"><image href="looks/conds/grappled.webp" x="-7.7" y="37.2" width="115.7" height="25.7"/></g>') }, // (review 14 Dec 2026: "we need better quality hands": a painted picture, the hands over the rim from both sides, squeezing; second pass: "way too big. Turn the hands 180 degrees and make them blur out way cleaner": smaller, the forearms down from above, fading softly)
  Incapacitated: { on: ['cd-grey'], html: COND_SVG('<path class="cd-spiral" d="M50.0 12.0 L50.1 12.0 L50.3 12.1 L50.3 12.3 L50.4 12.5 L50.3 12.7 L50.2 12.9 L50.0 13.0 L49.7 13.2 L49.3 13.2 L49.0 13.1 L48.6 12.9 L48.3 12.7 L48.1 12.3 L47.9 11.8 L47.9 11.3 L47.9 10.8 L48.2 10.2 L48.6 9.7 L49.1 9.3 L49.7 9.0 L50.4 8.9 L51.2 8.9 L51.9 9.1 L52.6 9.5 L53.2 10.1 L53.7 10.9 L54.0 11.7 L54.1 12.7 L54.0 13.7 L53.6 14.6 L53.0 15.5 L52.2 16.3 L51.2 16.8 L50.1 17.1 L48.9 17.1 L47.7 16.9 L46.6 16.3 L45.5 15.5 L44.7 14.5 L44.1 13.2 L43.9 11.9 L43.9 10.4 L44.3 9.0 L45.0 7.7 L46.0 6.5 L47.3 5.6 L48.8 5.0 L50.5 4.8 L52.1 5.0 L53.8 5.5 L55.2 6.4 L56.5 7.7 L57.5 9.2 L58.0 11.0 L58.2 12.9 L57.9 14.8 L57.2 16.6 L56.1 18.2 L54.6 19.6 L52.8 20.6" fill="none" stroke="#efe6d4" stroke-width="1.8" stroke-linecap="round" filter="url(#cd-glow)"/><path d="M28 14 l-3 -5 M72 14 l3 -5" stroke="#efe6d4" stroke-width="1.4" stroke-linecap="round"/>') },
  Invisible: { on: ['cd-invis'], html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="none" stroke="#bfe3ff" stroke-width="1.3" stroke-dasharray="3 3" opacity="0.75"/><polygon class="cd-wink" style="--d:0s" points="30.0,18.8 30.7,21.3 33.2,22.0 30.7,22.7 30.0,25.2 29.3,22.7 26.8,22.0 29.3,21.3" fill="#e8f6ff"/><polygon class="cd-wink" style="--d:0.5s" points="78.0,33.6 78.5,35.5 80.4,36.0 78.5,36.5 78.0,38.4 77.5,36.5 75.6,36.0 77.5,35.5" fill="#e8f6ff"/><polygon class="cd-wink" style="--d:1.1s" points="64.0,77.2 64.6,79.4 66.8,80.0 64.6,80.6 64.0,82.8 63.4,80.6 61.2,80.0 63.4,79.4" fill="#e8f6ff"/><polygon class="cd-wink" style="--d:1.6s" points="18.0,60.0 18.4,61.6 20.0,62.0 18.4,62.4 18.0,64.0 17.6,62.4 16.0,62.0 17.6,61.6" fill="#e8f6ff"/>') },
  Petrified: { on: ['cd-stone'], html: COND_SVG('<circle cx="50" cy="50" r="36.3" fill="#8e877b" filter="url(#cd-stone)" opacity="0.38"/><circle cx="50" cy="50" r="36.5" fill="none" stroke="#5e584f" stroke-width="2.2"/><circle cx="50" cy="50" r="35" fill="none" stroke="#b5aea2" stroke-width="0.7" opacity="0.7"/><path d="M31 15 L43 40 L36 60 M68 22 L59 46 L72 74 M43 40 L55 45 M59 46 L50 56" fill="none" stroke="#17140f" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M32 15.5 L44 40.5 L37 60.5 M69 22.5 L60 46.5 L73 74.5" fill="none" stroke="#c3bcae" stroke-width="0.8" opacity="0.8"/><circle cx="36" cy="72" r="1.2" fill="#6f9a3a"/><circle cx="62" cy="31" r="0.9" fill="#6f9a3a"/>') },
  Prone: { on: [], html: COND_SVG('<ellipse cx="50" cy="80" rx="35" ry="6.5" fill="rgba(0,0,0,0.5)" filter="url(#cd-blur)"/><path class="cd-down" d="M42 6 l8 7 8 -7 M42 15 l8 7 8 -7" fill="none" stroke="#f0c060" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#cd-glow)"/><circle cx="12" cy="74" r="3" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/><circle cx="8" cy="70" r="2" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/><circle cx="88" cy="76" r="3" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/><circle cx="92" cy="71" r="2" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/>') },
  Restrained: { on: [], html: COND_SVG('<g class="cd-chain"><ellipse cx="24.3" cy="26.2" rx="4.4" ry="1.4" transform="rotate(43 24.3 26.2)" class="cd-lk"/><ellipse cx="29.0" cy="30.5" rx="4.4" ry="2.4" transform="rotate(43 29.0 30.5)" class="cd-lk"/><ellipse cx="33.7" cy="34.8" rx="4.4" ry="1.4" transform="rotate(43 33.7 34.8)" class="cd-lk"/><ellipse cx="38.3" cy="39.2" rx="4.4" ry="2.4" transform="rotate(43 38.3 39.2)" class="cd-lk"/><ellipse cx="43.0" cy="43.5" rx="4.4" ry="1.4" transform="rotate(43 43.0 43.5)" class="cd-lk"/><ellipse cx="47.7" cy="47.8" rx="4.4" ry="2.4" transform="rotate(43 47.7 47.8)" class="cd-lk"/><ellipse cx="52.3" cy="52.2" rx="4.4" ry="1.4" transform="rotate(43 52.3 52.2)" class="cd-lk"/><ellipse cx="57.0" cy="56.5" rx="4.4" ry="2.4" transform="rotate(43 57.0 56.5)" class="cd-lk"/><ellipse cx="61.7" cy="60.8" rx="4.4" ry="1.4" transform="rotate(43 61.7 60.8)" class="cd-lk"/><ellipse cx="66.3" cy="65.2" rx="4.4" ry="2.4" transform="rotate(43 66.3 65.2)" class="cd-lk"/><ellipse cx="71.0" cy="69.5" rx="4.4" ry="1.4" transform="rotate(43 71.0 69.5)" class="cd-lk"/><ellipse cx="75.7" cy="73.8" rx="4.4" ry="2.4" transform="rotate(43 75.7 73.8)" class="cd-lk"/><ellipse cx="75.7" cy="26.2" rx="4.4" ry="1.4" transform="rotate(137 75.7 26.2)" class="cd-lk"/><ellipse cx="71.0" cy="30.5" rx="4.4" ry="2.4" transform="rotate(137 71.0 30.5)" class="cd-lk"/><ellipse cx="66.3" cy="34.8" rx="4.4" ry="1.4" transform="rotate(137 66.3 34.8)" class="cd-lk"/><ellipse cx="61.7" cy="39.2" rx="4.4" ry="2.4" transform="rotate(137 61.7 39.2)" class="cd-lk"/><ellipse cx="57.0" cy="43.5" rx="4.4" ry="1.4" transform="rotate(137 57.0 43.5)" class="cd-lk"/><ellipse cx="52.3" cy="47.8" rx="4.4" ry="2.4" transform="rotate(137 52.3 47.8)" class="cd-lk"/><ellipse cx="47.7" cy="52.2" rx="4.4" ry="1.4" transform="rotate(137 47.7 52.2)" class="cd-lk"/><ellipse cx="43.0" cy="56.5" rx="4.4" ry="2.4" transform="rotate(137 43.0 56.5)" class="cd-lk"/><ellipse cx="38.3" cy="60.8" rx="4.4" ry="1.4" transform="rotate(137 38.3 60.8)" class="cd-lk"/><ellipse cx="33.7" cy="65.2" rx="4.4" ry="2.4" transform="rotate(137 33.7 65.2)" class="cd-lk"/><ellipse cx="29.0" cy="69.5" rx="4.4" ry="1.4" transform="rotate(137 29.0 69.5)" class="cd-lk"/><ellipse cx="24.3" cy="73.8" rx="4.4" ry="2.4" transform="rotate(137 24.3 73.8)" class="cd-lk"/></g>') },
  Stunned: { on: [], html: COND_SVG('<ellipse cx="50" cy="14" rx="22" ry="6" fill="none" stroke="#ffd75e" stroke-width="0.9" stroke-dasharray="2 2.5" opacity="0.6"/><polygon class="cd-star" style="--d:0s" points="0.0,-5.5 1.5,-2.0 5.2,-1.7 2.4,0.8 3.2,4.4 0.0,2.5 -3.2,4.4 -2.4,0.8 -5.2,-1.7 -1.5,-2.0" fill="#ffd75e" stroke="#8a5a00" stroke-width="0.6" filter="url(#cd-glow)"/><polygon class="cd-star" style="--d:-0.7s" points="0.0,-4.0 1.1,-1.5 3.8,-1.2 1.7,0.6 2.4,3.2 0.0,1.8 -2.4,3.2 -1.7,0.6 -3.8,-1.2 -1.1,-1.5" fill="#ffd75e" stroke="#8a5a00" stroke-width="0.6" filter="url(#cd-glow)"/><polygon class="cd-star" style="--d:-1.4s" points="0.0,-6.0 1.6,-2.2 5.7,-1.9 2.6,0.8 3.5,4.9 0.0,2.7 -3.5,4.9 -2.6,0.8 -5.7,-1.9 -1.6,-2.2" fill="#ffd75e" stroke="#8a5a00" stroke-width="0.6" filter="url(#cd-glow)"/><polygon class="cd-star" style="--d:-2.1s" points="0.0,-3.2 0.8,-1.2 3.0,-1.0 1.4,0.4 1.9,2.6 0.0,1.4 -1.9,2.6 -1.4,0.4 -3.0,-1.0 -0.8,-1.2" fill="#ffd75e" stroke="#8a5a00" stroke-width="0.6" filter="url(#cd-glow)"/>') },
  Sleeping: { on: ['cd-out'], html: COND_SVG('<text class="cd-z" style="--d:0s" x="66" y="32" font-size="9">Z</text><text class="cd-z" style="--d:0.9s" x="74" y="22" font-size="12">Z</text><text class="cd-z" style="--d:1.8s" x="84" y="12" font-size="15">Z</text><path d="M36 52 q5 -3 10 0 M54 52 q5 -3 10 0" fill="none" stroke="#17130f" stroke-width="1.6" stroke-linecap="round" opacity="0.75"/>') },
  // 5 Dec 2026: Pathfinder 2e (fx-data.js CONDS_PF2; the mock-up in notes/mockups/conditions-pf2). badge: the colour of the value
  Clumsy: { on: ['cd-tilt'], badge: '#c8641e', html: COND_SVG('<path d="M14 66 q4 6 10 7 M10 75 q6 7 14 8" stroke="#f0a050" fill="none" stroke-width="1.7" stroke-linecap="round"/><polygon points="24,88 26,84 28,88 32,86 29,90 32,94 28,92 26,96 24,92 20,94 23,90 20,86" fill="#f0a050" stroke="#5a2e08" stroke-width="0.6"/>') },
  Drained: { on: ['cd-pale'], badge: '#8a1a2a', html: COND_SVG('<g transform="translate(40 68)"><path class="cd-drop" style="--d:0s" d="M0 -3 q3 4 3 6 a3 3 0 0 1 -6 0 q0 -2 3 -6z" fill="#b8243a" stroke="#4a0c14" stroke-width="0.5"/></g><g transform="translate(52 73)"><path class="cd-drop" style="--d:0.9s" d="M0 -3 q3 4 3 6 a3 3 0 0 1 -6 0 q0 -2 3 -6z" fill="#b8243a" stroke="#4a0c14" stroke-width="0.5"/></g><g transform="translate(64 68)"><path class="cd-drop" style="--d:1.7s" d="M0 -3 q3 4 3 6 a3 3 0 0 1 -6 0 q0 -2 3 -6z" fill="#b8243a" stroke="#4a0c14" stroke-width="0.5"/></g>') },
  Enfeebled: { on: ['cd-squash'], badge: '#4a4a52', html: COND_SVG('<path d="M44 76 q6 -9 12 0" fill="none" stroke="#8a8a90" stroke-width="2.2" stroke-linecap="round"/><rect x="36" y="76" width="28" height="15" rx="3.5" fill="#26262b" stroke="#8a8a90" stroke-width="0.9"/><path d="M50 79 v8 m-3.5 -3.5 l3.5 3.5 3.5 -3.5" fill="none" stroke="#c0c0c6" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>') },
  Stupefied: { on: [], badge: '#6a3fb0', html: COND_SVG('<path class="cd-spiral" d="M50.0 12.0 L50.1 12.0 L50.3 12.1 L50.3 12.3 L50.4 12.5 L50.3 12.7 L50.2 12.9 L50.0 13.0 L49.7 13.2 L49.3 13.2 L49.0 13.1 L48.6 12.9 L48.3 12.7 L48.1 12.3 L47.9 11.8 L47.9 11.3 L47.9 10.8 L48.2 10.2 L48.6 9.7 L49.1 9.3 L49.7 9.0 L50.4 8.9 L51.2 8.9 L51.9 9.1 L52.6 9.5 L53.2 10.1 L53.7 10.9 L54.0 11.7 L54.1 12.7 L54.0 13.7 L53.6 14.6 L53.0 15.5 L52.2 16.3 L51.2 16.8 L50.1 17.1 L48.9 17.1 L47.7 16.9 L46.6 16.3 L45.5 15.5 L44.7 14.5 L44.1 13.2 L43.9 11.9 L43.9 10.4 L44.3 9.0 L45.0 7.7 L46.0 6.5 L47.3 5.6 L48.8 5.0 L50.5 4.8 L52.1 5.0 L53.8 5.5 L55.2 6.4 L56.5 7.7 L57.5 9.2 L58.0 11.0 L58.2 12.9 L57.9 14.8 L57.2 16.6 L56.1 18.2 L54.6 19.6 L52.8 20.6" fill="none" stroke="#c89cff" stroke-width="1.8" stroke-linecap="round" filter="url(#cd-glow)"/><circle class="cd-rise" style="--d:0s" cx="26" cy="30" r="2" fill="#c89cff" opacity="0.8"/><circle class="cd-rise" style="--d:1.2s" cx="76" cy="26" r="1.6" fill="#c89cff" opacity="0.8"/>') },
  Slowed: { on: [], badge: '#3d5f8a', html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="none" stroke="#7a9ac0" stroke-width="1.3" stroke-dasharray="8 4" opacity="0.65"/><g transform="translate(43.5 12)"><g class="cd-sink"><path d="M-1.2 -8.5 h2.4 v8.6 h3.2 l-4.4 6.6 l-4.4 -6.6 h3.2z" fill="url(#cd-slowdn)" stroke="rgba(30,46,70,0.55)" stroke-width="0.5" stroke-linejoin="round"/></g></g><g transform="translate(57 12)"><path d="M-6 -10 h12 M-6 10 h12" stroke="#8aa0c0" stroke-width="1.8" stroke-linecap="round"/><path d="M-5.5 -9 h11 l-5 8.5 l5 8.5 h-11 l5 -8.5z" fill="#e4edf7" stroke="#4a6a90" stroke-width="0.8"/><path d="M-3 -7.5 h6 l-3 4.5z" fill="#d9a441"/><path d="M-4 7 h8 l-4 -3.5z" fill="#d9a441"/></g>') },
  Wounded: { on: [], badge: '#a0202a', html: COND_SVG('<g transform="translate(70 24) rotate(-35)"><rect x="-14" y="-4" width="28" height="8" rx="2" fill="#efe3c8" stroke="#8a7a5a" stroke-width="0.7"/><rect x="-4" y="-14" width="8" height="28" rx="2" fill="#efe3c8" stroke="#8a7a5a" stroke-width="0.7"/><circle r="2.4" fill="#c0203a" opacity="0.85"/></g>') },
  Hidden: { on: ['cd-silhouette'], html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="none" stroke="#9fb3c8" stroke-width="1.4" stroke-dasharray="2 4" opacity="0.8"/><text x="50" y="19" font-size="17" font-weight="700" fill="#dfe8f2" stroke="#000" stroke-width="0.9" paint-order="stroke" text-anchor="middle" font-family="Georgia, serif">?</text>') },
  Confused: { on: [], html: COND_SVG('<g class="cd-orbit"><text x="50" y="16" font-size="14" font-weight="700" fill="#ffb347" stroke="#000" stroke-width="0.9" paint-order="stroke" text-anchor="middle" font-family="Georgia, serif">?</text><text x="83" y="70" font-size="12" font-weight="700" fill="#ffb347" stroke="#000" stroke-width="0.9" paint-order="stroke" text-anchor="middle" font-family="Georgia, serif">?</text><text x="17" y="70" font-size="12" font-weight="700" fill="#ffb347" stroke="#000" stroke-width="0.9" paint-order="stroke" text-anchor="middle" font-family="Georgia, serif">?</text></g>') },
  Dazzled: { on: ['cd-bright'], html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="none" stroke="#fff6d0" stroke-width="1.6" opacity="0.7" filter="url(#cd-glow)"/><polygon class="cd-wink" style="--d:0s" points="36.0,35.0 37.8,40.3 43.0,42.0 37.8,43.8 36.0,49.0 34.3,43.8 29.0,42.0 34.3,40.3" fill="#ffffff" filter="url(#cd-glow)"/><polygon class="cd-wink" style="--d:0.6s" points="64.0,35.0 65.8,40.3 71.0,42.0 65.8,43.8 64.0,49.0 62.3,43.8 57.0,42.0 62.3,40.3" fill="#ffffff" filter="url(#cd-glow)"/><polygon class="cd-wink" style="--d:1.1s" points="52.0,16.0 53.0,19.0 56.0,20.0 53.0,21.0 52.0,24.0 51.0,21.0 48.0,20.0 51.0,19.0" fill="#ffffff" filter="url(#cd-glow)"/>') },
  Fascinated: { on: [], html: COND_SVG('<g transform="translate(50 12)" class="cd-pulse"><circle r="9.5" fill="none" stroke="#e070ff" stroke-width="1.2" opacity="0.5"/><circle r="5.8" fill="none" stroke="#e070ff" stroke-width="1.2" opacity="0.75"/><circle r="2.2" fill="#e070ff"/></g>') },
  'Off-Guard': { on: [], html: COND_SVG('<g transform="translate(76 22)"><path d="M0 -10 L9 -6 V2 Q9 9 0 13 Q-9 9 -9 2 V-6 Z" fill="#3b4a6a" stroke="#c9d3e8" stroke-width="1"/><path d="M-2 -9.5 L1.5 -3 L-2 2 L2 9.5" fill="none" stroke="#ffcf5a" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#cd-glow)"/></g>') },
  Quickened: { on: [], html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="none" stroke="#ffd75e" stroke-width="1.2" opacity="0.6"/><path d="M76 38 l8 12 -8 12 M85 38 l8 12 -8 12" fill="none" stroke="#ffd75e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" filter="url(#cd-glow)"/>') },
};
// (Glinn, 11 Dec 2026) Rage, "Red fury" (the mock-up in notes/mockups/rage): a pulsing red glow round the token, a band of
// flickering fire on its rim, a few sparks flying off; the picture turns red (cd-rage). Drawn once here, with a fixed seed.
// (Glinn, 12 Dec 2026) no wavering rings of hot air and no shimmer any more, and the fire lies UNDER the token, drawn to
// where its picture really reaches (--cd-art), so half of it is hidden and no gap shows between the two
COND_FX.Rage = { on: ['cd-rage'], under: COND_SVG((() => {
  let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647; const f = (v) => v.toFixed(2);
  let fire = '';
  for (let i = 0; i < 40; i++) { // flame tongues, each from its foot inside the rim (35.7 from the middle), outwards past it
    const a = (i / 40) * 360 + (R() - 0.5) * 4.5; const h = 6 * (0.45 + R() * 0.95); const w = 3.6 * (0.8 + R() * 0.45); const y = 16.5; const tip = (R() - 0.5) * w * 0.7;
    const outer = `M${f(50 - w / 2)} ${f(y)} Q${f(50 - w * 0.55)} ${f(y - h * 0.5)} ${f(50 + tip)} ${f(y - h)} Q${f(50 + w * 0.55)} ${f(y - h * 0.45)} ${f(50 + w / 2)} ${f(y)} Z`;
    const inner = `M${f(50 - w * 0.26)} ${f(y)} Q${f(50 - w * 0.3)} ${f(y - h * 0.32)} ${f(50 + tip * 0.5)} ${f(y - h * 0.58)} Q${f(50 + w * 0.3)} ${f(y - h * 0.3)} ${f(50 + w * 0.26)} ${f(y)} Z`;
    fire += `<g transform="rotate(${f(a)} 50 50)"><g class="cd-tongue" style="--t:${f(0.35 + R() * 0.45)}s;--d:${f(-R() * 2)}s"><path d="${outer}" fill="url(#cd-fire)"/><path d="${inner}" fill="url(#cd-fcore)"/></g></g>`;
  }
  let sparks = '';
  for (let i = 0; i < 6; i++) sparks += `<g transform="rotate(${f(R() * 360)} 50 50)"><circle class="cd-spark" cx="50" cy="${f(13 - R() * 3)}" r="${f(0.5 + R() * 0.6)}" fill="#ffc35a" style="--t:${f(1.1 + R() * 1)}s;--d:${f(-R() * 2.2)}s;--x:${f((R() - 0.5) * 8)}px"/></g>`;
  return `<circle class="cd-furyglow" cx="50" cy="50" r="45" fill="url(#cd-fury)"/><circle class="cd-furyrim" cx="50" cy="50" r="34.6" fill="none" stroke="#ff3a14" stroke-width="2.4" filter="url(#cd-glow)"/>`
    + `<g filter="url(#cd-flame)" style="mix-blend-mode:screen">${fire}</g><g filter="url(#cd-glow)">${sparks}</g>`;
})()) };
COND_FX.Grabbed = COND_FX.Grappled; COND_FX.Fatigued = COND_FX.Exhausted; // (the same drawings under their Pathfinder names)
// (review 14 Dec 2026, the mock-up in notes/mockups/review-2026-12-14/small/26-buffs-debuffs) D&D's new debuffs and buffs
COND_FX.Cursed = { on: ['cd-dim'], html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="rgba(40,0,50,0.28)"/><circle cx="50" cy="50" r="38" fill="none" stroke="#6a2a80" stroke-width="2" opacity="0.9" filter="url(#cd-glow)"/><g class="cd-slowspin">'
  + [[50, 9], [85.5, 70.5], [14.5, 70.5]].map(([x, y]) => `<g transform="translate(${x} ${y})"><circle r="5" fill="#1a0a20" stroke="#b070d0" stroke-width="0.9"/><path d="M-3 -1.8 H3 L0 3.4 Z" fill="none" stroke="#d9a8ff" stroke-width="0.8"/></g>`).join('') + '</g>') };
COND_FX.Hexed = { on: [], html: COND_SVG('<circle class="cd-rune" cx="50" cy="50" r="38.5" fill="none" stroke="#7fbf4a" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.8"/><g transform="translate(50 11)"><g class="cd-pulse"><circle r="11" fill="none" stroke="#9be060" stroke-width="1"/></g><polygon points="6.9,4.0 0.0,8.0 -6.9,4.0 -6.9,-4.0 -0.0,-8.0 6.9,-4.0" fill="#15200d" stroke="#9be060" stroke-width="1.1" filter="url(#cd-glow)"/><ellipse rx="4.6" ry="2.6" fill="#d8ffb0"/><circle r="1.6" fill="#2a1040"/></g>') };
COND_FX.Marked = { on: [], html: COND_SVG('<g class="cd-rune"><circle cx="50" cy="50" r="40" fill="none" stroke="#ff4a3a" stroke-width="1.3" stroke-dasharray="14 7" opacity="0.9" filter="url(#cd-glow)"/><path d="M50 4 V14 M96 50 H86 M50 96 V86 M4 50 H14" stroke="#ff6a5a" stroke-width="2.2" stroke-linecap="round"/></g>') };
COND_FX.Blessed = { on: [], html: COND_SVG('<circle cx="50" cy="50" r="37.5" fill="none" stroke="#ffd96a" stroke-width="1.5" opacity="0.9" filter="url(#cd-glow)"/><ellipse cx="50" cy="8" rx="11" ry="3.2" fill="none" stroke="#ffe9a0" stroke-width="1.6" filter="url(#cd-glow)"/>'
  + [[26, 30, 1.4, 0], [72, 26, 1.7, 0.7], [80, 60, 1.2, 1.4], [22, 64, 1.5, 1.9]].map(([x, y, r, d]) => `<circle class="cd-rise" style="--d:${d}s" cx="${x}" cy="${y}" r="${r}" fill="#fff1b0" filter="url(#cd-glow)"/>`).join('')) };
COND_FX.Dodging = { on: [], html: COND_SVG('<circle class="cd-dodge" cx="50" cy="50" r="36" fill="none" stroke="#a8f0c0" stroke-width="1.3" opacity="0.55"/><circle class="cd-dodge" style="animation-delay:-0.6s" cx="50" cy="50" r="36" fill="none" stroke="#a8f0c0" stroke-width="1" opacity="0.35"/><path d="M4 42 h7 M2 50 h9 M4 58 h7 M96 42 h-7 M98 50 h-9 M96 58 h-7" stroke="#c8ffd8" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>') };
COND_FX.Enlarged = { on: [], html: COND_SVG('<circle cx="50" cy="50" r="42" fill="none" stroke="#ffb347" stroke-width="1" stroke-dasharray="3 4" opacity="0.6"/>'
  + [45, 135, 225, 315].map((a) => `<g transform="rotate(${a} 50 50)"><g class="cd-grow"><path d="M86 44 L92 50 L86 56" fill="none" stroke="#ffb347" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#cd-glow)"/></g></g>`).join('')) };
COND_FX.Flying = { on: ['cd-fly'], under: COND_SVG('<circle cx="50" cy="50" r="48" fill="url(#cd-shade)"/>'), // (the mock-up's blurred shadow as a soft gradient: no filter)
  html: COND_SVG('<g class="cd-orbit" style="animation-duration:6s"><path d="M90 44 q4 6 0 12" fill="none" stroke="#dff2ff" stroke-width="1.5" stroke-linecap="round" opacity="0.8"/><path d="M10 56 q-4 -6 0 -12" fill="none" stroke="#dff2ff" stroke-width="1.5" stroke-linecap="round" opacity="0.8"/><path transform="translate(50 6) rotate(30)" d="M0 -6 C4 -3 4 3 0 7 C-4 3 -4 -3 0 -6 M0 -6 V9" fill="#eaf6ff" stroke="#6fa8d8" stroke-width="0.6"/></g>') };
COND_FX.Hasted = COND_FX.Quickened; // (Pathfinder's Quickened look)
COND_FX.Heroic = { on: [], html: COND_SVG('<circle class="cd-breathe" cx="50" cy="50" r="37.5" fill="none" stroke="#ffb347" stroke-width="2" filter="url(#cd-glow)"/><path d="M38 12 q-4 -6 1 -12 M62 12 q4 -6 -1 -12" fill="none" stroke="#9ccf6a" stroke-width="1.6" stroke-linecap="round"/><polygon points="50.0,0.0 51.9,4.5 56.7,4.8 53.0,8.0 54.1,12.7 50.0,10.2 45.9,12.7 47.0,8.0 43.3,4.8 48.1,4.5" fill="#ffd36a" stroke="#7a4a00" stroke-width="0.7"/>'
  // (review 14 Dec 2026, Glinn: "a bit more sparkly") soft four-point glints coming and going round the ring
  + [[14, 34, 1, 0], [87, 30, 0.85, -0.7], [22, 80, 0.7, -1.3], [81, 77, 0.95, -0.4], [68, 7, 0.6, -1.8], [30, 9, 0.7, -1], [93, 56, 0.55, -1.5], [8, 58, 0.6, -0.2]]
    .map(([x, y, s, d]) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="cd-twinkle" style="--d:${d}s" d="M0 -6 Q0.8 -0.8 6 0 Q0.8 0.8 0 6 Q-0.8 0.8 -6 0 Q-0.8 -0.8 0 -6Z" fill="url(#cd-glint)"/></g>`).join('')) };
COND_FX.Inspired = { on: [], html: COND_SVG('<path d="M20 22 A40 40 0 0 1 80 22" fill="none" stroke="#ffd36a" stroke-width="1" opacity="0.5"/>'
  + [[28, 26, 13, 0, '\u266A'], [58, 14, 15, 0.8, '\u266B'], [76, 34, 12, 1.6, '\u266A']].map(([x, y, fs, d, t]) => `<text class="cd-rise" style="--d:${d}s" x="${x}" y="${y}" font-size="${fs}" font-weight="700" fill="#ffd36a" stroke="#3a2600" stroke-width="0.8" paint-order="stroke" font-family="Georgia, serif">${t}</text>`).join('')) };
COND_FX.Protected = { on: [], html: COND_SVG('<g opacity="0.45"><circle class="cd-breathe" cx="50" cy="50" r="40" fill="rgba(255,240,200,0.12)" stroke="#fff0c0" stroke-width="1.4" filter="url(#cd-glow)"/></g><g class="cd-rune">'
  + Array.from({ length: 12 }, (_, i) => { const a = (i * 30 * Math.PI) / 180; return `<circle cx="${(50 + 44 * Math.cos(a)).toFixed(1)}" cy="${(50 + 44 * Math.sin(a)).toFixed(1)}" r="1.3" fill="#ffe6a0"/>`; }).join('') + '</g>') };
// (review 14 Dec 2026, second pass, Glinn on the ring of tongues: "looks too fancy. It doesn't look like burning, looks
// like he has an aura") Burning: a fire burning up the token from its bottom, matched to the map's Fire (fx.js emitter
// 'fire'): soft shapes that fade to nothing (no outlines, no filter), added up in light (screen, as its 'lighter'), a warm
// glow and a hot core at the foot, licks rising from the flames, shrinking and fading (its two colours fA / fB), embers
// going higher and drifting, a little grey smoke above. On a bright picture loose dots read as a haze, so the flames
// themselves are three soft sheets standing on the bottom rim (and a hot heart), each a row of tongues, tallest in the
// middle, uneven, bent at the tips, flickering and fading in turn so the tongues shift. Kept inside the token; no ring.
// Its up is away from the TV's middle (cd-burnup turns by --ox, --oy, as everything rising since point 14). The picture
// a little warmer. Drawn once with a fixed seed; CSS moves it (no clock). About 25 moving parts. Cyberpunk RED's On fire too
COND_FX.Burning = { on: ['cd-heat'], html: COND_SVG((() => {
  let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647; const f = (v) => v.toFixed(2); // (condRnd comes later in the file)
  const foot = (x) => 50 + Math.sqrt(Math.max(0, 34 * 34 - (x - 50) ** 2)); // (the bottom rim under x)
  // a sheet of flame: one soft shape across the bottom whose top edge is a row of tongues (tallest in the middle, uneven,
  // tips bent), bright at its foot and fading upward (cd-fsheet); three sheets flicker and fade in turn, so the tongues change
  const sheet = (n, tall, cls, fill, st) => {
    const pts = []; for (let i = 0; i <= n; i++) { const u = (i / n) * 2 - 1; const x = 50 + u * 36 + (i && i < n ? (R() - 0.5) * 4 : 0); pts.push([x, 1 - u * u]); }
    let d = `M${f(pts[0][0])} 92 L${f(pts[0][0])} ${f(foot(pts[0][0]) - 4)}`; let px = pts[0][0]; let py = foot(px) - 4;
    for (let i = 0; i < n; i++) {
      const x = (pts[i][0] + pts[i + 1][0]) / 2 + (R() - 0.5) * 3; const k = (pts[i][1] + pts[i + 1][1]) / 2; const top = foot(x) - (5 + tall * k ** 1.6 * (0.45 + R() * 0.8));
      const bx = x + (R() - 0.5) * 9; const vx = pts[i + 1][0]; const vy = foot(vx) - (3 + 9 * pts[i + 1][1] * (0.5 + R() * 0.6)); const w = (vx - px) / 2;
      d += ` C${f(px + w * 0.7)} ${f(py - 3)} ${f(x - w * 0.9)} ${f(top + (py - top) * 0.5)} ${f(bx - w * 0.12)} ${f(top + 1.2)} Q${f(bx)} ${f(top - 0.8)} ${f(bx + w * 0.12)} ${f(top + 1.2)} C${f(x + w * 0.7)} ${f(top + (vy - top) * 0.45)} ${f(vx - w * 0.7)} ${f(vy - 3)} ${f(vx)} ${f(vy)}`;
      px = vx; py = vy;
    }
    return `<path class="${cls}" d="${d} L${f(px)} 92Z" fill="${fill}" style="${st}"/>`;
  };
  const tongues = sheet(5, 46, 'cd-fsheet', 'url(#cd-ftongue)', '--t:0.9s;--d:0s') + sheet(6, 40, 'cd-fsheet', 'url(#cd-ftongue)', '--t:0.9s;--d:-0.3s')
    + sheet(5, 50, 'cd-fsheet', 'url(#cd-ftongue)', '--t:0.9s;--d:-0.6s'); const heart = sheet(4, 26, 'cd-fheart', 'url(#cd-fheart)', '--t:0.47s;--d:-0.2s');
  let licks = '';
  for (let i = 0; i < 10; i++) { // the map Fire's licks: from the tongues up, shrinking and fading (fx.js: 1.5 r high)
    const u = (R() * 2 - 1) * 0.7; const x = 50 + u * 30; const mid = 1 - u * u; const r = 2.6 + 2.6 * mid * (0.7 + R() * 0.5);
    licks += `<ellipse class="cd-lick" cx="${f(x)}" cy="${f(foot(x) - 10 - 22 * mid)}" rx="${f(r)}" ry="${f(r * 1.4)}" fill="url(#cd-f${i % 2 ? 'a' : 'b'})" style="--t:${f(0.6 + R() * 0.3)}s;--d:${f(-R() * 1)}s;--h:${f(10 + 18 * mid * (0.7 + R() * 0.5))}px;--x:${f((R() - 0.5) * 5)}px"/>`;
  }
  let embers = '';
  for (let i = 0; i < 6; i++) embers += `<circle class="cd-ember" cx="${f(34 + R() * 32)}" cy="${f(56 + R() * 14)}" r="${f(0.9 + R() * 0.5)}" fill="url(#cd-ember)" style="--t:${f(1.9 + R() * 0.9)}s;--d:${f(-R() * 2.8)}s;--x:${f((R() - 0.5) * 16)}px;--h:${f(48 + R() * 20)}px"/>`;
  let smoke = '';
  for (let i = 0; i < 3; i++) smoke += `<circle class="cd-smoke" cx="${f(42 + R() * 16)}" cy="${f(30 + R() * 6)}" r="${f(6 + R() * 2)}" fill="url(#cd-smoke)" style="--t:${f(2.8 + R() * 0.8)}s;--d:${f(-i * 1.1 - R() * 0.4)}s;--x:${f((R() - 0.5) * 12)}px"/>`;
  return `<g class="cd-burnup">${smoke}<g class="cd-fire"><ellipse class="cd-burnglow" cx="50" cy="80" rx="40" ry="24" fill="url(#cd-fglow)"/><g clip-path="url(#cd-tokclip)">${tongues}<ellipse class="cd-burnglow" style="animation-delay:-0.7s" cx="50" cy="84" rx="20" ry="8" fill="url(#cd-fhot)"/>${heart}${licks}</g></g>${embers}</g>`;
})()) };
// (review 14 Dec 2026, Glinn going through every look on a token, page 27: the weak ones "low quality", "comicish") the looks he
// named, redrawn soft: gradients (COND_DEFS) in place of outlined cartoon shapes, no blur filter, each drawn once with a fixed seed
const condRnd = (seed) => { let sd = seed; return () => (sd = (sd * 16807) % 2147483647) / 2147483647; };
const cf = (v) => v.toFixed(2);
// a splatter: an uneven soft blob round (x, y) and a few droplets thrown off it
const condSplat = (R, x, y, r, fill, drops = 4) => {
  const n = 9; const p = Array.from({ length: n }, (_, i) => { const a = (i / n + R() * 0.05) * Math.PI * 2; const k = r * (0.7 + R() * 0.5); return [x + k * Math.cos(a), y + k * Math.sin(a)]; });
  const mid = (a, b) => `${cf((a[0] + b[0]) / 2)} ${cf((a[1] + b[1]) / 2)}`;
  let d = `M${mid(p[n - 1], p[0])}`; for (let i = 0; i < n; i++) d += ` Q${cf(p[i][0])} ${cf(p[i][1])} ${mid(p[i], p[(i + 1) % n])}`;
  let out = `<path d="${d}Z" fill="${fill}"/>`;
  for (let i = 0; i < drops; i++) {
    const a = R() * Math.PI * 2; const k = r * (1.25 + R() * 0.75); const s = r * (0.09 + R() * 0.13); const cx = cf(x + k * Math.cos(a)); const cy = cf(y + k * Math.sin(a));
    out += `<ellipse cx="${cx}" cy="${cy}" rx="${cf(s * 1.5)}" ry="${cf(s)}" transform="rotate(${cf((a * 180) / Math.PI)} ${cx} ${cy})" fill="${fill}"/>`;
  }
  return out;
};
// Deafened ("just make a volume gone, like on Spotify"): a muted speaker over the token's top, on a soft dark patch; (second
// pass, Glinn: "a little wave that comes out to the top of the character … sound waves coming out from the sides and the
// top") thin arcs spread slowly out from the token's sides and from over the speaker, fading as they go
const DEAF_WAVES = [[180, 50, 50, 40, 24], [0, 50, 50, 40, 24], [-90, 50, 11, 9.5, 36]].map(([c, x, y, r, sp]) => {
  const at = (a) => `${cf(x + r * Math.cos((a * Math.PI) / 180))} ${cf(y + r * Math.sin((a * Math.PI) / 180))}`;
  return [0, 1].map((k) => `<path class="cd-wave" style="--o:${x}px ${y}px;--d:${cf(-k * 1.6 - (c === 0 ? 0.5 : 0))}s" d="M${at(c - sp)} A${r} ${r} 0 0 1 ${at(c + sp)}"/>`).join('');
}).join('');
COND_FX.Deafened = { on: [], html: COND_SVG(`<g fill="none" stroke="#efe4cc" stroke-width="1.1" stroke-linecap="round">${DEAF_WAVES}</g>` + '<circle cx="50" cy="11" r="14" fill="url(#cd-mute)"/><g class="cd-breathe"><g transform="translate(39.65 0.2) scale(0.9)"><path d="M6 15h-2a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h2l3.5 -4.5a.8 .8 0 0 1 1.5 .5v14a.8 .8 0 0 1 -1.5 .5z" fill="url(#cd-bone)"/><path d="M16 10l4 4m0 -4l-4 4" stroke="#ff5a4a" stroke-width="2.2" stroke-linecap="round"/></g></g>') };
// Paralyzed (second pass, Glinn: "a little bit too intrusive. The triangles on the outside of the ring are too heavy.
// Replace them with something else"): the ice spikes gone; a few thin, faint electric arcs flicker along the rim, each a
// jagged line with a faint wider glow under it (no filter); the blue wash lighter; the two bolts stay
COND_FX.Paralyzed = { on: ['cd-frost'], html: COND_SVG((() => {
  const R = condRnd(29); let arcs = '';
  for (let i = 0; i < 5; i++) {
    const a0 = i * 72 + R() * 30; const span = 24 + R() * 22; const n = 9; let d = '';
    for (let j = 0; j <= n; j++) { const a = ((a0 + (span * j) / n) * Math.PI) / 180; const r = 37.6 + (j && j < n ? (R() - 0.5) * 3.4 : 0); d += `${j ? 'L' : 'M'}${cf(50 + r * Math.cos(a))} ${cf(50 + r * Math.sin(a))}`; }
    arcs += `<g class="cd-bolt" style="--d:${cf(-R() * 1.1)}s"><path d="${d}" stroke="#7cc4f0" stroke-width="1.9" opacity="0.22"/><path d="${d}" stroke="#e8f8ff" stroke-width="0.5"/></g>`;
  }
  return `<circle cx="50" cy="50" r="36.5" fill="rgba(120,190,255,0.08)"/><g fill="none" stroke-linejoin="round" stroke-linecap="round" opacity="0.8">${arcs}</g><g transform="translate(60 2)"><path class="cd-bolt" d="M0 0 l-6 14 h7 l-5 14 l14 -18 h-7 l5 -10z" fill="#d8f4ff" stroke="#3f8fc0" stroke-width="0.8" filter="url(#cd-glow)"/></g><g transform="translate(26 62) scale(0.7)"><path class="cd-bolt" style="--d:0.5s" d="M0 0 l-6 14 h7 l-5 14 l14 -18 h-7 l5 -10z" fill="#d8f4ff" stroke="#3f8fc0" stroke-width="0.8"/></g>`;
})()) };
// Poisoned ("bubbling splatters"): green splatters on the token whose bubbles swell and pop, a few drifting off; Sickened
// (Pathfinder) the same drifting bubbles and a lighter green
const POISON_BUB = [[28, 38, 2.6, 0], [78, 48, 3.2, 0.65], [70, 22, 2, 1.3], [22, 60, 1.8, 1.9]].map(([x, y, r, d]) => `<circle class="cd-bub cd-rise" style="--d:${d}s" cx="${x}" cy="${y}" r="${r}" fill="url(#cd-bubble)"/>`).join('');
COND_FX.Poisoned = { on: [], html: COND_SVG((() => { // (second pass, Glinn: "do the same thing with the poison": no green tint on the whole picture, the wash strong at the rim and clear in the middle, the splatters out toward the rim)
  const R = condRnd(5); let s = ''; let boil = '';
  for (const [x, y, r] of [[25.5, 67.5, 6.5], [71, 26.5, 5.6], [70, 74.5, 5.2], [28.5, 28.5, 4]]) {
    s += condSplat(R, x, y, r, 'url(#cd-venom)');
    for (let i = 0; i < 3; i++) { const a = R() * Math.PI * 2; const k = r * R() * 0.5; boil += `<circle class="cd-boil" cx="${cf(x + k * Math.cos(a))}" cy="${cf(y + k * Math.sin(a))}" r="${cf(r * (0.22 + R() * 0.18))}" fill="url(#cd-bubble)" style="--t:${cf(1.3 + R() * 1.2)}s;--d:${cf(-R() * 2.5)}s"/>`; }
  }
  return `<circle cx="50" cy="50" r="36.5" fill="url(#cd-venomwash)"/><g opacity="0.85">${s}</g>${boil}${POISON_BUB}`;
})()) };
COND_FX.Sickened = { on: ['cd-queasy'], badge: '#3f8a24', html: COND_SVG(`<circle cx="50" cy="50" r="36.5" fill="rgba(90,210,60,0.1)"/>${POISON_BUB}`) };
// Shielded ("a hexagon field flicker that goes over the token"): a honeycomb over the token, faint, its cells lighting up;
// (second pass, Glinn: "fades off so we can see the token a bit more clear") strong at the rim, fading toward the middle
COND_FX.Shielded = { on: [], html: COND_SVG((() => {
  const R = condRnd(17); const s = 5.4; const hex = (x, y) => Array.from({ length: 6 }, (_, i) => { const a = ((60 * i - 30) * Math.PI) / 180; return `${cf(x + s * Math.cos(a))},${cf(y + s * Math.sin(a))}`; }).join(' ');
  let grid = ''; let cells = '';
  for (let j = -9; j <= 9; j++) for (let i = -6; i <= 6; i++) {
    const x = 50 + (i + (j & 1 ? 0.5 : 0)) * Math.sqrt(3) * s; const y = 50 + j * 1.5 * s; const d = Math.hypot(x - 50, y - 50);
    if (d > 41 + s) continue;
    grid += `M${hex(x, y).replace(/ /g, ' L')}Z`;
    if (d < 39 && R() < 0.4) { const k = Math.min(1, Math.max(0, (d - 14) / 24)); const t = cf(1.8 + R() * 2.2); const dl = cf(-R() * 4); if (k > 0.12) cells += `<g opacity="${cf(k)}"><polygon class="cd-hexfl" points="${hex(x, y)}" style="--t:${t}s;--d:${dl}s"/></g>`; } // (second pass: fainter toward the middle)
  }
  return `<circle cx="50" cy="50" r="42" fill="url(#cd-hexrim)"/><g clip-path="url(#cd-hexclip)"><path d="${grid}" fill="none" stroke="url(#cd-hexfade)" stroke-width="0.6"/>${cells}</g><circle cx="50" cy="50" r="41" fill="none" stroke="#d8f0ff" stroke-width="1.1" opacity="0.75"/>`;
})()) };
// Concealed ("the fog a little bit more realistic"): soft banks of mist, each drifting and swelling slowly on its own
COND_FX.Concealed = { on: ['cd-dim'], html: COND_SVG((() => {
  const R = condRnd(31); let s = '<circle cx="50" cy="50" r="37" fill="rgba(205,213,220,0.16)"/>';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + R(); const k = 8 + R() * 22; const rx = 14 + R() * 12;
    s += `<ellipse class="cd-mist" cx="${cf(50 + k * Math.cos(a))}" cy="${cf(50 + k * Math.sin(a) * 0.9)}" rx="${cf(rx)}" ry="${cf(rx * (0.45 + R() * 0.2))}" fill="url(#cd-fog)" style="--t:${cf(7 + R() * 6)}s;--d:${cf(-R() * 12)}s;--x:${cf((R() - 0.5) * 12)}px;--y:${cf((R() - 0.5) * 5)}px"/>`;
  }
  return s;
})()) };
// Controlled ("make the strings go to the left and right a bit"): a puppeteer's cross over the token, its strings to the
// token's sides, the middle clear; it sways a little
COND_FX.Controlled = { on: ['cd-dim'], html: COND_SVG('<circle cx="50" cy="50" r="36.5" fill="none" stroke="#a070ff" stroke-width="1.4" opacity="0.7"/><g class="cd-sway">'
  + '<path d="M19 4 Q17 28 15.5 51 M28 4 Q29 18 27.5 29 M81 4 Q83 28 84.5 51 M72 4 Q71 18 72.5 29" fill="none" stroke="#efe4c8" stroke-width="0.7" opacity="0.85"/>'
  + '<circle cx="15.5" cy="51" r="1.1" fill="#efe4c8"/><circle cx="27.5" cy="29" r="1" fill="#efe4c8"/><circle cx="84.5" cy="51" r="1.1" fill="#efe4c8"/><circle cx="72.5" cy="29" r="1" fill="#efe4c8"/>'
  + '<path d="M16 4 H84 M50 -3 V11" stroke="#5a4020" stroke-width="3" stroke-linecap="round"/><path d="M16 4 H84 M50 -3 V11" stroke="#b8925a" stroke-width="1.6" stroke-linecap="round"/><path d="M17 3.4 H83" stroke="#e8cf9a" stroke-width="0.5" opacity="0.8"/></g>') };
// Fleeing ("some animation and a little bit less comicish"): the picture runs (a quick stride bob, leaning forward), soft
// streaks of speed slide off behind it and dust puffs up at its heels
COND_FX.Fleeing = { on: ['cd-run'], html: COND_SVG([[2, 38, 18, 0], [-4, 47, 22, 0.18], [0, 56, 20, 0.36], [4, 64, 14, 0.09]].map(([x, y, w, d]) => `<rect class="cd-streak" x="${x}" y="${y}" width="${w}" height="1.3" rx="0.65" fill="url(#cd-streak)" style="--d:${-d}s"/>`).join('')
  + [[16, 84, 4, 0], [9, 80, 3, 0.35], [22, 88, 3.4, 0.7]].map(([x, y, r, d]) => `<circle class="cd-puff" cx="${x}" cy="${y}" r="${r}" fill="url(#cd-dust)" style="--d:${-d}s"/>`).join('')) };
// Immobilized ("the anchors in the floor with some chains"): two iron ring-bolts set in the ground beside the token,
// taut chains from them to it
COND_FX.Immobilized = { on: [], html: COND_SVG((() => {
  const chain = (x1, y1, x2, y2) => {
    const n = Math.max(3, Math.round(Math.hypot(x2 - x1, y2 - y1) / 3.2)); const a = cf((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI); let s = '';
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n; const x = cf(x1 + (x2 - x1) * t); const y = cf(y1 + (y2 - y1) * t); const ry = i % 2 ? 0.7 : 1.5; const e = `cx="${x}" cy="${y}" rx="2.2" ry="${ry}" transform="rotate(${a} ${x} ${y})" fill="none"`;
      s += `<ellipse ${e} stroke="#1c1a17" stroke-width="1.7"/><ellipse ${e} stroke="#c9c2b4" stroke-width="0.8"/>`;
    }
    return s;
  };
  const bolt = (x, y) => `<ellipse cx="${x}" cy="${y + 1}" rx="8" ry="3" fill="url(#cd-pit)"/><path d="M${x - 5} ${y + 1.5} l-2.5 1.2 M${x + 4} ${y + 2} l3 0.8 M${x + 1} ${y + 2.6} l0.6 2" stroke="#120f0c" stroke-width="0.6" stroke-linecap="round" opacity="0.8"/>`
    + `<ellipse cx="${x}" cy="${y}" rx="4.4" ry="1.7" fill="url(#cd-iron)"/><ellipse cx="${x}" cy="${y - 3.4}" rx="2.4" ry="2.9" fill="none" stroke="#1c1a17" stroke-width="2"/><ellipse cx="${x}" cy="${y - 3.4}" rx="2.4" ry="2.9" fill="none" stroke="url(#cd-iron)" stroke-width="1.1"/>`;
  const cuff = (x, y) => `<circle cx="${x}" cy="${y}" r="1.7" fill="url(#cd-iron)" stroke="#1c1a17" stroke-width="0.5"/>`;
  return bolt(11, 90) + bolt(89, 90) + `<g class="cd-tug">${chain(12.4, 84.6, 26, 75)}${chain(87.6, 84.6, 74, 75)}</g>${cuff(26, 75)}${cuff(74, 75)}`;
})()) };
// Persistent Damage ("a red hue on the lower part of the token, zero opacity towards the top, pulses every second")
COND_FX['Persistent Damage'] = { on: [], html: COND_SVG('<circle class="cd-throb" cx="50" cy="50" r="36.5" fill="url(#cd-pdmg)"/>') };
// Doomed ("make it a skull, something a bit more scary"): the skull of the NET's Black ICE (net/skull_front.webp), bone pale,
// looming over the token's top in a slow dark red glow
COND_FX.Doomed = { on: [], badge: '#6a0d1c', html: COND_SVG('<circle cx="50" cy="50" r="37" fill="none" stroke="#7a0f22" stroke-width="2.2" opacity="0.85"/><circle class="cd-throb" style="animation-duration:2.6s" cx="50" cy="14" r="20" fill="url(#cd-dread)"/><g class="cd-loom"><image href="net/skull_front.webp" x="37" y="-4" width="26" height="36.7" filter="url(#cd-skull)"/></g>') };
// Unconscious under Cyberpunk RED and Pathfinder ("a grayed out look, but with like dark blood splatters; not too much"):
// see COND_RULES below
const COND_KO = { on: ['cd-grey'], html: COND_SVG((() => { const R = condRnd(23); return `<g opacity="0.85">${condSplat(R, 33, 40, 5, 'url(#cd-gore)', 3)}${condSplat(R, 65, 63, 6.5, 'url(#cd-gore)', 4)}${condSplat(R, 60, 28, 3, 'url(#cd-gore)', 2)}</g>`; })()) };
const COND_BADGE = (v, fill) => COND_SVG(`<g class="cd-val"><circle cx="80" cy="80" r="9.5" fill="${fill}" stroke="#000" stroke-width="0.9"/><text x="80" y="84" font-size="12" font-weight="700" text-anchor="middle" fill="#fff">${v}</text></g>`);
// (5 Dec 2026) the Cyberpunk RED ruleset's own markers (rules-cpred.js condFx), drawn the same way
if (typeof RULES_CPRED !== 'undefined' && RULES_CPRED.condFx) for (const [k, v] of Object.entries(RULES_CPRED.condFx)) COND_FX[k] = { on: v.on, html: COND_SVG(v.inner) };
COND_FX['On fire'] = COND_FX.Burning; // (review 14 Dec 2026: its flames were the ones Glinn called comic; now D&D's Burning)
// (review 14 Dec 2026, Glinn: "Unconscious in D&D is kind of like you get knocked out … usually bloodied. We can take the
// mortally wounded from Cyberpunk Red"; "use the mortally wounded for dying") D&D's Unconscious and Pathfinder's Dying wear
// Mortally wounded's look; the old Unconscious (Z's, closed eyes) is D&D's new Sleeping
if (COND_FX['Mortally wounded']) { COND_FX.Unconscious = COND_FX['Mortally wounded']; COND_FX.Dying = { ...COND_FX['Mortally wounded'], badge: '#b0142c' }; }
// a look by the game on (body[data-rules], on both screens): one name, another drawing under another ruleset. Unconscious
// under Cyberpunk RED and Pathfinder: greyed, a few dark blood splatters (Glinn: "let's do that for now" for Pathfinder)
const COND_RULES = { cpred: { Unconscious: COND_KO }, pf2: { Unconscious: COND_KO } };
const condFx = (name) => (COND_RULES[document.body.dataset.rules] || {})[name] || COND_FX[name];
const COND_CLASSES = ['cd-rage', 'cd-shake', 'cd-grey', 'cd-invis', 'cd-stone', 'cd-prone', 'cd-dim', 'cd-rose', 'cd-tired', 'cd-frost', 'cd-sick', 'cd-out', 'cd-tilt', 'cd-pale', 'cd-squash', 'cd-silhouette', 'cd-bright', 'cd-run', 'cd-warm', 'cd-dark', 'cd-wobble', 'cd-heat', 'cd-fly', 'cd-queasy'];
const TAG_M = document.createElement('canvas').getContext('2d');
let TAG_UID = 0; let TAG_FONT = null;
function tagFont(el) { if (!TAG_FONT) TAG_FONT = (getComputedStyle(el).getPropertyValue('--display') || '').trim() || 'serif'; return TAG_FONT; }
if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const t of document.querySelectorAll('.sv-token-tag')) t.dataset.sig = ''; });
function svgEl(tag, attrs = {}) { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; }
const round3 = (v) => Math.round(v * 1000) / 1000;
const esc = (s) => String(s).replace(/[^#a-zA-Z0-9(),. %-]/g, '');
const CHALK_HOLD = 4500; // ms a chalk stroke stays before it fades
const CHALK_FADE = 1500;
// a smooth path through flat [x, y, x, y ...] points (midpoint quadratic curves)
function smoothPath(pts, kx, ky) {
  const n = pts.length / 2;
  if (!n) return '';
  const X = (i) => round3(pts[i * 2] * kx); const Y = (i) => round3(pts[i * 2 + 1] * ky);
  if (n === 1) return `M${X(0)} ${Y(0)}l0.01 0`;
  if (n === 2) return `M${X(0)} ${Y(0)}L${X(1)} ${Y(1)}`;
  let d = `M${X(0)} ${Y(0)}`;
  for (let i = 1; i < n - 1; i++) {
    const mx = round3((pts[i * 2] * kx + pts[(i + 1) * 2] * kx) / 2); const my = round3((pts[i * 2 + 1] * ky + pts[(i + 1) * 2 + 1] * ky) / 2);
    d += `Q${X(i)} ${Y(i)} ${mx} ${my}`;
  }
  return `${d}L${X(n - 1)} ${Y(n - 1)}`;
}
const PIN_SVG = '<svg viewBox="0 0 24 32" class="pin"><path d="M12 31c-1-4-9-11-9-18a9 9 0 0 1 18 0c0 7-8 14-9 18z" fill="var(--c)" stroke="rgba(0,0,0,0.6)" stroke-width="1.5"/><circle cx="12" cy="12.5" r="3.6" fill="rgba(255,255,255,0.92)"/></svg>';
const X_SVG = '<svg viewBox="0 0 24 24" class="xmark"><path d="M5 5l14 14M19 5L5 19" stroke="rgba(0,0,0,0.6)" stroke-width="7" stroke-linecap="round"/><path d="M5 5l14 14M19 5L5 19" stroke="var(--c)" stroke-width="4" stroke-linecap="round"/></svg>';
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
// (review 14 Dec 2026, point 21) a token's own ring as main.js sends it ({ cx, cy, r }), or null
function ringOk(v) { return v && Number(v.r) > 0.02 && Number.isFinite(Number(v.cx)) && Number.isFinite(Number(v.cy)) ? { cx: Number(v.cx), cy: Number(v.cy), r: Number(v.r) } : null; }
// Second Builder (second-birds): the effects that fly (fx-data.js fly: true): drawn on the fly layer, not the effects layer
const FLY = new Set(FXDATA.EMITTERS.filter((d) => d.fly).map((d) => d.id));
// Beta 3.65: painted areas the engine draws (living.js), and as what. They have no drawing in fx.js
// (9 Dec 2026, Glinn: "Automatic, mixed") a building's look from what its walls are Made of: metal and neon the cyber
// look (balconies, fire escapes, neon signs), old stone, brick and wood an old town's (shutters); the rest a city's mix
const DROP_CYBER = new Set(['glowing_blue', 'neon_pads', 'light_grid', 'lit_checkerboard', 'prism_glass', 'neon_lit_slabs', 'circuit_floor', 'circuit_tiles', 'glowing_steel_deck', 'steel_checkerboard', 'teal_glass', 'iron_plates', 'riveted_plates', 'diamond_plate', 'bolted_panels', 'hex_steel', 'hull_panels', 'tech_panels', 'hazard_deck', 'painted_steel_deck', 'radiation_bay', 'rusted_plates', 'scrap_plates', 'scrapyard_deck', 'cable_wreckage', 'cable_nest', 'black_glossy_tiles', 'rubber_tiles', 'grimy_metal_wall', 'bulkhead_wall', 'lab_panel_wall', 'tech_panel_wall', 'scrap_metal_wall', 'corrugated_wall', 'chrome_wall', 'frosted_glass_wall', 'carbon_wall', 'neon_panel_wall']);
const DROP_OLD = new Set(['stone_wall', 'dark_stone_wall', 'fieldstone_wall', 'brick_wall', 'sandstone_wall', 'marble_wall', 'mossy_ruin_wall', 'dwarven_wall', 'wood_wall', 'timber_frame_wall', 'old_cobblestone', 'dark_cobblestone', 'sandstone_tiles', 'white_stone', 'fieldstone', 'gravel_cobbles', 'mossy_cobbles', 'mossy_flagstones', 'grassy_flagstones', 'overgrown_flagstones', 'wood_parquet', 'oak_parquet', 'wood_panels', 'parquet_panels', 'desert_stone', 'white_marble', 'polished_marble', 'dark_marble', 'slate', 'teal_stone']);
const SQUARE_ID = new Map(); // (a floor of hexes builds as its square one does)
const dropStyle = (m) => { if (!SQUARE_ID.size) for (const t of Oldschool.DATA.tiles) SQUARE_ID.set(t.id, t.hex || t.id); return dropStyleOf(SQUARE_ID.get(m) || m); };
const dropStyleOf = (mat) => (DROP_CYBER.has(mat) ? 'cyber' : DROP_OLD.has(mat) ? 'old' : 'city');
// (10 Dec 2026) a painted Rise's look: its walls, what they are made of, its height in squares (feet / 5; 20 ft by itself)
// (10 Dec 2026) the box a painted Rise lies in (map units), with room around it: a slope's bank reaches out
const riseBox = (f, g) => {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const st of f.strokes || []) {
    if (st.cut || !st.pts) continue; const r = st.r || 0;
    for (let i = 0; i + 1 < st.pts.length; i += 2) { const x = st.pts[i]; const y = st.pts[i + 1]; if (x - r < x0) x0 = x - r; if (x + r > x1) x1 = x + r; if (y - r < y0) y0 = y - r; if (y + r > y1) y1 = y + r; }
  }
  const pad = ((f.face || 'cliff') === 'slope' ? 7 : 1.5) * g;
  return x1 >= x0 ? { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad } : null;
};
const riseLook = (f) => ({ face: f.face || 'cliff', mat: f.mat || 'cliff', h: ([5, 10, 15, 20, 30, 50].includes(f.rise) ? f.rise : 20) / 5 });
// (11 Dec 2026, Glinn: "more options for grid visuals") the grid's lines in one of eight looks, in map units under the
// layer's transform. r: the part of the map to cover; o: { look, color, alpha, width (pixels of the table), px (one such
// pixel in map units), dev (device pixels per map unit) }. A hex grid has no "every 5th": its lines are plain
const GRID_WOB = (k, t) => Math.sin(t * 0.9 + k * 1.7) * 0.6 + Math.sin(t * 2.3 + k * 4.1) * 0.35 + Math.sin(t * 5.1 + k) * 0.15;
function drawGridLook(ctx, g, r, o) {
  const hex = Geom.isHex(g); const s = g.size; const L = o.look; const w = o.width * o.px; const a = o.alpha;
  const lim = (x) => Math.min(1, x);
  // the lines' ends and the corners, in the grid's own axes (u along, v across), whole squares so dashes fall alike
  let u0 = 0; let u1 = 0; let v0 = 0; let v1 = 0;
  if (!hex) {
    const cs = [Geom.toLocal(g, r.x, r.y), Geom.toLocal(g, r.x + r.w, r.y), Geom.toLocal(g, r.x, r.y + r.h), Geom.toLocal(g, r.x + r.w, r.y + r.h)];
    u0 = Math.floor(Math.min(...cs.map((q) => q.u)) / s) * s; u1 = Math.ceil(Math.max(...cs.map((q) => q.u)) / s) * s;
    v0 = Math.floor(Math.min(...cs.map((q) => q.v)) / s) * s; v1 = Math.ceil(Math.max(...cs.map((q) => q.v)) / s) * s;
  }
  const P = (u, v) => Geom.fromLocal(g, u, v);
  // every line as one path (only = 5: every fifth)
  const lines = (only) => {
    ctx.beginPath();
    if (!hex) {
      for (let i = Math.round(u0 / s); i <= Math.round(u1 / s); i++) { if (only && ((i % only) + only) % only) continue; const p = P(i * s, v0); const q = P(i * s, v1); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); }
      for (let j = Math.round(v0 / s); j <= Math.round(v1 / s); j++) { if (only && ((j % only) + only) % only) continue; const p = P(u0, j * s); const q = P(u1, j * s); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); }
    } else Geom.eachCell(g, r.x, r.y, r.x + r.w, r.y + r.h, (cell) => { const p = cell.poly; ctx.moveTo(p[0], p[1]); ctx.lineTo(p[2], p[3]); ctx.lineTo(p[4], p[5]); ctx.lineTo(p[6], p[7]); }); // (three edges per hex, so every shared edge is drawn once)
  };
  const stroke = (width, color, alpha) => { ctx.lineWidth = width; ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.stroke(); };
  const corners = (each) => {
    if (!hex) { for (let i = Math.round(u0 / s); i <= Math.round(u1 / s); i++) for (let j = Math.round(v0 / s); j <= Math.round(v1 / s); j++) each(i * s, j * s); return; }
    Geom.eachCell(g, r.x, r.y, r.x + r.w, r.y + r.h, (cell) => { const p = cell.poly; for (let q = 0; q < 8; q += 2) each(null, null, p[q], p[q + 1]); });
  };
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (L === 'dots' || L === 'crosses') {
    const rr = L === 'dots' ? Math.max(1.6 * o.px * o.width, s * 0.05) : s * 0.14;
    ctx.beginPath();
    corners((u, v, X, Y) => {
      if (L === 'dots') { const p = u == null ? { x: X, y: Y } : P(u, v); ctx.moveTo(p.x + rr, p.y); ctx.arc(p.x, p.y, rr, 0, Math.PI * 2); return; }
      if (u == null) { ctx.moveTo(X - rr, Y); ctx.lineTo(X + rr, Y); ctx.moveTo(X, Y - rr); ctx.lineTo(X, Y + rr); return; }
      const a1 = P(u - rr, v); const a2 = P(u + rr, v); const b1 = P(u, v - rr); const b2 = P(u, v + rr);
      ctx.moveTo(a1.x, a1.y); ctx.lineTo(a2.x, a2.y); ctx.moveTo(b1.x, b1.y); ctx.lineTo(b2.x, b2.y);
    });
    if (L === 'dots') { ctx.fillStyle = o.color; ctx.globalAlpha = lim(a * 2.2); ctx.fill(); } else stroke(w * 1.3, o.color, lim(a * 2.2));
  } else if (L === 'ink' && !hex) {
    // drawn by hand: each line a little uneven in where it runs and how thick it is
    ctx.strokeStyle = o.color; ctx.globalAlpha = lim(a * 1.7);
    const run = (k, a0, a1, at) => {
      ctx.beginPath(); const n = Math.max(2, Math.ceil(((a1 - a0) / s) * 6));
      for (let q = 0; q <= n; q++) { const t = a0 + (q / n) * (a1 - a0); const p = at(t, GRID_WOB(k, t / s) * s * 0.05); if (q) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
      ctx.lineWidth = w * (1.1 + 0.5 * Math.sin(k * 2.7)); ctx.stroke();
    };
    for (let i = Math.round(u0 / s); i <= Math.round(u1 / s); i++) run(i, v0, v1, (t, d) => P(i * s + d, t));
    for (let j = Math.round(v0 / s); j <= Math.round(v1 / s); j++) run(j + 50, u0, u1, (t, d) => P(t, j * s + d));
  } else {
    lines();
    if (L === 'shadow') { stroke(w * 3, '#000000', lim(a * 1.5)); stroke(w, o.color, lim(a * 1.8)); }
    else if (L === 'dashes') { ctx.setLineDash([s * 0.22, s * 0.28]); ctx.lineDashOffset = s * 0.11; stroke(w * 1.2, o.color, lim(a * 1.5)); ctx.setLineDash([]); }
    else if (L === 'neon') { ctx.shadowColor = o.color; ctx.shadowBlur = Math.min(40, s * 0.35 * o.dev); stroke(w * 1.6, o.color, lim(a * 1.8)); ctx.shadowBlur = 0; stroke(w * 0.7, '#ffffff', lim(a * 1.4)); }
    else stroke(w, o.color, a); // (Lines, and Hand drawn on hexes)
    if (L === 'bold5' && !hex) { lines(5); stroke(w * 2.6, o.color, lim(a * 1.7)); }
  }
  ctx.restore();
}
// one stroke of the grid painted on or off, on the mask (white: the grid shows). k: device pixels per map unit
function gridOp(m, op, k, cell) {
  m.globalCompositeOperation = op.mode === 'paint' ? 'source-over' : 'destination-out';
  const soft = op.soft || 0; const reach = op.shape === 'brush' ? op.r || cell : cell;
  m.filter = soft > 0 ? `blur(${Math.max(0.5, soft * reach * 0.5 * k)}px)` : 'none';
  m.fillStyle = '#fff'; m.strokeStyle = '#fff'; m.lineCap = 'round'; m.lineJoin = 'round';
  if (op.shape === 'brush') {
    const q = op.pts || []; if (q.length < 2) { m.filter = 'none'; return; }
    // (a soft brush paints a little narrower, so its edge fades where the ring shows it)
    const rr = op.r * (1 - soft * 0.35);
    if (q.length === 2) { m.beginPath(); m.arc(q[0], q[1], rr, 0, Math.PI * 2); m.fill(); } else {
      m.beginPath(); m.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) m.lineTo(q[i], q[i + 1]);
      m.lineWidth = 2 * rr; m.stroke();
    }
  } else {
    m.beginPath();
    for (const ring of op.rings || []) { if (ring.length < 6) continue; m.moveTo(ring[0], ring[1]); for (let i = 2; i < ring.length; i += 2) m.lineTo(ring[i], ring[i + 1]); m.closePath(); }
    m.fill();
  }
  m.filter = 'none'; m.globalCompositeOperation = 'source-over';
}
const LIVE_FX = { water: 'water', ember: 'lava', shimmer: 'shimmer', pulse: 'pulse', ripple: 'ripple', wet: 'wet', drop: 'drop', rise: 'rise', gsmoke: 'gsmoke', wisps: 'wisps', firelight: 'firelight', flicker: 'flicker', void: 'void' }; // (15 Dec 2026: Glow smoke, Wisps, Firelight, Neon flicker, Live wires, Void tendrils) // (7 Dec 2026: Wet floor; 9 Dec 2026: Drop; 10 Dec 2026: Rise)
// (7 Dec 2026, a wet street at night) what of a Wet floor's settings (map.live.wet) its mirror of the lights needs: geo,
// the options Neon.wet takes for the streak's length, width, way and bars (none at their defaults: drawn as before);
// gl, whether its own small program draws it (Grain, a Damp film or a Glow other than 100 %)
function wetLookOf(Wf) {
  const n = (k, d, a, b) => { const v = Number(Wf[k]); return Wf[k] != null && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
  const L = { glow: n('glow', 1, 0, 2), grain: n('grain', 0, 0, 1), film: n('film', 0, 0, 1), ripple: n('ripple', 0, 0, 1), drop: n('drop', 0.3, 0.15, 0.9), dropStr: n('dropStr', 1, 0, 2), drip: n('drip', 0, 0, 1), bands: n('bands', 0.6, 0, 1), mwob: n('mwob', 0, 0, 1), geo: {} }; // (8 Dec 2026: mwob, Wobble: the mirror's own wave and rings)
  const len = n('len', 1, 0.5, 3); const wid = n('width', 1, 0.5, 2.5); const brk = n('broken', 0, 0, 1); const dir = Wf.streaks === 'both' || Wf.streaks === 'round' ? Wf.streaks : 'down';
  if (len !== 1) L.geo.len = len;
  if (wid !== 1) L.geo.wid = wid;
  if (brk > 0) L.geo.broken = brk;
  if (dir !== 'down') L.geo.dir = dir;
  L.gl = L.grain > 0 || L.film > 0 || L.glow !== 1;
  return L;
}
const FLY_AREAS = new Set(['batflight', 'birdflight']); // (Beta 3.66) painted areas drawn on the fly layer
// (24 Dec 2026) what the players must see also where the TV draws no effects (0 % and Potato PC; before, all but water, grass
// and darkness was gone there): as a still tint, or as itself where its picture stands still anyway
const TV_FLAT = new Set(['lava', 'burning', 'acid', 'swamp', 'bubbling', 'current', 'rapids', 'surf', 'oil', 'blood', 'mist', 'void', 'ember', 'gsmoke', 'drop', 'torch', 'campfire', 'candle', 'barrel', 'fire', 'smoke', 'vent', 'arcs', 'wire', 'whirl', 'geyser', 'falls']);
const TV_REAL = new Set(['web', 'ice']);
const CLIFFS = new Set(['drop', 'rise']);
const LIVE_ONLY = new Set(['ember', 'shimmer', 'pulse', 'ripple', 'wet', 'drop', 'rise', 'gsmoke', 'wisps', 'firelight', 'flicker', 'void']); // (these light up the map picture itself: without the engine there is nothing to draw; 7 Dec 2026: nor for a wet floor)
function layerCanvas(cls, maxW) {
  const el = document.createElement('canvas');
  el.className = `sv-canvas ${cls}`;
  return { el, ctx: el.getContext('2d'), maxW, baseW: maxW, res: 1, empty: true };
}
function sizeCanvas(c, W, H) {
  c.res = Math.min(1, c.maxW / W);
  const w = Math.max(1, Math.round(W * c.res));
  const h = Math.max(1, Math.round(H * c.res));
  if (c.el.width !== w || c.el.height !== h) { c.el.width = w; c.el.height = h; c.empty = true; }
  c.el.style.width = `${W}px`;
  c.el.style.height = `${H}px`;
  layerSeen(c);
}
// (Beta 3.63) a layer with nothing on it is taken out of the picture, so the screen has one layer less to put together
// (the fly and the critters layer are empty on most maps)
// (24 Dec 2026) any layer, by itself: while it is empty it is out of the picture (sizeCanvas, startCanvas, clearCanvas)
// where two, three or four tokens lie in a square they share: their middles, in parts of the square
const SHARE = { 2: [[-0.25, 0], [0.25, 0]], 3: [[-0.25, -0.25], [0.25, -0.25], [0, 0.25]], 4: [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] };
// (26 Dec 2026) on hexes closer together and a touch smaller, so that the pictures stay in the hex: towards its corners, which
// lie at other places in rows than in columns. The third number: how big, as a share of the whole token
const HEX_SHARE = {
  rows: { 2: [[-0.22, 0], [0.22, 0]], 3: [[-0.217, -0.125], [0.217, -0.125], [0, 0.25]], 4: [[0, -0.29], [-0.25, 0], [0.25, 0], [0, 0.29]] },
  cols: { 2: [[-0.25, 0], [0.25, 0]], 3: [[-0.25, 0], [0.125, -0.217], [0.125, 0.217]], 4: [[0, -0.25], [-0.29, 0], [0.29, 0], [0, 0.25]] },
};
const hexShares = new Map(); // (the same places are the same lists: shareChange tells by that whether one has changed)
function hexShare(g, n, l) {
  if (n < 2 || n > 4) return null;
  const up = Geom.hexUpright(g); const k = n === 4 ? 0.4 : 0.45; let P = HEX_SHARE[up.type === 'hex-flat' ? 'cols' : 'rows'][n]; let turn = up.angle || 0;
  // three or four Large ones: each in one of the three hexes, a fourth in the middle
  if (n > 2 && (l.size || 1) === 2) {
    const w = Geom.tokenSpan(g, 2) * g.size; const c = Geom.snap(g, l.x, l.y, 2); turn = 0;
    P = Geom.hexesOf(g, l.x, l.y, 2).map((h) => { const m = Geom.hexCenter(g, h.q, h.r); return [(m.x - c.x) / w, (m.y - c.y) / w]; });
    if (n === 4) P.push([0, 0]);
  }
  const a = turn * Geom.D2R; const out = P.map(([x, y]) => [round3(x * Math.cos(a) - y * Math.sin(a)), round3(x * Math.sin(a) + y * Math.cos(a)), k]);
  const key = JSON.stringify(out); if (!hexShares.has(key)) hexShares.set(key, out); return hexShares.get(key);
}
function showLayer(c, on) { c.shown = on; layerSeen(c); }
function layerSeen(c) { const on = c.shown !== false && !c.empty; if (c.seen === on) return; c.seen = on; c.el.style.display = on ? '' : 'none'; }
// (audit 25 Dec 2026) every video in el lets go of its file at once, not when the browser tidies up
function freeClips(el) { for (const v of el.querySelectorAll('video')) { v.pause(); v.removeAttribute('src'); v.load(); } }
// (audit 25 Dec 2026) a short sum of a shape's points, for a signature: another shape with as many points is another sum
function ptsSum(p) { let h = p.length; for (let i = 0; i < p.length; i++) h = (Math.imul(h, 31) + Math.round(p[i] * 100)) | 0; return `${p.length}:${h}`; }
function seeEl(el, on) { const d = on ? '' : 'none'; if (el.style.display !== d) el.style.display = d; }
// Speed 9 (WI7): a map picture taken off the map. A video gives its player and its decoded pictures back at once
// (it was only taken out of the page, and kept them until the browser tidied up).
// Retain only image resources, never a scene, its events, fog, videos or canvases.
const recentMaps = new Map();
let mapBudget = 0;
SceneView.mapBudget = (mode, gb) => {
  mapBudget = mode === 'minimal' ? 0 : Math.min(mode === 'extended' ? 256 : 96, (gb || 4) * 12) * 1048576;
  trimMaps();
};
function trimMaps() {
  let bytes = 0;
  for (const x of recentMaps.values()) bytes += x.bytes;
  while (bytes > mapBudget || recentMaps.size > 4) {
    const [key, x] = recentMaps.entries().next().value;
    freeImg(x.image);
    bytes -= x.bytes;
    recentMaps.delete(key);
  }
}
function freeBg(n, retain = false) {
  if (!n || !n.el) return;
  if (n.kind === 'video') { try { n.el.pause(); n.el.removeAttribute('src'); n.el.load(); } catch {} }
  else {
    const bytes = n.nw * n.nh * 4;
    if (retain && mapBudget && n.kind === 'image' && bytes > 0 && bytes <= mapBudget && !recentMaps.has(n.url)) {
      recentMaps.set(n.url, { image: n.el.cloneNode(false), bytes });
      trimMaps();
    }
    freeImg(n.el);
  }
  n.el.remove();
}
// WC1: a picture taken out also lets go of its file (a removed <img> that still has its src can keep its dots)
function freeImg(el) {
  if (!el) return;
  // (4.0: its file first, then out. The other way round the browser keeps the removed picture for good, and with it the
  // closed view and its canvases)
  if (el.tagName === 'IMG' && el.getAttribute('src')) el.removeAttribute('src');
  el.remove();
}
function clearCanvas(c) {
  if (c.empty) return;
  c.ctx.setTransform(1, 0, 0, 1, 0, 0);
  c.ctx.clearRect(0, 0, c.el.width, c.el.height);
  c.empty = true; layerSeen(c);
}
function startCanvas(c) {
  const ctx = c.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, c.el.width, c.el.height);
  c.empty = false; layerSeen(c);
  return ctx;
}
// 4.10: how far a token picture's visible part reaches from its middle, as a share of half its width (0..1): a picture
// with an empty or glowing margin reaches less than 1. Measured once per picture (on a small copy).
const ART = new Map();
// (8 Dec 2026) a token's outline for cutting the wet floor's mirror under it: the picture's alpha, a little wider and soft
// at its rim (the old rounded square's three rings, 100 %, 107 %, 114 %), small and made once a picture. null when its
// pixels cannot be used (a canvas they would taint must not reach the graphics card)
const CUTS = new Map();
function tokenCut(img) {
  const key = img.currentSrc || img.src; if (CUTS.has(key)) return CUTS.get(key);
  let out = null;
  try {
    const f = Math.min(1, 128 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * f)); const h = Math.max(1, Math.round(img.naturalHeight * f)); const pad = Math.ceil(Math.max(w, h) * 0.1);
    const c = document.createElement('canvas'); c.width = w + 2 * pad; c.height = h + 2 * pad;
    const g = c.getContext('2d', { willReadFrequently: true }); g.filter = `blur(${Math.max(0.5, pad / 4).toFixed(1)}px)`;
    for (const [k, a] of [[1.14, 0.4], [1.07, 0.6], [1, 1]]) { g.globalAlpha = a; g.drawImage(img, pad + (w * (1 - k)) / 2, pad + (h * (1 - k)) / 2, w * k, h * k); }
    g.filter = 'none'; g.globalAlpha = 1; g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    g.getImageData(0, 0, 1, 1); // (throws when the picture would taint it)
    out = { c, px: pad / w, py: pad / h };
  } catch { out = null; }
  CUTS.set(key, out); if (CUTS.size > 120) CUTS.delete(CUTS.keys().next().value);
  return out;
}
// (8 Dec 2026) a picture's outline cut from the wet floor's mirror as a token's (ctx in map units, 'destination-out'
// set): its box w × h at x, y turned rot (radians), a how much; a picture that cannot be used: a soft rounded box
function picCut(ctx, im, x, y, rot, w, h, a) {
  const cut = tokenCut(im);
  ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot);
  if (cut) { ctx.globalAlpha = a; ctx.drawImage(cut.c, -w / 2 - cut.px * w, -h / 2 - cut.py * h, w * (1 + 2 * cut.px), h * (1 + 2 * cut.py)); }
  else for (const [k, b] of [[1.14, 0.4], [1.07, 0.6], [1, 1]]) { ctx.globalAlpha = a * b; ctx.beginPath(); ctx.roundRect((-w * k) / 2, (-h * k) / 2, w * k, h * k, Math.min(w, h) * k * 0.3); ctx.fill(); }
  ctx.restore();
}
function artReach(img) {
  const key = img.currentSrc || img.src;
  if (ART.has(key)) return ART.get(key);
  let f = 1;
  try {
    const N = 48; const w = img.naturalWidth; const hh = img.naturalHeight;
    if (w && hh) {
      const c = document.createElement('canvas'); c.width = N; c.height = N;
      const g = c.getContext('2d', { willReadFrequently: true });
      const k = N / Math.max(w, hh);
      g.drawImage(img, (N - w * k) / 2, (N - hh * k) / 2, w * k, hh * k);
      const d = g.getImageData(0, 0, N, N).data;
      let m = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (d[(y * N + x) * 4 + 3] > 150) m = Math.max(m, Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2));
      if (m > 0.1) f = Math.min(1, m);
    }
  } catch { f = 1; }
  ART.set(key, f);
  return f;
}
function makeMedia(kind, url, playing) {
  const m = kind === 'video' ? document.createElement('video') : document.createElement('img');
  if (kind === 'video') {
    m.loop = true;
    m.muted = true;
    m.playsInline = true;
    m.preload = 'auto';
    m.disablePictureInPicture = true;
    m.src = url;
    if (playing) { m.autoplay = true; m.play().catch(() => {}); }
  } else {
    m.decoding = 'async';
    m.draggable = false;
    m.src = url;
  }
  return m;
}
