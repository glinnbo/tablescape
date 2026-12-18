// Traffic (8 Dec 2026, Glinn: "Use them to make traffic effect like crowd"): cars seen from straight above that drive
// along a painted road, the way it was painted (One way) or both ways (Both ways: the lanes on the right of each
// direction). A painted area (Elements → Life, next to Crowd). The cars are the vehicle pictures of the security
// pieces (security/veh-*.webp), intact ones only, in random order with random gaps; they come in at the stroke's start
// and leave at its end. A wide road gets more lanes (about one per 1.6 squares).
// Stop and wait: a token on the road stops the cars; they brake, queue behind it and drive on when it has gone.
// (8 Dec 2026, Glinn) Speed, Size of the cars, Stop for tokens (yes / no), Headlights (how bright), Darkness (how
// dark the cars are). (8 Dec 2026, Glinn) the headlights a soft short pool instead of a cone, Lens flare on the lamps
// (none by itself); the cars fade in and out at the ends of the road.
// Head and tail lights when the map is dark (glow(): on the layer above the light, scene-view.js drawSec); a car that
// brakes or waits shows its brake lights.
// How it moves: every lane is a conveyor that runs at the lane's speed. Car i has its place on it (a slot every SLOT
// squares, a bit of jitter, some slots empty), so where it is follows from the time alone. Only a car held up by a
// token (or by a held-up car ahead) is kept with its own place and speed; it drives a bit faster than the conveyor until
// it is back on its place. So the GM screen and the TV show the same cars while nothing stands in the road.
// Drawn in squares (fx.js scales the canvas).
'use strict';

const Traffic = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function rnd(a, b = 0, c = 0) { // an integer hash in [0, 1) (the slot numbers run into the hundreds of millions)
    let x = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
    x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15;
    return (x >>> 0) / 4294967296;
  }
  function seedOf(id) { let s = 11; for (const ch of String(id || 'traffic')) s = (Math.imul(s, 31) + ch.charCodeAt(0)) | 0; return s; }
  // the cars and how often each comes (the security pieces' vehicles, at their real length: security-data.js m).
  // (8 Dec 2026, Glinn: "Rules + Grid = Scale") everything here is in squares as tuned for 2 m a square (Size 1);
  // under another game's square (Geom.metresPerCell: scene-view.js hands it in) the cars, lanes, gaps and speeds scale by 2 / mps.
  const CARS = [['hatch', 3], ['taxi', 3], ['car', 3], ['coupe', 2], ['muscle', 2], ['pickup', 2], ['van', 2], ['bike', 1.5], ['patrol', 1], ['exec', 1], ['apc', 0.3]];
  const WSUM = CARS.reduce((a, c) => a + c[1], 0);
  const V0 = 4.5; // squares a second at Speed 1 (about 25 km/h on a 5 ft grid)
  const SLOT = 5.2; const JIT = 1.0; // squares between two places on a lane (at Size 1), and how far a car sits off its place
  const LANE = 1.6; // squares a lane is wide (at Size 1)
  const ACC = 3; const BRAKE = 7; const CATCH = 1.35; // squares a second²; how much faster a late car drives
  const GAP = 0.45; // squares between a waiting car and the one ahead (at Size 1)

  let D = null; const pics = new Map();
  function carDef(id) { if (!D) D = typeof SECURITY_DATA !== 'undefined' ? SECURITY_DATA : null; return D && D.of(id); }
  // how far to turn a car's picture beyond the usual (a picture whose front faces up: half round)
  const picTurn = (id) => { const d = carDef(id); return d && d.faces === 'up' ? Math.PI : 0; };
  function pic(file) {
    let im = pics.get(file);
    if (!im) { im = new Image(); im.decoding = 'async'; im.src = `security/${file}.webp`; pics.set(file, im); }
    return im.complete && im.naturalWidth ? im : null;
  }
  // every car's picture loaded (the Elements tile is drawn once, when they are)
  let READY = null;
  function ready() {
    if (READY) return READY;
    READY = Promise.all(CARS.map(([id]) => new Promise((res) => { const d = carDef(id); if (!d) return res(); const im = pic(d.file) || pics.get(d.file); if (!im || (im.complete && im.naturalWidth)) return res(); im.addEventListener('load', res, { once: true }); im.addEventListener('error', res, { once: true }); })));
    return READY;
  }
  function pickCar(u) { let x = u * WSUM; for (const c of CARS) { x -= c[1]; if (x <= 0) return c[0]; } return CARS[0][0]; }

  // ---------- the lanes of a painting ----------
  // (8 Dec 2026, Glinn: "The vehicles jitter when driving curves") a painted stroke is a line of mouse points, each a
  // small kink: a car that took its heading from the piece it was on snapped round by up to 48° in one frame. Now the
  // road is smoothed first (points every 0.25 squares, then a soft average over about a car's length; the ends stay),
  // the lanes run along it, and a car's heading is the line from its rear to its front: it steers through a bend.
  const SMOOTH_H = 0.25;
  const smoothed = new WeakMap(); // a way of Crowd.waysOf -> { R, way }
  function mkWay(l, p) { const cum = [0]; for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])); return { ...l, p, cum, L: cum[cum.length - 1] }; }
  function smooth(l, R) {
    const was = smoothed.get(l); if (was && was.R === R) return was.way;
    let way = l;
    if (l.L > 0.3 && l.p.length >= 4) {
      const n = Math.max(2, Math.round(l.L / SMOOTH_H) + 1); const xs = new Float64Array(n); const ys = new Float64Array(n);
      for (let i = 0; i < n; i++) { const q = wayAt(l, (i / (n - 1)) * l.L); xs[i] = q.x; ys[i] = q.y; }
      const w = Math.max(1, Math.round(R / SMOOTH_H)); const out = new Array(n * 2);
      for (let i = 0; i < n; i++) {
        const m = Math.min(w, i, n - 1 - i); let sx = 0; let sy = 0; let sw = 0;
        for (let j = -m; j <= m; j++) { const g = Math.exp(-((j / (w * 0.5)) ** 2)); sx += xs[i + j] * g; sy += ys[i + j] * g; sw += g; }
        out[i * 2] = sx / sw; out[i * 2 + 1] = sy / sw;
      }
      way = mkWay(l, out);
    }
    smoothed.set(l, { R, way });
    return way;
  }
  const ways = (fx, R) => { const W = typeof Crowd === 'object' ? Crowd.waysOf(fx) : { list: [] }; return { ...W, list: W.list.map((l) => smooth(l, R)) }; };
  function wayAt(l, d) {
    d = clamp(d, 0, l.L); const cum = l.cum; let lo = 1; let hi = cum.length - 1; // (the first point at or past d)
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < d) lo = mid + 1; else hi = mid; }
    const i = lo; const a = cum[i - 1]; const k = cum[i] > a ? (d - a) / (cum[i] - a) : 0; const p = l.p;
    const x0 = p[(i - 1) * 2]; const y0 = p[(i - 1) * 2 + 1]; const x1 = p[i * 2]; const y1 = p[i * 2 + 1];
    return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, ang: x1 === x0 && y1 === y0 ? 0 : Math.atan2(y1 - y0, x1 - x0) };
  }
  // as wayAt, and before its start or past its end straight on (a car half on the road keeps its length)
  function wayAtX(l, d) {
    if (d >= 0 && d <= l.L) return wayAt(l, d);
    const e = wayAt(l, d < 0 ? 0 : l.L); const q = wayAt(l, d < 0 ? Math.min(l.L, 0.4) : Math.max(0, l.L - 0.4));
    const ang = q.x === e.x && q.y === e.y ? e.ang : d < 0 ? Math.atan2(q.y - e.y, q.x - e.x) : Math.atan2(e.y - q.y, e.x - q.x);
    const k = d < 0 ? d : d - l.L;
    return { x: e.x + Math.cos(ang) * k, y: e.y + Math.sin(ang) * k, ang };
  }
  // a point beside the way, off to its right, square to the way over ±0.4 squares
  function wayPt(l, d, off) {
    const a = wayAtX(l, d); const b = wayAtX(l, d - 0.4); const c = wayAtX(l, d + 0.4);
    const tn = c.x === b.x && c.y === b.y ? a.ang : Math.atan2(c.y - b.y, c.x - b.x);
    return { x: a.x - Math.sin(tn) * off, y: a.y + Math.cos(tn) * off, tn };
  }
  // where a point lies along a way (its distance from the start) and beside it (+: on the right of the painted direction)
  function along(l, x, y) {
    const p = l.p; let best = Infinity; let s = 0; let lat = 0;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2]; const ay = p[i - 1]; const bx = p[i]; const by = p[i + 1]; const L2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = L2 ? clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2, 0, 1) : 0;
      const qx = ax + t * (bx - ax); const qy = ay + t * (by - ay); const d = Math.hypot(x - qx, y - qy);
      if (d < best) { best = d; const L = Math.sqrt(L2) || 1; s = l.cum[i / 2 - 1] + t * L; lat = ((x - qx) * -(by - ay) + (y - qy) * (bx - ax)) / L; }
    }
    return { s, lat };
  }
  // the lanes: n across the road (both ways: at least two, half each way, each direction's on its right)
  function lanesOf(W, S) {
    const out = [];
    W.list.forEach((l, wi) => {
      const lw = LANE * S.size;
      let n = Math.max(1, Math.floor((2 * l.r) / lw + 0.25));
      if (S.way === 'both') n = Math.max(2, n - (n % 2));
      n = Math.min(n, 8);
      const w = Math.max((2 * l.r) / n, lw * 0.85); const r = (n * w) / 2;
      for (let j = 0; j < n; j++) {
        const off = -r + (j + 0.5) * w; // (across the painted direction, + its right)
        const dir = S.way === 'both' && off < 0 ? -1 : 1;
        out.push({ l, wi, j, off, dir, key: `${wi}|${j}` });
      }
    });
    return out;
  }
  // a car on a lane (u: its middle, from where its cars come in; len: its length) on the map: its front and rear
  // wheels on the lane, x, y between them and the way it faces from the rear to the front
  function laneAt(ln, u, len = 0) {
    const L = ln.l.L; const d = (v) => (ln.dir > 0 ? v : L - v);
    if (!(len > 0)) { const c = wayPt(ln.l, d(u), ln.off); return { x: c.x, y: c.y, ang: c.tn + (ln.dir > 0 ? 0 : Math.PI) }; }
    const f = wayPt(ln.l, d(u + len * 0.4), ln.off); const r = wayPt(ln.l, d(u - len * 0.4), ln.off);
    return { x: (f.x + r.x) / 2, y: (f.y + r.y) / 2, ang: Math.atan2(f.y - r.y, f.x - r.x) };
  }

  // ---------- the settings ----------
  const settings = (fx) => ({
    way: fx.way === 'both' ? 'both' : 'one',
    size: clamp(Number(fx.critter) || 1, 0.4, 2.5),
    fill: clamp(0.5 * (Number(fx.density ?? 1) || 1), 0.04, 1),
    lights: clamp(Number(fx.lights ?? 1), 0, 2) || 0, // (Headlights: how bright)
    dim: clamp(Number(fx.dim) || 0, 0, 0.9), // (Darkness: how dark the cars are)
    stop: fx.stop !== false, // (Stop for tokens)
    flare: clamp(Number(fx.flare) || 0, 0, 1), // (Lens flare on the headlamps: none by itself)
  });

  // ---------- tokens on the road (in squares; scene-view.js hands them in) ----------
  let TOKS = []; let DARK = 0; let MPS = 2; // (MPS: metres in one square of this map)
  const stats = { cars: 0, waiting: 0, lanes: 0, lit: 0, drawn: [] };
  function scene(o) { TOKS = (o && o.tokens) || []; DARK = clamp(Number(o && o.dark) || 0, 0, 1); MPS = clamp(Number(o && o.mps) || 2, 0.3, 20); stats.cars = 0; stats.waiting = 0; stats.lanes = 0; stats.drawn = []; }
  const scale = () => 2 / MPS;

  // ---------- the cars of a lane at time t ----------
  const STATE = new Map(); // fx id -> { t, sig, lanes: Map(lane key -> { cars: Map(i -> { s, w }), wait }) }
  const LAST = new Map(); // fx id -> the cars drawn last (for the lights)
  function carOf(seed, ln, i, S) {
    const R = (j) => rnd(seed + ln.wi * 7919 + ln.j * 104729, i, j);
    if (R(0) >= S.fill) return null;
    const id = pickCar(R(1)); const d = carDef(id); if (!d) return null;
    return { id, file: d.file, len: ((d.m || 4) / 2) * S.size, jit: R(2) * JIT * S.size };
  }
  function lane(fx, ln, S, t, dt, live, seed) {
    const L = ln.l.L; const Dq = SLOT * S.size; const V = V0 * S.u; const ACCu = ACC * S.u; const BRAKEu = BRAKE * S.u;
    const ph = rnd(seed, ln.wi, 900 + ln.j) * Dq; // (each lane its own phase)
    const X = V * t - ph;
    const sched = (i, c) => X - i * Dq - c.jit;
    let lo = Math.ceil((X - L - 4 * S.size - JIT * S.size) / Dq); const hi = Math.floor((X + 4 * S.size) / Dq);
    const st = live ? live.get(ln.key) || (live.set(ln.key, { cars: new Map(), wait: null }), live.get(ln.key)) : null;
    if (st) for (const k of st.cars.keys()) lo = Math.min(lo, k);
    if (hi - lo > 400) lo = hi - 400;
    // the tokens on this lane: the stretch of it each one covers (one whose middle is behind a car's middle does not
    // stop that car: it drives on, away from it)
    const half = 0.5 * S.size; const obs = [];
    for (const T of S.stop ? TOKS : []) {
      const a = along(ln.l, T.x, T.y); if (Math.abs(a.lat - ln.off) > T.r + half) continue;
      const u = ln.dir > 0 ? a.s : L - a.s; obs.push([u - T.r, u + T.r]);
    }
    const out = [];
    let front = Infinity; // the back of the car ahead
    for (let i = lo; i <= hi; i++) {
      const c = carOf(seed, ln, i, S); if (!c) continue;
      const s0 = sched(i, c); let s = s0; let w = V; let brake = false;
      if (st) {
        let e = st.cars.get(i);
        let lim = Math.min(s0, front - GAP * S.size - c.len / 2);
        for (const [a, b] of obs) if ((a + b) / 2 > (e ? e.s : s0 - V * dt)) lim = Math.min(lim, a - 0.3 * S.size - c.len / 2);
        const waiting = st.wait != null && i >= st.wait && !e;
        if (!e && !waiting && lim >= s0 - 1e-6) { s = s0; } // (in its place, nothing in its way)
        else {
          let sp; let wp;
          if (e) { sp = e.s; wp = e.w; } else if (waiting) { sp = Math.min(lim, -c.len * 0.6); wp = 0; } else { sp = s0 - V * dt; wp = V; }
          if (waiting && s0 < -c.len * 0.6) { st.wait = null; sp = Math.min(s0, lim); wp = V; } // (its place has come round behind the start: no more held back)
          if (sp < -8 * S.size) { st.cars.delete(i); if (st.wait == null || i < st.wait) st.wait = i; continue; } // (no room on the road yet: it waits off the map)
          if (waiting && i === st.wait) st.wait = i + 1;
          const gap = lim - sp;
          const wb = Math.sqrt(2 * BRAKEu * Math.max(0, gap - 0.02 * S.u));
          const vmax = s0 - sp > 0.05 ? CATCH * V : V;
          w = Math.min(wp + ACCu * dt, wb, vmax); if (w < 0) w = 0;
          s = Math.max(sp, Math.min(sp + w * dt, lim)); if (s <= sp + 1e-9 && gap <= 0.03 * S.u) w = 0;
          brake = w < 0.8 * V;
          if (s >= s0 - 1e-3 && w >= V * 0.98) st.cars.delete(i); else st.cars.set(i, { s, w });
          if (brake) stats.waiting++;
        }
        if (s > L + c.len && st.cars.has(i)) st.cars.delete(i);
      }
      front = s - c.len / 2;
      if (s < -c.len / 2 || s > L + c.len / 2) continue;
      out.push({ ...c, s, brake, ln });
    }
    return out;
  }

  // ---------- drawing ----------
  // a car's picture darker (Darkness, in steps of 5 %), made once
  const dims = new Map();
  function dimmed(im, file, dim) {
    const q = Math.round(dim * 20) / 20; const key = `${file}|${q}`; let c = dims.get(key); if (c) return c;
    c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0); g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(4,4,8,${q})`; g.fillRect(0, 0, c.width, c.height);
    dims.set(key, c); if (dims.size > 80) dims.delete(dims.keys().next().value);
    return c;
  }
  function draw(ctx, fx, t, o) {
    if (!fx.strokes || !fx.strokes.length) return 0;
    const S = settings(fx); const seed = seedOf(fx.id);
    const still = typeof fx.id === 'string' && fx.id.startsWith('th-'); // (a tile's picture: no state)
    S.u = still ? 1 : scale(); // (the grid's scale on everything; a tile is drawn as at 2 m)
    // (8 Dec 2026, Glinn: cars from 2 squares to 3) the cars VEH times their real length (security-data.js), and with them
    // their lanes, places and gaps; not their speed
    S.v = still ? 1 : (carDef('car') && D.VEH) || 1; S.size *= S.u * S.v;
    const W = ways(fx, Math.round(clamp(1.2 * S.size, 0.6, 3) * 4) / 4); if (!W.list.length) return 0; // (smoothed over about a car's length)
    const sig = `${FX.strokeSig(fx)}|${S.way}|${S.size}|${S.fill}`;
    let E = still ? null : STATE.get(fx.id);
    if (E && (E.sig !== sig || t < E.t || t - E.t > 3)) E = null; // (painted anew, or the time jumped: every car back in its place)
    if (!still && !E) { E = { t, sig, lanes: new Map() }; STATE.set(fx.id, E); if (STATE.size > 40) STATE.delete(STATE.keys().next().value); }
    const dt = E ? t - E.t : 0; if (E) E.t = t;
    const lanes = lanesOf(W, S); stats.lanes += lanes.length;
    const cars = [];
    for (const ln of lanes) for (const c of lane(fx, ln, S, t, dt, E && E.lanes, seed)) { const p = laneAt(ln, c.s, c.len); cars.push({ ...c, x: p.x, y: p.y, ang: p.ang }); }
    cars.sort((a, b) => a.y - b.y);
    const I = clamp(o.I ?? 1, 0, 1);
    ctx.globalCompositeOperation = 'source-over';
    const shown = [];
    for (const c of cars) {
      const im = pic(c.file); if (!im) continue;
      const len = c.len; const wid = (len * im.naturalWidth) / im.naturalHeight;
      // (8 Dec 2026, Glinn: fade in and out, no popping) over a car and a bit at each end of the road
      const L = c.ln.l.L; const F = Math.min(clamp(len * 1.3, 1, 4), Math.max(0.5, L / 3));
      const fa = still ? 1 : clamp((c.s + len / 2) / F, 0, 1) * clamp((L + len / 2 - c.s) / F, 0, 1);
      if (fa <= 0.005) continue;
      const fe = fa * fa * (3 - 2 * fa);
      // its shadow on the road: the car's outline, soft, falling the map's way (the light from the top left, as the pieces')
      const pa = c.ang - Math.PI / 2 + picTurn(c.id); // (the picture's front faces down, the Car's up)
      if (typeof Security === 'object' && Security.drawShade) { ctx.globalAlpha = 1; Security.drawShade(ctx, im, c.file, c.x, c.y, pa, wid, len, 0.07 * len, 0.55 * I * fe); }
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(pa);
      ctx.globalAlpha = I * fe; ctx.drawImage(S.dim > 0.02 ? dimmed(im, c.file, S.dim) : im, -wid / 2, -len / 2, wid, len);
      ctx.restore();
      shown.push({ x: c.x, y: c.y, ang: c.ang, len, wid, brake: c.brake, bike: c.id === 'bike', id: c.id, fa: fe, u: S.u * S.v });
    }
    ctx.globalAlpha = 1;
    if (!still) LAST.set(fx.id, { t, cars: shown, I, L: S.lights, F: S.flare });
    stats.cars += shown.length; stats.drawn = stats.drawn.concat(shown);
    return shown.length;
  }

  // the lights of the cars drawn last (map units: k a square; 'screen' layer above the light). dark: 0 … 1
  function glow(ctx, list, o) {
    const dk = clamp(((o.dark ?? 0) - 0.12) / 0.45, 0, 1); let n = 0;
    if (dk <= 0.02) { stats.lit = 0; return 0; }
    const k = o.k || 1;
    ctx.save(); ctx.scale(k, k); ctx.globalCompositeOperation = 'lighter';
    for (const fx of list) {
      const e = LAST.get(fx.id); if (!e) continue;
      const a0 = dk * clamp(e.I, 0, 1) * (e.L ?? 1); if (a0 <= 0.01) continue;
      for (const c of e.cars) {
        const ca = Math.cos(c.ang); const sa = Math.sin(c.ang); const nx = -sa; const ny = ca;
        const at = (f, sd) => [c.x + ca * f + nx * sd, c.y + sa * f + ny * sd];
        const fronts = c.bike ? [0] : [-0.32, 0.32];
        const ac = a0 * (c.fa ?? 1); const u = c.u || 1; // (u: the grid's scale, the lamps with the car)
        { // (8 Dec 2026, Glinn: the cone looked unnatural) a soft short pool of warm light on the road just ahead, about a car long
          const [px, py] = at(c.len * (0.5 + 0.45), 0);
          const rx = c.len * 0.62; const ry = Math.max(c.wid * 0.75, 0.45 * u);
          ctx.save(); ctx.translate(px, py); ctx.rotate(c.ang); ctx.scale(rx, ry);
          const g = ctx.createRadialGradient(-0.35, 0, 0, 0, 0, 1);
          g.addColorStop(0, `rgba(255,238,205,${(0.2 * ac).toFixed(3)})`); g.addColorStop(0.5, `rgba(255,232,196,${(0.09 * ac).toFixed(3)})`); g.addColorStop(1, 'rgba(255,228,190,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill(); ctx.restore();
        }
        for (const sd of fronts) { // the lamps: small warm points
          const [hx, hy] = at(c.len * 0.47, sd * c.wid);
          const p = ctx.createRadialGradient(hx, hy, 0, hx, hy, 0.16 * u);
          p.addColorStop(0, `rgba(255,252,238,${(0.8 * ac).toFixed(3)})`); p.addColorStop(1, 'rgba(255,248,225,0)');
          ctx.fillStyle = p; ctx.beginPath(); ctx.arc(hx, hy, 0.16 * u, 0, TAU); ctx.fill();
          if (e.F > 0.01) { // Lens flare: a halo and a thin streak across the table, as a camera would see the lamp
            const f = e.F * ac; const R = (0.35 + 0.55 * e.F) * u; const SL = (0.8 + 2.2 * e.F) * u;
            const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, R);
            hg.addColorStop(0, `rgba(255,250,235,${(0.45 * f).toFixed(3)})`); hg.addColorStop(0.3, `rgba(220,235,255,${(0.14 * f).toFixed(3)})`); hg.addColorStop(1, 'rgba(200,220,255,0)');
            ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, hy, R, 0, TAU); ctx.fill();
            ctx.save(); ctx.translate(hx, hy); ctx.scale(SL, (0.05 + 0.03 * e.F) * u);
            const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            sg.addColorStop(0, `rgba(235,242,255,${(0.6 * f).toFixed(3)})`); sg.addColorStop(1, 'rgba(200,220,255,0)');
            ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill(); ctx.restore();
          }
        }
        for (const sd of fronts) { // tail lights: red, brighter and wider when it brakes
          const [tx, ty] = at(-c.len * 0.48, sd * c.wid);
          const r = (c.brake ? 0.62 : 0.36) * u; const a = (c.brake ? 0.9 : 0.55) * ac;
          const g = ctx.createRadialGradient(tx, ty, 0, tx, ty, r);
          g.addColorStop(0, `rgba(255,60,50,${a.toFixed(3)})`); g.addColorStop(0.4, `rgba(255,30,30,${(a * 0.45).toFixed(3)})`); g.addColorStop(1, 'rgba(255,20,20,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(tx, ty, r, 0, TAU); ctx.fill();
        }
        n++;
      }
    }
    ctx.restore(); stats.lit = n;
    return n;
  }
  function forget(id) { STATE.delete(id); LAST.delete(id); }
  // (8 Dec 2026) read only: the cars of these paintings as drawn last, for the wet floor's mirror to be cut round them
  // (scene-view.js wetUnderCars): { im, x, y, ang, len, wid (squares), a (how much of it shows, 0 … 1) }
  function shownCars(list) {
    const out = [];
    for (const fx of list) {
      const e = LAST.get(fx.id); if (!e) continue;
      for (const c of e.cars) { const d = carDef(c.id); const im = d && pic(d.file); if (im) out.push({ im, x: c.x, y: c.y, ang: c.ang + picTurn(c.id), len: c.len, wid: c.wid, a: clamp(e.I, 0, 1) * (c.fa ?? 1) }); }
    }
    return out;
  }
  return { draw, glow, scene, stats, settings, forget, ready, shownCars, CARS, V0, _state: STATE };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Traffic;
