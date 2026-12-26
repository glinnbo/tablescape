// Review 14 Dec 2026 (Glinn: "I want to add at least four more types of daylight"): the kinds of Effects → Lights →
// Daylight beside Window light and Light shaft. Each one BRIGHTENS THE MAP ITSELF: its light is drawn on a layer of its
// own (scene-view.js, cv.sun) that the page lays over the map picture in 'color-dodge' mode. A colour c there turns the
// floor under it into floor / (1 - c): the map's own colour multiplied up, so a dark floor stays dark-ish and keeps its
// hue, a mid floor gets lighter, warmer and richer, and nothing is laid over the map as a white film (the reason the
// old Sun through leaves was taken out in Beta 3.63: it read as mist). The colours below are written as those gains.
//   Sun through leaves  ('leafsun', painted) the real shadow of a canopy of single branches that swing and bend (below)
//   Dappled light       ('dapple', painted)  soft spots of sun of several sizes, a few sharper, swaying in the wind and
//                       slowly coming and going, more of them under the canopy's gaps; the ground between a touch
//                       darker and cooler (drawn on the effects layer). Sunlight or Moonlight (cool, dimmer). An old
//                       area of the kind Rays draws as God rays.
//   God rays            ('godrays', painted) wide soft beams side by side from one direction, fanning a little,
//                       breathing; dust glinting in them (the effects layer)
//   Lens flare          ('flare', a click) a soft halo that lights the ground round it and a faint ring; its hot core,
//                       thin star streaks and a ring of light lie on top (the effects layer)
//   Stained glass       ('glass', a click, turned) a leaded window thrown long on the floor in coloured patches, dark
//                       lead lines, soft edges, a little brighter and dimmer as clouds pass
//   Sun patch           ('sunpatch', a click) a plain warm pool of sun with a soft ragged edge that slowly creeps
// The time: each effect's own clock (FXDATA.phaseT), rates that never change with a setting; nothing hands the time to
// the graphics card (CLAUDE.md, Animation).
'use strict';
const Daylight = (() => {
  const TAU = Math.PI * 2;
  const fract = (x) => x - Math.floor(x);
  const h = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453123);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const EMIT = new Set(['flare', 'glass', 'sunpatch']);
  const AREA = new Set(['leafsun', 'dapple', 'godrays']);
  const isSun = (f) => !!f && ((f.kind === 'emitter' && EMIT.has(f.preset)) || (f.kind === 'region' && AREA.has(f.preset)));
  // ---- the colours: how many times brighter the map gets in red, green and blue at full strength ----
  const hx = (v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');
  const gain = (r, g, b) => `#${hx(1 - 1 / r)}${hx(1 - 1 / g)}${hx(1 - 1 / b)}`;
  const SUN = gain(2.3, 2.0, 1.5);
  const MOON = gain(1.3, 1.5, 1.95);
  const LEAF_SUN = gain(2.9, 2.45, 1.7); const LEAF_MOON = gain(1.5, 1.8, 2.5); // (a dapple is small: it needs more to read)
  const FLARE = { sun: gain(2.6, 2.15, 1.5), white: gain(2.2, 2.25, 2.35), cool: gain(1.5, 1.95, 2.7), violet: gain(2.1, 1.5, 2.7) };
  const FLARE_HI = { sun: '#ffd88c', white: '#eef2ff', cool: '#a4d0ff', violet: '#d8a4ff' }; // its sparks, on top
  const warmthOf = (f) => clamp(Number(f.warmth ?? 0.5) || 0, 0, 1);
  // (review 14 Dec 2026, Glinn: "a color slider for all of them … Maybe a hue slider") Hue (f.hue): none or 0 is the
  // kind's own colour; 1 … 360 a hue round the circle (in steps of 5°), still a gain, so the floor gets lighter in it
  const hueOf = (f) => { const v = Number(f.hue); return Number.isFinite(v) && v >= 1 && v <= 360 ? (Math.round(v / 5) * 5) % 360 : null; };
  const hueRgb = (d) => [0, 8, 4].map((n) => { const k = (n + d / 30) % 12; return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); });
  // k: how strong (as the own colour of that kind); sat: 1 the full hue, 0 white
  const hueGain = (d, k = 1, sat = 1) => { const c = hueRgb(d).map((v) => 1 - sat + sat * v); k *= 1.3 - 0.45 * (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]); /* (a blue reads darker than a yellow: a little more of it) */ return gain(...c.map((v) => 1 + k * (0.45 + 1.1 * v))); };
  const rotRgb = (q, d) => { // a colour turned round the hue circle by d degrees (its lightness and saturation kept)
    const [r, g, b] = q.map((v) => v / 255); const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const l = (mx + mn) / 2; const dd = mx - mn;
    if (!dd) return q;
    const s = dd / (1 - Math.abs(2 * l - 1)); let hh = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
    hh = (hh * 60 + d + 720) % 360; const c = hueRgb(hh); const ch = s * (1 - Math.abs(2 * l - 1));
    return c.map((v) => Math.round(255 * clamp(l + ch * (v - 0.5), 0, 1)));
  };
  const patchCol = (w) => { const q = Math.round(w * 20) / 20; return gain(lerp(1.95, 2.5, q), 1.95, lerp(1.85, 1.25, q)); };
  // the old fields of a painted area's kind: moonlight; an old Rays area draws as God rays
  const raysOf = (f) => f.preset === 'godrays' || (f.preset === 'dapple' && f.variant === 'rays');
  const DEF_ANGLE = { glass: 30, godrays: 35, dapple: 45 };
  const angleOf = (f) => (((f.angle ?? DEF_ANGLE[f.preset] ?? 0) * Math.PI) / 180);

  // ---- pictures made once ----
  const pics = new Map();
  const once = (key, make) => { let c = pics.get(key); if (!c) { c = make(); pics.set(key, c); } return c; };
  const canvas = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };
  function vnoise(x, y, s) {
    const xi = Math.floor(x); const yi = Math.floor(y); const xf = x - xi; const yf = y - yi;
    const r = (a, b) => h(a * 57.3 + b * 113.1 + s * 7.7);
    const u = xf * xf * (3 - 2 * xf); const v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(r(xi, yi), r(xi + 1, yi), u), lerp(r(xi, yi + 1), r(xi + 1, yi + 1), u), v);
  }
  // a pool of sun with a ragged edge (two of them, faded into each other, make the edge creep)
  const patchPic = (v) => once(`patch|${v}`, () => {
    const N = 160; const c = canvas(N, N); const g = c.getContext('2d');
    g.filter = 'blur(7px)'; g.fillStyle = '#fff'; g.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * TAU;
      const r = 50 + (vnoise(Math.cos(a) * 1.6 + 5, Math.sin(a) * 1.6 + v * 7, 3 + v) - 0.5) * 26 + (h(i * 3.1 + v * 70) - 0.5) * 5;
      const x = N / 2 + Math.cos(a) * r * 1.12; const y = N / 2 + Math.sin(a) * r * 0.9;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath(); g.fill(); return c;
  });
  // a soft ring (the flare's)
  const ringPic = () => once('ring', () => {
    const N = 128; const c = canvas(N, N); const g = c.getContext('2d');
    const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    gr.addColorStop(0.62, 'rgba(255,255,255,0)'); gr.addColorStop(0.74, 'rgba(255,255,255,1)'); gr.addColorStop(0.88, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, N, N); return c;
  });
  // a thin streak, brightest in its middle, fading to both ends
  const streakPic = () => once('streak', () => {
    const W = 256; const H = 16; const c = canvas(W, H); const g = c.getContext('2d'); const im = g.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = Math.abs((x + 0.5) / W * 2 - 1); const v = Math.abs((y + 0.5) / H * 2 - 1);
      const a = (1 - u) ** 1.6 * Math.exp(-((v * 2.4) ** 2)); const o = (y * W + x) * 4;
      im.data[o] = im.data[o + 1] = im.data[o + 2] = 255; im.data[o + 3] = Math.round(255 * a);
    }
    g.putImageData(im, 0, 0); return c;
  });
  // a god ray: soft at both ends, softer still at its sides
  const bandPic = () => once('band', () => {
    const W = 256; const H = 64; const c = canvas(W, H); const g = c.getContext('2d'); const im = g.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W; const v = Math.abs((y + 0.5) / H * 2 - 1);
      const a = smooth(0.04, 0.34, u) * (1 - smooth(0.7, 0.97, u)) * (1 - smooth(0.35, 1, v)); const o = (y * W + x) * 4;
      im.data[o] = im.data[o + 1] = im.data[o + 2] = 255; im.data[o + 3] = Math.round(255 * a);
    }
    g.putImageData(im, 0, 0); return c;
  });
  // ---- stained glass: three palettes; the window's picture with its lead, in the colours that light the floor ----
  const PALS = {
    cathedral: [[220, 40, 50], [40, 80, 230], [240, 190, 40], [40, 170, 90], [150, 60, 200]],
    wizard: [[130, 60, 230], [30, 190, 200], [240, 160, 40], [60, 90, 220], [200, 70, 200]],
    autumn: [[230, 70, 30], [250, 150, 30], [250, 210, 60], [170, 40, 30], [120, 160, 40]],
  };
  const palOf = (f) => (PALS[f.variant] ? f.variant : 'cathedral');
  function glassPics(pal, hue = null) {
    return once(`glass|${pal}|${hue ?? ''}`, () => {
      const K = 2; const W = 80 * K; const H = 140 * K;
      const c = canvas(W, H); const g = c.getContext('2d'); g.scale(K, K);
      const cols = hue == null ? PALS[pal] : PALS[pal].map((q) => rotRgb(q, hue)); const pick = (n) => { const q = cols[Math.floor(h(n) * cols.length)]; return `rgb(${q[0]},${q[1]},${q[2]})`; };
      const shape = () => { g.beginPath(); g.moveTo(6, 136); g.lineTo(6, 46); g.quadraticCurveTo(6, 8, 40, 4); g.quadraticCurveTo(74, 8, 74, 46); g.lineTo(74, 136); g.closePath(); };
      g.save(); shape(); g.clip();
      let n = 0; const dia = (x, y) => { g.fillStyle = pick(n++ * 1.37 + 0.2); g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.closePath(); g.fill(); };
      for (let y = 40; y < 156; y += 16) for (let x = -8; x < 96; x += 16) { dia(x, y); dia(x + 8, y + 8); }
      g.strokeStyle = '#000'; g.lineWidth = 2.2;
      for (let q = -184; q < 300; q += 16) { g.beginPath(); g.moveTo(-10, q + 10); g.lineTo(90, q - 90); g.stroke(); g.beginPath(); g.moveTo(-10, -10 - q); g.lineTo(90, 90 - q); g.stroke(); }
      g.fillStyle = `rgb(${cols[1]})`; g.fillRect(0, 0, 80, 47);
      for (let i = 0; i < 6; i++) { g.fillStyle = pick(i * 4.9 + 3); g.beginPath(); g.moveTo(40, 28); g.arc(40, 28, 17, (i * TAU) / 6, ((i + 1) * TAU) / 6); g.closePath(); g.fill(); }
      g.fillStyle = `rgb(${cols[2]})`; g.beginPath(); g.arc(40, 28, 6, 0, TAU); g.fill();
      g.beginPath(); g.arc(40, 28, 17, 0, TAU); g.stroke(); g.beginPath(); g.arc(40, 28, 6, 0, TAU); g.stroke();
      for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6; g.beginPath(); g.moveTo(40 + Math.cos(a) * 6, 28 + Math.sin(a) * 6); g.lineTo(40 + Math.cos(a) * 17, 28 + Math.sin(a) * 17); g.stroke(); }
      g.lineWidth = 3; g.beginPath(); g.moveTo(0, 47); g.lineTo(80, 47); g.stroke(); g.beginPath(); g.moveTo(40, 47); g.lineTo(40, 140); g.stroke();
      g.restore(); g.lineWidth = 4; g.strokeStyle = '#000'; shape(); g.stroke();
      // each colour as the gain it gives the floor (1 + 1.6 × the glass's colour); the lead gives none
      const im = g.getImageData(0, 0, W, H); const d = im.data;
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = Math.round(255 * (1 - 1 / (1 + 1.6 * (d[i + k] / 255))));
      g.putImageData(im, 0, 0);
      const soft = (px) => { const o = canvas(W, H); const x = o.getContext('2d'); x.filter = `blur(${px}px)`; x.drawImage(c, 0, 0); return o; };
      return { sharp: soft(2.6), glow: soft(12) };
    });
  }
  // ---- drawing helpers (FX's sprites and dots) ----
  const sprite = (col, hard) => FX.sprite(col, hard);
  const dot = (ctx, img, x, y, r, a, sx) => FX.dot(ctx, img, x, y, r, a, sx);
  function pic(ctx, img, x, y, rx, ry, a, rot = 0) {
    if (a <= 0.004 || !(rx > 0)) return;
    ctx.globalAlpha = Math.min(1, a);
    if (!rot) { ctx.drawImage(img, x - rx, y - ry, 2 * rx, 2 * ry); return; }
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(img, -rx, -ry, 2 * rx, 2 * ry); ctx.restore();
  }
  const strengthOf = (f) => (f.intensity ?? 1) * (f.outK ?? 1);

  // ---- the light version (24 Dec 2026, SceneView.lite: 50 % and 25 %): a canopy or a field of spots is drawn once, at rest,
  // onto GROUPS pictures that lie on the ground; each picture then sways a little on its own, laid down as one picture
  // instead of some hundreds of branches or spots. Colour, strength, the lights going out and Wind are not in the
  // pictures, so they follow at once. A picture reaches past the screen, so a map that is moved or travels keeps it; it is
  // taken again past its edge and after a zoom (while the zoom runs the old one is scaled).
  const GROUPS = 6;
  const kept = new Map(); // (an area's id → its pictures; those not drawn for 2 s go when others are taken)
  let taken = 0;
  const drop = (id) => { const e = kept.get(id); if (e) { for (const c of e.c) c.width = c.height = 0; kept.delete(id); } };
  const free = () => { for (const id of [...kept.keys()]) drop(id); };
  // m: squares → screen; B: the area's box on the screen; pad: how far a picture may sway (squares); hold: what is worked
  // out from the box (how big the leaves, how many spots) and stays while only the box moves; paint(ctx[], m, box, hold)
  // returns true when it is not yet as it should be (branch pictures still to be made)
  function keep(f, sig, m, B, pad, hold, paint) {
    const v = { x0: (B.x - m.e) / m.a, y0: (B.y - m.f) / m.d, x1: (B.x + B.w - m.e) / m.a, y1: (B.y + B.h - m.f) / m.d };
    let e = kept.get(f.id); const zooming = !!e && e.seen !== m.a; const same = !!e && e.sig === sig;
    const holds = same && !e.rough && e.x0 <= v.x0 - pad + 1e-6 && e.y0 <= v.y0 - pad + 1e-6 && e.x1 >= v.x1 + pad - 1e-6 && e.y1 >= v.y1 + pad - 1e-6;
    if (holds && (e.k === m.a || (zooming && m.a < e.k * 2 && m.a > e.k / 2))) { e.seen = m.a; e.at = performance.now(); return e; }
    if (same && e.k === m.a) hold = e.hold;
    // the room for a moving map: a quarter of the screen each way, no further than the area goes
    const b = f.at0; const rx = (0.25 * f.W) / m.a; const ry = (0.25 * f.H) / m.d;
    const x0 = Math.min(v.x0, Math.max(b.x0, v.x0 - rx)) - pad; const x1 = Math.max(v.x1, Math.min(b.x1, v.x1 + rx)) + pad;
    const y0 = Math.min(v.y0, Math.max(b.y0, v.y0 - ry)) - pad; const y1 = Math.max(v.y1, Math.min(b.y1, v.y1 + ry)) + pad;
    const q = m.a * Math.min(1, 2400 / (Math.max(x1 - x0, y1 - y0) * m.a)); const w = Math.max(1, Math.ceil((x1 - x0) * q)); const hh = Math.max(1, Math.ceil((y1 - y0) * q));
    const cs = e ? e.c : Array.from({ length: GROUPS }, () => canvas(1, 1));
    const gs = cs.map((c) => { if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, hh); return g; });
    e = { sig, k: m.a, seen: m.a, hold, x0, y0, x1: x0 + w / q, y1: y0 + hh / q, c: cs };
    e.rough = paint(gs, new DOMMatrix([q, 0, 0, q, -x0 * q, -y0 * q]), { x: 0, y: 0, w, h: hh }, hold); taken++;
    e.at = performance.now(); kept.set(f.id, e); for (const [id, o] of [...kept]) if (e.at - o.at > 2000) drop(id);
    return e;
  }
  // lays picture i down, moved by dx, dy squares, and stretched and sheared a hair round the area's middle (ex, ey), so
  // not every branch of it goes the same way
  function lay(g, e, i, m, b, dx, dy, ex = 0, ey = 0) {
    const cx = (b.x0 + b.x1) / 2; const cy = (b.y0 + b.y1) / 2;
    g.setTransform(m.a * (1 + ex), m.d * ey, m.a * ey, m.d * (1 - ex), m.e + m.a * (cx + dx), m.f + m.d * (cy + dy));
    g.drawImage(e.c[i], e.x0 - cx, e.y0 - cy, e.x1 - e.x0, e.y1 - e.y0);
  }

  // =====================================================================
  // Sun through leaves ('leafsun', painted; review 14 Dec 2026, Glinn: "make it feel like it's projecting shadow and
  // light"; the mock-up he approved: notes/mockups/review-2026-12-14/motion/25c-leaf-wave.html). The light is the sun
  // with the shadow of single branches cut out of it: each branch swings from its base, its tip lags and overshoots, a
  // quick flutter at the tip spray; above half Wind a wave runs over the whole canopy along the wind. Branch pictures
  // are drawn once (10 kinds, each in 4 overlapping pieces, each piece turned a little further along the bend) and
  // blurred in 9 steps (Blur: the height of the canopy, the sun's disc on the ground), each step only when first used.
  // The mock-up stepped springs frame by frame; here every angle is the springs' settled answer to the same wind,
  // worked out for the moment drawn (the same lag and overshoot, and the GM screen and the TV agree at any time).
  // Canopy units: the mock-up's pixels, 63.4 to a square at Leaf size 1.
  // =====================================================================
  const LEAF = (() => {
    const CPS = 672 / 318 * 30; // canopy px to a square (the mock-up's grid)
    const STEPS = [0, 2, 4, 7, 11, 16, 22, 30, 40];
    const BP = 42; const KP = 4; const HALF = 86;
    const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; };
    const mixv = (a, b, k) => a + (b - a) * k;
    function leafPath(g, kind, L, Wd) {
      g.beginPath();
      if (kind === 'oak') {
        const N = 22; const pts = [];
        for (let i = 0; i <= N; i++) { const u = i / N; const w = Wd * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.7) * (0.62 + 0.38 * Math.abs(Math.cos(u * Math.PI * 3.6))); pts.push([L * u, w]); }
        g.moveTo(0, 0); for (const [x, w] of pts) g.lineTo(x, -w); for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0], pts[i][1]);
      } else { g.moveTo(0, 0); g.bezierCurveTo(L * 0.22, -Wd * 0.95, L * 0.62, -Wd * 0.8, L, 0); g.bezierCurveTo(L * 0.62, Wd * 0.8, L * 0.22, Wd * 0.95, 0, 0); }
      g.closePath(); g.fill();
    }
    function discBlurF(A, w, hh, r) {
      const W = w + 2 * r + 1; const Pf = new Float32Array(hh * W);
      for (let y = 0; y < hh; y++) { let s = 0; const o = y * W; for (let i = 0; i < W - 1; i++) { s += A[y * w + ((i - r) % w + w) % w]; Pf[o + i + 1] = s; } }
      const span = []; let cnt = 0; for (let dy = -r; dy <= r; dy++) { const sw = Math.floor(Math.sqrt(r * r - dy * dy) + 0.5); span.push(sw); cnt += 2 * sw + 1; }
      const out = new Float32Array(w * hh);
      for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
        let s = 0; for (let k = 0; k < span.length; k++) { const yy = ((y + k - r) % hh + hh) % hh; const o = yy * W + x + r; const sw = span[k]; s += Pf[o + sw + 1] - Pf[o - sw]; }
        out[y * w + x] = s / cnt;
      }
      return out;
    }
    function halfBlur(A, w, hh, r) {
      const w2 = w >> 1; const h2 = hh >> 1; const S2 = new Float32Array(w2 * h2);
      for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = 2 * y * w + 2 * x; S2[y * w2 + x] = (A[i] + A[i + 1] + A[i + w] + A[i + w + 1]) / 4; }
      const B2 = discBlurF(S2, w2, h2, Math.round(r / 2)); const out = new Float32Array(w * hh);
      for (let y = 0; y < hh; y++) {
        const fy = clamp((y - 0.5) / 2, 0, h2 - 1.001); const y0 = Math.floor(fy); const ty = fy - y0;
        for (let x = 0; x < w; x++) { const fx = clamp((x - 0.5) / 2, 0, w2 - 1.001); const x0 = Math.floor(fx); const tx = fx - x0; const i = y0 * w2 + x0; out[y * w + x] = mixv(mixv(B2[i], B2[i + 1], tx), mixv(B2[i + w2], B2[i + w2 + 1], tx), ty); }
      }
      return out;
    }
    // a branch: the limb held at its base on the left, reaching right, twigs with leaves either side; drawn once, its
    // leaf alpha kept (a throwaway canvas, read once: never a picture that is drawn on the map)
    function branchBase(seed, o) {
      const R = rng(seed); const rr = (a, b) => a + (b - a) * R();
      const L = o.len; const Wc = BP + L + 70 + BP; const Hc = BP + 2 * HALF + BP; const by = BP + HALF;
      const c = canvas(Wc, Hc); const g = c.getContext('2d', { willReadFrequently: true }); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.fillStyle = `rgba(0,0,0,${o.opaque})`;
      const seg = (x0, y0, x1, y1, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
      const leaf = (x, y, a, len) => { const kind = o.kind; const Wd = len * (kind === 'oak' ? 0.36 : rr(0.2, 0.27)); g.save(); g.translate(x, y); g.rotate(a); leafPath(g, kind, len, Wd); g.restore(); };
      const twig = (x, y, a, len, w) => {
        const bend = rr(-0.5, 0.5) / len; let along = 0; let side = R() < 0.5 ? 1 : -1; let next = len * rr(0.12, 0.28);
        while (along < len) {
          const nx = x + Math.cos(a) * 4; const ny = y + Math.sin(a) * 4; seg(x, y, nx, ny, w * (1 - 0.6 * along / len)); x = nx; y = ny; along += 4; a += bend * 4;
          if (along >= next) { const Lf = rr(o.leaf[0], o.leaf[1]); const la = a + side * rr(0.45, 0.95); leaf(x, y, la, Lf); if (R() < o.pairs) leaf(x, y, a - side * rr(0.45, 0.95), Lf * rr(0.8, 1)); side = -side; next += Lf * rr(0.42, 0.62); }
        }
        leaf(x, y, a + rr(-0.2, 0.2), rr(o.leaf[0], o.leaf[1]));
      };
      let x = BP; let y = by; let a = rr(-0.08, 0.08); let w = o.limbW; let along = 0; let side = R() < 0.5 ? 1 : -1; let next = L * o.bare;
      while (along < L) {
        const nx = x + Math.cos(a) * 6; const ny = y + Math.sin(a) * 6; seg(x, y, nx, ny, w); x = nx; y = ny; along += 6; a = clamp(a + rr(-0.07, 0.07), -0.18, 0.18); w = Math.max(1.2, o.limbW * (1 - 0.75 * along / L));
        if (along >= next) {
          const u = along / L; const ta = a + side * rr(0.45, 1.05); const tl = rr(o.twig[0], o.twig[1]) * (1 - 0.35 * u);
          twig(x, y, ta, Math.min(tl, HALF - 26), Math.max(1, w * 0.45)); side = -side; next += rr(o.twigGap[0], o.twigGap[1]);
          for (let j = 0; j < o.core; j++) { const d = rr(4, 26); const aa = R() * TAU; leaf(x + Math.cos(aa) * d, y + Math.sin(aa) * d * 0.8, R() * TAU, rr(o.leaf[0], o.leaf[1])); }
        }
      }
      for (let j = 0; j < o.tip; j++) twig(x, y, a + (j / Math.max(1, o.tip - 1) - 0.5) * 1.4 + rr(-0.15, 0.15), rr(24, 50), 1.1);
      const src = g.getImageData(0, 0, Wc, Hc).data; const A = new Float32Array(Wc * Hc);
      for (let i = 0; i < A.length; i++) A[i] = src[i * 4 + 3] / 255;
      const joints = []; for (let j = 0; j <= KP; j++) joints.push(BP + j * L / KP);
      return { A, L, seg: L / KP, Wc, Hc, by, joints, reach: L * 0.55 + 70 + BP, steps: [] };
    }
    // one blur step of a branch: blur the gaps with the sun's disc (the mock-up's S-curve), then the KP pieces; across an
    // overlap each piece takes a share of the shade, so pieces in line add up exactly
    function branchStep(P, si) {
      const r = STEPS[si]; const { Wc, Hc, joints, A } = P; let F = A;
      if (r > 0) {
        F = r >= 7 ? halfBlur(A, Wc, Hc, r) : discBlurF(A, Wc, Hc, r); const q = Math.min(1, r / 30); const lo = 0.22 * q; const hi = 1 - 0.3 * q;
        for (let i = 0; i < F.length; i++) { let gp = 1 - F[i]; gp = clamp((gp - lo) / (hi - lo), 0, 1); gp = gp * gp * (3 - 2 * gp) * q + gp * (1 - q); F[i] = 1 - gp; }
      }
      const OV = 10; const pieces = [];
      for (let j = 0; j < KP; j++) {
        const xa = j === 0 ? 0 : Math.round(joints[j] - OV); const xb = j === KP - 1 ? Wc : Math.round(joints[j + 1] + OV); const pw = xb - xa;
        const pc = canvas(pw, Hc); const pg = pc.getContext('2d'); const im = pg.createImageData(pw, Hc); const d = im.data;
        for (let xx = 0; xx < pw; xx++) {
          const X = xa + xx; let wgt = 1;
          if (j > 0) wgt = Math.min(wgt, clamp((X - (joints[j] - OV)) / (2 * OV), 0, 1));
          if (j < KP - 1) wgt = Math.min(wgt, clamp(((joints[j + 1] + OV) - X) / (2 * OV), 0, 1));
          for (let yy = 0; yy < Hc; yy++) { const av = Math.min(0.999, F[yy * Wc + X]); const al = 1 - Math.pow(1 - av, wgt); d[(yy * pw + xx) * 4 + 3] = Math.round(255 * al); }
        }
        pg.putImageData(im, 0, 0); pieces.push({ c: pc, x0: xa - joints[j] });
      }
      return pieces;
    }
    const OAK = { kind: 'oak', opaque: 0.95, leaf: [15, 23], pairs: 0.5 }; const ALM = { kind: 'almond', opaque: 0.95, leaf: [13, 19], pairs: 0.7 };
    const SPECS = [
      [101, { ...OAK, len: 250, limbW: 7, bare: 0.18, twig: [44, 62], twigGap: [13, 20], core: 2, tip: 5 }],
      [102, { ...OAK, len: 230, limbW: 6.5, bare: 0.2, twig: [40, 60], twigGap: [12, 19], core: 2, tip: 5 }],
      [103, { ...OAK, len: 150, limbW: 3.5, bare: 0.1, twig: [30, 48], twigGap: [11, 17], core: 1, tip: 4 }],
      [104, { ...OAK, len: 135, limbW: 3, bare: 0.1, twig: [28, 44], twigGap: [11, 16], core: 1, tip: 4 }],
      [201, { ...ALM, len: 230, limbW: 5.5, bare: 0.25, twig: [36, 56], twigGap: [15, 24], core: 1, tip: 4 }],
      [202, { ...ALM, len: 210, limbW: 5, bare: 0.25, twig: [34, 52], twigGap: [15, 24], core: 1, tip: 4 }],
      [203, { ...ALM, len: 140, limbW: 3, bare: 0.12, twig: [26, 42], twigGap: [12, 18], core: 0, tip: 3 }],
      [204, { ...ALM, len: 125, limbW: 2.6, bare: 0.12, twig: [24, 40], twigGap: [12, 18], core: 0, tip: 3 }],
      [301, { ...ALM, opaque: 0.97, leaf: [17, 25], pairs: 0.6, len: 290, limbW: 8, bare: 0.3, twig: [40, 60], twigGap: [20, 32], core: 0, tip: 4 }],
      [302, { ...ALM, opaque: 0.97, leaf: [17, 25], pairs: 0.6, len: 220, limbW: 6, bare: 0.25, twig: [36, 56], twigGap: [20, 30], core: 0, tip: 3 }],
    ];
    const LENS = SPECS.map(([, o]) => o.len);
    const bases = [];
    const base = (i) => bases[i] || (bases[i] = branchBase(...SPECS[i]));
    let late = false; // (a branch was drawn with another blur's picture for now)
    let budget = 0; // ms of picture making left this frame (the first pictures of a branch are always made)
    function pieces(i, si) {
      const P = base(i);
      if (P.steps[si]) return P.steps[si];
      if (budget > 0 || !P.steps.some(Boolean)) { const t0 = performance.now(); P.steps[si] = branchStep(P, si); budget -= performance.now() - t0; return P.steps[si]; }
      late = true; let best = -1; for (let j = 0; j < STEPS.length; j++) if (P.steps[j] && (best < 0 || Math.abs(j - si) < Math.abs(best - si))) best = j; // (meanwhile the nearest made)
      return P.steps[best];
    }
    const stepFor = (px) => { let best = 0; for (let i = 1; i < STEPS.length; i++) if (Math.abs(STEPS[i] - px) < Math.abs(STEPS[best] - px)) best = i; return best; };
    // where the branches hang: crowns on a loose grid per height, a few branches reaching out from each (every cell of
    // the plane its own, from its place: an area of any size and place gets the same canopy every frame)
    const HEIGHTS = [
      { hgt: 1.0, pics: [0, 1, 2, 3], heavyOf: (i) => i < 2, sp: 230, n: 5, rin: [10, 70], sc: [0.85, 1.2] },
      { hgt: 0.6, pics: [4, 5, 6, 7], heavyOf: (i) => i < 6, sp: 420, n: 3, rin: [20, 90], sc: [0.85, 1.15] },
      { hgt: 0.25, pics: [8, 9], heavyOf: () => true, sp: 600, n: 2, rin: [30, 120], sc: [0.95, 1.25] },
    ];
    const DENS = HEIGHTS.reduce((a, H) => a + H.n / (H.sp * H.sp), 0); // branches per canopy px²
    // a damped spring's settled answer to a sway of frequency w: how much more, how much later (radians)
    const resp = (w, wn, z) => { const r = w / wn; return [1 / Math.hypot(1 - r * r, 2 * z * r), Math.atan2(2 * z * r, 1 - r * r)]; };
    const cells = new Map();
    function cell(seed, hi, cx, cy) {
      const key = `${seed}|${hi}|${cx}|${cy}`; let c = cells.get(key); if (c) return c;
      if (cells.size > 6000) cells.clear();
      const Hh = HEIGHTS[hi]; const R = rng((seed * 7919 + hi * 104729 + cx * 92821 + cy * 68917) | 0); const rr = (a, b) => a + (b - a) * R();
      const X = (cx + rr(0.1, 0.9)) * Hh.sp; const Y = (cy + rr(0.1, 0.9)) * Hh.sp; const a0 = R() * TAU; c = [];
      for (let i = 0; i < Hh.n; i++) {
        const phi = a0 + i * TAU / Hh.n + rr(-0.3, 0.3); const d = rr(Hh.rin[0], Hh.rin[1]); const pi = Hh.pics[(R() * Hh.pics.length) | 0]; const heavy = Hh.heavyOf(pi);
        const w = heavy ? rr(1.8, 2.4) : rr(3.4, 4.6); const f = heavy ? rr(0.9, 1.3) : rr(1.6, 2.4);
        const b = { x: X + Math.cos(phi) * d, y: Y + Math.sin(phi) * d, phi, sc: rr(Hh.sc[0], Hh.sc[1]), hgt: Hh.hgt, pic: pi, w, f,
          A: (heavy ? 0.1 : 0.17) * (0.6 + 0.6 * Hh.hgt), ph: R() * TAU, ph2: R() * TAU, ph3: R() * TAU, ff: rr(8, 12), fl: heavy ? 0.02 : 0.035 };
        // the base's spring (w, damping 0.2) and the tip's (1.9 w, 0.15) on the two sways; a slow push lags 2ζ/ω
        const wt = w * 1.9; const r1 = resp(f, w, 0.2); const r2 = resp(f * 2.37, w, 0.2); const q1 = resp(f, wt, 0.15); const q2 = resp(f * 2.37, wt, 0.15);
        Object.assign(b, { r1, r2, q1, q2, lag1: 0.4 / w, lag2: 0.4 / w + 0.3 / wt });
        c.push(b);
      }
      cells.set(key, c); return c;
    }
    // the wind (fixed speeds; Wind only sets how far things move)
    function noise1(x, s) { const i = Math.floor(x); const fr = x - i; const u = fr * fr * (3 - 2 * fr); return mixv(h(i * 1.37 + s), h((i + 1) * 1.37 + s), u); }
    function gust(t) { const n = noise1(t * 0.12, 5.1) * 0.7 + noise1(t * 0.31, 9.3) * 0.3; return Math.pow(clamp((n - 0.5) * 3.2, 0, 1), 1.5); }
    let WD = 0.35; // the way the wind blows (radians on the map): the map's wind when it has one (Daylight.wind)
    function setWind(w) { WD = w && w.from && w.from !== 'calm' && Number.isFinite(Number(w.dir)) ? (Number(w.dir) * Math.PI) / 180 : 0.35; }
    const CAP = 2200; // branch pieces drawn at most for one area (past it: fewer, bigger branches)
    const SHADE = { sun: 0.3, moon: 0.5 };
    const GAIN = { sun: [3.3, 2.9, 2.2], moon: [2.6, 3.0, 3.9] }; // (the mock-up's lit floor over its shade; a little less, so a bright floor does not burn white)
    let last = { draws: 0, ms: 0, built: 0 };
    // draws the light into g (screen px, m: squares → screen), B the box on the screen
    function draw(g, f, t, B, m, lite) {
      const moon = f.variant === 'moonlight'; const I = strengthOf(f); const hu = hueOf(f);
      const gk = Math.round(clamp(I, 0, 2.5) * 20) / 20;
      const col = hu == null ? gain(...GAIN[moon ? 'moon' : 'sun'].map((v) => 1 + (v - 1) * gk)) : hueGain(hu, 2.3 * gk);
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = col; g.fillRect(B.x, B.y, B.w, B.h);
      g.globalCompositeOperation = 'destination-out';
      const wind = clamp(Number(f.speed ?? 1), 0, 2.5); const blur = clamp(Number(f.blur ?? 0.2), 0, 1);
      // the view in canopy px
      const inv = new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]).invertSelf(); let sx0 = Infinity; let sy0 = Infinity; let sx1 = -Infinity; let sy1 = -Infinity;
      for (const [px, py] of [[B.x, B.y], [B.x + B.w, B.y], [B.x, B.y + B.h], [B.x + B.w, B.y + B.h]]) { const q = inv.transformPoint({ x: px, y: py }); sx0 = Math.min(sx0, q.x); sx1 = Math.max(sx1, q.x); sy0 = Math.min(sy0, q.y); sy1 = Math.max(sy1, q.y); }
      let sz = clamp(Number(f.leaf ?? 0.7) || 0.7, 0.3, 1.8); const M = 420; // (14 Dec 2026, Glinn: "The leaf size needs to be able to go further down. And our middle of the road should be … 0.7")
      const est = (s) => 4 * DENS * ((sx1 - sx0) * CPS / s + 2 * M) * ((sy1 - sy0) * CPS / s + 2 * M);
      for (let i = 0; i < 4 && est(sz) > CAP; i++) sz *= Math.sqrt(est(sz) / CAP);
      if (lite) light(g, f, t, B, m, sz, wind, blur);
      else hang(() => g, m, sz, [sx0, sy0, sx1, sy1], FX.seedOf(f.id || 'l') % 1000, wind, blur, t, CAP * 1.3);
      g.restore();
    }
    // (24 Dec 2026) the light version: the canopy hung once in still air, its heights on two pictures each; each sways as its
    // branches do on the whole: the slow swing, the push of a gust, above half Wind the wave
    function light(g, f, t, B, m, sz, wind, blur) {
      const b = f.at0; const q = sz / CPS;
      const e = keep(f, `leaf|${f.leaf}|${blur}`, m, B, 130 * q, sz, (gs, pm, box, s) => {
        late = false;
        hang((br, hi) => gs[hi * 2 + (br.ph > Math.PI ? 1 : 0)], pm, s, [-pm.e / pm.a, -pm.f / pm.d, (box.w - pm.e) / pm.a, (box.h - pm.f) / pm.d], FX.seedOf(f.routeSeed || f.id || 'l') % 1000, 0, blur, 0, CAP * 4);
        return late;
      });
      const cw = Math.cos(WD); const sw = Math.sin(WD); const rw = clamp((wind - 0.5) / 0.7, 0, 1); const wamp = 28 * rw * rw * (3 - 2 * rw) * wind;
      const half = Math.max(5, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2); const u = e.hold / CPS; // (canopy px → squares)
      for (let i = 0; i < GROUPS; i++) {
        const hk = 0.6 + 0.4 * HEIGHTS[i >> 1].hgt; const p = i * 2.4; const w = 0.85 + 0.17 * i;
        const along = wind * hk * (6 * Math.sin(t * w + p) + 2 * Math.sin(t * w * 2.37 + p * 1.7) + 9 * gust(t - 0.25 * i)) + wamp * hk * (0.45 * Math.sin(p - 1.25 * t) + 0.3 * Math.sin(p * 0.6 - 0.62 * t));
        const across = wind * hk * 3.5 * Math.sin(t * w * 0.8 + p * 2.1); const e1 = (wind * 6 * u) / half;
        lay(g, e, i, m, b, (along * cw - across * sw) * u, (along * sw + across * cw) * u, e1 * Math.sin(t * w * 0.7 + p * 1.3), e1 * Math.sin(t * w * 0.9 + p * 0.7));
      }
    }
    // the branches over a box (squares), drawn where to() says; m: squares → that picture
    function hang(to, m, sz, [sx0, sy0, sx1, sy1], seed, wind, blur, t, most) {
      const M = 420; const q = sz / CPS; const x0 = sx0 / q - M; const x1 = sx1 / q + M; const y0 = sy0 / q - M; const y1 = sy1 / q + M;
      const cw = Math.cos(WD); const sw = Math.sin(WD);
      // the wave over the whole canopy (none below Wind 0.5, in fully at 1.2), carried along the wind
      const rw = clamp((wind - 0.5) / 0.7, 0, 1); const wamp = 28 * rw * rw * (3 - 2 * rw) * wind; const gt = gust(t);
      const sway = 0.45 * Math.sin(t * 0.33) + 0.25 * Math.sin(t * 0.71 + 1.3) + 0.9 * gt;
      const ang = [0, 0, 0, 0]; let draws = 0; budget = 24; const t0 = performance.now();
      for (let hi = 0; hi < HEIGHTS.length; hi++) {
        const sp = HEIGHTS[hi].sp;
        for (let cy = Math.floor((y0 - 150) / sp); cy <= Math.floor((y1 + 150) / sp); cy++) for (let cx = Math.floor((x0 - 150) / sp); cx <= Math.floor((x1 + 150) / sp); cx++) {
          for (const b of cell(seed, hi, cx, cy)) {
            const L = LENS[b.pic]; const reach = b.sc * (L * 0.55 + 70 + BP) + wamp * 1.5;
            const mx = b.x + Math.cos(b.phi) * b.sc * L * 0.55; const my = b.y + Math.sin(b.phi) * b.sc * L * 0.55;
            if (mx + reach < x0 + M || mx - reach > x1 - M || my + reach < y0 + M || my - reach > y1 - M) continue;
            if (draws >= most) continue;
            const g = to(b, hi);
            let bx = b.x; let by = b.y; const s = Math.sin(WD - b.phi);
            if (wind > 0) {
              const pr = (b.x * cw + b.y * sw) / 220; const A = wind * b.A;
              const g1 = gust(t - pr - b.lag1); const g2 = gust(t - pr - b.lag2);
              const th = A * (s * (0.3 + 1.4 * g1) + 0.35 * b.r1[0] * Math.sin(t * b.f + b.ph - b.r1[1]) + 0.12 * b.r2[0] * Math.sin(t * b.f * 2.37 + b.ph2 - b.r2[1]));
              const ps = A * (s * (0.3 + 1.4 * g2) + 0.35 * b.r1[0] * b.q1[0] * Math.sin(t * b.f + b.ph - b.r1[1] - b.q1[1]) + 0.12 * b.r2[0] * b.q2[0] * Math.sin(t * b.f * 2.37 + b.ph2 - b.r2[1] - b.q2[1]));
              const fl = wind * b.fl * (1 + 2 * g1) * Math.sin(t * b.ff + b.ph3);
              ang[0] = 0.4 * th; ang[1] = 0.3 * th + 0.15 * ps; ang[2] = 0.3 * ps; ang[3] = 0.3 * ps + fl;
              if (wamp > 0) {
                const u = b.x * cw + b.y * sw; const v = -b.x * sw + b.y * cw; const hk = 0.6 + 0.4 * b.hgt;
                const p1 = 0.012 * u + 0.003 * v - 1.25 * t; const p2 = 0.0055 * u + 0.008 * v - 0.62 * t + 1.7;
                const along = wamp * hk * (0.55 * Math.sin(p1) + 0.35 * Math.sin(p2) + 0.45 * sway); const across = wamp * hk * 0.22 * Math.cos(p2);
                bx += along * cw - across * sw; by += along * sw + across * cw;
                const bend = wamp * 0.0028 * hk * s;
                for (let j = 0; j < KP; j++) ang[j] += bend * (0.6 + 0.25 * j) * (0.7 * Math.sin(p1 - 0.35 * j) + 0.3 * Math.sin(p2 - 0.25 * j) + 0.4 * sway);
              }
            } else ang.fill(0);
            const pcs = pieces(b.pic, stepFor((blur * (6 + 34 * b.hgt)) / (sz * b.sc))); const P = bases[b.pic];
            let jx = bx; let jy = by; let a = b.phi; const S = q * b.sc;
            for (let j = 0; j < KP; j++) {
              a += ang[j]; const c = Math.cos(a); const sn = Math.sin(a);
              const la = S * c; const lb = S * sn; const lc = -S * sn; const ld = S * c; const le = q * jx; const lf = q * jy;
              g.setTransform(m.a * la + m.c * lb, m.b * la + m.d * lb, m.a * lc + m.c * ld, m.b * lc + m.d * ld, m.a * le + m.c * lf + m.e, m.b * le + m.d * lf + m.f);
              g.drawImage(pcs[j].c, pcs[j].x0, -P.by); draws++;
              jx += b.sc * c * P.seg; jy += b.sc * sn * P.seg;
            }
          }
        }
      }
      last = { draws, ms: performance.now() - t0, size: sz };
    }
    return { draw, setWind, SHADE, stats: () => last, built: () => bases.reduce((n, P) => n + (P ? P.steps.filter(Boolean).length : 0), 0) };
  })();

  // =====================================================================
  // The light (the cv.sun layer, 'color-dodge' over the map). ctx: map units, as the effects layer
  // =====================================================================
  function emitterLight(ctx, f, x, y, t) {
    const r = f.r || 1; const I = strengthOf(f); const s = FX.seedOf(f.id || 'd');
    t = FXDATA.phaseT(f, t);
    ctx.globalCompositeOperation = 'lighter';
    if (f.preset === 'sunpatch') {
      const hu = hueOf(f); const col = hu == null ? patchCol(warmthOf(f)) : hueGain(hu, 1, Math.round((0.3 + 0.7 * warmthOf(f)) * 20) / 20); const k = 0.5 + 0.5 * Math.sin(t * 0.12 + s);
      for (let i = 0; i < 2; i++) {
        const R = r * 1.75 * (1 + 0.015 * Math.sin(t * 0.3 + i * 2));
        pic(ctx, FX.tinted(patchPic(i), col), x, y, R, R, (i ? k : 1 - k) * 0.95 * I * (0.95 + 0.05 * Math.sin(t * 0.4 + s)), ((s % 628) / 100) + Math.sin(t * 0.05 + i) * 0.06);
      }
    } else if (f.preset === 'flare') {
      const col = FLARE[f.variant] || FLARE.sun; const sh = 0.92 + 0.08 * Math.sin(t * 3.1 + s) * Math.sin(t * 1.7);
      dot(ctx, sprite(col), x, y, r * 2.6, 0.75 * sh * I);
      dot(ctx, sprite(col), x, y, r * 1.0, 0.6 * sh * I);
      pic(ctx, FX.tinted(ringPic(), col), x, y, r * 1.75, r * 1.75, 0.28 * I);
    } else if (f.preset === 'glass') {
      const P = glassPics(palOf(f), hueOf(f)); const st = clamp(Number(f.stretch ?? 1.5) || 1.5, 1, 3);
      const cloud = 0.8 + 0.2 * (0.5 + 0.5 * Math.sin(t * 0.21 + s) * Math.sin(t * 0.083 + 1));
      const wd = r * 2.4; const ln = wd * 0.82 * st;
      ctx.save(); ctx.translate(x, y); ctx.rotate(angleOf(f) + Math.PI / 2 + Math.sin(t * 0.05 + s) * 0.006);
      // (14 Dec 2026, Glinn: Window light and Light shaft start at the spot you click, Stained glass lay with its middle
      // on it: "when I place them, it is different") the spot is the window: the picture starts just past it (as
      // fx.js windowRect's u0) and is thrown out along its Direction; a tile's picture (f.mid) keeps it in the middle
      if (!f.mid) ctx.translate(0, -glassOff(f, r));
      ctx.globalAlpha = Math.min(1, 0.3 * cloud * I); ctx.drawImage(P.glow, -wd * 0.54, -ln * 0.54, wd * 1.08, ln * 1.08);
      ctx.globalAlpha = Math.min(1, 0.95 * cloud * I); ctx.drawImage(P.sharp, -wd / 2, -ln / 2, wd, ln);
      ctx.restore();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  // ---- painted areas: drawn in squares (k: one square in map units), as FX.region does ----
  const unit = new WeakMap();
  function inSquares(f, k) {
    if (!(k > 0) || Math.abs(k - 1) < 1e-6 || !f.strokes) return f;
    const sig = FX.strokeSig(f); let e = unit.get(f.strokes);
    if (!e || e.k !== k || e.sig !== sig) { e = { k, sig, strokes: f.strokes.map((st) => ({ ...st, r: st.r / k, pts: st.pts.map((v) => v / k), ...(st.line ? { line: st.line.map((v) => v / k), lr: st.lr / k } : {}) })) }; unit.set(f.strokes, e); }
    return { ...f, strokes: e.strokes };
  }
  function scaled(ctx, f, k, fn) {
    const u = inSquares(f, k);
    if (u === f) { fn(u); return; }
    ctx.save(); ctx.scale(k, k);
    try { fn(u); } finally { ctx.restore(); }
  }
  // the area's bounds, in its units
  function bounds(f) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const st of f.strokes || []) { if (st.cut) continue; const r = st.poly ? 0 : st.r || 0; for (let i = 0; i + 1 < st.pts.length; i += 2) { x0 = Math.min(x0, st.pts[i] - r); x1 = Math.max(x1, st.pts[i] + r); y0 = Math.min(y0, st.pts[i + 1] - r); y1 = Math.max(y1, st.pts[i + 1] + r); } }
    return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
  }
  const SOFT = 0.6; // (the edge of the area: the same mask on the light and on the effects layer, made once)
  // God rays: where the beams lie and how bright each is now (squares)
  function bands(f, t) {
    const b = bounds(f); if (!b) return null;
    const a = angleOf(f); const ux = Math.cos(a); const uy = Math.sin(a); const px = -uy; const py = ux;
    const w = b.x1 - b.x0; const hh = b.y1 - b.y0; const cx = (b.x0 + b.x1) / 2; const cy = (b.y0 + b.y1) / 2;
    const across = Math.abs(w * py) + Math.abs(hh * px) || 1; const along = Math.abs(w * ux) + Math.abs(hh * uy) || 1;
    const n = clamp(Math.round(across / 2.4), 3, 9); const gap = across / n;
    const spread = (clamp(Number(f.spread ?? 12) || 0, 0, 45) * Math.PI) / 180; const s = FX.seedOf(f.id || 'r');
    const out = [];
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * gap + (h(s + i * 3.1) - 0.5) * gap * 0.35;
      const fan = n > 1 ? ((i - (n - 1) / 2) / ((n - 1) / 2)) * spread / 2 : 0;
      const br = (0.55 + 0.45 * Math.sin(t * (0.25 + h(s + i) * 0.2) + i * 1.7)) * (0.85 + 0.15 * Math.sin(t * 0.11 + s));
      out.push({ x: cx + px * o, y: cy + py * o, a: a + fan, w: gap * (0.2 + 0.14 * h(s + i * 7.3)), L: along * 1.15, br });
    }
    return out;
  }
  function areaLight(ctx, f, t, lite) {
    const B = FX.regionBox(ctx, f, 0.4); if (!B) return;
    const W = ctx.canvas.width; const H = ctx.canvas.height; const m = ctx.getTransform();
    const sc = FX.scratch(30, W, H, B); const g = sc.g; g.setTransform(m); g.globalCompositeOperation = 'lighter';
    const I = strengthOf(f); const tt = FXDATA.phaseT(f, t);
    if (lite && !raysOf(f)) { // (lite: how many squares, whole lengths of the map's picture, a travelling map has moved the area: its pictures go along)
      const b = bounds(f); const [x, y] = lite; const mm = m.translate(x, y);
      const u = { ...f, W, H, at0: b && { x0: b.x0 - x, y0: b.y0 - y, x1: b.x1 - x, y1: b.y1 - y } };
      if (b) { if (f.preset === 'leafsun') LEAF.draw(g, u, t, B, mm, true); else liteDapples(g, u, tt, B, mm, I); }
    } else if (f.preset === 'leafsun') LEAF.draw(g, f, t, B, m); // (its own clock: Wind sets how far, never how fast)
    else if (raysOf(f)) {
      const hu = hueOf(f); const band = FX.tinted(bandPic(), hu == null ? SUN : hueGain(hu));
      for (const q of bands(f, tt) || []) { g.save(); g.translate(q.x, q.y); g.rotate(q.a); g.globalAlpha = Math.min(1, q.br * I); g.drawImage(band, -q.L / 2, -q.w, q.L, 2 * q.w); g.restore(); }
    } else dapples(g, f, tt, B, m, I);
    FX.stamp(ctx, sc, FX.regionMask(ctx, f, SOFT), 'lighter');
  }
  // Sun through leaves: spots in every square of the area on the screen (the same ones every frame: from the square's
  // place), more of them and brighter under the canopy's gaps (a slow noise over the map)
  function dapples(g, f, t, B, m, I, to = null, part = 0) { // (to, part: the light version's pictures, below)
    const moon = f.variant === 'moonlight'; const hu = hueOf(f); const col = hu == null ? (moon ? LEAF_MOON : LEAF_SUN) : hueGain(hu, moon ? 0.85 : 1.35); const k = moon ? 0.85 : 1;
    const spot = clamp(Number(f.spot ?? 1) || 1, 0.3, 3); const wind = clamp(Number(f.speed ?? 1), 0, 3); const amp = 0.1 * Math.min(1.6, 0.25 + wind);
    const s = FX.seedOf((to && f.routeSeed) || f.id || 'd');
    const x0 = Math.floor((B.x - m.e) / m.a); const x1 = Math.ceil((B.x + B.w - m.e) / m.a);
    const y0 = Math.floor((B.y - m.f) / m.d); const y1 = Math.ceil((B.y + B.h - m.f) / m.d);
    const cells = Math.max(1, (x1 - x0) * (y1 - y0)); const per = 2.6 / spot; const share = part || Math.min(1, 640 / (cells * per)); if (to && !part) return share; // (at most some 640 spots on the screen)
    // (14 Dec 2026, Glinn: "one slider that determines how blurry the sun through leaves are") Blur (f.blur, 0 … 1; a half
    // is the look as built): at 0 every spot is a crisp disc, at 1 every spot is soft and a little wider
    // (f.blur, not f.soft: "soft" is the commands' own flag for a move in the hand (gm-play.js send), which overwrote the
    // value with true: Blur on a picked area always went to 100 %)
    const bl = Math.round(clamp(Number(f.blur ?? 0.5), 0, 1) * 20) / 20; const crisp = Math.max(0, 0.5 - bl) * 2; const haze = Math.max(0, bl - 0.5) * 2;
    const soft = sprite(col, Math.round(crisp * 90) / 100); const hard = sprite(col, Math.round((0.55 * (1 - haze) + 0.38 * crisp) * 100) / 100); const wide = 1 - 0.15 * crisp + 0.5 * haze; // (a crisp disc reads bigger than a soft spot of the same size, a soft one smaller)
    const gapAt = (x, y) => smooth(0.38, 0.72, vnoise(x * 0.27 + s * 0.013, y * 0.27, 5));
    // the large soft gaps of the canopy, one per four squares, drifting a little
    for (let cy = Math.floor(y0 / 4); cy <= Math.ceil(y1 / 4); cy++) for (let cx = Math.floor(x0 / 4); cx <= Math.ceil(x1 / 4); cx++) {
      const hs = cx * 157.3 + cy * 311.7 + s; const x = cx * 4 + 4 * h(hs); const y = cy * 4 + 4 * h(hs + 1.3); const gp = gapAt(x, y); if (gp < 0.05) continue;
      if (to) { dot(to(hs), soft, x, y, 2.2 * spot, 0.3 * k * I * gp); continue; }
      dot(g, soft, x + Math.sin(t * 0.21 + hs) * amp * 2, y + Math.cos(t * 0.17 + hs) * amp * 1.6, 2.2 * spot, 0.3 * k * I * gp * (0.6 + 0.4 * Math.sin(t * 0.13 + hs)));
    }
    for (let cy = y0; cy < y1; cy++) for (let cx = x0; cx < x1; cx++) {
      const hs = cx * 157.3 + cy * 311.7 + s;
      const n = Math.floor(per + h(hs + 0.7));
      for (let j = 0; j < n; j++) {
        const q = hs + j * 17.1;
        if (share < 1 && h(q + 9.1) > share) continue;
        const x = cx + h(q + 0.1); const y = cy + h(q + 0.2); const gp = 0.45 + 0.55 * gapAt(x, y);
        const ph = h(q + 0.3) * TAU; const sp = 0.2 + 0.35 * h(q + 0.4); const sharp = h(q + 0.5) < 0.16;
        if (to) { dot(to(q), sharp ? hard : soft, x, y, (0.1 + 0.42 * h(q + 0.6) ** 2) * spot * wide, (sharp ? 0.9 : 0.77) * gp * k * I, 1.3); continue; }
        const life = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * sp * 0.6 + ph)) ** 1.6;
        const sway = Math.sin(t * (0.6 + sp) + ph) * amp + Math.sin(t * 2.3 + ph * 3) * amp * 0.25;
        const flutter = 1 - Math.min(0.5, wind * 0.2) * (0.5 + 0.5 * Math.sin(t * 6.1 + ph * 5));
        const r = (0.1 + 0.42 * h(q + 0.6) ** 2) * spot * (0.8 + 0.3 * life) * wide;
        dot(g, sharp ? hard : soft, x + sway * 0.9, y + sway * 0.45, r, (sharp ? 1 : 0.85) * life * flutter * gp * k * I, 1.3);
      }
    }
  }
  // (24 Dec 2026) the light version: the spots shared out over the pictures; each picture sways, comes and goes for itself.
  // A Strength above 1 is in the pictures (in steps: there each spot stops at its full colour)
  function liteDapples(g, f, t, B, m, I) {
    const wind = clamp(Number(f.speed ?? 1), 0, 3); const amp = 0.1 * Math.min(1.6, 0.25 + wind); const top = Math.max(1, Math.ceil(I * 4) / 4); const b = f.at0;
    const e = keep(f, `spots|${f.variant}|${hueOf(f)}|${f.spot}|${f.blur}|${top}`, m, B, 0.6, dapples(null, f, 0, B, m, 1, true), (gs, pm, box, part) => {
      for (const c of gs) { c.setTransform(pm); c.globalCompositeOperation = 'lighter'; }
      dapples(null, f, 0, box, pm, top, (n) => gs[Math.floor(h(n + 0.9) * GROUPS)], part);
    });
    for (let i = 0; i < GROUPS; i++) {
      const p = i * 2.4; const sp = 0.2 + 0.07 * i;
      g.globalAlpha = (I / top) * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * sp * 0.6 + p)) ** 1.6);
      const x = Math.sin(t * (0.6 + sp) + p) * amp;
      lay(g, e, i, m, b, x * 0.9, x * 0.45);
    }
    g.globalAlpha = 1;
  }
  // lite: the light version of the painted kinds that are many small things (Sun through leaves, Dappled light); on a
  // travelling map [x, y], how far its ground had come when the areas were last written down (its base, map units)
  function light(ctx, f, t, k = 1, at = null, lite = false) {
    if (f.kind === 'emitter') { if (at) emitterLight(ctx, f, at.x, at.y, t); return; }
    if ((f.strokes || []).length) scaled(ctx, f, k, (u) => areaLight(ctx, u, t, lite && (f.routeOrigin ? [(f.routeOrigin.x - lite[0]) / k, (f.routeOrigin.y - lite[1]) / k] : [0, 0])));
  }

  // =====================================================================
  // On the effects layer (normal drawing): the flare's sparks; the leaves' shade; the dust in god rays. ctx and the
  // area as FX.region hands them (squares)
  // =====================================================================
  function sparks(ctx, f, x, y, t, r, I) {
    if (f.preset !== 'flare') return;
    t = FXDATA.phaseT(f, t); const s = FX.seedOf(f.id || 'f');
    const hi = FLARE_HI[f.variant] || FLARE_HI.sun; const sh = 0.85 + 0.15 * Math.sin(t * 9.3 + s) * Math.sin(t * 5.1);
    ctx.globalCompositeOperation = 'lighter';
    dot(ctx, sprite(hi), x, y, r * 0.55, 0.42 * sh * I);
    dot(ctx, sprite('#fffaf0', 0.35), x, y, r * 0.17, 0.95 * Math.min(1, I));
    const n = clamp(Math.round(Number(f.streaks ?? 4)), 0, 8); const rot = 0.3 + Math.sin(t * 0.07 + s) * 0.08; const sk = FX.tinted(streakPic(), hi);
    for (let i = 0; i < n; i++) {
      const len = (i % 2 ? 0.9 : 1.75) * r * (0.85 + 0.15 * Math.sin(t * 1.3 + i * 2.1));
      pic(ctx, sk, x, y, len, r * (i % 2 ? 0.035 : 0.055), 0.8 * sh * Math.min(1, I), rot + (i * Math.PI) / n);
    }
    pic(ctx, FX.tinted(ringPic(), hi), x, y, r * 2.4, r * 2.4, (0.06 + 0.03 * Math.sin(t * 0.9 + s)) * Math.min(1, I));
    ctx.globalAlpha = 1;
  }
  function areaTop(ctx, f, t) {
    const B = FX.regionBox(ctx, f, 0.4); if (!B) return;
    const W = ctx.canvas.width; const H = ctx.canvas.height; const I = Math.min(2, f.intensity ?? 1);
    if (!raysOf(f)) { // the shade between the spots: a touch darker and cooler (under leaves: the canopy's shade, the mock-up's depth)
      const sc = FX.scratch(31, W, H, B); const moon = f.variant === 'moonlight';
      sc.g.fillStyle = f.preset === 'leafsun' ? (moon ? `rgba(4,8,26,${LEAF.SHADE.moon * Math.min(1, f.outK ?? 1)})` : `rgba(8,14,30,${LEAF.SHADE.sun * Math.min(1, f.outK ?? 1)})`) : moon ? `rgba(4,8,26,${Math.min(0.5, 0.26 * I)})` : `rgba(8,14,30,${Math.min(0.4, 0.15 * I)})`; sc.g.fillRect(B.x, B.y, B.w, B.h);
      FX.stamp(ctx, sc, FX.regionMask(ctx, f, SOFT));
      return;
    }
    // dust glinting in the beams
    const tt = FXDATA.phaseT(f, t); const list = bands(f, tt); if (!list) return;
    const sc = FX.scratch(31, W, H, B); const g = sc.g; g.setTransform(ctx.getTransform()); g.globalCompositeOperation = 'lighter';
    const s = FX.seedOf(f.id || 'r'); const hu = hueOf(f); const spr = sprite(hu == null ? '#fff0cc' : `#${hueRgb(hu).map((v) => Math.round(255 * (0.88 + 0.12 * v)).toString(16).padStart(2, '0')).join('')}`, 0.3); // (14 Dec 2026, Glinn: "for some hues, the dust becomes darker … the dust should always be brighter than the hue": the mote's colour was handed to FX.sprite as "rgb(…)", which reads only "#rrggbb": every coloured mote came out black. Now a hex colour, nearly white with a breath of the hue, so a mote is brighter than the lit floor it lies over)
    const n = Math.min(260, FX.count(list.length * 22, f));
    for (let i = 0; i < n; i++) {
      const q = list[i % list.length]; const ca = Math.cos(q.a); const sa = Math.sin(q.a);
      const along = (fract(h(s + i * 3.3) + tt * 0.006 * (0.5 + h(s + i))) - 0.5) * q.L * 0.8;
      const lat = (h(s + i * 5.7) - 0.5) * 1.6 * q.w + Math.sin(tt * 0.5 + i) * 0.06;
      const fade = 1 - Math.min(1, Math.abs(along) / (q.L * 0.4));
      const glint = (0.5 + 0.5 * Math.sin(tt * (0.8 + 2.4 * h(s + i * 9)) + i)) ** 10;
      dot(g, spr, q.x + ca * along - sa * lat, q.y + sa * along + ca * lat, 0.03 + 0.03 * h(s + i * 2) + glint * 0.04, (0.22 + 0.7 * glint) * q.br * fade * Math.min(1.5, I));
    }
    FX.stamp(ctx, sc, FX.regionMask(ctx, f, SOFT), 'lighter');
  }

  // =====================================================================
  // What it lights on a dark map (scene-view.js drawLight): like a window light, it lifts the dark where it falls;
  // sight is not given by it (Vision counts only lights and flames)
  // =====================================================================
  // how far a stained glass's middle lies from its spot, along its Direction (its start 0.2 r × Length past the spot)
  const glassOff = (f, r) => { const st = clamp(Number(f.stretch ?? 1.5) || 1.5, 1, 3); return r * 0.2 * st + (r * 2.4 * 0.82 * st) / 2; };
  function lights(f, k = 1, x = 0, y = 0) {
    const s = FX.seedOf(f.id || 'l'); const I = f.intensity ?? 1;
    if (f.kind === 'emitter') {
      const r = f.r || 1;
      const reach = f.preset === 'glass' ? r * 1.4 * clamp(Number(f.stretch ?? 1.5) || 1.5, 1, 3) : f.preset === 'flare' ? r * 2.4 : r * 1.9;
      const color = f.preset === 'flare' ? (FLARE_HI[f.variant] || FLARE_HI.sun) : f.preset === 'glass' ? '#ffe6c0' : '#ffe2ae';
      if (f.preset === 'glass') { const a = angleOf(f); const o = glassOff(f, r); x += Math.cos(a) * o; y += Math.sin(a) * o; } // (where the colours fall, not the window)
      return [{ x, y, B: reach * 0.5, D: reach, color, sat: 0.25, flicker: false, strength: I, s, poly: null }];
    }
    const u = inSquares(f, k); const moon = (f.preset === 'dapple' || f.preset === 'leafsun') && f.variant === 'moonlight';
    const pts = FX.samples(u, 1.6); const step = Math.max(1, Math.ceil(pts.length / 24)); const out = [];
    for (let i = 0; i < pts.length; i += step) {
      const [px, py, r] = pts[i];
      out.push({ x: px * k, y: py * k, B: r * 0.7 * k, D: (r * 1.5 + 0.8) * k, color: moon ? '#b8ccff' : '#ffe2ae', sat: 0.2, flicker: false, strength: Math.min(1, I * (moon ? 0.4 : raysOf(f) ? 0.6 : 0.5)), s: s + i, poly: null });
    }
    return out;
  }

  // =====================================================================
  // A tile's picture (fx-thumbs.js): the kind's light laid on the floor g already shows, as the map does it
  // =====================================================================
  let tc = null;
  function thumb(g, w, hh, ppi, kind, id, t, look = {}) {
    if (!tc) tc = canvas(w, hh);
    if (tc.width !== w || tc.height !== hh) { tc.width = w; tc.height = hh; }
    const c = tc.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, hh);
    c.setTransform(ppi, 0, 0, ppi, 0, 0);
    const W = w / ppi; const H = hh / ppi;
    const f = thumbFx(kind, id, W, H, look);
    // (FxThumbs.draw has its own scratch canvases in use)
    for (let n = id === 'godrays' || id === 'glass' || id === 'leafsun' ? 2 : 1; n > 0; n--) { if (kind === 'emitter') emitterLight(c, f, W / 2, H / 2, t); else areaLight(c, f, t); } // (wide soft light reads faintly on a dimmed tile: twice)
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'color-dodge'; g.drawImage(tc, 0, 0); g.restore();
    g.save(); g.setTransform(ppi, 0, 0, ppi, 0, 0);
    if (kind === 'emitter') sparks(g, f, W / 2, H / 2, t, f.r, 1); else if (id !== 'leafsun') areaTop(g, f, t); // (the leaves' shade would leave a dimmed tile all dark)
    g.restore();
  }
  function thumbFx(kind, id, W, H, look) {
    const base = { id: `th-${id}`, kind, preset: id, intensity: kind === 'region' ? 2 : 1, // (a tile is small and its floor dimmed: a painted kind shows stronger there)
      density: 1, speed: 1, ...(look.variant ? { variant: look.variant } : {}) };
    if (kind === 'emitter') return { ...base, mid: true, r: id === 'glass' ? H * 0.2 : id === 'sunpatch' ? H * 0.3 : H * 0.22, angle: 0, stretch: 1.6 };
    const pts = []; for (let i = 0; i <= 12; i++) pts.push(W * 0.08 + W * 0.84 * (i / 12), H / 2);
    if (id === 'leafsun') Object.assign(base, { leaf: 1, intensity: 0.7, blur: 0.35, id: 'th-leafsun-4' }); // (a tile is a few squares wide: the biggest leaves read there)
    return { ...base, angle: id === 'godrays' ? 35 : undefined, strokes: [{ sid: 'a', r: H * 0.46, pts, t0: 0 }] };
  }
  return { isSun, light, sparks, areaTop, lights, thumb, EMIT, AREA, PALS, wind: LEAF.setWind, leafStats: LEAF.stats, leafBuilt: LEAF.built, free, kept: () => ({ n: kept.size, taken }) };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Daylight;
