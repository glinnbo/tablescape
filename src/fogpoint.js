// (12 Dec 2026, the phones' cursor) Is a point of the map revealed to the players? The main process asks this so that the
// phones' automatic route never runs where the table shows fog (it would draw the walls of an unseen corridor). The answer
// is the one the TV's fog canvas gives (scene-view.js paintFogOp), worked out for one point: the fog starts as the map's
// base (cover or clear) and each step of map.fog.ops paints over it in order, so the LAST step that touches the point
// decides. Shapes: rect, circle, poly (rings, even-odd), brush strokes (pts and a radius), sight (the party's view, on a
// dark map only its lit parts) and mask (older steps folded into a picture: its alpha says covered or not; the picture is
// read by the caller, maskOf(op) → { w, h, a: alpha bytes row by row } or null).
// A map without its fog switched on is revealed everywhere. A mask that cannot be read counts as covered (never a leak).
'use strict';

const Vision = require('./renderer/vision');

function bboxOf(op) {
  const B = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x, y, r = 0) => { if (!Number.isFinite(x) || !Number.isFinite(y)) return; B[0] = Math.min(B[0], x - r); B[1] = Math.min(B[1], y - r); B[2] = Math.max(B[2], x + r); B[3] = Math.max(B[3], y + r); };
  const flat = (a, r) => { for (let i = 0; i + 1 < (a || []).length; i += 2) add(a[i], a[i + 1], r); };
  if (op.shape === 'rect') { add(op.x, op.y); add(op.x + op.w, op.y + op.h); } else if (op.shape === 'circle') add(op.x, op.y, op.r);
  else if (op.shape === 'mask') add(op.x + op.w / 2, op.y + op.h / 2, Math.hypot(op.w, op.h) / 2);
  else if (op.shape === 'poly') for (const r of op.rings || []) flat(r);
  else if (op.shape === 'dabs') for (const r of op.polys || []) flat(r);
  else if (op.shape === 'sight') flat(op.pts);
  else flat(op.pts, op.r || 0);
  return B;
}
function nearStroke(pts, r, x, y) {
  if (!pts || pts.length < 2) return false;
  const r2 = r * r;
  if (pts.length < 4) return (pts[0] - x) ** 2 + (pts[1] - y) ** 2 <= r2;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i]; const ay = pts[i + 1]; const bx = pts[i + 2]; const by = pts[i + 3];
    const dx = bx - ax; const dy = by - ay; const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    if ((ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2 <= r2) return true;
  }
  return false;
}

// → (x, y) => true when revealed. One per route: it keeps the boxes of the steps and what each point said.
function make(map, maskOf) {
  const fog = map && map.fog;
  if (!fog || !fog.enabled) return () => true;
  const ops = (fog.ops || []).map((op) => ({ op, b: bboxOf(op) }));
  const base = fog.base === 'clear';
  const memo = new Map();
  // what one step says about the point: 'reveal', 'cover' or null (it does not touch it)
  function says(op, x, y) {
    switch (op.shape) {
      case 'rect': { const x0 = Math.min(op.x, op.x + op.w); const y0 = Math.min(op.y, op.y + op.h); return x >= x0 && y >= y0 && x <= x0 + Math.abs(op.w) && y <= y0 + Math.abs(op.h) ? op.mode : null; }
      case 'circle': return (x - op.x) ** 2 + (y - op.y) ** 2 <= op.r * op.r ? op.mode : null;
      case 'poly': return Vision.inRings(op.rings, x, y) ? op.mode : null;
      case 'dabs': return (op.polys || []).some((r) => Vision.inPoly(r, x, y)) ? op.mode : null;
      case 'sight': {
        if (!op.pts || op.pts.length < 6 || !Vision.inPoly(op.pts, x, y)) return null;
        if (op.lit && !op.lit.some((q) => q && q.length >= 6 && Vision.inPoly(q, x, y))) return null;
        return op.mode;
      }
      case 'mask': {
        const cx = op.x + op.w / 2; const cy = op.y + op.h / 2;
        const a = -((op.rot || 0) * Math.PI) / 180;
        const lx = (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a); const ly = (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
        if (Math.abs(lx) > op.w / 2 || Math.abs(ly) > op.h / 2) return null;
        const M = maskOf ? maskOf(op) : null;
        if (!M || !M.w || !M.h) return 'cover';
        const px = Math.min(M.w - 1, Math.max(0, Math.floor(((lx + op.w / 2) / op.w) * M.w)));
        const py = Math.min(M.h - 1, Math.max(0, Math.floor(((ly + op.h / 2) / op.h) * M.h)));
        return M.a[py * M.w + px] > 127 ? 'cover' : 'reveal';
      }
      default: return nearStroke(op.pts, op.r || 0, x, y) ? op.mode : null;
    }
  }
  return (x, y) => {
    const k = `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
    if (memo.has(k)) return memo.get(k);
    let v = base;
    for (let i = ops.length - 1; i >= 0; i--) {
      const { op, b } = ops[i];
      if (x < b[0] || y < b[1] || x > b[2] || y > b[3]) continue;
      const m = says(op, x, y);
      if (m) { v = m === 'reveal'; break; }
    }
    memo.set(k, v);
    return v;
  };
}

module.exports = { make, bboxOf };
