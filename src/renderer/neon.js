// Neon (6 Dec 2026, Glinn's Nightcity mock-ups)
//   Neon sign: a painted element. The line you paint is a glowing glass tube (a Box: a frame, a Round: a ring), in the
//   colour you pick; it lights the map around it. Look: Steady (a faint hum) or Flickering (now and then it stutters and
//   one tube drops out for a moment, never more than about 3 flashes a second). (8 Dec 2026, Glinn) Flickering has a
//   Flicker slider (how often) and Whole sign / Parts (every tube or letter on its own).
//   The lights' mirror (wet): every light of the map mirrored in a wet floor as a streak of its colour, longer towards
//   the bottom of the map. It is Draw's Wet floor that shows it (scene-view.js drawWetFloor); until 8 Dec 2026 a weather
//   layer, Wet ground, showed it everywhere.
//   Neon fog (fog, 8 Dec 2026): that weather layer now. The lights in thick air: haze, a faint streak, lens flares; the
//   drops of a rain near a light take on its colour (tint; scene-view.js drawWet, drawWeather). With line of sight a
//   light's mirror, its haze and its tinted drops stop at walls and closed doors as its light does (its lit shape, poly).
// The time is seconds since a fixed day (about 9.5e7): only constant rates times it, and nothing of it reaches a 32-bit
// number (CLAUDE.md, animation rules).
'use strict';

const Neon = (() => {
  const TAU = Math.PI * 2;
  // an integer hash of up to four numbers, 0 – 1 (no sine of big numbers)
  function hash(a, b = 0, c = 0, d = 0) {
    let x = (Math.floor(a) * 374761393 + Math.floor(b) * 668265263 + Math.floor(c) * 2147483647 + Math.floor(d) * 1274126177) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  }
  const seedOf = (id) => { let s = 0; for (let i = 0; i < String(id).length; i++) s = (s * 31 + String(id).charCodeAt(i)) % 100003; return s; };
  const rgb = (hex) => { const v = parseInt(String(hex || '#ff2ec8').replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const mixHex = (hex, k) => { const [r, g, b] = rgb(hex); return `rgb(${Math.round(r + (255 - r) * k)},${Math.round(g + (255 - g) * k)},${Math.round(b + (255 - b) * k)})`; };
  const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`; };
  const COLOR = '#ff2ec8'; // magenta, as in the mock-up
  const glowOf = (fx) => Math.max(0.4, Math.min(2.5, fx.density ?? 1)); // Amount: how far the glow and its light reach
  const stats = { signs: 0, tubes: 0, lights: 0, wet: 0, streaks: 0, wob: 0, fog: 0, flares: 0, aside: 0, kept: 0, fogCuts: 0 };

  // ---------- the sign's tubes ----------
  // the strokes as tubes: a Box or a Round is a closed outline, a brush line an open one (a click: a short dot).
  // A light smoothing takes the shake out of a hand-drawn line and keeps its corners. Cuts that come later erase.
  const tubeCache = new WeakMap();
  function tubesOf(fx, k = 1) {
    const S = fx.strokes || [];
    let e = tubeCache.get(S);
    const sig = `${k}${fx.sign ? `|${fx.sign.text}|${fx.sign.q}` : ''}` + S.reduce((a, st) => `${a}|${st.pts ? st.pts.length : 0}:${st.pts && st.pts.length ? `${st.pts[0]},${st.pts[st.pts.length - 1]}` : ''}`, '');
    if (e && e.sig === sig) return e.tubes;
    const tubes = []; const groups = new Map();
    S.forEach((st, i) => {
      if (st.cut || st.nm || !st.pts || st.pts.length < 2) return;
      const q = st.pts; let P = [];
      for (let j = 0; j + 1 < q.length; j += 2) P.push([q[j], q[j + 1]]);
      if (!st.poly && st.g == null && P.length > 3) { // (a letter of a text sign is drawn as it is) three-point moving average, twice, where the points lie close (a hand's shake); points far apart are corners meant
        const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.3 * k;
        for (let pass = 0; pass < 2; pass++) P = P.map((p, j) => (j === 0 || j === P.length - 1 || !near(P[j - 1], p) || !near(p, P[j + 1]) ? p : [(P[j - 1][0] + 2 * p[0] + P[j + 1][0]) / 4, (P[j - 1][1] + 2 * p[1] + P[j + 1][1]) / 4]));
      }
      const cuts = S.slice(i + 1).filter((c) => c.cut);
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      // (7 Dec 2026) a sign of letters: the tubes of one letter are one part (st.g: which letter); a painted tube is a part alone
      const gk = st.g == null ? `s${i}` : `g${st.g}`;
      if (!groups.has(gk)) groups.set(gk, groups.size);
      // small letters take thinner tubes (a sign half a square high would be one blob): from one square high down (st.h)
      tubes.push({ P, closed: !!st.poly, cuts, box: [x0, y0, x1, y1], i: tubes.length, g: groups.get(gk), w: st.h > 0 ? Math.max(0.3, Math.min(1, st.h / k)) : 1 });
    });
    const parts = [];
    for (const T of tubes) {
      let p = parts[T.g];
      if (!p) p = parts[T.g] = { i: T.g, tubes: [], cuts: T.cuts, box: [Infinity, Infinity, -Infinity, -Infinity], w: T.w, sum: 0, n: 0 };
      p.tubes.push(T); p.n += T.P.length;
      p.box = [Math.min(p.box[0], T.box[0]), Math.min(p.box[1], T.box[1]), Math.max(p.box[2], T.box[2]), Math.max(p.box[3], T.box[3])];
      for (const [x, y] of T.P) p.sum += 1.7 * x + 3.1 * y;
    }
    tubes.parts = parts; tubes.sign = !!fx.sign;
    tubeCache.set(S, { sig, tubes });
    return tubes;
  }
  const inCut = (cuts, x, y) => cuts.some((c) => {
    const q = c.pts;
    if (c.poly) { let inside = false; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) if ((q[i + 1] > y) !== (q[j + 1] > y) && x < ((q[j] - q[i]) * (y - q[i + 1])) / (q[j + 1] - q[i + 1]) + q[i]) inside = !inside; return inside; }
    if (q.length === 2) return (x - q[0]) ** 2 + (y - q[1]) ** 2 <= c.r * c.r;
    for (let i = 0; i + 3 < q.length; i += 2) {
      const ax = q[i]; const ay = q[i + 1]; const bx = q[i + 2]; const by = q[i + 3]; const L = (bx - ax) ** 2 + (by - ay) ** 2;
      const u = L ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)) : 0;
      if ((x - ax - (bx - ax) * u) ** 2 + (y - ay - (by - ay) * u) ** 2 <= c.r * c.r) return true;
    }
    return false;
  });
  function pathOf(g, part, k) {
    g.beginPath();
    for (const T of part.tubes) {
      const P = T.P;
      if (P.length === 1 || (P.length === 2 && Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) < 0.05 * k)) { // a click: a short dot of tube
        g.moveTo(P[0][0] - 0.06 * k * part.w, P[0][1]); g.lineTo(P[0][0] + 0.06 * k * part.w, P[0][1]); continue;
      }
      g.moveTo(P[0][0], P[0][1]);
      for (let j = 1; j < P.length; j++) g.lineTo(P[j][0], P[j][1]);
      if (T.closed) g.closePath();
    }
  }
  function cutOut(g, cuts) {
    if (!cuts.length) return;
    g.save(); g.globalCompositeOperation = 'destination-out'; g.filter = 'none'; g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineCap = 'round';
    for (const c of cuts) {
      const q = c.pts; g.beginPath();
      if (c.poly) { g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.closePath(); g.fill(); continue; }
      if (q.length === 2) { g.arc(q[0], q[1], c.r, 0, TAU); g.fill(); continue; }
      g.lineWidth = 2 * c.r; g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.stroke();
    }
    g.restore();
  }
  // one part (a painted tube, or a letter of a text sign) drawn lit, once, into a picture of its own (device pixels): a
  // wide faint haze, a glow, the coloured glass, a white-hot core. Kept until the strokes, the colour, the size or the
  // zoom change.
  const sprites = new Map();
  function forget(keep) { for (const id of [...sprites.keys()]) if (!keep.has(id.split('|')[0])) sprites.delete(id); } // (audit 25 Dec 2026: a map switched: the tubes that are not on it go, up to 64 MB each)
  function sprite(fx, T, m, k) {
    let sc = Math.hypot(m.a, m.b) || 1; const col = fx.color || COLOR;
    const tw = T.w || 1;
    const pad = 1.3 * k * glowOf(fx) * tw;
    const [x0, y0, x1, y1] = T.box;
    // (audit 25 Dec 2026: a part larger than 16 million dots is drawn smaller and stretched by sign(): zoomed in, a long tube or a frame round the map was not drawn at all)
    const bw = (x1 - x0 + 2 * pad) * sc; const bh = (y1 - y0 + 2 * pad) * sc; sc *= Math.min(1, Math.sqrt(16e6 / (bw * bh)), 16000 / Math.max(bw, bh));
    const W = Math.max(2, Math.ceil((x1 - x0 + 2 * pad) * sc)); const H = Math.max(2, Math.ceil((y1 - y0 + 2 * pad) * sc));
    const key = `${fx.id}|${T.i}`;
    const sig = `${sc.toFixed(4)}|${k}|${col}|${glowOf(fx)}|${T.n}|${T.sum}|${tw}|${T.cuts.length}:${T.cuts.reduce((a, c) => a + (c.pts ? c.pts.length : 0), 0)}|${W}x${H}`; // (audit 25 Dec 2026: and how long the cuts are: an Erase stroke grows its one cut piece by piece, the glass lost only the first piece)
    const e = sprites.get(key);
    if (e && e.sig === sig) { e.at = performance.now(); return e; }
    const c = (e && e.c) || document.createElement('canvas');
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.filter = 'none'; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.setTransform(sc, 0, 0, sc, -(x0 - pad) * sc, -(y0 - pad) * sc);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const sz = glowOf(fx);
    const glow = (lw, blur, a, hex) => { g.filter = blur > 0 ? `blur(${Math.max(0.5, blur * tw * k * sc).toFixed(1)}px)` : 'none'; g.lineWidth = lw * tw * k; g.strokeStyle = hex; g.globalAlpha = a; pathOf(g, T, k); g.stroke(); };
    g.globalCompositeOperation = 'lighter';
    glow(0.55 * sz, 0.65 * sz, 0.32, col); // the haze
    glow(0.26 * sz, 0.2 * sz, 0.62, col); // the glow
    glow(0.16, 0.05, 0.85, col); // close round the glass
    g.globalCompositeOperation = 'source-over'; g.filter = 'none';
    glow(0.11, 0, 1, mixHex(col, 0.18)); // the glass
    glow(0.045, 0, 1, mixHex(col, 0.78)); // the white-hot core
    g.globalAlpha = 1;
    cutOut(g, T.cuts);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const out = { c, sig, x0: x0 - pad, y0: y0 - pad, sc, at: performance.now() };
    sprites.set(key, out);
    if (sprites.size > 160) { const old = performance.now() - 4000; for (const [kk, v] of sprites) if (v.at < old) sprites.delete(kk); }
    return out;
  }
  // how bright each part (a painted tube, a letter) is now (0 – 1). Steady: a faint hum. Flickering: now and then the whole
  // sign stutters for a moment, and a moment later one part may drop out and blink back on.
  // (8 Dec 2026, Glinn: "allow me to add more flickers") Flicker (fx.flick, 0 – 1): how often, from rare (about every
  // 15 s) to nearly all the time (every 1.5 s, most of it stuttering); 0.35 is how it was (about every 7 s). Parts
  // (fx.parts): every tube or letter flickers on its own timetable, several at once.
  // A flickering sign changes only on a grid of STEP seconds, the same for all its parts: never more than about 3
  // flashes a second, however many parts flicker. Pure function of the time: the GM screen and the TV agree.
  const FLICK = 0.35; const STEP = 0.18;
  // one timetable (seed s, a period of N steps) at step q: how bright (0.04 – 1). drop: a drop-out (dark, then blinks
  // back) instead of a stutter; 'mix': either, by chance
  function burst(q, s, N, skip, f, drop) {
    const q2 = q + (((s * 7) % 9973) + 9973) % 9973; const k = Math.floor(q2 / N); const i = q2 - k * N; const kk = k % 1048573;
    if (hash(kk, s, 11) < skip) return 1;
    const dr = drop === 'mix' ? hash(kk, s, 16) < 0.35 : !!drop;
    const len = dr ? Math.max(3, Math.min(9, N - 2)) : Math.max(2, Math.min(Math.round(5 + 7 * f * f), Math.floor(N * 0.7)));
    const d = i - Math.floor(hash(kk, s, 12) * Math.max(1, N - len)); if (d < 0 || d >= len) return 1;
    if (dr) { const dk = Math.round(len * 0.66); return d < dk ? 0.04 : (d - dk) % 2 ? 1 : 0.04; }
    const hv = hash(kk, s, 13, d);
    return d === 0 ? 0.04 : hv > 0.5 ? 1 : hv < 0.3 ? 0.04 : 0.35;
  }
  function levels(fx, t, n) {
    const s = seedOf(fx.routeSeed || fx.id);
    const tt = typeof FXDATA === 'object' ? FXDATA.phaseT(fx, t) : t;
    const hum = 0.93 + 0.035 * Math.sin(TAU * 2.3 * tt + s) + 0.02 * Math.sin(TAU * 5.9 * tt + 2.1 * s);
    const lv = new Array(n).fill(hum);
    if (fx.variant !== 'faulty') return lv;
    const f = Math.max(0, Math.min(1, Number(fx.flick ?? FLICK)));
    const N = Math.max(5, Math.round((1.55 * Math.pow(10, 1 - f)) / STEP)); // (steps between two goes: 15.5 s … 1.55 s)
    const skip = 0.45 * (1 - f);
    const q = Math.floor(tt / STEP);
    if (fx.parts && n > 1) { // each part its own timetable (a longer one when there are many, so a long text does not blink all over)
      const Np = Math.round(N * Math.max(1, Math.sqrt(n) * 0.75));
      for (let j = 0; j < n; j++) lv[j] *= burst(q, s + 7919 * (j + 1), Np, skip, f, 'mix');
      return lv;
    }
    const w = burst(q, s, N, skip, f, false); // the whole sign stutters
    if (w < 1) return lv.map((x) => x * w);
    if (n > 1) { // and now and then one part drops out
      const s2 = s + 31; const q2 = q + (((s2 * 7) % 9973) + 9973) % 9973;
      const j = Math.floor(hash(Math.floor(q2 / N) % 1048573, s2, 15) * n);
      lv[j] *= burst(q, s2, N, 1 - (1 - skip) * 0.65, f, true);
    }
    return lv;
  }
  // draw the sign on the map (ctx in map units; k: one square)
  function sign(ctx, fx, t, k = 1) {
    const T = tubesOf(fx, k);
    if (!T.length) return;
    const m = ctx.getTransform();
    const lv = levels(fx, t, T.parts.length);
    const I = Math.max(0, Math.min(2, fx.intensity ?? 1));
    ctx.save();
    for (const part of T.parts) {
      const sp = sprite(fx, part, m, k);
      const z = (Math.hypot(m.a, m.b) || 1) / sp.sc;
      // the glass is always faintly there; lit, the whole picture
      const a = Math.min(1, (0.1 + 0.9 * lv[part.i]) * I);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = a;
      ctx.drawImage(sp.c, m.a * sp.x0 + m.c * sp.y0 + m.e, m.b * sp.x0 + m.d * sp.y0 + m.f, sp.c.width * z, sp.c.height * z);
    }
    ctx.restore();
    stats.signs++; stats.tubes += T.length;
  }
  // its light: points along the tubes, each a small coloured light, as bright as its tube is now. A painted tube has
  // one at least; a sign of letters spreads them along all of it (a long text is many short tubes: no more than about 24)
  function lights(fx, t, k = 1) {
    const T = tubesOf(fx, k);
    if (!T.length) return [];
    const lv = levels(fx, t, T.parts.length);
    const col = fx.color || COLOR; const I = Math.max(0, Math.min(2, fx.intensity ?? 1)); const sz = glowOf(fx);
    let len = 0; for (const tube of T) for (let j = 1; j < tube.P.length; j++) len += Math.hypot(tube.P[j][0] - tube.P[j - 1][0], tube.P[j][1] - tube.P[j - 1][1]);
    const step = Math.max(1.2 * k, len / 24); const out = []; const s = seedOf(fx.routeSeed || fx.id);
    let over = step / 2;
    for (const tube of T) {
      const P = tube.closed ? [...tube.P, tube.P[0]] : tube.P;
      const put = (x, y) => { if (!inCut(tube.cuts, x, y)) out.push({ x, y, B: 0.5 * k * sz, D: 2.4 * k * sz, color: col, sat: 0.8, flicker: false, strength: Math.min(1, 0.8 * I * lv[tube.g]), s: s + out.length, neon: fx.id }); };
      let carry = T.sign ? over : step / 2; let n = 0;
      for (let j = 1; j < P.length; j++) {
        const ax = P[j - 1][0]; const ay = P[j - 1][1]; const d = Math.hypot(P[j][0] - ax, P[j][1] - ay);
        let q = carry; for (; q <= d; q += step) { put(ax + ((P[j][0] - ax) * q) / d, ay + ((P[j][1] - ay) * q) / d); n++; }
        carry = q - d;
      }
      over = carry;
      if (!n && !T.sign) put(P[0][0], P[0][1]);
    }
    if (T.sign && !out.length) { const tube = T[0]; out.push({ x: tube.P[0][0], y: tube.P[0][1], B: 0.5 * k * sz, D: 2.4 * k * sz, color: col, sat: 0.8, flicker: false, strength: Math.min(1, 0.8 * I * lv[tube.g]), s, neon: fx.id }); }
    stats.lights = out.length;
    return out;
  }

  // ---------- wet ground ----------
  // a streak's cross-section in a light's colour: a sharp middle and a soft wide one (1.5 squares each way)
  const profiles = new Map();
  function profile(hex) {
    let c = profiles.get(hex);
    if (c) return c;
    c = document.createElement('canvas'); c.width = 96; c.height = 1;
    const g = c.getContext('2d'); const img = g.createImageData(96, 1); const [r, gg, b] = rgb(hex);
    for (let i = 0; i < 96; i++) {
      const x = ((i + 0.5) / 96 - 0.5) * 3; // squares
      const a = Math.min(1, 0.8 * Math.exp(-(x * x) / (2 * 0.13 * 0.13)) + 0.42 * Math.exp(-(x * x) / (2 * 0.45 * 0.45)));
      img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    if (profiles.size > 64) profiles.clear();
    profiles.set(hex, c);
    return c;
  }
  // (7 Dec 2026, a wet street at night) a streak's narrow middle, white (wet-glint.js burns it out)
  function profileCore() {
    let c = profiles.get('core');
    if (c) return c;
    c = document.createElement('canvas'); c.width = 96; c.height = 4; // (four rows, drawn from the middle two: its slices have no soft top and bottom)
    const g = c.getContext('2d'); const img = g.createImageData(96, 4);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 96; i++) {
      const x = ((i + 0.5) / 96 - 0.5) * 3; const q = (j * 96 + i) * 4;
      img.data[q] = img.data[q + 1] = img.data[q + 2] = 255; img.data[q + 3] = Math.round(255 * Math.exp(-(x * x) / (2 * 0.13 * 0.13)));
    }
    g.putImageData(img, 0, 0);
    if (profiles.size > 64) profiles.clear();
    profiles.set('core', c);
    return c;
  }
  // (7 Dec 2026, a wet street at night) the same on a damp film: broad and soft, a quarter wider (2.5 of its units each
  // way, where the streak's profile has 1.5)
  function profileFilm(hex) {
    let c = profiles.get(`f${hex}`);
    if (c) return c;
    c = document.createElement('canvas'); c.width = 160; c.height = 1;
    const g = c.getContext('2d'); const img = g.createImageData(160, 1); const [r, gg, b] = rgb(hex);
    for (let i = 0; i < 160; i++) {
      const x = (((i + 0.5) / 160 - 0.5) * 5) / 1.25;
      const a = Math.min(1, 0.5 * Math.exp(-(x * x) / (2 * 0.55 * 0.55)) + 0.6 * Math.exp(-(x * x) / (2 * 0.13 * 0.13)));
      img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    if (profiles.size > 64) profiles.clear();
    profiles.set(`f${hex}`, c);
    return c;
  }
  // puddles: where the street is wetter the mirror is clearer (a soft noise, 45 – 100 %), fixed on the map
  let puddleTile = null;
  function puddles() {
    if (puddleTile) return puddleTile;
    const N = 128; const G = 8; const cell = N / G;
    const v = (i, j) => hash(((i % G) + G) % G, ((j % G) + G) % G, 77);
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d'); const img = g.createImageData(N, N);
    const sm = (x) => x * x * (3 - 2 * x);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / cell; const fy = y / cell; const i = Math.floor(fx); const j = Math.floor(fy); const u = sm(fx - i); const w = sm(fy - j);
      const n = (v(i, j) * (1 - u) + v(i + 1, j) * u) * (1 - w) + (v(i, j + 1) * (1 - u) + v(i + 1, j + 1) * u) * w;
      const p = Math.min(1, Math.max(0, (n - 0.45) / 0.15)); const a = 0.45 + 0.55 * p * p * (3 - 2 * p);
      const o = (y * N + x) * 4; img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    puddleTile = c;
    return c;
  }
  const clipPoly = (g, poly) => { if (!poly || poly.length < 6) return false; g.save(); g.beginPath(); g.moveTo(poly[0], poly[1]); for (let i = 2; i < poly.length; i += 2) g.lineTo(poly[i], poly[i + 1]); g.closePath(); g.clip(); return true; };
  // (8 Dec 2026, Glinn: "Think hard how we can optimize performance on these effects". Measured on his PC, 39 lights on
  // a wet street: 36 pictures a second, and 72, all the screen takes, as soon as the streaks were not cut to their
  // lights' lit shapes. Our own code took 4 to 6 ms of a frame; the graphics card stood in the cut.) Every piece drawn
  // under a cut that is not a plain box is slow: the card cuts each one anew, about 2,500 slices a picture.
  //   asideFor: one light's slices are drawn aside instead, uncut (only inside a box round them, which is cheap);
  //   asideDone: the lot is cut to the lit shape once and laid over. The same picture: adding up before or after the cut
  //   is the same sum.
  // ctx: where the streak goes, in map units; the box in map units. null: not possible here (a turned picture), cut
  // as before; false: the box lies off the picture, nothing to draw
  let asideC = null;
  function asideFor(ctx, x0, y0, x1, y1) {
    const cv = ctx.canvas; const m = ctx.getTransform();
    if (!cv || m.b || m.c || typeof document !== 'object') return null;
    const px0 = Math.max(0, Math.floor(Math.min(x0 * m.a + m.e, x1 * m.a + m.e)) - 1); const px1 = Math.min(cv.width, Math.ceil(Math.max(x0 * m.a + m.e, x1 * m.a + m.e)) + 1);
    const py0 = Math.max(0, Math.floor(Math.min(y0 * m.d + m.f, y1 * m.d + m.f)) - 1); const py1 = Math.min(cv.height, Math.ceil(Math.max(y0 * m.d + m.f, y1 * m.d + m.f)) + 1);
    if (px1 <= px0 || py1 <= py0) return false;
    if (!asideC) { const el = document.createElement('canvas'); asideC = { el, g: el.getContext('2d') }; }
    if (asideC.el.width !== cv.width || asideC.el.height !== cv.height) { asideC.el.width = cv.width; asideC.el.height = cv.height; }
    const g = asideC.g; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.clearRect(px0, py0, px1 - px0, py1 - py0);
    g.save(); g.beginPath(); g.rect(px0, py0, px1 - px0, py1 - py0); g.clip();
    g.setTransform(m); g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true;
    stats.aside++;
    return { g, box: [px0, py0, px1 - px0, py1 - py0] };
  }
  function asideDone(ctx, A, poly) {
    const g = A.g; g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 1; g.fillStyle = '#000';
    g.beginPath(); g.moveTo(poly[0], poly[1]); for (let i = 2; i < poly.length; i += 2) g.lineTo(poly[i], poly[i + 1]); g.closePath(); g.fill();
    g.restore();
    const [bx, by, bw, bh] = A.box;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(asideC.el, bx, by, bw, bh, bx, by, bw, bh); ctx.restore(); // (in the picture's own way of adding up, and inside its own cut)
  }
  // a disc round (cx, cy) lies wholly inside a lit shape that (cx, cy) is in: no edge of the shape comes nearer than r
  function discIn(poly, cx, cy, r) {
    const r2 = r * r; const n = poly.length;
    for (let i = 0; i < n; i += 2) {
      const ax = poly[i] - cx; const ay = poly[i + 1] - cy; const j = (i + 2) % n; const bx = poly[j] - cx; const by = poly[j + 1] - cy;
      const dx = bx - ax; const dy = by - ay; const l2 = dx * dx + dy * dy; const u = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const qx = ax + u * dx; const qy = ay + u * dy;
      if (qx * qx + qy * qy < r2) return false;
    }
    return true;
  }
  // (6 Dec 2026, Glinn: "the wet floor effect goes beyond walls") how far a light's lit shape (its poly: stopped by walls
  // and closed doors, Vision.lightPoly) reaches straight up and straight down from it: there its mirror has faded out.
  // Worked out once per shape (the shapes are cached and handed again every frame).
  const reachCache = new WeakMap();
  function reachOf(x) {
    const P = x.poly;
    let e = reachCache.get(P);
    if (e && e.x === x.x && e.y === x.y) return e;
    let up = Infinity; let dn = Infinity;
    for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
      const ax = P[j]; const ay = P[j + 1]; const bx = P[i]; const by = P[i + 1];
      if ((ax > x.x) === (bx > x.x)) continue; // (this edge does not cross the light's column)
      const y = ay + ((by - ay) * (x.x - ax)) / (bx - ax);
      if (y >= x.y) dn = Math.min(dn, y - x.y); else up = Math.min(up, x.y - y);
    }
    e = { x: x.x, y: x.y, up, dn };
    reachCache.set(P, e);
    return e;
  }
  const smooth = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
  // (24 Dec 2026, the light wet floor) nearly all a mirror costs is its slices (about 45 a light and picture), however few
  // dots it has. o.keep (scene-view.js wetStep) keeps each light's finished streak as a small picture of its own, drawn
  // anew only now and then, the lights in turn (their waves take seconds), and lays it where the light is in every
  // picture: with a light, a view or a ground that moves it goes along at once.
  //   shapeOf: a lit shape as one number, as seen from its light (the same after both moved together)
  //   keptFor: the light's kept picture; box in map units; need: it has to be drawn now
  const KEPT = 320; // (its longer side at the most, in dots)
  const shapes = new WeakMap();
  function shapeOf(x) {
    const P = x.poly; if (!P || P.length < 6) return 0;
    let e = shapes.get(P);
    if (!e || e.x !== x.x || e.y !== x.y) { let n = P.length; for (let i = 0; i < P.length; i++) n += Math.round((P[i] - (i & 1 ? x.y : x.x)) * 64) * ((i % 61) + 1); e = { x: x.x, y: x.y, n }; shapes.set(P, e); }
    return e.n;
  }
  function keptFor(K, id, i, sig, S, w, h) {
    let e = K.m.get(id); const turn = !e || (e.step !== K.step && (K.step + i) % K.every === 0);
    if (!e) { const el = document.createElement('canvas'); e = { el, g: el.getContext('2d'), sig: null, S: 0, n: 0 }; K.m.set(id, e); }
    e.seen = K.pass;
    e.need = e.sig !== sig || S > e.S * 1.5 || S < e.S / 1.5 || (turn && (K.moves || e.S !== S)); // (a zoom under way: stretched until its turn)
    if (!e.need) return e;
    e.sig = sig; e.S = S; e.step = K.step; e.n = 0; stats.kept++;
    const W = Math.max(1, Math.ceil(w * S)); const H = Math.max(1, Math.ceil(h * S)); const g = e.g;
    if (e.el.width !== W || e.el.height !== H) { e.el.width = W; e.el.height = H; } else { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H); }
    e.w = W / S; e.h = H / S; // (its size on the map, whole dots)
    g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true;
    return e;
  }
  // the lights mirrored in the wet street. ctx in map units; o: { A (the layer's opacity), amt, size, ts (its own
  // clock: the layer's travel, so Speed never makes it jump), level (how dark the map is), k (one square) }
  // (7 Dec 2026, a wet street at night; Draw's Wet floor hands them)
  //   len, wid: the streak's length and width (1 as before); dir: 'down' (as before), 'both' (as far up as down),
  //   'round' (a pool of the light's colour, sized by the light); broken: 0 … 1, the streak cut into bars, each shifted
  //   sideways and as bright as its own; film: the broad, soft streak of a damp film (no bands); move: how much the water
  //   moves, 0 … 1 (still water has no bands; undefined: the bands as before); seamless: slices that meet without overlap
  //   mwob: Wobble, 0 … 1 (8 Dec 2026, Glinn: the mirror itself should ripple): the old wave's slow swell, in step with
  //   it, 0.22 squares more at 100 % (0.32 in all, 3.2 times the old 0.1); its quick ripple stays as it was (both
  //   larger: a column of light zigzagged like lightning). Its own program (wet-glint.js) and the map's mirror
  //   (living.js) have the same wave, laid on the map instead of on each light. mts: Wobble's own clock, as ts (its Speed)
  function wet(ctx, lights, o) {
    const k = o.k || 1; const ts = o.ts || 0; const size = Math.max(0.2, Math.min(4, o.size ?? 1));
    const len = Math.max(0.5, Math.min(3, o.len ?? 1)); const wid = Math.max(0.5, Math.min(2.5, o.wid ?? 1));
    const dir = o.dir === 'both' || o.dir === 'round' ? o.dir : 'down'; const brk = Math.max(0, Math.min(1, o.broken || 0)); const film = !!o.film;
    const core = !!o.core; // (the narrow white middles alone: so narrow that two lights' rarely meet, where their colours add up)
    const mv = o.move == null ? null : Math.max(0, Math.min(1, o.move)); const hf = o.seamless ? 1 : 1.15;
    const bd = o.bands == null ? null : Math.max(0, Math.min(1, o.bands)); // (8 Dec 2026, Moving bands: how deep the bands are that travel down the streak; undefined: as before)
    const mw = Math.max(0, Math.min(1, o.mwob || 0)); let mwMax = 0; // (8 Dec 2026, Wobble; how far it moved a slice, for the self-test)
    const mts = o.mts ?? ts; const mwF = Math.min(1, mw / 0.1); // (8 Dec 2026: Wobble's own clock, at its Speed, as ts is the floor's; at 1× and Ripple speed 1× the same)
    const day = 0.3 + 0.7 * Math.max(0, Math.min(1, o.level ?? 1)); // by day the mirror is weak
    // (7 Dec 2026, Glinn: "Many lights cause bad framedrops") twin: the glow of a thing that is a light as well (a neon
    // strip): its light is mirrored, not its glow too. It was mirrored twice, and of 33 such lights only 15 got the second streak
    let L = lights.filter((x) => !x.mask && !x.dv && !x.twin && x.color && (x.strength ?? 1) > 0.04 && x.D > 0.05);
    if (L.length > 48) L = L.sort((a, b) => b.strength * b.D - a.strength * a.D).slice(0, 48);
    const groups = {}; for (const x of L) if (x.neon) groups[x.neon] = (groups[x.neon] || 0) + 1;
    stats.aside = 0;
    const K = o.keep && dir !== 'round' ? o.keep : null; const M = K ? ctx.getTransform() : null; const ids = K ? new Map() : null; // (a pool is one piece: nothing to keep)
    const kSig = K ? [o.A, o.amt, o.size, o.len, o.wid, brk, o.wob, o.bands, o.calm, mv, mw, k].join() : '';
    if (K) K.pass = (K.pass || 0) + 1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    let n = 0;
    for (let li = 0; li < L.length; li++) {
      const x = L[li]; const pr = core ? profileCore() : film ? profileFilm(x.color) : profile(x.color);
      const sq = Math.max(0.6, Math.min(3.5, x.D / k)); // how big the light is, in squares
      const down = Math.min(9, 1.6 + 1.35 * sq) * size * k * len; const up = dir === 'both' ? down : down * 0.38;
      const ph = x.s % 31;
      const a0 = o.A * Math.max(0, Math.min(1.4, o.amt ?? 1)) * Math.min(1, x.strength ?? 1) * day * (x.neon ? groups[x.neon] ** -0.35 : 1) * 1.4;
      if (a0 < 0.01) continue;
      const w = (film ? 5 : 3) * k * Math.min(1.6, 0.75 + 0.18 * sq) * wid; const dy = (brk > 0 ? 0.045 : K && film ? 0.26 : 0.13) * k; // (kept: the soft film in half as many slices)
      // a light that stops at walls: its mirror stays inside its lit shape, and fades out over the last half square before
      // the wall above or below it (the clip only keeps the wide soft sides off the far side of a wall beside it)
      const R = x.poly && x.poly.length >= 6 ? reachOf(x) : x.reach || null; // (reach: no lit shape, the first wall above and below, scene-view.js wetReach)
      const fUp = R ? Math.max(1e-6, Math.min(0.5 * k, 0.5 * R.up)) : 1; const fDn = R ? Math.max(1e-6, Math.min(0.5 * k, 0.5 * R.dn)) : 1;
      const y0 = R ? -Math.min(up, R.up) : -up; const y1 = R ? Math.min(down, R.dn) : down;
      // (8 Dec 2026) the slices aside, cut once (asideFor above). A pool (round) is one piece: cut as before.
      // o.cutEach: every slice cut, as before (the self-test compares the two)
      const pad = 0.75 * w + 0.2 * k * (o.wob ?? 1) + 0.23 * k * mw + 0.1 * k; // (the widest a slice goes sideways: half its width, its wobble, Wobble's wave, a bar's shift)
      let kept = null; let bx = 0; let by = 0; let a1 = a0;
      const lay = () => { ctx.globalAlpha = Math.min(1, x.strength ?? 1) * day; ctx.drawImage(kept.el, bx, by, kept.w, kept.h); n += kept.n; };
      if (K) { // (kept at full strength: a flicker and the dusk only fade it)
        bx = x.x - pad; by = x.y + y0 - dy; const bw = 2 * pad; const bh = y1 - y0 + 3 * dy; const nr = (ids.get(x.s) || 0) + 1; ids.set(x.s, nr);
        if ((bx + bw) * M.a + M.e < 0 || bx * M.a + M.e > ctx.canvas.width || (by + bh) * M.d + M.f < 0 || by * M.d + M.f > ctx.canvas.height) continue;
        const f = x.neon ? groups[x.neon] : 1; a1 = a0 / (Math.min(1, x.strength ?? 1) * day);
        kept = keptFor(K, `${x.s}|${nr}`, li, `${kSig}|${x.color}|${Math.round((x.D / k) * 50)}|${Math.round((y0 / k) * 50)}|${Math.round((y1 / k) * 50)}|${f}|${shapeOf(x)}`, Math.min(M.a * (film ? 0.5 : 1), KEPT / Math.max(bw, bh)), bw, bh);
        if (!kept.need) { lay(); continue; }
        kept.g.setTransform(kept.S, 0, 0, kept.S, -bx * kept.S, -by * kept.S);
      }
      const aside = !kept && dir !== 'round' && !o.cutEach && x.poly && x.poly.length >= 6 ? asideFor(ctx, x.x - pad, x.y + y0 - dy, x.x + pad, x.y + y1 + 2 * dy) : null;
      if (aside === false) continue; // (off the picture)
      const g = kept ? kept.g : aside ? aside.g : ctx;
      const clipped = aside || kept ? false : clipPoly(ctx, x.poly);
      if (dir === 'round' && core) { if (clipped) ctx.restore(); continue; } // (a pool has no white middle)
      if (dir === 'round') { // (a pool round the light, a little more below it than above; its size the light's, not the length's)
        const Rr = (0.9 + 0.8 * sq) * (0.85 + 0.15 * len) * size * k; const sg = Rr * 0.55 * (film ? 1.25 : 1); const cy = x.y + 0.7 * Rr; const r = sg * 2.6;
        const [cr, cg, cb] = rgb(x.color); const a = Math.min(1, a0 * (film ? 0.55 : 0.5) * 0.85 * (x.neon ? groups[x.neon] ** -0.3 : 1)); // (pools overlap far more than streaks: each fainter)
        ctx.save();
        if (R) { ctx.beginPath(); ctx.rect(x.x - 2 * r, x.y - R.up, 4 * r, R.up + R.dn); ctx.clip(); }
        const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        for (let i = 0; i <= 8; i++) { const f = i / 8; gr.addColorStop(f, `rgba(${cr},${cg},${cb},${a * Math.exp(-((f * 2.6) ** 2) / 2) * (1 - f ** 8)})`); }
        ctx.translate(x.x, cy); ctx.scale(wid ** 0.5, 1);
        ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
        ctx.restore();
        if (clipped) ctx.restore();
        n += 8;
        continue;
      }
      for (let y = y0; y <= y1; y += dy) {
        const ys = y / k; const s = y > 0 ? down / 2.3 : up / 2.3;
        let along = Math.exp(-(y * y) / (2 * s * s));
        if (core) along *= along; // (the middle thins out sooner than the streak round it)
        if (R) along *= y > 0 ? smooth((R.dn - y) / fDn) : smooth((R.up + y) / fUp);
        if (along < 0.03) continue;
        const Y = (x.y + y) / k; // where on the map, in squares: the ripples stay in place
        let band; let rip;
        // the old wave's slow swell; (8 Dec 2026) with Wobble it is Wobble's, by its clock (from 10 % on wholly): Wobble
        // swells it, in step, and on two clocks at two speeds the two would cancel now and then
        const sw0 = Math.sin(3.0 * Y + 2.1 * ts + ph * 1.7); const swM = mw > 0 ? Math.sin(3.0 * Y + 2.1 * mts + ph * 1.7) : sw0; const sw = sw0 + (swM - sw0) * mwF;
        if (mv == null) {
          band = 0.62 + (0.24 * Math.sin(6.0 * Y + 1.6 * ts + ph * 2.3) + 0.14 * Math.sin(17.2 * Y - 2.7 * ts + ph)) * (1 - 0.7 * (o.calm || 0)) * (bd == null ? 1 : bd); // (7 Dec 2026: calm, a wet floor near a mirror: smoother)
          rip = (0.1 * sw + 0.064 * Math.sin(8.4 * Y - 3.3 * ts + ph)) * k * Math.min(1, Math.abs(ys) / 0.8 + 0.25) * (o.wob ?? 1); // (7 Dec 2026: wob, a wet floor's Ripples shake it more)
        } else { // (the bands as deep as Moving bands says; without it, as before: still water has none, they come in as it moves)
          const b2 = bd == null ? mv : bd;
          band = film || core ? 1 : 0.62 + 0.38 * (1 - b2) + b2 * (0.24 * Math.sin(6.0 * Y + 1.6 * ts + ph * 2.3) + 0.14 * Math.sin(17.2 * Y - 2.7 * ts + ph));
          rip = (0.1 * sw + 0.064 * Math.sin(8.4 * Y - 3.3 * ts + ph)) * k * Math.min(1, Math.abs(ys) / 0.8 + 0.25) * (o.wob ?? 1) * mv * (film ? 0.4 : 1);
        }
        if (mw > 0) { const d = 0.22 * swM * mw * k * Math.min(1, Math.abs(ys) / 0.8 + 0.25); rip += d; if (Math.abs(d) > mwMax) mwMax = Math.abs(d); } // (Wobble: near the light a quarter, as the old wave)
        let sh = 0; let gap = 1;
        if (brk > 0) { // separate bars, each with its own shift and brightness (a wobble that runs on reads as lightning)
          const by = Y * 9 + 0.4 * ts + ph * 3.1; const bi = Math.floor(by); const bf = by - bi;
          const bsh = hash(bi, ph, 11) - 0.5; const bbr = hash(bi, ph, 23);
          sh = (0.75 * bsh + 0.12 * Math.sin(Y * 5 - ts * 0.45 + ph)) * 1.25 * brk * (w / (film ? 5 : 3)) * Math.min(1, Math.abs(ys) / 0.6 + 0.15) * (film ? 0.4 : 1);
          const bar = smooth(bf / 0.22) * smooth((1 - bf) / (0.45 - 0.3 * bbr));
          const g0 = (1 - brk) + brk * bar * (bbr >= 0.3 ? 0.7 + 1.5 * bbr : 0);
          gap = film ? 1 + brk * 0.5 * (0.75 + 0.5 * g0 - 1) : g0;
          band = band + (1 - band) * brk * 0.6;
        }
        g.globalAlpha = Math.min(1, a1 * along * band * gap);
        if (core) g.drawImage(pr, 0, 1, 96, 2, x.x + rip + sh - w / 2, x.y + y - dy * 0.5, w, dy * hf);
        else g.drawImage(pr, x.x + rip + sh - w / 2, x.y + y - dy * 0.5, w, dy * hf);
        if (kept) kept.n++; else n++;
      }
      if (kept) {
        const P = x.poly;
        if (P && P.length >= 6) { g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 1; g.fillStyle = '#000'; g.beginPath(); g.moveTo(P[0], P[1]); for (let i = 2; i < P.length; i += 2) g.lineTo(P[i], P[i + 1]); g.closePath(); g.fill(); }
        lay(); continue;
      }
      if (aside) asideDone(ctx, aside, x.poly);
      if (clipped) ctx.restore();
    }
    if (K) for (const [id, e] of K.m) if (e.seen !== K.pass) K.m.delete(id); // (a light that is gone or off the picture)
    // puddles: the mirror is clearer where the street is wetter
    if (n) {
      const m = ctx.getTransform();
      const pat = ctx.createPattern(puddles(), 'repeat');
      const span = 12 * k; // one tile: 12 squares
      pat.setTransform(new DOMMatrix([span / 128, 0, 0, span / 128, 0, 0]));
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = pat;
      const inv = m.inverse(); const cw = ctx.canvas.width; const ch = ctx.canvas.height;
      const cs = [[0, 0], [cw, 0], [0, ch], [cw, ch]].map(([px, py]) => [inv.a * px + inv.c * py + inv.e, inv.b * px + inv.d * py + inv.f]);
      const X0 = Math.min(...cs.map((p) => p[0])); const Y0 = Math.min(...cs.map((p) => p[1])); const X1 = Math.max(...cs.map((p) => p[0])); const Y1 = Math.max(...cs.map((p) => p[1]));
      ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
    }
    // (7 Dec 2026) pool: a wet floor that mirrors strongly (0 … 1) also shows each light as a soft pool of its colour
    // round the streak, as a still sheet of water does (inside the light's lit shape, as the streaks)
    if (o.pool > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      for (const x of L) {
        const sq = Math.max(0.6, Math.min(3.5, x.D / k)); const r = Math.min(9, 1.2 + 1.1 * sq) * size * k;
        const a = Math.min(1, o.pool * 0.6 * Math.min(1, x.strength ?? 1) * day * (x.neon ? groups[x.neon] ** -0.5 : 1)); if (a < 0.01) continue;
        const [cr, cg, cb] = rgb(x.color); const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        gr.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`); gr.addColorStop(0.45, `rgba(${cr},${cg},${cb},${a * 0.4})`); gr.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        const clipped = clipPoly(ctx, x.poly);
        ctx.save(); ctx.translate(x.x, x.y + r * 0.25); ctx.scale(0.8, 1); // (a little longer than wide, as the streak)
        ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        if (clipped) ctx.restore();
      }
    }
    ctx.restore();
    stats.wet = L.length; stats.streaks = n; stats.wob = mwMax / k;
    return n;
  }
  // (8 Dec 2026, Glinn: "Turn Neon-Rain into 'Neon-Fog'", "a mixture between soft haze with streaks, and lensflare")
  // Neon fog, a weather layer: the lights in thick air. Nothing of it is the wet floor's, which mirrors the lights by
  // itself. ctx in map units; o: { A (the layer's opacity), amt (its Amount), size, haze, streak, flare (0 … 1 each),
  // level (how dark the map is), k (one square) }
  //   haze: each light's colour in the air round it, a little more below it; streak: a faint smear below it (no bands,
  //   nothing moves); flare: a lamp gets a line across, a short ray up and down, a white middle and a faint ring, a sign
  //   one soft line across its middle. All inside the light's lit shape: it stops at walls as the light does
  function fog(ctx, lights, o) {
    const c01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
    const k = o.k || 1; const size = Math.max(0.3, Math.min(3, o.size ?? 1));
    const hz = c01(o.haze ?? 1); const sk = c01(o.streak ?? 0.6); const fl = c01(o.flare ?? 0.8);
    const A = c01(o.A ?? 1) * Math.max(0, Math.min(2, o.amt ?? 1)) * (0.3 + 0.7 * c01(o.level ?? 1)); // (by day it is weak, as the mirror)
    stats.fog = 0; stats.flares = 0; stats.fogCuts = 0;
    let L = lights.filter((x) => !x.mask && !x.dv && !x.twin && x.color && (x.strength ?? 1) > 0.04 && x.D > 0.05);
    if (!L.length || A < 0.01) return 0;
    if (L.length > 48) L = L.sort((a, b) => b.strength * b.D - a.strength * a.D).slice(0, 48);
    // a sign's lights are many, spread along its tubes: together they weigh about as one lamp, and the sign gets one flare
    const groups = {};
    for (const x of L) if (x.neon) { const g = groups[x.neon] || (groups[x.neon] = { n: 0, x: 0, y: 0, x0: Infinity, x1: -Infinity, s: 0, D: 0, color: x.color, L: [] }); g.n++; g.x += x.x; g.y += x.y; g.x0 = Math.min(g.x0, x.x); g.x1 = Math.max(g.x1, x.x); g.s = Math.max(g.s, Math.min(1, x.strength ?? 1)); g.D = Math.max(g.D, x.D); g.L.push(x); }
    const blob = (x, y, r, sx, sy, stops) => { // (a soft round patch, stretched)
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r); for (const [at, col, a] of stops) gr.addColorStop(at, rgba(col, Math.max(0, Math.min(1, a))));
      ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy); ctx.fillStyle = gr; ctx.fillRect(-r, -r, 2 * r, 2 * r); ctx.restore();
    };
    const line = (x, y, half, hh, stops, up) => { // (a thin line across, or up and down: bright in its middle, nothing at its ends)
      const gr = up ? ctx.createLinearGradient(0, y - half, 0, y + half) : ctx.createLinearGradient(x - half, 0, x + half, 0);
      for (const [at, col, a] of stops) gr.addColorStop(at, rgba(col, Math.max(0, Math.min(1, a))));
      ctx.fillStyle = gr; if (up) ctx.fillRect(x - hh / 2, y - half, hh, 2 * half); else ctx.fillRect(x - half, y - hh / 2, 2 * half, hh);
    };
    let n = 0;
    ctx.save();
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 1; // (overlapping lights keep their colour: they do not add up to white)
    for (const x of L) {
      const s = Math.min(1, x.strength ?? 1) * A; const gw = x.neon ? groups[x.neon].n ** -0.6 : 1;
      // lit: a light that stops at walls. Its lit shape ends at the light's reach (D), and what is drawn is cut to that shape:
      // the haze, the streak and the flare's line then end inside the reach, or they would be cut off hard along its rim
      const lit = !!(x.poly && x.poly.length >= 6);
      // (8 Dec 2026, measured: the fog cost a tenth of the pictures a second) cut to the lit shape only where a wall is
      // nearer than what is drawn: a cut makes every piece slow, and in the open the lit shape is the light's whole reach
      const ff = Math.max(0.5, Math.min(1.6, x.D / k / 2.6)) * size; // (a lamp's flare: its size)
      const far = Math.max(x.D * 0.98, fl > 0.01 && !x.neon ? 1.65 * k * ff : 0);
      const clipped = lit && !discIn(x.poly, x.x, x.y, far) ? clipPoly(ctx, x.poly) : false;
      if (clipped) stats.fogCuts++;
      if (hz > 0.01) { const r = lit ? x.D * 0.98 : Math.min(14 * k, x.D * 1.55 * size); const w = s * hz * (x.neon ? 1.2 * gw : 1); blob(x.x, x.y + (lit ? 0 : r * 0.12), r, 1, lit ? 1 : 1.22, lit ? [[0, x.color, 0.42 * w], [0.4, x.color, 0.2 * w], [1, x.color, 0]] : [[0, x.color, 0.34 * w], [0.35, x.color, 0.15 * w], [1, x.color, 0]]); n++; } // (lit: it has less room, so a little fuller)
      // (a sign's lights stand side by side: their streaks broad and faint, so they read as one curtain and not as a comb)
      if (sk > 0.01) { const r = lit ? x.D * 0.35 : Math.min(10 * k, x.D * size); const w = s * sk * (x.neon ? gw : 1); blob(x.x, x.y + r * 1.05, r, x.neon ? 0.6 : 0.26, 1.75, [[0, x.color, 0.3 * w], [1, x.color, 0]]); n++; }
      if (fl > 0.01 && !x.neon) { // a lamp's flare
        const f = ff; const a = s * fl; const W = '#ffffff';
        const half = lit ? Math.min(3.75 * k * f, x.D * 0.98) : 3.75 * k * f;
        for (const [hh, al] of [[0.225, 0.1], [0.08, 0.3], [0.03, 0.85]]) line(x.x, x.y, half, hh * k * Math.sqrt(f), [[0, x.color, 0], [0.42, x.color, al * 0.55 * a], [0.5, W, al * a], [0.58, x.color, al * 0.55 * a], [1, x.color, 0]]);
        line(x.x, x.y, 0.75 * k * f, 0.035 * k, [[0, W, 0], [0.5, W, 0.6 * a], [1, W, 0]], true);
        blob(x.x, x.y, 0.325 * k * f, 1, 1, [[0, W, 0.85 * a], [0.4, x.color, 0.35 * a], [1, x.color, 0]]);
        ctx.strokeStyle = rgba(x.color, 0.06 * a); ctx.lineWidth = 0.1 * k; ctx.beginPath(); ctx.arc(x.x, x.y, 1.55 * k * f, 0, TAU); ctx.stroke();
        n += 6; stats.flares++;
      }
      if (clipped) ctx.restore();
    }
    if (fl > 0.01) for (const g of Object.values(groups)) { // a sign's flare: the line alone, in its colour, inside what the light nearest its middle reaches
      const mx = g.x / g.n; const my = g.y / g.n; const a = g.s * A * fl; let near = g.L[0]; for (const x of g.L) if (Math.hypot(x.x - mx, x.y - my) < Math.hypot(near.x - mx, near.y - my)) near = x;
      const half = Math.min(12 * k, ((g.x1 - g.x0) / 2 + 2.2 * k) * size);
      const clipped = clipPoly(ctx, near.poly);
      for (const [hh, al] of [[0.25, 0.07], [0.075, 0.16]]) line(mx, my, half, hh * k, [[0, g.color, 0], [0.3, g.color, al * 0.55 * a], [0.5, g.color, al * a], [0.7, g.color, al * 0.55 * a], [1, g.color, 0]]);
      if (clipped) ctx.restore();
      n += 2; stats.flares++;
    }
    ctx.restore();
    stats.fog = n;
    return n;
  }
  // the rain near a light takes on its colour (ctx: the weather layer, in map units, after the weather is drawn)
  function tint(ctx, lights, A = 1) {
    const L = lights.filter((x) => !x.mask && !x.dv && x.color && (x.strength ?? 1) > 0.05 && x.D > 0.05);
    if (!L.length) return 0;
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    for (const x of L) {
      const R = x.D * (x.neon ? 0.9 : 1.1);
      const g = ctx.createRadialGradient(x.x, x.y, 0, x.x, x.y, R);
      const a = Math.min(1, (x.strength ?? 1) * A) * (x.neon ? 0.85 : 1);
      g.addColorStop(0, rgba(x.color, a)); g.addColorStop(0.5, rgba(x.color, a * 0.85)); g.addColorStop(1, rgba(x.color, 0));
      ctx.fillStyle = g;
      const clipped = clipPoly(ctx, x.poly); // (not the drops behind a wall the light does not reach)
      ctx.fillRect(x.x - R, x.y - R, 2 * R, 2 * R);
      if (clipped) ctx.restore();
    }
    ctx.restore();
    return L.length;
  }
  return { sign, forget, lights, levels, wet, fog, tint, stats, COLOR, _discIn: discIn, _hash: hash, _parts: (fx, k = 1) => tubesOf(fx, k).parts.map((p) => [p.tubes.length, p.w]) /* (for the self-test: the tubes and the thickness of each part) */ };
})();
if (typeof module === 'object') module.exports = Neon;
