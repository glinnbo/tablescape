// Draw → Terrain → Bucket: the rooms that walls make (1 Jan 2027, Glinn: "a terrain bucket tool that works based on walls.
// If something is mostly a room, ignore entrances of 1 or two squares and treat it as room"). Only geometry, in map inches,
// nothing of the screen. find() says what the rooms are, border() which walls stand round some of them.
//
// How: a fine raster of the walls; between two wall ends (or outer corners) that see each other across no more than `gap`
// squares, and from a wall's end on to the next wall ahead, a line closes the opening. What is then closed is a piece. A line
// only parts two rooms where the way gets wider behind it: pieces as wide as the opening between them are one hall, a nook
// goes to its room, and pieces more open than walled to each other are one. Pillars, round or square, standing free or
// half in a wall, are taken out first and come back as pillars. Where the map has doors, what no door leads into is rock.
// The outline is laid back onto the walls themselves, so a slanted wall is a straight line and not steps.
'use strict';

const Rooms = (() => {
  const TAU = Math.PI * 2; const mod = (a) => ((a % TAU) + TAU) % TAU; const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const SCRAP = 2; // (squares: smaller than this is no room of its own, and no hole in one)

  // where a-b crosses the stretch s: its share of a-b, or null
  function cross(ax, ay, bx, by, s) {
    const vx = bx - ax; const vy = by - ay; const wx = s[2] - s[0]; const wy = s[3] - s[1]; const den = vx * wy - vy * wx;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((s[0] - ax) * wy - (s[1] - ay) * wx) / den; const u = ((s[0] - ax) * vy - (s[1] - ay) * vx) / den;
    return u >= -1e-6 && u <= 1 + 1e-6 ? t : null;
  }
  // the nearest place on the stretch s, and how far it is
  function near(s, x, y) {
    const lx = s[2] - s[0]; const ly = s[3] - s[1]; const L2 = lx * lx + ly * ly || 1e-9; const t = Math.max(0, Math.min(1, ((x - s[0]) * lx + (y - s[1]) * ly) / L2));
    const px = s[0] + lx * t; const py = s[1] + ly * t; return { x: px, y: py, d: Math.hypot(x - px, y - py) };
  }

  // the lines that close openings of up to gap squares (segs in squares)
  function openings(segs, gap) {
    if (!(gap > 0)) return [];
    const GAP = gap + 0.2; const nodes = new Map();
    for (const s of segs) for (const [x, y, u, v] of [[s[0], s[1], s[2], s[3]], [s[2], s[3], s[0], s[1]]]) { const k = `${Math.round(x * 12)},${Math.round(y * 12)}`; if (!nodes.has(k)) nodes.set(k, { x, y, a: [] }); nodes.get(k).a.push(Math.atan2(v - y, u - x)); }
    // only a wall's end or an outer corner: more than half of what is round it is free
    const pts = [];
    for (const p of nodes.values()) {
      const a = [...new Set(p.a.map((v) => Math.round(mod(v) * 200) / 200))].sort((q, r) => q - r);
      for (let i = 0; i < a.length; i++) { const span = a.length === 1 ? TAU : mod(a[(i + 1) % a.length] - a[i]); if (span > Math.PI + 0.35) { pts.push({ x: p.x, y: p.y, from: a[i], span, on: a.map((v) => v + Math.PI) }); break; } }
    }
    const free = (p, ang) => { const d = mod(ang - p.from); return d > 0.1 && d < p.span - 0.1; };
    // (the walls near a place, by squares of 4: a map has thousands of both)
    const B = 4; const bins = new Map();
    segs.forEach((s, i) => { for (let y = Math.floor(Math.min(s[1], s[3]) / B); y <= Math.floor(Math.max(s[1], s[3]) / B); y++) for (let x = Math.floor(Math.min(s[0], s[2]) / B); x <= Math.floor(Math.max(s[0], s[2]) / B); x++) { const k = `${x},${y}`; if (!bins.has(k)) bins.set(k, []); bins.get(k).push(i); } });
    const around = (ax, ay, bx, by) => { const out = new Set(); for (let y = Math.floor(Math.min(ay, by) / B); y <= Math.floor(Math.max(ay, by) / B); y++) for (let x = Math.floor(Math.min(ax, bx) / B); x <= Math.floor(Math.max(ax, bx) / B); x++) for (const i of bins.get(`${x},${y}`) || []) out.add(i); return out; };
    const clear = (ax, ay, bx, by) => { for (const i of around(ax, ay, bx, by)) { const t = cross(ax, ay, bx, by, segs[i]); if (t !== null && t > 0.03 && t < 0.97) return false; } return true; };
    const out = []; pts.sort((p, q) => p.x - q.x);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      for (let j = i + 1; j < pts.length && pts[j].x - p.x <= GAP; j++) {
        const q = pts[j]; const L = Math.hypot(q.x - p.x, q.y - p.y); if (L < 0.15 || L > GAP) continue;
        const a = Math.atan2(q.y - p.y, q.x - p.x); if (free(p, a) && free(q, a + Math.PI) && clear(p.x, p.y, q.x, q.y)) out.push([p.x, p.y, q.x, q.y]);
      }
      for (const a of p.on) {
        if (!free(p, a)) continue; const bx = p.x + Math.cos(a) * GAP; const by = p.y + Math.sin(a) * GAP; let t = 2;
        for (const k of around(p.x, p.y, bx, by)) { const c = cross(p.x, p.y, bx, by, segs[k]); if (c !== null && c > 0.03 && c < t) t = c; }
        if (t <= 1) out.push([p.x, p.y, p.x + (bx - p.x) * t, p.y + (by - p.y) * t]);
      }
    }
    return out;
  }

  // pillars among the walls (segs in squares; door: which are doors): short stretches in a ring or an arc of one radius, and
  // small closed blocks → [{ x, y, r, round, segs: [which stretches] }]
  function pillarsIn(segs, door) {
    const key = (x, y) => `${Math.round(x * 24)},${Math.round(y * 24)}`; const at = new Map(); const len = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
    segs.forEach((s, i) => { for (const k of [key(s[0], s[1]), key(s[2], s[3])]) { if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
    const out = []; const seen = new Set();
    const run = (i0, ok) => { // the stretches joined to this one end to end, no junction between them
      const list = [i0]; const pts = [[segs[i0][0], segs[i0][1]], [segs[i0][2], segs[i0][3]]]; const mine = new Set(list);
      for (const back of [false, true]) for (;;) { const p = back ? pts[0] : pts[pts.length - 1]; const next = (at.get(key(p[0], p[1])) || []).filter((j) => !mine.has(j)); if (next.length !== 1 || at.get(key(p[0], p[1])).length !== 2 || !ok(next[0])) break; const s = segs[next[0]]; const q = key(s[0], s[1]) === key(p[0], p[1]) ? [s[2], s[3]] : [s[0], s[1]]; mine.add(next[0]); list.push(next[0]); if (back) pts.unshift(q); else pts.push(q); }
      return { list, pts, ring: pts.length > 3 && key(...pts[0]) === key(...pts[pts.length - 1]) };
    };
    segs.forEach((s, i) => {
      if (seen.has(i) || door[i] || len(s) > 2.1) return;
      { const R = run(i, (j) => !door[j] && !seen.has(j) && len(segs[j]) < 1); const P = R.ring ? R.pts.slice(0, -1) : R.pts; // round, whole or a part of it
        if (len(s) < 1 && R.list.length >= 4) {
          const c = circle(P);
          if (c && c.r <= 1.3 && P.every(([x, y]) => Math.abs(Math.hypot(x - c.x, y - c.y) - c.r) < 0.04 + 0.1 * c.r)) {
            let turn = 0; for (let k = 1; k < P.length; k++) { const a = Math.atan2(P[k][1] - c.y, P[k][0] - c.x) - Math.atan2(P[k - 1][1] - c.y, P[k - 1][0] - c.x); turn += Math.atan2(Math.sin(a), Math.cos(a)); }
            if (R.ring || Math.abs(turn) > 2.4) { for (const j of R.list) seen.add(j); out.push({ x: c.x, y: c.y, r: c.r, round: true, segs: R.list }); return; }
          }
        } }
      const R = run(i, (j) => !door[j] && !seen.has(j) && len(segs[j]) <= 2.1); if (!R.ring) return; // a small block
      const X = R.pts.map((q) => q[0]); const Y = R.pts.map((q) => q[1]); const w = Math.max(...X) - Math.min(...X); const h = Math.max(...Y) - Math.min(...Y); if (w > 2.1 || h > 2.1 || w * h > 2.3) return;
      for (const j of R.list) seen.add(j); const level = R.list.every((j) => Math.abs(segs[j][2] - segs[j][0]) < 0.03 || Math.abs(segs[j][3] - segs[j][1]) < 0.03);
      out.push({ x: (Math.max(...X) + Math.min(...X)) / 2, y: (Math.max(...Y) + Math.min(...Y)) / 2, r: level && Math.abs(w - h) < 0.25 ? (w + h) / 4 : 0, round: false, segs: R.list }); // (r 0: no square one: it stays a ring of walls)
    });
    return out;
  }
  // the circle that fits these points best
  function circle(P) {
    const n = P.length; let mx = 0; let my = 0; for (const [x, y] of P) { mx += x / n; my += y / n; } let a = 0; let b = 0; let c = 0; let d = 0; let e = 0;
    for (const [x, y] of P) { const u = x - mx; const v = y - my; const q = u * u + v * v; a += u * u; b += u * v; c += v * v; d += u * q; e += v * q; }
    const D = a * c - b * b; if (Math.abs(D) < 1e-9) return null; const u = (d * c - e * b) / D / 2; const v = (e * a - d * b) / D / 2; return { x: mx + u, y: my + v, r: Math.sqrt(u * u + v * v + (a + c) / n) };
  }

  // the corners of a ring of raster steps that count (Douglas-Peucker on a closed line; pts: [[x, y] …])
  function plain(pts, tol) {
    const n = pts.length; if (n < 4) return pts;
    let far = 0; let best = -1; for (let i = 1; i < n; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > best) { best = d; far = i; } }
    const keep = new Uint8Array(n + 1); keep[0] = keep[far] = keep[n] = 1; const P = [...pts, pts[0]]; const st = [[0, far], [far, n]];
    while (st.length) { const [a, b] = st.pop(); let m = -1; let w = tol; const s = [P[a][0], P[a][1], P[b][0], P[b][1]]; for (let i = a + 1; i < b; i++) { const d = near(s, P[i][0], P[i][1]).d; if (d > w) { w = d; m = i; } } if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); } }
    return pts.filter((_, i) => keep[i]);
  }
  const sizeOf = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i]; const q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  // no corner twice, none in a straight run
  function tidy(r) {
    let P = r.filter((p, i) => { const q = r[(i + 1) % r.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.02; });
    for (let again = true; again && P.length > 3;) { again = false; P = P.filter((p, i) => { if (again) return true; const a = P[(i + P.length - 1) % P.length]; const b = P[(i + 1) % P.length]; if (near([a[0], a[1], b[0], b[1]], p[0], p[1]).d > 0.01) return true; again = true; return false; }); }
    return P;
  }
  // a room with a block in it: one line that goes in to the block, round it and back out the same way
  function slit(outer, hole) {
    let best = null; for (let i = 0; i < outer.length; i++) for (let j = 0; j < hole.length; j++) { const d = Math.hypot(outer[i][0] - hole[j][0], outer[i][1] - hole[j][1]); if (!best || d < best.d) best = { d, i, j }; }
    return [...outer.slice(0, best.i + 1), ...hole.slice(best.j), ...hole.slice(0, best.j + 1), ...outer.slice(best.i)];
  }

  // walls: [{ c: [x1, y1, x2, y2], door }] in map inches, doors count as shut; size: a square; gap: openings up to so many
  // squares count as shut → { rooms: [{ id, area (squares), hall, open (a door or an opening leads in), door (a door does), pts }], at(x, y) }
  function find({ walls, size, gap = 2 }) {
    const none = { rooms: [], pillars: [], at: () => null, side: () => 0, size }; const all = walls.filter((w) => Math.hypot(w.c[2] - w.c[0], w.c[3] - w.c[1]) > 0.02 * size);
    if (!all.length) return none;
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const { c } of all) { x0 = Math.min(x0, c[0], c[2]); x1 = Math.max(x1, c[0], c[2]); y0 = Math.min(y0, c[1], c[3]); y1 = Math.max(y1, c[1], c[3]); }
    x0 = x0 / size - 1; y0 = y0 / size - 1; const w = x1 / size + 1 - x0; const ht = y1 / size + 1 - y0;
    const Q = w * ht > 40000 ? 4 : w * ht > 20000 ? 6 : 8; const nx = Math.ceil(w * Q); const ny = Math.ceil(ht * Q); const N = nx * ny;
    const every = all.map(({ c }) => [c[0] / size - x0, c[1] / size - y0, c[2] / size - x0, c[3] / size - y0]); const posts = pillarsIn(every, all.map((q) => q.door)); const inPost = new Set(posts.flatMap((p) => p.segs));
    const use = all.map((_, i) => i).filter((i) => !inPost.has(i)); const segs = use.map((i) => every[i]); const isDoor = use.map((i) => !!all[i].door); const anyDoor = isDoor.some(Boolean); let gaps = openings(segs, gap);
    // (in: what a cell of the line weighs, as a length)
    const ras = (list) => { const a = new Float32Array(N); for (const s of list) { const l = Math.hypot(s[2] - s[0], s[3] - s[1]); const k = Math.max(1, Math.ceil(l * Q * 4)); const one = l > 0 ? l / (Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1])) / Q : 1 / Q; for (let i = 0; i <= k; i++) { const x = Math.floor((s[0] + ((s[2] - s[0]) * i) / k) * Q); const y = Math.floor((s[1] + ((s[3] - s[1]) * i) / k) * Q); if (x >= 0 && y >= 0 && x < nx && y < ny) a[y * nx + x] = one; } } return a; };
    const wall = ras(segs); const st = new Int32Array(N); // (the edge is a square wide round everything: what reaches it is outside)
    const pieces = (line) => {
      const lab = new Int32Array(N); const P = [null];
      for (let i0 = 0; i0 < N; i0++) {
        if (wall[i0] || (line && line[i0]) || lab[i0]) continue; const o = { c: 0, edge: false }; const id = P.length; P.push(o); let n = 0; st[n++] = i0; lab[i0] = id;
        while (n) {
          const i = st[--n]; o.c++; const x = i % nx; if (!x || x === nx - 1 || i < nx || i >= N - nx) o.edge = true;
          for (let k = 0; k < 4; k++) { const j = k === 0 ? (x ? i - 1 : -1) : k === 1 ? (x < nx - 1 ? i + 1 : -1) : k === 2 ? i - nx : i + nx; if (j >= 0 && j < N && !lab[j] && !wall[j] && !(line && line[j])) { lab[j] = id; st[n++] = j; } }
        }
      }
      return [lab, P];
    };
    const sidesOf = (L, s) => { const l = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; const ax = -(s[3] - s[1]) / l; const ay = (s[2] - s[0]) / l; const mx = (s[0] + s[2]) / 2; const my = (s[1] + s[3]) / 2; return [0.3, -0.3].map((d) => { const X = Math.floor((mx + ax * d) * Q); const Y = Math.floor((my + ay * d) * Q); return X >= 0 && Y >= 0 && X < nx && Y < ny ? L[Y * nx + X] : 0; }); };
    // what the walls alone close: on a map with doors a place no door leads into is rock, and no opening is looked for in it
    const [face, F] = pieces(null); const led0 = new Set(); segs.forEach((s, i) => { if (isDoor[i]) for (const f of sidesOf(face, s)) led0.add(f); });
    if (anyDoor) gaps = gaps.filter((s) => { const f = sidesOf(face, s); return f.some((q) => q && (led0.has(q) || F[q].edge)); });
    const line = ras(gaps); const [lab, P] = pieces(line);
    for (const s of segs.filter((_, i) => isDoor[i])) { const q = sidesOf(lab, s); if (q[0] !== q[1]) for (const l of q) if (l) P[l].door = true; }
    for (let i = 0; i < N; i++) if (lab[i] && F[face[i]].edge) P[lab[i]].out = true; // (walls alone do not close it)
    // how wide each is at its widest: the way to the nearest wall, in steps
    const far = new Float32Array(N); { const A = 1; const B = Math.SQRT2; for (let i = 0; i < N; i++) far[i] = wall[i] ? 0 : 1e6; const at = (i, j, w1) => { if (far[j] + w1 < far[i]) far[i] = far[j] + w1; }; for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const i = y * nx + x; at(i, i - 1, A); at(i, i - nx, A); at(i, i - nx - 1, B); at(i, i - nx + 1, B); } for (let y = ny - 2; y > 0; y--) for (let x = nx - 2; x > 0; x--) { const i = y * nx + x; at(i, i + 1, A); at(i, i + nx, A); at(i, i + nx + 1, B); at(i, i + nx - 1, B); } }
    for (const p of P) if (p) { p.wide = 0; p.hem = 0; } for (let i = 0; i < N; i++) if (lab[i] && far[i] < 1e5) { const p = P[lab[i]]; const w1 = (2 * far[i]) / Q; if (w1 > p.wide) p.wide = w1; }
    // how far two pieces are open to each other, and how far walled off
    const pair = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`); const share = new Map(); const shut = new Map();
    for (let i = 0; i < N; i++) {
      if (!wall[i] && !line[i]) continue; const x = i % nx; const y = (i - x) / nx; const into = wall[i] ? shut : share; const t = new Set();
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) { const X = x + a; const Y = y + b; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const j = Y * nx + X; if (!lab[j]) continue; if (!wall[i] && (a === 2 || a === -2 || b === 2 || b === -2) && wall[(y + b / 2) * nx + x + a / 2]) continue; t.add(lab[j]); }
      const l = [...t]; if (wall[i]) for (const q of l) P[q].hem += wall[i]; for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) { const k = pair(l[a], l[b]); into.set(k, (into.get(k) || 0) + (wall[i] || line[i])); }
    }
    const up = P.map((_, i) => i); const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; const sum = (M) => { const T = new Map(); for (const [k, v] of M) { const [a, b] = k.split(',').map((q) => root(+q)); if (a !== b) T.set(pair(a, b), (T.get(pair(a, b)) || 0) + v); } return T; };
    const GAP = gap + 0.2;
    for (let again = true; again;) {
      again = false; const S = sum(shut); const T = sum(share); const A = new Map(); P.forEach((p, i) => { if (!i) return; const k = root(i); let o = A.get(k); if (!o) A.set(k, o = { a: 0, wide: 0, hem: 0, open: 0, n: 0, door: false, edge: false }); o.a += p.c / Q / Q; o.wide = Math.max(o.wide, p.wide); o.hem += p.hem; o.door = o.door || !!p.door; o.edge = o.edge || p.edge; }); const done = new Set();
      for (const [k, v] of T) for (const q of k.split(',')) { const o = A.get(+q); o.open += v; o.n++; }
      const one = (k, v) => { // are these two one room?
        const [a, b] = k.split(',').map((q) => A.get(+q)); const [s, l] = a.a < b.a && !a.edge ? [a, b] : b.edge ? [a, b] : [b, a]; // (s: the smaller, the outside is never that)
        if (v > GAP + 0.4 && v > (S.get(k) || 0)) return 4;
        if (!l.edge && Math.max(a.wide, b.wide) < v * 1.3 + 0.15) return 2; // (no wider behind it: the same hall goes on)
        if (s.open > s.hem * 0.8) return 3; // (more open than walled: a corner of something)
        if (s.a < Math.max(0.5, 1.4 * v * v) || (!s.door && s.n === 1 && s.a < Math.max(SCRAP, 1.5 * v * v))) return 1; // (a nook)
        return 0;
      };
      for (const [k, v] of [...T].map(([q, v]) => [q, v, one(q, v)]).filter((q) => q[2]).sort((p, q) => q[2] - p[2] || q[1] - p[1])) { const [a, b] = k.split(',').map(Number); if (done.has(a) || done.has(b)) continue; up[root(a)] = root(b); done.add(a); done.add(b); again = true; }
    }
    const edge = new Set(); P.forEach((p, i) => { if (i && p.edge) edge.add(root(i)); });
    for (let i = 0; i < N; i++) if (lab[i]) lab[i] = root(lab[i]);
    { const n = new Map(); for (let i = 0; i < N; i++) if (lab[i]) n.set(lab[i], (n.get(lab[i]) || 0) + 1); for (let i = 0; i < N; i++) if (lab[i] && !edge.has(lab[i]) && n.get(lab[i]) < 0.5 * Q * Q) lab[i] = 0; // (no crumbs: they and the openings' own lines go to the room beside them)
      let a = 0; let b = 0; for (let i = 0; i < N; i++) if (lab[i]) st[b++] = i; while (a < b) { const i = st[a++]; const x = i % nx; for (const j of [x ? i - 1 : -1, x < nx - 1 ? i + 1 : -1, i - nx, i + nx]) if (j >= 0 && j < N && !lab[j] && !wall[j]) { lab[j] = lab[i]; st[b++] = j; } } }
    const parts = gaps.filter((s) => [0.2, 0.5, 0.8].some((t) => { const q = sidesOf(lab, [s[0] + (s[2] - s[0]) * (t - 0.1), s[1] + (s[3] - s[1]) * (t - 0.1), s[0] + (s[2] - s[0]) * (t + 0.1), s[1] + (s[3] - s[1]) * (t + 0.1)]); return q[0] !== q[1]; })); // (the openings that do part two rooms)
    // ---------- each room: how big, its outline, what leads into it
    const rooms = new Map(); const loose = new Set();
    for (let i = 0; i < N; i++) { const l = lab[i]; if (!l || edge.has(l)) continue; const x = i % nx; const y = (i - x) / nx; let o = rooms.get(l); if (!o) rooms.set(l, o = { id: l, n: 0, x0: x, y0: y, x1: x, y1: y }); o.n++; o.x0 = Math.min(o.x0, x); o.x1 = Math.max(o.x1, x); o.y1 = y; }
    const sideAt = (x, y) => { const X = Math.floor(x * Q); const Y = Math.floor(y * Q); return X >= 0 && Y >= 0 && X < nx && Y < ny ? lab[Y * nx + X] : 0; };
    // what leads in: a door, straight or through other rooms. On a map without doors any opening; a passage that only the
    // openings closed, with no door on its way, is the ground between two houses and no hall
    const leads = new Set(); const doored = new Set(); { const opens = [...sum(share)].map(([k]) => k.split(',').map(Number)).filter(([a, b]) => !edge.has(a) && !edge.has(b)); const out = new Set(); P.forEach((p, i) => { if (!i) return; if (p.door) doored.add(root(i)); if (p.out) out.add(root(i)); });
      for (const d of doored) leads.add(d); for (let more = true; more;) { more = false; for (const [a, b] of opens) if (leads.has(a) !== leads.has(b)) { leads.add(a); leads.add(b); more = true; } }
      for (const [k] of sum(share)) for (const q of k.split(',').map(Number)) if (!anyDoor || (out.has(q) && P[q])) loose.add(q); }
    const ends = new Map(); for (const s of [...segs, ...parts]) for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) { const k = `${Math.floor(x)},${Math.floor(y)}`; if (!ends.has(k)) ends.set(k, []); ends.get(k).push([x, y]); }
    const lines = [...segs, ...parts]; const lineBin = new Map(); lines.forEach((s, i) => { const k = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) * 2)); const was = new Set(); for (let q = 0; q <= k; q++) { const key = `${Math.floor(s[0] + ((s[2] - s[0]) * q) / k)},${Math.floor(s[1] + ((s[3] - s[1]) * q) / k)}`; if (was.has(key)) continue; was.add(key); if (!lineBin.has(key)) lineBin.set(key, []); lineBin.get(key).push(i); } });
    const cells = (M, x, y) => { const out = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const l = M.get(`${Math.floor(x) + a},${Math.floor(y) + b}`); if (l) out.push(...l); } return out; };
    const onto = ([x, y]) => { // a corner of the steps: onto the walls' own corner there, or onto the wall
      let p = null; let d = 0.45; for (const q of cells(ends, x, y)) { const e = Math.hypot(q[0] - x, q[1] - y); if (e < d) { d = e; p = q; } } if (p) return p;
      const L = [...new Set(cells(lineBin, x, y))].map((i) => ({ s: lines[i], ...near(lines[i], x, y) })).filter((q) => q.d < 0.45).sort((a, b) => a.d - b.d);
      for (const b of L.slice(1, 6)) { const a = L[0]; const t = cross(a.s[0], a.s[1], a.s[2], a.s[3], b.s); if (t === null || t < -0.01 || t > 1.01) continue; const c = [a.s[0] + (a.s[2] - a.s[0]) * t, a.s[1] + (a.s[3] - a.s[1]) * t]; if (Math.hypot(c[0] - x, c[1] - y) < 0.45) return c; }
      return L.length ? [L[0].x, L[0].y] : [x, y];
    };
    function shape(o) {
      const W = o.x1 - o.x0 + 5; const H = o.y1 - o.y0 + 5; const m = new Uint8Array(W * H); const X0 = o.x0 - 2; const Y0 = o.y0 - 2;
      for (let y = o.y0; y <= o.y1; y++) for (let x = o.x0; x <= o.x1; x++) if (lab[y * nx + x] === o.id) m[(y - Y0) * W + x - X0] = 1;
      // how wide it is at its widest (steps in from the edge): a hall is narrow and long
      const D = new Uint16Array(W * H); let most = 0; for (let i = W; i < W * H; i++) if (m[i]) D[i] = Math.min(D[i - 1], D[i - W], D[i - W - 1], D[i - W + 1]) + 1; for (let i = W * (H - 1) - 1; i >= 0; i--) if (m[i]) { D[i] = Math.min(D[i], D[i + 1] + 1, D[i + W] + 1, D[i + W - 1] + 1, D[i + W + 1] + 1); if (D[i] > most) most = D[i]; }
      const wide = (most * 2) / Q; o.area = o.n / Q / Q; o.hall = wide <= 3.2 && o.area / wide > wide * 2.2;
      // the outline runs where the steps meet the wall; half the wall's own cell on goes with it
      const V = W + 1; const out = new Map(); const add = (a, c) => { const l = out.get(a); if (l) l.push(c); else out.set(a, [c]); };
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!m[i]) continue; const v = y * V + x; if (!m[i - W]) add(v, v + 1); if (!m[i + 1]) add(v + 1, v + V + 1); if (!m[i + W]) add(v + V + 1, v + V); if (!m[i - 1]) add(v + V, v); }
      const rings = []; const go = (a, c) => [(c % V) - (a % V), Math.floor(c / V) - Math.floor(a / V)];
      for (const [s0, list] of out) while (list.length) {
        const ring = []; let a = s0; let c = list.shift();
        for (;;) { ring.push([(X0 + (a % V)) / Q, (Y0 + Math.floor(a / V)) / Q]); const was = a; a = c; if (a === s0) break; const nexts = out.get(a); if (!nexts || !nexts.length) break; let k = 0; if (nexts.length > 1) { const [dx, dy] = go(was, a); k = Math.max(0, nexts.findIndex((q) => { const [ex, ey] = go(a, q); return dx * ey - dy * ex > 0; })); } c = nexts.splice(k, 1)[0]; }
        rings.push(ring);
      }
      const laid = rings.map((r) => ({ r, a: sizeOf(r) })).filter((q) => q.a > 0 || -q.a > SCRAP).map((q) => ({ a: q.a, p: tidy(plain(q.r, 1.3 / Q).map(onto)) })).filter((q) => q.p.length > 2).sort((a, b) => b.a - a.a);
      if (!laid.length || laid[0].a <= 0) return null;
      const holes = laid.reduce((n, q) => n + Math.max(0, -q.a), 0); if (holes && holes < 0.4 * laid[0].a) o.hall = false; // (a big room with blocks standing in it)
      let pts = laid[0].p; for (const q of laid.slice(1)) if (q.a < 0) pts = slit(pts, q.p);
      return pts.map(([x, y]) => [r4((x + x0) * size), r4((y + y0) * size)]);
    }
    const list = []; for (const o of rooms.values()) { if (o.n / Q / Q < 0.5) continue; const pts = shape(o); if (pts) list.push({ id: o.id, area: o.area, hall: o.hall, open: leads.has(o.id) || (loose.has(o.id) && !(anyDoor && o.hall)), door: doored.has(o.id), pts }); }
    const byId = new Map(list.map((r) => [r.id, r])); const side = (x, y) => sideAt(x / size - x0, y / size - y0);
    const pillars = posts.map((p) => ({ x: (p.x + x0) * size, y: (p.y + y0) * size, r: p.r * size, round: p.round, walls: p.segs.map((i) => walls.indexOf(all[i])) }));
    return { rooms: list, pillars, side, size, at: (x, y) => { const X = Math.floor((x / size - x0) * Q); const Y = Math.floor((y / size - y0) * Q); for (let r = 0; r <= 2; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const i = X + a; const j = Y + b; if (i >= 0 && j >= 0 && i < nx && j < ny && byId.has(lab[j * nx + i])) return byId.get(lab[j * nx + i]); } return null; } };
  }

  // the part of each wall that stands on one of these rooms (ids): [{ i: which wall, a, b: from … to, as shares of it }]
  function border(found, ids, walls) {
    const mine = new Set(ids); const S = found.size; const out = [];
    walls.forEach((w, i) => {
      const [x1, y1, x2, y2] = w.c; const L = Math.hypot(x2 - x1, y2 - y1); if (L < 0.02 * S) return; const nx = -(y2 - y1) / L; const ny = (x2 - x1) / L;
      const n = Math.max(1, Math.ceil((L / S) * 6)); const on = [];
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; const x = x1 + (x2 - x1) * t; const y = y1 + (y2 - y1) * t; on.push([0.22, -0.22, 0.34, -0.34].some((d) => mine.has(found.side(x + nx * d * S, y + ny * d * S)))); }
      if (w.door) { if (on.filter(Boolean).length * 2 >= n) out.push({ i, a: 0, b: 1 }); return; }
      const near1 = (0.45 * S) / L; let from = -1; const runs = [];
      for (let k = 0; k <= n; k++) { if (k < n && on[k]) { if (from < 0) from = k; } else if (from >= 0) { runs.push([from / n, k / n]); from = -1; } }
      const one = []; for (const r of runs) { const p = one[one.length - 1]; if (p && r[0] - p[1] < near1) p[1] = r[1]; else one.push(r); } // (a wall that ends on it hides a bit of the other side)
      for (const r of one) { if (r[0] < near1) r[0] = 0; if (1 - r[1] < near1) r[1] = 1; if ((r[1] - r[0]) * L > 0.3 * S || (r[0] === 0 && r[1] === 1)) out.push({ i, a: r[0], b: r[1] }); }
    });
    return out;
  }

  // loose stretches ([x1, y1, x2, y2]) joined end to end to as few lines as there are → [[[x, y] …] …]
  function chains(segs, size) {
    const key = (x, y) => `${Math.round((x / size) * 20)},${Math.round((y / size) * 20)}`; const at = new Map(); const left = new Set(segs.map((_, i) => i));
    segs.forEach((s, i) => { for (const k of [key(s[0], s[1]), key(s[2], s[3])]) { if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
    const out = []; const ends = (i, k) => (key(segs[i][0], segs[i][1]) === k ? [segs[i][2], segs[i][3]] : [segs[i][0], segs[i][1]]);
    const walk = (i, k) => { // from the corner k on along the stretch i, straight on where several go on
      const P = []; let p = ends(i, k); left.delete(i); P.push(p); let was = key(segs[i][0], segs[i][1]) === k ? [segs[i][0], segs[i][1]] : [segs[i][2], segs[i][3]];
      for (;;) { const q = key(p[0], p[1]); const all = at.get(q); const go = all.filter((j) => left.has(j)); if (!go.length || (all.length !== 2 && all.length !== 4)) return P; const score = (j) => { const e = ends(j, q); const a = Math.hypot(p[0] - was[0], p[1] - was[1]) || 1; const b = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1; return ((p[0] - was[0]) * (e[0] - p[0]) + (p[1] - was[1]) * (e[1] - p[1])) / a / b; }; const j = go.sort((a, b) => score(b) - score(a))[0]; if (all.length === 4 && score(j) < 0.95) return P; const e = ends(j, q); left.delete(j); was = p; p = e; P.push(p); }
    };
    const start = (only) => { for (const i of [...left]) { if (!left.has(i)) continue; for (const [x, y] of [[segs[i][0], segs[i][1]], [segs[i][2], segs[i][3]]]) { const k = key(x, y); if (only && at.get(k).length === 2) continue; out.push([[x, y], ...walk(i, k)]); break; } } };
    start(true); start(false); // (from the free ends and the junctions first; what is left are closed rings)
    return out;
  }

  return { find, border, chains, openings };
})();

if (typeof module === 'object' && module.exports) module.exports = Rooms;
