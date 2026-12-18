// Neon text (7 Dec 2026): a neon sign of letters. The text becomes tubes, letter by letter, from a small alphabet of
// lines and arcs ("Block": capitals, digits, the common marks); the tubes are laid into a box and the box onto the
// four corners of the sign on the map, so pulling a corner bends every letter (perspective). What comes out are the
// ordinary strokes of a painted Neon sign (neon.js draws them, lights the map with them, mirrors them in the wet
// street); the text and the corners are kept beside them (fx.sign) to type it again or pull a corner.
// Shared: the map's state makes the strokes (mapstate.js), the GM screen lays out a new sign.
'use strict';

const NeonText = (() => {
  const MAX = 40; // letters in one sign
  const GAP = 0.22; // between two letters (the letters are 1 high)
  const PAD = 0.15; // round the letters, to the sign's four corners (so a corner is not on a letter)
  const H = 1 + 2 * PAD; // how high the sign's box is
  const r3 = (v) => Math.round(v * 1000) / 1000;
  // an arc of an ellipse, in degrees; y points down, so 0° is right, 90° down, -90° up
  const arc = (cx, cy, rx, ry, a0, a1, n = 0) => {
    const N = n || Math.max(4, Math.ceil(Math.abs(a1 - a0) / 15)); const out = [];
    for (let i = 0; i <= N; i++) { const a = ((a0 + ((a1 - a0) * i) / N) * Math.PI) / 180; out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
    return out;
  };
  const ring = (cx, cy, rx, ry) => ({ p: arc(cx, cy, rx, ry, 0, 360, 24).slice(0, -1), closed: true });
  const dot = (x, y) => ({ p: [[x, y]] });
  const ln = (...p) => ({ p });
  const S_UP = arc(0.3, 0.26, 0.28, 0.26, -20, -270); const S_LOW = arc(0.3, 0.76, 0.3, 0.24, -90, 160);
  const P_BOWL = [[0, 1], [0, 0], [0.34, 0], ...arc(0.34, 0.27, 0.26, 0.27, -90, 90), [0, 0.54]];
  // the Block alphabet: each letter is w wide and 1 high (0 the top of a capital, 1 the line it stands on), a list of tubes
  const BLOCK = {
    A: { w: 0.7, t: [ln([0, 1], [0.35, 0], [0.7, 1]), ln([0.14, 0.62], [0.56, 0.62])] },
    B: { w: 0.6, t: [ln([0, 1], [0, 0], [0.3, 0], ...arc(0.3, 0.25, 0.24, 0.25, -90, 90), [0, 0.5]), ln(...arc(0.32, 0.75, 0.28, 0.25, -90, 90), [0, 1])] },
    C: { w: 0.62, t: [ln(...arc(0.36, 0.5, 0.36, 0.5, -50, -310))] },
    D: { w: 0.64, t: [{ p: [[0, 0], [0.24, 0], ...arc(0.24, 0.5, 0.4, 0.5, -90, 90), [0, 1]], closed: true }] },
    E: { w: 0.56, t: [ln([0.56, 0], [0, 0], [0, 1], [0.56, 1]), ln([0, 0.5], [0.42, 0.5])] },
    F: { w: 0.54, t: [ln([0.54, 0], [0, 0], [0, 1]), ln([0, 0.5], [0.4, 0.5])] },
    G: { w: 0.72, t: [ln(...arc(0.36, 0.5, 0.36, 0.5, -50, -360), [0.42, 0.5])] },
    H: { w: 0.64, t: [ln([0, 0], [0, 1]), ln([0.64, 0], [0.64, 1]), ln([0, 0.5], [0.64, 0.5])] },
    I: { w: 0.04, t: [ln([0.02, 0], [0.02, 1])] },
    J: { w: 0.5, t: [ln([0.5, 0], [0.5, 0.72], ...arc(0.25, 0.72, 0.25, 0.28, 0, 180))] },
    K: { w: 0.6, t: [ln([0, 0], [0, 1]), ln([0.58, 0], [0, 0.6]), ln([0.19, 0.4], [0.6, 1])] },
    L: { w: 0.52, t: [ln([0, 0], [0, 1], [0.52, 1])] },
    M: { w: 0.82, t: [ln([0, 1], [0, 0], [0.41, 0.7], [0.82, 0], [0.82, 1])] },
    N: { w: 0.66, t: [ln([0, 1], [0, 0], [0.66, 1], [0.66, 0])] },
    O: { w: 0.7, t: [ring(0.35, 0.5, 0.35, 0.5)] },
    P: { w: 0.6, t: [ln(...P_BOWL)] },
    Q: { w: 0.7, t: [ring(0.35, 0.5, 0.35, 0.5), ln([0.44, 0.74], [0.72, 1.03])] },
    R: { w: 0.6, t: [ln(...P_BOWL), ln([0.3, 0.54], [0.6, 1])] },
    S: { w: 0.6, t: [ln(...S_UP, ...S_LOW.slice(1))] },
    T: { w: 0.64, t: [ln([0, 0], [0.64, 0]), ln([0.32, 0], [0.32, 1])] },
    U: { w: 0.64, t: [ln([0, 0], [0, 0.68], ...arc(0.32, 0.68, 0.32, 0.32, 180, 0), [0.64, 0])] },
    V: { w: 0.66, t: [ln([0, 0], [0.33, 1], [0.66, 0])] },
    W: { w: 0.9, t: [ln([0, 0], [0.22, 1], [0.45, 0.3], [0.68, 1], [0.9, 0])] },
    X: { w: 0.62, t: [ln([0, 0], [0.62, 1]), ln([0.62, 0], [0, 1])] },
    Y: { w: 0.64, t: [ln([0, 0], [0.32, 0.5], [0.64, 0]), ln([0.32, 0.5], [0.32, 1])] },
    Z: { w: 0.6, t: [ln([0, 0], [0.6, 0], [0, 1], [0.6, 1])] },
    0: { w: 0.58, t: [ring(0.29, 0.5, 0.29, 0.5)] },
    1: { w: 0.28, t: [ln([0, 0.22], [0.28, 0], [0.28, 1])] },
    2: { w: 0.62, t: [ln(...arc(0.31, 0.29, 0.31, 0.29, 190, 400), [0, 1], [0.62, 1])] },
    3: { w: 0.58, t: [ln(...arc(0.28, 0.25, 0.28, 0.25, -160, 90), ...arc(0.28, 0.75, 0.3, 0.25, -90, 160).slice(1))] },
    4: { w: 0.68, t: [ln([0.5, 1], [0.5, 0], [0, 0.7], [0.68, 0.7])] },
    5: { w: 0.58, t: [ln([0.54, 0], [0.06, 0], [0.04, 0.44], ...arc(0.27, 0.68, 0.31, 0.32, -125, 150))] },
    6: { w: 0.6, t: [ln(...arc(0.6, 0.68, 0.6, 0.68, -100, -180), ...arc(0.3, 0.68, 0.3, 0.32, 180, -180, 24).slice(1))] },
    7: { w: 0.58, t: [ln([0, 0], [0.58, 0], [0.2, 1])] },
    8: { w: 0.58, t: [ring(0.29, 0.25, 0.24, 0.25), ring(0.29, 0.75, 0.29, 0.25)] },
    9: { w: 0.6, t: [ln(...arc(0.3, 0.32, 0.3, 0.32, 360, 0, 24), ...arc(0, 0.32, 0.6, 0.68, 0, 80).slice(1))] },
    '.': { w: 0.08, t: [dot(0.04, 0.97)] },
    ',': { w: 0.1, t: [ln([0.08, 0.92], [0.02, 1.14])] },
    '!': { w: 0.08, t: [ln([0.04, 0], [0.04, 0.7]), dot(0.04, 0.97)] },
    '?': { w: 0.54, t: [ln(...arc(0.27, 0.26, 0.27, 0.26, -170, 90), [0.27, 0.7]), dot(0.27, 0.97)] },
    '-': { w: 0.4, t: [ln([0, 0.5], [0.4, 0.5])] },
    '+': { w: 0.5, t: [ln([0, 0.5], [0.5, 0.5]), ln([0.25, 0.25], [0.25, 0.75])] },
    '=': { w: 0.5, t: [ln([0, 0.38], [0.5, 0.38]), ln([0, 0.64], [0.5, 0.64])] },
    '&': { w: 0.66, t: [ln([0.66, 1], [0.171, 0.3], ...arc(0.31, 0.2, 0.16, 0.2, 150, 400).slice(1), ...arc(0.28, 0.72, 0.28, 0.28, 215, -10), [0.66, 0.48])] },
    "'": { w: 0.06, t: [ln([0.03, 0], [0.03, 0.22])] },
    '"': { w: 0.22, t: [ln([0.03, 0], [0.03, 0.22]), ln([0.19, 0], [0.19, 0.22])] },
    ':': { w: 0.08, t: [dot(0.04, 0.36), dot(0.04, 0.9)] },
    '·': { w: 0.08, t: [dot(0.04, 0.52)] },
    '/': { w: 0.42, t: [ln([0, 1], [0.42, 0])] },
    '$': { w: 0.6, t: [ln(...S_UP, ...S_LOW.slice(1)), ln([0.3, -0.1], [0.3, 1.1])] },
    '#': { w: 0.66, t: [ln([0.24, 0.1], [0.14, 0.9]), ln([0.52, 0.1], [0.42, 0.9]), ln([0.04, 0.36], [0.66, 0.36]), ln([0, 0.64], [0.62, 0.64])] },
    '%': { w: 0.7, t: [ln([0.08, 1], [0.62, 0]), ring(0.14, 0.2, 0.14, 0.18), ring(0.56, 0.8, 0.14, 0.18)] },
    '*': { w: 0.44, t: [ln([0.22, 0.08], [0.22, 0.56]), ln([0.02, 0.2], [0.42, 0.44]), ln([0.42, 0.2], [0.02, 0.44])] },
    '<': { w: 0.44, t: [ln([0.44, 0.16], [0, 0.5], [0.44, 0.84])] },
    '>': { w: 0.44, t: [ln([0, 0.16], [0.44, 0.5], [0, 0.84])] },
    '(': { w: 0.24, t: [ln(...arc(0.5, 0.5, 0.5, 0.62, -120, -240))] },
    ')': { w: 0.24, t: [ln(...arc(-0.26, 0.5, 0.5, 0.62, -60, 60))] },
    '_': { w: 0.56, t: [ln([0, 1], [0.56, 1])] },
    ' ': { w: 0.4, t: [] },
  };
  const FACES = { block: BLOCK };
  // the letters a sign is made of: capitals; ä ö ü keep their two dots, other accents go, ß is SS; what the alphabet
  // does not know is left out
  function glyphs(text, face = 'block') {
    const F = FACES[face] || BLOCK; const out = [];
    const plain = String(text == null ? '' : text).replace(/ß/g, 'SS').replace(/[–—]/g, '-').replace(/[’‘`´]/g, "'").replace(/[“”„]/g, '"').replace(/[•∙]/g, '·');
    for (const raw of plain.toUpperCase().normalize('NFD')) {
      if (raw === '̈') { const last = out[out.length - 1]; if (last && 'AOU'.includes(last.ch) && !last.dots) last.dots = true; continue; }
      const g = F[raw];
      if (g) out.push({ ch: raw, g });
    }
    return out;
  }
  // (audit YJ31) the letters of a text a sign cannot draw ("日本", "★"), each once; [] when it knows them all
  function unknown(text, face = 'block') {
    const F = FACES[face] || BLOCK; const out = [];
    const plain = String(text == null ? '' : text).replace(/ß/g, 'SS').replace(/[–—]/g, '-').replace(/[’‘`´]/g, "'").replace(/[“”„]/g, '"').replace(/[•∙]/g, '·');
    for (const ch of plain) {
      if (/\s/.test(ch)) continue;
      const base = ch.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (![...base].every((c) => F[c]) && !out.includes(ch)) out.push(ch);
    }
    return out;
  }
  // the text as it is kept: one line, no more than MAX letters, something to draw in it
  function clean(text) {
    const s = String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX).trim();
    return glyphs(s).some((x) => x.g.t.length) ? s : '';
  }
  // the tubes of a text in a box W wide and H high (the letters stand from PAD to PAD + 1):
  // [{ g: which letter, cx: its middle, closed, p: [[x, y] …] }]
  function layout(text, face = 'block') {
    let x = PAD; let n = 0; const tubes = [];
    for (const { g, dots } of glyphs(text, face)) {
      if (g.t.length) {
        for (const t of g.t) tubes.push({ g: n, cx: x + g.w / 2, closed: !!t.closed, p: t.p.map(([a, b]) => [x + a, PAD + b]) });
        if (dots) for (const dx of [0.3, 0.7]) tubes.push({ g: n, cx: x + g.w / 2, closed: false, p: [[x + g.w * dx, PAD - 0.2]] });
        n++;
      }
      x += g.w + GAP;
    }
    return { tubes, W: Math.max(0.2, x - GAP - PAD) + 2 * PAD, H, n };
  }
  // the box (0…W, 0…H) onto four corners (top left, top right, bottom right, bottom left): a perspective
  function quadMap(W, H, q) {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
    const dx1 = x1 - x2; const dx2 = x3 - x2; const dx3 = x0 - x1 + x2 - x3; const dy1 = y1 - y2; const dy2 = y3 - y2; const dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1; const g = (dx3 * dy2 - dx2 * dy3) / den; const h = (dx1 * dy3 - dx3 * dy1) / den;
    const a = x1 - x0 + g * x1; const b = x3 - x0 + h * x3; const d = y1 - y0 + g * y1; const e = y3 - y0 + h * y3;
    return ([u, v]) => { const s = u / W; const t = v / H; const w = g * s + h * t + 1; return [(a * s + b * t + x0) / w, (d * s + e * t + y0) / w]; };
  }
  // four corners a sign can lie on: all numbers, a quad with no dent and no fold, no side or diagonal next to nothing
  // (k: one square). Either way round: a sign seen from behind reads mirrored
  function fits(q, k = 1) {
    if (!Array.isArray(q) || q.length !== 8 || q.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e7)) return false;
    let sign = 0; let area = 0;
    for (let i = 0; i < 4; i++) {
      const ax = q[2 * i]; const ay = q[2 * i + 1]; const bx = q[(2 * i + 2) % 8]; const by = q[(2 * i + 3) % 8]; const cx = q[(2 * i + 4) % 8]; const cy = q[(2 * i + 5) % 8];
      if (Math.hypot(bx - ax, by - ay) < 0.08 * k) return false;
      const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
      if (Math.abs(z) < 0.004 * k * k) return false;
      if (sign && Math.sign(z) !== sign) return false;
      sign = Math.sign(z); area += ax * by - bx * ay;
    }
    return Math.abs(area) / 2 >= 0.02 * k * k;
  }
  // the strokes of a sign: as a painted Neon sign has them, with g (which letter, for the flicker) and h (how high
  // that letter stands on the map: a far letter of a sign in perspective takes a thinner tube)
  function strokes(text, q, k = 1, face = 'block') {
    const L = layout(text, face); const M = quadMap(L.W, H, q); const out = [];
    L.tubes.forEach((t, j) => {
      const pts = [];
      for (const p of t.p) { const [x, y] = M(p); if (!Number.isFinite(x) || !Number.isFinite(y)) return; pts.push(r3(x), r3(y)); }
      const a = M([t.cx, PAD]); const b = M([t.cx, PAD + 1]);
      const st = { sid: `t${j}`, r: r3(0.16 * k), pts, g: t.g, h: r3(Math.hypot(b[0] - a[0], b[1] - a[1])) };
      if (t.closed) st.poly = true;
      out.push(st);
    });
    return out;
  }
  // a new sign lying flat: its middle at (x, y), its letters h high
  function flat(text, x, y, h, face = 'block') {
    const W = layout(text, face).W * h; const hh = H * h;
    return [x - W / 2, y - hh / 2, x + W / 2, y - hh / 2, x + W / 2, y + hh / 2, x - W / 2, y + hh / 2].map(r3);
  }
  // the corners after the text changed: the left side stays, the right side goes as far as the new text is long,
  // along the sign as it lies (in its perspective); where that cannot be, straight along its upper and lower side
  function retyped(q, was, text, k = 1, face = 'block') {
    const W0 = layout(was, face).W; const W1 = layout(text, face).W;
    if (Math.abs(W1 - W0) < 1e-6) return q.slice();
    const M = quadMap(W0, H, q); const tr = M([W1, 0]); const br = M([W1, H]); const f = W1 / W0;
    // (the new corner lies ahead on its side, and no more than four times as far as straight would take it: beyond
    // the point where the sign's lines meet, the letters would turn over or run off the map)
    const ahead = (p, i, j) => {
      const along = (p[0] - q[i]) * (q[j] - q[i]) + (p[1] - q[i + 1]) * (q[j + 1] - q[i + 1]);
      return along > 0 && Math.hypot(p[0] - q[i], p[1] - q[i + 1]) < 4 * f * Math.hypot(q[j] - q[i], q[j + 1] - q[i + 1]);
    };
    const out = [q[0], q[1], tr[0], tr[1], br[0], br[1], q[6], q[7]].map(r3);
    if (ahead(tr, 0, 2) && ahead(br, 6, 4) && fits(out, k)) return out;
    return [q[0], q[1], q[0] + (q[2] - q[0]) * f, q[1] + (q[3] - q[1]) * f, q[6] + (q[4] - q[6]) * f, q[7] + (q[5] - q[7]) * f, q[6], q[7]].map(r3);
  }
  // is a point inside the sign's four corners
  function inside(q, x, y) {
    let inQ = false;
    for (let i = 0, j = 6; i < 8; j = i, i += 2) if ((q[i + 1] > y) !== (q[j + 1] > y) && x < ((q[j] - q[i]) * (y - q[i + 1])) / (q[j + 1] - q[i + 1]) + q[i]) inQ = !inQ;
    return inQ;
  }
  const areaOf = (q) => { let a = 0; for (let i = 0; i < 8; i += 2) a += q[i] * q[(i + 3) % 8] - q[(i + 2) % 8] * q[i + 1]; return Math.abs(a) / 2; };
  return { MAX, H, FACES, clean, unknown, glyphs, layout, quadMap, fits, strokes, flat, retyped, inside, areaOf };
})();

if (typeof module === 'object' && module.exports) module.exports = NeonText;
