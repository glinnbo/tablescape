// (9 Dec 2026, Glinn: "moving traffic in neon city would be one of my most wanted") Streets far below. (9 Dec 2026,
// Glinn: "The traffic Below doesn't work, it's too messy") Drop's streets run straight along the grid, as a city's do:
// lines across the map where the painted gaps leave room for a street (the longest first, better along the buildings),
// at least MINSP squares apart, cut where a building stands in the way, crossings where they meet; the asphalt only as
// wide as its lanes (one or two each way, one way in a narrow gap, an alley none), the rest pavement and open square.
// The Ground's city round the map (living.js groundField) is laid out straight already: its lanes are thinned to their
// middle lines (build). Cars drive them: each keeps its lane, follows the car ahead, stops at a crossing's red light
// (opposite streets green together, the pairs in turn, ARM seconds each), turns there (right from the outer lane; left
// from the inner, only where no street goes straight on across: none waits in the box for a gap), comes back at a dead
// end and drives off past the map's edge (others come in there). The street plan (asphalt, markings, crossings) and the
// street lamps are drawn here as pictures; the engine (living.js) draws the plan far below, lit, with the cars on it.
// The AVs over a cyber city fly the same streets, higher up. Each screen drives its own cars (they are not quite the
// same on the GM screen and the TV).
//   Streets.buildGrid(open, w, h, cs, ox, oy) (Drop's) and Streets.build (the Ground's): open (1 where the ground is
//   open, a grid w × h, cs squares a cell, its corner at ox, oy in squares) → a network, or null when there is no street
// (10 Dec 2026, Glinn: "a version of the busy streets that also includes ... people walking around. Just the same as ...
// the crowd effect") People on the pavements (stepPeople): each keeps to its side of a street at its own distance from
// the kerb, at a crossing turns the corner, goes straight on over the street ahead or crosses its own, at the zebra and
// only on its walk light (the cars on that street have red, none is near); a car waits while anyone is on the zebra it
// would drive over. They come back at a dead end and walk off past the map's edge (others come in there). Their looks
// are Crowd's walkers, LOOKS of them in FRAMES steps (living.js bakes them; TALL: each look's height)
'use strict';
const Streets = (() => {
  const LW = 1.6; // a lane, squares
  const SIDE = 0.9; // the pavement
  const ARM = 9; // the lights: opposite streets into a crossing green together, the pairs in turn, this many seconds each (the last 1.6 s all red)
  const WAIT = 20; // (a car that has waited this long to get into the lane it wants is let in first)
  const SLOT = 6; // a car's room on a lane, squares (how many fit)
  const PX = 16; // the plan: dots a square
  // the cars (security/: top-down pictures, the front down) and how long each is (metres; a square is 1.5 m)
  const CARS = [['veh-taxi', 4.6], ['veh-hatch', 4.0], ['veh-coupe', 4.5], ['veh-muscle', 5.0], ['veh-van', 5.8], ['veh-patrol', 4.9], ['veh-pickup', 5.6], ['veh-exec', 5.4]];
  const AV = ['veh-av', 7.5];
  const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

  // ---- the gaps thinned to their middle line (Zhang and Suen); beyond the grid is closed here
  function thin(a, w, h) {
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x]);
    const del = [];
    for (let guard = 0; guard < 400; guard++) {
      let changed = false;
      for (let pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (!a[y * w + x]) continue;
          const p2 = at(x, y - 1); const p3 = at(x + 1, y - 1); const p4 = at(x + 1, y); const p5 = at(x + 1, y + 1);
          const p6 = at(x, y + 1); const p7 = at(x - 1, y + 1); const p8 = at(x - 1, y); const p9 = at(x - 1, y - 1);
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A = (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) + (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0);
          if (A !== 1) continue;
          if (pass === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          del.push(y * w + x);
        }
        for (const i of del) a[i] = 0;
        if (del.length) changed = true;
      }
      if (!changed) break;
    }
  }
  // how far each open cell is from the nearest closed one (cells; beyond the grid: open)
  function dist(open, w, h) {
    const BIG = 1e6; const d = new Float32Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = open[i] ? BIG : 0;
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? BIG : d[y * w + x]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414); }
    return d;
  }
  // a line through points, fewer points where it runs straight (Ramer, Douglas, Peucker)
  function simplify(P, tol) {
    if (P.length < 3) return P.slice();
    const keep = new Uint8Array(P.length); keep[0] = 1; keep[P.length - 1] = 1;
    const st = [[0, P.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); const [ax, ay] = P[a]; const [bx, by] = P[b]; const L = Math.hypot(bx - ax, by - ay) || 1e-9;
      let far = -1; let fd = tol;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - P[i][1]) - (ax - P[i][0]) * (by - ay)) / L; if (d > fd) { fd = d; far = i; } }
      if (far > 0) { keep[far] = 1; st.push([a, far], [far, b]); }
    }
    return P.filter((_, i) => keep[i]);
  }
  const hash = (n) => { let x = Math.imul(n | 0, 0x9e3779b1) ^ 0x5bd1e995; x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; return (x >>> 0) / 4294967296; };

  // ---- a line of the network: its points (squares), how long, where along it each point is
  function line(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, len: cum[cum.length - 1] };
  }
  // the point s along a line (from its start), its direction
  function at(Ln, s) {
    const { pts, cum } = Ln; const n = pts.length;
    if (s <= 0) { const dx = pts[1][0] - pts[0][0]; const dy = pts[1][1] - pts[0][1]; const l = Math.hypot(dx, dy) || 1; return [pts[0][0] + (dx / l) * s, pts[0][1] + (dy / l) * s, dx / l, dy / l]; }
    let i = 1; while (i < n - 1 && cum[i] < s) i++;
    const dx = pts[i][0] - pts[i - 1][0]; const dy = pts[i][1] - pts[i - 1][1]; const l = Math.hypot(dx, dy) || 1; const u = s - cum[i - 1];
    return [pts[i - 1][0] + (dx / l) * u, pts[i - 1][1] + (dy / l) * u, dx / l, dy / l];
  }

  function build(open0, w0, h0, cs, ox0, oy0) {
    const t0 = performance.now();
    // the grid widened by a margin: past the picture's edge the ground goes on as at the edge (as the walls do)
    const P = Math.ceil(10 / cs); const w = w0 + 2 * P; const h = h0 + 2 * P; const ox = ox0 - P * cs; const oy = oy0 - P * cs;
    const open = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { const yy = Math.min(h0 - 1, Math.max(0, y - P)); for (let x = 0; x < w; x++) open[y * w + x] = open0[yy * w0 + Math.min(w0 - 1, Math.max(0, x - P))] ? 1 : 0; }
    const D = dist(open, w, h);
    const S = open.slice(); thin(S, w, h);
    const cx = (i) => ox + ((i % w) + 0.5) * cs; const cy = (i) => oy + (Math.floor(i / w) + 0.5) * cs;
    // m-adjacency: a diagonal step only where no square step goes round the same corner
    const nbs = (i) => {
      const x = i % w; const y = (i - x) / w; const out = [];
      for (const [dx, dy] of N8) {
        const X = x + dx; const Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || !S[Y * w + X]) continue;
        if (dx && dy && (S[y * w + X] || S[Y * w + x])) continue;
        out.push(Y * w + X);
      }
      return out;
    };
    const deg = new Uint8Array(w * h); const cells = [];
    for (let i = 0; i < w * h; i++) if (S[i]) { deg[i] = nbs(i).length; cells.push(i); }
    if (!cells.length) return null;
    // the nodes: ends and crossings (neighbouring crossing cells are one crossing)
    const nodeOf = new Int32Array(w * h).fill(-1); const nodes = [];
    for (const i of cells) {
      if (deg[i] === 2 || nodeOf[i] >= 0) continue;
      const id = nodes.length; const nd = { id, cells: [], arms: [] }; nodes.push(nd);
      const st = [i]; nodeOf[i] = id;
      while (st.length) { const c = st.pop(); nd.cells.push(c); if (deg[c] >= 3) for (const n of nbs(c)) if (deg[n] >= 3 && nodeOf[n] < 0) { nodeOf[n] = id; st.push(n); } }
      nd.x = nd.cells.reduce((a, c) => a + cx(c), 0) / nd.cells.length; nd.y = nd.cells.reduce((a, c) => a + cy(c), 0) / nd.cells.length;
    }
    // the lines between them
    const edges = []; const seen = new Set(); const used = new Uint8Array(w * h);
    const trace = (a, b, loop) => {
      const path = [a, b]; let prev = a; let cur = b; used[b] = 1;
      for (let k = 0; k < w * h; k++) {
        if (nodeOf[cur] >= 0 && !loop) break;
        const nx = nbs(cur).filter((n) => n !== prev && !(path.length > 2 && n === path[path.length - 3]));
        if (!nx.length) break;
        const n = nx[0]; if (loop && n === a) { path.push(n); break; }
        prev = cur; cur = n; path.push(n); used[n] = 1;
      }
      return path;
    };
    for (const nd of nodes) for (const c of nd.cells) for (const n of nbs(c)) {
      if (nodeOf[n] === nd.id) continue;
      const k = `${c}>${n}`; if (seen.has(k)) continue; seen.add(k);
      const path = trace(c, n, false); const end = path[path.length - 1];
      if (path.length >= 2) seen.add(`${end}>${path[path.length - 2]}`);
      if (nodeOf[end] < 0) continue;
      edges.push({ a: nd.id, b: nodeOf[end], cells: path });
    }
    for (const i of cells) { // (rings with no crossing on them)
      if (used[i] || nodeOf[i] >= 0) continue;
      const n0 = nbs(i)[0]; if (n0 === undefined) continue;
      const path = trace(i, n0, true); used[i] = 1;
      const id = nodes.length; nodes.push({ id, cells: [i], arms: [], x: cx(i), y: cy(i) }); nodeOf[i] = id;
      edges.push({ a: id, b: id, cells: path });
    }
    for (const e of edges) {
      e.ws = e.cells.map((c) => D[c] * cs); // (how wide the gap is, half, along it)
      const ds = e.ws.slice().sort((p, q) => p - q);
      e.hw = ds[Math.floor(ds.length / 2)] || 0;
      e.raw = e.cells.map((c) => [cx(c), cy(c)]); e.raw[0] = [nodes[e.a].x, nodes[e.a].y]; e.raw[e.raw.length - 1] = [nodes[e.b].x, nodes[e.b].y];
      e.len0 = e.raw.length * cs; e.dead = false;
    }
    // short spurs to an end (the corners of a gap's end) go; a node left with two lines joins them
    const nearEdge = (nd) => nd.x < ox0 - 2 || nd.y < oy0 - 2 || nd.x > ox0 + w0 * cs + 2 || nd.y > oy0 + h0 * cs + 2;
    const degOf = (id) => edges.reduce((a, e) => a + (e.dead ? 0 : (e.a === id ? 1 : 0) + (e.b === id ? 1 : 0)), 0);
    for (let round = 0; round < 3; round++) {
      for (const e of edges) {
        if (e.dead || e.a === e.b) continue;
        const da = degOf(e.a); const db = degOf(e.b);
        const spur = (da === 1 && db >= 3 && !nearEdge(nodes[e.a])) || (db === 1 && da >= 3 && !nearEdge(nodes[e.b]));
        const outer = (da === 1 && db >= 3 && nearEdge(nodes[e.a]) && e.len0 < Math.max(3, 1.6 * e.hw)) || (db === 1 && da >= 3 && nearEdge(nodes[e.b]) && e.len0 < Math.max(3, 1.6 * e.hw));
        if ((spur && e.len0 < Math.max(3, 1.6 * e.hw)) || outer) e.dead = true;
      }
      for (const nd of nodes) {
        const mine = edges.filter((e) => !e.dead && e.a !== e.b && (e.a === nd.id || e.b === nd.id));
        if (mine.length !== 2 || degOf(nd.id) !== 2) continue;
        const [e1, e2] = mine; const f1 = e1.b === nd.id; const f2 = e2.a === nd.id;
        const r1 = f1 ? e1.raw : e1.raw.slice().reverse(); const r2 = f2 ? e2.raw : e2.raw.slice().reverse();
        const w1 = f1 ? e1.ws : e1.ws.slice().reverse(); const w2 = f2 ? e2.ws : e2.ws.slice().reverse();
        const o1 = f1 ? e1.a : e1.b; const o2 = f2 ? e2.b : e2.a;
        if (o1 === nd.id || o2 === nd.id) continue;
        e1.raw = r1.concat(r2.slice(1)); e1.ws = w1.concat(w2.slice(1)); e1.a = o1; e1.b = o2; e1.len0 += e2.len0; e1.hw = (e1.hw + e2.hw) / 2; e2.dead = true;
      }
    }
    return finish(edges, nodes, { cs, ox0, oy0, w0, h0, ox, oy, w, h, t0 });
  }

  // ---- (9 Dec 2026) Drop's streets: straight along the grid, placed where the gaps are. Lines across the map, picked
  // one after another where a street fits the longest (better between buildings or along one), at least MINSP apart (a
  // car's length and more between two crossings: none waits in the one behind it); cut where a building is in the way;
  // a T where one ends just short of another; crossings where they meet; short dead ends go
  function buildGrid(open0, w0, h0, cs, ox0, oy0, opts) {
    const t0 = performance.now(); const O = opts || {};
    const P = Math.ceil(10 / cs); const w = w0 + 2 * P; const h = h0 + 2 * P; const ox = ox0 - P * cs; const oy = oy0 - P * cs;
    const open = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { const yy = Math.min(h0 - 1, Math.max(0, y - P)); for (let x = 0; x < w; x++) open[y * w + x] = open0[yy * w0 + Math.min(w0 - 1, Math.max(0, x - P))] ? 1 : 0; }
    const D = dist(open, w, h);
    const Dc = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 99 : Math.min(99, D[j * w + i] * cs));
    const Dsq = (x, y) => { // (between the cells' middles)
      const fx = (x - ox) / cs - 0.5; const fy = (y - oy) / cs - 0.5; const i = Math.floor(fx); const j = Math.floor(fy); const u = fx - i; const v = fy - j;
      const a = Dc(i, j); const b = Dc(i + 1, j); const c = Dc(i, j + 1); const d = Dc(i + 1, j + 1);
      if (Math.min(a, b, c, d) <= 0) return 0;
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    };
    const X0 = ox0; const X1 = ox0 + w0 * cs; const Y0 = oy0; const Y1 = oy0 + h0 * cs;
    const MINSP = O.minsp || 14; const NEED = 2.3; const MAXN = O.maxn || 2; const STEP = 0.5;
    const nodes = []; const edges = [];
    const nearEdge = (nd) => nd.x < ox0 - 2 || nd.y < oy0 - 2 || nd.x > ox0 + w0 * cs + 2 || nd.y > oy0 + h0 * cs + 2;
    // the lines of one way (horiz: streets along x, at a y)
    const pickLines = (horiz) => {
      const A0 = horiz ? Y0 : X0; const A1 = horiz ? Y1 : X1; const B0 = horiz ? X0 : Y0; const B1 = horiz ? X1 : Y1;
      const cand = [];
      for (let a = A0 + 0.5; a <= A1 - 0.5 + 1e-6; a += STEP) {
        let sc = 0; let run = 0; let runSc = 0;
        const end = () => { if (run >= 6) sc += runSc; run = 0; runSc = 0; };
        for (let b = B0 + STEP / 2; b < B1; b += STEP) {
          const x = horiz ? b : a; const y = horiz ? a : b; const d = Dsq(x, y);
          if (d < NEED) { end(); continue; }
          const near = (sg) => { for (let r = 0.5; r <= 8; r += 0.5) if (Dsq(horiz ? x : x + sg * r, horiz ? y + sg * r : y) <= 0.01) return 1; return 0; };
          run += STEP; runSc += STEP * (1 + 0.5 * near(-1) + 0.5 * near(1)) * (0.8 + 0.2 * Math.min(d, 6) / 6);
        }
        end();
        cand.push({ a, sc });
      }
      const out = [];
      const minSc = 8;
      for (;;) {
        let best = null; for (const c of cand) if (!c.used && (!best || c.sc > best.sc + 1e-9)) best = c;
        if (!best || best.sc < minSc) break;
        out.push(best.a); for (const c of cand) if (Math.abs(c.a - best.a) < MINSP) c.used = true;
      }
      return out.sort((p, q) => p - q);
    };
    const HL = pickLines(true); const VL = pickLines(false);
    // each line's open runs over the whole box (with the margin): where a street fits
    const runsOf = (horiz, a) => {
      const B0 = horiz ? ox : oy; const B1 = horiz ? ox + w * cs : oy + h * cs; const out = []; let s = null;
      for (let b = B0 + STEP / 2; b < B1; b += STEP) {
        const ok = Dsq(horiz ? b : a, horiz ? a : b) >= NEED;
        if (ok && s === null) s = b - STEP / 2; if (!ok && s !== null) { out.push([s, b - STEP / 2]); s = null; }
      }
      if (s !== null) out.push([s, B1]);
      return out.filter(([p, q]) => q - p >= 3);
    };
    const L = [];
    for (const y of HL) for (const r of runsOf(true, y)) L.push({ horiz: true, a: y, r: r.slice() });
    for (const x of VL) for (const r of runsOf(false, x)) L.push({ horiz: false, a: x, r: r.slice() });
    // a run that ends just short of a line across it reaches it (a T)
    for (const l of L) for (const m of L) {
      if (m.horiz === l.horiz || l.a < m.r[0] || l.a > m.r[1]) continue;
      if (m.a < l.r[0] && l.r[0] - m.a < 2.5) l.r[0] = m.a; if (m.a > l.r[1] && m.a - l.r[1] < 2.5) l.r[1] = m.a;
    }
    // the crossings, the ends; each run cut at them
    const key = (x, y) => `${x.toFixed(2)},${y.toFixed(2)}`; const at2 = new Map();
    const node = (x, y) => { const k = key(x, y); if (at2.has(k)) return at2.get(k); const id = nodes.length; nodes.push({ id, x, y, cells: [] }); at2.set(k, id); return id; };
    for (const l of L) {
      const stops = [l.r[0], l.r[1]];
      for (const m of L) if (m.horiz !== l.horiz && m.a >= l.r[0] - 1e-6 && m.a <= l.r[1] + 1e-6 && l.a >= m.r[0] - 1e-6 && l.a <= m.r[1] + 1e-6) stops.push(m.a);
      const S2 = [...new Set(stops.map((v) => Math.round(v * 100) / 100))].sort((p, q) => p - q);
      for (let i = 0; i + 1 < S2.length; i++) {
        const p = S2[i]; const q = S2[i + 1]; if (q - p < 0.5) continue;
        const A = l.horiz ? [p, l.a] : [l.a, p]; const B = l.horiz ? [q, l.a] : [l.a, q];
        const raw = []; for (let s = p; s < q; s += cs) raw.push(l.horiz ? [s, l.a] : [l.a, s]); raw.push(B);
        // how wide: the least room along it (not near its ends: there the streets across make room)
        let lo = 99; for (let s = p + 3; s <= q - 3; s += STEP) lo = Math.min(lo, Dsq(l.horiz ? s : l.a, l.horiz ? l.a : s));
        if (lo === 99) lo = Math.min(Dsq(A[0], A[1]), 99);
        edges.push({ a: node(A[0], A[1]), b: node(B[0], B[1]), raw, lo, len0: q - p, horiz: l.horiz, line: l.a, dead: false });
      }
    }
    // short dead ends go (again, as others go)
    const degOf = (id) => edges.reduce((a, e) => a + (e.dead ? 0 : (e.a === id ? 1 : 0) + (e.b === id ? 1 : 0)), 0);
    for (let round = 0; round < 4; round++) for (const e of edges) {
      if (e.dead) continue; const da = degOf(e.a); const db = degOf(e.b);
      const deadA = da === 1 && !nearEdge(nodes[e.a]); const deadB = db === 1 && !nearEdge(nodes[e.b]);
      if ((deadA || deadB) && e.len0 < (O.stub || 9)) e.dead = true;
      if (deadA && deadB) e.dead = true; // (a piece on its own)
    }
    // a corner of two (no crossing): the two join into one street
    for (const nd of nodes) {
      const mine = edges.filter((e) => !e.dead && (e.a === nd.id || e.b === nd.id));
      if (mine.length !== 2 || mine[0].horiz !== mine[1].horiz) continue;
      const [e1, e2] = mine; const f1 = e1.b === nd.id; const f2 = e2.a === nd.id;
      const r1 = f1 ? e1.raw : e1.raw.slice().reverse(); const r2 = f2 ? e2.raw : e2.raw.slice().reverse();
      e1.raw = r1.concat(r2.slice(1)); e1.a = f1 ? e1.a : e1.b; e1.b = f2 ? e2.b : e2.a; e1.len0 += e2.len0; e1.lo = Math.min(e1.lo, e2.lo); e2.dead = true;
    }
    // its lanes, by the room: the asphalt just as wide as its lanes, the rest pavement
    const lanesOfRoom = (lo) => (lo < NEED ? -1 : Math.max(1, Math.min(MAXN, Math.floor((lo - SIDE - 0.25) / LW))));
    for (const e of edges) {
      if (e.dead) continue; const n = lanesOfRoom(e.lo);
      const H = n < 0 ? 1.1 : n * LW + 0.25; // (the asphalt's half: the crossings as big as the streets, the pavement outside)
      e.ws = e.raw.map(() => H); e.hw = H; e.n = n;
    }
    const net = finish(edges, nodes, { cs, ox0, oy0, w0, h0, ox, oy, w, h, t0 }); if (net) net.grid = true; // (its widths are the asphalt's, the pavement outside)
    return net;
  }

  // the end both builders share: the streets from the lines left (e.n: its lanes, when the builder knew them; e.ws: the
  // asphalt's half then, the pavement outside it), the crossings, the lanes
  function finish(edges, nodes, G) {
    const { cs, ox0, oy0, w0, h0, ox, oy, w, h, t0 } = G;
    const nearEdge = (nd) => nd.x < ox0 - 2 || nd.y < oy0 - 2 || nd.x > ox0 + w0 * cs + 2 || nd.y > oy0 + h0 * cs + 2;
    const live = edges.filter((e) => !e.dead && e.len0 >= 1.5);
    if (!live.length) return null;
    // the streets: their lines, how many lanes (an alley none, one way, or each way)
    // (its width: along it, smoothed; for its lanes the narrower part of its middle stretch counts, the crossings at its
    // ends are wider)
    const lanesOf = (hw) => (hw < 1.3 ? 0 : hw < 2.3 ? -1 : Math.max(1, Math.min(3, Math.round((hw - SIDE - 0.5) / LW))));
    const ST = live.map((e, i) => {
      const pts = simplify(e.raw, 0.35 * Math.max(1, cs * 2));
      const n = e.ws.length; const R = Math.max(1, Math.round(2 / cs)); const ws = e.ws.map((_, j) => { const a = e.ws.slice(Math.max(0, j - R), j + R + 1).sort((p, q) => p - q); return a[a.length >> 1]; });
      const mid = n >= 6 ? ws.slice(Math.floor(n * 0.15), Math.ceil(n * 0.85)) : ws.slice(); mid.sort((p, q) => p - q);
      const hw = mid[Math.floor(mid.length * 0.35)] || e.hw;
      const endW = (end) => { const k0 = Math.round(2 / cs); const k1 = Math.round(6 / cs); const a = (end ? ws.slice().reverse() : ws).slice(k0, k1).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : hw; };
      const L = line(pts);
      return { id: i, a: e.a, b: e.b, hw: e.n != null ? hw + SIDE : hw, ws, s0: 0, raw: L.len, wA: endW(0), wB: endW(1), n: e.n != null ? e.n : lanesOf(hw), L, lanes: [] };
    });
    const N = nodes.map((nd) => ({ id: nd.id, x: nd.x, y: nd.y, arms: [], exit: nearEdge(nd), r: 0, off: hash(nd.id + 7) }));
    for (const st of ST) {
      // past the picture's edge: the street goes straight on, out of sight (its end there is where cars come and go)
      for (const end of [0, 1]) {
        const nd = N[end ? st.b : st.a];
        if (!nd.exit || st.a === st.b) continue;
        const pts = st.L.pts; const p = end ? pts[pts.length - 1] : pts[0];
        const dx = p[0] < ox0 ? -1 : p[0] > ox0 + w0 * cs ? 1 : 0; const dy = dx ? 0 : p[1] < oy0 ? -1 : p[1] > oy0 + h0 * cs ? 1 : 0;
        if (!dx && !dy) continue;
        const q = [p[0] + dx * 40, p[1] + dy * 40];
        st.L = line(end ? pts.concat([q]) : [q].concat(pts)); nd.x = q[0]; nd.y = q[1]; nd.far = true; if (!end) st.s0 += 40;
      }
    }
    for (const st of ST) {
      const L = st.L; const n = L.pts.length;
      const away = (end) => { const p = at(L, end ? L.len - Math.min(2, L.len / 2) : Math.min(2, L.len / 2)); const q = end ? L.pts[n - 1] : L.pts[0]; const dx = p[0] - q[0]; const dy = p[1] - q[1]; const l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
      N[st.a].arms.push({ st: st.id, end: 0, dir: away(0) }); N[st.b].arms.push({ st: st.id, end: 1, dir: away(1) });
    }
    // a crossing: how far its box reaches along each street (as wide as the streets across it are there); its arms
    // round it, opposite ones green together (a phase each pair, and each arm with none across), the phases in turn
    for (const nd of N) {
      const A = nd.arms; if (!A.length) continue;
      for (const a of A) {
        let r = 1.2;
        for (const b of A) { if (b === a) continue; const x = Math.abs(a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0]); if (x < 0.35) continue; const st = ST[b.st]; r = Math.max(r, (b.end ? st.wB : st.wA) / Math.max(0.5, x)); }
        a.r = r + 0.3;
      }
      if (A.length >= 3) {
        A.sort((p, q) => Math.atan2(p.dir[1], p.dir[0]) - Math.atan2(q.dir[1], q.dir[0]));
        let k = 0; for (const a of A) a.k = -1;
        for (const a of A) { if (a.k >= 0) continue; a.k = k; const o = A.find((b) => b.k < 0 && a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] < -0.7); if (o) o.k = k; k++; }
        nd.cross = true; nd.cyc = ARM * k; nd.off *= nd.cyc;
      }
      nd.r = Math.max(...A.map((a) => a.r));
    }
    // the lanes: each way of a street (forward from a to b, back), on the right; one way: in the middle
    const lanes = [];
    for (const st of ST) {
      if (!st.n) continue;
      const dirs = st.n < 0 ? [hash(st.id * 3 + 1) < 0.5 ? 1 : -1] : [1, -1];
      if (st.n < 0 && (N[st.a].arms.length === 1 && !N[st.a].far || N[st.b].arms.length === 1 && !N[st.b].far)) dirs.push(-dirs[0]); // (a dead end: both ways, to turn there)
      const k = st.n < 0 ? (dirs.length > 1 ? 1 : 1) : st.n;
      for (const d of dirs) for (let i = 0; i < k; i++) {
        const off = st.n < 0 && dirs.length === 1 ? 0 : (i + 0.5) * LW * (st.n < 0 ? 0.6 : 1);
        const ln = { id: lanes.length, st: st.id, d, i, off, len: st.L.len, from: d > 0 ? st.a : st.b, to: d > 0 ? st.b : st.a, cars: [] };
        lanes.push(ln); st.lanes.push(ln.id);
      }
    }
    if (!lanes.length) return null;
    const net = { ST, N, lanes, ox, oy, w: w * cs, h: h * cs, ms: 0, cars: [], fly: [], seed: 1, cap: 0 };
    net.cap = lanes.reduce((a, l) => a + Math.max(0, l.len - 6) / SLOT, 0);
    net.ms = Math.round(performance.now() - t0);
    return net;
  }

  // ---- where a lane's point is: s along the lane (its own direction), its lane's side
  function laneAt(net, ln, s, off) {
    const st = net.ST[ln.st]; const L = st.L;
    const p = at(L, ln.d > 0 ? s : L.len - s); const tx = p[2] * ln.d; const ty = p[3] * ln.d;
    const o = off == null ? ln.off : off;
    return [p[0] - ty * o, p[1] + tx * o, tx, ty];
  }
  const bez = (P0, C, P1, u) => { const a = (1 - u) * (1 - u); const b = 2 * u * (1 - u); const c = u * u; return [a * P0[0] + b * C[0] + c * P1[0], a * P0[1] + b * C[1] + c * P1[1]]; };
  // how a car goes from one lane to the next: a curve from where it is to a little way down the next lane
  function turn(net, car, ln2, s2, fly) {
    const ln = net.lanes[car.ln];
    const A = laneAt(net, ln, car.s, fly ? 0 : null); const B = laneAt(net, ln2, s2, fly ? 0 : null);
    // where the two straight ways meet (a right angle's corner); straight on or nearly: halfway
    const den = A[2] * B[3] - A[3] * B[2]; let C;
    if (Math.abs(den) > 0.25) { const t = ((B[0] - A[0]) * B[3] - (B[1] - A[1]) * B[2]) / den; C = [A[0] + A[2] * t, A[1] + A[3] * t]; if (t < 0 || Math.hypot(C[0] - A[0], C[1] - A[1]) > 3 * Math.hypot(B[0] - A[0], B[1] - A[1]) + 1) C = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; } else C = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    if (ln2.st === ln.st && ln2.d !== ln.d) { const nd = net.N[ln.to]; C = [nd.x + A[2] * 2.2 + (A[0] - nd.x) * 0.2, nd.y + A[3] * 2.2 + (A[1] - nd.y) * 0.2]; } // (a dead end: round)
    let len = 0; let q = A; for (let k = 1; k <= 8; k++) { const r = bez(A, C, B, k / 8); len += Math.hypot(r[0] - q[0], r[1] - q[1]); q = r; }
    car.tn = { A: [A[0], A[1]], C, B: [B[0], B[1]], len: Math.max(0.5, len), end: s2 };
    car.ln = ln2.id; car.s = s2 - car.tn.len;
  }
  // where a car is (x, y, which way it heads)
  function carAt(net, car, fly) {
    const ln = net.lanes[car.ln];
    if (car.tn && car.s < car.tn.end) {
      const u = Math.min(1, Math.max(0, 1 - (car.tn.end - car.s) / car.tn.len)); const T = car.tn;
      const p = bez(T.A, T.C, T.B, u); const q = bez(T.A, T.C, T.B, Math.min(1, u + 0.02)); const r = u > 0.98 ? bez(T.A, T.C, T.B, u - 0.02) : p;
      let dx = q[0] - r[0]; let dy = q[1] - r[1]; if (u > 0.98) { dx = q[0] - r[0]; dy = q[1] - r[1]; }
      const l = Math.hypot(dx, dy) || 1; return [p[0], p[1], dx / l, dy / l];
    }
    car.tn = null;
    return laneAt(net, ln, car.s, fly ? 0 : null);
  }
  // the lights: may a car on this lane go on into the crossing ahead (T: the drop's clock, the same on both screens)
  function green(net, ln, T) {
    const nd = net.N[ln.to]; if (!nd.cross) return true;
    const arm = nd.arms.find((a) => a.st === ln.st && a.end === (ln.d > 0 ? 1 : 0)); if (!arm) return true;
    const ph = ((((T + nd.off) % nd.cyc) + nd.cyc) % nd.cyc) / ARM - arm.k;
    return ph >= 0 && ph < 0.82;
  }
  // (where a car waits at red: before the stop line, behind the zebra crossing, which lies just outside the crossing's box)
  const stopAt = (net, ln) => { const nd = net.N[ln.to]; const arm = nd.arms.find((a) => a.st === ln.st && a.end === (ln.d > 0 ? 1 : 0)); return ln.len - (arm ? arm.r : 1) - 2.1; };
  // the next lane at the end of this one: straight on most often, right (from the outer lane, into the outer lane) or left
  // (from the inner lane, into the inner lane) now and then; back at a dead end
  function nextLane(net, ln, rnd, fly) {
    const nd = net.N[ln.to]; const st = net.ST[ln.st];
    const inDir = (() => { const p = at(st.L, ln.d > 0 ? st.L.len - 0.5 : 0.5); const q = ln.d > 0 ? st.L.pts[st.L.pts.length - 1] : st.L.pts[0]; const dx = q[0] - p[0]; const dy = q[1] - p[1]; const l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; })();
    const opts = [];
    for (const arm of nd.arms) {
      if (arm.st === ln.st && arm.end === (ln.d > 0 ? 1 : 0) && nd.arms.length > 1) continue;
      const s2 = net.ST[arm.st]; const d2 = arm.end === 0 ? 1 : -1;
      const cand = s2.lanes.map((i) => net.lanes[i]).filter((l) => l.d === d2);
      if (!cand.length) continue;
      const dot = inDir[0] * arm.dir[0] + inDir[1] * arm.dir[1]; const crs = inDir[0] * arm.dir[1] - inDir[1] * arm.dir[0];
      const how = dot > 0.6 ? 0 : crs > 0 ? 1 : -1; // (straight on; right; left)
      const k = st.lanes.filter((i) => net.lanes[i].d === ln.d).length;
      if (!fly && nd.cross && ((how === 1 && ln.i < k - 1) || (how === -1 && ln.i > 0))) continue;
      if (!fly && nd.cross && how === -1 && nd.arms.some((a2) => inDir[0] * a2.dir[0] + inDir[1] * a2.dir[1] > 0.6)) continue; // (no left turn across the oncoming)
      cand.sort((p, q) => p.i - q.i);
      const pick = fly ? cand[0] : nd.cross && how === 1 ? cand[cand.length - 1] : nd.cross && how === -1 ? cand[0] : cand[Math.min(cand.length - 1, ln.i)]; // (round a corner: each in its own lane)
      opts.push([pick, how === 0 ? 4 : how === 1 ? 1.4 : 1]);
    }
    if (!opts.length) { // (a dead end: back the other way)
      const back = st.lanes.map((i) => net.lanes[i]).filter((l) => l.d === -ln.d);
      return back.length ? back[Math.min(back.length - 1, ln.i)] : null;
    }
    let r = rnd() * opts.reduce((a, o) => a + o[1], 0);
    for (const [l, wt] of opts) { r -= wt; if (r <= 0) return l; }
    return opts[0][0];
  }
  function rndOf(net) { return () => { net.seed = (net.seed * 16807) % 2147483647; return net.seed / 2147483647; }; }
  function newCar(net, ln, s, rnd) {
    const ty = Math.min(7, Math.floor(rnd() * 8)); const L = CARS[ty][1] / 1.5;
    return { ln: ln.id, s, v: 2 + rnd() * 2, vmax: 3.4 + rnd() * 1.2, ty, L, tn: null, brake: 0 };
  }
  const freeAt = (ln, s, room) => ln.cars.every((c) => Math.abs(c.s - s) > room);
  // ---- a step of time: the cars move (busy: 0 … 1, how many there are; T: the drop's clock)
  function step(net, dt, T, busy, flyN, people) {
    const rnd = rndOf(net); const lanes = net.lanes; const fr = (net.fr = (net.fr || 0) + 1);
    dt = Math.min(0.1, Math.max(0, dt));
    for (const ln of lanes) ln.cars.length = 0;
    for (const c of net.cars) lanes[c.ln].cars.push(c);
    for (const ln of lanes) ln.cars.sort((a, b) => b.s - a.s); // (the first ahead)
    const want = Math.round(net.cap * 0.42 * Math.min(1, Math.max(0, busy)));
    // as many as wanted: new ones come in from past the edge (or anywhere, at first), too many: one goes
    const exits = lanes.filter((l) => net.N[l.from].far);
    for (let k = 0; k < 6 && net.cars.length < want; k++) {
      const first = net.cars.length < want * 0.5 || !exits.length;
      const ln = first ? lanes[Math.floor(rnd() * lanes.length)] : exits[Math.floor(rnd() * exits.length)];
      const s = first ? 1 + rnd() * Math.max(0.1, ln.len - 8) : 1;
      if (!freeAt(ln, s, 7)) continue;
      const c = newCar(net, ln, s, rnd); net.cars.push(c); ln.cars.push(c); ln.cars.sort((a, b) => b.s - a.s);
    }
    if (net.cars.length > want + 2) net.cars.splice(Math.floor(rnd() * net.cars.length), 1);
    // each lane from the front: follow the car ahead, stop at red, on into the next lane
    const moved = [];
    for (const ln of lanes) {
      const nd = net.N[ln.to]; const sStop = nd.cross ? stopAt(net, ln) : ln.len - (nd.arms.length === 1 && !nd.far ? 1.6 : 0.6);
      const zeb = nd.cross ? nd.arms.find((a) => a.st === ln.st && a.end === (ln.d > 0 ? 1 : 0)) : null; // (its zebra, before the crossing)
      const go = green(net, ln, T) && !(zeb && zeb.wk > 0); // (10 Dec 2026: anyone still on it crosses first)
      let lead = null;
      for (const c of ln.cars) {
        if (c.fr === fr) continue; c.fr = fr; // (moved on into a lane this step already)
        if (!lead && c.want != null) { const w = lanes[c.want]; const e = w && w.q && w.q.find((x) => x.c === c); if (e) e.T = T; } // (still queuing, at red too)
        let target = c.vmax;
        if (c.tn && c.s < c.tn.end) target = Math.min(target, 3); // (slower round a corner)
        if (lead) { const gap = lead.s - lead.L / 2 - (c.s + c.L / 2); target = Math.min(target, Math.max(0, (gap - 0.8) * 1.3)); }
        else if (nd.cross && !go && c.s + c.L / 2 <= sStop + 0.05) { const ds = sStop - (c.s + c.L / 2); target = Math.min(target, Math.max(0, Math.sqrt(2 * 5 * Math.max(0, ds - 0.15)) * 0.85)); }
        const a = target > c.v ? 2.6 : -7;
        c.brake = target < c.v - 0.3 || c.v < 0.2 ? 1 : 0;
        c.v = target > c.v ? Math.min(target, c.v + a * dt) : Math.max(target, c.v + a * dt);
        c.s += c.v * dt;
        // on to the next lane
        if (!lead && c.s + (nd.cross ? c.L / 2 : 0) >= sStop && (!nd.cross || go || c.s + c.L / 2 > sStop + 0.3)) {
          if (nd.far) { c.gone = true; }
          else {
            // (a car that cannot get in tries another way the next moment. One that has waited long (WAIT seconds)
            // keeps the way it tried last and queues for that lane: the cars queuing for it get in first, one after the
            // other as they came, so no street waits for ever while another fills the lane it wants)
            const nx = c.wt > WAIT && c.want != null && lanes[c.want] ? lanes[c.want] : nextLane(net, ln, rnd, false);
            if (!nx) c.gone = true;
            else {
              const arm = net.N[nx.from].arms.find((a) => a.st === nx.st && a.end === (nx.d > 0 ? 0 : 1)); const s2 = (arm && net.N[nx.from].cross ? arm.r : 0.8) + 0.3;
              // (in only when no car from another street is still in the crossing, and there is room past it: none
              // stops in it)
              const armK = nd.cross ? (nd.arms.find((a) => a.st === ln.st && a.end === (ln.d > 0 ? 1 : 0)) || {}).k : -1;
              const inBox = nd.cross && net.cars.some((o) => o !== c && o.tn && o.s < o.tn.end && o.tn.node === nd.id && o.tn.arm !== armK);
              const q = (nx.q = (nx.q || []).filter((e) => !e.c.gone && e.c.want === nx.id && Math.abs(T - e.T) < 1)); const other = q.length > 0 && q[0].c !== c;
              const keep = { ln: c.ln, s: c.s, tn: c.tn }; turn(net, c, nx, s2, false);
              const walkers = !!(arm && net.N[nx.from].cross && arm.wk > 0); // (10 Dec 2026: none drives into the next street over people on its zebra)
              if (!inBox && !other && !walkers && nx.cars.every((o) => o === c || o.s > s2 + (o.L + c.L) / 2 + 0.8 || o.s < c.s - (o.L + c.L) / 2 - 1.2)) { c.tn.node = nd.id; c.tn.arm = armK; moved.push(c); nx.cars.push(c); c.want = null; c.wt = 0; nx.q = q.filter((e) => e.c !== c); }
              else { c.ln = keep.ln; c.s = Math.min(keep.s, sStop - (nd.cross ? c.L / 2 : 0)); c.tn = keep.tn; c.v = 0; c.want = nx.id; c.wt = (c.wt || 0) + dt; if (c.wt > WAIT && !q.some((e) => e.c === c)) q.push({ c, T }); }
            }
          }
        }
        lead = c.ln === ln.id && !c.gone ? c : lead;
      }
    }
    if (net.cars.some((c) => c.gone)) net.cars = net.cars.filter((c) => !c.gone);
    // the AVs: higher up, along the same streets, their own pace
    while (net.fly.length < flyN && lanes.length) { const ln = lanes[Math.floor(rnd() * lanes.length)]; net.fly.push({ ln: ln.id, s: rnd() * ln.len, v: 6 + rnd() * 2, vmax: 6.5, L: AV[1] / 1.5 * 0.75, tn: null, alt: 0.3 + 0.14 * net.fly.length }); }
    if (net.fly.length > flyN) net.fly.length = flyN;
    for (const f of net.fly) {
      const ln = lanes[f.ln]; f.s += f.v * dt;
      if (f.s >= ln.len - (net.N[ln.to].r || 1)) {
        if (net.N[ln.to].far) { const ent = lanes.filter((l) => net.N[l.from].far); const l2 = ent.length ? ent[Math.floor(rnd() * ent.length)] : lanes[Math.floor(rnd() * lanes.length)]; f.ln = l2.id; f.s = 0; f.tn = null; continue; }
        const nx = nextLane(net, ln, rnd, true); if (!nx) { f.s = 0; continue; }
        turn(net, f, nx, (net.N[nx.from].r || 1) + 0.5, true);
      }
    }
    stepPeople(net, dt, T, people || 0, rnd);
  }
  // ---- for the graphics card: the cars in cells of BIN squares, K a cell at most, two dots each (where, heading; its
  // kind, length, width, braking), and the AVs
  const BIN = 3; const K = 6;
  function pack(net, P) {
    const bw = Math.ceil(net.w / BIN); const bh = Math.ceil(net.h / BIN);
    const need = bw * K * 2 * bh * 4;
    if (!P || P.data.length !== need) P = { data: new Float32Array(need), n: new Uint8Array(bw * bh), bw, bh, tw: bw * K * 2, th: bh };
    P.data.fill(0); P.n.fill(0);
    let count = 0;
    for (const c of net.cars) {
      const [x, y, hx, hy] = carAt(net, c, false); const W = c.L * (WIDTH[c.ty] || 0.45);
      const fx = x + hx * 1.2; const fy = y + hy * 1.2; const R = c.L / 2 + 3.2; // (its headlights reach ahead)
      const i0 = Math.max(0, Math.floor((fx - R - net.ox) / BIN)); const i1 = Math.min(bw - 1, Math.floor((fx + R - net.ox) / BIN));
      const j0 = Math.max(0, Math.floor((fy - R - net.oy) / BIN)); const j1 = Math.min(bh - 1, Math.floor((fy + R - net.oy) / BIN));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const b = j * bw + i; const k = P.n[b]; if (k >= K) continue; P.n[b] = k + 1;
        const o = ((j * bw + i) * K + k) * 8; // (two dots of four)
        const D = P.data; D[o] = x; D[o + 1] = y; D[o + 2] = hx; D[o + 3] = hy; D[o + 4] = c.ty + 1; D[o + 5] = c.L; D[o + 6] = W; D[o + 7] = c.brake;
      }
      count++;
    }
    P.count = count;
    P.fly = net.fly.map((f) => { const [x, y, hx, hy] = carAt(net, f, true); return [x, y, hx, hy, f.alt, f.L]; });
    return P;
  }
  const WIDTH = []; // (each car's width for its length, from its picture)

  // ---- how wide a street is at s along it: room for its lanes; the gap's half (Drop's: the asphalt's); the asphalt's half
  const need = (st) => (st.n > 0 ? st.n * LW + 0.25 : 1.1);
  const hwAt = (st, s) => { const n = st.ws.length; const f = Math.min(1, Math.max(0, (s - st.s0) / Math.max(1e-6, st.raw))) * (n - 1); const i = Math.floor(f); const u = f - i; return st.ws[i] * (1 - u) + st.ws[Math.min(n - 1, i + 1)] * u; };
  const roadAt = (st, s) => Math.max(need(st), hwAt(st, s) - SIDE);

  // ---- (10 Dec 2026) people on the pavements
  const WALK = 0.8; // squares a second (about 1.2 m/s), each its own pace about it; a little faster over a street
  const STRIDE = 1.24; // squares a full step (two paces), as Crowd's walkers
  const LOOKS = 16; const FRAMES = 8; const CELL = 1.5; // (the pictures: looks down, steps across, CELL squares each)
  const TALL = new Array(LOOKS).fill(1);
  const MAXP = 1500;
  const walkable = (st) => st.hw >= 0.7;
  const sOf = (st, end, dist) => (end ? st.L.len - dist : dist); // (s along a street, dist from its end)
  const armOf = (nd, st, end) => nd.arms.find((a) => a.st === st && a.end === end);
  // how far from a street's middle a walker goes at s (f: its own share of the pavement, 0 at the kerb); an alley has
  // no asphalt, all of it is walked
  const paveO = (net, st, s, f) => {
    if (!st.n) return Math.max(0.12, hwAt(st, s) * (0.12 + 0.6 * f));
    const r = roadAt(st, s); const out = net.grid ? r + SIDE : hwAt(st, s);
    return r + 0.16 + f * Math.max(0, out - r - 0.32);
  };
  // the arm next to this one going round the crossing (rot +1: the way its side, as seen leaving the crossing, faces)
  const nbr = (nd, arm, rot) => { const A = nd.arms; if (A.length < 2) return null; const i = A.indexOf(arm); return A[(i + (rot > 0 ? 1 : A.length - 1)) % A.length]; };
  // round a corner from arm a (the walker's side rel) to arm b: where its line along a's pavement meets its line along
  // b's (t: from the crossing along a, u: along b); nearly straight on: at the crossing
  function corner(net, a, rel, b, f) {
    const sa = net.ST[a.st]; const sb = net.ST[b.st];
    const da = a.dir; const db = b.dir; const na = [-da[1], da[0]]; const nb = [-db[1], db[0]];
    const det = -da[0] * db[1] + db[0] * da[1];
    if (Math.abs(det) < 0.3) return { t: 0, u: 0 };
    // (where the asphalt widens into the crossing the pavement moves out with it: the widths where the corner is, found
    // in a few rounds)
    let ta = Math.min(sa.L.len * 0.5, a.r + 1); let ub = Math.min(sb.L.len * 0.5, b.r + 1); let t = 0; let u = 0;
    for (let k = 0; k < 3; k++) {
      const oa = paveO(net, sa, sOf(sa, a.end, ta), f); const ob = paveO(net, sb, sOf(sb, b.end, ub), f);
      const R = [-nb[0] * rel * ob - na[0] * rel * oa, -nb[1] * rel * ob - na[1] * rel * oa];
      t = (-R[0] * db[1] + db[0] * R[1]) / det; u = (da[0] * R[1] - da[1] * R[0]) / det;
      if (Math.abs(t) > oa + ob + 6 || Math.abs(u) > oa + ob + 6) return { t: 0, u: 0 };
      ta = Math.min(sa.L.len * 0.5, Math.max(0.3, t)); ub = Math.min(sb.L.len * 0.5, Math.max(0.3, u));
    }
    return { t, u };
  }
  // may a walker step onto arm's zebra now: its cars have red (another pair's turn, its first half), none is near
  function walkOK(net, nd, arm, T, A, B) {
    if (!net.ST[arm.st].n || !nd.cross) return true;
    const c = ((((T + nd.off) % nd.cyc) + nd.cyc) % nd.cyc) / ARM; const P = Math.floor(c);
    if (P === arm.k || c - P > 0.5) return false;
    const dx = B[0] - A[0]; const dy = B[1] - A[1]; const L2 = dx * dx + dy * dy || 1e-9;
    return net.cars.every((cr) => { const t = Math.max(0, Math.min(1, ((cr.px - A[0]) * dx + (cr.py - A[1]) * dy) / L2)); return Math.hypot(cr.px - A[0] - t * dx, cr.py - A[1] - t * dy) > cr.L / 2 + 0.9; });
  }
  function walkInit(net) {
    const W = net.ST.filter(walkable); let tot = 0;
    for (const st of W) {
      const ra = net.N[st.a].cross ? armOf(net.N[st.a], st.id, 0).r + 2 : 0.5; const rb = net.N[st.b].cross ? armOf(net.N[st.b], st.id, 1).r + 2 : 0.5;
      st.w0 = st.s0 + ra; st.w1 = st.s0 + st.raw - rb; // (where one may start anywhere: clear of the crossings)
      tot += st.raw;
    }
    net.walk = W.filter((st) => st.w1 > st.w0); let c = 0; for (const st of net.walk) { c += st.w1 - st.w0; st.wc = c; }
    net.walkLen = c; net.pavLen = tot * 2; net.ppl = []; net.pin = [];
    for (const st of W) for (const end of [0, 1]) if (net.N[end ? st.b : st.a].far) net.pin.push([st, end]);
  }
  function newWalker(net, rnd, anywhere) {
    let st; let s; let dir;
    if (anywhere || !net.pin.length) {
      if (!net.walk.length) return null;
      const x = rnd() * net.walkLen; st = net.walk.find((q) => q.wc >= x) || net.walk[net.walk.length - 1];
      s = st.w0 + rnd() * (st.w1 - st.w0); dir = rnd() < 0.5 ? 1 : -1;
    } else { const [q, end] = net.pin[Math.floor(rnd() * net.pin.length)]; st = q; s = end ? st.s0 + st.raw - 0.3 : st.s0 + 0.3; dir = end ? -1 : 1; }
    return { st: st.id, s, dir, sd: rnd() < 0.5 ? 1 : -1, f: 0.08 + 0.84 * rnd(), lk: Math.floor(rnd() * LOOKS) % LOOKS, v: WALK * (0.8 + 0.4 * rnd()), ph: rnd() * STRIDE, a: 0, mode: 0, todo: null, nd: -1, end: 0, x: 0, y: 0, hx: 1, hy: 0, fr: 0 };
  }
  // where a walker on a pavement is, which way it heads
  function paveAt(net, w) { const st = net.ST[w.st]; const p = at(st.L, w.s); const o = paveO(net, st, w.s, w.f); return [p[0] - p[3] * w.sd * o, p[1] + p[2] * w.sd * o, p[2] * w.dir, p[3] * w.dir]; }
  // over arm's zebra: from where it is to the kerb (it waits there for its light), across, out to its line on the other side
  function startCross(net, w, arm) {
    const st = net.ST[arm.st]; const z = Math.min(st.L.len * 0.5, arm.r + 0.95 + (w.f - 0.5) * 0.8);
    const s = sOf(st, arm.end, z); const p = at(st.L, s); const nx = -p[3]; const ny = p[2]; const sd = w.sd;
    const o2 = paveO(net, st, s, w.f); const end = [p[0] - nx * sd * o2, p[1] - ny * sd * o2];
    if (!st.n) w.path = { pts: [[w.x, w.y], end], i: 0, u: 0, wi: -1, go: true, arm, s };
    else { const k = roadAt(st, s) + 0.1 + 0.15 * w.f; w.path = { pts: [[w.x, w.y], [p[0] + nx * sd * k, p[1] + ny * sd * k], [p[0] - nx * sd * k, p[1] - ny * sd * k], end], i: 0, u: 0, wi: 1, go: false, arm, s }; }
    w.mode = 1;
  }
  // a step of time for the walkers (people: 0 … 1, how many; T: the drop's clock, for the lights)
  function stepPeople(net, dt, T, people, rnd) {
    if (!net.walk) walkInit(net);
    const want = Math.min(MAXP, Math.round(net.pavLen * 0.45 * Math.min(1, Math.max(0, people))));
    if (!want && !net.ppl.length) return;
    for (const nd of net.N) if (nd.cross) for (const a of nd.arms) a.wk = 0;
    for (const c of net.cars) { const p = carAt(net, c, false); c.px = p[0]; c.py = p[1]; }
    // as many as wanted: at first all at once, anywhere; then anywhere while far too few, else in from past the edge;
    // too many: one fades out
    let alive = 0; for (const w of net.ppl) if (!w.out) alive++;
    for (let k = 0; k < (net.pplOn ? 12 : MAXP) && alive < want; k++) {
      const w = newWalker(net, rnd, !net.pplOn || alive < want * 0.85); if (!w) break;
      if (!net.pplOn) w.a = 1; net.ppl.push(w); alive++; const q = paveAt(net, w); w.x = q[0]; w.y = q[1]; w.hx = q[2]; w.hy = q[3];
    }
    net.pplOn = true;
    if (alive > want + Math.min(2, want)) { const live = net.ppl.filter((w) => !w.out); for (let k = Math.ceil((alive - want) / 40); k > 0; k--) live[Math.floor(rnd() * live.length)].out = true; } // (fewer: they fade, some each step)
    let waiting = 0; let crossing = 0;
    for (const w of net.ppl) {
      w.a = w.out ? w.a - dt / 0.6 : Math.min(1, w.a + dt / 0.6); if (w.out && w.a <= 0) { w.gone = true; continue; }
      let tx = w.hx; let ty = w.hy; let moving = true;
      if (w.mode) {
        const P = w.path; const nd = net.N[w.nd];
        if (!P.go && P.i === P.wi) { if (walkOK(net, nd, P.arm, T, P.pts[P.wi], P.pts[P.wi + 1])) P.go = true; else { moving = false; waiting++; } }
        let rem = moving ? w.v * dt * (P.go ? 1.3 : 1) : 0; w.ph += rem;
        while (rem > 0 && P.i < P.pts.length - 1) {
          if (!P.go && P.i === P.wi) { moving = false; break; }
          const A = P.pts[P.i]; const B = P.pts[P.i + 1]; const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
          if (P.u + rem < L) { P.u += rem; rem = 0; } else { rem -= L - P.u; P.u = 0; P.i++; }
        }
        if (P.i >= P.pts.length - 1) { // (over: on along the other side)
          w.mode = 0; w.path = null; w.st = P.arm.st; w.s = P.s; w.sd = -w.sd; w.todo.shift();
          if (!w.todo.length) w.todo = null; else w.dir = w.end ? 1 : -1; // (back to the crossing, to turn there)
        } else {
          const A = P.pts[P.i]; const B = P.pts[Math.min(P.pts.length - 1, P.i + 1)]; const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1e-6;
          w.x = A[0] + ((B[0] - A[0]) * P.u) / L; w.y = A[1] + ((B[1] - A[1]) * P.u) / L; tx = (B[0] - A[0]) / L; ty = (B[1] - A[1]) / L;
          if (P.go && P.i === P.wi) { P.arm.wk = (P.arm.wk || 0) + 1; crossing++; }
        }
      }
      if (!w.mode) {
        let st = net.ST[w.st];
        if (moving) { w.s += w.dir * w.v * dt; w.ph += w.v * dt; }
        const ahead = w.dir > 0 ? 1 : 0; const ndA = net.N[ahead ? st.b : st.a];
        if (ndA.far && (ahead ? w.s > st.s0 + st.raw + 0.5 : w.s < st.s0 - 0.5)) { w.gone = true; continue; } // (walked off past the edge)
        if (!w.todo && !ndA.far) {
          const arm = armOf(ndA, st.id, ahead); const dn = ahead ? st.L.len - w.s : w.s;
          if (ndA.arms.length === 1) { if (dn < 1.2) w.dir = -w.dir; } // (a dead end: back)
          else if (arm && dn < arm.r + 2.2) { const r = rnd(); w.nd = ndA.id; w.end = ahead; w.cn = null; w.todo = !ndA.cross ? ['turn'] : r < 0.42 ? ['turn'] : r < 0.77 ? ['turn', 'cross', 'turn'] : ['cross', 'turn']; }
        }
        if (w.todo) {
          const nd = net.N[w.nd]; const arm = armOf(nd, st.id, w.end);
          const dn = w.end ? st.L.len - w.s : w.s; const toward = (w.end === 1) === (w.dir > 0); const rel = arm && arm.end ? -w.sd : w.sd;
          if (!arm) w.todo = null;
          else if (w.todo[0] === 'turn') {
            const b = nbr(nd, arm, rel);
            if (!b || !walkable(net.ST[b.st])) { w.todo = null; w.dir = -w.dir; }
            else if (!toward) w.dir = -w.dir;
            else {
              if (!w.cn || w.cn.arm !== arm || w.cn.b !== b) w.cn = { arm, b, ...corner(net, arm, rel, b, w.f) };
              if (dn <= w.cn.t) { // (round the corner: on along b, away from the crossing)
                const sb = net.ST[b.st]; w.st = b.st; w.s = sOf(sb, b.end, w.cn.u); w.dir = b.end ? -1 : 1; w.sd = b.end ? rel : -rel; w.end = b.end; w.cn = null;
                w.todo.shift(); if (!w.todo.length) w.todo = null; st = sb;
              }
            }
          } else { // 'cross': this street, at its zebra
            const z = arm.r + 0.95 + (w.f - 0.5) * 0.8;
            if (toward ? dn <= z : dn >= z) { const q = paveAt(net, w); w.x = q[0]; w.y = q[1]; startCross(net, w, arm); }
            else if (!toward && dn > z + 4) w.todo = null;
          }
        }
        if (!w.mode) { const q = paveAt(net, w); w.x = q[0]; w.y = q[1]; tx = q[2]; ty = q[3]; }
      }
      const k = Math.min(1, dt * 9); w.hx += (tx - w.hx) * k; w.hy += (ty - w.hy) * k; const l = Math.hypot(w.hx, w.hy) || 1; w.hx /= l; w.hy /= l;
      if (w.ph > STRIDE * 1000) w.ph -= STRIDE * 1000;
      w.fr = moving ? Math.floor(((w.ph / STRIDE) % 1) * FRAMES) % FRAMES : 0;
    }
    if (net.ppl.some((w) => w.gone)) net.ppl = net.ppl.filter((w) => !w.gone);
    net.pplStat = { people: net.ppl.length, want, waiting, crossing };
  }
  // ---- for the graphics card: the walkers in cells of BINW squares, KW a cell at most, two dots each (where, heading;
  // look + 1, step, how much there (fading), how tall). shv: a person's shadow on the ground (squares a square of height;
  // none at night): its cells reach as far
  const BINW = 2; const KW = 8;
  function packPeople(net, P, shv) {
    const bw = Math.ceil(net.w / BINW); const bh = Math.ceil(net.h / BINW); const need = bw * KW * 2 * bh * 4;
    if (!P || P.data.length !== need) P = { data: new Float32Array(need), n: new Uint8Array(bw * bh), used: [], bw, bh, tw: bw * KW * 2, th: bh };
    const D = P.data;
    for (const b of P.used) { P.n[b] = 0; D[b * KW * 8 + 4] = 0; } // (the cells used before: empty again)
    P.used.length = 0; let count = 0; const sx = shv ? shv[0] : 0; const sy = shv ? shv[1] : 0;
    for (const w of net.ppl || []) {
      if (w.a < 0.02) continue;
      const h = 1.1 * (TALL[w.lk] || 1); const ex = sx * h; const ey = sy * h;
      const i0 = Math.max(0, Math.floor((w.x + Math.min(0, ex) - 0.8 - net.ox) / BINW)); const i1 = Math.min(bw - 1, Math.floor((w.x + Math.max(0, ex) + 0.8 - net.ox) / BINW));
      const j0 = Math.max(0, Math.floor((w.y + Math.min(0, ey) - 0.8 - net.oy) / BINW)); const j1 = Math.min(bh - 1, Math.floor((w.y + Math.max(0, ey) + 0.8 - net.oy) / BINW));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const b = j * bw + i; const k = P.n[b]; if (k >= KW) continue; if (!k) P.used.push(b); P.n[b] = k + 1;
        const o = (b * KW + k) * 8;
        D[o] = w.x; D[o + 1] = w.y; D[o + 2] = w.hx; D[o + 3] = w.hy; D[o + 4] = w.lk + 1; D[o + 5] = w.fr; D[o + 6] = Math.max(0, w.a); D[o + 7] = h / 1.1;
      }
      count++;
    }
    for (const b of P.used) { const k = P.n[b]; if (k < KW) D[(b * KW + k) * 8 + 4] = 0; }
    P.count = count; return P;
  }

  // ---- the street plan as two pictures, PX dots a square over the network's box: asphalt (r), white paint (g),
  // yellow paint (b); and the street lamps' and the crossings' light (an RGB picture, 4 dots a square). neon: the
  // lamps cyan, pink or white
  function plan(net, neon) {
    const W = Math.min(4096, Math.ceil(net.w * PX)); const H = Math.min(4096, Math.ceil(net.h * PX)); const k = Math.min(W / net.w, H / net.h);
    const mk = (w2, h2) => { const c = document.createElement('canvas'); c.width = w2; c.height = h2; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(k * (w2 / W), 0, 0, k * (w2 / W), -net.ox * k * (w2 / W), -net.oy * k * (w2 / W)); return [c, g]; };
    const path = (g, pts) => { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); };
    // the asphalt: each street as wide as its gap less the pavements; the crossings round
    const [cR, gR] = mk(W, H); gR.fillStyle = '#000'; gR.fillRect(net.ox, net.oy, net.w, net.h);
    gR.strokeStyle = '#fff'; gR.lineJoin = 'round'; gR.lineCap = 'round';
    for (const st of net.ST) {
      if (!st.n) continue;
      for (let s = 0; s < st.L.len; s += 0.5) { const a = at(st.L, s); const b = at(st.L, Math.min(st.L.len, s + 0.5)); gR.lineWidth = 2 * roadAt(st, s + 0.25); gR.beginPath(); gR.moveTo(a[0], a[1]); gR.lineTo(b[0], b[1]); gR.stroke(); }
    }
    gR.fillStyle = '#fff';
    for (const nd of net.N) { if (!nd.cross) continue; const r = Math.min(...nd.arms.map((a) => { const st = net.ST[a.st]; return Math.max(need(st), (a.end ? st.wB : st.wA) - SIDE); })); gR.beginPath(); gR.arc(nd.x, nd.y, r, 0, Math.PI * 2); gR.fill(); }
    // the markings: a double yellow line down the middle, white dashes between lanes, stop lines and zebra crossings
    // before a crossing (none in it)
    const [cW, gW] = mk(W, H); const [cY, gY] = mk(W, H);
    for (const g of [gW, gY]) { g.fillStyle = '#000'; g.fillRect(net.ox, net.oy, net.w, net.h); g.lineCap = 'butt'; g.lineJoin = 'round'; }
    const offLine = (st, off, a, b) => { const out = []; for (let s = a; s <= b + 1e-6; s += Math.max(0.25, Math.min(1, (b - a) / 4))) { const p = at(st.L, Math.min(s, b)); out.push([p[0] - p[3] * off, p[1] + p[2] * off]); } return out; };
    for (const st of net.ST) {
      if (!st.n) continue;
      const ra = net.N[st.a].cross ? net.N[st.a].arms.find((x) => x.st === st.id && x.end === 0).r : 0; const rb = net.N[st.b].cross ? net.N[st.b].arms.find((x) => x.st === st.id && x.end === 1).r : 0;
      const a = ra + (ra ? 1.9 : 0); const b = st.L.len - rb - (rb ? 1.9 : 0); if (b - a < 0.5) continue;
      if (st.n > 0) {
        gY.strokeStyle = '#fff'; gY.lineWidth = 0.06;
        for (const o of [-0.09, 0.09]) { path(gY, offLine(st, o, a, b)); gY.stroke(); }
        gW.strokeStyle = '#fff'; gW.lineWidth = 0.08; gW.setLineDash([1.5, 1.5]);
        for (let i = 1; i < st.n; i++) for (const sg of [-1, 1]) { path(gW, offLine(st, sg * i * LW, a, b)); gW.stroke(); }
        gW.setLineDash([]);
      }
      // at each end with a crossing: the stop line over the lanes coming in, a zebra crossing over all the street
      for (const end of [0, 1]) {
        const r = end ? rb : ra; if (!r) continue;
        const sz = end ? st.L.len - r - 0.25 : r + 0.25; const sz2 = end ? sz - 1.4 : sz + 1.4; const sl = end ? sz2 - 0.35 : sz2 + 0.35;
        const p = at(st.L, (sz + sz2) / 2); const nx = -p[3]; const ny = p[2]; const half = roadAt(st, (sz + sz2) / 2);
        gW.strokeStyle = '#fff'; gW.lineWidth = 1.3; gW.setLineDash([0.32, 0.32]);
        gW.beginPath(); gW.moveTo(p[0] - nx * half, p[1] - ny * half); gW.lineTo(p[0] + nx * half, p[1] + ny * half); gW.stroke(); gW.setLineDash([]);
        if (st.n > 0) { const q = at(st.L, sl); const side = end ? 1 : -1; const hl = Math.min(half, st.n * LW + 0.1); gW.lineWidth = 0.16; gW.beginPath(); gW.moveTo(q[0] - q[3] * side * 0.15, q[1] + q[2] * side * 0.15); gW.lineTo(q[0] - q[3] * side * hl, q[1] + q[2] * side * hl); gW.stroke(); }
      }
    }
    for (const g of [gW, gY]) { g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; for (const nd of net.N) { if (!nd.cross) continue; g.beginPath(); g.arc(nd.x, nd.y, Math.max(0.5, Math.min(...nd.arms.map((a) => a.r)) - 0.1), 0, Math.PI * 2); g.fill(); } g.globalCompositeOperation = 'source-over'; }
    const R = gR.getImageData(0, 0, W, H).data; const Wd = gW.getImageData(0, 0, W, H).data; const Yd = gY.getImageData(0, 0, W, H).data;
    const out = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { out[i * 4] = R[i * 4]; out[i * 4 + 1] = Wd[i * 4 + 3] ? Wd[i * 4] * Wd[i * 4 + 3] / 255 : 0; out[i * 4 + 2] = Yd[i * 4 + 3] ? Yd[i * 4] * Yd[i * 4 + 3] / 255 : 0; out[i * 4 + 3] = 255; }
    // the lamps: every seven squares along each pavement, none in a crossing
    const LP = 4; const lw = Math.ceil(net.w * LP); const lh = Math.ceil(net.h * LP);
    const cL = document.createElement('canvas'); cL.width = lw; cL.height = lh; const gL = cL.getContext('2d', { willReadFrequently: true });
    gL.setTransform(LP, 0, 0, LP, -net.ox * LP, -net.oy * LP); gL.fillStyle = '#000'; gL.fillRect(net.ox, net.oy, net.w, net.h); gL.globalCompositeOperation = 'lighter';
    let n = 0; const lamps = [];
    for (const st of net.ST) {
      if (st.hw < 1.3) continue;
      for (const side of [-1, 1]) for (let s = 3.5 + (side > 0 ? 3.5 : 0); s < st.L.len - 1; s += 7) {
        const w = hwAt(st, s); const half = st.n ? Math.min(roadAt(st, s) + 0.45, w - 0.25) : w * 0.5;
        const p = at(st.L, s); const x = p[0] - p[3] * side * half; const y = p[1] + p[2] * side * half;
        if (net.N.some((nd) => nd.cross && Math.hypot(nd.x - x, nd.y - y) < nd.r + 0.5)) continue;
        const hh = hash(++n * 7 + st.id);
        const c = neon ? (hh < 0.35 ? [115, 230, 255] : hh < 0.55 ? [255, 102, 204] : [235, 230, 255]) : [255, 189, 115];
        lamps.push([x, y]);
        const gr = gL.createRadialGradient(x, y, 0, x, y, 3.2);
        for (const [t, a] of [[0, 0.6], [0.25, 0.47], [0.5, 0.23], [0.75, 0.07], [1, 0]]) gr.addColorStop(t, `rgba(${c[0]},${c[1]},${c[2]},${a})`);
        gL.fillStyle = gr; gL.beginPath(); gL.arc(x, y, 3.2, 0, Math.PI * 2); gL.fill();
        gL.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; gL.beginPath(); gL.arc(x, y, 0.16, 0, Math.PI * 2); gL.fill();
      }
    }
    const Ld = gL.getImageData(0, 0, lw, lh).data; const lout = new Uint8Array(lw * lh * 4);
    for (let i = 0; i < lw * lh; i++) { lout[i * 4] = Ld[i * 4]; lout[i * 4 + 1] = Ld[i * 4 + 1]; lout[i * 4 + 2] = Ld[i * 4 + 2]; lout[i * 4 + 3] = 255; }
    return { w: W, h: H, px: out, lw, lh, lpx: lout, lamps: lamps.length };
  }
  return { build, buildGrid, step, pack, packPeople, plan, CARS, AV, WIDTH, LW, ARM, BIN, K, BINW, KW, LOOKS, FRAMES, CELL, TALL };
})();
if (typeof module === 'object' && module.exports) module.exports = Streets;
