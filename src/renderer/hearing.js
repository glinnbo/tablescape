// Map sounds: what is heard where. Sounds placed on the map (map.fx, kind 'sound') and effects that carry a sound of
// their own (fx.snd): how loud each is for the heroes, one hero or the table's view, how walls and doors dull it.
// Shared by the main process (it tells the sound window) and the GM screen (ears, the area a sound fills, the levels).
// Lengths are in map inches; reaches in squares.
//
// map.hear: { from: 'one' | 'table' (not set: the heroes), who: the one hero's token, vol: 0..1 (not set: 1), muted }
'use strict';

(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const V = () => (node ? require('./vision') : root.Vision);
  const T = () => (node ? require('./travel') : root.Travel);

  // ---------- the sounds ----------
  // reach: squares. Each plays the app's own loop, sfx/loop_<id>.ogg (scripts/make_loops.py makes them; own: another file
  // of the app). Never a file of the Library by itself: what lies there may not be ours to share (Glinn, 1 Jan 2027)
  const KINDS = [
    { id: 'campfire', c: '#ff9a3c', label: 'Campfire', icon: 'campfire', reach: 9 },
    { id: 'torch', c: '#ff9a3c', label: 'Torch', icon: 'flame', reach: 5 },
    { id: 'waterfall', c: '#6db6ff', label: 'Waterfall', icon: 'droplets', reach: 16 },
    { id: 'river', c: '#6db6ff', label: 'River', icon: 'ripple', reach: 10 },
    { id: 'sea', c: '#6db6ff', label: 'Sea', icon: 'wave-sine', reach: 20 },
    { id: 'rain', c: '#8fb8e0', label: 'Rain', icon: 'cloud-rain', reach: 14 },
    { id: 'storm', c: '#8fb8e0', label: 'Storm', icon: 'bolt', reach: 24 },
    { id: 'wind', c: '#b9c7d6', label: 'Wind', icon: 'wind', reach: 16 },
    { id: 'forestday', c: '#7fd06b', label: 'Forest, day', icon: 'trees', reach: 16 },
    { id: 'forestnight', c: '#7fd06b', label: 'Forest, night', icon: 'moon', reach: 16 },
    { id: 'cave', c: '#a9b4c4', label: 'Cave drips', icon: 'droplet', reach: 12 },
    { id: 'whispers', c: '#b07cf0', label: 'Whispers', icon: 'ghost', reach: 7 },
    { id: 'crowd', c: '#f0b44a', label: 'Crowd', icon: 'users-group', reach: 12, own: 'crowd_murmur.ogg' },
    { id: 'tavern', c: '#f0b44a', label: 'Tavern', icon: 'beer', reach: 12 },
    { id: 'forge', c: '#f0b44a', label: 'Forge', icon: 'tools', reach: 10 },
    { id: 'machines', c: '#a9b4c4', label: 'Machines', icon: 'settings', reach: 10 },
    { id: 'dread', c: '#b07cf0', label: 'Dread', icon: 'skull', reach: 11 },
    { id: 'traffic', c: '#a9b4c4', label: 'Traffic', icon: 'car', reach: 12, own: 'traffic_hum.ogg', effect: true }, // (an effect's only: no tile)
    { id: 'file', c: '#e2b36a', label: 'Sound', icon: 'music', reach: 10, effect: true }, // (a file the GM chose)
  ];
  const loopFile = (id) => { const k = kind(id); return !k || k.id === 'file' ? null : k.own || `loop_${k.id}.ogg`; };
  const kind = (id) => KINDS.find((k) => k.id === id) || null;
  // effects that can carry a sound: which, and how far it is heard
  const OWN = {
    torch: ['torch', 5], barrel: ['campfire', 7], campfire: ['campfire', 9], fire: ['campfire', 9], burning: ['campfire', 9],
    falls: ['waterfall', 16], whirl: ['river', 9], water: ['river', 8], current: ['river', 10], rapids: ['waterfall', 12], surf: ['sea', 16],
    crowd: ['crowd', 10], traffic: ['traffic', 12],
  };
  const ownOf = (f) => (f && f.kind !== 'sound' && Object.prototype.hasOwnProperty.call(OWN, f.preset) ? { kind: OWN[f.preset][0], reach: OWN[f.preset][1] } : null);
  const VOL = 0.8;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reachOf = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? clamp(n, 1, 60) : d; };
  const volOf = (v, d = VOL) => { const n = Number(v); return v != null && Number.isFinite(n) ? clamp(n, 0, 1) : d; };
  const WALLS = ['muffle', 'silence', 'ignore'];

  // ---------- where the sounds are ----------
  // everything on the map that sounds, muted ones too (off: true): { id, what, file, pts, rad, polys, reach, vol, walls, off }
  function sources(map, now = Date.now()) {
    const out = [];
    for (const f of (map && map.fx) || []) {
      const own = f.kind === 'sound' ? null : f.snd && typeof f.snd === 'object' ? ownOf(f) : null;
      if (f.kind !== 'sound' && !own) continue;
      const [dx, dy] = shiftOf(map, f, now);
      const s = { id: f.id, rad: 0, polys: null };
      if (f.kind === 'region') {
        const pts = []; const polys = [];
        for (const st of f.strokes || []) {
          if (st.cut || !Array.isArray(st.pts)) continue;
          if (st.poly) { const q = st.pts.slice(); for (let i = 0; i + 1 < q.length; i += 2) { q[i] += dx; q[i + 1] += dy; } polys.push(q); }
          for (let i = 0; i + 1 < st.pts.length; i += 2) pts.push([st.pts[i] + dx, st.pts[i + 1] + dy]);
          s.rad = Math.max(s.rad, st.r || 0);
        }
        if (!pts.length) continue;
        const step = Math.ceil(pts.length / 60);
        s.pts = pts.filter((_, i) => i % step === 0); s.polys = polys.length ? polys : null;
      } else {
        const t = f.attachTo ? (map.layers || []).find((l) => l.id === f.attachTo) : null;
        const p = t ? tokAt(map, t, now) : { x: f.x + dx, y: f.y + dy };
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        s.pts = [[p.x, p.y]];
      }
      if (own) Object.assign(s, { what: own.kind, file: null, reach: reachOf(f.snd.reach, own.reach), vol: volOf(f.snd.vol), walls: 'muffle', off: !!f.hidden || f.lit === false || !!f.snd.muted, effect: true });
      else Object.assign(s, { what: f.preset, file: f.file || null, reach: reachOf(f.reach, (kind(f.preset) || { reach: 10 }).reach), vol: volOf(f.vol), walls: WALLS.includes(f.walls) ? f.walls : 'muffle', off: !!f.hidden, effect: false });
      out.push(s);
    }
    return out;
  }
  const any = (map) => !!map && ((map.fx || []).some((f) => f.kind === 'sound' || (f.snd && ownOf(f))));
  const cellOf = (map) => (map.grid && map.grid.size > 0 ? map.grid.size : 1);
  // on a travelling map the ground slides under the table (travel.js; the same sums as scene-view.js travelWrap)
  function shiftOf(map, f, now) {
    const Tr = T(); const tr = map.travel;
    if (!Tr || !Tr.active(tr) || f.attachTo) return [0, 0];
    const g = cellOf(map); const P = Tr.pos(tr, now); const B = Tr.inBox(f) ? [0, 0] : tr.base || [0, 0];
    const d = [(B[0] - P[0]) * g, (B[1] - P[1]) * g]; const q = Tr.refOf(f); const G = tr.geo;
    if (q && G && G.L) { const ax = tr.dir === 'n' || tr.dir === 's' ? 1 : 0; for (const i of [0, 1]) if (G.L[i] && (i === ax || tr.wide)) { const x = q[i] + d[i]; d[i] += Tr.near(x, G.c[i], G.L[i]) - x; } }
    return d;
  }
  function tokAt(map, t, now) {
    const Tr = T(); if (!Tr || !Tr.active(map.travel)) return { x: t.x, y: t.y };
    const o = Tr.tokOff(t, map.travel, map.layers, now); const g = cellOf(map);
    return { x: t.x + o[0] * g, y: t.y + o[1] * g };
  }

  // who listens: { mode: 'table', x, y, h } or { mode: 'heroes', ears: [{ id, x, y }] }. heroes: the ids of the players'
  // tokens; view: { x, y, h }, the middle of the TV's picture and its height, on the map
  function listeners(map, heroes, view, now = Date.now()) {
    const H = (map && map.hear) || {};
    if (H.from !== 'table') {
      const ids = new Set(heroes || []);
      let list = (map.layers || []).filter((l) => l.role === 'token' && ids.has(l.id) && Number.isFinite(l.x));
      if (H.from === 'one' && list.some((l) => l.id === H.who)) list = list.filter((l) => l.id === H.who);
      if (list.length) return { mode: 'heroes', ears: list.map((l) => ({ id: l.id, ...tokAt(map, l, now) })) };
    }
    return { mode: 'table', x: view.x, y: view.y, h: view.h };
  }

  // ---------- walls ----------
  // what stops the eye (Vision.blockers), and what the sound walks round: 2 a wall, 1 a shut door or window. A secret
  // door is a wall to the ear too, or its dull sound would give it away
  const wallMemo = new Map();
  function wallsOf(map) {
    const sig = V().wallSig(map);
    let w = wallMemo.get(sig);
    if (w) return w;
    const feet = [];
    for (const s of map.walls || []) {
      if (s.door ? s.open || s.thru : s.kind === 'invisible' || (s.kind === 'window' && !s.shut)) continue;
      feet.push([s.x1, s.y1, s.x2, s.y2, s.door === 1 || s.kind === 'window' ? 1 : 2]);
    }
    w = { sig, eye: V().blockers(map, sig), feet };
    if (wallMemo.size > 12) wallMemo.clear();
    wallMemo.set(sig, w);
    return w;
  }
  function crosses(ax, ay, bx, by, cx, cy, dx, dy) {
    const rx = bx - ax; const ry = by - ay; const sx = dx - cx; const sy = dy - cy;
    const den = rx * sy - ry * sx; if (Math.abs(den) < 1e-12) return false;
    const t = ((cx - ax) * sy - (cy - ay) * sx) / den; const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
    return t > 1e-6 && t < 1 - 1e-6 && u > -1e-6 && u < 1 + 1e-6;
  }
  function clearLine(segs, ax, ay, bx, by) {
    for (let i = 0; i + 3 < segs.length; i += 4) if (crosses(ax, ay, bx, by, segs[i], segs[i + 1], segs[i + 2], segs[i + 3])) return false;
    return true;
  }
  const nearSegs = (segs, x0, y0, x1, y1) => {
    const out = [];
    for (let i = 0; i + 3 < segs.length; i += 4) if (Math.max(segs[i], segs[i + 2]) >= x0 && Math.min(segs[i], segs[i + 2]) <= x1 && Math.max(segs[i + 1], segs[i + 3]) >= y0 && Math.min(segs[i + 1], segs[i + 3]) <= y1) out.push(segs[i], segs[i + 1], segs[i + 2], segs[i + 3]);
    return out;
  };

  // ---------- the way a sound walks ----------
  // From everywhere the sound is, over half squares, round the walls; a shut door lets it by, one square longer and
  // duller. D: how far (squares), N: how many shut doors, P: the step before
  const ways = new Map(); // source id → { key, way }
  function wayOf(map, s) {
    const w = wallsOf(map); const g = cellOf(map); const r3 = (v) => Math.round(v * 1000);
    let h = s.pts.length; for (const p of s.pts) h = (h * 31 + r3(p[0]) * 7 + r3(p[1])) | 0;
    const key = `${map.id}|${w.sig}|${g}|${map.grid && map.grid.ox}|${map.grid && map.grid.oy}|${s.reach}|${h}`;
    const have = ways.get(s.id);
    if (have && have.key === key) return have.way;
    const way = walk(map, s, w.feet, g);
    if (ways.size > 200) ways.clear();
    ways.set(s.id, { key, way });
    return way;
  }
  function walk(map, s, feet, g) {
    const c = g / 2; const R = s.reach * g;
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const [x, y] of s.pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const ox = (map.grid && map.grid.ox) || 0; const oy = (map.grid && map.grid.oy) || 0;
    const X0 = ox + Math.floor((x0 - R - ox) / c) * c; const Y0 = oy + Math.floor((y0 - R - oy) / c) * c;
    const gx = Math.min(600, Math.ceil((x1 + R - X0) / c) + 1); const gy = Math.min(600, Math.ceil((y1 + R - Y0) / c) + 1);
    const n = gx * gy; const E = new Uint8Array(n); const S = new Uint8Array(n); // a wall to the right of a cell, below it
    for (const [ax, ay, bx, by, k] of feet) {
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - X0) / c) - 1); const i1 = Math.min(gx - 1, Math.floor((Math.max(ax, bx) - X0) / c) + 1);
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - Y0) / c) - 1); const j1 = Math.min(gy - 1, Math.floor((Math.max(ay, by) - Y0) / c) + 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const q = j * gx + i; const mx = X0 + (i + 0.5) * c; const my = Y0 + (j + 0.5) * c;
        if (E[q] < k && crosses(mx, my, mx + c, my, ax, ay, bx, by)) E[q] = k;
        if (S[q] < k && crosses(mx, my, mx, my + c, ax, ay, bx, by)) S[q] = k;
      }
    }
    const D = new Float64Array(n).fill(1e9); const P = new Int32Array(n).fill(-1); const N = new Uint8Array(n); // (64 bits: in 32 a step was lost to rounding and a room stayed silent)
    const heap = [];
    const push = (d, q) => { let i = heap.length; heap.push([d, q]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
    const pop = () => { const top = heap[0]; const e = heap.pop(); if (heap.length) { heap[0] = e; let i = 0; for (;;) { const l = i * 2 + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1; if (m === i) break; const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; } } return top; };
    const at = (x, y) => clamp(Math.floor((y - Y0) / c), 0, gy - 1) * gx + clamp(Math.floor((x - X0) / c), 0, gx - 1);
    for (const [x, y] of s.pts) { const q = at(x, y); if (D[q] > 0) { D[q] = 0; push(0, q); } }
    while (heap.length) {
      const [d, q] = pop(); if (d > D[q] || d > s.reach) continue;
      const x = q % gx; const y = (q / gx) | 0;
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
        if (!i && !j) continue; const X = x + i; const Y = y + j; if (X < 0 || Y < 0 || X >= gx || Y >= gy) continue;
        const e = Y * gx + X; let k = 0;
        if (i && j) { const lx = Math.min(x, X); const ly = Math.min(y, Y); const a = ly * gx + lx; if (E[a] || E[a + gx] || S[a] || S[a + 1]) continue; } else { k = i ? E[i > 0 ? q : e] : S[j > 0 ? q : e]; if (k === 2) continue; }
        const v = d + (i && j ? Math.SQRT1_2 : 0.5) + k;
        if (v < D[e] - 1e-9) { D[e] = v; P[e] = q; N[e] = Math.min(250, N[q] + k); push(v, e); }
      }
    }
    return { D, P, N, at, gx, X0, Y0, c };
  }

  // ---------- how loud ----------
  const fall = (d, r) => (d >= r ? 0 : Math.pow(1 - d / r, 1.7));
  // the place of the sound nearest to (x, y), and how far that is (squares)
  function nearest(s, x, y, g) {
    if (s.polys) for (const q of s.polys) if (V().inPoly(q, x, y)) return { x, y, d: 0 };
    let b = null; let bd = Infinity;
    for (const p of s.pts) { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; b = p; } }
    return { x: b[0], y: b[1], d: Math.max(0, bd - s.rad) / g };
  }
  // how much of the sound is in sight: 0..1, from five places round the ear, so a step past a door frame is no jump
  function seen(segs, p, x, y, g, rays = 5) {
    const o = g * 0.3; let n = 0;
    for (const [a, b] of [[0, 0], [o, 0], [-o, 0], [0, o], [0, -o]].slice(0, rays)) {
      if ((a || b) && !clearLine(segs, x, y, x + a, y + b)) continue; // (that place lies behind a wall the ear stands at)
      if (clearLine(segs, x + a, y + b, p.x, p.y)) n++;
    }
    return n / rays;
  }
  const FULL = 20000;
  // one sound at one ear: { g: loudness 0..1 (its own volume not in it), f: the low pass (Hz), w: why }
  function hear(map, s, x, y, o = {}) {
    const g = cellOf(map); const p = nearest(s, x, y, g); const d = p.d;
    if (s.walls === 'ignore') return { g: fall(d, s.reach), f: FULL, w: 'clear' };
    const w = wallsOf(map);
    if (!w.feet.length) return { g: fall(d, s.reach), f: FULL, w: 'clear' };
    const v = d < s.reach ? seen(o.segs || w.eye, p, x, y, g, o.rays) : 0;
    if (s.walls === 'silence') return { g: fall(d, s.reach) * v, f: FULL, w: v ? 'clear' : 'wall' };
    if (d >= s.reach) return { g: 0, f: FULL, w: 'far' };
    const way = wayOf(map, s); const q = way.at(x, y); const D = way.D[q]; const N = way.N[q];
    const a = fall(d, s.reach) * v; const b = fall(Math.max(d, D), s.reach) * 0.8 * Math.pow(0.55, N); const c = fall(d, s.reach) * 0.16;
    let r = { g: b, f: N ? 650 / N : Math.max(1400, 7000 / (1 + Math.max(0, D - d) * 0.35)), w: N ? 'door' : 'corner' };
    if (c > b) r = { g: c, f: 320, w: 'wall' };
    if (!v) return r;
    return { g: a + r.g * (1 - v), f: v > 0.99 ? FULL : Math.exp(Math.log(FULL) * v + Math.log(r.f) * (1 - v)), w: v > 0.3 ? 'clear' : r.w };
  }
  // from above: the table's view listens, and walls do not count. Zoomed in the ear comes down
  function above(map, s, L) {
    const g = cellOf(map); const up = (L.h * 0.28) / g; const p = nearest(s, L.x, L.y, g);
    return { g: fall(Math.hypot(p.d, up), s.reach + up), f: FULL, w: 'above' };
  }
  function level(map, s, L) {
    if (L.mode === 'table') return above(map, s, L);
    let best = { g: 0, f: FULL, w: 'far', ear: null };
    for (const e of L.ears) { const r = hear(map, s, e.x, e.y); if (r.g > best.g) best = { ...r, ear: e.id }; }
    return best;
  }
  // every sound of the map as it is heard now: [{ id, what, file, g, v (with its volume), f, w, ear, off }]
  function levels(map, heroes, view, now = Date.now()) {
    const L = listeners(map, heroes, view, now);
    return sources(map, now).map((s) => { const r = s.off ? { g: 0, f: FULL, w: 'muted', ear: null } : level(map, s, L); return { id: s.id, what: s.what, file: s.file, effect: s.effect, off: s.off, ...r, v: r.g * s.vol }; });
  }

  // ---------- for the GM's map ----------
  // how loud a sound is round it, a small picture: { x, y, w, h (map inches), nx, ny, v: Float32Array }
  function picture(map, s, L) {
    const g = cellOf(map); const R = s.reach * g + s.rad; const st = (g / 2) * Math.max(1, s.reach / 14);
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const [x, y] of s.pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    x0 -= R; y0 -= R; x1 += R; y1 += R;
    const nx = Math.min(140, Math.ceil((x1 - x0) / st)); const ny = Math.min(140, Math.ceil((y1 - y0) / st));
    const v = new Float32Array(nx * ny); const segs = nearSegs(wallsOf(map).eye, x0, y0, x1, y1); const q = L && L.mode === 'table' ? { ...s, walls: 'ignore' } : s;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = hear(map, q, x0 + ((i + 0.5) * (x1 - x0)) / nx, y0 + ((j + 0.5) * (y1 - y0)) / ny, { segs, rays: 1 }).g;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, nx, ny, v };
  }
  // the way a sound takes to an ear, pulled straight: [[x, y], …] from the ear to the sound; null through a wall
  function route(map, s, x, y) {
    const way = wayOf(map, s); let q = way.at(x, y); if (way.D[q] > s.reach) return null;
    const pts = [[x, y]]; let n = 0;
    while (q >= 0 && n++ < 2000) { pts.push([way.X0 + ((q % way.gx) + 0.5) * way.c, way.Y0 + (((q / way.gx) | 0) + 0.5) * way.c]); q = way.P[q]; }
    const e = pts[pts.length - 1]; const p = nearest(s, e[0], e[1], cellOf(map)); pts.push([p.x, p.y]);
    const eye = wallsOf(map).eye; const out = [pts[0]]; let i = 0;
    while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !clearLine(eye, pts[i][0], pts[i][1], pts[j][0], pts[j][1])) j--; out.push(pts[j]); i = j; }
    return out;
  }

  const api = { KINDS, loopFile, OWN, VOL, WALLS, kind, ownOf, sources, any, listeners, hear, level, levels, picture, route, fall, reachOf, volOf };
  if (node) module.exports = api; else root.Hearing = api;
})(typeof window !== 'undefined' ? window : globalThis);
