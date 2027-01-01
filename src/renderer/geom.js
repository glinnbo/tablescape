// Grid and template geometry. All coordinates are map inches.
// Grid: { type: 'square' | 'hex-pointy' | 'hex-flat', size, angle (deg), ox, oy }
//   square: size = side of a square
//   hex:    size = distance between the centres of neighbouring hexes (flat-to-flat width)
'use strict';

const Geom = (() => {
  const D2R = Math.PI / 180;
  const SQ3 = Math.sqrt(3);
  const isHex = (g) => g.type === 'hex-pointy' || g.type === 'hex-flat';

  function toLocal(g, x, y) {
    const a = -(g.angle || 0) * D2R;
    const dx = x - (g.ox || 0); const dy = y - (g.oy || 0);
    return { u: dx * Math.cos(a) - dy * Math.sin(a), v: dx * Math.sin(a) + dy * Math.cos(a) };
  }
  function fromLocal(g, u, v) {
    const a = (g.angle || 0) * D2R;
    return { x: (g.ox || 0) + u * Math.cos(a) - v * Math.sin(a), y: (g.oy || 0) + u * Math.sin(a) + v * Math.cos(a) };
  }

  // ---------- hex helpers (axial coordinates) ----------
  function hexBasis(g) {
    const s = g.size;
    return g.type === 'hex-pointy'
      ? { qx: s, qy: 0, rx: s / 2, ry: (s * SQ3) / 2 }
      : { qx: (s * SQ3) / 2, qy: s / 2, rx: 0, ry: s };
  }
  function hexCenter(g, q, r) {
    const b = hexBasis(g);
    return fromLocal(g, q * b.qx + r * b.rx, q * b.qy + r * b.ry);
  }
  function hexAt(g, x, y) {
    const { u, v } = toLocal(g, x, y);
    const b = hexBasis(g);
    const det = b.qx * b.ry - b.rx * b.qy;
    const qf = (u * b.ry - v * b.rx) / det;
    const rf = (v * b.qx - u * b.qy) / det;
    // cube rounding
    const sf = -qf - rf;
    let q = Math.round(qf); let r = Math.round(rf); const s = Math.round(sf);
    const dq = Math.abs(q - qf); const dr = Math.abs(r - rf); const ds = Math.abs(s - sf);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    return { q, r };
  }
  function hexCorners(g, q, r) {
    const c = hexCenter(g, q, r);
    const R = g.size / SQ3;
    const base = (g.type === 'hex-pointy' ? 30 : 0) + (g.angle || 0);
    const pts = [];
    for (let k = 0; k < 6; k++) { const a = (base + 60 * k) * D2R; pts.push(c.x + R * Math.cos(a), c.y + R * Math.sin(a)); }
    return pts;
  }

  // (4.1) do the hexes stand in columns (a flat side at the top)? What the type says, unless the map was turned: a quarter
  // turn (its angle) makes rows of columns and columns of rows
  function hexFlat(g) {
    const a = (((g.angle || 0) % 60) + 60) % 60;
    return (g.type === 'hex-flat') !== (Math.abs(a - 30) < 15);
  }
  // (4.1) the hex a point lies in, counted in hexes from the grid's origin (a hex's middle), with out's own numbers: q, r
  // the hex, mu and mv from its middle, de how far from its edge (0 on it, 0.5 in the middle). flat: hex columns
  function hexCell(X, Y, flat, out) {
    const a = flat ? Y : X; const b = flat ? X : Y;
    const rf = (b * 2) / SQ3; const qf = a - rf / 2; const sf = -qf - rf;
    let q = Math.round(qf); let r = Math.round(rf); const s = Math.round(sf);
    const dq = Math.abs(q - qf); const dr = Math.abs(r - rf); const ds = Math.abs(s - sf);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    const mu = a - q - r / 2; const mv = b - (r * SQ3) / 2;
    out.q = q; out.r = r; out.mu = mu; out.mv = mv;
    out.de = 0.5 - Math.max(Math.abs(mu), Math.abs(mu * 0.5 + (mv * SQ3) / 2), Math.abs(mu * 0.5 - (mv * SQ3) / 2));
    return out;
  }

  // (4.1, Glinn 25 Dec 2026: "Whole hexes: Large 3, Huge 7, Gargantuan 12") the hexes a token takes. An odd size lies
  // round a hex's middle (1, 7, 19), an even one round a corner where three hexes meet (3, 12, 27); a size between two
  // counts as the odd one next to it (as on squares, where it stands on a square's middle)
  const hexN = (size) => { const n = Number(size) || 1; const w = Math.round(n); return Math.abs(n - w) < 0.01 ? Math.max(1, w) : 2 * Math.floor(n / 2) + 1; };
  const onCorner = (g, size) => isHex(g) && hexN(size) % 2 === 0;
  // a point as fractions of the two steps (q, r); whole numbers are middles of hexes
  function toAxial(g, x, y) {
    const { u, v } = toLocal(g, x, y); const b = hexBasis(g); const det = b.qx * b.ry - b.rx * b.qy;
    return { q: (u * b.ry - v * b.rx) / det, r: (v * b.qx - u * b.qy) / det };
  }
  // the corner nearest to a point: its three hexes ({ q, r }, one step along q, one along r; up: the three across from it)
  function hexCorner(g, x, y) {
    const p = toAxial(g, x, y); const E = 2e-3; // (on the line between two of them, or on a hex's middle, which is kept to a thousandth: always the same one, down and right)
    const q = Math.floor(p.q + E); const r = Math.floor(p.r + E); const up = p.q - q + (p.r - r) > 1 + E; const k = up ? 2 / 3 : 1 / 3;
    return { ...hexCenter(g, q + k, r + k), cells: up ? [{ q: q + 1, r }, { q, r: r + 1 }, { q: q + 1, r: r + 1 }] : [{ q, r }, { q: q + 1, r }, { q, r: r + 1 }] };
  }
  const hexGap = (dq, dr) => Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr)); // (steps between two hexes)
  function hexesOf(g, x, y, size) { // → [{ q, r }], for a token whose middle is at x, y
    const n = hexN(size); const even = n % 2 === 0;
    const core = even ? hexCorner(g, x, y).cells : [hexAt(g, x, y)]; const k = even ? n / 2 - 1 : (n - 1) / 2;
    if (!k) return core;
    const out = []; const a = core[0];
    for (let q = a.q - k - 1; q <= a.q + k + 1; q++) for (let r = a.r - k - 1; r <= a.r + k + 1; r++) if (core.some((c) => hexGap(q - c.q, r - c.r) <= k)) out.push({ q, r });
    return out;
  }
  const hexCount = (size) => { const n = hexN(size); return n % 2 ? (3 * n * n + 1) / 4 : (3 * n * n) / 4; };
  const hexWord = (size) => { const n = hexCount(size); return `${n} ${n === 1 ? 'hex' : 'hexes'}`; };
  // how wide a token is drawn, in cells: its size on squares; on hexes as much of its hexes as a small one has of its hex
  // (Large 1.73, Huge 2.65, Gargantuan 3.46: at 2, 3 and 4 it would reach the middles of the hexes beside it)
  function tokenSpan(g, size) { const n = Number(size) || 1; return !g || !isHex(g) || n <= 1 ? n : Math.sqrt((3 * n * n + (onCorner(g, n) ? 0 : 1)) / 4); }
  // the line round some hexes: the sides none of the others shares, [x0, y0, x1, y1, …], two points a side
  function hexOutline(g, cells) {
    const has = new Set(cells.map((c) => `${c.q},${c.r}`)); const out = [];
    for (const c of cells) {
      const m = hexCenter(g, c.q, c.r); const p = hexCorners(g, c.q, c.r);
      for (let i = 0; i < 12; i += 2) {
        const x1 = p[(i + 2) % 12]; const y1 = p[(i + 3) % 12]; const n = hexAt(g, p[i] + x1 - m.x, p[i + 1] + y1 - m.y); // (the hex across this side)
        if (!has.has(`${n.q},${n.r}`)) out.push(p[i], p[i + 1], x1, y1);
      }
    }
    return out;
  }
  // how many hexes a token went from a to b, both places it can stand on (between the two kinds of corners: rounded up)
  function hexSteps(g, a, b) { const p = toAxial(g, a.x, a.y); const q = toAxial(g, b.x, b.y); return Math.max(0, Math.ceil(hexGap(q.q - p.q, q.r - p.r) - 0.01)); }
  // one step with an arrow key, ax or ay 1 or -1: the place beside the one it stands on, and the step itself (dx, dy). Along
  // the rows the next hex; across them the hexes left and right in turn, so the way is straight (audit TOKEN-3). The step is
  // that of one of its hexes: a token on a corner keeps its shape. On a turned grid the arrows still go the way they point
  // (the same hexes, named so that the grid is turned by 15 degrees at most: rows turned by 30 are columns)
  function hexUpright(g) { const flat = hexFlat(g); let t = (g.angle || 0) - (flat === (g.type === 'hex-flat') ? 0 : 30); t -= 60 * Math.round(t / 60); return { ...g, type: flat ? 'hex-flat' : 'hex-pointy', angle: t }; }
  function hexStep(g0, at, ax, ay, size) {
    const g = hexUpright(g0);
    const on = snap(g, at.x, at.y, size); const c = onCorner(g, size) ? hexCorner(g, on.x, on.y).cells[0] : hexAt(g, on.x, on.y);
    const a = -(g.angle || 0) * D2R; const u = ax * Math.cos(a) - ay * Math.sin(a); const v = ax * Math.sin(a) + ay * Math.cos(a);
    const x = Math.abs(u) >= Math.abs(v) - 1e-9 ? Math.sign(u) : 0; const y = x ? 0 : Math.sign(v); const odd = (n) => ((n % 2) + 2) % 2;
    let { q, r } = c;
    if (g.type === 'hex-pointy') { if (x) q += x; else if (y < 0) { q += odd(r); r -= 1; } else { q += odd(r) - 1; r += 1; } }
    else if (y) r += y; else if (x > 0) { r -= odd(q); q += 1; } else { r += 1 - odd(q); q -= 1; }
    const m = hexCenter(g, c.q, c.r); const n = hexCenter(g, q, r); const dx = n.x - m.x; const dy = n.y - m.y;
    return { x: on.x + dx, y: on.y + dy, dx, dy };
  }
  // (26 Dec 2026) one step of a phone's stick: the six ways are e, se, sw, w, nw, ne in rows and n, ne, se, s, sw, nw in
  // columns, by the map and not by a turned grid; the two ways a grid has not (up in rows) go left and right in turn
  const HEX_WAYS = { rows: { e: 0, se: 60, sw: 120, w: 180, nw: 240, ne: 300 }, cols: { se: 30, s: 90, sw: 150, nw: 210, n: 270, ne: 330 } };
  function hexGo(g0, at, way, size) {
    const g = hexUpright(g0); const W = HEX_WAYS[g.type === 'hex-flat' ? 'cols' : 'rows'];
    if (!Object.hasOwn(W, way)) { const d = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }; if (!Object.hasOwn(d, way)) return null; const p = hexStep(g0, at, ...d[way], size); return { x: p.x, y: p.y }; }
    const p = snap(g0, at.x, at.y, size); const a = (W[way] + g.angle) * D2R;
    return snap(g0, p.x + Math.cos(a) * g.size, p.y + Math.sin(a) * g.size, size);
  }
  // the whole-hex step nearest to a way on the map
  function hexShift(g, dx, dy) { const o = { ...g, ox: 0, oy: 0 }; const c = hexAt(o, dx, dy); return hexCenter(o, c.q, c.r); }
  // the nearest n places for tokens of a size round a point, none on a hex one of toks ({ x, y, size }) takes
  function hexFree(g, at, size, toks, n = 1) {
    const key = (c) => `${c.q},${c.r}`; const taken = new Set(); for (const t of toks) for (const c of hexesOf(g, t.x, t.y, t.size)) taken.add(key(c));
    const c0 = snap(g, at.x, at.y, size); const h = hexAt(g, c0.x, c0.y); const K = 12; const spots = [];
    for (let q = h.q - K; q <= h.q + K; q++) for (let r = h.r - K; r <= h.r + K; r++) {
      if (hexGap(q - h.q, r - h.r) > K) continue;
      for (const k of onCorner(g, size) ? [1 / 3, 2 / 3] : [0]) { const p = hexCenter(g, q + k, r + k); spots.push({ ...p, d: Math.hypot(p.x - c0.x, p.y - c0.y) }); }
    }
    const out = [];
    for (const p of spots.sort((a, b) => a.d - b.d)) {
      if (out.length >= n) break;
      const own = hexesOf(g, p.x, p.y, size); if (own.some((c) => taken.has(key(c)))) continue;
      own.forEach((c) => taken.add(key(c))); out.push({ x: p.x, y: p.y });
    }
    return out;
  }
  // the places of a size round a point, none farther than a hex's corner is from its middle: the one snap gives first
  function hexSpots(g, x, y, size) {
    const R = g.size / SQ3; const out = [snap(g, x, y, size)];
    for (let k = 0; k < 12; k++) {
      const a = (30 * k + (g.angle || 0)) * D2R; const p = snap(g, x + Math.cos(a) * R * 0.9, y + Math.sin(a) * R * 0.9, size);
      if (Math.hypot(p.x - x, p.y - y) < R * 1.05 && !out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < R * 0.1)) out.push(p);
    }
    return out;
  }
  // (Glinn, 25 Dec 2026: "the nearer of the two: a hex's middle or a corner") where a round area starts
  function hexPoint(g, x, y) { const a = snap(g, x, y, 1); const b = hexCorner(g, x, y); return Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : { x: b.x, y: b.y }; }

  // (26 Dec 2026) what the Walls tool snaps to on hexes: their corners and the middles of their sides round a point, the
  // nearest first. Each is worked out from its own two numbers, so it is always the very same point. k: how far it looks
  function hexMarks(g, x, y, k = 1) {
    const p = toAxial(g, x, y); const out = []; const put = (q, r) => { const m = hexCenter(g, q, r); out.push({ x: m.x, y: m.y, d: Math.hypot(m.x - x, m.y - y) }); };
    const q2 = Math.round(p.q * 2); const r2 = Math.round(p.r * 2); const q0 = Math.floor(p.q); const r0 = Math.floor(p.r);
    for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) {
      if ((q2 + i) % 2 || (r2 + j) % 2) put((q2 + i) / 2, (r2 + j) / 2); // (half-way between two middles; both whole: a hex's middle)
      put(q0 + i + 1 / 3, r0 + j + 1 / 3); put(q0 + i + 2 / 3, r0 + j + 2 / 3);
    }
    return out.sort((a, b) => a.d - b.d);
  }

  // (26 Dec 2026, from the ideas Glinn picked: auras on hexes count hexes) every hex at most n steps from the nearest one a token takes, and
  // the line round them. Kept while the token stays on its hexes: on its way it moves with every frame
  const auras = new Map();
  function hexAura(g, x, y, size, n) {
    const core = hexesOf(g, x, y, hexN(size) % 2 ? 1 : 2); const k = n + (hexN(size) % 2 ? (hexN(size) - 1) / 2 : hexN(size) / 2 - 1); // (a big token: its innermost hexes, and as many steps more)
    const key = [g.type, g.size, g.angle || 0, g.ox || 0, g.oy || 0, k, ...core.map((c) => `${c.q},${c.r}`)].join('|');
    let a = auras.get(key); if (a) return a;
    const c0 = core[0]; const cells = []; const has = new Set(); const K = k + 1;
    for (let q = c0.q - K; q <= c0.q + K; q++) for (let r = c0.r - K; r <= c0.r + K; r++) {
      if (!core.some((c) => hexGap(q - c.q, r - c.r) <= k)) continue;
      const m = hexCenter(g, q, r); has.add(`${q},${r}`); cells.push({ key: `${q},${r}`, q, r, cx: m.x, cy: m.y, poly: hexCorners(g, q, r) });
    }
    // the sides one after the other: a corner lies on whole numbers of half a hex and a sixth of a row's height
    const spot = (px, py) => { const { u, v } = toLocal(g, px, py); const [w, h] = g.type === 'hex-pointy' ? [u, v] : [v, u]; return `${Math.round((w * 2) / g.size)},${Math.round((h * 2 * SQ3) / g.size)}`; };
    const L = hexOutline(g, cells); const next = new Map(); for (let i = 0; i < L.length; i += 4) next.set(spot(L[i], L[i + 1]), i);
    const loop = []; for (let i = 0, c = 0; i !== undefined && c < L.length; c += 4) { loop.push(L[i], L[i + 1]); i = next.get(spot(L[i + 2], L[i + 3])); if (i === 0) break; }
    const mid = hexCenter(g, core.reduce((z, c) => z + c.q, 0) / core.length, core.reduce((z, c) => z + c.r, 0) / core.length);
    let R = 0; for (let i = 0; i < loop.length; i += 2) R = Math.max(R, Math.hypot(loop[i] - mid.x, loop[i + 1] - mid.y));
    a = { cells, has, loop, R }; auras.set(key, a); if (auras.size > 40) auras.delete(auras.keys().next().value);
    return a;
  }

  // ---------- cells (for drawing and for affected squares) ----------
  // Calls fn(cell) for every cell touching the map-space rectangle.
  // cell = { key, cx, cy, poly: [x0,y0,x1,y1,...] }
  function eachCell(g, minx, miny, maxx, maxy, fn) {
    const corners = [toLocal(g, minx, miny), toLocal(g, maxx, miny), toLocal(g, minx, maxy), toLocal(g, maxx, maxy)];
    const us = corners.map((c) => c.u); const vs = corners.map((c) => c.v);
    const u0 = Math.min(...us); const u1 = Math.max(...us); const v0 = Math.min(...vs); const v1 = Math.max(...vs);
    const s = g.size;
    if (!isHex(g)) {
      const i0 = Math.floor(u0 / s); const i1 = Math.ceil(u1 / s); const j0 = Math.floor(v0 / s); const j1 = Math.ceil(v1 / s);
      if ((i1 - i0) * (j1 - j0) > 40000) return;
      for (let i = i0; i < i1; i++) {
        for (let j = j0; j < j1; j++) {
          const p = [fromLocal(g, i * s, j * s), fromLocal(g, (i + 1) * s, j * s), fromLocal(g, (i + 1) * s, (j + 1) * s), fromLocal(g, i * s, (j + 1) * s)];
          const c = fromLocal(g, (i + 0.5) * s, (j + 0.5) * s);
          fn({ key: `${i},${j}`, cx: c.x, cy: c.y, poly: p.flatMap((q) => [q.x, q.y]) });
        }
      }
      return;
    }
    // hex: walk axial coordinates whose centres fall inside the padded local rectangle
    // (26 Dec 2026: row by row, only the hexes that are in it. It went over a slanted box several times as large, and the
    // grid vanished on a big map long before there were too many hexes)
    const pad = s; const h = (s * SQ3) / 2; const rows = g.type === 'hex-pointy';
    const [a0, a1, b0, b1] = rows ? [u0 - pad, u1 + pad, v0 - pad, v1 + pad] : [v0 - pad, v1 + pad, u0 - pad, u1 + pad]; // (a: along a row, b: from row to row)
    if (((a1 - a0) / s) * ((b1 - b0) / h) > 100000) return;
    for (let n = Math.ceil(b0 / h); n * h <= b1; n++) {
      for (let k = Math.ceil(a0 / s - n / 2); (k + n / 2) * s <= a1; k++) {
        const q = rows ? k : n; const r = rows ? n : k; const c = hexCenter(g, q, r);
        fn({ key: `${q},${r}`, cx: c.x, cy: c.y, poly: hexCorners(g, q, r) });
      }
    }
  }

  // Snap a token centre: odd sizes to cell centres, even sizes to square corners (on hexes: to a corner of three hexes).
  function snap(g, x, y, sizeCells = 1) {
    if (onCorner(g, sizeCells)) { const c = hexCorner(g, x, y); return { x: c.x, y: c.y }; }
    if (isHex(g)) { const E = 0.005 * g.size; const a = ((g.angle || 0) + 15) * D2R; const { q, r } = hexAt(g, x + E * Math.cos(a), y + E * Math.sin(a)); return hexCenter(g, q, r); } // (4.1: a hair to the right, between two sides, so that from a corner, kept to a thousandth, it is always the same hex)
    const { u, v } = toLocal(g, x, y);
    const s = g.size;
    const even = Math.round(sizeCells) % 2 === 0 && Math.round(sizeCells) === sizeCells;
    const f = (w) => (even ? Math.round(w / s) * s : (Math.floor(w / s) + 0.5) * s);
    return fromLocal(g, f(u), f(v));
  }

  // ---------- 5e area templates ----------
  const CONE_HALF = Math.atan(0.5); // a 5e cone is as wide as it is long
  const ftToIn = (g, ft) => (ft / 5) * g.size; // (feet: the lights' reaches, which stay in feet under every ruleset)
  // 5 Dec 2026 (rulesets): what one cell stands for in the game: 5 ft under D&D, 2 m under Cyberpunk RED. Area sizes,
  // the ruler and the phones' steps count in it. Each window sets it from the campaign's rules (fx-data.js RULES.grid).
  let UNIT = { cell: 5, unit: 'ft' };
  const setUnit = (u) => { if (u && Number(u.cell) > 0) UNIT = { cell: Number(u.cell), unit: String(u.unit || 'ft') }; };
  const unit = () => UNIT;
  const distToIn = (g, d) => (d / UNIT.cell) * g.size;
  // (8 Dec 2026, Glinn: "Rules + Grid = Scale") how many metres one square is: the game's (2 m under Cyberpunk RED,
  // 5 ft = 1.524 m under D&D and Pathfinder). Things with a real size (security pieces, vehicles, Traffic's cars,
  // Crowd's people) are drawn by it. (review 14 Dec 2026, point 12, Glinn: "we don't need to have this setting": a map's
  // own One square is gone; a grid.real an older map still has is not read, every map counts the game's square)
  const M_PER = { m: 1, ft: 0.3048 };
  const gameMetres = () => UNIT.cell * (M_PER[UNIT.unit] || 1);
  const metresPerCell = () => gameMetres();
  const squaresOf = (metres, g) => metres / metresPerCell(g);
  const dist = (d) => `${d} ${UNIT.unit}`;

  // (24 Dec 2026, a player's report) a square's sample points often lie exactly on a shape's edge, and rounding decided
  // whether they counted: a cone at 225° marked fewer squares than at 45°. A hair of room, so the edge always counts.
  const HAIR = 1e-9;
  // sp: { shape, x, y, angle, size, width }   tokenR: radius of the token an aura sits on (on hexes: at.size, its size)
  function template(g, sp, at, tokenR = 0) {
    const EDGE = isHex(g) ? Math.max(5e-4, 1e-3 * g.size) : HAIR; // (4.1: a hex's middle is no round number: more room than a place is rounded by)
    const ox = at ? at.x : sp.x; const oy = at ? at.y : sp.y;
    const a = (sp.angle || 0) * D2R;
    const dx = Math.cos(a); const dy = Math.sin(a);
    const L = distToIn(g, sp.size);
    let t;
    if (sp.shape === 'aura' && isHex(g)) {
      // (26 Dec 2026) whole hexes, counted from the token's own; its edge is theirs. The glow in it stays round, as far as the outermost corner (R)
      const corner = hexCorner(g, ox, oy); const size = (at && at.size) || (Math.hypot(corner.x - ox, corner.y - oy) < g.size * 0.05 ? 2 : 1); // (left behind by a token that is gone: as round the smallest that stands there)
      const { cells, has, loop, R } = hexAura(g, ox, oy, size, Math.floor(sp.size / UNIT.cell + 0.01));
      const xs = loop.filter((_, i) => i % 2 === 0); const ys = loop.filter((_, i) => i % 2 === 1);
      t = { kind: 'circle', cx: ox, cy: oy, R, origin: { x: ox, y: oy }, cells, loop,
        contains: (x, y) => { const c = hexAt(g, x, y); return has.has(`${c.q},${c.r}`); },
        bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    } else if (sp.shape === 'sphere' || sp.shape === 'cylinder' || sp.shape === 'aura') {
      const R = L + (sp.shape === 'aura' ? tokenR : 0);
      t = { kind: 'circle', cx: ox, cy: oy, R, origin: { x: ox, y: oy },
        contains: (x, y) => Math.hypot(x - ox, y - oy) <= R + EDGE,
        bbox: [ox - R, oy - R, ox + R, oy + R] };
    } else if (sp.shape === 'cone' && sp.cone === 'quarter') {
      // 5 Dec 2026: the Pathfinder 2e cone, a quarter circle: as far to each side as it reaches (45°), its far edge an arc
      const N = 16; const poly = [ox, oy];
      for (let i = 0; i <= N; i++) { const b = a - Math.PI / 4 + (i / N) * (Math.PI / 2); poly.push(ox + Math.cos(b) * L, oy + Math.sin(b) * L); }
      t = { kind: 'poly', poly, origin: { x: ox, y: oy }, quarter: true,
        contains: (x, y) => {
          const px = x - ox; const py = y - oy;
          const along = px * dx + py * dy;
          if (along <= 0 || px * px + py * py > L * L + EDGE) return false;
          return Math.abs(-px * dy + py * dx) <= along + EDGE;
        } };
    } else if (sp.shape === 'cone') {
      const hw = L * Math.tan(CONE_HALF);
      const p1 = { x: ox + dx * L - dy * hw, y: oy + dy * L + dx * hw };
      const p2 = { x: ox + dx * L + dy * hw, y: oy + dy * L - dx * hw };
      t = { kind: 'poly', poly: [ox, oy, p1.x, p1.y, p2.x, p2.y], origin: { x: ox, y: oy },
        contains: (x, y) => {
          const px = x - ox; const py = y - oy;
          const along = px * dx + py * dy;
          if (along <= 0 || along > L + EDGE) return false;
          const across = Math.abs(-px * dy + py * dx);
          return across <= along * Math.tan(CONE_HALF) + EDGE;
        } };
    } else if (sp.shape === 'line') {
      const W = distToIn(g, sp.width || UNIT.cell) / 2;
      const nx = -dy; const ny = dx;
      t = { kind: 'poly', origin: { x: ox, y: oy },
        poly: [ox + nx * W, oy + ny * W, ox + dx * L + nx * W, oy + dy * L + ny * W, ox + dx * L - nx * W, oy + dy * L - ny * W, ox - nx * W, oy - ny * W],
        contains: (x, y) => { const px = x - ox; const py = y - oy; const al = px * dx + py * dy; const ac = Math.abs(px * nx + py * ny); return al >= -EDGE && al <= L + EDGE && ac <= W + EDGE; } };
    } else { // cube: origin is the centre of one face, the cube extends along the angle
      const h = L / 2;
      const cx = ox + dx * h; const cy = oy + dy * h;
      const nx = -dy; const ny = dx;
      t = { kind: 'poly', origin: { x: ox, y: oy }, cx, cy,
        poly: [ox + nx * h, oy + ny * h, ox + dx * L + nx * h, oy + dy * L + ny * h, ox + dx * L - nx * h, oy + dy * L - ny * h, ox - nx * h, oy - ny * h],
        contains: (x, y) => { const px = x - cx; const py = y - cy; return Math.abs(px * dx + py * dy) <= h + EDGE && Math.abs(px * nx + py * ny) <= h + EDGE; } };
    }
    if (!t.bbox) {
      const xs = t.poly.filter((_, i) => i % 2 === 0); const ys = t.poly.filter((_, i) => i % 2 === 1);
      t.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    if (t.cx == null) { t.cx = (t.bbox[0] + t.bbox[2]) / 2; t.cy = (t.bbox[1] + t.bbox[3]) / 2; }
    t.extent = Math.max(t.bbox[2] - t.bbox[0], t.bbox[3] - t.bbox[1]);
    // typical size for effect details: a thin line gets small sparks, a big sphere big flames
    t.S = sp.shape === 'line' ? Math.min(L, distToIn(g, sp.width || UNIT.cell) * 5) : t.kind === 'circle' ? 2 * t.R : L;
    return t;
  }

  function tracePath(ctx, t) {
    ctx.beginPath();
    if (t.loop) { for (let i = 0; i < t.loop.length; i += 2) ctx.lineTo(t.loop[i], t.loop[i + 1]); ctx.closePath(); } else if (t.kind === 'circle') ctx.arc(t.cx, t.cy, t.R, 0, Math.PI * 2);
    else { ctx.moveTo(t.poly[0], t.poly[1]); for (let i = 2; i < t.poly.length; i += 2) ctx.lineTo(t.poly[i], t.poly[i + 1]); ctx.closePath(); }
  }

  const HEX_IN = [[1, 1], [4, 1], [1, 4], [2, 2], [7, 1], [4, 4], [1, 7], [5, 2], [2, 5]]; // (the middles of the nine small triangles of one of six, in ninths)
  // DMG rule: a square (or hex) is affected if at least half of it is covered.
  function affected(g, t) {
    if (t.cells) return t.cells; // (an aura on hexes has counted them)
    const out = [];
    const [x0, y0, x1, y1] = t.bbox;
    if (isHex(g)) { // (4.1) counted in its six triangles, alike on every side: a square lattice let hexes equally far away differ
      eachCell(g, x0, y0, x1, y1, (cell) => {
        const P = cell.poly; let hit = 0;
        for (let i = 0; i < 12; i += 2) {
          const ax = (P[i] - cell.cx) / 9; const ay = (P[i + 1] - cell.cy) / 9; const bx = (P[(i + 2) % 12] - cell.cx) / 9; const by = (P[(i + 3) % 12] - cell.cy) / 9;
          for (const [k, l] of HEX_IN) if (t.contains(cell.cx + ax * k + bx * l, cell.cy + ay * k + by * l)) hit++;
        }
        if (hit >= 27) out.push(cell);
      });
      return out;
    }
    eachCell(g, x0, y0, x1, y1, (cell) => {
      // sample a 5x5 lattice spanning the cell's polygon bounding box, keep only points inside the cell
      const xs = cell.poly.filter((_, i) => i % 2 === 0); const ys = cell.poly.filter((_, i) => i % 2 === 1);
      const bx0 = Math.min(...xs); const bx1 = Math.max(...xs); const by0 = Math.min(...ys); const by1 = Math.max(...ys);
      let inCell = 0; let hit = 0;
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 6; j++) {
          const x = bx0 + ((i + 0.5) / 6) * (bx1 - bx0); const y = by0 + ((j + 0.5) / 6) * (by1 - by0);
          if (!pointInPoly(cell.poly, x, y)) continue;
          inCell++;
          if (t.contains(x, y)) hit++;
        }
      }
      if (inCell && hit / inCell >= 0.5) out.push(cell);
    });
    return out;
  }

  function pointInPoly(poly, x, y) {
    let inside = false;
    for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
      const xi = poly[i]; const yi = poly[i + 1]; const xj = poly[j]; const yj = poly[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // Distance between two points in the game's unit (ft: the number, unit: its name), counted the 5e way. Ends snap to
  // cell centres unless `free`. rule: 'phb' (every diagonal step is one cell), 'dmg' (5-10-5), 'real' (straight line)
  function measure(g, a, b, rule = 'phb', free = false) {
    const C = UNIT.cell; const u = UNIT.unit;
    if (isHex(g)) {
      const A = hexAt(g, a.x, a.y); const B = hexAt(g, b.x, b.y);
      const dq = B.q - A.q; const dr = B.r - A.r;
      const steps = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
      return { ft: steps * C, unit: u, cells: steps, a: free ? a : hexCenter(g, A.q, A.r), b: free ? b : hexCenter(g, B.q, B.r) };
    }
    const sa = free ? a : snap(g, a.x, a.y, 1); const sb = free ? b : snap(g, b.x, b.y, 1);
    const la = toLocal(g, sa.x, sa.y); const lb = toLocal(g, sb.x, sb.y);
    const du = Math.abs(lb.u - la.u) / g.size; const dv = Math.abs(lb.v - la.v) / g.size;
    if (rule === 'real') { const c = Math.hypot(du, dv); return { ft: Math.round(c * C), unit: u, cells: c, a: sa, b: sb }; }
    const nu = Math.round(du); const nv = Math.round(dv);
    const diag = Math.min(nu, nv); const straight = Math.max(nu, nv) - diag;
    const cells = rule === 'dmg' ? straight + diag + Math.floor(diag / 2) : straight + diag;
    return { ft: cells * C, unit: u, cells, a: sa, b: sb };
  }

  // ---------- Beta 3.11: what one grid cell stands for, and routes counted in cells ----------
  // grid.unit = { n, name }: one cell is n of that ("1 day of travel", "6 miles"). A number of cells in words:
  // "17 days of travel". The name is given for one; for several its first word is made plural.
  const PLURAL = { foot: 'feet', Foot: 'Feet' };
  function plural(name) {
    const m = /^(\S+)(.*)$/.exec(String(name || '').trim());
    if (!m) return '';
    const w = m[1];
    if (PLURAL[w]) return PLURAL[w] + m[2];
    if (w.length <= 2 || /[^a-zA-Z]$/.test(w) || /s$/i.test(w) && !/ss$/i.test(w)) return w + m[2]; // (km, mi, "5-ft", already plural)
    if (/(ss|x|ch|sh)$/i.test(w)) return `${w}es${m[2]}`;
    if (/[^aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies${m[2]}`;
    return `${w}s${m[2]}`;
  }
  const tidy = (v) => String(Math.round(v * 100) / 100);
  function unitLabel(g, cells) {
    const u = g && g.unit;
    if (!u || !u.name) { const what = isHex(g || {}) ? 'hex' : 'square'; return `${tidy(cells)} ${cells === 1 ? what : plural(what)}`; }
    const v = Math.round(cells * u.n * 100) / 100;
    return `${tidy(v)} ${v === 1 ? u.name : plural(u.name)}`;
  }
  // a route's length in cells: from point to point, counted like the ruler (hexes: steps from hex to hex)
  function routeCells(g, pts) {
    let n = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) n += measure(g, { x: pts[i], y: pts[i + 1] }, { x: pts[i + 2], y: pts[i + 3] }, 'phb', false).cells;
    return n;
  }
  const routeLabel = (g, m) => (m && m.pts && m.pts.length >= 4 ? unitLabel(g, routeCells(g, m.pts)) : '');
  // (audit YP19) on a world map a length means something once a cell stands for something, or the grid is shown
  const counts = (g) => !!g && (!!(g.unit && g.unit.name) || !!g.show);
  const atlasRouteLabel = (g, m) => (counts(g) ? routeLabel(g, m) : '');

  // 4.10: how big a token's picture is drawn, as a share of the squares it takes (Options → Tokens: one value per 5e size,
  // sizes in between lie between them), times its own adjustment (l.pic). The token still takes its squares.
  const PIC_DEFAULT = { tiny: 1.2, medium: 1.3, large: 1.15, huge: 1.1, garg: 1.05 };
  const PIC_STEPS = [[0.5, 'tiny'], [1, 'medium'], [2, 'large'], [3, 'huge'], [4, 'garg']];
  function tokenPic(size, pic, own) {
    const P = { ...PIC_DEFAULT, ...(pic || {}) };
    const s = Number(size) || 1;
    let k = P.garg;
    if (s <= PIC_STEPS[0][0]) k = P.tiny;
    else {
      for (let i = 1; i < PIC_STEPS.length; i++) {
        const [s1, k1] = PIC_STEPS[i];
        if (s <= s1) { const [s0, k0] = PIC_STEPS[i - 1]; k = P[k0] + ((s - s0) / (s1 - s0)) * (P[k1] - P[k0]); break; }
      }
    }
    return k * (Number(own) > 0 ? Number(own) : 1);
  }
  return { isHex, hexFlat, hexCell, onCorner, hexesOf, hexWord, hexOutline, hexSteps, hexStep, hexUpright, hexGo, hexShift, hexFree, hexSpots, hexPoint, hexMarks, tokenSpan, toLocal, fromLocal, hexAt, hexCenter, hexCorners, eachCell, snap, template, tracePath, affected, ftToIn, distToIn, setUnit, unit, dist, gameMetres, metresPerCell, squaresOf, pointInPoly, measure, D2R, tokenPic, PIC_DEFAULT, plural, unitLabel, routeCells, routeLabel, atlasRouteLabel, counts };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Geom; // (Prototype 1: the main process steps tokens on the grid too)
