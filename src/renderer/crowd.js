// Crowd (6 Dec 2026, Glinn): dark silhouettes of people seen from straight above, as anime shows a crowd of nobodies.
// A painted area (Elements → Life, next to Critters) with two looks:
//   Walking: each one fades in, walks a couple of squares and fades out, then comes again somewhere else. They move in
//            steps (Frames a second; at 30, by itself, smoothly), black, with a long cast shadow (Shadow, 40 % by itself).
//   Ink:     still frames in rough brush ink. Small groups walking together (1 to 3, the same way) or people alone,
//            frozen mid-step, fade in, fade out and fade in a Hop further on (1 m by itself; Fade 2.5 s), to the end
//            of what is painted, then start somewhere else. Their shadows are a pale wash.
// They walk the way it was painted (One way), there and back (Both ways) or anywhere (Every way: each group its own
// way). Size of the people: a person is 1.15 squares tall at a size of 1 (5 ft 9 on a 5 ft grid). Strength: how dark.
// Where a token stands they fade.
// 6 Dec 2026 (Glinn): his settings are 1× now. Size of the people, Strength, Amount and Speed are multiplied by the
// look's base (FXDATA.CROWD.base: 1.2× the size, twice as many; Walking 60 % as dark at 0.65× the speed, Ink at 1.3×).
// Crowds painted before are rewritten once when their map opens (mapstate.js crowdUpgrade) and look as they did.
// 6 Dec 2026 (Glinn): Walking people differ at a glance from above: coats that flare, packs, bags and cases that stick
// out, more heights and builds, and umbrellas (a few always, about a third when it rains on the map).
// Drawn in squares (fx.js scales the canvas); everything is a function of the time, a seed and the painting.
'use strict';

const Crowd = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sm = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  // an integer hash in [0, 1): no sine of a big number (the cycle counts run into the tens of millions)
  function rnd(a, b = 0, c = 0) {
    let x = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
    x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15;
    return (x >>> 0) / 4294967296;
  }
  function seedOf(id) { let s = 7; for (const ch of String(id || 'crowd')) s = (Math.imul(s, 31) + ch.charCodeAt(0)) | 0; return s; }
  const M_PER_SQ = 1.524; // one square is 5 ft (as the people are drawn at Size 1; another grid scales them, MPS)
  // where a shadow falls: squares on the ground per square of height. (8 Dec 2026, Glinn: one light for all, from the
  // top left of the map, as the security pieces' and the cars' shadows: security.js SHADE)
  const LIGHT = [0.75, 1.25];
  const INK = [18, 15, 20]; const WASH = [8, 8, 15];

  // ---------- a person: capsules in (forward, side, height), squares; sw: the stride (-1 … 1); gest: a hand out ----------
  // (6 Dec 2026, Glinn: "improve shape to have some more variables") V: what differs from one walker to the next (traits):
  // the shoulders' width, how heavy, the stride, the head's size; a long coat, a hat with a brim or a hood; a backpack
  // or a bag at the side. Without V it is the plain figure (the Ink crowd's).
  // (6 Dec 2026, Glinn: "I don't think I see coats hats and packs") From straight above a pack hid behind the shoulders
  // and a coat only widened legs that are under the body anyway. Now what they carry sticks out past the outline (a pack
  // well behind the shoulders, a bag at the hip, a case at the hand), a coat flares out behind and swings with the step,
  // they differ more in height and build (now and then a child), and some carry an umbrella: a big round canopy with
  // panels and a tip, the one thing that reads at once from above (1 in 16; when it rains on the map 1 in 3: wet).
  // Shares: coat 30 %, backpack 18 %, bag at the hip 14 %, case 10 %, child 6 %; an umbrella's cloth in colour 18 %.
  const PLAIN = { wide: 1, heavy: 1, stride: 1, head: 1, tall: 1 };
  function traits(r, wet = 0) {
    const top = r(0); const carry = r(5); const kid = r(9) < 0.06;
    const umb = r(10) < 1 / 16 + (1 / 3 - 1 / 16) * clamp(wet, 0, 1);
    return { wide: kid ? 0.86 : 0.78 + 0.5 * r(1), heavy: kid ? 0.85 : 0.85 + 0.55 * r(2) * r(2), stride: 0.8 + 0.45 * r(3), head: kid ? 1.15 : 0.92 + 0.18 * r(4),
      tall: kid ? 0.6 + 0.1 * r(8) : 0.78 + 0.44 * r(8), // (heights 0.78 … 1.22, was 0.84 … 1.14; a child about two thirds)
      coat: !kid && r(6) < 0.3, hat: !umb && top < 0.14, hood: !umb && top >= 0.14 && top < 0.3,
      pack: carry < 0.18, bag: carry > 0.76 ? (r(7) < 0.5 ? 1 : -1) : 0, cased: !kid && carry > 0.9,
      umb: umb ? { R: 0.4 + 0.07 * r(11), rot: r(12) * TAU, hand: r(7) < 0.5 ? -1 : 1, col: r(13) < 0.18 ? 1 + Math.floor(r(14) * (UMB.length - 1)) : 0 } : null };
  }
  // the umbrellas' cloth: mostly as dark as the people, now and then a muted colour (oxblood, slate blue, olive, plum)
  const UMB = [[22, 22, 26], [74, 26, 28], [30, 46, 66], [58, 56, 30], [56, 32, 54]];
  // a coat's right half from the shoulder round the hem to its vent (forward: behind the body a share of how far back the
  // hem reaches; side: a share of the shoulders; height)
  const COAT = [[0.04, 1, 0.85], [-0.08, 1.12, 0.6], [-0.5, 1.3, 0.35], [-0.85, 1.24, 0.3], [-1, 0.72, 0.3], [-1.03, 0.3, 0.3]];
  // top: the legs, the upper body, arms and head (under an umbrella only the coat's hem and what they carry show).
  // What they carry is marked 'g' (drawn once more, a shade lighter, so it reads as a thing and not as more body).
  function body(sw, gest, V = PLAIN, top = true) {
    const st = 0.24 * sw * V.stride; const s = 0.175 * V.wide; const b = 0.115 * V.heavy; const w = 0.085 * V.wide * (0.6 + 0.4 * V.heavy);
    const arm = gest ? [[0.02, s, 0.9], [0.3, 0.16, 0.78], 0.05] : [[0.02, s, 0.9], [-0.13 * sw, s + 0.01, 0.52], 0.05];
    const P = top ? [[[0, 0.08, 0.55], [st, 0.08, 0.04], 0.065, 'l'], [[0, -0.08, 0.55], [-st, -0.08, 0.04], 0.065, 'l']] : []; // legs
    if (V.coat) { // a long coat: its hem flares out behind the walker and swings with the step, a vent in its back (a shape, not a capsule)
      const e = w + b; const sx = 0.07 * sw; const bk = b + 0.24 + 0.06 * Math.abs(sw); // (bk: how far back the hem reaches)
      const C = COAT.map(([f, sd, h]) => [f < 0 ? f * bk : f, sd * e, h]);
      P.push([...C, [-bk * 0.78, 0, 0.32], ...C.slice().reverse().map(([f, sd, h]) => [f, -sd, h])].map(([f, sd, h]) => [f, sd + sx * 2 * clamp(-f / bk, 0, 1), h]));
    }
    if (top) P.push([[0, w, 0.58], [0.02, w + 0.015, 0.9], b], [[0, -w, 0.58], [0.02, -w - 0.015, 0.9], b], // the body, two halves
      arm, [[0.02, -s, 0.9], [0.13 * sw, -s - 0.01, 0.52], 0.05]); // arms
    if (V.pack && top) P.push([[-b - 0.1, -0.105 * V.wide, 0.75], [-b - 0.1, 0.105 * V.wide, 0.75], 0.115, 'g']); // a backpack, well behind the shoulders
    if (V.cased) { const hf = -0.13 * sw * V.bag; P.push([[hf - 0.14, V.bag * (s + 0.08), 0.45], [hf + 0.12, V.bag * (s + 0.08), 0.45], 0.07, 'g']); } // a case in the hand, swinging with the arm
    else if (V.bag) { const sf = -0.05 * sw * V.bag; P.push([[sf - 0.09, V.bag * (s + 0.1), 0.5], [sf + 0.07, V.bag * (s + 0.1), 0.48], 0.095, 'g']); } // a bag at the hip, out at the side
    if (top) {
      if (V.hood) P.push([[-0.03, 0, 0.94], [0.02, 0, 1.06], 0.118 * V.head]); // a hood, back from the head
      if (V.hat) P.push([[0.035, 0, 1.12], [0.035, 0, 1.12], 0.17]); // a brim
      P.push([[0.02, 0, 0.92], [0.03, 0, 0.98], 0.06]); // neck
      P.push([[0.035, 0, 1.05], [0.035, 0, 1.05], 0.1 * V.head]); // head (the last)
    }
    return P;
  }
  // a capsule as a closed shape (all of a person in one path: filled once, nothing overlaps darker)
  function capsule(g, ax, ay, bx, by, r) {
    const a = Math.atan2(by - ay, bx - ax);
    g.moveTo(ax + Math.cos(a + Math.PI / 2) * r, ay + Math.sin(a + Math.PI / 2) * r);
    g.arc(ax, ay, r, a + Math.PI / 2, a + Math.PI * 1.5);
    g.arc(bx, by, r, a - Math.PI / 2, a + Math.PI / 2);
    g.closePath();
  }
  // a person's outline into the path: on the ground below it (sh 0) or its shadow (sh 1). part: 'head' only the head
  // (Ink), 'coat' only the coat, 'gear' only what they carry, 'body' all but the coat; none: all of it
  function person(g, P, sh, part) {
    const dx = Math.cos(P.ang); const dy = Math.sin(P.ang); const k = P.k;
    const at = (q) => [P.x + (dx * q[0] - dy * q[1]) * k + (sh ? LIGHT[0] * q[2] * k : 0), P.y + (dy * q[0] + dx * q[1]) * k + (sh ? LIGHT[1] * q[2] * k : 0)];
    const U = P.V && P.V.umb;
    const top = !!sh || !U; // (its shadow is the whole person, under the umbrella too)
    const parts = P.parts && P.top === top ? P.parts : body(P.sw, P.gest, P.V, top);
    if (P.V) { P.parts = parts; P.top = top; } // (worked out once a frame for a walker, not for each of its fills)
    for (const e of part === 'head' ? parts.slice(-1) : parts) {
      const coat = typeof e[2] !== 'number';
      if ((part === 'coat' && !coat) || (part === 'body' && coat) || (part === 'gear' && e[3] !== 'g')) continue;
      if (part === 'body' && e[3] === 'l' && e[1][0] < 0 && P.V.coat) continue; // (a leg stepping back is under the coat)
      if (coat) { shape(g, e.map(at)); continue; }
      const A = at(e[0]); const B = at(e[1]); capsule(g, A[0], A[1], B[0], B[1], e[2] * k * (part === 'head' ? 1.05 : 1));
    }
    if (U && sh) shape(g, canopy(P, U, 1).pts); // the umbrella's shadow, from high up
  }
  // a closed shape turning the way the capsules do (one path filled once: the same turn adds up, nothing cuts a hole)
  function shape(g, pts) {
    let A = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i]; const b = pts[(i + 1) % pts.length]; A += a[0] * b[1] - b[0] * a[1]; }
    const n = pts.length; const at = A >= 0 ? (i) => pts[i] : (i) => pts[n - 1 - i];
    g.moveTo(at(0)[0], at(0)[1]); for (let i = 1; i < n; i++) g.lineTo(at(i)[0], at(i)[1]); g.closePath();
  }
  // ---------- an umbrella, seen from above: 8 panels between ribs, the edge dipping between the rib tips, a tip ----------
  // Held up over the head a little ahead and to the side of the hand that holds it; it sways with the step (the walker's
  // weight goes from foot to foot). Its middle, its turn, its corners (sh 1: on the ground below it, cast from 1.35 high).
  const RIBS = 8; const DIP = 0.84;
  function canopy(P, U, sh, outline = true) {
    const dx = Math.cos(P.ang); const dy = Math.sin(P.ang); const k = P.k;
    const f = 0.1; const s = 0.07 * U.hand + 0.035 * P.sw; const h = 1.35 + 0.03 * Math.abs(P.sw);
    const cx = P.x + (dx * f - dy * s) * k + (sh ? LIGHT[0] * h * k : 0); const cy = P.y + (dy * f + dx * s) * k + (sh ? LIGHT[1] * h * k : 0);
    const R = U.R * k; const rot = P.ang + U.rot + 0.08 * P.sw; const pts = [];
    if (outline) for (let i = 0; i < RIBS * 2; i++) { const a = rot + (i * Math.PI) / RIBS; const r = i % 2 ? R * DIP : R; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } // (the cloth dips between the ribs)
    return { cx, cy, R, rot, pts };
  }
  // one umbrella of radius 1 at 0, 0 (drawn moved, turned and scaled: a few hundred of them a frame stay cheap)
  let UNIT = null;
  function unit() {
    if (UNIT) return UNIT;
    const cloth = new Path2D(); const ribs = new Path2D();
    for (let i = 0; i < RIBS * 2; i++) { const a = (i * Math.PI) / RIBS; const r = i % 2 ? DIP : 1; if (i) cloth.lineTo(Math.cos(a) * r, Math.sin(a) * r); else cloth.moveTo(r, 0); }
    cloth.closePath();
    for (let i = 0; i < RIBS; i++) { const a = (i * TAU) / RIBS; ribs.moveTo(0, 0); ribs.lineTo(Math.cos(a), Math.sin(a)); }
    ribs.moveTo(0.055, 0); ribs.arc(0, 0, 0.055, 0, TAU); // the tip
    return (UNIT = { cloth, ribs });
  }
  // the cloth: every panel one flat tone, lighter the more it faces the light (a dome), every other one a shade apart;
  // kept per colour and turn (in 48 steps) and per canvas
  const SUN = Math.atan2(-LIGHT[1], -LIGHT[0]); // (where the light comes from)
  const TURNS = 48; const cloths = new WeakMap();
  function clothOf(g, col, rot) {
    const q = ((Math.round(((rot - SUN) / TAU) * TURNS) % TURNS) + TURNS) % TURNS;
    let M = cloths.get(g); if (!M) cloths.set(g, (M = new Map()));
    const key = col * TURNS + q; let gr = M.get(key); if (gr) return gr;
    const C = UMB[col]; gr = g.createConicGradient(0, 0, 0);
    for (let i = 0; i < RIBS; i++) {
      const lit = Math.cos((q / TURNS) * TAU + ((i + 0.5) * TAU) / RIBS); const l = 0.5 + 0.5 * lit;
      const v = 40 * l * l + (i % 2 ? 6 : 0) - (lit < 0 ? 8 * -lit : 0);
      const c = `rgb(${Math.round(clamp(C[0] + v, 0, 255))},${Math.round(clamp(C[1] + v, 0, 255))},${Math.round(clamp(C[2] + v * 0.95, 0, 255))})`;
      gr.addColorStop(i / RIBS, c); gr.addColorStop((i + 1) / RIBS - 0.0005, c);
    }
    M.set(key, gr); return gr;
  }
  function umbrella(g, P, U, alpha, m, quality = 'high') {
    const C = canopy(P, U, 0, false); const Q = unit();
    g.setTransform(m); g.translate(C.cx, C.cy); g.rotate(C.rot); g.scale(C.R, C.R);
    g.globalAlpha = alpha;
    if (quality === 'low') {
      const c = UMB[U.col];
      g.fillStyle = 'rgb(' + (c[0] + 14) + ',' + (c[1] + 14) + ',' + (c[2] + 13) + ')';
      g.fill(Q.cloth);
      return;
    }
    g.fillStyle = clothOf(g, U.col, C.rot); g.fill(Q.cloth);
    // the ribs and the tip: pale thin lines from the middle to every rib's end, the tip a small ring where they meet
    g.lineWidth = (0.016 * P.k) / C.R; g.strokeStyle = 'rgba(165,160,150,0.55)'; g.stroke(Q.ribs);
  }

  // ---------- the ways through the painting: brush lines (with their direction), a Box or a Round's middle line, dots ----------
  const wayCache = new WeakMap();
  function waysOf(fx) {
    const sig = `${FX.strokeSig(fx)}|${fx.strokes.length}`;
    const e = wayCache.get(fx.strokes); if (e && e.sig === sig) return e.W;
    const W = [];
    const add = (p, r) => {
      const cum = [0];
      for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
      const L = cum[cum.length - 1]; W.push({ p, cum, L, r: Math.max(0.15, r), w: (L + 2 * r) * 2 * r });
    };
    for (const st of fx.strokes || []) {
      if (st.cut || st.nm) continue;
      if (st.poly) { if (st.line && st.lr > 0) add(st.line.slice(), st.lr); continue; }
      if (!st.pts || st.pts.length < 2) continue;
      add(st.pts.length >= 4 ? st.pts : [st.pts[0], st.pts[1], st.pts[0], st.pts[1]], st.r);
    }
    let tot = 0; for (const w of W) { tot += w.w; w.upto = tot; }
    const out = { list: W, area: tot / 1, pick: (u) => { const x = u * tot; return W.find((w) => w.upto >= x) || W[W.length - 1]; } };
    wayCache.set(fx.strokes, { sig, W: out });
    return out;
  }
  function wayAt(l, d) {
    d = clamp(d, 0, l.L); let i = 1; while (i < l.cum.length - 1 && l.cum[i] < d) i++;
    const a = l.cum[i - 1]; const k = l.cum[i] > a ? (d - a) / (l.cum[i] - a) : 0; const p = l.p;
    const x0 = p[(i - 1) * 2]; const y0 = p[(i - 1) * 2 + 1]; const x1 = p[i * 2]; const y1 = p[i * 2 + 1];
    return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, ang: x1 === x0 && y1 === y0 ? 0 : Math.atan2(y1 - y0, x1 - x0) };
  }
  // A painted stroke is a line of mouse points, each a small kink. Smoothed: points every 0.25 squares, then a soft
  // average over R squares; the ends stay (Traffic's roads since 8 Dec 2026).
  const SMOOTH_H = 0.25;
  const smoothed = new WeakMap(); // a way of waysOf -> { R, way }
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
  // (23 Dec 2026, Glinn: "the people are twitching") Walking took its heading from the piece of the line it was on, and its
  // place square to that: at each kink a walker snapped round by up to 33° and jumped up to half a square aside. Now they
  // walk along the smoothed line, square to it over ±0.4 squares. It cuts a corner a little: what it lies off the painted
  // line comes off the width, so nobody leaves the paint
  const strolls = new WeakMap(); // a way of waysOf -> the way they walk
  function stroll(l) {
    let w = strolls.get(l);
    if (!w) {
      w = smooth(l, clamp(l.r, 1, 2)); let d = 0;
      if (w !== l) for (let i = 0; i < w.p.length; i += 2) d = Math.max(d, off(l, w.p[i], w.p[i + 1]));
      w = { ...w, r: Math.max(0.15, l.r - d) }; strolls.set(l, w);
    }
    return w;
  }
  function strollAt(l, d) {
    const q = wayAt(l, d); const a = wayAt(l, d - 0.4); const b = wayAt(l, d + 0.4);
    return { x: q.x, y: q.y, ang: a.x === b.x && a.y === b.y ? q.ang : Math.atan2(b.y - a.y, b.x - a.x) };
  }
  // how far a point lies from a way's line (for walkers that go every way: they keep to the paint)
  function off(l, x, y) {
    const p = l.p; let d = Infinity;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2]; const ay = p[i - 1]; const bx = p[i]; const by = p[i + 1]; const L = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = L ? clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L, 0, 1) : 0;
      d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
    }
    return d;
  }

  // ---------- tokens: the crowd makes room ----------
  // WET: how much it rains on the map (0 … 1), from the map's weather (scene-view.js drawCrit hands it in): more umbrellas
  // MPS: metres in one square of this map (8 Dec 2026, Glinn: "Rules + Grid = Scale"; the people their real size)
  // (8 Dec 2026, Glinn: the wet floor's mirror lay over the people) LAST: the people each crowd drew last, with how
  // strongly, for scene-view.js to cut them from the mirror (cutPeople)
  const LAST = new Map();
  let TOKS = []; let WET = 0; let MPS = M_PER_SQ; const stats = { people: 0, groups: 0, faded: 0, umbrellas: 0, sprites: 0, walk: [], shows: [] };
  let quality = 'high';
  function scene(o) { quality = o?.quality || 'high'; TOKS = (o && o.tokens) || []; WET = clamp(Number(o && o.rain) || 0, 0, 1); MPS = clamp(Number(o && o.mps) || M_PER_SQ, 0.3, 20); stats.people = 0; stats.groups = 0; stats.faded = 0; stats.umbrellas = 0; }
  function room(x, y) { let a = 1; for (const t of TOKS) { const d = Math.hypot(x - t.x, y - t.y); if (d < t.r + 0.7) a = Math.min(a, sm(t.r * 0.85, t.r + 0.7, d)); } return a; }

  // what the settings come to (the look's 1× in them; I, dens, speed: the factors on Strength, Amount and Speed)
  const settings = (fx) => {
    const B = FXDATA.crowdBase(fx); const C = FXDATA.CROWD; const u = String(fx.id || '').startsWith('th-') ? 1 : M_PER_SQ / MPS; // (a tile: as at 5 ft)
    return {
      way: fx.way === 'both' || fx.way === 'every' ? fx.way : 'one', u,
      size: clamp(Number(fx.critter) || 1, 0.3, 2.5) * B.size * u,
      I: B.I, dens: B.dens, speed: B.speed,
      shade: clamp(fx.shade ?? C.shade, 0, 1),
      fps: Math.round(clamp(fx.fps ?? C.fps, 2, 30)),
      hop: (clamp(fx.hop ?? C.hop, 1, 10) / M_PER_SQ) * u,
      fade: clamp(fx.fade ?? C.fade, 0.4, 4),
    };
  };
  function howMany(fx, S, W, per, lo, hi) { return Math.min(hi, FX.count(S.dens * Math.max(lo, Math.round(W.area * per)), fx)); }

  // ---------- Walking ----------
  function walking(ctx, fx, t, o) {
    const W = waysOf(fx); if (!W.list.length) return 0;
    const S = settings(fx); const seed = seedOf(fx.id); const I = o.I * S.I; const dark = clamp(0.96 * I, 0, 1);
    const q = S.fps >= 30 ? t : Math.floor(t * S.fps) / S.fps; // (they move in steps; at 30, the most, with every picture: the steps go by the crowd's own clock, so 30 were 20 a second on the TV and looked choppy)
    const n = howMany(fx, S, W, 0.28, 2, 90);
    const list = [];
    for (let i = 0; i < n; i++) {
      const T = 1.8 + 1.4 * rnd(seed, i, 1); // one walk, seconds
      const tt = q + rnd(seed, i, 2) * T; const c = Math.floor(tt / T); const u = (tt - c * T) / T;
      const R = (j) => rnd(seed + i * 7919, c, j);
      const l = stroll(W.pick(R(0))); const sp = 1.3 * S.u * (0.75 + 0.5 * R(3)); let Lp = T * sp;
      let x; let y; let ang;
      if (S.way !== 'every' && l.L > 0.3) {
        Lp = Math.min(Lp, l.L);
        const back = S.way === 'both' && R(2) < 0.5;
        const s0 = R(4) * (l.L - Lp); const s = s0 + (back ? 1 - u : u) * Lp;
        const drift = (R(5) - 0.5) * 0.5; const side = clamp((R(1) - 0.5) * 2 * 0.85 * l.r + (u - 0.5) * drift, -l.r, l.r);
        const p = strollAt(l, s);
        x = p.x - Math.sin(p.ang) * side; y = p.y + Math.cos(p.ang) * side; ang = p.ang + (back ? Math.PI : 0) + Math.atan2(drift, Lp) * (back ? -1 : 1);
      } else { // anywhere in the paint, a short straight walk that stays in it
        const a = R(1) * TAU; Lp = Math.min(Lp, Math.max(0.5, 1.7 * l.r));
        const p = strollAt(l, R(4) * l.L); const room0 = Math.max(0, l.r - Lp / 2); const sd = (R(5) - 0.5) * 2 * room0;
        const cx = p.x - Math.sin(p.ang) * sd; const cy = p.y + Math.cos(p.ang) * sd;
        x = cx + Math.cos(a) * (u - 0.5) * Lp; y = cy + Math.sin(a) * (u - 0.5) * Lp; ang = a;
      }
      const r = room(x, y); if (r < 1) stats.faded++;
      const a = Math.pow(Math.max(0, Math.min(1, u / 0.22, (1 - u) / 0.3)), 1.3) * r;
      if (a <= 0.01) continue;
      const V = traits((j) => R(20 + j), WET);
      list.push({ x, y, ang, sw: Math.sin((u * Lp) / 0.62 * Math.PI), gest: false, k: S.size * V.tall, a, V });
    }
    list.sort((A, B) => A.y - B.y);
    const nu = paint(ctx, list, S.shade, I, dark, quality);
    if (!String(fx.id || '').startsWith('th-')) LAST.set(fx.id, list.map((P) => ({ P, a: P.a * (P.V.umb ? clamp(0.4 + dark, 0, 1) : dark) })));
    stats.people += list.length; stats.umbrellas += nu; stats.walk = list; // (the last drawn, for the self-test)
    return list.length;
  }
  // walkers (sorted top to bottom) onto the map: shadows, then the people, then the umbrellas over every head
  function paint(ctx, list, shade, I, dark, quality = 'high') {
    ctx.globalCompositeOperation = 'source-over';
    const fill = (P, sh, part, style) => { ctx.beginPath(); person(ctx, P, sh, part); ctx.fillStyle = style; ctx.fill(); };
    // The silhouette casts one long shadow on lower settings. Keep the same feet, light and fade.
    if (shade > 0 && quality !== 'high') {
      for (const P of list) {
        const k = P.k, x = P.x + LIGHT[0] * 1.35 * k, y = P.y + LIGHT[1] * 1.35 * k;
        ctx.beginPath();
        capsule(ctx, P.x, P.y, x, y, 0.18 * k);
        if (P.V.umb) {
          const c = canopy(P, P.V.umb, 1, false);
          ctx.moveTo(c.cx + c.R, c.cy);
          ctx.arc(c.cx, c.cy, c.R, 0, TAU);
        }
        ctx.fillStyle = 'rgba(0,0,0,' + (shade * P.a * Math.min(1, I)) + ')';
        ctx.fill();
      }
    } else if (shade > 0) for (const P of list) fill(P, 1, null, `rgba(0,0,0,${(shade * P.a * Math.min(1, I)).toFixed(3)})`);
    const L = Math.hypot(LIGHT[0], LIGHT[1]); let nu = 0;
    for (const P of list) {
      // the edge on the sun's side catches a little light (under an umbrella no edge: it is hidden)
      if (P.V.umb) nu++;
      else if (quality !== 'low') fill(P, 0, null, `rgba(120,118,112,${(0.55 * P.a * P.a * dark).toFixed(3)})`);
      const sh = 0.03 * P.k; const Q = { ...P, x: P.x + (LIGHT[0] / L) * sh, y: P.y + (LIGHT[1] / L) * sh }; const a = (P.a * dark).toFixed(3);
      // (6 Dec 2026) a coat a shade lighter than the one wearing it (its hem reads as cloth behind them), the figure
      // black, and what they carry a shade lighter again on top (a thing, not more body)
      // (under an umbrella only the coat's hem and the bag show: no black at all)
      if (P.V.coat) fill(Q, 0, 'coat', `rgba(44,42,44,${a})`);
      if (!P.V.umb) fill(Q, 0, P.V.coat ? 'body' : null, `rgba(8,8,10,${a})`);
      if (P.V.pack || P.V.bag) fill(Q, 0, 'gear', `rgba(74,71,66,${a})`);
    }
    if (nu) { const m = ctx.getTransform(); for (const P of list) if (P.V.umb) umbrella(ctx, P, P.V.umb, P.a * clamp(0.4 + dark, 0, 1), m, quality); ctx.setTransform(m); ctx.globalAlpha = 1; } // (over every head: they are held up high)
    return nu;
  }

  // ---------- Ink ----------
  // noise tiles (std about 1), laid on the map in squares: fine grain, streaks, slow blotches
  let NZ = null;
  function noise() {
    if (NZ) return NZ;
    const N = 256; let s = 12345; const r = () => { s = (Math.imul(s, 1103515245) + 12345) | 0; return ((s >>> 8) & 0xffff) / 65536; };
    const blur = (a, rx, ry) => { // box blur, wrapping, rx/ry texels
      const o = new Float32Array(N * N);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; let c = 0; for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) { v += a[((y + j + N) % N) * N + ((x + i + N) % N)]; c++; } o[y * N + x] = v / c; }
      return o;
    };
    const norm = (a) => { let m = 0; for (const v of a) m += v; m /= a.length; let d = 0; for (const v of a) d += (v - m) ** 2; d = Math.sqrt(d / a.length) || 1; for (let i = 0; i < a.length; i++) a[i] = (a[i] - m) / d; return a; };
    const white = () => { const a = new Float32Array(N * N); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
    NZ = { N, grain: norm(white()), streak: norm(blur(white(), 0, 4)), low: norm(blur(blur(white(), 3, 3), 3, 3)) };
    return NZ;
  }
  // texel sizes in squares
  const GRAIN = 0.01; const STREAK = 0.016; const LOW = 0.025;
  const sprites = new Map();
  function inkSprite(key, people, res, shade) {
    let e = sprites.get(key); if (e) { e.used = performance.now(); return e; }
    // the box: every person and shadow, with room for the blur
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const P of people) for (const [lx, ly] of [[-0.4, -0.4], [0.4, 0.4], [-0.4 + LIGHT[0] * 1.15, 0.4 + LIGHT[1] * 1.15], [0.4 + LIGHT[0] * 1.15, -0.4 + LIGHT[1] * 1.15]]) { x0 = Math.min(x0, P.x + lx * P.k); y0 = Math.min(y0, P.y + ly * P.k); x1 = Math.max(x1, P.x + lx * P.k); y1 = Math.max(y1, P.y + ly * P.k); }
    x0 -= 0.15; y0 -= 0.15; x1 += 0.15; y1 += 0.15;
    while ((x1 - x0) * (y1 - y0) * res * res > 900000) res *= 0.8;
    const w = Math.max(2, Math.ceil((x1 - x0) * res)); const h = Math.max(2, Math.ceil((y1 - y0) * res));
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    // red: the people, green: their shadows, blue: the heads
    const A = mk(); const g = A.getContext('2d'); g.setTransform(res, 0, 0, res, -x0 * res, -y0 * res); g.globalCompositeOperation = 'lighter';
    for (const [col, sh, part] of [['#ff0000', 0, null], ['#00ff00', 1, null], ['#0000ff', 0, 'head']]) { g.beginPath(); for (const P of people) person(g, P, sh, part); g.fillStyle = col; g.fill(); }
    const blurred = (sq) => { const c = mk(); const b = c.getContext('2d', { willReadFrequently: true }); b.filter = `blur(${Math.max(0.5, sq * res).toFixed(2)}px)`; b.drawImage(A, 0, 0); return b.getImageData(0, 0, w, h).data; };
    const B1 = blurred(0.02); const B2 = blurred(0.045);
    const Z = noise(); const N = Z.N; const out = new ImageData(w, h); const D = out.data;
    const washK = shade / 0.4; const washMax = Math.min(0.85, 0.42 * washK);
    for (let j = 0; j < h; j++) {
      const Y = y0 + (j + 0.5) / res;
      const gy = (((Math.floor(Y / GRAIN) % N) + N) % N) * N; const sy = (((Math.floor(Y / STREAK) % N) + N) % N) * N; const ly = (((Math.floor(Y / LOW) % N) + N) % N) * N;
      for (let i = 0; i < w; i++) {
        const o4 = (j * w + i) * 4;
        const m2 = B2[o4] / 255; const s2 = B2[o4 + 1] / 255;
        if (m2 < 0.02 && s2 < 0.02) continue;
        const X = x0 + (i + 0.5) / res;
        const gr = Z.grain[gy + (((Math.floor(X / GRAIN) % N) + N) % N)]; const st = Z.streak[sy + (((Math.floor(X / STREAK) % N) + N) % N)]; const lo = Z.low[ly + (((Math.floor(X / LOW) % N) + N) % N)];
        const mb = B1[o4] / 255; const hb = B1[o4 + 2] / 255; const h2 = B2[o4 + 2] / 255; const sb0 = B1[o4 + 1] / 255;
        // the figure: ink with a dry-brush edge and gaps; the head a dark soft dot with a faint gap round it
        let ink = sm(0.33, 0.51, mb + 0.1 * gr + 0.08 * st + 0.14 * lo) * (0.82 + 0.1 * gr);
        ink *= 1 - 0.6 * sm(0.9, 1.7, st) * sm(0.15, 0.6, 1 - mb);
        ink *= sm(0.03, 0.2, m2);
        const hk = sm(0.38, 0.62, hb + 0.06 * gr); const ring = clamp(sm(0.05, 0.2, h2) - sm(0.3, 0.55, hb), 0, 1);
        ink = clamp(ink * (1 - 0.45 * ring) * (1 - hk) + hk * 0.92, 0, 1);
        // the shadow: a pale streaky wash, darker at its rim
        const sb = sm(0.25, 0.75, sb0 + 0.1 * gr + 0.1 * lo) * sm(0.03, 0.2, s2); const edge = clamp(sb - sm(0.25, 0.75, s2), 0, 1);
        const wash = clamp((sb * 0.34 + edge * 0.28) * (0.8 + 0.2 * gr) * washK, 0, washMax);
        const a = ink + wash * (1 - ink); if (a <= 0.004) continue;
        const kw = (wash * (1 - ink)) / a; const ki = ink / a;
        D[o4] = INK[0] * ki + WASH[0] * kw; D[o4 + 1] = INK[1] * ki + WASH[1] * kw; D[o4 + 2] = INK[2] * ki + WASH[2] * kw; D[o4 + 3] = a * 255;
      }
    }
    const C = mk(); C.getContext('2d').putImageData(out, 0, 0);
    e = { c: C, x: x0, y: y0, w: w / res, h: h / res, used: performance.now() };
    sprites.set(key, e);
    if (sprites.size > 90) { const old = [...sprites.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, 30); for (const [k] of old) sprites.delete(k); }
    stats.sprites = sprites.size;
    return e;
  }
  const groups = new Map(); // a walker group's way for one pass (worked out once)
  function ink(ctx, fx, t, o) {
    const W = waysOf(fx); if (!W.list.length) return 0;
    const S = settings(fx); const seed = seedOf(fx.id);
    const IN = S.fade; const OUT = S.fade; const HOLD = 0.8; const LIFE = IN + HOLD + OUT; const GAP = 0.6; const PER = IN + HOLD + 0.55 * OUT;
    const m = ctx.getTransform(); const pxs = Math.hypot(m.a, m.b) || 40;
    const res = Math.pow(2, Math.round(Math.log2(clamp(pxs * 2, 48, 200)) * 4) / 4); // (pixels a square in the picture, in steps; twice what the screen shows, drawn smaller: the brush keeps its shape)
    const slots = howMany(fx, S, W, 0.0625, 2, 36);
    const longest = W.list.reduce((q, l) => Math.max(q, l.L), 0); const nhMax = clamp(Math.floor(Math.max(0, longest - 0.8) / S.hop) + 1, 1, 12);
    const P = (nhMax - 1) * PER + LIFE + GAP; // one pass of a walker group
    const shows = [];
    // (6 Dec 2026, Glinn: no more chatting circles standing in place; every slot is 1 to 3 people walking the same way)
    for (let slot = 0; slot < slots; slot++) {
      // walkers: fade in, fade out, fade in a hop further on … to the end of the paint, then elsewhere
      const tt = t + rnd(seed, slot, 8) * P + slot * 1.7; const pi = Math.floor(tt / P); let u0 = tt - pi * P;
      const gk = `${fx.id}|${slot}|${pi}|${S.way}|${S.hop.toFixed(3)}|${S.size}|${FX.strokeSig(fx)}`;
      let G = groups.get(gk);
      if (!G) {
        const R = (j) => rnd(seed + slot * 7777, pi, j);
        const l = W.pick(R(0)); const nn = 1 + Math.floor(R(1) * 3);
        const mem = []; for (let i = 0; i < nn; i++) mem.push({ side: (i - (nn - 1) / 2) * 0.75 + (R(10 + i) - 0.5) * 0.3, fwd: (R(20 + i) - 0.5) * 0.8, k: S.size * (0.92 + 0.16 * R(30 + i)), sg: R(40 + i) < 0.5 ? -1 : 1 });
        const hops = [];
        if (S.way !== 'every' && l.L > 0.8) {
          const back = S.way === 'both' && R(2) < 0.5;
          const nh = Math.min(nhMax, Math.floor((l.L - 0.8) / S.hop) + 1); const slack = Math.max(0, l.L - 0.8 - (nh - 1) * S.hop);
          const s0 = 0.4 + R(3) * slack; const sd = (R(4) - 0.5) * 2 * Math.max(0, l.r - 0.5);
          for (let k = 0; k < nh; k++) { const s = s0 + k * S.hop; const p = wayAt(l, back ? l.L - s : s); hops.push({ x: p.x - Math.sin(p.ang) * sd, y: p.y + Math.cos(p.ang) * sd, ang: p.ang + (back ? Math.PI : 0) }); }
        } else { // every way: straight on from a spot, while it stays in the paint
          const p = wayAt(l, R(3) * l.L); const sd = (R(4) - 0.5) * 2 * Math.max(0, l.r - 0.5); const a = R(5) * TAU;
          const x = p.x - Math.sin(p.ang) * sd; const y = p.y + Math.cos(p.ang) * sd;
          for (let k = 0; k < nhMax; k++) { const hx = x + Math.cos(a) * S.hop * k; const hy = y + Math.sin(a) * S.hop * k; if (k && !W.list.some((w) => off(w, hx, hy) < w.r)) break; hops.push({ x: hx, y: hy, ang: a }); }
        }
        G = { mem, hops, wait: rnd(seed + slot * 7777, pi, 6) * (nhMax - hops.length) * PER };
        groups.set(gk, G);
        if (groups.size > 200) groups.delete(groups.keys().next().value);
      }
      u0 -= G.wait;
      G.hops.forEach((H, k) => {
        const u = u0 - k * PER; if (u < 0 || u >= LIFE) return;
        const ppl = G.mem.map((M, i) => ({ x: H.x + Math.cos(H.ang) * M.fwd - Math.sin(H.ang) * M.side, y: H.y + Math.sin(H.ang) * M.fwd + Math.cos(H.ang) * M.side, ang: H.ang + 0.05 * Math.sin(k * 3.1 + i), sw: M.sg * (k % 2 ? 0.7 : -0.7) * (i % 2 ? 1 : -1), gest: false, k: M.k }));
        shows.push({ key: `w|${slot}|${pi}|${k}`, ppl, u });
      });
    }
    ctx.globalCompositeOperation = 'source-over';
    shows.sort((A, B) => A.ppl[0].y - B.ppl[0].y);
    const I = Math.min(1, o.I * S.I); const drawn = [];
    for (const s of shows) {
      const e = Math.min(sm(0, 1, s.u / IN), sm(0, 1, (LIFE - s.u) / OUT));
      let r = 1; for (const p of s.ppl) r = Math.min(r, room(p.x, p.y)); if (r < 1) stats.faded++;
      const a = Math.pow(e, 1.3) * I * r; if (a <= 0.01) continue;
      const sp = inkSprite(`${fx.id}|${s.key}|${res}|${S.size}|${S.shade}|${FX.strokeSig(fx)}`, s.ppl, res, S.shade);
      ctx.globalAlpha = a; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(sp.c, sp.x, sp.y, sp.w, sp.h);
      for (const P of s.ppl) drawn.push({ P, a });
      stats.people += s.ppl.length; stats.groups++;
    }
    ctx.globalAlpha = 1; stats.shows = shows;
    if (!String(fx.id || '').startsWith('th-')) LAST.set(fx.id, drawn);
    return shows.length;
  }

  function draw(ctx, fx, t, o) {
    LAST.delete(fx.id);
    if (!fx.strokes || !fx.strokes.length) return 0;
    const T = t * FXDATA.crowdBase(fx).speed; // (t: the crowd's own clock, its Speed in it; the look's 1× a fixed factor, the same for every crowd of that look)
    return fx.variant === 'ink' ? ink(ctx, fx, T, o) : walking(ctx, fx, T, o);
  }
  // the people the crowds in list drew last, cut from the wet floor's mirror (scene-view.js wetUnderCars): their outline
  // with the umbrella over it, a faint wider rim for a soft edge; ctx in map units with 'destination-out' set, k the
  // map units of a square (the people are in squares)
  function cutPeople(ctx, list, k) {
    let n = 0;
    ctx.save(); ctx.scale(k, k); ctx.lineJoin = 'round'; ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
    for (const fx of list) {
      const e = LAST.get(fx.id); if (!e) continue;
      for (const q of e) {
        if (q.a <= 0.01) continue;
        const P = q.P; const a = Math.min(1, q.a);
        ctx.beginPath(); person(ctx, P, 0, null); if (P.V && P.V.umb) shape(ctx, canopy(P, P.V.umb, 0).pts);
        ctx.globalAlpha = 0.35 * a; ctx.lineWidth = 0.14 * P.k; ctx.stroke();
        ctx.globalAlpha = a; ctx.lineWidth = 0.04 * P.k; ctx.fill(); ctx.stroke();
        n++;
      }
    }
    ctx.restore();
    return n;
  }
  return { draw, scene, stats, waysOf, smooth, settings, cutPeople, traits, _sprites: sprites, _paint: paint, _plain: PLAIN }; // (traits, _paint: 10 Dec 2026, the Ground's streets bake their walkers from these, living.js) // (_paint, _plain: the self-test draws chosen walkers large)
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Crowd;
