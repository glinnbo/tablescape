// Draw: what goes along when a wall, a corner or a room's side that is there is dragged (1 Jan 2027, Glinn: "we have
// limited resources when editing walls that were placed"). Only geometry, in map inches, nothing of the screen: the tool
// (oldschool-tool.js) says what is dragged where, plan() gives back every thing that changes, and os.move makes it.
//   lines (walls), areas (rooms: rect, round, poly), pillars, stairs; doors; the lights that hang on a wall
'use strict';

const OldschoolPick = (() => {
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const same = (a, b, e = 2e-3) => Math.abs(a[0] - b[0]) < e && Math.abs(a[1] - b[1]) < e;
  const isBox = (it) => it.kind === 'stairs' || (it.kind === 'area' && (it.shape === 'rect' || it.shape === 'round'));
  const isRing = (it) => it.kind === 'line' && it.pts.length > 3 && same(it.pts[0], it.pts[it.pts.length - 1]);
  // a box's two points as left, top, right, bottom
  const boxOf = (it) => { const [[ax, ay], [bx, by]] = it.pts; return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]; };
  // the corners a hand can take: a line's and a shape's points, a box's four (left top, right top, right bottom, left bottom)
  function corners(it) {
    if (it.kind === 'line') return isRing(it) ? it.pts.slice(0, -1) : it.pts;
    if (it.kind === 'area' && it.shape === 'poly') return it.pts;
    if (it.kind === 'stairs' || (it.kind === 'area' && it.shape === 'rect')) { const [x0, y0, x1, y1] = boxOf(it); return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }
    return [];
  }
  // its straight stretches, in the order of its corners (a round room has none)
  function legs(it) {
    if (it.kind === 'line') return it.pts.slice(1).map((q, i) => [it.pts[i], q]);
    const C = corners(it); return C.map((q, i) => [q, C[(i + 1) % C.length]]);
  }
  // how far p lies from the stretch a-b: along it (t, 0 to L), beside it (off)
  function onLeg([a, b], p) {
    const lx = b[0] - a[0]; const ly = b[1] - a[1]; const L = Math.hypot(lx, ly) || 1e-9; const ux = lx / L; const uy = ly / L;
    const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy; const off = (p[1] - a[1]) * ux - (p[0] - a[0]) * uy; const c = Math.max(0, Math.min(L, t));
    return { t, off, L, ux, uy, dist: Math.hypot(p[0] - a[0] - ux * c, p[1] - a[1] - uy * c) };
  }
  // corners in a straight run are none (the picture puts a pillar at every bend), and none twice; ring: pts without its closing point
  function tidy(pts, ring) {
    const on = (a, b, q) => { const ux = b[0] - a[0]; const uy = b[1] - a[1]; const vx = q[0] - b[0]; const vy = q[1] - b[1]; const k = Math.hypot(ux, uy) * Math.hypot(vx, vy); return Math.abs(ux * vy - uy * vx) < 0.002 * k && ux * vx + uy * vy > 0; };
    const P = []; for (const q of pts) { if (P.length && same(P[P.length - 1], q)) continue; while (P.length >= 2 && on(P[P.length - 2], P[P.length - 1], q)) P.pop(); P.push(q); }
    if (ring) { while (P.length > 3 && on(P[P.length - 1], P[0], P[1])) P.shift(); while (P.length > 3 && on(P[P.length - 2], P[P.length - 1], P[0])) P.pop(); P.push([...P[0]]); }
    return P;
  }
  // a box with one corner (i, as corners()) or one side (0 top, 1 right, 2 bottom, 3 left) at p, never smaller than min
  function boxTo(it, part, i, p, min) {
    let [x0, y0, x1, y1] = boxOf(it);
    const left = part === 'corner' ? i === 0 || i === 3 : i === 3; const right = part === 'corner' ? !left : i === 1; const top = part === 'corner' ? i < 2 : i === 0; const bottom = part === 'corner' ? !top : i === 2;
    if (left) x0 = Math.min(p[0], x1 - min.w); if (right) x1 = Math.max(p[0], x0 + min.w); if (top) y0 = Math.min(p[1], y1 - min.h); if (bottom) y1 = Math.max(p[1], y0 + min.h);
    return [[r4(x0), r4(y0)], [r4(x1), r4(y1)]];
  }

  // what(d): part 'corner' (at, to; only: the one line that is picked, rooms stay), 'side' (id, i, to), 'body' (id, dx, dy)
  // g: a square; min { w, h }: the smallest box; lights: [{ id, x, y, rotation }] that hang on a wall
  // → null (nothing changes, or it cannot be), or { items: [the changed things], doors: [{ id, x1 … }], gone: [door ids], lights }
  function plan(os, d, { g, min, lights = [] }) {
    const next = new Map(); const now = (it) => next.get(it.id) || it; const E = 0.05 * g;
    const walls = os.items.filter((it) => it.kind === 'line'); const main = new Set();
    const put = (it, pts) => { next.set(it.id, { ...it, pts }); };
    const setPts = (it, where, to) => { const P = now(it).pts.map((q, i) => (where(it.pts[i], i) ? [r4(to[0]), r4(to[1])] : q)); put(it, P); };
    // ---------- the thing in the hand
    if (d.part === 'corner') {
      let to = d.to; const rooms = d.only ? [] : os.items.filter((it) => (it.kind === 'area' || it.id === d.id) && corners(it).some((q) => same(q, d.at)));
      for (const it of rooms) if (isBox(it)) { const i = corners(it).findIndex((q) => same(q, d.at)); const B = boxTo(it, 'corner', i, to, min); to = corners({ ...it, pts: B })[i]; } // (no smaller than min: the walls that meet there stop with it)
      for (const it of rooms) { const i = corners(it).findIndex((q) => same(q, d.at)); main.add(it.id); if (isBox(it)) put(it, boxTo(it, 'corner', i, to, min)); else setPts(it, (q) => same(q, d.at), to); }
      if (d.what !== 'stairs') for (const it of walls) if (it.pts.some((q) => same(q, d.at))) { main.add(it.id); setPts(it, (q) => same(q, d.at), to); }
    } else {
      const it = os.items.find((x) => x.id === d.id); if (!it) return null; main.add(it.id);
      if (d.part === 'side') {
        if (isBox(it)) put(it, boxTo(it, 'side', d.i, d.to, min));
        else { // (a shape's side: it goes across itself, both its corners along)
          const C = corners(it); const a = C[d.i]; const b = C[(d.i + 1) % C.length]; const L = onLeg([a, b], a); const k = (d.to[0] - a[0]) * -L.uy + (d.to[1] - a[1]) * L.ux;
          const by = [-L.uy * k, L.ux * k]; put(it, it.pts.map((q, i) => (i === d.i || i === (d.i + 1) % C.length ? [r4(q[0] + by[0]), r4(q[1] + by[1])] : q)));
        }
      } else {
        put(it, it.pts.map(([x, y]) => [r4(x + d.dx), r4(y + d.dy)]));
        if (it.kind === 'line') for (const w of walls) if (w !== it && w.pts.some((q) => it.pts.some((z) => same(q, z)))) setMany(w, it.pts, d.dx, d.dy); // (the walls that meet at its corners stretch along)
      }
    }
    function setMany(w, at, dx, dy) { put(w, now(w).pts.map((q, i) => (at.some((z) => same(w.pts[i], z)) ? [r4(w.pts[i][0] + dx), r4(w.pts[i][1] + dy)] : q))); }
    // ---------- walls that end on a wall or a room's side that moved go along with their end
    const held = new Set(); // (an end goes once)
    for (const w of walls) { const n = next.get(w.id); if (n) n.pts.forEach((q, i) => { if (!same(q, w.pts[i], 1e-6)) held.add(`${w.id}|${i}`); }); }
    for (let round = 0, more = true; more && round < 12; round++) {
      more = false;
      for (const w of walls) {
        if (isRing(w) || (main.has(w.id) && d.part === 'body')) continue;
        for (const i of [0, w.pts.length - 1]) {
          if (held.has(`${w.id}|${i}`)) continue; const p = w.pts[i]; let to = null;
          for (const it of os.items) { if (it === w || !next.has(it.id) || !(it.kind === 'line' || it.kind === 'area')) continue; to = carry(it, next.get(it.id), p, E); if (to) break; }
          if (!to || same(to, p, 1e-6)) continue;
          held.add(`${w.id}|${i}`); put(w, now(w).pts.map((q, k) => (k === i ? [r4(to[0]), r4(to[1])] : q))); more = true;
        }
      }
    }
    // ---------- tidy; a wall with no length left: this cannot be
    const items = [];
    for (const it of os.items) {
      const n = next.get(it.id); if (!n || n.pts.every((q, i) => same(q, it.pts[i], 1e-6))) continue;
      if (n.kind === 'line') { const ring = isRing(n); const P = tidy(ring ? n.pts.slice(0, -1) : n.pts, ring); if (P.length < (ring ? 4 : 2)) return null; items.push({ ...n, pts: P }); n.raw = n.pts; } else items.push(n);
    }
    if (!items.length) return null;
    // ---------- the doors in what moved
    const doors = []; const gone = []; const moved = os.items.filter((it) => (it.kind === 'line' || it.kind === 'area') && items.some((x) => x.id === it.id)).sort((a, b) => (b.kind === 'line') - (a.kind === 'line'));
    for (const q of os.doors) {
      for (const it of moved) {
        const to = doorAlong(it, next.get(it.id), q, d.part === 'body' && it.id === d.id, g); if (to === undefined) continue;
        if (!to) gone.push(q.id); else if (['x1', 'y1', 'x2', 'y2'].some((k) => Math.abs(to[k] - q[k]) > 1e-3)) doors.push({ id: q.id, ...to });
        break;
      }
    }
    { // (a wall made shorter pushes its doors together: one that would lie over another goes)
      const where = new Map(doors.map((q) => [q.id, q])); const mid = (q) => [(q.x1 + q.x2) / 2, (q.y1 + q.y2) / 2]; const len = (q) => Math.hypot(q.x2 - q.x1, q.y2 - q.y1); const stay = os.doors.filter((q) => !where.has(q.id) && !gone.includes(q.id));
      for (const q of [...doors]) { const hit = stay.some((o) => { const L = onLeg([[q.x1, q.y1], [q.x2, q.y2]], mid(o)); return Math.abs(L.off) < 0.1 * g && Math.abs(L.t - L.L / 2) < (len(q) + len(o)) / 2 - 0.05 * g; }); if (hit) { doors.splice(doors.indexOf(q), 1); gone.push(q.id); } else stay.push(q); }
    }
    // ---------- the lights on them: those nearer to a wall that moved than to one that stands
    const hung = [];
    for (const f of lights) {
      let best = null;
      for (const it of os.items) {
        if (it.kind !== 'line' && it.kind !== 'area') continue; const n = next.get(it.id);
        if (it.shape === 'round') { const a = offRound(it, [f.x, f.y]); if (a && a.dist < 0.6 * g && (!best || a.dist < best.dist)) best = { dist: a.dist, n, it }; continue; }
        if (it.kind === 'area' && it.shape !== 'rect' && it.shape !== 'poly') continue;
        legs(it).forEach((l, i) => { const o = onLeg(l, [f.x, f.y]); const reach = (it.kind === 'line' ? (it.w || 0.5 * g) / 2 : 0) + 0.5 * g; if (o.t < -E || o.t > o.L + E || o.dist > reach || (best && o.dist >= best.dist)) return; best = { dist: o.dist, n, it, i, o, l }; });
      }
      if (!best || !best.n) continue;
      if (best.it.shape === 'round') { const a = offRound(best.it, [f.x, f.y]); const b = boxOf(best.n); const P = at(b, a.a); const w = at(boxOf(best.it), a.a); hung.push({ id: f.id, x: r4(f.x + P[0] - w[0]), y: r4(f.y + P[1] - w[1]), rotation: f.rotation || 0 }); continue; }
      const m = legs({ ...best.n, pts: best.n.raw || best.n.pts })[best.i]; const o = best.o; const N = onLeg(m, m[0]); const whole = d.part === 'body' && best.it.id === d.id;
      const p = whole ? [m[0][0] + N.ux * o.t, m[0][1] + N.uy * o.t] : carry(best.it, best.n, [best.l[0][0] + o.ux * o.t, best.l[0][1] + o.uy * o.t], E); if (!p) continue;
      const turn = Math.atan2(N.uy, N.ux) - Math.atan2(o.uy, o.ux);
      const to = { id: f.id, x: r4(p[0] - N.uy * o.off), y: r4(p[1] + N.ux * o.off), rotation: Math.round(((f.rotation || 0) + (turn * 180) / Math.PI) * 10) / 10 };
      if (Math.hypot(to.x - f.x, to.y - f.y) > 1e-3) hung.push(to);
    }
    return { items, doors, gone, lights: hung };
  }
  const at = ([x0, y0, x1, y1], a) => [(x0 + x1) / 2 + ((x1 - x0) / 2) * Math.cos(a), (y0 + y1) / 2 + ((y1 - y0) / 2) * Math.sin(a)];
  // a round room's outline: the angle p lies at and how far beside it
  function offRound(it, p) {
    const b = boxOf(it); const rx = (b[2] - b[0]) / 2; const ry = (b[3] - b[1]) / 2; if (!(rx > 0 && ry > 0)) return null;
    const a = Math.atan2((p[1] - (b[1] + b[3]) / 2) / ry, (p[0] - (b[0] + b[2]) / 2) / rx); const q = at(b, a);
    return { a, dist: Math.hypot(p[0] - q[0], p[1] - q[1]), out: Math.hypot((p[0] - (b[0] + b[2]) / 2) / rx, (p[1] - (b[1] + b[3]) / 2) / ry) > 1 };
  }
  // where a stretch went: the place on it that p had. Moved across itself or made longer, p stays where it was along it; bent
  // to another way, it keeps its share of the length
  function carry(it, n, p, E) {
    if (it.shape === 'round') { const a = offRound(it, p); return a && a.dist < E ? at(boxOf(n), a.a) : null; }
    const A = legs(it); const B = legs({ ...n, pts: n.raw || n.pts });
    for (let i = 0; i < A.length; i++) {
      const o = onLeg(A[i], p); if (o.dist > E) continue; const m = onLeg(B[i], p); // (m.L: how long it is now)
      const level = Math.abs(o.ux * m.uy - o.uy * m.ux) < 1e-3 && o.ux * m.ux + o.uy * m.uy > 0;
      const t = level ? Math.max(0, Math.min(m.L, m.t)) : (Math.max(0, Math.min(o.L, o.t)) / o.L) * m.L;
      return [B[i][0][0] + m.ux * t, B[i][0][1] + m.uy * t];
    }
    return null;
  }
  // a door in a wall that moved: undefined (not in this one), null (no room for it any more), or its two ends. whole: the
  // wall went as it is, the door with it
  function doorAlong(it, n, q, whole, g) {
    const len = Math.hypot(q.x2 - q.x1, q.y2 - q.y1); const mid = [(q.x1 + q.x2) / 2, (q.y1 + q.y2) / 2]; const out = (a, b) => ({ x1: r4(a[0]), y1: r4(a[1]), x2: r4(b[0]), y2: r4(b[1]) });
    if (it.shape === 'round') {
      const o = offRound(it, mid); if (!o || o.dist > 0.2 * g) return undefined; const b = boxOf(n); const r = (b[2] - b[0] + b[3] - b[1]) / 4; if (len > r * 1.5) return null;
      const h = Math.asin(Math.min(1, len / 2 / r)); const P = [at(b, o.a - h), at(b, o.a + h)]; const turned = (P[1][0] - P[0][0]) * (q.x2 - q.x1) + (P[1][1] - P[0][1]) * (q.y2 - q.y1) < 0; return turned ? out(P[1], P[0]) : out(P[0], P[1]);
    }
    if (it.kind === 'area' && it.shape !== 'rect' && it.shape !== 'poly') return undefined;
    const A = legs(it); const B = legs({ ...n, pts: n.raw || n.pts }); const reach = it.kind === 'line' ? (it.w || 0.5 * g) / 2 + 0.1 * g : 0.12 * g;
    for (let i = 0; i < A.length; i++) {
      const o = onLeg(A[i], mid); if (Math.abs(o.off) > reach || o.t < -0.02 * g || o.t > o.L + 0.02 * g) continue;
      const along = ((q.x2 - q.x1) * o.ux + (q.y2 - q.y1) * o.uy) / (len || 1); if (Math.abs(along) < 0.9) continue; // (one round the corner)
      const m = onLeg(B[i], mid); if (m.L < len - 0.02 * g) return null;
      const level = Math.abs(o.ux * m.uy - o.uy * m.ux) < 1e-3 && o.ux * m.ux + o.uy * m.uy > 0; let t = whole ? o.t : level ? m.t : (o.t / o.L) * m.L; t = Math.max(len / 2, Math.min(m.L - len / 2, t));
      const s = along < 0 ? -1 : 1; const c = [B[i][0][0] + m.ux * t - m.uy * o.off, B[i][0][1] + m.uy * t + m.ux * o.off]; const k = (len / 2) * s; return out([c[0] - m.ux * k, c[1] - m.uy * k], [c[0] + m.ux * k, c[1] + m.uy * k]);
    }
    return undefined;
  }
  return { corners, legs, onLeg, offRound, boxOf, isBox, isRing, tidy, plan, at, same };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = OldschoolPick; // (the checks look at it without a window)
