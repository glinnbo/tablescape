// Travel maps (16 Dec 2026, Glinn): the ground slides under a still table. A boat or a cart and whoever stands on it stay
// where they are on the TV; the map picture, its effects and the things that stay on the ground slide past and fall
// behind. The same code in main (mapstate.js) and in both windows (scene-view.js), so the GM screen and the TV agree.
//
// map.travel: { dir: 'e' | 'w' | 'n' | 's' (the way the party goes), sq (squares a round), go, on (it has moved once),
//   p0, v0, u: [x, y] (squares, squares a second), t0 (wall-clock ms), slide: { a, b, t0 } | null, base: [x, y] }
// pos(tr, now): how far the party has come, in squares; the ground lies shifted by minus that. One fixed point (p0 at
// t0), the speed it had then (v0) and the speed it wants (u): the speed eases to u over a little under a second; the
// place is the sum of the speed (never a rate times the time). A round of a fight slides it from a to b in SLIDE_S.
// Things on the ground (not riding) hold `at`: where the party was when they were last set down (no `at`: base). On
// the table they lie at their place minus (pos - at), in map inches; a Halt or a round bakes them (bake) at the rest.
// (17 Dec 2026) Scenery (assets on the ground, effects on the ground) lies in the table's frame as of base: on the table
// at its place minus (pos - base), the copy of the strip nearest the table's middle (near); a Halt sets it down there,
// so at rest every tool on the GM screen reads it where it shows. What the picture itself carries (the engine's painted
// effects: Water, glows ...; Sway, Turning parts, roofs) lies in the picture's frame and repeats with it.
'use strict';
(function (root) {
  const TAU = 0.45; // (s: the speed eases in and out over about three times this)
  const SLIDE_S = 1.2; // (s: one round of a fight slides the ground this long)
  const ROUND_S = 6; // (s: a round, for the speed a round while it simply goes)
  const FAR_SQ = 600; // (3000 ft: a thing left this far behind goes from the table)
  const DIRS = { e: [1, 0], w: [-1, 0], n: [0, -1], s: [0, 1] };
  const Z = [0, 0];
  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const v2 = (a) => (Array.isArray(a) && a.length === 2 ? [num(a[0]), num(a[1])] : [0, 0]);
  const smooth = (k) => k * k * (3 - 2 * k);
  function clean(tr) {
    if (!tr || typeof tr !== 'object') return null;
    const s = tr.slide && typeof tr.slide === 'object' ? { a: v2(tr.slide.a), b: v2(tr.slide.b), t0: num(tr.slide.t0) } : null;
    return {
      dir: DIRS[tr.dir] ? tr.dir : 'e', sq: Math.min(120, Math.max(0, num(tr.sq, 6))), go: !!tr.go, on: !!tr.on, fight: !!tr.fight, wide: !!tr.wide, // (fight: the rounds of this fight move the ground; wide: the picture repeats across the way too, off by default, Glinn 17 Dec 2026)
      patches: Array.isArray(tr.patches) ? tr.patches.slice(-12) : [],
      p0: v2(tr.p0), v0: v2(tr.v0), u: v2(tr.u), t0: num(tr.t0), slide: s, base: v2(tr.base), geo: geo(tr.geo),
    };
  }
  // the picture's length each way (map inches; 0: it does not repeat that way) and the table's middle (map inches), as the
  // GM screen saw them: main sets the scenery down with them at a Halt
  function geo(g) {
    if (!g || typeof g !== 'object') return null;
    const L = v2(g.L).map((x) => (x > 0.5 ? x : 0));
    return L[0] || L[1] ? { L, c: v2(g.c) } : null;
  }
  // x moved by whole lengths L to lie nearest c
  const near = (x, c, L) => (L > 0 ? x - Math.round((x - c) / L) * L : x);
  // the picture's own painted effects: the engine draws them into the map picture (living.js), or they move the picture
  const BOX = new Set(['water', 'ember', 'shimmer', 'pulse', 'ripple', 'wet', 'drop', 'rise', 'gsmoke', 'wisps', 'firelight', 'flicker', 'void', 'sway', 'turn', 'roof']);
  const inBox = (f) => !!f && (!!f.os || (f.kind === 'region' && BOX.has(f.preset)));
  // an effect that is scenery: not on a token, not the party's marker or a player's eye, not the picture's own
  const fxGround = (f) => !!f && !f.attachTo && !f.eye && f.preset !== 'party' && !inBox(f);
  // where an effect is, for which copy it lies on: its place, else the middle of what is painted
  function refOf(f) {
    if (Number.isFinite(f.x) && Number.isFinite(f.y)) return [f.x, f.y];
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const st of f.strokes || []) { if (st.cut || !st.pts) continue; for (let i = 0; i + 1 < st.pts.length; i += 2) { x0 = Math.min(x0, st.pts[i]); x1 = Math.max(x1, st.pts[i]); y0 = Math.min(y0, st.pts[i + 1]); y1 = Math.max(y1, st.pts[i + 1]); } }
    return x1 >= x0 ? [(x0 + x1) / 2, (y0 + y1) / 2] : null;
  }
  // an effect moved by dx, dy (a new object; its place, what is painted, a sign's corners)
  function shiftFx(f, dx, dy, r = (v) => v) {
    const o = { ...f };
    const flat = (a) => a.map((v, i) => r(v + (i % 2 ? dy : dx)));
    if (Number.isFinite(f.x)) o.x = r(f.x + dx);
    if (Number.isFinite(f.y)) o.y = r(f.y + dy);
    if (Array.isArray(f.strokes)) o.strokes = f.strokes.map((st) => { const n = { ...st }; if (Array.isArray(st.pts)) n.pts = flat(st.pts); if (Array.isArray(st.line)) n.line = flat(st.line); return n; });
    if (f.sign && Array.isArray(f.sign.q)) o.sign = { ...f.sign, q: flat(f.sign.q) };
    return o;
  }
  function pos(tr, now = Date.now()) {
    if (!tr) return Z;
    if (tr.slide) {
      const k = Math.min(1, Math.max(0, (now - tr.slide.t0) / 1000 / SLIDE_S)); const s = smooth(k);
      return [tr.slide.a[0] + (tr.slide.b[0] - tr.slide.a[0]) * s, tr.slide.a[1] + (tr.slide.b[1] - tr.slide.a[1]) * s];
    }
    const dt = Math.max(0, (now - tr.t0) / 1000); const e = 1 - Math.exp(-dt / TAU);
    return [0, 1].map((i) => tr.p0[i] + tr.u[i] * dt + (tr.v0[i] - tr.u[i]) * TAU * e);
  }
  function vel(tr, now = Date.now()) {
    if (!tr || tr.slide) return Z;
    const dt = Math.max(0, (now - tr.t0) / 1000); const e = Math.exp(-dt / TAU);
    return [0, 1].map((i) => tr.u[i] + (tr.v0[i] - tr.u[i]) * e);
  }
  // where it comes to rest (squares); null while it goes
  function rest(tr) {
    if (!tr) return Z;
    if (tr.slide) return tr.slide.b;
    if (tr.u[0] || tr.u[1]) return null;
    return [tr.p0[0] + tr.v0[0] * TAU, tr.p0[1] + tr.v0[1] * TAU];
  }
  // is the ground still sliding? (a little longer than the ease, so the last frame lands at the rest)
  function moving(tr, now = Date.now()) {
    if (!tr) return false;
    if (tr.slide) return now - tr.slide.t0 < SLIDE_S * 1000 + 50;
    if (tr.u[0] || tr.u[1]) return true;
    return (tr.v0[0] || tr.v0[1]) ? now - tr.t0 < TAU * 7000 : false;
  }
  // Go, Halt, another way or speed: a new fixed point where it is now, at the speed it has now
  function set(tr, patch, now = Date.now()) {
    const t = clean({ dir: 'e', sq: 6, ...(tr || {}), ...patch });
    const p = tr && tr.slide && rest(tr) ? rest(tr) : pos(tr, now); const v = tr && tr.slide ? Z : vel(tr, now); // (audit TRAVEL-26: a round's slide is not cut short)
    if (tr?.on && tr.sq > 0 && tr.sq !== t.sq) {
      // Preserve the visible strip with the rate at which it was first drawn.
      // (one a square at most: a speed dragged, or changed at a halt, would fill the twelve at once)
      const q = t.patches[t.patches.length - 1];
      if (!q || Math.hypot(p[0] - q.x, p[1] - q.y) >= 1) t.patches.push({ x: p[0], y: p[1], sq: tr.sq });
      if (t.patches.length > 12) t.patches.shift();
    }
    const d = DIRS[t.dir]; const sp = t.sq / ROUND_S;
    Object.assign(t, { p0: p, v0: v, t0: now, slide: null, u: t.go ? [d[0] * sp, d[1] * sp] : [0, 0] });
    if (t.go) t.on = true;
    return t;
  }
  // a round of a fight (n: +1 or -1): the ground slides the speed's distance, from where the last slide was going
  // (by: that far instead, in squares: on hexes, across the rows, only two rows at a time bring every token onto a hex again)
  function slide(tr, n, now = Date.now(), by = null) {
    const t = clean(tr); if (!t) return null;
    const from = rest(t) || pos(t, now); const d = DIRS[t.dir];
    const k = (by || t.sq) * n; const b = [from[0] + d[0] * k, from[1] + d[1] * k];
    Object.assign(t, { go: false, on: true, p0: b, v0: [0, 0], u: [0, 0], t0: now, slide: { a: pos(t, now), b, t0: now } });
    return t;
  }
  // does it go with the map? An asset when it is set to; a token by its right-click choice, else when it stands on one
  function rides(l) {
    if (!l) return false;
    if (l.role === 'asset') return !!l.goes;
    if (l.role !== 'token') return false;
    return l.goes === true || (l.goes !== false && !!l.ride);
  }
  const atOf = (l, tr) => (Array.isArray(l.at) ? l.at : tr.base);
  // how far a thing on the ground lies from where it was set down, in squares (it lies at its place minus this)
  function off(l, tr, now = Date.now()) {
    if (!tr || rides(l)) return Z;
    const p = pos(tr, now); const a = atOf(l, tr);
    return [p[0] - a[0], p[1] - a[1]];
  }
  const active = (tr) => !!(tr && tr.on);
  // (audit P2) a token's place on the table now, against where it is kept, in squares: a rider moves with its boat's own
  // speed, a token on the ground falls behind. main reads a token's place through this while the map travels
  function tokOff(l, tr, layers, now = Date.now()) {
    if (!tr || !l) return Z;
    if (rides(l)) {
      const a = l.role === 'asset' ? l : typeof l.ride === 'string' && layers ? layers.find((x) => x.id === l.ride) : null;
      return a && a.own > 0 ? ownOff(a, tr, pos(tr, now)) : Z;
    }
    const o = off(l, tr, now); return [-o[0], -o[1]];
  }
  // (17 Dec 2026, Glinn) a travel asset's own speed over the ground (squares a round, l.own): it moves on the table by
  // how far the party came since oref (where its place was set) times (own / the map's speed - 1). A ratio of two
  // speeds times a distance: no rate times the time; main sets it down afresh whenever the map's speed changes
  function ownOff(l, tr, p) {
    if (!l || !(l.own > 0) || !tr || !(tr.sq > 0)) return Z;
    const q = p || pos(tr); const r = Array.isArray(l.oref) ? l.oref : (tr.base || Z); const k = l.own / tr.sq - 1;
    return [(q[0] - r[0]) * k, (q[1] - r[1]) * k];
  }
  // how a travel asset moves (l.tmo): on the water, or on land (dust behind it instead of a wake)
  // (17 Dec 2026, Glinn's test: more motions; on the water, on land, in the air)
  const MOTIONS = ['drift', 'row', 'rapids', 'sail', 'swim', 'walk', 'trot', 'gallop', 'lumber', 'skitter', 'wingbeat', 'hover', 'sway'];
  const MOTION_LABEL = { drift: 'Drift', row: 'Row', rapids: 'Rapids', sail: 'Sail', swim: 'Swim', walk: 'Walk', trot: 'Trot', gallop: 'Gallop', lumber: 'Lumber', skitter: 'Skitter', wingbeat: 'Wingbeat', hover: 'Hover', sway: 'Sway' }; // (audit TRAVEL-30: the names beside the list)
  const LAND = new Set(['walk', 'trot', 'gallop', 'lumber', 'skitter']);
  const AIR = new Set(['wingbeat', 'hover', 'sway']); // (a shadow below, a trail of sparkles, embers or mist instead of a wake)
  const TRAILS = ['sparkles', 'embers', 'mist'];
  // (18 Dec 2026, Glinn) Flying high: the map seen from far above (sky-gl.js). map.sky: { on, h (how high, 0 to 1),
  // cover (how much cloud, 0 to 1), ground: 'map' (the map's own picture) | 'gen' (a land the app draws), land: 0 coast |
  // 1 islands | 2 mountains | 3 inland | 4 open sea, biome: 0 green | 1 desert | 2 snow | 3 jungle | 4 volcanic, seed (which
  // land), haze, shadow (the far shadow of what flies), wisps (a thin cloud over the deck), storm (dark clouds) }
  const SKY = { on: false, h: 0.75, cover: 0.4, ground: 'map', land: 0, biome: 0, seed: 1, haze: true, shadow: true, wisps: false, storm: false };
  const SKY_LANDS = [[4, 'Sea'], [1, 'Islands'], [0, 'Coast'], [3, 'Inland'], [2, 'Mountains']]; // (from wet to dry; the numbers are what a map keeps)
  const SKY_BIOMES = [[0, 'Green'], [1, 'Desert'], [2, 'Snow'], [3, 'Jungle'], [4, 'Volcanic']];
  function sky(s) {
    if (!s || typeof s !== 'object') return null;
    const c01 = (v, d) => Math.round(Math.min(1, Math.max(0, num(v, d))) * 1000) / 1000;
    return { on: !!s.on, h: c01(s.h, SKY.h), cover: c01(s.cover, SKY.cover), ground: s.ground === 'gen' ? 'gen' : 'map', land: [0, 1, 2, 3, 4].includes(Number(s.land)) ? Number(s.land) : 0, biome: [0, 1, 2, 3, 4].includes(Number(s.biome)) ? Number(s.biome) : 0,
      seed: Math.abs(Math.round(num(s.seed, 1))) % 100000, haze: s.haze !== false, shadow: s.shadow !== false, wisps: !!s.wisps, storm: !!s.storm };
  }
  // (18 Dec 2026, Glinn's mock-up, "perfect the way it is") a travel asset's magic glow: its colour (one of five), its
  // Strength, Reach and Pulse, what ripples (rings that leave the hull, a shimmer that bends what lies below), motes, the
  // light on the hull's edge. None: null
  const GLOW_COLOURS = ['#62b8ff', '#b57aff', '#5fe8a4', '#ffc65c', '#ff6d42'];
  const GLOW_RIPPLES = ['none', 'rings', 'shimmer', 'both'];
  const GLOW = { c: 0, s: 1, r: 1, p: 1, k: 'rings', m: true, rim: true };
  function glow(g) {
    if (!g || typeof g !== 'object') return null;
    const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.round(Math.min(hi, Math.max(lo, x)) * 100) / 100 : d; };
    return { c: Math.min(GLOW_COLOURS.length - 1, Math.max(0, Math.round(Number(g.c)) || 0)), s: n(g.s, 0, 2, 1), r: n(g.r, 0.3, 2, 1), p: n(g.p, 0, 2, 1), k: GLOW_RIPPLES.includes(g.k) ? g.k : 'rings', m: g.m !== false, rim: g.rim !== false };
  }
  // (18 Dec 2026, Glinn's mock-up, its third tab) terrain that spawns in: assets from the library, scattered over the
  // ground. Each cell of the ground decides for itself from its own number (is there a thing, which one, where in the
  // cell, how big, how turned), so the TV and the GM screen agree without talking and a place looks the same when the
  // party comes back to it. A painted area says where they may appear: cells of the map picture's box, a bit each
  // (mask: { w, h, d: the bits, base64 }); it repeats as the picture does.
  // (18 Dec 2026, Glinn: "5 trees of this kind per minute") how many of each: a number a minute (per), the count that
  // comes past at the Travel card's Speed. A living asset in the list (tree: its kind and the layer its size starts at)
  // sways in the wind, drawn as the map's living trees are; at most SPAWN_LIVE of them on the table.
  const SPAWN = { on: false, list: [], size: 1, mixed: true, turn: true, shadow: false, seed: 1, area: 'all', mask: null };
  const SPAWN_MAX = 24; const MASK_MAX = 256; const SPAWN_PER = 5; const SPAWN_PER_MAX = 300; const SPAWN_LIVE = 60;
  const b64 = {
    enc: (u8) => (typeof Buffer === 'function' ? Buffer.from(u8).toString('base64') : btoa(String.fromCharCode.apply(null, u8))),
    dec: (s) => { if (typeof Buffer === 'function') return new Uint8Array(Buffer.from(s, 'base64')); const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; },
  };
  const maskLen = (w, h) => Math.ceil((w * h) / 8);
  function spawnMask(m) {
    if (!m || typeof m !== 'object' || typeof m.d !== 'string') return null;
    const w = Math.round(Number(m.w)); const h = Math.round(Number(m.h));
    if (!(w >= 1 && h >= 1 && w <= MASK_MAX && h <= MASK_MAX)) return null;
    if (m.d.length > 4 * Math.ceil(maskLen(w, h) / 3) + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(m.d)) return null;
    return { w, h, d: m.d };
  }
  // Store a neutral global grade and independent per-kind trims. Neither participates in scatter.
  function grade(v = {}) {
    const n = (k, lo = -1, hi = 1, d = 0) => Number.isFinite(v?.[k]) ? Math.min(hi, Math.max(lo, v[k])) : d;
    return { opacity: n('opacity', 0.1, 1, 1), brightness: n('brightness'), contrast: n('contrast'), saturation: n('saturation'), hue: n('hue', -180, 180) };
  }
  function gradeOf(s, a) {
    const x = grade(s?.grade), y = grade(a?.grade);
    const add = (k) => Math.max(-1, Math.min(1, x[k] + y[k]));
    return { opacity: x.opacity * y.opacity, brightness: add('brightness'), contrast: add('contrast'), saturation: add('saturation'), hue: x.hue + y.hue };
  }
  function gradeFilter(t) {
    const f = [];
    if (t.hue) f.push('hue-rotate(' + t.hue + 'deg)');
    if (t.saturation) f.push('saturate(' + (1 + t.saturation) + ')');
    if (t.contrast) f.push('contrast(' + (1 + t.contrast) + ')');
    if (t.brightness < 0) f.push('brightness(' + (1 + t.brightness) + ')');
    if (t.brightness > 0) f.push('invert(1) brightness(' + (1 - t.brightness) + ') invert(1)');
    return f.join(' ') || 'none';
  }
  function spawn(s) {
    if (!s || typeof s !== 'object') return null;
    const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.round(Math.min(hi, Math.max(lo, x)) * 100) / 100 : d; };
    const list = (Array.isArray(s.list) ? s.list : []).filter((a) => a && typeof a === 'object' && typeof a.path === 'string' && a.path).slice(0, SPAWN_MAX)
      .map((a) => { // (w: squares across its picture's width; per: how many a minute; an older map has none: 5)
        const o = { ...a, grade: grade(a.grade), w: n(a.w, 0.25, 40, 3), per: Math.round(n(a.per, 0, SPAWN_PER_MAX, SPAWN_PER)) };
        if (a.tree && typeof a.tree === 'object' && typeof a.tree.v === 'string') o.tree = { v: a.tree.v, base: Math.max(0, Math.round(Number(a.tree.base)) || 0) }; else delete o.tree;
        return o;
      });
    return { on: !!s.on, every: n(s.every, 0, 1000, 0), list, grade: grade(s.grade), spread: n(s.spread, 0, 1, s.mixed === false ? 0 : 0.35), density: n(s.density, 0, 3, 1), size: n(s.size, 0.3, 2.5, 1), mixed: s.mixed !== false, turn: s.turn !== false, shadow: !!s.shadow,
      seed: Math.max(0, Math.round(Number(s.seed)) || 0) % 100000, area: s.area === 'paint' ? 'paint' : 'all', mask: spawnMask(s.mask) };
  }
  // the mask's bits, and back
  const maskBits = (m) => { const u = new Uint8Array(maskLen(m.w, m.h)); try { u.set(b64.dec(m.d).subarray(0, u.length)); } catch { /* a broken one: empty */ } return u; };
  const maskPack = (w, h, bits) => ({ w, h, d: b64.enc(bits) });
  // the cell's size (squares): about as big as the things are
  const spawnCell = (list) => { let s = 0; for (const a of list) s += a.w; return Math.round(Math.min(8, Math.max(1.5, list.length ? s / list.length : 3)) * 10) / 10; };
  const h3 = (a, b, c) => { let x = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; };
  const hs = (str) => { let x = 2166136261; for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return x | 0; };
  // how thick the land is scattered for "one a minute" (things a square of ground): a minute's way at the set speed
  // (squares; the map standing still: at the usual speed) times how far the table reaches across the way (squares)
  const spawnRate = (tr, across) => 1 / (((60 / ROUND_S) * (tr && tr.sq > 0 ? tr.sq : 6)) * Math.max(1, across));
  // the plan for a table: the cell's size (squares; halved while more is asked than fits), and for each of the list
  // how likely a cell holds one (q: asked in turn, so the kinds never share a cell) and the number its own chance comes
  // from (salt: from its name, so taking one away leaves the others where they are). rate: spawnRate; area: the
  // table's ground with its rim (squares²), for the cap on living ones
  function spawnPlan(s, rate, area) {
    const list = s.list; const d = list.map((a) => Math.max(0, a.per ?? SPAWN_PER) * rate * (s.density ?? 1));
    let live = 0; list.forEach((a, i) => { if (a.tree) live += d[i] * (area || 0); });
    const cap = live > SPAWN_LIVE ? SPAWN_LIVE / live : 1; if (cap < 1) list.forEach((a, i) => { if (a.tree) d[i] *= cap; });
    let D = 0; for (const x of d) D += x;
    let cs = spawnCell(list); while (D * cs * cs > 0.7 && cs > 0.4) cs /= 2;
    let left = 1; const q = d.map((x) => { const p = Math.min(left, x * cs * cs); const o = left > 1e-6 ? Math.min(1, p / left) : 0; left -= p; return o; });
    return { cs, q, salt: list.map((a) => hs(String(a.rel || a.path || ''))), cap };
  }
  // the thing in cell (ix, iy) of the ground, if any: which of the list (i), where (squares on the ground), how wide
  // (squares), how turned (rot; rr: the number it came from, 0 to 1), mirrored. A chance that grows only adds things
  function spawnAt(s, plan, ix, iy) {
    const n = s.list.length; const K = Math.imul(s.seed | 0, 1013); let i = -1;
    for (let j = 0; j < n && i < 0; j++) if (plan.q[j] > 0 && h3(ix, iy, K ^ plan.salt[j]) < plan.q[j]) i = j;
    if (i < 0) return null;
    const k = (K + i) * 16; const r = (j) => h3(ix, iy, k + j); const cs = plan.cs; const rr = r(6);
    return { i, ix, iy, x: (ix + 0.5 + (r(2) - 0.5) * 0.8) * cs, y: (iy + 0.5 + (r(3) - 0.5) * 0.8) * cs, size: s.list[i].w * s.size * (s.spread != null ? 1 + s.spread * (2 * r(5) - 6 / 7) : s.mixed ? 0.7 + 0.7 * r(5) : 1), rot: s.turn ? rr * TAU : 0, rr: s.turn ? rr : 0.5, flip: r(7) > 0.5, n: r(8) };
  }
  // may a thing appear at this place on the ground (map inches): inside the map's picture (box: where it lies on the
  // ground; rep: the ways it repeats; no picture: everywhere), and in the painted area if there is one
  function spawnIn(s, bits, box, rep, gx, gy) {
    if (!box) return true;
    let u = (gx - box.x) / box.w; let v = (gy - box.y) / box.h;
    if (rep[0]) u -= Math.floor(u); else if (u < 0 || u >= 1) return false;
    if (rep[1]) v -= Math.floor(v); else if (v < 0 || v >= 1) return false;
    if (s.area !== 'paint') return true;
    if (!s.mask || !bits) return false;
    const i = Math.min(s.mask.h - 1, Math.floor(v * s.mask.h)) * s.mask.w + Math.min(s.mask.w - 1, Math.floor(u * s.mask.w));
    return !!(bits[i >> 3] & (1 << (i & 7)));
  }
  const api = { grade, gradeOf, gradeFilter, TAU, SLIDE_S, ROUND_S, FAR_SQ, DIRS, clean, pos, vel, rest, moving, set, slide, rides, atOf, off, tokOff, active, geo, near, inBox, fxGround, refOf, shiftFx, ownOff, MOTIONS, MOTION_LABEL, LAND, AIR, TRAILS, SKY, SKY_LANDS, SKY_BIOMES, sky, GLOW, GLOW_COLOURS, GLOW_RIPPLES, glow, SPAWN, SPAWN_MAX, SPAWN_PER, SPAWN_PER_MAX, SPAWN_LIVE, MASK_MAX, spawn, spawnMask, maskBits, maskPack, spawnCell, spawnRate, spawnPlan, spawnAt, spawnIn };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Travel = api;
})(typeof window === 'object' ? window : globalThis);
