// Procedural effects: atmosphere, lights, weather and spell looks.
// Everything is stateless: a particle's position is a function of time and its
// index, so the GM window and the table window always show the same thing and
// nothing builds up over a long session. Drawing units are inches.
'use strict';

const FX = (() => {
  const TAU = Math.PI * 2;
  const fract = (x) => x - Math.floor(x);
  const h = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453123);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const seedOf = (id) => { let s = 0; for (let i = 0; i < id.length; i++) s = (s * 31 + id.charCodeAt(i)) % 100003; return s; };

  // ---------- colours and sprites ----------
  function rgb(hex) {
    const n = parseInt((hex || '#ffffff').slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };
  // K1/K4 (open points): caches that stay small: a hit counts as fresh; past max the least recently used goes. (They
  // grew without end, or emptied all at once and rebuilt every picture in the next frame: new canvases each time.)
  function lruGet(map, key) { const v = map.get(key); if (v !== undefined) { map.delete(key); map.set(key, v); } return v; }
  function lruSet(map, key, v, max) { map.set(key, v); while (map.size > max) map.delete(map.keys().next().value); return v; }
  const sprites = new Map();
  // soft round dot; hard = 0 is a pure gradient, hard = 0.5 keeps a solid core
  function sprite(hex, hard = 0) {
    const key = `${hex}|${hard}`;
    let c = lruGet(sprites, key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgba(hex, 1));
    if (hard > 0) gr.addColorStop(hard, rgba(hex, 0.9));
    gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    return lruSet(sprites, key, c, 160);
  }
  function dot(ctx, img, x, y, r, a, sx = 1) {
    if (a <= 0.004 || r <= 0) return;
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(img, x - r * sx, y - r, 2 * r * sx, 2 * r);
  }
  const ease01 = (u) => 1 - (1 - clamp(u, 0, 1)) ** 3;
  const flicker = (t, s) => 0.86 + 0.08 * Math.sin(t * 13.1 + s) + 0.05 * Math.sin(t * 27.3 + s * 1.7) + 0.04 * Math.sin(t * 5.3 + s * 0.3);
  // Beta 2: how a light lives (Light sources, flames): 'pulse' breathes slowly; 'sputter' is a dying torch that
  // gutters and nearly goes out now and then. 1 = its full strength.
  function waveOf(f, t) {
    if (!f || !f.wave) return 1;
    const s = seedOf(f.routeSeed || f.id || 'w');
    if (f.wave === 'pulse') return 0.55 + 0.45 * Math.sin(t * 1.6 + s);
    const per = 2.6; const k = Math.floor(t / per + h(s)); const u = fract(t / per + h(s));
    const shake = 0.9 + 0.1 * Math.sin(t * 31 + s) * Math.sin(t * 17.3);
    if (h(k * 7.3 + s) > 0.42) return shake;
    // a dip: it sinks, flutters near nothing, catches again
    const d = u < 0.25 ? 1 - u / 0.25 * 0.85 : u < 0.6 ? 0.15 + 0.12 * Math.abs(Math.sin(t * 23 + s)) : 0.15 + (u - 0.6) / 0.4 * 0.85;
    return Math.min(1, d) * shake;
  }

  // ---------- things that rise (review 14 Dec 2026, point 14) ----------
  // (Glinn: "flames and effects like that … always go outwards from the table so it looks right") The TV lies flat and
  // people sit all round it, so nothing rises "up the screen". What rises is seen from an eye over the middle of the TV,
  // the falling weather's eye backwards (eyeOf): a point z high over the spot (x, y) is seen pushed away from the middle
  // and a little bigger; a fire right under the eye sends its embers straight at it (they grow and fade in place).
  // RISE: that eye in the units being drawn. scene-view sets it with the view (mapXform: the TV's middle in map inches,
  // EYE times the TV's longer side, on the GM screen the same as on the TV); off (the Effects panel's tiles, a drawing
  // with no table): straight up the picture, as before. Heights are "tall" (Glinn: "we take the tall effects, because
  // they look better even if they're not logical"): embers about 6.5 times a fire's size, smoke about 9 times.
  const RISE = { on: false, cx: 0, cy: 0, eye: 1 };
  let RX = 0; let RY = 0; // (where rise() put it: no new array per particle)
  function setRise(cx, cy, eye) {
    if (eye > 0 && Number.isFinite(cx) && Number.isFinite(cy)) { RISE.on = true; RISE.cx = cx; RISE.cy = cy; RISE.eye = eye; } else RISE.on = false;
  }
  // the eye now ({ cx, cy, eye } or null), and back to one saved so (the tiles draw without it)
  const riseEye = () => (RISE.on ? { cx: RISE.cx, cy: RISE.cy, eye: RISE.eye } : null);
  const riseSet = (E) => (E ? setRise(E.cx, E.cy, E.eye) : setRise(0, 0, 0));
  // where a thing z high over (x, y) is seen (RX, RY), and how much bigger (returned); without an eye: (x + ox, y + oy),
  // the old way up the picture, at its size. Never at the eye: above a third of its height it slows (at most 0.7 of it)
  function rise(x, y, z, ox, oy) {
    if (!RISE.on) { RX = x + ox; RY = y + oy; return 1; }
    const E = RISE.eye; const k = 0.35 * E;
    if (z > k) z = k + k * (1 - Math.exp((k - z) / k));
    const s = E / (E - z);
    RX = RISE.cx + (x - RISE.cx) * s; RY = RISE.cy + (y - RISE.cy) * s;
    return s;
  }
  // the same for the other drawings (creatures, grenades, spells, moments): out = [x, y, s]
  function riseTo(x, y, z, ox, oy, out) { out[2] = rise(x, y, z, ox, oy); out[0] = RX; out[1] = RY; return out; }

  // mix two colours: t = 0 gives a, t = 1 gives b
  function mix(a, b, t) {
    const x = rgb(a); const y = rgb(b);
    const c = x.map((v, i) => Math.round(v + (y[i] - v) * t));
    return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }
  // effects quality (Options → Performance): fewer particles on weaker computers
  // Detail controls passes and geometry. Particle density can be set independently.
  let detail = 2;
  let Q = 1;
  const setQuality = (q, percent) => { detail = q === 'low' ? 0 : q === 'medium' ? 1 : 2; Q = percent ? percent / 100 : q === 'low' ? 0.45 : q === 'medium' ? 0.7 : 1; };
  const count = (base, fx) => Math.max(1, Math.round(base * Q * Math.min(4, Math.max(0.1, fx.density ?? 1))));

  // =====================================================================
  // Atmosphere: point emitters
  // fx: { preset, r, color?, intensity, density, speed }
  // =====================================================================
  function emitter(ctx, fx, x, y, t, k = 1) {
    const s = seedOf(fx.routeSeed || fx.id);
    const r = (fx.r || 1) * k;
    const I = (fx.intensity ?? 1) * (fx.wave ? waveOf(fx, t) : 1) * (fx.outK ?? 1);
    const C = fx.color || null;
    const tReal = t; t = FXDATA.phaseT(fx, t); // (M2: its own clock, no jump when Speed changes)
    ctx.globalCompositeOperation = 'lighter';
    switch (fx.preset) {
      case 'torch':
      case 'campfire':
      case 'candle':
      case 'barrel': // (5 Dec 2026: the flames of Cyberpunk RED: a burning barrel and a fire are the campfire, small or as it is)
      case 'fire': {
        const big = fx.preset !== 'torch' && fx.preset !== 'candle';
        const glow = C || '#ff8a2a';
        const core = C ? mix(C, '#ffffff', 0.6) : '#ffd27a';
        const fA = C || '#ff9a2e'; const fB = C ? mix(C, '#ffffff', 0.45) : '#ffd36b';
        const ember = C ? mix(C, '#ffffff', 0.3) : '#ffb347';
        const fl = flicker(t, s);
        const on = RISE.on; // (review 14 Dec, point 14: seen from the eye over the TV's middle; the tiles as before)
        // (smoke first, under the flames: it lies between the eye and the fire)
        if (big && on) smoke(ctx, s, x, y, r * 0.8, t, 0.6 * I, '#8a8a8e', 10, r * 9);
        ctx.globalCompositeOperation = 'lighter';
        dot(ctx, sprite(glow), x, y, r * 2.6 * fl, 0.32 * I);
        let k = rise(x, y, r * 0.1, 0, -r * 0.1);
        dot(ctx, sprite(core, 0.2), RX, RY, r * 0.75 * fl * k, 0.55 * I);
        // the licks: seen from above a flame has no lean of its own; their tips at its own modest height (near the TV's
        // edge a little outward, in the middle not at all)
        const n = count(big ? 14 : fx.preset === 'candle' ? 3 : 7, fx);
        const lh = r * (big ? 1.5 : 1.1); const lw = r * (big ? 0.9 : 0.45);
        for (let i = 0; i < n; i++) {
          const ph = fract(t * (big ? 1.4 : 1.8) + h(s + i));
          const px = x + (h(s + i * 3) - 0.5) * lw + Math.sin(t * 7 + i) * r * 0.05;
          k = rise(px, on ? y + (h(s + i * 5) - 0.5) * lw : y, ph * lh, 0, -ph * lh);
          dot(ctx, sprite(i % 2 ? fA : fB), RX, RY, r * (big ? 0.42 : 0.36) * (1 - ph * 0.7) * k, (1 - ph) * 0.65 * I);
        }
        // the embers: each wanders its own way over the ground as it rises toward the eye (tall: 6.5 r, a torch's 4.6 r)
        const ne = fx.preset === 'candle' ? 0 : count(big ? 14 : 6, fx);
        const eh = r * (big ? 4.5 : 3.2); const et = r * (big ? 6.5 : 4.6);
        for (let i = 0; i < ne; i++) {
          const ph = fract(t * 0.42 + h(s + i * 7));
          const wob = Math.sin(t * 2.1 + i) * r * 0.35 * ph;
          if (on) {
            const a = h(s + i * 13) * TAU;
            k = rise(x + (h(s + i * 11) - 0.5) * r * 0.7 + Math.cos(a) * wob, y + (h(s + i * 17) - 0.5) * r * 0.7 + Math.sin(a) * wob, ph * et, 0, 0);
          } else k = rise(x + (h(s + i * 11) - 0.5) * r * 0.7 + wob, y, 0, 0, -ph * eh);
          dot(ctx, sprite(ember, 0.4), RX, RY, r * 0.06 * k, (1 - ph) * 0.9 * I);
        }
        if (big && !on) smoke(ctx, s, x, y - r * 1.2, r * 0.8, t, 0.6 * I, '#8a8a8e', 10);
        break;
      }
      case 'glow':
      case 'lightglow': { // (5 Dec 2026: Cyberpunk RED's Glow, a flame that gives light)
        const p = 0.82 + 0.18 * Math.sin(t * 1.7 + s);
        dot(ctx, sprite(C || '#7fa8ff'), x, y, r * 2.2 * p, 0.42 * I);
        dot(ctx, sprite(C ? mix(C, '#ffffff', 0.7) : '#ffffff'), x, y, r * 0.5 * p, 0.35 * I);
        break;
      }
      case 'smoke':
        smoke(ctx, s, x, y, r, t, I, C || '#8a8a8e', count(10, fx));
        break;
      case 'steam': {
        ctx.globalCompositeOperation = 'source-over';
        const n = count(9, fx);
        for (let i = 0; i < n; i++) {
          const ph = fract(t * 0.45 + h(s + i));
          const wob = Math.sin(t + i) * r * 0.2 * ph; let k;
          if (RISE.on) { // (review 14 Dec, point 14: toward the table's eye, tall: 5 r)
            const a = h(s + i * 13) * TAU;
            k = rise(x + (h(s + i * 5) - 0.5) * r * 0.5 + Math.cos(a) * wob, y + (h(s + i * 9) - 0.5) * r * 0.5 + Math.sin(a) * wob, ph * r * 5, 0, 0);
          } else k = rise(x + (h(s + i * 5) - 0.5) * r * 0.5 + wob, y, 0, 0, -ph * r * 2.2);
          dot(ctx, sprite(C || '#f2f5f8'), RX, RY, r * (0.3 + ph * 0.7) * k, 0.22 * Math.sin(ph * Math.PI) * I);
        }
        break;
      }
      case 'sparkles': {
        const n = count(18, fx);
        for (let i = 0; i < n; i++) {
          const px = x + (h(s + i) - 0.5) * r * 2;
          const py = y + (h(s + i * 2) - 0.5) * r * 2;
          const tw = Math.max(0, Math.sin(t * (1.4 + h(s + i * 3) * 2) + h(s + i * 4) * TAU)) ** 4;
          dot(ctx, sprite(C || '#ffe9a8', 0.3), px, py, r * 0.1, tw * I);
        }
        break;
      }
      case 'fireflies': {
        const glow = C || '#d6ff6a'; const core = C ? mix(C, '#ffffff', 0.7) : '#f6ffcf';
        const n = count(12, fx);
        for (let i = 0; i < n; i++) {
          const a = h(s + i) * 9; const b = h(s + i * 2) * 7;
          const px = x + r * Math.sin(t * 0.31 * (1 + h(s + i * 3)) + a) * Math.cos(t * 0.17 * (1 + h(s + i * 4)) + b);
          const py = y + r * Math.sin(t * 0.23 * (1 + h(s + i * 5)) + b) * Math.cos(t * 0.13 + a);
          const bl = (0.5 + 0.5 * Math.sin(t * 2.6 + i * 3.1)) ** 2;
          dot(ctx, sprite(glow), px, py, r * 0.12, 0.35 * bl * I);
          dot(ctx, sprite(core, 0.5), px, py, r * 0.035, bl * I);
        }
        break;
      }
      // ---------- Beta 2 ----------
      case 'runes': { // a ring of runes turning slowly, a star inside turning the other way, pulsing
        const col = C || '#7fb2ff'; const hi = mix(col, '#ffffff', 0.65);
        const pulse = 0.72 + 0.28 * Math.sin(t * 1.3 + s);
        const dir = h(s + 0.1) < 0.5 ? 1 : -1;
        const rot = t * 0.12 * dir;
        dot(ctx, sprite(col), x, y, r * 1.3, 0.16 * I * pulse);
        const lines = (fn, w) => {
          for (const [lw, c, al] of [[w * 3.2, col, 0.22], [w, hi, 0.9]]) {
            ctx.globalAlpha = Math.min(1, al * I * pulse);
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); fn(); ctx.stroke();
          }
        };
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        lines(() => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); ctx.moveTo(x + r * 0.78, y); ctx.arc(x, y, r * 0.78, 0, TAU); }, r * 0.018);
        // the star: seven points, every third joined
        lines(() => {
          for (let i = 0; i <= 7; i++) {
            const a = ((i * 3) % 7) / 7 * TAU - rot * 0.6;
            const px = x + Math.cos(a) * r * 0.74; const py = y + Math.sin(a) * r * 0.74;
            if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
          }
          ctx.moveTo(x + r * 0.28, y); ctx.arc(x, y, r * 0.28, 0, TAU);
        }, r * 0.012);
        // runes between the two rings, read from the middle outwards (the same from every side of the table)
        const N = 18; const G = [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
        lines(() => {
          for (let i = 0; i < N; i++) {
            const a = (i / N) * TAU + rot;
            const cx = x + Math.cos(a) * r * 0.89; const cy = y + Math.sin(a) * r * 0.89;
            const sz = r * 0.055; const ca = Math.cos(a); const sa = Math.sin(a);
            const P = ([u, v]) => [cx + (v * ca - u * sa) * sz, cy + (v * sa + u * ca) * sz];
            for (let k = 0; k < 3; k++) {
              const p1 = P(G[Math.floor(h(s + i * 7 + k * 3.1) * 9)]); const p2 = P(G[Math.floor(h(s + i * 11 + k * 5.3) * 9)]);
              ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
            }
          }
        }, r * 0.012);
        const n = count(14, fx);
        for (let i = 0; i < n; i++) {
          const ph = fract(t * 0.25 + h(s + i * 3));
          const a = h(s + i) * TAU + rot;
          const d = r * (0.8 + ph * 0.35);
          dot(ctx, sprite(hi, 0.4), x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.025, Math.sin(Math.PI * ph) * 0.9 * I);
        }
        break;
      }
      case 'portal': { // a dark eye, spiral arms turning into it, a bright rim, sparks flung off the rim
        const col = C || '#a070ff'; const hi = mix(col, '#ffffff', 0.6); const dark = mix(col, '#000000', 0.88);
        ctx.globalCompositeOperation = 'source-over';
        dot(ctx, sprite(dark, 0.55), x, y, r * 0.95, 0.9 * I);
        ctx.globalCompositeOperation = 'lighter';
        const spin = t * 1.3;
        ctx.lineCap = 'round';
        for (let j = 0; j < 5; j++) {
          ctx.strokeStyle = j % 2 ? col : hi;
          for (let k = 0; k < 20; k++) {
            const f0 = k / 20; const f1 = (k + 1) / 20;
            const P = (f) => { const rr = r * (0.12 + 0.82 * f); const a = (j / 5) * TAU + f * 3.4 - spin; return [x + Math.cos(a) * rr, y + Math.sin(a) * rr]; };
            const [x0, y0] = P(f0); const [x1, y1] = P(f1);
            ctx.globalAlpha = Math.min(1, (0.15 + 0.5 * f0) * I);
            ctx.lineWidth = r * (0.012 + 0.045 * f0);
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          }
        }
        // the rim: a wobbling bright ring with a glow
        for (const [lw, c, al] of [[r * 0.16, col, 0.25], [r * 0.035, hi, 0.9]]) {
          ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.globalAlpha = Math.min(1, al * I);
          ctx.beginPath();
          for (let k = 0; k <= 48; k++) {
            const a = (k / 48) * TAU;
            const rr = r * (0.94 + 0.035 * Math.sin(a * 5 + t * 3) + 0.02 * Math.sin(a * 11 - t * 4.3));
            if (k) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
          }
          ctx.stroke();
        }
        const n = count(22, fx);
        for (let i = 0; i < n; i++) {
          const ph = fract(t * 0.9 + h(s + i * 1.7));
          const a0 = h(s + i) * TAU - spin;
          const tx = -Math.sin(a0); const ty = Math.cos(a0);
          const px = x + Math.cos(a0) * r * 0.95 + (tx * 0.9 + Math.cos(a0) * 0.35) * ph * r;
          const py = y + Math.sin(a0) * r * 0.95 + (ty * 0.9 + Math.sin(a0) * 0.35) * ph * r;
          dot(ctx, sprite(hi, 0.4), px, py, r * 0.03 * (1 - ph * 0.5), (1 - ph) * I);
        }
        break;
      }
      case 'shaft': { // a beam through a window: brighter where it comes in, soft at its sides, dust floating in it
        const col = C || '#fff1c9';
        const ang = ((fx.angle ?? 35) * Math.PI) / 180;
        const W0 = r; const L = r * 4.5;
        const dust = Math.max(0.05, fx.dust ?? 1); // 4.3.2: how big the floating dust is
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        ctx.globalAlpha = Math.min(1, 0.55 * I * (0.94 + 0.06 * Math.sin(t * 0.3 + s)));
        ctx.drawImage(beamSprite(col), 0, -W0 * SHAFT_V, L, W0 * SHAFT_V * 2);
        const n = count(30, fx);
        for (let i = 0; i < n; i++) {
          const u = fract(h(s + i) + t * 0.02 * (0.5 + h(s + i * 3)));
          const v = (h(s + i * 5) - 0.5) * (0.5 + 0.18 * u) * W0 * 1.6 + Math.sin(t * 0.4 + i) * W0 * 0.05;
          const tw = 0.4 + 0.6 * Math.max(0, Math.sin(t * (0.8 + h(s + i * 7)) + i)) ** 2;
          dot(ctx, sprite('#ffffff', 0.4), u * L * 0.95, v, r * 0.025 * dust, tw * (1 - u) * 0.9 * I);
        }
        ctx.restore();
        break;
      }
      case 'window': { // 4.9: sunlight through a window: the patch on the floor with the shadows of the bars, haze and dust above it
        const col = C || WINDOW_COLOR;
        const ang = ((fx.angle ?? WINDOW_ANGLE) * Math.PI) / 180;
        const sp = windowSprites(fx.shape, fx.grid);
        const R = windowRect(fx, r, sp);
        const dust = Math.max(0.05, fx.dust ?? 1);
        const drift = 0.93 + 0.04 * Math.sin(t * 0.21 + s) + 0.03 * Math.sin(t * 0.077 + s * 2); // now and then a thin cloud
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        const soft = tinted(sp.soft, col);
        // the light in the air, from the window down to the floor
        for (let i = 1; i <= 5; i++) { const l = i / 6; ctx.globalAlpha = Math.min(1, 0.07 * I * drift); ctx.drawImage(soft, R.x * l, R.y, R.w * l, R.h); }
        // where it falls: the panes bright, the bars dark, a soft glow around it
        ctx.globalAlpha = Math.min(1, 0.16 * I * drift);
        ctx.drawImage(soft, R.x, R.y, R.w, R.h);
        ctx.globalAlpha = Math.min(1, 0.42 * I * drift);
        ctx.drawImage(tinted(sp.patch, col), R.x, R.y, R.w, R.h);
        // dust: it shows only where the light catches it, so it winks out in the shadows of the bars
        const n = count(40, fx); const N = sp.N; const white = sprite('#ffffff', 0.4);
        for (let i = 0; i < n; i++) {
          const b = fract(h(s + i) + t * 0.012 * (0.4 + h(s + i * 3))); // along the window, drifting
          const a = fract(h(s + i * 5) + Math.sin(t * 0.3 + i) * 0.015 + t * 0.003 * (h(s + i * 13) - 0.5)); // across
          const lit = sp.look[Math.min(N - 1, Math.floor(a * N)) * N + Math.min(N - 1, Math.floor(b * N))];
          if (lit < 0.05) continue;
          const lam = 0.3 + 0.7 * h(s + i * 11); // how far down the beam (1: on the floor)
          const tw = 0.35 + 0.65 * Math.max(0, Math.sin(t * (0.7 + h(s + i * 7)) + i)) ** 2;
          dot(ctx, white, lam * (R.u0 + b * R.hp), (a - 0.5) * R.wd, r * 0.022 * dust, tw * lit * 0.85 * I);
        }
        ctx.restore();
        break;
      }
      case 'arcs': { // electricity jumping between two ends, flickering, now and then a big one
        const col = C || '#9fc8ff';
        const ang = ((fx.angle ?? 0) * Math.PI) / 180;
        const ca = Math.cos(ang); const sa = Math.sin(ang);
        const ax = x - ca * r; const ay = y - sa * r; const bx = x + ca * r; const by = y + sa * r;
        const fl = 0.6 + 0.4 * Math.sin(t * 37 + s) * Math.sin(t * 23);
        for (const [ex, ey] of [[ax, ay], [bx, by]]) { dot(ctx, sprite(col), ex, ey, r * 0.3, 0.35 * fl * I); dot(ctx, sprite('#ffffff', 0.5), ex, ey, r * 0.07, 0.9 * I); }
        const k = Math.floor(t * 14);
        const big = fract(t / 1.7 + h(s)) < 0.12; // every so often a heavy discharge
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (let b = 0; b < (big ? 4 : 3); b++) {
          if (h(k * 7 + b + s) < 0.3 && !big) continue;
          const seg = 12; const path = [];
          for (let i = 0; i <= seg; i++) {
            const f = i / seg;
            const j = (h(k * 13 + b * 5 + i + s) - 0.5) * r * 0.55 * Math.sin(Math.PI * f);
            path.push(ax + (bx - ax) * f - sa * j, ay + (by - ay) * f + ca * j);
          }
          for (const [w, c, al] of [[r * (big ? 0.12 : 0.06), col, 0.28], [r * (big ? 0.03 : 0.015), '#ffffff', 0.95]]) {
            ctx.globalAlpha = Math.min(1, al * I);
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.moveTo(path[0], path[1]);
            for (let i = 2; i < path.length; i += 2) ctx.lineTo(path[i], path[i + 1]);
            ctx.stroke();
          }
        }
        if (big) dot(ctx, sprite(col), x, y, r * 1.1, 0.2 * I);
        const n = count(10, fx);
        for (let i = 0; i < n; i++) {
          const ph = fract(t * 2.2 + h(s + i * 3));
          const e = i % 2 ? [ax, ay] : [bx, by];
          const a = h(s + i * 5 + Math.floor(t * 2.2 + h(s + i * 3))) * TAU;
          dot(ctx, sprite('#ffffff', 0.5), e[0] + Math.cos(a) * ph * r * 0.35, e[1] + Math.sin(a) * ph * r * 0.35, r * 0.02, (1 - ph) * I);
        }
        break;
      }
      case 'wire': { // (15 Dec 2026, Glinn: "Life wire sparks are too fast and the discharges are way too large. Sparks should remain on floor for a second and then glow away"; placed, no longer painted) a loose cable's end: a small discharge now and then; its sparks fly a little way, lie on the floor a second and glow away
        const col = C || '#9fc8ff'; const g0 = Math.floor(t / WIRE_PER);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        dot(ctx, sprite(col), x, y, r * 0.14, (0.1 + 0.06 * Math.sin(t * 31 + s) * Math.sin(t * 17)) * I); // (the end itself, restless)
        for (const g of [g0 - 1, g0]) {
          const age = t - wireStart(s, g); if (age < 0) continue;
          if (age < WIRE_ON) { // the discharge: two or three short arcs, jumping about
            const k = Math.floor(age * 16); const fl = 0.7 + 0.3 * h(k * 3 + g + s);
            const arcs = 2 + (h(g * 5 + s) > 0.5 ? 1 : 0);
            for (let b = 0; b < arcs; b++) {
              if (h(k * 7 + b + g * 3 + s) < 0.25) continue;
              const a = h(g * 17 + b * 9 + s) * TAU + (h(k * 5 + b + s) - 0.5) * 0.6; const len = r * (0.16 + 0.2 * h(g * 23 + b * 7 + k + s));
              const ca = Math.cos(a); const sa = Math.sin(a); const seg = 6; const path = [];
              for (let i = 0; i <= seg; i++) { const f = i / seg; const j = (h(k * 13 + b * 5 + i + g + s) - 0.5) * len * 0.5 * Math.sin(Math.PI * Math.min(1, f * 1.15)); path.push(x + ca * len * f - sa * j, y + sa * len * f + ca * j); }
              for (const [w, c, al] of [[r * 0.045, col, 0.3], [r * 0.013, '#ffffff', 0.95]]) {
                ctx.globalAlpha = Math.min(1, al * fl * I); ctx.strokeStyle = c; ctx.lineWidth = w;
                ctx.beginPath(); ctx.moveTo(path[0], path[1]); for (let i = 2; i < path.length; i += 2) ctx.lineTo(path[i], path[i + 1]); ctx.stroke();
              }
            }
            dot(ctx, sprite(col), x, y, r * 0.42, 0.32 * fl * I); dot(ctx, sprite('#ffffff', 0.5), x, y, r * 0.08, 0.9 * fl * I);
          }
          const n = count(7, fx); // its sparks: out a little way, slowing; then they lie and glow, white to orange, and fade
          for (let i = 0; i < n; i++) {
            const a0 = age - h(g * 31 + i * 7 + s) * WIRE_ON * 0.8; if (a0 < 0) continue;
            const fly = 0.45 + 0.25 * h(g * 13 + i * 3 + s); const rest = 0.9 + 0.5 * h(g * 19 + i * 5 + s); const fade = 0.75;
            if (a0 > fly + rest + fade) continue;
            const ang = h(g * 41 + i * 11 + s) * TAU; const dist = r * (0.22 + 0.6 * h(g * 43 + i * 13 + s));
            const u = Math.min(1, a0 / fly); const e = 1 - (1 - u) * (1 - u);
            const px = x + Math.cos(ang) * dist * e; const py = y + Math.sin(ang) * dist * e;
            if (a0 < fly) { dot(ctx, sprite('#ffffff', 0.5), px, py, r * 0.032, 0.95 * I); dot(ctx, sprite(col), px, py, r * 0.085, 0.4 * I); continue; }
            const lie = a0 - fly; const kk = lie < rest ? 1 : 1 - (lie - rest) / fade; const hot = Math.max(0, 1 - lie / (rest * 0.6));
            dot(ctx, sprite(mix('#ff9a3c', '#ffffff', 0.7 * Math.round(hot * 8) / 8), 0.5), px, py, r * 0.028, (0.55 + 0.4 * hot) * kk * I);
            dot(ctx, sprite('#ff8a2a'), px, py, r * 0.075, 0.22 * kk * I);
          }
        }
        break;
      }
      case 'vent': { // bursts every few seconds: steam, gas or fire; a thin wisp in between
        const kind = fx.variant || 'steam';
        const L = ventLevel(fx, tReal);
        const per = VENT_PER; const cyc = t / per + h(s); const age = (cyc - Math.floor(cyc)) * per;
        const a0 = h(s + 0.4) * TAU; const wx = Math.cos(a0); const wy = Math.sin(a0);
        if (kind === 'fire') {
          const fA = C || '#ff7a1f'; const fB = C ? mix(C, '#ffffff', 0.45) : '#ffd36b';
          dot(ctx, sprite(fA), x, y, r * (0.4 + 1.6 * L), (0.16 + 0.3 * L) * I);
          const n = count(26, fx);
          for (let i = 0; i < n; i++) {
            const ph = fract(t * 2.4 + h(s + i * 1.3));
            const a = h(s + i * 3.1) * TAU; const d = ph * r * (0.25 + 1.4 * L);
            dot(ctx, sprite(i % 2 ? fA : fB), x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.12 + 0.3 * L) * (1 - ph * 0.6), (1 - ph) * (0.2 + 0.7 * L) * I);
          }
          const ne = count(10, fx);
          for (let i = 0; i < ne; i++) {
            const ph = fract(t * 0.5 + h(s + i * 7));
            // (review 14 Dec, point 14: with the table's eye they rise toward it, tall: 3 r; else the vent's own way)
            const k = rise(x + Math.sin(t + i) * r * 0.2, y + Math.cos(t + i) * r * 0.2, ph * r * 3, wx * ph * r * 2, wy * ph * r * 2);
            dot(ctx, sprite('#ffb347', 0.4), RX, RY, r * 0.035 * k, (1 - ph) * (0.3 + 0.6 * L) * I);
          }
        } else {
          ctx.globalCompositeOperation = 'source-over';
          const col = C || (kind === 'gas' ? '#8fd14f' : '#eef2f6');
          const life = kind === 'gas' ? 3.2 : 2.2;
          dot(ctx, sprite(kind === 'gas' ? '#1d2414' : '#16191c'), x, y, r * 0.32, 0.38 * I); // the vent's dark mouth, under the puffs
          const n = count(16, fx);
          for (let j = 0; j < n; j++) {
            const born = (j / n) * 1.5; const u = (age - born) / life;
            if (u < 0 || u > 1) continue;
            const a = h(s + j * 3.7 + Math.floor(cyc)) * TAU;
            const d = r * (0.15 + u * 1.3);
            // (review 14 Dec, point 14: the puffs rise toward the table's eye, tall: 3.5 r; else the vent's own way)
            const k = rise(x + Math.cos(a) * d * 0.6, y + Math.sin(a) * d * 0.6, u * r * 3.5, wx * u * r * 1.4, wy * u * r * 1.4);
            dot(ctx, sprite(col), RX, RY, r * (0.35 + u * 1.1) * k, (kind === 'gas' ? 0.3 : 0.34) * Math.sin(Math.PI * Math.min(1, u * 1.4)) * I);
          }
          if (L > 0) dot(ctx, sprite(mix(col, '#ffffff', 0.5)), x, y, r * 0.5, 0.35 * L * I);
          // in between: a thin wisp, so the table always sees where it is
          for (let j = 0; j < 4; j++) {
            const ph = fract(t * 0.3 + j / 4);
            const k = rise(x, y, ph * r * 2, wx * ph * r * 0.8, wy * ph * r * 0.8);
            dot(ctx, sprite(col), RX, RY, r * (0.2 + ph * 0.35) * k, 0.17 * Math.sin(Math.PI * ph) * I);
          }
        }
        break;
      }
      case 'falls': { // where water lands: churned water, rings spreading out, spray and drifting mist
        const col = C || '#e3f5ff'; const deep = C ? mix(C, '#000000', 0.45) : '#2a83b5';
        ctx.globalCompositeOperation = 'source-over';
        dot(ctx, sprite(deep), x, y, r * 1.25, 0.28 * I);
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = col;
        const rings = 2 + detail;
        for (let k = 0; k < rings; k++) {
          const ph = fract(t * 0.55 + k / rings);
          ctx.globalAlpha = Math.min(1, (1 - ph) * 0.55 * I);
          ctx.lineWidth = r * 0.035 * (1 - ph * 0.6);
          ctx.beginPath(); ctx.arc(x, y, r * (0.25 + ph * 1.0), 0, TAU); ctx.stroke();
        }
        const fk = Math.floor(t * 10);
        const n = count(30, fx);
        const froth = sprite('#ffffff', 0.4), spray = sprite(col, 0.4);
        const drops = count(18, fx);
        for (let i = 0; i < n; i++) {
          const a = h(s + i * 2.1 + fk * 0.37) * TAU; const d = Math.sqrt(h(s + i * 4.3 + fk * 0.71)) * r * 0.42;
          dot(ctx, froth, x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.03 + 0.05 * h(s + i)), 0.7 * I);
        }
        for (let i = 0; i < drops; i++) {
          const ph = fract(t * 1.3 + h(s + i * 5));
          const a = h(s + i * 7 + Math.floor(t * 1.3 + h(s + i * 5))) * TAU;
          dot(ctx, spray, x + Math.cos(a) * ph * r * 1.1, y + Math.sin(a) * ph * r * 1.1, r * 0.025, (1 - ph) * 0.9 * I);
        }
        ctx.globalCompositeOperation = 'source-over';
        const puffs = 2 + detail * 2;
        for (let i = 0; i < puffs; i++) {
          const ph = fract(t * 0.12 + i / puffs);
          const a = h(s + i * 9) * TAU;
          dot(ctx, sprite('#ffffff'), x + Math.cos(a) * ph * r * 1.6, y + Math.sin(a) * ph * r * 1.6, r * (0.5 + ph * 0.8), 0.1 * Math.sin(Math.PI * ph) * I * (6 / puffs));
        }
        break;
      }
      case 'flare': case 'glass': case 'sunpatch': // (review 14 Dec 2026: Daylight's kinds; their light is on the sun layer, daylight.js: here only the flare's sparks)
        if (typeof Daylight === 'object') Daylight.sparks(ctx, fx, x, y, tReal, r, I);
        break;
      default:
        // Second Builder (second-water-works): the living effects of creatures.js (Rapids, Whirlpool, Geyser, ...)
        if (typeof Creatures === 'object' && Creatures.emitter(ctx, fx, x, y, t, r, I, C)) break;
        dot(ctx, sprite(C || '#ffffff'), x, y, r, 0.3 * I);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  // a soft beam (light shaft): bright where it comes in, fading along it, soft at both sides; one per colour
  // 4.9: the beam's own haze, worked out pixel by pixel (shaftMasks below): no hard start, soft sides
  function beamSprite(col) { return tinted(shaftHaze(), col); }
  // a vent's burst right now: 0 between bursts, up to 1 at its height (also for the light a fire vent throws)
  const VENT_PER = 5.5; // seconds from one burst to the next (at speed 1)
  // (15 Dec 2026) Live wires: a discharge about every WIRE_PER seconds, each a little early or late, WIRE_ON long.
  // wireLevel: how bright it is now (its flash on a dark map); wireStill: a moment in the middle of one (its tile)
  const WIRE_PER = 3.6; const WIRE_ON = 0.32;
  const wireStart = (s, g) => (g + 0.55 * h(g * 7.3 + s)) * WIRE_PER;
  function wireLevel(fx, t) {
    const s = seedOf(fx.routeSeed || fx.id || 'w'); const tt = FXDATA.phaseT(fx, t); const g0 = Math.floor(tt / WIRE_PER); let v = 0;
    for (const g of [g0 - 1, g0]) { const age = tt - wireStart(s, g); if (age >= 0 && age < WIRE_ON + 0.25) v = Math.max(v, age < WIRE_ON ? 1 : 1 - (age - WIRE_ON) / 0.25); }
    return v;
  }
  // how much its sparks on the floor still glow (1 while they lie, then away): a faint warm light, so a dark map shows them
  function wireEmbers(fx, t) {
    const s = seedOf(fx.routeSeed || fx.id || 'w'); const tt = FXDATA.phaseT(fx, t); const g0 = Math.floor(tt / WIRE_PER); let v = 0;
    for (const g of [g0 - 1, g0]) { const age = tt - wireStart(s, g); if (age >= 0 && age < 2.5) v = Math.max(v, Math.min(1, age / 0.3) * (age < 1.5 ? 1 : 1 - (age - 1.5))); }
    return v;
  }
  const wireStill = (fx) => wireStart(seedOf(fx.routeSeed || fx.id || 'w'), 3) + WIRE_ON * 0.6;
  function ventLevel(fx, t) {
    const cyc = FXDATA.phaseT(fx, t) / VENT_PER + h(seedOf(fx.routeSeed || fx.id || 'v'));
    const age = (cyc - Math.floor(cyc)) * VENT_PER;
    if (age > 1.9) return 0;
    return Math.min(1, age / 0.15) * (age > 1.1 ? 1 - (age - 1.1) / 0.8 : 1);
  }

  // (review 14 Dec, point 14) with the table's eye: rising toward it, top high (tall: 7.5 r; a fire's smoke 9 times the
  // fire), each puff wandering its own way; without it straight up the picture as before
  function smoke(ctx, s, x, y, r, t, I, col, n, top = r * 7.5) {
    ctx.globalCompositeOperation = 'source-over';
    const img = sprite(col);
    for (let i = 0; i < n; i++) {
      const ph = fract(t * 0.16 + h(s + i));
      const wob = Math.sin(t * 0.6 + i) * r * 0.45 * ph;
      let k;
      if (RISE.on) {
        const a = h(s + i * 13) * TAU;
        k = rise(x + (h(s + i * 5) - 0.5) * r * 0.4 + Math.cos(a) * wob, y + (h(s + i * 9) - 0.5) * r * 0.4 + Math.sin(a) * wob, ph * top, 0, 0);
      } else k = rise(x + (h(s + i * 5) - 0.5) * r * 0.4 + wob, y, 0, 0, -ph * r * 3.2);
      dot(ctx, img, RX, RY, r * (0.35 + ph * 1.2) * k, 0.2 * Math.sin(ph * Math.PI) * I);
    }
    ctx.globalCompositeOperation = 'lighter';
  }

  // =====================================================================
  // Atmosphere: painted areas. Particles start at painted points, so the
  // edges stay soft without any clipping.
  // =====================================================================
  // ---------- painted areas: the area itself as a mask, and textures ----------
  // The painted area (round strokes) as a canvas in device pixels, soft-edged; cached per area and view.
  let maskCache = new Map();
  const maskSets = new Map([['', maskCache]]); // (K1: the Effects panel's playing pictures have their own)
  // what an area's cached pictures depend on: how many strokes and points it has, and (Beta 3.9) where they lie.
  // Before, only the numbers counted: a map turned with everything on it moved the points without changing their
  // number, so an area away from the middle kept its old cut-out and showed nothing (or a slice) at its new place.
  // The places are summed up once per list of strokes (a new list comes with every change), not every frame.
  const strokeGeo = new WeakMap();
  function strokeSig(fx) {
    const S = fx.strokes || [];
    let n = 0; for (const st of S) n += st.pts.length;
    const base = `${S.length}:${n}`;
    if (!n) return base;
    let e = strokeGeo.get(S);
    if (!e || e.base !== base) {
      let hsh = 0;
      for (const st of S) { const q = st.pts; hsh = (hsh * 31 + Math.round((st.r || 0) * 1000) + (st.cut ? 7 : 0)) | 0; for (let i = 0; i < q.length; i++) hsh = (hsh * 31 + Math.round(q[i] * 1000)) | 0; }
      e = { base, hsh }; strokeGeo.set(S, e);
    }
    return `${base}:${e.hsh}`;
  }
  // Beta 3.41: for every stroke, what was erased after it (null: nothing), and whether a point lies in that. What
  // moves in an area (bubbles, embers, its light) starts at points along its strokes: not where they were erased
  const laterCuts = new WeakMap();
  function cutsAfter(strokes) {
    let e = laterCuts.get(strokes);
    if (!e) {
      e = new Array(strokes.length).fill(null); let later = null;
      for (let i = strokes.length - 1; i >= 0; i--) { if (strokes[i].cut) later = later ? [strokes[i], ...later] : [strokes[i]]; else e[i] = later; }
      laterCuts.set(strokes, e);
    }
    return e;
  }
  function inCut(cuts, x, y) {
    if (!cuts) return false;
    for (const c of cuts) {
      const q = c.pts;
      if (c.poly) { let inside = false; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) if ((q[i + 1] > y) !== (q[j + 1] > y) && x < ((q[j] - q[i]) * (y - q[i + 1])) / (q[j + 1] - q[i + 1]) + q[i]) inside = !inside; if (inside) return true; continue; }
      const rr = c.r * c.r;
      if (q.length === 2) { if ((x - q[0]) ** 2 + (y - q[1]) ** 2 <= rr) return true; continue; }
      for (let i = 0; i + 3 < q.length; i += 2) {
        const ax = q[i]; const ay = q[i + 1]; const bx = q[i + 2]; const by = q[i + 3]; const L = (bx - ax) ** 2 + (by - ay) ** 2;
        const u = L ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)) : 0;
        if ((x - ax - (bx - ax) * u) ** 2 + (y - ay - (by - ay) * u) ** 2 <= rr) return true;
      }
    }
    return false;
  }
  function drawStrokes(g, strokes, grow = 0, minR = 0) {
    for (const st of strokes) {
      // Beta 3.25 (ground drawn into an Oldschool map): an outline filled (grown or shrunk by its edge), and dots that
      // only carry what moves in it (no part of where it shows)
      if (st.nm) continue;
      // Beta 3.41 (Erase in Paint effect): a stroke that takes away what was painted before it, a box, a round or a
      // brush line. Where the painted shape is shrunk for its soft edge, what is taken away grows by as much
      if (st.cut) {
        const q = st.pts; const more = Math.max(0, -grow);
        g.save(); g.globalCompositeOperation = 'destination-out';
        if (st.poly) {
          if (q.length >= 6) {
            g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.closePath();
            g.fill();
            if (more > 0) { g.lineWidth = 2 * more; g.stroke(); }
          }
        } else if (q.length === 2) { g.beginPath(); g.arc(q[0], q[1], st.r + more, 0, TAU); g.fill(); }
        else if (q.length > 2) { g.lineWidth = 2 * (st.r + more); g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.stroke(); }
        g.restore();
        continue;
      }
      if (st.poly) {
        const q = st.pts; if (q.length < 6) continue;
        g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.closePath();
        g.fill();
        if (grow > 0) { g.lineWidth = 2 * grow; g.stroke(); }
        else if (grow < 0) { g.save(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = -2 * grow; g.stroke(); g.restore(); }
        continue;
      }
      const r = Math.max(minR, st.r + grow);
      if (r <= 0 || !st.pts.length) continue;
      if (st.pts.length === 2) { g.beginPath(); g.arc(st.pts[0], st.pts[1], r, 0, TAU); g.fill(); continue; }
      g.lineWidth = 2 * r;
      g.beginPath();
      g.moveTo(st.pts[0], st.pts[1]);
      for (let i = 2; i < st.pts.length; i += 2) g.lineTo(st.pts[i], st.pts[i + 1]);
      g.stroke();
    }
  }
  // soft: width of the soft edge (inches); grow: how far the shape is grown (negative: the edge fades inside the brush)
  function regionMask(ctx, fx, soft, grow = -(soft || 0) * 0.5) {
    const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
    const key = `${W}x${H}|${m.a.toFixed(4)},${m.e.toFixed(1)},${m.f.toFixed(1)}|${strokeSig(fx)}|${soft}|${grow}`;
    const id = `${fx.id}|${soft}|${grow}`; // one per softness: the water under the surf has its own
    let e = lruGet(maskCache, id);
    if (e && e.key === key) return e.c;
    const c = (e && e.c) || document.createElement('canvas');
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.filter = soft > 0 ? `blur(${Math.max(0.5, soft * m.a).toFixed(1)}px)` : 'none';
    g.setTransform(m);
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
    drawStrokes(g, fx.strokes || [], grow);
    g.filter = 'none';
    lruSet(maskCache, id, { key, c }, 80);
    return c;
  }
  // scratch canvases the size of the layer
  // Only the part of the layer the area covers is worked on (B: a box in device pixels), which keeps this cheap.
  // (Beta 3.64: one set of them for each place that draws at a size of its own: the map's layers, and the small
  // playing picture in the Effects panel, which would else resize the layers' canvases at every frame)
  let scratches = [];
  const scratchSets = new Map([['', scratches]]);
  function scratchSet(name = '') {
    let e = scratchSets.get(name); if (!e) { e = []; scratchSets.set(name, e); } scratches = e;
    let mc = maskSets.get(name); if (!mc) { mc = new Map(); maskSets.set(name, mc); } maskCache = mc;
  }
  function scratch(i, W, H, B) {
    let c = scratches[i];
    if (!c) { c = document.createElement('canvas'); scratches[i] = c; }
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.filter = 'none';
    g.clearRect(B.x, B.y, B.w, B.h);
    return { c, g, B };
  }
  // the box an area covers on the layer (device pixels), with some room around it; null when off screen
  function regionBox(ctx, fx, pad = 0.5) {
    const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const st of fx.strokes || []) {
      if (st.cut) continue; // (what was erased adds no room)
      const r = st.r + pad;
      for (let i = 0; i < st.pts.length; i += 2) {
        const x = st.pts[i]; const y = st.pts[i + 1];
        if (x - r < x0) x0 = x - r; if (x + r > x1) x1 = x + r; if (y - r < y0) y0 = y - r; if (y + r > y1) y1 = y + r;
      }
    }
    if (!(x1 > x0)) return null;
    const ax = Math.max(0, Math.floor(m.a * x0 + m.e)); const ay = Math.max(0, Math.floor(m.d * y0 + m.f));
    const bx = Math.min(W, Math.ceil(m.a * x1 + m.e)); const by = Math.min(H, Math.ceil(m.d * y1 + m.f));
    return bx > ax && by > ay ? { x: ax, y: ay, w: bx - ax, h: by - ay } : null;
  }
  // Beta 3.64: is this point (map units, as the strokes) in the painted area? In a stroke, and not in what was erased
  // after that stroke
  function hits(fx, x, y) {
    const S = fx.strokes || []; if (!S.length) return false;
    if (fx.sign && typeof NeonText === 'object') return NeonText.inside(fx.sign.q, x, y); // (7 Dec 2026: a sign of letters: anywhere between its four corners)
    const later = cutsAfter(S);
    for (let i = 0; i < S.length; i++) { const st = S[i]; if (st.cut || st.nm || !st.pts || !st.pts.length) continue; if (inCut([st], x, y) && !inCut(later[i], x, y)) return true; }
    return false;
  }
  // Beta 3.64: the outline of a painted area, for the GM (o.w: its width in the layer's pixels; o.fill: a faint fill).
  // The area's shape less the same shape worn down by w: right for any mix of boxes, rounds, brush lines and erasing
  function edge(ctx, fx, o) {
    const B = regionBox(ctx, fx, 0.05); if (!B) return;
    const W = ctx.canvas.width; const H = ctx.canvas.height;
    // (its shape, drawn fresh into a scratch canvas: outlines are drawn only when something changes, and a kept mask
    // for every area would cost a layer's worth of memory each)
    const m0 = scratch(20, W, H, B); m0.g.setTransform(ctx.getTransform());
    m0.g.fillStyle = '#fff'; m0.g.strokeStyle = '#fff'; m0.g.lineCap = 'round'; m0.g.lineJoin = 'round';
    drawStrokes(m0.g, fx.strokes || [], 0);
    const mask = m0.c;
    const ring = (w, color, alpha) => {
      const a = scratch(21, W, H, B); a.g.drawImage(mask, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
      a.g.globalCompositeOperation = 'destination-in';
      for (let k = 0; k < 8; k++) { const an = (k / 8) * TAU; a.g.drawImage(mask, B.x, B.y, B.w, B.h, B.x + Math.cos(an) * w, B.y + Math.sin(an) * w, B.w, B.h); }
      const b = scratch(22, W, H, B); b.g.drawImage(mask, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
      b.g.globalCompositeOperation = 'destination-out'; b.g.drawImage(a.c, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
      b.g.globalCompositeOperation = 'source-in'; b.g.fillStyle = color; b.g.fillRect(B.x, B.y, B.w, B.h);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha;
      ctx.drawImage(b.c, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h); ctx.restore();
    };
    if (o.fill > 0) {
      const f = scratch(22, W, H, B); f.g.drawImage(mask, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
      f.g.globalCompositeOperation = 'source-in'; f.g.fillStyle = o.color; f.g.fillRect(B.x, B.y, B.w, B.h);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = o.fill; ctx.drawImage(f.c, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h); ctx.restore();
    }
    ring(o.w + 1.5, '#0b0907', 0.5 * (o.alpha ?? 1)); // (a dark line under it: seen on a light map too)
    ring(o.w, o.color, o.alpha ?? 1);
  }
  // put a finished scratch canvas onto the layer, cut to the painted area
  function stamp(ctx, sc, mask, op = 'source-over', alpha = 1) {
    const B = sc.B;
    sc.g.setTransform(1, 0, 0, 1, 0, 0);
    sc.g.globalAlpha = 1;
    sc.g.globalCompositeOperation = 'destination-in';
    sc.g.drawImage(mask, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = op;
    ctx.drawImage(sc.c, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
    ctx.restore();
  }
  // Caustics: the bright net of light that ripples on shallow water (tileable, one per colour)
  const tiles = new Map();
  const caustics = new Map(); // (K4: one per colour, the least recently used goes past 48)
  function causticTile(color) {
    const key = `c|${color}`;
    const had = lruGet(caustics, key); if (had) return had;
    const N = 256; const G = 6; const cell = N / G;
    const pts = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) pts.push([(i + 0.15 + 0.7 * h(i * 31 + j * 7 + 1)) * cell, (j + 0.15 + 0.7 * h(i * 13 + j * 17 + 2)) * cell]);
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d');
    const img = g.createImageData(N, N);
    const [cr, cg, cb] = rgb(color);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const ci = Math.floor(x / cell); const cj = Math.floor(y / cell);
        let f1 = 1e9; let f2 = 1e9;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const ii = (ci + di + G) % G; const jj = (cj + dj + G) % G;
            const p = pts[jj * G + ii];
            const px = p[0] + (ci + di - ii) * cell; const py = p[1] + (cj + dj - jj) * cell;
            const d = Math.hypot(px - x, py - y);
            if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
          }
        }
        const e = f2 - f1;
        const v = Math.max(0, 1 - e / 9) ** 2.2;
        const o = (y * N + x) * 4;
        img.data[o] = cr; img.data[o + 1] = cg; img.data[o + 2] = cb; img.data[o + 3] = Math.round(v * 255);
      }
    }
    g.putImageData(img, 0, 0);
    return lruSet(caustics, key, c, 48);
  }
  // soft value noise (tileable), white with the noise in its alpha
  function noiseTile() {
    if (tiles.has('noise')) return tiles.get('noise');
    const N = 128; const G = 8; const cell = N / G;
    const v = (i, j) => h(((i + G) % G) * 57 + ((j + G) % G) * 131 + 9);
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d');
    const img = g.createImageData(N, N);
    const sm = (x) => x * x * (3 - 2 * x);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const fx = x / cell; const fy = y / cell; const i = Math.floor(fx); const j = Math.floor(fy);
        const u = sm(fx - i); const w = sm(fy - j);
        const a = v(i, j) * (1 - u) + v(i + 1, j) * u; const b = v(i, j + 1) * (1 - u) + v(i + 1, j + 1) * u;
        const n = a * (1 - w) + b * w;
        const o = (y * N + x) * 4;
        img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = Math.round(n * 255);
      }
    }
    g.putImageData(img, 0, 0);
    tiles.set('noise', c);
    return c;
  }
  // (10 Dec 2026, Glinn: fog banks and cloud shadows with real shapes) a tileable cloud: fbm on lattices that wrap,
  // white with the shape in its alpha. cloud: soft-edged clouds with gaps of sky between them, thicker in their
  // middles; fog: banks and wisps, more of them, softer
  function cloudTile(kind) {
    const key = `cloud|${kind}`;
    if (tiles.has(key)) return tiles.get(key);
    const N = kind === 'cloud' ? 512 : 256;
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d'); const img = g.createImageData(N, N);
    const sm = (x) => x * x * (3 - 2 * x);
    // The same corners serve many pixels. Keep their full precision until the tile is drawn.
    const corners = [3, 6, 12, 24, 48].map((G, i) => {
      const grid = new Float64Array(G * G);
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) grid[y * G + x] = h(x * 57.31 + y * 131.7 + (i + 1) * 17.3);
      return grid;
    });
    const oct = (G, salt, x, y) => {
      const fx = (x / N) * G; const fy = (y / N) * G; const i = Math.floor(fx); const j = Math.floor(fy); const u = sm(fx - i); const w = sm(fy - j);
      const grid = corners[salt - 1];
      const v = (a, b) => grid[(b % G) * G + (a % G)];
      const A = v(i, j) * (1 - u) + v(i + 1, j) * u; const B = v(i, j + 1) * (1 - u) + v(i + 1, j + 1) * u;
      return A * (1 - w) + B * w;
    };
    const ss = (a, b, x) => { const q = Math.min(1, Math.max(0, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
    // the noise ranked (0 … 1: how much of the tile lies below it), so how much of it is cloud is said exactly
    const vals = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) vals[y * N + x] = 0.5 * oct(3, 1, x, y) + 0.25 * oct(6, 2, x, y) + 0.13 * oct(12, 3, x, y) + 0.07 * oct(24, 4, x, y) + 0.05 * oct(48, 5, x, y);
    const sorted = vals.slice().sort();
    const rank = (v) => { let lo = 0; let hi2 = sorted.length - 1; while (lo < hi2) { const mid = (lo + hi2) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi2 = mid; } return lo / sorted.length; };
    for (let i = 0; i < N * N; i++) {
      const r = rank(vals[i]);
      const a = kind === 'cloud' ? ss(0.52, 0.7, r) * (0.72 + 0.28 * ss(0.72, 0.93, r)) : ss(0.42, 0.95, r) ** 1.5; // (cloud: about 40 % of the sky; fog: banks over about half, thin at their edges)
      const o = i * 4;
      img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    tiles.set(key, c);
    return c;
  }
  // a texture in one colour (its alpha kept)
  const tints = new WeakMap(); // tile -> Map(colour -> tinted canvas)
  function tinted(tile, color) {
    let byColor = tints.get(tile);
    if (!byColor) { byColor = new Map(); tints.set(tile, byColor); }
    const had = lruGet(byColor, color); if (had) return had;
    const c = document.createElement('canvas'); c.width = tile.width; c.height = tile.height;
    const g = c.getContext('2d');
    g.drawImage(tile, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    return lruSet(byColor, color, c, 48);
  }

  // =====================================================================
  // 4.9: soft light masks. A light shaft and a window light carry a picture of where their light falls; the dark is
  // cut away with it, so their sides fade smoothly instead of the hard steps of clipped shapes.
  //   L.mask = { img, ang, u0, v0, len, wid }: drawn turned by ang around the light's point, from (u0, v0), len × wid
  // =====================================================================
  const smoothstep = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  function alphaSprite(key, w, hgt, fn) {
    if (tiles.has(key)) return tiles.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = hgt;
    const g = c.getContext('2d');
    const im = g.createImageData(w, hgt);
    for (let j = 0; j < hgt; j++) {
      for (let i = 0; i < w; i++) {
        const o = (j * w + i) * 4;
        im.data[o] = im.data[o + 1] = im.data[o + 2] = 255;
        im.data[o + 3] = Math.round(255 * Math.min(1, Math.max(0, fn((i + 0.5) / w, ((j + 0.5) / hgt) * 2 - 1))));
      }
    }
    g.putImageData(im, 0, 0);
    tiles.set(key, c);
    return c;
  }
  // a light shaft: u along it (0 where it comes in, 1 = 4.5 sizes on), v across (-1..1 = SHAFT_V sizes either side)
  const SHAFT_V = 1.2;
  const shaftHalf = (u) => 0.42 + 0.12 * u; // half its width in sizes, a little wider further on
  // where it lights the dark: a soft start, soft sides, fading out along its length
  const shaftCut = () => alphaSprite('shaft|cut', 256, 128, (u, v) => {
    const hw = shaftHalf(u); const d = Math.abs(v) * SHAFT_V;
    return smoothstep(0, 0.07, u) * (1 - smoothstep(0.4, 1, u)) ** 0.7 * (1 - smoothstep(hw * 0.62, hw * 1.5, d));
  });
  // its haze in the air: brightest where it comes in, thinning out
  const HAZE = [[0, 0.9], [0.12, 0.75], [0.6, 0.35], [1, 0]];
  const hazeAlong = (u) => { for (let i = 1; i < HAZE.length; i++) if (u <= HAZE[i][0]) { const [u0, a0] = HAZE[i - 1]; const [u1, a1] = HAZE[i]; return a0 + ((u - u0) / (u1 - u0)) * (a1 - a0); } return 0; };
  const shaftHaze = () => alphaSprite('shaft|haze', 256, 128, (u, v) => smoothstep(0, 0.05, u) * hazeAlong(u) * (1 - smoothstep(0, shaftHalf(u) * 2, Math.abs(v) * SHAFT_V)));

  // ---- window light ----
  const WINDOW_COLOR = '#ffe7b8';
  const WINDOW_ANGLE = 60;
  const winShape = (id) => FXDATA.WINDOW_SHAPES.find((x) => x.id === id) || FXDATA.WINDOW_SHAPES.find((x) => x.id === 'arched');
  const winGrid = (id) => FXDATA.WINDOW_GRIDS.find((x) => x.id === id) || FXDATA.WINDOW_GRIDS.find((x) => x.id === 'cross');
  // the window's outline; x runs from the sill (x0) to its top (x0 + NX), the way the light reaches into the room, y across
  function windowPath(g, id, x0, y0, NX, NY) {
    if (id === 'round') { g.ellipse(x0 + NX / 2, y0 + NY / 2, NX / 2, NY / 2, 0, 0, TAU); return; }
    if (id === 'arched') {
      const R = NY / 2; const xs = x0 + NX - R;
      g.moveTo(x0, y0); g.lineTo(xs, y0); g.arc(xs, y0 + R, R, -Math.PI / 2, Math.PI / 2); g.lineTo(x0, y0 + NY); g.closePath(); return;
    }
    if (id === 'gothic') {
      const Ha = NY * 0.95; const xs = x0 + NX - Ha;
      g.moveTo(x0, y0); g.lineTo(xs, y0);
      g.bezierCurveTo(xs + Ha * 0.55, y0, xs + Ha * 0.92, y0 + NY * 0.28, x0 + NX, y0 + NY / 2);
      g.bezierCurveTo(xs + Ha * 0.92, y0 + NY * 0.72, xs + Ha * 0.55, y0 + NY, xs, y0 + NY);
      g.lineTo(x0, y0 + NY); g.closePath(); return;
    }
    g.rect(x0, y0, NX, NY);
  }
  // the pictures of one kind of window: patch (the light on the floor, the bars' shadows soft), soft (its glow),
  // cut (what it takes out of the dark: the patch and some light around it), look (how lit each spot is, for the dust)
  function windowSprites(shapeId, gridId) {
    const S = winShape(shapeId); const G = winGrid(gridId);
    const key = `win|${S.id}|${G.id}`;
    if (tiles.has(key)) return tiles.get(key);
    const NX = 200; const NY = Math.round((NX * S.w) / S.h); const P = Math.round(Math.max(NX, NY) * 0.28);
    const W = NX + 2 * P; const H = NY + 2 * P;
    const blank = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    const raw = blank(); const g = raw.getContext('2d');
    g.fillStyle = '#fff';
    g.beginPath(); windowPath(g, S.id, P, P, NX, NY); g.fill();
    // the bars: cut out of the light
    g.globalCompositeOperation = 'destination-out';
    g.strokeStyle = '#000'; g.lineCap = 'square';
    g.lineWidth = Math.max(2, Math.min(NX, NY) * (G.thin ? 0.028 : 0.05));
    g.beginPath();
    if (G.diamond) { // leaded diamonds, taller than wide
      const dy = NY / 3.2; const dx = dy * 1.5;
      for (let k = -Math.ceil(NY / dy) - 1; k <= Math.ceil(NX / dx) + Math.ceil(NY / dy) + 1; k++) {
        const ya = -4; const yb = NY + 4;
        g.moveTo(P + (k + 0.5 - ya / dy) * dx, P + ya); g.lineTo(P + (k + 0.5 - yb / dy) * dx, P + yb);
        g.moveTo(P + (k + 0.5 + ya / dy) * dx, P + ya); g.lineTo(P + (k + 0.5 + yb / dy) * dx, P + yb);
      }
    } else {
      // a wide window gets its panes the other way round, so they stay upright
      const cols = S.w > S.h ? G.rows : G.cols; const rows = S.w > S.h ? G.cols : G.rows;
      for (let k = 1; k < cols; k++) { const y = P + (NY * k) / cols; g.moveTo(P - 4, y); g.lineTo(P + NX + 4, y); }
      for (let k = 1; k < rows; k++) { const x = P + (NX * k) / rows; g.moveTo(x, P - 4); g.lineTo(x, P + NY + 4); }
    }
    g.stroke();
    const blurred = (px) => { const c = blank(); const x = c.getContext('2d'); x.filter = `blur(${px}px)`; x.drawImage(raw, 0, 0); x.filter = 'none'; return c; };
    const patch = blurred(Math.max(1, Math.min(NX, NY) * 0.022));
    const soft = blurred(Math.min(NX, NY) * 0.12);
    const cut = blank(); // in the dark: the patch, and the light it throws back into the room around it
    { const x = cut.getContext('2d'); x.globalAlpha = 0.6; x.drawImage(soft, 0, 0); x.globalAlpha = 1; x.drawImage(patch, 0, 0); }
    const N = 40; const look = new Float32Array(N * N);
    {
      const c = document.createElement('canvas'); c.width = N; c.height = N;
      const x = c.getContext('2d'); x.drawImage(patch, P, P, NX, NY, 0, 0, N, N);
      const d = x.getImageData(0, 0, N, N).data;
      for (let i = 0; i < N * N; i++) look[i] = d[i * 4 + 3] / 255;
    }
    const out = { raw, patch, soft, cut, look, N, NX, NY, P, W, H, padX: P / NX, padY: P / NY };
    tiles.set(key, out);
    return out;
  }
  // the window and its bars as a little upright picture, for the effect's options (a data URL)
  const winIcons = new Map();
  function windowIcon(shapeId, gridId) {
    const S = winShape(shapeId); const G = winGrid(gridId);
    const key = `${S.id}|${G.id}`;
    if (winIcons.has(key)) return winIcons.get(key);
    const sp = windowSprites(S.id, G.id);
    const Z = 64; const c = document.createElement('canvas'); c.width = c.height = Z;
    const g = c.getContext('2d');
    const k = (Z * 0.84) / Math.max(sp.NX, sp.NY);
    g.translate(Z / 2, Z / 2); g.rotate(-Math.PI / 2); // the top of the window up
    g.drawImage(tinted(sp.raw, '#ffd98a'), -(sp.NX / 2 + sp.P) * k, -(sp.NY / 2 + sp.P) * k, sp.W * k, sp.H * k);
    const url = c.toDataURL();
    winIcons.set(key, url);
    return url;
  }
  // where a window's light lies, in its own turned frame: it starts a little way from the window and reaches
  // h × stretch along the light; wd across
  function windowRect(fx, r, sp) {
    const S = winShape(fx.shape);
    const st = Math.min(3, Math.max(1, fx.stretch ?? 1.5));
    const wd = S.w * r; const hp = S.h * r * st; const u0 = r * 0.2 * st;
    return { u0, hp, wd, x: u0 - sp.padX * hp, y: -wd / 2 - sp.padY * wd, w: hp * (1 + 2 * sp.padX), h: wd * (1 + 2 * sp.padY) };
  }
  // the mask a light shaft or a window light lights a dark map with (r: its size in map inches)
  function lightMask(f, r) {
    if (f.preset === 'shaft') return { img: shaftCut(), ang: ((f.angle ?? 35) * Math.PI) / 180, u0: 0, v0: -r * SHAFT_V, len: r * 4.5, wid: 2 * r * SHAFT_V, reach: r * 4.5 };
    if (f.preset === 'window') {
      const sp = windowSprites(f.shape, f.grid); const R = windowRect(f, r, sp);
      return { img: sp.cut, ang: ((f.angle ?? WINDOW_ANGLE) * Math.PI) / 180, u0: R.x, v0: R.y, len: R.w, wid: R.h, reach: R.u0 + R.hp };
    }
    return null;
  }
  function drawMask(ctx, L, img, a) {
    if (a <= 0.004) return;
    const M = L.mask;
    ctx.save();
    ctx.translate(L.x, L.y); ctx.rotate(M.ang);
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(img, M.u0, M.v0, M.len, M.wid);
    ctx.restore();
  }
  // a pattern laid over the map: tileIn inches per tile, moved by (ox, oy) inches, turned by rot degrees,
  // stretched sx times along its turned x axis
  // K2 (open point): one pattern per tile and canvas, made once; only its transform changes from frame to frame. (A new
  // pattern each call uploads the tile again, 2 to 4 times per painted area and frame: what froze the GM screen once.)
  // Safe because the tiles never change once made, and every caller sets it as the fill right before filling.
  const pats = new WeakMap(); // tile -> WeakMap(context -> pattern)
  const darkPats = new WeakMap(); // tile -> WeakMap(context -> the two patterns of Magical darkness)
  function patternAt(g, tile, m, tileIn, ox, oy, rot = 0, sx = 1) {
    let byG = pats.get(tile); if (!byG) { byG = new WeakMap(); pats.set(tile, byG); }
    let pat = byG.get(g); if (!pat) { pat = g.createPattern(tile, 'repeat'); byG.set(g, pat); }
    const k = (m.a * tileIn) / tile.width;
    // only the offset within one tile matters. Animation time is large (millions of seconds), and an
    // unwrapped offset loses so much precision on the graphics card that the texture turns into blocks
    const r = (rot * Math.PI) / 180; const c = Math.cos(r); const s = Math.sin(r);
    let u = ox * c + oy * s; let v = -ox * s + oy * c;
    const pu = tileIn * sx;
    u -= Math.floor(u / pu) * pu; v -= Math.floor(v / tileIn) * tileIn;
    pat.setTransform(new DOMMatrix().translateSelf(m.e + (u * c - v * s) * m.a, m.f + (u * s + v * c) * m.a).rotateSelf(rot).scaleSelf(k * sx, k));
    return pat;
  }
  // water: a tint for depth, two drifting nets of caustic light and a few glints
  function waterBody(ctx, fx, t, opt = {}) {
    const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
    const I = fx.intensity ?? 1; const C = fx.color || null;
    const deep = C || '#2f8fbf'; const hi = C ? mix(C, '#ffffff', 0.7) : '#c9f1ff';
    const B = regionBox(ctx, fx, 0.4);
    if (!B) return;
    const sc = scratch(0, W, H, B);
    const g = sc.g;
    g.fillStyle = rgba(deep, 0.26 * I * (opt.tint ?? 1));
    g.fillRect(B.x, B.y, B.w, B.h);
    const tile = causticTile(hi);
    const size = (opt.angle != null ? 1.7 : 2.6) / Math.min(2.5, Math.max(0.4, fx.density ?? 1));
    const flow = opt.flow || [0, 0];
    const ang = opt.angle ?? null; const sx = opt.stretch || 1; // flowing water: the light lies stretched along the flow
    const still = ang == null ? 1 : 0.25; // a river barely drifts sideways
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = Math.min(1, (detail ? 0.42 : 0.68) * I * (opt.caustics ?? 1));
    g.fillStyle = patternAt(g, tile, m, size, t * 0.11 * still + flow[0] * t, t * 0.05 * still + flow[1] * t, ang ?? 0, sx);
    g.fillRect(B.x, B.y, B.w, B.h);
    if (!detail) { stamp(ctx, sc, regionMask(ctx, fx, 0.3)); return; }
    g.globalAlpha = Math.min(1, 0.32 * I * (opt.caustics ?? 1));
    g.fillStyle = patternAt(g, tile, m, size * 1.37, -t * 0.08 * still + flow[0] * t * 0.8, t * 0.1 * still + flow[1] * t * 0.8, ang == null ? 33 : ang + 7, sx * 0.9);
    g.fillRect(B.x, B.y, B.w, B.h);
    stamp(ctx, sc, regionMask(ctx, fx, 0.3));
  }
  // ---------- strokes as smooth curves ----------
  // A hand-painted stroke wobbles and turns in small corners. Things that travel along it (river streaks,
  // surf fronts) follow an evenly spaced, smoothed copy instead, so they turn gradually instead of snapping.
  const smoothCache = new Map(); // area id + stroke -> { sig, f }
  function smoothLine(st, key) {
    const p = st.pts;
    const sig = `${p.length}|${st.r}|${p[0]},${p[1]}|${p[p.length - 2]},${p[p.length - 1]}`;
    const hit = smoothCache.get(key);
    if (hit && hit.sig === sig) return hit.f;
    // evenly spaced points
    const step = Math.max(0.06, Math.min(0.25, st.r * 0.15));
    const P = [[p[0], p[1]]];
    let carry = 0;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2]; const ay = p[i - 1]; const bx = p[i]; const by = p[i + 1];
      const d = Math.hypot(bx - ax, by - ay);
      if (!(d > 0)) continue;
      let k = step - carry;
      for (; k <= d; k += step) P.push([ax + ((bx - ax) * k) / d, ay + ((by - ay) * k) / d]);
      carry = d - (k - step);
    }
    const lx = p[p.length - 2]; const ly = p[p.length - 1]; const lp = P[P.length - 1];
    if (P.length < 2 || Math.hypot(lx - lp[0], ly - lp[1]) > step * 0.3) P.push([lx, ly]);
    // two moving averages over about the brush radius; the ends stay where they were painted
    const w = Math.max(1, Math.round((st.r * 0.9) / step));
    let Q = P;
    for (let pass = 0; pass < 2; pass++) {
      const n = Q.length; const out = new Array(n);
      for (let i = 0; i < n; i++) {
        const k = Math.min(w, i, n - 1 - i);
        let x = 0; let y = 0;
        for (let j = i - k; j <= i + k; j++) { x += Q[j][0]; y += Q[j][1]; }
        out[i] = [x / (2 * k + 1), y / (2 * k + 1)];
      }
      Q = out;
    }
    const L = [0];
    for (let i = 1; i < Q.length; i++) L.push(L[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
    const T = Q.map((_, i) => {
      const a = Q[Math.max(0, i - 1)]; const b = Q[Math.min(Q.length - 1, i + 1)];
      const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1;
      return [dx / l, dy / l];
    });
    const f = { st, P: Q, T, L, len: L[L.length - 1] };
    if (smoothCache.size > 300) smoothCache.clear();
    smoothCache.set(key, { sig, f });
    return f;
  }
  function flowLines(fx) {
    // (Beta 3.41) a box or a round flows along the line through its middle (the way it was dragged), not round its outline
    return (fx.strokes || []).map((st, i) => (st.cut || st.nm ? null : st.poly ? (st.line ? smoothLine({ sid: st.sid, r: st.lr, pts: st.line }, `${fx.id}|${st.sid || i}`) : null) : st.pts.length >= 4 ? smoothLine(st, `${fx.id}|${st.sid || i}`) : null)).filter((f) => f && f.len > 0.05);
  }
  // a point on the curve and its direction, both changing smoothly
  function along(f, d) {
    const L = f.L; const P = f.P; const T = f.T;
    d = clamp(d, 0, f.len);
    let lo = 0; let hi = L.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (L[mid] <= d) lo = mid; else hi = mid; }
    const u = clamp((d - L[lo]) / (L[hi] - L[lo] || 1), 0, 1);
    let dx = T[lo][0] + (T[hi][0] - T[lo][0]) * u; let dy = T[lo][1] + (T[hi][1] - T[lo][1]) * u;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    return { x: P[lo][0] + (P[hi][0] - P[lo][0]) * u, y: P[lo][1] + (P[hi][1] - P[lo][1]) * u, dx, dy };
  }
  // the direction over a stretch of the curve: a wave front spans the whole stroke, so it turns with the average
  function heading(f, d, span) {
    let x = 0; let y = 0;
    for (let i = -4; i <= 4; i++) { const q = along(f, d + (i / 4) * span); x += q.dx; y += q.dy; }
    const l = Math.hypot(x, y) || 1;
    return { dx: x / l, dy: y / l };
  }
  // blood: drawn once into its own canvas (it does not move), except while a fresh stroke spreads
  const bloodCache = new Map();
  // seconds since a stroke was painted (strokes remember when; older files don't, they count as old)
  const strokeAge = (st) => (st.t0 ? Math.max(0, (Date.now() - st.t0) / 1000) : 99);
  // (YF13) the size of the lumps on a painted box's edge: by its smaller side, within limits
  function polyLump(q) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (let i = 0; i < q.length; i += 2) { x0 = Math.min(x0, q[i]); x1 = Math.max(x1, q[i]); y0 = Math.min(y0, q[i + 1]); y1 = Math.max(y1, q[i + 1]); }
    const R = Math.max(0.05, Math.min(x1 - x0, y1 - y0));
    return Math.min(R * 0.07, Math.max(R * 0.03, 25));
  }
  function blood(ctx, fx) {
    const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
    const I = fx.intensity ?? 1; const base = fx.color || '#5d0909';
    const ages = (fx.strokes || []).map(strokeAge);
    const spreading = ages.some((a) => a < 1.7);
    const key = `${W}x${H}|${m.a.toFixed(4)},${m.e.toFixed(1)},${m.f.toFixed(1)}|${strokeSig(fx)}|${base}|${I}|${fx.density ?? 1}`;
    const cached = bloodCache.get(fx.id);
    const B = regionBox(ctx, fx, Math.max(...(fx.strokes || []).map((st) => (st.poly && !st.cut ? polyLump(st.pts) * 1.3 : st.r)), 0.2) * 5.5); // room for the spatter and trails
    if (!B) return;
    if (!spreading && cached && cached.key === key) { drawFlat(ctx, cached.c, B); return; }
    const c = (cached && cached.c) || document.createElement('canvas');
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.setTransform(m);
    const s0 = seedOf(fx.routeSeed || fx.id);
    const dark = mix(base, '#000000', 0.45);
    const drops = Math.min(4, Math.max(0.2, fx.density ?? 1));
    (fx.strokes || []).forEach((st, si) => {
      // (Beta 3.41) what was erased goes, with a clean edge; a box or a round is a pool of that shape, its dots the lumps in it
      if (st.cut) { g.globalAlpha = 1; g.fillStyle = g.strokeStyle = '#000'; g.lineCap = g.lineJoin = 'round'; drawStrokes(g, [st], 0); return; }
      if (st.poly) {
        const S = fx.strokes; const q = st.pts; let any = false;
        // (YF13) a painted box or round: its edge broken by lumps and bites, splatter round it, the inside uneven
        let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
        for (let i = 0; i < q.length; i += 2) { x0 = Math.min(x0, q[i]); x1 = Math.max(x1, q[i]); y0 = Math.min(y0, q[i + 1]); y1 = Math.max(y1, q[i + 1]); }
        const e = polyLump(q); // (the size of a lump)
        const ps = s0 + si * 97 + (st.sid ? seedOf(String(st.sid)) : 0);
        const rim = []; // points along the outline, a lump apart, with the way out
        let cx = 0; let cy = 0; for (let i = 0; i < q.length; i += 2) { cx += q[i]; cy += q[i + 1]; } cx /= q.length / 2; cy /= q.length / 2;
        for (let i = 0; i < q.length; i += 2) {
          const ax = q[i]; const ay = q[i + 1]; const bx = q[(i + 2) % q.length]; const by = q[(i + 3) % q.length];
          const d = Math.hypot(bx - ax, by - ay); if (!d) continue;
          let nx = (by - ay) / d; let ny = -(bx - ax) / d;
          if ((ax + bx) / 2 * nx + (ay + by) / 2 * ny < cx * nx + cy * ny) { nx = -nx; ny = -ny; }
          for (let k = 0; k < d; k += e) rim.push([ax + ((bx - ax) * k) / d, ay + ((by - ay) * k) / d, nx, ny]);
        }
        g.globalAlpha = Math.min(1, 0.92 * I); g.fillStyle = g.strokeStyle = base; g.lineJoin = 'round'; drawStrokes(g, [st], 0);
        g.beginPath();
        rim.forEach(([x, y, nx, ny], j) => { // lumps bulging out of the edge, a few short runs further
          const w = h(ps + j * 3.7); if (w < 0.35) return;
          const rr = e * (0.5 + 0.9 * w ** 2); const o = rr * (0.1 + 0.5 * h(ps + j * 5.1));
          g.moveTo(x + nx * o + rr, y + ny * o); g.arc(x + nx * o, y + ny * o, rr, 0, TAU);
          if (h(ps + j * 7.9) < 0.12) { const l = e * (1.2 + 1.6 * h(ps + j * 8.3)); const ex = x + nx * (rr + l * 0.5); const ey = y + ny * (rr + l * 0.5); const a = Math.atan2(ny, nx); g.moveTo(ex + Math.cos(a) * l * 0.5, ey + Math.sin(a) * l * 0.5); g.ellipse(ex, ey, l * 0.5, rr * 0.3, a, 0, TAU); }
        });
        // spatter round it: drops of every size, thinning out away from the edge
        const nsp = Math.round(rim.length * 1.6 * drops);
        for (let k = 0; k < nsp; k++) {
          const [x, y, nx, ny] = rim[Math.floor(h(ps + k * 9.7 + 0.3) * rim.length)] || [cx, cy, 0, 0];
          const d = e * (1.4 + 5 * h(ps + k * 11.3 + 0.1) ** 1.8); const sx = (h(ps + k * 13.1) - 0.5) * e * 2;
          const dr = Math.max(0.01, e * (0.05 + 0.4 * h(ps + k * 15.7) ** 3));
          const ex = x + nx * d - ny * sx; const ey = y + ny * d + nx * sx;
          g.moveTo(ex + dr, ey); g.arc(ex, ey, dr, 0, TAU);
        }
        g.fill();
        g.save(); // bites out of the edge, so it is not a clean line where the lumps leave gaps
        g.globalCompositeOperation = 'destination-out';
        g.beginPath();
        rim.forEach(([x, y, nx, ny], j) => { if (h(ps + j * 17.3) > 0.22) return; const rr = e * (0.35 + 0.5 * h(ps + j * 19.1)); g.moveTo(x - nx * rr * 0.2 + rr, y - ny * rr * 0.2); g.arc(x - nx * rr * 0.2, y - ny * rr * 0.2, rr, 0, TAU); });
        g.fill();
        g.restore();
        // (darker where it is deep: soft patches at some of its dots and over the whole inside, kept inside its outline)
        g.save();
        g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.closePath(); g.clip();
        g.globalAlpha = Math.min(1, 0.55 * I); g.fillStyle = dark; g.filter = `blur(${Math.max(1, Math.max(0.16, e * 0.6) * m.a).toFixed(1)}px)`;
        g.beginPath();
        for (let j = si + 1; j < S.length && S[j].nm; j++) {
          const d = S[j]; const sd = s0 + si * 97 + j * 3.1; if (h(sd) < 0.3) continue;
          const rr = d.r * (0.35 + 0.5 * h(sd + 1.7)); const x = d.pts[0] + (h(sd + 2.9) - 0.5) * d.r * 0.8; const y = d.pts[1] + (h(sd + 4.3) - 0.5) * d.r * 0.8;
          g.moveTo(x + rr, y); g.arc(x, y, rr, 0, TAU); any = true;
        }
        const np = Math.min(60, Math.round(((x1 - x0) * (y1 - y0)) / (e * e * 9)) + 2);
        for (let k = 0; k < np; k++) {
          const rr = e * (0.8 + 2.2 * h(ps + k * 21.1)); const x = x0 + (x1 - x0) * h(ps + k * 23.9); const y = y0 + (y1 - y0) * h(ps + k * 25.3);
          if (h(ps + k * 27.7) < 0.4) continue;
          g.moveTo(x + rr, y); g.arc(x, y, rr, 0, TAU); any = true;
        }
        if (any) g.fill();
        g.globalAlpha = Math.min(1, 0.07 * I); g.fillStyle = '#ffffff'; // a wet sheen here and there
        g.beginPath();
        for (let k = 0; k < Math.ceil(np / 4); k++) { const x = x0 + (x1 - x0) * h(ps + k * 31.3); const y = y0 + (y1 - y0) * h(ps + k * 33.7); g.moveTo(x + e * 1.6, y); g.ellipse(x, y, e * 1.6, e * 0.6, -0.6, 0, TAU); }
        g.fill();
        g.filter = 'none';
        g.restore();
        return;
      }
      if (st.nm) return; // (a shape's dots: drawn with it, above)
      const grow = ages[si] >= 1.6 ? 1 : 1 - (1 - Math.min(1, ages[si] / 1.6)) ** 2; // spreads out when freshly painted
      const r = st.r * (0.35 + 0.65 * grow);
      // points along the stroke, a little apart
      const pts = [];
      const step = Math.max(0.05, st.r * 0.35);
      for (let i = 0; i < st.pts.length; i += 2) {
        const x = st.pts[i]; const y = st.pts[i + 1];
        if (i >= 2) {
          const px = st.pts[i - 2]; const py = st.pts[i - 1]; const d = Math.hypot(x - px, y - py);
          for (let k = step; k < d; k += step) pts.push([px + ((x - px) * k) / d, py + ((y - py) * k) / d]);
        }
        pts.push([x, y]);
      }
      const ss = s0 + si * 97 + (st.sid ? seedOf(String(st.sid)) : 0);
      // the pool (Beta 2.4): its width wanders along the stroke (thick, thin, sometimes breaking up into drops),
      // it drifts to the sides, lumps bulge out and short runs reach out of the edge, so it never reads as a tube
      const vn = (x, sd) => { const i = Math.floor(x); const f = x - i; const u = f * f * (3 - 2 * f); return h(sd + i * 1.37) * (1 - u) + h(sd + (i + 1) * 1.37) * u; };
      const discs = []; // [x, y, radius] of the pool
      let along = 0;
      pts.forEach(([x, y], j) => {
        if (j) along += Math.hypot(x - pts[j - 1][0], y - pts[j - 1][1]);
        const a = pts[Math.max(0, j - 1)]; const b = pts[Math.min(pts.length - 1, j + 1)];
        const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; const tx = (b[0] - a[0]) / tl; const ty = (b[1] - a[1]) / tl;
        const k = along / (st.r * 2);
        const thick = vn(k, ss + 1.1) * 0.75 + vn(k * 2.7, ss + 5.3) * 0.25;
        const off = (vn(k * 1.3, ss + 2.9) - 0.5) * r * 0.8;
        const cx = x - ty * off; const cy = y + tx * off;
        if (pts.length > 3 && thick < 0.3) { // here it breaks up into a few drops
          if (h(ss + j * 2.1) < 0.55) discs.push([cx + (h(ss + j * 4.3) - 0.5) * r * 0.6, cy + (h(ss + j * 6.1) - 0.5) * r * 0.6, r * (0.1 + 0.22 * h(ss + j * 8.9))]);
          return;
        }
        discs.push([cx, cy, r * (0.2 + 1.1 * thick ** 1.6) * (0.85 + 0.3 * h(ss + j * 3.1))]);
      });
      // lumps bulging out (a single dab gets several, so it is never a round ball)
      const base0 = discs.slice();
      base0.forEach(([x, y, rr], j) => {
        const nl = pts.length <= 3 ? 5 + Math.floor(h(ss + j) * 4) : h(ss + j * 4.7) < 0.22 ? 1 + Math.floor(h(ss + j * 5.9) * 2) : 0;
        for (let q = 0; q < nl; q++) {
          const a = h(ss + j * 7.1 + q * 2.7) * TAU; const d = rr * (0.45 + 0.5 * h(ss + j * 9.3 + q));
          discs.push([x + Math.cos(a) * d, y + Math.sin(a) * d, rr * (0.25 + 0.45 * h(ss + j * 3.7 + q * 1.9))]);
        }
      });
      g.globalAlpha = Math.min(1, 0.92 * I);
      g.fillStyle = base;
      g.beginPath();
      for (const [x, y, rr] of discs) { g.moveTo(x + rr, y); g.arc(x, y, rr, 0, TAU); }
      // short runs reaching out of the edge
      discs.forEach(([x, y, rr], j) => {
        if (rr < r * 0.25 || h(ss + j * 12.7) > 0.35) return;
        const a = h(ss + j * 14.3) * TAU; const len = rr * (0.3 + 0.5 * h(ss + j * 15.1)); const w = rr * (0.07 + 0.1 * h(ss + j * 16.7));
        const ex = x + Math.cos(a) * (rr * 0.9 + len * 0.5); const ey = y + Math.sin(a) * (rr * 0.9 + len * 0.5);
        g.moveTo(ex + Math.cos(a) * len * 0.5, ey + Math.sin(a) * len * 0.5); g.ellipse(ex, ey, len * 0.5 + w, w, a, 0, TAU);
      });
      g.fill();
      g.globalAlpha = Math.min(1, 0.5 * I);
      g.fillStyle = dark;
      g.filter = `blur(${Math.max(1, r * 0.3 * m.a).toFixed(1)}px)`; // a soft darker middle where it is deep
      g.beginPath();
      for (const [x, y, rr] of discs) { if (rr < r * 0.3) continue; const dr = rr * 0.5; g.moveTo(x + dr, y); g.arc(x, y, dr, 0, TAU); }
      g.fill();
      g.filter = 'none';
      if (grow > 0.5) { // drops of every size around it, and a few trails of drops getting smaller
        g.globalAlpha = Math.min(1, 0.9 * I * Math.min(1, (grow - 0.5) * 2));
        g.fillStyle = base;
        g.beginPath();
        pts.forEach(([x, y], j) => {
          const n = Math.floor(h(ss + j * 7.3) * 2.6 * drops);
          for (let q = 0; q < n; q++) {
            const a = h(ss + j * 11.1 + q * 3.3) * TAU; const d = st.r * (0.9 + 1.4 * h(ss + j * 13.7 + q) ** 1.3);
            const dr = st.r * (0.025 + 0.2 * h(ss + j * 17.9 + q) ** 3);
            const ex = x + Math.cos(a) * d; const ey = y + Math.sin(a) * d;
            g.moveTo(ex + dr * 1.4, ey); g.ellipse(ex, ey, dr * (1 + 0.6 * h(ss + j * 19.3 + q)), dr, a, 0, TAU);
          }
        });
        const trails = Math.max(1, Math.round((1 + pts.length / 6) * Math.min(2, drops)));
        for (let q = 0; q < trails; q++) {
          const [x, y] = pts[Math.floor(h(ss + q * 21.7) * pts.length)];
          const a = h(ss + q * 23.3) * TAU; const curve = (h(ss + q * 25.1) - 0.5) * 0.5;
          let d = st.r * (0.8 + 0.4 * h(ss + q * 27.9)); let dr = st.r * (0.08 + 0.1 * h(ss + q * 29.3));
          const nd = 4 + Math.floor(h(ss + q * 31.1) * 6);
          for (let k = 0; k < nd && dr > 0.008 && d < st.r * 5; k++) {
            const ak = a + curve * k * 0.3;
            const ex = x + Math.cos(ak) * d; const ey = y + Math.sin(ak) * d;
            g.moveTo(ex + dr, ey); g.arc(ex, ey, dr, 0, TAU);
            d += dr * 2 + st.r * (0.12 + 0.25 * h(ss + q * 33 + k));
            dr *= 0.68 + 0.2 * h(ss + q * 35 + k);
          }
        }
        g.fill();
      }
      // fine spatter: many tiny drops further out, some drawn out into a tail pointing away from the pool.
      // It lands at once (only the pool spreads) and Amount sets how much there is.
      const spat = Math.round((14 + pts.length * 4) * drops);
      g.globalAlpha = Math.min(1, 0.95 * I * Math.min(1, ages[si] / 0.2));
      g.fillStyle = base;
      g.beginPath();
      for (let q = 0; q < spat; q++) {
        const [x, y] = pts[Math.floor(h(ss + q * 5.3 + 0.7) * pts.length)];
        const a = h(ss + q * 7.7 + 0.3) * TAU;
        const d = st.r * (0.95 + 2.3 * h(ss + q * 9.1 + 0.1) ** 1.6);
        const dr = Math.max(0.01, st.r * (0.012 + 0.09 * h(ss + q * 3.9 + 0.9) ** 3));
        const cx = x + Math.cos(a) * d; const cy = y + Math.sin(a) * d;
        if (h(ss + q * 2.3 + 0.5) < 0.4) { // a tail: the drop was still flying outwards when it hit
          const tl = dr * (2.5 + 3.5 * h(ss + q * 6.1 + 0.2));
          g.moveTo(cx + Math.cos(a) * (tl + dr), cy + Math.sin(a) * (tl + dr));
          g.ellipse(cx + Math.cos(a) * tl * 0.5, cy + Math.sin(a) * tl * 0.5, tl * 0.5 + dr, dr * 0.5, a, 0, TAU);
        }
        g.moveTo(cx + dr, cy); g.arc(cx, cy, dr, 0, TAU);
      }
      g.fill();
      // a wet sheen
      g.globalAlpha = Math.min(1, 0.09 * I);
      g.fillStyle = '#ffffff';
      g.filter = `blur(${Math.max(0.5, r * 0.05 * m.a).toFixed(1)}px)`;
      pts.forEach(([x, y], j) => { if (j % 5) return; const rr = r * 0.07; g.beginPath(); g.ellipse(x - r * 0.25, y - r * 0.3, rr * 2.2, rr, -0.6, 0, TAU); g.fill(); });
      g.filter = 'none';
    });
    g.globalAlpha = 1;
    bloodCache.set(fx.id, { key: spreading ? '' : key, c });
    drawFlat(ctx, c, B);
  }
  function drawFlat(ctx, c, B) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(c, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
    ctx.restore();
  }
  // the middle of a painted area (for things that turn around it)
  function centreOf(fx) {
    let x = 0; let y = 0; let n = 0;
    for (const st of fx.strokes || []) if (!st.cut) for (let i = 0; i < st.pts.length; i += 2) { x += st.pts[i]; y += st.pts[i + 1]; n++; }
    return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
  }

  // Beta 3.41: where a painted area's handle sits on the GM screen: its first point that was not erased afterwards
  function anchor(fx) {
    const S = fx.strokes || []; const later = cutsAfter(S); let first = null;
    for (let si = 0; si < S.length; si++) {
      const st = S[si]; if (st.cut) continue;
      for (let i = 0; i + 1 < st.pts.length; i += 2) { const q = { x: st.pts[i], y: st.pts[i + 1] }; if (!first) first = q; if (!inCut(later[si], q.x, q.y)) return q; }
    }
    return first;
  }

  // ---------- Beta 2: helpers for the new painted areas ----------
  // points along the painted strokes, about step × brush radius apart: [x, y, r]
  // C15: the webs of a Webs area (orbs and tangles), made once per shape of the area; drawn each frame
  const webCache = new Map();
  function webShapes(fx, s) {
    const key = `${fx.id}|${strokeSig(fx)}|${fx.density ?? 1}`;
    const hit = lruGet(webCache, key);
    if (hit) return hit;
    const dens = Math.min(3, Math.max(0.3, fx.density ?? 1));
    const out = samples(fx, 0.9).map(([x, y, r], i) => {
      const k = h(s + i * 2.3); const ph = h(s + i * 4.1) * TAU;
      const loose = []; const nl = Math.floor(h(s + i * 6.7) * 3);
      for (let q = 0; q < nl; q++) { const a = h(s + i * 8.3 + q) * TAU; const d = r * (0.6 + 0.3 * h(s + i * 9.1 + q)); loose.push([x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.25 + 0.3 * h(s + i * 10.3 + q)), a]); }
      const spider = h(s + i * 12.7) < 0.35;
      if (h(s + i * 1.9) < 0.4) {
        const R = r * (0.55 + 0.4 * h(s + i * 3.1));
        const cx = x + (h(s + i * 5.3) - 0.5) * r * 0.5; const cy = y + (h(s + i * 7.1) - 0.5) * r * 0.5;
        const ns = 9 + Math.floor(h(s + i * 9.7) * 5);
        const ang = []; for (let q = 0; q < ns; q++) ang.push(((q + (h(s + i * 11 + q) - 0.5) * 0.5) / ns) * TAU);
        const len = ang.map((_, q) => R * (0.75 + 0.35 * h(s + i * 13 + q)));
        return { kind: 'orb', cx, cy, R, ns, ang, len, turns: Math.round(6 * dens), ph, k, loose, spider, home: Math.floor(h(s + i * 14.9) * ns), sx: x, sy: y, sr: r }; // (sx, sy, sr: the dab of the brush this web hangs in, XA8)
      }
      const nst = Math.round((4 + 5 * h(s + i * 15.1)) * dens); const strands = [];
      for (let q = 0; q < nst; q++) {
        const a1 = h(s + i * 17 + q) * TAU; const a2 = a1 + Math.PI + (h(s + i * 19 + q) - 0.5) * 1.6;
        const d1 = r * (0.3 + 0.9 * h(s + i * 21 + q)); const d2 = r * (0.3 + 0.9 * h(s + i * 23 + q));
        strands.push([x + Math.cos(a1) * d1, y + Math.sin(a1) * d1, x + Math.cos(a2) * d2, y + Math.sin(a2) * d2, (h(s + i * 25 + q) - 0.5) * r * 0.35, h(s + i * 27 + q)]);
      }
      return { kind: 'tangle', x, y, r, R: r, strands, ph, k, loose, spider };
    });
    return lruSet(webCache, key, out, 24);
  }
  // XA8 (Glinn, 26 Nov 2026: the spiders popped in and out). An orb web's spider walks between the hub and its hiding
  // place at the rim, on one of the spokes. A spoke can end outside what was painted (a web is up to 1.3 dabs wide),
  // and the web is cut to the painted area: there the spider sat unseen, and came and went at the edge. Now its
  // hiding place is on its spoke, but no further out than the dab of the brush the web hangs in (less the area's
  // soft edge). And it turns round over a moment at each end of its walk; it used to flip at once.
  // cx, cy: the hub as the wind has moved it. Gives where it is, which way it looks, and its hiding place
  function orbSpider(wb, tt, cx = wb.cx, cy = wb.cy) {
    const per = 26 + 14 * wb.k; const u = (((tt + wb.ph * 7) % per) + per) % per / per;
    const walk = u < 0.18 ? u / 0.18 : u < 0.62 ? 1 : u < 0.8 ? 1 - (u - 0.62) / 0.18 : 0; // 0: at its hiding place, 1: on the hub
    let hx = wb.cx + Math.cos(wb.ang[wb.home]) * wb.len[wb.home]; let hy = wb.cy + Math.sin(wb.ang[wb.home]) * wb.len[wb.home];
    if (wb.sr != null) {
      const lim = Math.max(0, wb.sr - 0.35); const d = Math.hypot(hx - wb.sx, hy - wb.sy);
      if (d > lim) { hx = wb.sx + ((hx - wb.sx) * lim) / (d || 1); hy = wb.sy + ((hy - wb.sy) * lim) / (d || 1); }
    }
    const sm = (v) => v * v * (3 - 2 * v);
    const turn = u < 0.58 ? 0 : u < 0.62 ? sm((u - 0.58) / 0.04) : u < 0.96 ? 1 : 1 + sm((u - 0.96) / 0.04); // (half a turn on the hub, the other half at home)
    return { x: hx + (cx - hx) * walk, y: hy + (cy - hy) * walk, a: Math.atan2(cy - hy, cx - hx) + Math.PI * turn, hx, hy, walk };
  }
  function samples(fx, step = 0.5) {
    const out = []; const S = fx.strokes || []; const later = cutsAfter(S);
    S.forEach((st, si) => {
      if (st.poly || st.cut) return; // (an outline: its dots carry it; what was erased carries nothing)
      const p = st.pts; const d0 = Math.max(0.05, st.r * step); const cuts = later[si];
      const put = (x, y) => { if (!inCut(cuts, x, y)) out.push([x, y, st.r, st.nm ? 1 : 0]); }; // (Beta 3.63: the fourth says it is a dot of a Box or a Round)
      for (let i = 0; i < p.length; i += 2) {
        if (i >= 2) {
          const px = p[i - 2]; const py = p[i - 1]; const d = Math.hypot(p[i] - px, p[i + 1] - py);
          for (let k = d0; k < d; k += d0) put(px + ((p[i] - px) * k) / d, py + ((p[i + 1] - py) * k) / d);
        }
        put(p[i], p[i + 1]);
      }
    });
    return out;
  }
  // (Beta 3.63) how big a painted area is, in the units of its strokes (squares when the strokes are in squares): what
  // its strokes cover together, without what was erased, however it was painted (a Box, a Round, one brush line or
  // ten over each other). keep(stroke): which strokes count. Counted on a grid, kept until the strokes change.
  const areaCache = new Map();
  function areaOf(fx, tag = '', keep = null) {
    if (fx.sign && typeof NeonText === 'object') return NeonText.areaOf(fx.sign.q); // (a sign of letters: its four corners)
    const S = fx.strokes || []; const key = `${fx.id}|${tag}`; const sig = `${strokeSig(fx)}|${S.length}`;
    const e = areaCache.get(key); if (e && e.sig === sig) return e.a;
    const later = cutsAfter(S); const use = [];
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    S.forEach((st, i) => {
      if (st.cut || st.nm || !st.pts || (keep && !keep(st))) return; // (a shape's dots lie inside its outline)
      const r = st.poly ? 0 : st.r || 0;
      for (let k = 0; k + 1 < st.pts.length; k += 2) { x0 = Math.min(x0, st.pts[k] - r); x1 = Math.max(x1, st.pts[k] + r); y0 = Math.min(y0, st.pts[k + 1] - r); y1 = Math.max(y1, st.pts[k + 1] + r); }
      use.push([[st], later[i]]);
    });
    let a = 0;
    if (use.length && x1 > x0 && y1 > y0) {
      const step = Math.max(0.2, Math.sqrt(((x1 - x0) * (y1 - y0)) / 30000)); let n = 0;
      for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) if (use.some(([one, cuts]) => inCut(one, x, y) && !inCut(cuts, x, y))) n++;
      a = n * step * step;
    }
    if (areaCache.size > 200) areaCache.clear();
    areaCache.set(key, { sig, a });
    return a;
  }
  // a part of an area that does not move, drawn once into its own small canvas (the box the area covers)
  const flatCache = new Map();
  function flat(ctx, fx, tag, pad, draw) {
    const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
    const B = regionBox(ctx, fx, pad);
    if (!B) return null;
    flatPad.set(fx.id, pad);
    const key = `${W}x${H}|${m.a.toFixed(4)},${m.e.toFixed(1)},${m.f.toFixed(1)}|${B.x},${B.y},${B.w},${B.h}|${strokeSig(fx)}|${fx.color}|${fx.intensity ?? 1}|${fx.density ?? 1}`;
    const id = `${fx.id}|${tag}`;
    let e = flatCache.get(id);
    if (!e || e.key !== key) {
      const c = (e && e.c) || document.createElement('canvas');
      if (c.width !== B.w || c.height !== B.h) { c.width = B.w; c.height = B.h; }
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
      g.clearRect(0, 0, B.w, B.h);
      g.setTransform(m.a, m.b, m.c, m.d, m.e - B.x, m.f - B.y);
      g.lineCap = 'round'; g.lineJoin = 'round';
      draw(g, m, B);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
      if (flatCache.size > 60) flatCache.clear();
      e = { key, c };
      flatCache.set(id, e);
    }
    return { c: e.c, B };
  }
  // the box of the flat canvas being drawn (cutTo needs it inside flat's draw)
  const F0 = (ctx, fx) => regionBox(ctx, fx, flatPad.get(fx.id) ?? 0.4);
  const flatPad = new Map();
  // cut a flat canvas to the painted area (the area's own soft mask)
  function cutTo(g, mask, B) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(mask, B.x, B.y, B.w, B.h, 0, 0, B.w, B.h);
    g.globalCompositeOperation = 'source-over';
  }
  function putFlat(ctx, F, op = 'source-over', alpha = 1, dx = 0, dy = 0) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = op;
    ctx.drawImage(F.c, F.B.x + dx, F.B.y + dy);
    ctx.restore();
  }
  // the way a painted area "flows" (river, wind over grass): the average direction of its strokes
  function flowDir(fx, s) {
    let x = 0; let y = 0;
    for (const f of flowLines(fx)) { const P = f.P; x += P[P.length - 1][0] - P[0][0]; y += P[P.length - 1][1] - P[0][1]; }
    const l = Math.hypot(x, y);
    if (l > 0.3) return [x / l, y / l];
    const a = h(s + 0.77) * TAU;
    return [Math.cos(a), Math.sin(a)];
  }
  // a rainbow film (oil): colour changes with a soft noise, tileable
  function filmTile() {
    if (tiles.has('film')) return tiles.get('film');
    const n = noiseTile();
    const N = n.width;
    const src = n.getContext('2d').getImageData(0, 0, N, N).data;
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d');
    const img = g.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const v = src[i * 4 + 3] / 255;
      const hue = (v * 2.2) % 1; // two turns of the colour wheel across the noise
      const k = (q) => { const x = (q + hue * 6) % 6; return Math.max(0, Math.min(1, Math.abs(x - 3) - 1)); };
      img.data[i * 4] = Math.round(255 * (0.35 + 0.65 * k(0)));
      img.data[i * 4 + 1] = Math.round(255 * (0.35 + 0.65 * k(4)));
      img.data[i * 4 + 2] = Math.round(255 * (0.35 + 0.65 * k(2)));
      img.data[i * 4 + 3] = Math.round(255 * (0.25 + 0.75 * Math.abs(Math.sin(v * 9))));
    }
    g.putImageData(img, 0, 0);
    tiles.set('film', c);
    return c;
  }
  // lights a painted area throws on a dark map (lava, burning ground): points along it, a few inches apart
  function regionLightsRaw(fx) {
    if (fx.preset !== 'lava' && fx.preset !== 'burning' && fx.preset !== 'glow') return [];
    const pts = samples(fx, 1.6);
    const step = Math.max(1, Math.ceil(pts.length / 24));
    const out = [];
    const glowing = fx.preset === 'glow';
    const col = fx.color || (fx.preset === 'lava' ? '#ff6a1a' : glowing ? '#8fe3ff' : '#ff8a2a');
    for (let i = 0; i < pts.length; i += step) {
      const [x, y, r] = pts[i];
      out.push({ x, y, B: r * (glowing ? 0.6 : 0.9), D: r * (glowing ? 1.4 : 1.9) + (glowing ? 0.6 : 1.2), color: col, sat: glowing ? 0.65 : 0.45, flicker: fx.preset === 'burning', strength: Math.min(1, (fx.intensity ?? 1) * (glowing ? 0.5 : 0.85)), s: seedOf(fx.routeSeed || fx.id) + i });
    }
    return out;
  }

  // 4.5: a painted area is drawn in grid squares: its ripples, cracks, glints and soft edges shrink and grow
  // with the map's grid (k: the size of one square), the way placed effects do. The strokes are scaled down
  // into squares once (cached) and the canvas scaled up by k.
  const unitStrokes = new WeakMap();
  function inSquares(fx, k) {
    if (!(k > 0) || Math.abs(k - 1) < 1e-6 || !fx.strokes) return fx;
    const sig = strokeSig(fx);
    let e = unitStrokes.get(fx.strokes);
    if (!e || e.k !== k || e.sig !== sig) {
      e = { k, sig, strokes: fx.strokes.map((st) => ({ ...st, r: st.r / k, pts: st.pts.map((v) => v / k), ...(st.line ? { line: st.line.map((v) => v / k), lr: st.lr / k } : {}) })) };
      unitStrokes.set(fx.strokes, e);
    }
    return { ...fx, strokes: e.strokes };
  }
  function region(ctx, fx, t, k = 1) {
    if (fx.preset === 'neon') { if (typeof Neon === 'object') Neon.sign(ctx, fx, t, k); return; } // (6 Dec 2026: neon.js)
    const origin = fx.routeOrigin;
    if (origin) {
      const { x, y, strokes } = origin;
      ctx.save();
      const cx = RISE.cx, cy = RISE.cy;
      try {
        ctx.translate(x, y);
        if (RISE.on) { RISE.cx -= x; RISE.cy -= y; }
        return region(ctx, { ...fx, strokes, routeOrigin: null }, t, k);
      } finally {
        ctx.restore();
        if (RISE.on) { RISE.cx = cx; RISE.cy = cy; }
      }
    }
    const u = inSquares(fx, k);
    if (u === fx) { regionRaw(ctx, fx, t); return; }
    ctx.save();
    ctx.scale(k, k);
    const on = RISE.on; if (on) { RISE.cx /= k; RISE.cy /= k; RISE.eye /= k; } // (the table's eye in squares too, point 14)
    try { regionRaw(ctx, u, t); } finally { ctx.restore(); if (on) { RISE.cx *= k; RISE.cy *= k; RISE.eye *= k; } }
  }
  function regionLights(fx, k = 1) {
    const u = inSquares(fx, k);
    const out = regionLightsRaw(u);
    if (u !== fx) for (const L of out) { L.x *= k; L.y *= k; L.B *= k; L.D *= k; }
    return out;
  }
  function regionRaw(ctx, fx, t) {
    const pts = []; const later = cutsAfter(fx.strokes || []);
    (fx.strokes || []).forEach((st, si) => { if (!st.poly && !st.cut) for (let i = 0; i < st.pts.length; i += 2) if (!inCut(later[si], st.pts[i], st.pts[i + 1])) pts.push([st.pts[i], st.pts[i + 1], st.r]); });
    if (!pts.length) return;
    const s = seedOf(fx.routeSeed || fx.id);
    const I = fx.intensity ?? 1;
    const C = fx.color || null;
    const tIn = t; t = FXDATA.phaseT(fx, t); // (M2)
    const n = Math.min(160, count(8 + pts.length * 2, fx));
    const at = (i, salt) => {
      const p = pts[Math.floor(h(s + i * 13 + salt) * pts.length)];
      const a = h(s + i * 17 + salt) * TAU; const d = Math.sqrt(h(s + i * 19 + salt)) * p[2];
      return [p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d, p[2]];
    };
    switch (fx.preset) {
      case 'mist': { // drifting wisps and slow puffs, kept to the painted area
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const col = C || '#dfe4ec';
        const B = regionBox(ctx, fx, 0.9);
        if (!B) break;
        const sc = scratch(0, W, H, B); const g = sc.g;
        const a0 = h(s + 0.5) * TAU; const wx = Math.cos(a0); const wy = Math.sin(a0); // the way this mist drifts
        const tn = tinted(noiseTile(), col);
        // two layers of wisps drifting at different speeds and angles; only where both are thick is the mist
        // thick, so its shape keeps changing instead of sliding past as one picture
        g.globalAlpha = Math.min(1, 0.8 * I);
        g.fillStyle = patternAt(g, tn, m, 5.5, wx * t * 0.17, wy * t * 0.17, 20);
        g.fillRect(B.x, B.y, B.w, B.h);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'destination-in';
        g.fillStyle = patternAt(g, tn, m, 3.6, (wx * 0.8 - wy * 0.55) * t * 0.11, (wy * 0.8 + wx * 0.55) * t * 0.11, -35);
        g.fillRect(B.x, B.y, B.w, B.h);
        // a thin, even haze underneath
        g.globalCompositeOperation = 'destination-over';
        g.fillStyle = rgba(col, Math.min(1, 0.12 * I));
        g.fillRect(B.x, B.y, B.w, B.h);
        // puffs that drift along, swell and fade
        g.globalCompositeOperation = 'source-over';
        g.setTransform(m);
        const puff = sprite(col);
        for (let i = 0; i < n; i++) {
          const [px, py, r] = at(i, 0);
          const life = fract(t / (8 + 7 * h(s + i * 3)) + h(s + i * 5));
          const dd = (life - 0.5) * 1.4 * Math.min(1.6, r);
          dot(g, puff, px + wx * dd, py + wy * dd, r * (0.45 + 0.5 * life) * (0.75 + 0.5 * h(s + i)), 0.16 * Math.sin(Math.PI * life) * I);
        }
        stamp(ctx, sc, regionMask(ctx, fx, 0.6, 0.15));
        break;
      }
      case 'water': { // shallow water: caustic light, glints
        waterBody(ctx, fx, t);
        ctx.globalCompositeOperation = 'lighter';
        const gl = C ? mix(C, '#ffffff', 0.8) : '#eafcff';
        for (let i = 0; i < n; i++) {
          const [px, py, r] = at(i, 1);
          const sh = Math.max(0, Math.sin(t * (1.1 + h(s + i * 3)) + h(s + i * 7) * TAU)) ** 8;
          dot(ctx, sprite(gl, 0.5), px, py, r * 0.05, 0.9 * sh * I, 2.4);
        }
        break;
      }
      case 'current': { // a river: the water moves the way the stroke was painted, foam streaks ride along
        const lines = flowLines(fx);
        let fdx = 0; let fdy = 0; let tl = 0;
        for (const f of lines) { const P = f.P; fdx += P[P.length - 1][0] - P[0][0]; fdy += P[P.length - 1][1] - P[0][1]; tl += f.len; }
        const fl = Math.hypot(fdx, fdy) || 1;
        const straight = tl > 0 ? Math.min(1, fl / tl) : 0; // a winding river gets less stretched light
        const v = 0.9; // inches per second at speed 1
        waterBody(ctx, fx, t, { flow: [(fdx / fl) * v * 0.6, (fdy / fl) * v * 0.6], caustics: 0.7,
          angle: (Math.atan2(fdy, fdx) * 180) / Math.PI, stretch: 1 + 1.6 * straight });
        ctx.globalCompositeOperation = 'source-over';
        const foam = C ? mix(C, '#ffffff', 0.85) : '#f2fbff';
        const f0 = rgba(foam, 0); const fm = rgba(foam, 0.75); const f1 = rgba(foam, 1);
        const minW = 1 / Math.max(1e-6, ctx.getTransform().a); // never thinner than a pixel
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        lines.forEach((f, li) => {
          const r = f.st.r;
          const k = Math.min(180, count(Math.ceil(f.len * 3.5 * Math.max(1, r)), fx));
          for (let i = 0; i < k; i++) {
            const sd = s + li * 71 + i * 13;
            const life = fract(h(sd) + (t * v) / f.len * (0.7 + 0.6 * h(sd + 5)));
            const lat = (h(sd + 3) - 0.5) * 1.5 * r;
            const A = I * Math.min(1, 1.6 * Math.sin(Math.PI * life)) * (1 - Math.abs(lat) / (r * 0.9));
            if (A <= 0.02) continue;
            const len = (0.35 + 0.65 * h(sd + 7)) * Math.min(1, r);
            const d0 = life * f.len - len;
            // the streak bends with the river and fades in at its tail and out at its head
            const path = new Path2D(); let x0 = 0; let y0 = 0; let x1 = 0; let y1 = 0;
            const segments = detail === 2 ? 5 : detail + 2;
            for (let j = 0; j <= segments; j++) {
              const q = along(f, d0 + (len * j) / segments);
              const x = q.x - q.dy * lat; const y = q.y + q.dx * lat;
              if (j) path.lineTo(x, y); else { path.moveTo(x, y); x0 = x; y0 = y; }
              x1 = x; y1 = y;
            }
            if (Math.hypot(x1 - x0, y1 - y0) < 0.02) continue;
            if (!detail) {
              ctx.strokeStyle = foam;
              ctx.globalAlpha = Math.min(1, A * 0.58);
              ctx.lineWidth = Math.max(minW, 0.02 + 0.025 * h(sd + 9));
              ctx.stroke(path);
              continue;
            }
            const gr = ctx.createLinearGradient(x0, y0, x1, y1);
            gr.addColorStop(0, f0); gr.addColorStop(0.3, fm); gr.addColorStop(0.65, f1); gr.addColorStop(1, f0);
            ctx.strokeStyle = gr;
            ctx.globalAlpha = Math.min(1, A);
            ctx.lineWidth = Math.max(minW, 0.02 + 0.025 * h(sd + 9));
            ctx.stroke(path);
          }
        });
        break;
      }
      case 'surf': { // waves roll in the way the stroke was painted and break at its end (paint from the sea to the shore)
        waterBody(ctx, fx, t, { caustics: 0.5, tint: 1.25 });
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const B = regionBox(ctx, fx, 0.4);
        if (!B) break;
        const sc = scratch(1, W, H, B); const g = sc.g;
        const foam = C ? mix(C, '#ffffff', 0.85) : '#ffffff';
        g.setTransform(m);
        g.lineCap = 'round'; g.lineJoin = 'round';
        g.strokeStyle = foam;
        const v = 0.55; // inches per second (t is already the area's own clock, Speed in it: M2)
        flowLines(fx).forEach((f, li) => {
          const r = f.st.r;
          const nw = Math.max(2, Math.round(f.len / 1.5));
          for (let k = 0; k < nw; k++) {
            const u = fract((t * v) / f.len + k / nw + h(s + li * 3));
            const q = along(f, u * f.len);
            const hd = heading(f, u * f.len, 1.3 * r); // the front faces the average way over its width
            const nx = -hd.dy; const ny = hd.dx;
            const a = Math.min(1, u / 0.15) * (u > 0.86 ? Math.max(0, 1 - (u - 0.86) / 0.14) : 1);
            if (a <= 0.02) continue;
            // the wave front: a soft band across the stroke, bulging forward, thicker as it nears the shore
            const front = new Path2D();
            for (let j = 0; j <= 16; j += detail === 2 ? 1 : 2) {
              const sl = (j / 16 - 0.5) * 2.4 * r;
              const bulge = 0.3 * r * (1 - (sl / (1.2 * r)) ** 2) + 0.025 * Math.sin(j * 1.3 + k * 2.3 + t * 1.5);
              const x = q.x + nx * sl + hd.dx * bulge; const y = q.y + ny * sl + hd.dy * bulge;
              if (j) front.lineTo(x, y); else front.moveTo(x, y);
            }
            const w = 0.06 + 0.13 * u * u;
            const A = Math.min(1, (0.3 + 0.6 * u) * a * I);
            for (const [lw, al] of detail === 2 ? [[3.6, 0.22], [1.7, 0.55], [0.7, 1]] : detail ? [[2.5, 0.36], [0.9, 1]] : [[1.55, 0.93]]) { g.globalAlpha = A * al; g.lineWidth = w * lw; g.stroke(front); }
            // breaking: spray along the front
            if (u > 0.72) {
              const br = (u - 0.72) / 0.28;
              for (let j = 0; j < 4 + detail * 3; j++) {
                const sl = (h(s + k * 31 + j) - 0.5) * 2.2 * r;
                dot(g, sprite(foam), q.x + nx * sl + hd.dx * 0.15, q.y + ny * sl + hd.dy * 0.15, 0.12 + 0.25 * br, 0.5 * a * br * I);
              }
            }
          }
          // foam that stays where the waves end
          const end = along(f, f.len); const eh = heading(f, f.len, 1.3 * r);
          for (let j = 0; j < 16; j++) {
            const sl = (h(s + li * 7 + j * 3) - 0.5) * 2.2 * r; const back = h(s + j * 11) * r * 0.5;
            dot(g, sprite(foam), end.x - eh.dy * sl - eh.dx * back, end.y + eh.dx * sl - eh.dy * back, 0.1 + 0.12 * h(s + j), (0.25 + 0.2 * Math.sin(t * 1.3 + j)) * I);
          }
        });
        // foam is never a clean line: drifting noise breaks it up
        const nz = scratch(2, W, H, B); const ng = nz.g;
        ng.fillStyle = patternAt(ng, noiseTile(), m, 0.9, t * 0.04, t * 0.03, 25);
        ng.fillRect(B.x, B.y, B.w, B.h);
        ng.fillStyle = 'rgba(255,255,255,0.35)';
        ng.fillRect(B.x, B.y, B.w, B.h);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(nz.c, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
        stamp(ctx, sc, regionMask(ctx, fx, 0.15));
        break;
      }
      case 'blood':
        blood(ctx, fx);
        break;
      case 'acid': { // a green pool that bubbles and fumes
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const base = C || '#7bd63a'; const glow = C ? mix(C, '#ffffff', 0.55) : '#d9ff8a';
        const B = regionBox(ctx, fx, 0.4);
        if (!B) break;
        const sc = scratch(0, W, H, B); const g = sc.g;
        g.fillStyle = rgba(mix(base, '#000000', 0.25), 0.5 * I);
        g.fillRect(B.x, B.y, B.w, B.h);
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = Math.min(1, 0.35 * I);
        g.fillStyle = patternAt(g, causticTile(glow), m, 1.8, t * 0.03, -t * 0.02, 12);
        g.fillRect(B.x, B.y, B.w, B.h);
        stamp(ctx, sc, regionMask(ctx, fx, 0.25));
        for (let i = 0; i < n; i++) {
          const [px, py, r] = at(i, 6);
          const ph = fract(t * 0.55 + h(s + i * 5));
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, (1 - ph) * 0.7 * I);
          ctx.strokeStyle = glow;
          ctx.lineWidth = Math.max(0.01, r * 0.025);
          ctx.beginPath(); ctx.arc(px, py, r * 0.09 * (0.25 + ph), 0, TAU); ctx.stroke();
          if (ph > 0.85) { ctx.globalCompositeOperation = 'lighter'; dot(ctx, sprite(glow, 0.3), px, py, r * 0.12, (ph - 0.85) * 4 * I); }
          const fph = fract(t * 0.12 + h(s + i * 11));
          ctx.globalCompositeOperation = 'source-over';
          const fk = rise(px + Math.sin(t * 0.3 + i) * r * 0.3, py, fph * r * 1.4, 0, -fph * r * 0.6); // (point 14: fumes toward the table's eye, tall: 1.4 r)
          dot(ctx, sprite(glow), RX, RY, r * (0.3 + fph * 0.5) * fk, 0.07 * Math.sin(Math.PI * fph) * I);
        }
        break;
      }
      case 'darkness': { // magical darkness: black ink, fully opaque where painted, faint swirls turning inside
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const ink = C ? mix(C, '#000000', 0.55) : '#020104'; const swirl = C ? mix(C, '#000000', 0.25) : '#160c24';
        const ctr = centreOf(fx);
        const B = regionBox(ctx, fx, 0.9);
        if (!B) break;
        const sc = scratch(0, W, H, B); const g = sc.g;
        g.fillStyle = rgba(ink, Math.min(1, I));
        g.fillRect(B.x, B.y, B.w, B.h);
        g.globalCompositeOperation = 'source-atop';
        const tn = tinted(noiseTile(), swirl);
        // (bug hunt FX5, 30 Nov 2026: the two patterns are made once per tile and canvas and only turned from frame to
        // frame, as patternAt does. They were two new ones per area and frame.)
        let byG = darkPats.get(tn); if (!byG) { byG = new WeakMap(); darkPats.set(tn, byG); }
        let two = byG.get(g); if (!two) { two = [g.createPattern(tn, 'repeat'), g.createPattern(tn, 'repeat')]; byG.set(g, two); }
        let pi = 0;
        for (const [k, dir, a] of [[2.6, 1, 0.42], [1.4, -1.6, 0.28]]) {
          const pat = two[pi++];
          const sk = (m.a * k) / tn.width;
          pat.setTransform(new DOMMatrix().translateSelf(m.e + ctr.x * m.a, m.f + ctr.y * m.a).rotateSelf((t * 3 * dir) % 360).scaleSelf(sk, sk));
          g.globalAlpha = a;
          g.fillStyle = pat;
          g.fillRect(B.x, B.y, B.w, B.h);
        }
        // the soft edge lies outside the brush: everything painted is fully dark
        stamp(ctx, sc, regionMask(ctx, fx, 0.15, 0.22));
        break;
      }
      case 'lava': {
        ctx.globalCompositeOperation = 'lighter';
        const base = C || '#ff5a1a'; const hot = C ? mix(C, '#ffffff', 0.6) : '#ffd36b'; const em = C ? mix(C, '#ffffff', 0.35) : '#ffb347';
        for (let i = 0; i < n; i++) {
          const [px, py, r] = at(i, 2);
          const pulse = 0.7 + 0.3 * Math.sin(t * 0.8 + i);
          dot(ctx, sprite(base), px, py, r * 0.8, 0.12 * pulse * I);
          const ph = fract(t * 0.5 + h(s + i * 3));
          dot(ctx, sprite(hot, 0.5), px, py, r * 0.12 * ph, (1 - ph) * 0.8 * I);
          const eph = fract(t * 0.35 + h(s + i * 9));
          const ek = rise(px + Math.sin(t + i) * r * 0.2, py, eph * r * 2.2, 0, -eph * r * 1.5); // (point 14: toward the table's eye, tall: 2.2 r)
          dot(ctx, sprite(em, 0.4), RX, RY, r * 0.04 * ek, (1 - eph) * 0.7 * I);
        }
        break;
      }
      case 'swamp': {
        ctx.globalCompositeOperation = 'source-over';
        const base = C || '#6f8a3a'; const bub = C ? mix(C, '#ffffff', 0.5) : '#c8e68a';
        for (let i = 0; i < n; i++) {
          const [px, py, r] = at(i, 3);
          dot(ctx, sprite(base), px + Math.sin(t * 0.1 + i) * r * 0.4, py, r * 0.9, 0.08 * I);
          const ph = fract(t * 0.4 + h(s + i * 5));
          ctx.globalAlpha = Math.min(1, (1 - ph) * 0.5 * I);
          ctx.strokeStyle = bub;
          ctx.lineWidth = r * 0.02;
          ctx.beginPath(); ctx.arc(px, py, r * 0.08 * (0.3 + ph), 0, TAU); ctx.stroke();
        }
        break;
      }
      case 'dust':
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < n; i++) {
          const [px, py, r] = at(i, 4);
          const dx = Math.sin(t * 0.2 + i * 1.3) * r * 0.5; const dy = Math.cos(t * 0.15 + i) * r * 0.5;
          dot(ctx, sprite(C || '#f1e2c4', 0.4), px + dx, py + dy, r * 0.03, (0.35 + 0.3 * Math.sin(t + i)) * I);
        }
        break;
      // ---------- Beta 2 ----------
      case 'ice': { // a frozen surface: a pale sheen, frost, cracks (drawn once), a glint sliding over it
        const tint = C || '#a9d8f5';
        const mask = regionMask(ctx, fx, 0.2);
        // the sheen in one piece (overlapping strokes would show darker seams), then what lies on it
        const F1 = flat(ctx, fx, 'iceBase', 0.4, (g) => { g.fillStyle = g.strokeStyle = tint; drawStrokes(g, fx.strokes || [], 0); cutTo(g, mask, F0(ctx, fx)); });
        if (F1) putFlat(ctx, F1, 'source-over', Math.min(1, 0.3 * I));
        const F = flat(ctx, fx, 'ice', 0.4, (g, m) => {
          // frost: fine light speckles and a few soft whiter patches
          const sp = samples(fx, 0.35);
          g.fillStyle = rgba('#ffffff', Math.min(1, 0.22 * I));
          for (let i = 0; i < sp.length * 4; i++) {
            const [x, y, r] = sp[Math.floor(h(s + i * 1.7) * sp.length)];
            const a = h(s + i * 2.9) * TAU; const d = Math.sqrt(h(s + i * 4.1)) * r;
            g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.008 + 0.02 * h(s + i * 6.3) ** 2, 0, TAU); g.fill();
          }
          // glossy streaks: long soft highlights all lying the same way, as on polished ice
          const ga = h(s + 0.9) * Math.PI;
          for (let i = 0; i < sp.length; i += 2) {
            const [x, y, r] = sp[i];
            const L = r * (0.8 + 0.8 * h(s + i * 5)); const w = r * (0.05 + 0.06 * h(s + i * 7));
            g.save(); g.translate(x + (h(s + i) - 0.5) * r, y + (h(s + i * 3) - 0.5) * r); g.rotate(ga + (h(s + i * 9) - 0.5) * 0.2);
            const gr = g.createLinearGradient(-L, 0, L, 0);
            gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${Math.min(1, 0.28 * I)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.beginPath(); g.ellipse(0, 0, L, w, 0, 0, TAU); g.fill();
            g.restore();
          }
          // cracks: jagged lines with a few branches, a light edge over a darker line
          const nc = Math.max(3, Math.round(sp.length * 0.6 * Math.min(3, fx.density ?? 1)));
          const cracks = [];
          for (let i = 0; i < nc; i++) {
            const [x, y, r] = sp[Math.floor(h(s + i * 3.3) * sp.length)];
            let a = h(s + i * 5.1) * TAU; let px = x; let py = y;
            const pts = [[px, py]];
            const segs = 4 + Math.floor(h(s + i * 7.7) * 5);
            for (let k = 0; k < segs; k++) {
              a += (h(s + i * 11 + k) - 0.5) * 1.1;
              const st = r * (0.12 + 0.2 * h(s + i * 13 + k));
              px += Math.cos(a) * st; py += Math.sin(a) * st;
              pts.push([px, py]);
              if (h(s + i * 17 + k) > 0.72) { const ba = a + (h(s + i * 19 + k) > 0.5 ? 1 : -1) * (0.6 + 0.5 * h(s + i * 23 + k)); cracks.push([[px, py], [px + Math.cos(ba) * st * 1.4, py + Math.sin(ba) * st * 1.4]]); }
            }
            cracks.push(pts);
          }
          const px1 = 1 / m.a;
          for (const [col, w, al] of [['#24506f', 2.6, 0.5], ['#ffffff', 1.2, 0.9]]) {
            g.strokeStyle = rgba(col, Math.min(1, al * I));
            g.lineWidth = Math.max(px1 * w, 0.01 * w);
            g.beginPath();
            for (const pts of cracks) { pts.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); }
            g.stroke();
          }
          cutTo(g, mask, F0(ctx, fx));
        });
        if (!F) break;
        putFlat(ctx, F);
        // the glint: a soft bright band that slides across every few seconds
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const B = F.B;
        const u = fract(t / 7 + h(s + 0.3));
        if (u < 0.45) {
          const sc = scratch(0, W, H, B); const g = sc.g;
          const k = u / 0.45;
          const x0 = B.x - B.h + (B.w + B.h * 2) * k;
          const gr = g.createLinearGradient(x0 - B.h * 0.25, B.y, x0 + B.h * 0.25, B.y + B.h * 0.4);
          const a = 0.32 * Math.sin(Math.PI * k) * I;
          gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${Math.min(1, a)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr;
          g.fillRect(B.x, B.y, B.w, B.h);
          stamp(ctx, sc, mask, 'lighter');
        }
        ctx.setTransform(m);
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < Math.min(40, n); i++) {
          const [px, py, r] = at(i, 31);
          const sh = Math.max(0, Math.sin(t * (0.7 + h(s + i * 3)) + h(s + i * 7) * TAU)) ** 10;
          dot(ctx, sprite('#ffffff', 0.5), px, py, r * 0.045, 0.9 * sh * I);
        }
        break;
      }
      case 'burning': { // flames across the area, flickering in place, embers drifting off, soot underneath
        const F = flat(ctx, fx, 'soot', 0.6, (g, m) => {
          g.filter = `blur(${Math.max(1, 0.25 * m.a).toFixed(1)}px)`;
          g.fillStyle = g.strokeStyle = '#140c08';
          drawStrokes(g, fx.strokes || [], 0.12);
          g.filter = 'none';
          const sp = samples(fx, 0.6);
          for (let i = 0; i < sp.length; i++) { const [x, y, r] = sp[i]; dot(g, sprite('#050302'), x + (h(s + i) - 0.5) * r, y + (h(s + i * 3) - 0.5) * r, r * (0.4 + 0.4 * h(s + i * 5)), 0.5); }
        });
        if (F) putFlat(ctx, F, 'source-over', Math.min(1, 0.55 * I));
        const fA = C || '#ff6a10'; const fB = C ? mix(C, '#ffffff', 0.45) : '#ffd36b';
        const em = C ? mix(C, '#ffffff', 0.3) : '#ffb347';
        const a0 = h(s + 0.4) * TAU; const wx = Math.cos(a0); const wy = Math.sin(a0); // the way the heat drifts
        // the flames: two layers of turbulent fire racing along the heat, cut into tongues by a third
        {
          const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
          const B = regionBox(ctx, fx, 0.4);
          if (B) {
            const sc = scratch(0, W, H, B); const g = sc.g;
            const v = 0.55;
            g.globalAlpha = Math.min(1, 0.85 * I);
            g.fillStyle = patternAt(g, tinted(noiseTile(), fA), m, 2.4, wx * t * v, wy * t * v, 10);
            g.fillRect(B.x, B.y, B.w, B.h);
            g.globalCompositeOperation = 'lighter';
            g.globalAlpha = Math.min(1, 0.75 * I);
            g.fillStyle = patternAt(g, tinted(noiseTile(), fB), m, 1.25, wx * t * v * 1.7 - wy * t * 0.2, wy * t * v * 1.7 + wx * t * 0.2, -25);
            g.fillRect(B.x, B.y, B.w, B.h);
            // cut twice by a slower noise: tongues of flame with dark gaps between them
            g.globalCompositeOperation = 'destination-in';
            g.globalAlpha = 1;
            g.fillStyle = patternAt(g, noiseTile(), m, 1.9, -wx * t * 0.3 + wy * t * 0.25, -wy * t * 0.3 - wx * t * 0.25, 40);
            g.fillRect(B.x, B.y, B.w, B.h);
            g.fillStyle = patternAt(g, noiseTile(), m, 2.7, wx * t * 0.18, wy * t * 0.18, -60);
            g.fillRect(B.x, B.y, B.w, B.h);
            stamp(ctx, sc, regionMask(ctx, fx, 0.45), 'lighter');
          }
        }
        ctx.globalCompositeOperation = 'lighter';
        const nf = Math.min(150, count(10 + pts.length * 3, fx));
        for (let i = 0; i < nf; i++) {
          const [px, py, r] = at(i, 41);
          const fl = flicker(t * 1.3, s + i);
          // bright licks of flame that flare and die where the fire is hottest
          const ph = fract(t * 1.7 + h(s + i * 2.3));
          const ang = h(s + i * 4.7) * TAU;
          const d = ph * r * 0.15;
          // (review 14 Dec, point 14: no lean of their own; with the table's eye their tips at a modest height, 0.3 r)
          const lk = rise(px + Math.cos(ang) * d, py + Math.sin(ang) * d, ph * r * 0.3, wx * ph * r * 0.1, wy * ph * r * 0.1);
          dot(ctx, sprite(i % 2 ? fA : fB, 0.3), RX, RY, r * 0.1 * (1 - ph * 0.6) * lk, (1 - ph) * 0.55 * I);
          if (i % 3 === 0) dot(ctx, sprite('#fff1c0', 0.4), px, py, r * 0.045 * fl, 0.4 * I);
        }
        for (let i = 0; i < Math.round(nf * 0.6); i++) {
          const [px, py, r] = at(i, 43);
          const ph = fract(t * 0.4 + h(s + i * 7));
          const ek = rise(px + Math.sin(t * 2 + i) * r * 0.1, py + Math.cos(t * 1.7 + i) * r * 0.1, ph * r * 2.3, wx * ph * r * 1.6, wy * ph * r * 1.6); // (point 14: tall, 2.3 r)
          dot(ctx, sprite(em, 0.4), RX, RY, r * 0.03 * ek, (1 - ph) * 0.9 * I);
        }
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < Math.round(nf * 0.15); i++) {
          const [px, py, r] = at(i, 47);
          const ph = fract(t * 0.12 + h(s + i * 9));
          const sk = rise(px, py, ph * r * 5, wx * ph * r * 2.2, wy * ph * r * 2.2); // (point 14: smoke toward the table's eye, tall: 5 r)
          dot(ctx, sprite('#3a3634'), RX, RY, r * (0.4 + ph * 0.9) * sk, 0.14 * Math.sin(ph * Math.PI) * I);
        }
        break;
      }
      case 'web': { // C15 (Glinn: more and better movement): webs strung across the area, each one alive on its own
        // Each web breathes (the orb sags and fills out, the strands of a tangle swing at their own pace); the map's
        // wind bellies them out its way and gusts make them flutter; loose threads drift off their edges; now and then
        // a spider walks to the middle of an orb or lets itself down on a thread and climbs back. The shapes are made
        // once (webShapes), drawn each frame.
        const col = C || '#e9ecf2';
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const B = regionBox(ctx, fx, 0.6);
        if (!B) break;
        const webs = webShapes(fx, s);
        const sc = scratch(23, W, H, B); const g = sc.g;
        g.setTransform(m);
        g.lineCap = 'round'; g.lineJoin = 'round';
        const px1 = 1 / m.a;
        const [wx, wy, ws0] = typeof Creatures === 'object' && Creatures.windVec ? Creatures.windVec(s) : [0.6, 0.8, 0.6];
        const ws = Math.min(2, ws0);
        g.strokeStyle = rgba(col, Math.min(1, 0.55 * I));
        g.lineWidth = Math.max(px1, 0.009);
        g.beginPath();
        const dew = [];
        webs.forEach((wb, i) => {
          const ph = wb.ph; const tt = t; // (WI1: t is the effect's own clock and has its Speed in it. It was multiplied by Speed once more: Speed counted twice, and every step of the slider threw the webs and their spiders to another moment)
          const breath = Math.sin(tt * (0.35 + 0.25 * wb.k) + ph); // -1..1
          const gust = Math.sin(tt * (2.7 + wb.k) + ph * 3) * Math.sin(tt * 0.41 + ph); // flutter now and then
          const bel = wb.R * (0.05 * ws * (0.7 + 0.3 * Math.sin(tt * 0.6 + ph)) + 0.03 * breath) + wb.R * 0.02 * ws * gust;
          const bx = wx * bel; const by = wy * bel;
          if (wb.kind === 'orb') {
            const cx = wb.cx + bx; const cy = wb.cy + by;
            const ends = wb.ang.map((a2, k) => [wb.cx + Math.cos(a2) * wb.len[k], wb.cy + Math.sin(a2) * wb.len[k]]); // tied to the walls: they stay
            ends.forEach(([ex, ey]) => { g.moveTo(cx, cy); g.lineTo(ex, ey); });
            const sag = 0.42 * (1 + 0.12 * breath);
            for (let q = 1; q <= wb.turns; q++) {
              const f = q / (wb.turns + 1);
              const P = ends.map(([ex, ey]) => [cx + (ex - cx) * f, cy + (ey - cy) * f]);
              for (let k = 0; k <= wb.ns; k++) {
                const [x1, y1] = P[k % wb.ns];
                if (k === 0) { g.moveTo(x1, y1); continue; }
                const [x0, y0] = P[(k - 1) % wb.ns];
                const mx = (x0 + x1) / 2; const my = (y0 + y1) / 2;
                const dx = mx - cx; const dy = my - cy; const k2 = sag / 0.5; // the spiral sags in towards the hub
                g.quadraticCurveTo(cx + dx * k2 * 0.98 + bx * 0.2, cy + dy * k2 * 0.98 + by * 0.2, x1, y1);
                if (q === Math.ceil(wb.turns / 2) && (k & 1)) dew.push([x1, y1, i * 31 + k]);
              }
            }
            // a spider: to the hub and back to its hiding place near the rim (orbSpider, XA8)
            if (wb.spider) { const sp = orbSpider(wb, tt, cx, cy); dew.push([sp.x, sp.y, -1, sp.a, Math.max(0.09, wb.R * 0.1) * (fx.critter ?? 1)]); }
          } else {
            wb.strands.forEach(([x1, y1, x2, y2, sag0, k3], q) => {
              const sw = Math.sin(tt * (0.5 + 0.5 * k3) + ph + q) * 0.5 + 0.2 * ws * gust;
              const sag = sag0 * (1 + sw);
              const nx = -(y2 - y1); const ny = x2 - x1; const nl = Math.hypot(nx, ny) || 1;
              const mx = (x1 + x2) / 2 + (nx / nl) * sag + bx; const my = (y1 + y2) / 2 + (ny / nl) * sag + by;
              g.moveTo(x1, y1); g.quadraticCurveTo(mx, my, x2, y2);
              if (q % 3 === 0) dew.push([(x1 + 2 * mx + x2) / 4, (y1 + 2 * my + y2) / 4, i * 29 + q]);
            });
            // a spider lets itself down on its thread from the middle of the tangle and climbs back up
            if (wb.spider) {
              const per = 22 + 12 * wb.k; const u = (((tt + ph * 5) % per) + per) % per / per;
              const drop = u < 0.3 ? 0 : u < 0.45 ? (u - 0.3) / 0.15 : u < 0.75 ? 1 : u < 0.95 ? 1 - (u - 0.75) / 0.2 : 0;
              const len = wb.r * 0.55 * drop; const sway = Math.sin(tt * 1.3 + ph) * wb.r * 0.05 * drop;
              const ex = wb.x + sway + wx * len * 0.15 * ws; const ey = wb.y + len;
              if (drop > 0.02) { g.moveTo(wb.x, wb.y); g.lineTo(ex, ey); }
              dew.push([ex, ey, -1, Math.PI / 2, Math.max(0.09, wb.r * 0.1) * (fx.critter ?? 1)]);
            }
          }
          // loose threads drifting off its edge with the wind
          for (let q = 0; q < wb.loose.length; q++) {
            const [lx, ly, ll, la] = wb.loose[q];
            const a3 = Math.atan2(wy, wx) * 0.6 + la * 0.4 + Math.sin(tt * (0.9 + q * 0.3) + ph + q) * 0.5;
            const L = ll * (0.8 + 0.2 * Math.sin(tt * 0.7 + q));
            g.moveTo(lx, ly);
            g.quadraticCurveTo(lx + Math.cos(a3 - 0.4) * L * 0.5, ly + Math.sin(a3 - 0.4) * L * 0.5, lx + Math.cos(a3) * L, ly + Math.sin(a3) * L);
          }
        });
        g.stroke();
        // dew catching the light along the strands, and the spiders
        g.globalCompositeOperation = 'lighter';
        for (const [px, py, sd] of dew) {
          if (sd < 0) continue;
          const sh = Math.max(0, Math.sin(t * (0.45 + h(s + sd * 3) * 0.6) + h(s + sd * 7) * TAU)) ** 10;
          if (sh > 0.02) dot(g, sprite('#ffffff', 0.5), px, py, 0.035, 0.85 * sh * I);
        }
        g.globalCompositeOperation = 'source-over';
        for (const d of dew) {
          if (d[2] >= 0) continue;
          const [px, py, , ang, sz] = d; const S2 = Math.max(0.05, sz);
          g.save(); g.translate(px, py); g.rotate(ang);
          g.strokeStyle = 'rgba(20,16,14,0.9)'; g.lineWidth = Math.max(px1, S2 * 0.18);
          g.beginPath();
          for (const side of [-1, 1]) for (let lg = 0; lg < 4; lg++) { // eight legs, bent
            const a4 = (-0.9 + lg * 0.55) * side; const kx = Math.cos(a4) * S2 * 0.9; const ky = Math.sin(a4) * S2 * 0.9;
            g.moveTo(0, 0); g.quadraticCurveTo(kx * 0.7, ky * 0.7 + side * S2 * 0.25, kx * 1.5, ky * 1.5 + side * S2 * 0.15);
          }
          g.stroke();
          g.fillStyle = '#1a1412';
          g.beginPath(); g.ellipse(-S2 * 0.35, 0, S2 * 0.55, S2 * 0.42, 0, 0, TAU); g.fill(); // its body
          g.beginPath(); g.ellipse(S2 * 0.32, 0, S2 * 0.28, S2 * 0.24, 0, 0, TAU); g.fill(); // its head
          g.restore();
        }
        stamp(ctx, sc, regionMask(ctx, fx, 0.25));
        break;
      }
      case 'glow': { // light from below: a soft glow that breathes, drifting brighter patches, motes
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const col = C || '#8fe3ff';
        const B = regionBox(ctx, fx, 0.8);
        if (!B) break;
        const sc = scratch(0, W, H, B); const g = sc.g;
        const br = 0.75 + 0.25 * Math.sin(t * 0.9 + s);
        g.fillStyle = rgba(col, Math.min(1, 0.22 * I * br));
        g.fillRect(B.x, B.y, B.w, B.h);
        const tn = tinted(noiseTile(), col);
        g.globalAlpha = Math.min(1, 0.5 * I);
        g.fillStyle = patternAt(g, tn, m, 3.2, t * 0.05, t * 0.03, 15);
        g.fillRect(B.x, B.y, B.w, B.h);
        g.globalCompositeOperation = 'destination-in';
        g.globalAlpha = 1;
        g.fillStyle = patternAt(g, noiseTile(), m, 2.1, -t * 0.04, t * 0.05, -40);
        g.fillRect(B.x, B.y, B.w, B.h);
        g.globalCompositeOperation = 'destination-over';
        g.fillStyle = rgba(col, Math.min(1, 0.16 * I * br));
        g.fillRect(B.x, B.y, B.w, B.h);
        stamp(ctx, sc, regionMask(ctx, fx, 0.7, 0.1), 'lighter');
        ctx.globalCompositeOperation = 'lighter';
        const core = mix(col, '#ffffff', 0.6);
        for (let i = 0; i < n; i++) {
          const [px, py, r] = at(i, 61);
          const life = fract(t / (3 + 3 * h(s + i * 3)) + h(s + i * 5));
          const a = h(s + i * 7) * TAU;
          const x = px + Math.cos(a) * life * r * 0.25; const y = py + Math.sin(a) * life * r * 0.25;
          dot(ctx, sprite(core, 0.4), x, y, r * 0.035, Math.sin(Math.PI * life) * 0.85 * I);
        }
        break;
      }
      case 'grass': { // waves of wind roll over the meadow the way the strokes were painted
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const B = regionBox(ctx, fx, 0.4);
        if (!B) break;
        const [dx, dy] = flowDir(fx, s);
        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
        const v = 1.1; // inches per second at speed 1
        const sc = scratch(0, W, H, B); const g = sc.g;
        const sheen = C || '#f6f0c8';
        g.globalAlpha = Math.min(1, 0.3 * I);
        g.fillStyle = patternAt(g, tinted(noiseTile(), sheen), m, 4.2, dx * v * t, dy * v * t, ang, 0.45);
        g.fillRect(B.x, B.y, B.w, B.h);
        // the troughs between the waves, a little darker
        g.globalAlpha = Math.min(1, 0.22 * I);
        g.fillStyle = patternAt(g, tinted(noiseTile(), '#0b1606'), m, 4.2, dx * v * t + dx * 2.1, dy * v * t + dy * 2.1, ang, 0.45);
        g.fillRect(B.x, B.y, B.w, B.h);
        // a finer shiver on top
        g.globalAlpha = Math.min(1, 0.14 * I);
        g.fillStyle = patternAt(g, tinted(noiseTile(), sheen), m, 0.9, dx * v * 1.6 * t, dy * v * 1.6 * t, ang + 20, 0.6);
        g.fillRect(B.x, B.y, B.w, B.h);
        stamp(ctx, sc, regionMask(ctx, fx, 0.5));
        break;
      }
      case 'oil': { // a dark slick, a rainbow film drifting slowly on it
        const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
        const mask = regionMask(ctx, fx, 0.2);
        const base = C ? mix(C, '#000000', 0.7) : '#0d0a08';
        const F = flat(ctx, fx, 'oil', 0.4, (g) => {
          g.fillStyle = g.strokeStyle = base;
          drawStrokes(g, fx.strokes || [], 0);
          cutTo(g, mask, F0(ctx, fx));
        });
        if (!F) break;
        putFlat(ctx, F, 'source-over', Math.min(1, 0.68 * I));
        const B = F.B;
        const sc = scratch(0, W, H, B); const g = sc.g;
        g.globalAlpha = Math.min(1, 0.13 * I);
        g.fillStyle = patternAt(g, filmTile(), m, 3.4, t * 0.04, -t * 0.03, 25);
        g.fillRect(B.x, B.y, B.w, B.h);
        g.globalCompositeOperation = 'destination-in';
        g.globalAlpha = 1;
        g.fillStyle = patternAt(g, noiseTile(), m, 1.6, -t * 0.03, t * 0.02, -15);
        g.fillRect(B.x, B.y, B.w, B.h);
        stamp(ctx, sc, mask, 'lighter');
        break;
      }
      case 'leafsun': case 'dapple': case 'godrays': // (review 14 Dec 2026: Daylight's painted kinds; their light is on the sun layer, daylight.js: here the leaves' shade, the dust in the rays)
        if (typeof Daylight === 'object') Daylight.areaTop(ctx, fx, tIn);
        break;
      default:
        // Second Builder (second-water-works): the painted effects of creatures.js
        if (typeof Creatures === 'object') Creatures.region(ctx, fx, t, { pts, n, at, s, I, C });
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // =====================================================================
  // Lighting: a darkness layer with holes where lights are.
  // lights: [{ x, y, B, D (inches), color, flicker, strength, s }]
  // opts: { tint, seen (a canvas mask of explored ground, already blurred) }
  // =====================================================================
  // a light that stops at walls: everything after this only paints inside its polygon (restore() ends it)
  function clipTo(ctx, poly) {
    if (!poly || poly.length < 6) return false;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(poly[0], poly[1]);
    for (let i = 2; i < poly.length; i += 2) ctx.lineTo(poly[i], poly[i + 1]);
    ctx.closePath();
    ctx.clip();
    return true;
  }
  // a light's shapes: its whole circle; or (Beta 2) a cone or a beam in a few widening steps, so its sides are soft
  const shapesOf = (L) => L.shapes || [{ poly: L.shape || null, k: 1 }];
  // Prototype 15: lights that overlap don't add up: each spot gets the light of its strongest source. They are drawn
  // as opaque greys (or premultiplied colours) on a small canvas with 'lighten' (the brighter one wins), read back once
  // and turned into alpha. Only when some lights overlap; apart they look exactly as before.
  const MAX_RES = 0.42;
  const MX = {};
  function maxCanvas(key, W, H, cpu) {
    let o = MX[key];
    if (!o) {
      const c = document.createElement('canvas'); const out = document.createElement('canvas');
      o = MX[key] = { c, g: c.getContext('2d', cpu ? { willReadFrequently: true } : undefined), out, og: out.getContext('2d') };
    }
    if (o.c.width !== W || o.c.height !== H) { o.c.width = o.out.width = W; o.c.height = o.out.height = H; }
    return o;
  }
  // (29 Nov 2026, Glinn said yes to "rework the light drawing that reads pixels back every frame") Turning the greys
  // into alpha was done in JavaScript: the small canvas was read back (getImageData), every pixel walked, and the
  // result put into a second canvas, twice in every frame of a map whose lights overlap (their dimming, their colour).
  // Measured on the TV: 1.83 of the 2.07 ms a frame of such a map cost (7.1 of 8.1 ms with the processor slowed four
  // times), and it grows with the TV's pixels: about four times that on a 4K TV. Now the graphics card does it: the
  // small canvas goes to it as a texture and a few lines of shader write the same numbers. One small WebGL canvas for
  // the window, used for both. Where the graphics card cannot be had (or only a slow imitation of one), the old way.
  const maxStats = { gl: 0, cpu: 0 };
  let MG = null; let mgTries = 0; let maxForce = null; // maxForce: 'cpu' | null (the self-test compares the two ways)
  function maxGL() {
    if (maxForce === 'cpu') return null;
    if (MG && !MG.gl.isContextLost()) return MG;
    if (MG === false || mgTries >= 3) return null;
    mgTries++;
    try {
      const cv = document.createElement('canvas');
      const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: true });
      if (!gl) { MG = false; return null; }
      const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) || 'shader'); return x; };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 uv; void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }'));
      // colour: the picture's own colours (they are the premultiplied ones) with the brightest of them as alpha;
      // else: black with the grey as alpha. The same as the loop below wrote.
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 uv; uniform sampler2D t; uniform float colour; void main() { vec3 c = texture2D(t, uv).rgb; float m = max(c.r, max(c.g, c.b)); gl_FragColor = colour > 0.5 ? vec4(c, m) : vec4(0.0, 0.0, 0.0, c.r); }'));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'program');
      gl.useProgram(prog);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const at = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.disable(gl.BLEND);
      cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); MG = null; });
      MG = { cv, gl, uColour: gl.getUniformLocation(prog, 'colour') };
      return MG;
    } catch (err) { console.warn(`lights by the graphics card: ${err && err.message ? err.message : err}`); MG = false; return null; }
  }
  function maxLights(key, ctx, w, hgt, lights, paint, colour) {
    const W = Math.max(1, Math.round(w * MAX_RES)); const H = Math.max(1, Math.round(hgt * MAX_RES));
    const G = maxGL();
    const o = maxCanvas(G ? key : `${key}-cpu`, W, H, !G); const g = o.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const m = ctx.getTransform(); const sx = W / w; const sy = H / hgt;
    g.setTransform(m.a * sx, m.b * sy, m.c * sx, m.d * sy, m.e * sx, m.f * sy);
    g.globalCompositeOperation = 'lighten';
    for (const L of lights) paint(g, L);
    g.globalCompositeOperation = 'source-over';
    if (G) {
      try {
        const gl = G.gl;
        if (G.cv.width !== W || G.cv.height !== H) { G.cv.width = W; G.cv.height = H; }
        gl.viewport(0, 0, W, H);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, o.c);
        gl.uniform1f(G.uColour, colour ? 1 : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        maxStats.gl++;
        return G.cv; // (drawn into the layer right away by the one who asked: the next use may overwrite it)
      } catch (err) { console.warn(`lights by the graphics card: ${err && err.message ? err.message : err}`); MG = false; }
    }
    maxStats.cpu++;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const id = g.getImageData(0, 0, W, H); const d = id.data;
    if (colour) {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i]; const gg = d[i + 1]; const b = d[i + 2];
        const mm = r > gg ? (r > b ? r : b) : (gg > b ? gg : b);
        if (!mm) { d[i + 3] = 0; continue; }
        const k = 255 / mm; d[i] = r * k; d[i + 1] = gg * k; d[i + 2] = b * k; d[i + 3] = mm;
      }
    } else for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; }
    o.og.putImageData(id, 0, 0);
    return o.out;
  }
  // do any two of these lights reach into each other?
  function overlapping(lights) {
    for (let i = 0; i < lights.length; i++) {
      const A = lights[i];
      for (let j = i + 1; j < lights.length; j++) { const B = lights[j]; if (Math.hypot(A.x - B.x, A.y - B.y) < A.D + B.D) return true; }
    }
    return false;
  }
  // a cone's widening steps together (each step lies inside the next): the step's own share of the whole
  function unionK(shapes, a = 1) {
    const out = new Array(shapes.length); let keep = 1;
    for (let i = shapes.length - 1; i >= 0; i--) { keep *= 1 - Math.min(1, a * shapes[i].k); out[i] = 1 - keep; }
    return out;
  }
  const grey = (a) => { const v = Math.round(255 * Math.min(1, Math.max(0, a))); return `rgb(${v},${v},${v})`; };
  const premul = (hex, a) => { const [r, g, b] = rgb(hex); const k = Math.min(1, Math.max(0, a)); return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`; };
  function paintDim(g, L, t) {
    const f = L.flicker ? 0.965 + 0.025 * Math.sin(t * 11 + L.s) + 0.015 * Math.sin(t * 23 + L.s * 1.3) : 1;
    const D = L.D * f; const B = Math.min(L.B * f, D * 0.98);
    const k = B / D;
    const sh = shapesOf(L); const U = unionK(sh);
    sh.forEach((x, i) => {
      const S = Math.min(1, Math.max(0, (L.strength ?? 1) * U[i]));
      const gr = g.createRadialGradient(L.x, L.y, 0, L.x, L.y, D);
      gr.addColorStop(0, grey(S));
      gr.addColorStop(k * 0.8, grey(S));
      gr.addColorStop(k, grey(0.78 * S));
      gr.addColorStop(Math.min(0.999, k + (1 - k) * 0.6), grey(0.38 * S));
      gr.addColorStop(1, '#000');
      g.fillStyle = gr;
      const clipped = clipTo(g, L.poly); const shaped = clipTo(g, x.poly);
      g.fillRect(L.x - D, L.y - D, D * 2, D * 2);
      if (shaped) g.restore();
      if (clipped) g.restore();
    });
  }
  // Coloured light: the colour every light throws on the map, on its own layer that the windows blend in
  // 'color' mode, so the floor under a green torch turns green but keeps its stones and shadows.
  // L.sat (0..1) is how strongly; in daylight it is gentler than in the dark.
  function glow(ctx, w, hgt, level, lights, t, xform) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    xform();
    ctx.globalCompositeOperation = 'source-over';
    let n = 0;
    // (Beta 3.51: a light in its own colour throws none by day: its colour comes in with the dark, all of it from 40 %)
    const dayK = (L) => { if (L.own !== false) return 1; const k = Math.min(1, Math.max(0, level / 0.4)); return k * k * (3 - 2 * k); };
    const alphaOf = (L) => Math.min(1, (L.sat ?? 0.25) * (0.5 + 0.5 * level) * Math.min(1, L.strength ?? 1) * dayK(L));
    const plain = lights.filter((L) => !L.mask && L.color && alphaOf(L) >= 0.02);
    if (plain.length > 1 && overlapping(plain)) { // (Prototype 15: overlapping lights don't stack their colour)
      const img = maxLights('glow', ctx, w, hgt, plain, (g, L) => {
        const a = alphaOf(L);
        const f = L.flicker ? 0.97 + 0.02 * Math.sin(t * 11 + L.s) + 0.01 * Math.sin(t * 23 + L.s * 1.3) : 1;
        const D = L.D * f;
        const sh = shapesOf(L); const U = unionK(sh, a);
        sh.forEach((x, i) => {
          const ak = U[i];
          const gr = g.createRadialGradient(L.x, L.y, 0, L.x, L.y, D);
          gr.addColorStop(0, premul(L.color, ak));
          gr.addColorStop(0.5, premul(L.color, ak * 0.8));
          gr.addColorStop(0.85, premul(L.color, ak * 0.25));
          gr.addColorStop(1, '#000');
          g.fillStyle = gr;
          const clipped = clipTo(g, L.poly); const shaped = clipTo(g, x.poly);
          g.fillRect(L.x - D, L.y - D, D * 2, D * 2);
          if (shaped) g.restore();
          if (clipped) g.restore();
        });
      }, true);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(img, 0, 0, w, hgt); ctx.restore();
      n += plain.length;
      lights = lights.filter((L) => L.mask);
    }
    for (const L of lights) {
      const a = alphaOf(L);
      if (a < 0.02 || !L.color) continue;
      const f = L.flicker ? 0.97 + 0.02 * Math.sin(t * 11 + L.s) + 0.01 * Math.sin(t * 23 + L.s * 1.3) : 1;
      if (L.mask) { drawMask(ctx, L, L.mask.tint || tinted(L.mask.img, L.color), a); n++; continue; } // (15 Dec 2026: tint, a picture in its own colours: the glows' soft light)
      const D = L.D * f;
      for (const sh of shapesOf(L)) {
        const ak = a * sh.k;
        const g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, D);
        g.addColorStop(0, rgba(L.color, ak));
        g.addColorStop(0.5, rgba(L.color, ak * 0.8));
        g.addColorStop(0.85, rgba(L.color, ak * 0.25));
        g.addColorStop(1, rgba(L.color, 0));
        ctx.fillStyle = g;
        const clipped = clipTo(ctx, L.poly); const shaped = clipTo(ctx, sh.poly);
        ctx.fillRect(L.x - D, L.y - D, D * 2, D * 2);
        if (shaped) ctx.restore();
        if (clipped) ctx.restore();
      }
      n++;
    }
    return n;
  }
  function darkness(ctx, w, hgt, level, lights, t, xform, opts = {}) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    if (level <= 0) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = rgba(opts.tint || '#03040a', level);
    ctx.fillRect(0, 0, w, hgt);
    if (opts.seen) {
      // explored ground: some of the darkness lifts, like a faint memory of the place
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 0.3;
      ctx.drawImage(opts.seen, 0, 0, w, hgt);
      ctx.globalAlpha = 1;
    }
    xform();
    ctx.globalCompositeOperation = 'destination-out';
    const plain = lights.filter((L) => !L.mask);
    if (plain.length > 1 && overlapping(plain)) { // (Prototype 15: overlapping lights don't add up: the strongest one counts)
      const img = maxLights('dark', ctx, w, hgt, plain, (g, L) => paintDim(g, L, t), false);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(img, 0, 0, w, hgt); ctx.restore();
      lights = lights.filter((L) => L.mask);
    }
    for (const L of lights) {
      if (L.mask) { // 4.9: a soft picture of the light (stronger than full: once more, lighter)
        const S = Math.max(0, L.strength ?? 1);
        const clipped = clipTo(ctx, L.poly);
        drawMask(ctx, L, L.mask.img, S);
        if (S > 1) drawMask(ctx, L, L.mask.img, S - 1);
        if (clipped) ctx.restore();
        continue;
      }
      const f = L.flicker ? 0.965 + 0.025 * Math.sin(t * 11 + L.s) + 0.015 * Math.sin(t * 23 + L.s * 1.3) : 1;
      const D = L.D * f; const B = Math.min(L.B * f, D * 0.98);
      const k = B / D;
      for (const sh of shapesOf(L)) {
        const S = Math.min(1, Math.max(0, (L.strength ?? 1) * sh.k));
        const g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, D);
        g.addColorStop(0, `rgba(0,0,0,${S})`);
        g.addColorStop(k * 0.8, `rgba(0,0,0,${S})`);
        g.addColorStop(k, `rgba(0,0,0,${0.78 * S})`);
        g.addColorStop(Math.min(0.999, k + (1 - k) * 0.6), `rgba(0,0,0,${0.38 * S})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        const clipped = clipTo(ctx, L.poly); const shaped = clipTo(ctx, sh.poly);
        ctx.fillRect(L.x - D, L.y - D, D * 2, D * 2);
        if (shaped) ctx.restore();
        if (clipped) ctx.restore();
      }
    }
    // (Prototype 15: no extra warm light added on top any more: a light shows the map at most as bright as it is;
    // its colour comes from the glow layer)
    ctx.globalCompositeOperation = 'source-over';
  }

  // =====================================================================
  // Weather: a mix of layers over the whole table, in table inches.
  // weather: { layers: [{ id, type, amount, opacity, size, speed, color, dir, gust, hidden, born, dying }], fade (s) }
  // =====================================================================
  const D2R = Math.PI / 180;
  let wtypes = null;
  const wtype = (id) => (wtypes || (wtypes = Object.fromEntries(FXDATA.WEATHER_TYPES.map((x) => [x.id, x]))))[id] || {};
  // Gusts (Beta 2.2): the wind blows steadily; every few seconds a gust front rolls across the table the way the
  // wind blows. Where it passes, things are shoved ahead (quickly, GR s) and then fall back to their steady pace
  // (slowly, GD s), so they rush in the gust and dawdle behind it, never moving backwards. The shove is at most
  // GUST_MAX inches and drawn after the wrap margin grows by as much, so the wrap stays off the table. Gusts slider:
  // how strong the shove is and how many fronts come (a weak setting lets many of them pass by).
  const GUST_PER = 7.5; // s between fronts (each one a little early or late)
  const GUST_CROSS = 2.6; // s a front takes across the table
  const GR = 0.5; const GD = 3; // s: the shove, the falling back
  const GUST_MAX = 2.5; // inches
  function gustFronts(t, g, s, ang) {
    const out = [];
    if (g <= 0) return out;
    const k0 = Math.floor(t / GUST_PER);
    for (let k = k0 - 1; k <= k0; k++) {
      const age = t - (k * GUST_PER + h(k * 1.31 + s) * 2.5);
      if (age <= 0 || age > GUST_CROSS * 1.5 + GR + GD) continue;
      const a = clamp((0.25 + 0.75 * g - h(k * 2.17 + s)) / 0.2, 0, 1) * (0.65 + 0.35 * h(k * 3.7 + s));
      if (a <= 0) continue;
      const da = ang + (h(k * 5.3 + s) - 0.5) * 0.25; // each gust pushes a little to one side
      out.push({ age, a, cx: Math.cos(da), cy: Math.sin(da) });
    }
    return out;
  }
  const wrap = (v, lo, span) => lo + ((((v - lo) % span) + span) % span);
  // a layer fades in when added and out when removed (FXDATA.CHANGE_S seconds, or a snapshot's own fs)
  // (YF6) a layer shown or hidden fades over 0.6 s (L.hidAt: when); (YF8) the GM screen drew a hidden one faint (hidK); since 16 Dec 2026 hidK stays 0: hidden is gone on both screens
  const HIDE_MS = 600; let hidK = 0;
  function layerAlpha(L, now, fadeMs) {
    const lo = hidK; let v = L.hidden ? lo : 1;
    if (L.hidAt && now - L.hidAt < HIDE_MS) { const k = clamp((now - L.hidAt) / HIDE_MS, 0, 1); v = L.hidden ? 1 + (lo - 1) * k : lo + (1 - lo) * k; }
    if (v <= 0) return 0;
    let a = clamp(L.opacity ?? 1, 0, 1) * v;
    if (L.fs) fadeMs = L.fs * 1000; // a snapshot that fades in brings its own time
    if (fadeMs > 0) {
      if (L.born) a *= clamp((now - L.born) / fadeMs, 0, 1);
      if (L.dying) a *= clamp(1 - (now - L.dying) / fadeMs, 0, 1);
    } else if (L.dying) a = 0;
    return a;
  }
  // a particle carried by the wind: the layer's travel (P.T, anchored, so a change of speed or direction never makes
  // anything jump) times its own speed, plus the shove of a gust front passing over it; wrapped around the table with
  // a margin. Returns x, y, q (how much a gust has hold of it, 0 – 1) and v (its speed now, in times its steady speed).
  const NOGUST = { q: 0, v: 1 };
  function drift(P, i, sp, m = 1) {
    const mm = m + GUST_MAX;
    const sx = P.W + 2 * mm; const sy = P.H + 2 * mm;
    const bx = h(i + P.s) * sx + P.T.x * sp; const by = h(i * 5 + P.s) * sy + P.T.y * sp;
    if (!P.fronts.length) return { x: wrap(bx, -mm, sx), y: wrap(by, -mm, sy), ...NOGUST };
    const D = P.g * Math.min(sp * P.speed, GUST_MAX); // the biggest shove, for this particle
    const u = wrap(bx, -mm, sx) * P.dx + wrap(by, -mm, sy) * P.dy;
    let ox = 0; let oy = 0; let dv = 0; let q = 0;
    for (const F of P.fronts) {
      const tau = F.age - (u - P.u0) / P.uc; // seconds since this front reached it
      if (tau <= 0 || tau >= GR + GD) continue;
      let b; let db;
      if (tau < GR) { const z = tau / GR; b = z * z * (3 - 2 * z); db = (6 * z * (1 - z)) / GR; } else { const z = (tau - GR) / GD; b = 1 - z * z * (3 - 2 * z); db = (-6 * z * (1 - z)) / GD; }
      ox += F.a * b * F.cx; oy += F.a * b * F.cy; dv += F.a * db; q = Math.max(q, F.a * (tau < GR ? 1 : b));
    }
    return { x: wrap(bx + D * ox, -mm, sx), y: wrap(by + D * oy, -mm, sy), q: q * P.g, v: Math.max(0.2, 1 + (D * dv) / Math.max(0.01, sp * P.speed)) };
  }
  // lightning: flashes at random moments, more often with a higher amount
  function flashOf(L, t, amt = L.amount ?? 1, s = seedOf(L.id || 'bolt')) {
    const per = 7 / clamp(amt, 0.1, 4);
    const k = Math.floor(t / per);
    if (h(k * 13 + s) < 0.3) return null;
    const ph = t - k * per - h(k * 7 + s) * Math.max(0, per - 0.8);
    if (ph < 0 || ph > 0.55) return null;
    const a = ph < 0.06 ? 0.55 : ph > 0.12 && ph < 0.18 ? 0.42 : Math.max(0, 0.28 - ph * 0.5);
    return { k, ph, a, id: `${L.id}:${k}` };
  }
  // a branching bolt somewhere on the table, seen from above
  function bolt(ctx, W, H, seed, a, size, col) {
    const chains = [];
    // jagged: every step swings around the main direction, branches fork off now and then
    const grow = (x, y, ang, len, depth, salt) => {
      const n = depth ? 9 : 18;
      const pts = [[x, y]];
      chains.push({ pts, depth });
      let px = x; let py = y;
      for (let i = 0; i < n; i++) {
        const na = ang + (h(salt + i * 1.7) - 0.5) * 1.7;
        const step = (len / n) * (0.6 + h(salt + i * 2.9) * 0.8);
        px += Math.cos(na) * step; py += Math.sin(na) * step;
        pts.push([px, py]);
        if (depth < 2 && h(salt + i * 3.3) > 0.8) grow(px, py, ang + (h(salt + i) > 0.5 ? 1 : -1) * (0.4 + h(salt + i * 5) * 0.6), len * (0.3 + h(salt + i * 7) * 0.2), depth + 1, salt * 1.3 + i + 1);
      }
    };
    // centred on a point in the middle of the table, so the bolt crosses it instead of running off an edge
    const len = (3 + h(seed * 9.1) * 3) * size; const ang = h(seed * 7.7) * TAU;
    const cx = (0.25 + 0.5 * h(seed * 3.1)) * W; const cy = (0.25 + 0.5 * h(seed * 5.3)) * H;
    grow(cx - (Math.cos(ang) * len) / 2, cy - (Math.sin(ang) * len) / 2, ang, len, 0, seed);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [w, al, c] of [[0.45, 0.08, col], [0.16, 0.22, col], [0.045, 1, '#ffffff']]) {
      ctx.strokeStyle = rgba(c, al * a);
      for (const ch of chains) {
        ctx.lineWidth = (w * size) / (1 + ch.depth * 1.2);
        ctx.beginPath();
        ch.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  // "Strike now": one big flash on demand
  function strike(ctx, W, H, age, seed, col = '#e6eeff') {
    if (age < 0 || age > 0.9) return;
    const a = age < 0.07 ? 0.7 : age > 0.14 && age < 0.22 ? 0.5 : Math.max(0, 0.32 - age * 0.38);
    ctx.fillStyle = rgba(col, a);
    ctx.fillRect(-1, -1, W + 2, H + 2);
    // the bolt flickers twice and lingers a moment, big enough to read across the table
    const ba = age < 0.1 ? 1 : age < 0.16 ? 0.35 : age < 0.26 ? 1 : Math.max(0, 1 - (age - 0.26) / 0.4);
    if (ba > 0) bolt(ctx, W, H, seed, ba, Math.max(2.2, Math.min(W, H) / 6), col); // (I8: bigger, across much of the table; was / 9)
  }

  // (10 Dec 2026, Glinn: "change them in a way that they actually fall from top to bottom, so they fall inwards when
  // you're looking at the TV screen. Right now, they just fly over the screen") rain, hail, snow, ash, leaves and petals
  // are seen from above the middle of the screen (as Drop looks down): high up a thing lies further out and is bigger,
  // and it comes down onto the table toward the middle. Each one falls, lands where its round says, lies a moment there
  // (a splash, a bounce, a flake melting, a leaf) and starts again elsewhere. Their clock is the layer's anchored travel
  // (P.ts), so Speed never makes anything jump; the wind (the layer's way) has carried what is higher up the less far,
  // so it comes in from upwind; a gust shoves what is still in the air.
  // EYE: how high the eye is, times the drawing's longer side. FALL: n (at Amount 1), top (how high it starts, times the
  // eye's height), dur (seconds to come down at Speed 1), lie (seconds it lies), wind (inches it drifts a second),
  // gust (how much a gust has hold of it)
  const EYE = 1.1;
  const FALL = {
    rain: { n: 520, top: 0.56, dur: 0.85, lie: 0.55, wind: 2.2, gust: 0.35 }, // (more than when they flew across: near the middle a drop is a short dash)
    hail: { n: 190, top: 0.56, dur: 0.7, lie: 0.9, wind: 1.6, gust: 0.25 },
    snow: { n: 380, top: 0.5, dur: 8.5, lie: 2.2, wind: 0.9, gust: 1 },
    ash: { n: 260, top: 0.5, dur: 11, lie: 2.6, wind: 0.5, gust: 1 },
    leaves: { n: 80, top: 0.45, dur: 9, lie: 3.5, wind: 0.8, gust: 1.2 },
    petals: { n: 120, top: 0.45, dur: 12, lie: 3, wind: 0.8, gust: 1.2 },
  };
  // a hash of two whole numbers (a thing's number, its round), 0 … 1
  const hi = (a, b) => { let n = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  // a gust's hold on a spot (drift's, for what does not travel with the layer): its shove and how much it has hold
  function gustAt(P, x, y) {
    const u = x * P.dx + y * P.dy; let ox = 0; let oy = 0; let q = 0;
    for (const F of P.fronts) {
      const tau = F.age - (u - P.u0) / P.uc;
      if (tau <= 0 || tau >= GR + GD) continue;
      let b;
      if (tau < GR) { const z = tau / GR; b = z * z * (3 - 2 * z); } else { const z = (tau - GR) / GD; b = 1 - z * z * (3 - 2 * z); }
      ox += F.a * b * F.cx; oy += F.a * b * F.cy; q = Math.max(q, F.a * (tau < GR ? 1 : b));
    }
    return { ox, oy, q: q * P.g };
  }
  // the eye the weather is seen from: over the middle of the drawing, EYE times its longer side up (P.G, with Drop or Rise
  // on the map: theirs, over the middle of the TV). pr(x, y, z): where a point z high over the spot (x, y) is seen, and how
  // much bigger (s; z below 0: down in a pit, smaller). seen(x, y, z): nothing stands between it and the eye (11 Dec 2026)
  function eyeOf(P) {
    const G = P.G; const eye = G ? G.eye : EYE * Math.max(P.W, P.H); const cx = G ? G.cx : P.W / 2; const cy = G ? G.cy : P.H / 2;
    const pr = (x, y, z) => { const s = eye / (eye - z); return [cx + (x - cx) * s, cy + (y - cy) * s, s]; };
    // (the way up from it to the eye, eight steps up to the highest top: it must not pass through a pit's wall, the roof
    // round a pit, or a rise)
    const seen = G ? (x, y, z) => {
      const top = Math.max(0, G.zHi); if (z >= top) return true;
      for (let k = 1; k <= 8; k++) { const zz = z + ((top - z) * k) / 8; const f = (eye - zz) / (eye - z); if (G.at(cx + (x - cx) * f, cy + (y - cy) * f) > zz - 1e-4) return false; }
      return true;
    } : null;
    return { eye, cx, cy, pr, seen, at: G ? G.at : null };
  }
  // what of one kind is in the air now and what lies on the ground. fly: { i, c (its round), x, y (the spot below it), z
  // (how high), zf (0 where it lands, 1 at the top), u (0 … 1 of its fall), q (a gust's hold), k (how much faster than
  // its pace it falls), zg (the ground right under it) }, the highest last; lie: { i, c, x, y, z, ph (0 … 1 of its
  // lying) }; pr(x, y, z): where a point z high is seen, and how much bigger (s).
  // (11 Dec 2026, Glinn: "we also have to look at effects that affect ground. Like rain. It's hitting an invisible floor
  // right now") with Drop or Rise on the map it lands where the ground is: on a rise's top (it starts later, so it lands
  // when it would have), at the bottom of a pit (it falls on, faster the deeper, and lies there for what is left of its
  // round, a third of its lying at least); and what a wall or a rise hides is not drawn
  function falling(P, kind) {
    const F = FALL[kind]; const E = eyeOf(P); const { eye, pr } = E; const top = F.top * eye;
    const n = Math.floor(F.n * P.amt * Q); const cyc = F.dur + F.lie; const D = P.g * GUST_MAX * F.gust; const v = top / F.dur;
    // (14 Dec 2026, Glinn: snow "is still going downwards" at the bottom of the screen; "If nothing is set with the
    // wind, I always want them to fall in": a layer whose Direction nobody turned has no steady wind, so every flake
    // comes straight in toward the middle; a slow faller's drift was as big as its way in. Gusts still shove.)
    const wind = P.blow === false ? 0 : F.wind;
    const fly = []; const lie = [];
    for (let i = 0; i < n; i++) {
      const tt = P.ts + h(i * 7.31 + P.s) * cyc; const c = Math.floor(tt / cyc); const at = tt - c * cyc;
      const lx = hi(i * 3 + P.s, c) * P.W; const ly = hi(i * 5 + 1 + P.s, c + 7919) * P.H; // (where it lands this round)
      const zL = E.at ? Math.min(top * 0.9, E.at(lx, ly)) : 0; // (the ground there)
      const land = zL > 0 ? F.dur : zL < 0 ? Math.min(F.dur + 0.7 * F.lie, (top - zL) / v) : F.dur; const start = land - (zL > 0 ? (top - zL) / v : land);
      if (at < start) continue; // (a rise's top: not yet in the air)
      if (at >= land) { if (!E.seen || E.seen(lx, ly, zL)) lie.push({ i, c, x: lx, y: ly, z: zL, ph: (at - land) / (cyc - land) }); continue; }
      const left = land - at; const zf = left / (land - start);
      let x = lx - P.dx * wind * left; let y = ly - P.dy * wind * left; let q = 0;
      if (D > 0 && P.fronts.length) { const gq = gustAt(P, x, y); x += D * gq.ox * zf; y += D * gq.oy * zf; q = gq.q; }
      const z = zL + zf * (top - zL);
      if (E.seen && !E.seen(x, y, z)) continue;
      fly.push({ i, c, x, y, z, zf, u: (at - start) / (land - start), q, k: (top - zL) / (land - start) / v, zg: E.at ? E.at(x, y) : 0 });
    }
    // Rain already batches strokes by depth. Ordering within a stroke makes no difference.
    if (kind !== 'rain') fly.sort((a, b) => a.z - b.z);
    return { fly, lie, pr, top, eye, F, E, wind };
  }
  // a leaf (almond, its midrib) or a petal (a rounded drop), rx long, flat: how much of its width shows (it tumbles)
  function leafAt(ctx, x, y, rx, ang, flat, a, col, petal) {
    if (a <= 0.004 || rx <= 0) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1, Math.max(0.08, flat)); ctx.globalAlpha = Math.min(1, a);
    ctx.fillStyle = col; ctx.beginPath();
    if (petal) { ctx.moveTo(-rx, 0); ctx.quadraticCurveTo(-rx * 0.2, -rx * 0.75, rx * 0.55, -rx * 0.42); ctx.quadraticCurveTo(rx * 1.05, 0, rx * 0.55, rx * 0.42); ctx.quadraticCurveTo(-rx * 0.2, rx * 0.75, -rx, 0); }
    else { ctx.moveTo(-rx, 0); ctx.quadraticCurveTo(0, -rx * 0.62, rx, 0); ctx.quadraticCurveTo(0, rx * 0.62, -rx, 0); }
    ctx.fill();
    if (!petal) { ctx.strokeStyle = 'rgba(30,18,8,0.45)'; ctx.lineWidth = rx * 0.07; ctx.beginPath(); ctx.moveTo(-rx * 1.15, 0); ctx.lineTo(rx * 0.85, 0); ctx.stroke(); }
    ctx.restore();
  }

  const WDRAW = {
    rain(ctx, P) {
      const R = falling(P, 'rain'); const vz = R.top / R.F.dur;
      const blur = vz * 0.05 * Math.min(2, 0.7 + 0.3 * P.speed); // (how far it falls while the eye takes it in: its streak)
      ctx.lineCap = 'round';
      const bins = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]; const gust = new Path2D();
      for (const p of R.fly) {
        const dz = blur * (1 + 0.6 * p.q) * p.k; const back = (dz / (vz * p.k)) * R.wind; // (a moment ago: higher, a little upwind; 11 Dec 2026: down a pit it falls faster)
        const [ax, ay] = R.pr(p.x - P.dx * back, p.y - P.dy * back, Math.min(p.z + dz, R.eye * 0.9));
        const [bx, by] = R.pr(p.x, p.y, p.z);
        const path = p.q > 0.3 ? gust : bins[Math.min(3, Math.floor(p.zf * 4))];
        path.moveTo(ax, ay); path.lineTo(bx, by);
      }
      // low down thin and clear; higher up, nearer the eye, wider and fainter, the highest coming out of the grey
      const A = [0.6, 0.52, 0.38, 0.2]; const Wd = [0.022, 0.028, 0.036, 0.046];
      bins.forEach((b, j) => { ctx.lineWidth = Wd[j] * P.size; ctx.strokeStyle = rgba(P.col, A[j] * P.A); ctx.stroke(b); });
      ctx.lineWidth = 0.028 * P.size; ctx.strokeStyle = rgba(P.col, Math.min(1, 0.68 * P.A)); ctx.stroke(gust);
    },
    // (10 Dec 2026) with rain or hail: where their drops land (as many of them as Amount says); alone: here and there
    splash(ctx, P) {
      ctx.strokeStyle = P.col; ctx.fillStyle = P.col;
      const ring = (x, y, ph, i, s = 1) => { // (s: how much bigger it is seen: smaller down a pit, bigger on a rise)
        ctx.lineWidth = 0.012 * P.size * s;
        ctx.globalAlpha = (1 - ph) * 0.55 * P.A;
        ctx.beginPath(); ctx.arc(x, y, (0.025 + ph * 0.11) * P.size * s, 0, TAU); ctx.stroke();
        if (ph < 0.25) { // (a crown of droplets thrown up)
          ctx.globalAlpha = (0.25 - ph) * 2.4 * P.A;
          for (let q = 0; q < 3; q++) { const a = h(i * 3.1 + q) * TAU; const r = (0.03 + ph * 0.35) * P.size * s; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.008 * P.size * s, 0, TAU); ctx.fill(); }
        }
      };
      const RP = P.peer && P.peer();
      if (RP) {
        const R = falling(RP, RP.kind); const share = Math.min(1, P.amt * 0.8);
        for (const p of R.lie) { if (hi(p.i * 13 + 5, p.c) >= share) continue; const [x, y, s] = R.pr(p.x, p.y, p.z); ring(x, y, p.ph, p.i, s); }
        return;
      }
      const E = eyeOf(P); const n = Math.floor(70 * P.amt * Q);
      for (let i = 0; i < n; i++) {
        const u = P.ts / (0.45 + h(i * 3) * 0.4) + h(i * 11);
        const k = Math.floor(u); const ph = u - k;
        const x0 = h(i * 7 + k * 1.37 + P.s) * P.W; const y0 = h(i * 13 + k * 2.71 + P.s) * P.H;
        if (!E.at) { ring(x0, y0, ph, i); continue; }
        const z = E.at(x0, y0); if (!E.seen(x0, y0, z)) continue; // (11 Dec 2026: where the ground is, and only where it is seen)
        const [x, y, s] = E.pr(x0, y0, z); ring(x, y, ph, i, s);
      }
    },
    hail(ctx, P) {
      const R = falling(P, 'hail'); const vz = R.top / R.F.dur;
      const crisp = sprite(P.col, 0.6); const shade = sprite('#000000');
      // on the table: a bounce, then it lies and melts
      for (const p of R.lie) {
        const r = (0.025 + h(p.i * 9) * 0.02) * P.size;
        const hop = p.ph < 0.4 ? Math.sin((p.ph / 0.4) * Math.PI) * (0.04 + 0.05 * h(p.i * 5)) * R.top : 0;
        const a = h(p.i * 3.7) * TAU; const go = Math.min(1, p.ph / 0.4) * 0.35 * P.size;
        const [gx, gy, gs] = R.pr(p.x + Math.cos(a) * go, p.y + Math.sin(a) * go, p.z);
        if (hop > 0) dot(ctx, shade, gx, gy, r * 1.6 * gs, 0.25 * P.A);
        const [x, y, s] = R.pr(p.x + Math.cos(a) * go, p.y + Math.sin(a) * go, p.z + hop);
        dot(ctx, crisp, x, y, r * s, 0.9 * (1 - Math.max(0, p.ph - 0.4) / 0.6) * P.A);
      }
      ctx.strokeStyle = rgba(P.col, 0.3 * P.A); ctx.lineWidth = 0.016 * P.size; ctx.lineCap = 'round';
      ctx.beginPath();
      for (const p of R.fly) { const dz = vz * 0.025 * p.k; const [ax, ay] = R.pr(p.x, p.y, Math.min(p.z + dz, R.eye * 0.9)); const [bx, by] = R.pr(p.x, p.y, p.z); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); }
      ctx.stroke();
      for (const p of R.fly) { const [x, y, s] = R.pr(p.x, p.y, p.z); dot(ctx, crisp, x, y, (0.025 + h(p.i * 9) * 0.02) * P.size * s, 0.95 * (1 - 0.45 * p.zf) * P.A); }
    },
    snow(ctx, P, L) {
      const ash = L.type === 'ash'; const R = falling(P, ash ? 'ash' : 'snow');
      const crisp = sprite(P.col, 0.35); const soft = sprite(P.col, 0); const glow = ash ? sprite('#ff8a2a', 0.4) : null;
      // on the table: it lies a moment and melts (ash greys away)
      for (const p of R.lie) { const [x, y, s] = R.pr(p.x, p.y, p.z); dot(ctx, crisp, x, y, (0.03 + h(p.i * 9) * 0.04) * P.size * s, (ash ? 0.5 : 0.7) * (1 - p.ph) * P.A); }
      for (const p of R.fly) {
        const sw = Math.sin(P.t * 0.8 + p.i) * 0.35 * p.zf; // (sways across the wind, less as it nears the table)
        const [x, y, s] = R.pr(p.x - P.dy * sw, p.y + P.dx * sw, p.z);
        const a = (ash ? 0.62 : 0.88) * Math.min(1, p.u / 0.12) * (1 - 0.3 * p.zf) * P.A; // (out of the sky; near the eye a little see-through)
        const r = (0.035 + h(p.i * 9) * 0.055) * P.size * s;
        if (p.zf > 0.55) dot(ctx, soft, x, y, r * 1.3, a); else dot(ctx, crisp, x, y, r, a); // (near the eye: out of focus)
        if (ash && p.i % 9 === 0) {
          ctx.globalCompositeOperation = 'lighter';
          dot(ctx, glow, x, y, 0.05 * P.size * s, (0.5 + 0.5 * Math.sin(P.t * 5 + p.i)) * Math.min(1, p.u / 0.12) * P.A);
          ctx.globalCompositeOperation = 'source-over';
        }
      }
    },
    // (review 14 Dec 2026, point 14: they rose "up the screen", one side of the table) each ember rises from a spot on
    // the ground toward the eye over the TV's middle (eyeOf: the falling weather's, backwards), so they go outward,
    // grow a little and fade; in the middle they come straight at you. Turned to a way by the GM: that wind carries the
    // spots as before (calm, the default: outward only). Their round runs on the layer's anchored clock (P.ts)
    embers(ctx, P, L) {
      ctx.globalCompositeOperation = 'lighter';
      const n = Math.floor(120 * P.amt * P.dens * Q);
      const glow = sprite(P.col); const core = sprite(mix(P.col, '#fff2c0', 0.6), 0.5);
      const { eye, pr } = eyeOf(P); const top = 0.3 * eye; const wind = !!(L && L.dir != null);
      for (let i = 0; i < n; i++) {
        const dur = 4.5 + 3 * h(i * 7); const u = P.ts / dur + h(i * 11 + P.s); const c = Math.floor(u); const ph = u - c;
        let x; let y;
        if (wind) { const p = drift(P, i, 0.8 * (0.6 + h(i * 3)), 0.5); const sw = Math.sin(P.t * 1.3 + i) * 0.45; x = p.x - P.dy * sw; y = p.y + P.dx * sw; } else {
          const a = hi(i * 9 + P.s, c) * TAU; const sw = Math.sin(P.t * 1.3 + i) * 0.45 * ph;
          x = hi(i * 3 + P.s, c) * P.W + Math.cos(a) * sw; y = hi(i * 5 + 1 + P.s, c + 7919) * P.H + Math.sin(a) * sw;
        }
        const [sx, sy, k] = pr(x, y, ph * top);
        const fl = (0.55 + 0.45 * Math.sin(P.t * 6 + i)) * Math.min(1, ph / 0.08) * (1 - ph);
        dot(ctx, glow, sx, sy, 0.12 * P.size * k, 0.25 * fl * P.A);
        dot(ctx, core, sx, sy, 0.035 * P.size * k, 0.9 * fl * P.A);
      }
    },
    leaves(ctx, P, L) {
      const petals = L.type === 'petals'; const R = falling(P, petals ? 'petals' : 'leaves');
      const cols = L.color ? [L.color] : petals ? ['#f6b8c9', '#f9d6e0', '#eea3bb', '#fff0f4'] : ['#a0522d', '#c58b2b', '#6b8e23', '#8b3a1a'];
      const rx = (petals ? 0.09 : 0.17) * P.size; const shade = sprite('#000000');
      // on the table: flat and still, fading
      for (const p of R.lie) { const [x, y, s] = R.pr(p.x, p.y, p.z); leafAt(ctx, x, y, rx * s, hi(p.i, p.c) * TAU, 0.85, 0.85 * (1 - p.ph * p.ph) * P.A, cols[p.i % cols.length], petals); }
      // their shadows on the ground right below them, smaller and darker as they come down (11 Dec 2026: on a rise's top or
      // down a pit where that is the ground; not where it is hidden)
      for (const p of R.fly) {
        if (R.E.seen && !R.E.seen(p.x, p.y, p.zg)) continue;
        const [x, y, s] = R.pr(p.x, p.y, p.zg); dot(ctx, shade, x, y, rx * s * (1 + 2.2 * p.zf), 0.2 * (1 - p.zf) * Math.min(1, p.u / 0.15) * P.A);
      }
      for (const p of R.fly) {
        const sw = Math.sin(P.t * 1.1 + p.i) * 0.6 * p.zf; // (flutters from side to side)
        const [x, y, s] = R.pr(p.x - P.dy * sw, p.y + P.dx * sw, p.z);
        const ang = ((P.t * (0.8 + h(p.i * 7)) * 2) % TAU) + p.i;
        leafAt(ctx, x, y, rx * s, ang, Math.abs(Math.cos(P.t * 2 + p.i)), 0.88 * Math.min(1, p.u / 0.12) * P.A, cols[p.i % cols.length], petals);
      }
    },
    sand(ctx, P) {
      const haze = sprite(P.col);
      for (let i = 0; i < 8; i++) { const p = drift(P, i + 900, 1.1, 5); dot(ctx, haze, p.x, p.y, (3.5 + h(i * 3) * 2) * P.size, (0.1 + 0.1 * p.q) * P.A, 1.6); }
      const n = Math.floor(380 * P.amt * P.dens * Q);
      ctx.lineWidth = 0.014 * P.size;
      const calm = new Path2D(); const gust = new Path2D();
      for (let i = 0; i < n; i++) {
        const p = drift(P, i, 3.5 + h(i * 3) * 2.5, 0.5);
        const wob = Math.sin(P.t * 1.6 + i) * 0.08;
        // faster grains draw longer streaks (instead of jumping from frame to frame)
        const len = (0.2 + h(i * 7) * 0.2) * P.size * clamp(0.6 + 0.4 * P.speed * p.v, 0.6, 6);
        const x = p.x - P.dy * wob; const y = p.y + P.dx * wob;
        const path = p.q > 0.3 ? gust : calm;
        path.moveTo(x, y); path.lineTo(x - P.dx * len, y - P.dy * len);
      }
      ctx.strokeStyle = rgba(P.col, 0.45 * P.A); ctx.stroke(calm);
      ctx.strokeStyle = rgba(P.col, Math.min(1, 0.75 * P.A)); ctx.stroke(gust);
    },
    // (10 Dec 2026) fog banks: shaped banks and wisps in three layers, as if at three heights: the lowest small and slow,
    // the highest (nearest the eye) bigger, faster and fainter, each stretched along the wind; a thin veil under them
    fog(ctx, P) {
      const m = ctx.getTransform(); const tile = tinted(cloudTile('fog'), P.col);
      const ang = (Math.atan2(P.dy, P.dx) * 180) / Math.PI; const k = clamp(P.amt, 0.1, 3);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const Wd = ctx.canvas.width; const Hd = ctx.canvas.height;
      ctx.globalAlpha = Math.min(1, 0.02 * k * P.A); ctx.fillStyle = P.col; ctx.fillRect(0, 0, Wd, Hd);
      for (const [sz, v, al, rot, sx, o] of [[14, 0.22, 0.14, 0, 1.7, 0], [21, 0.36, 0.1, 23, 1.5, 7.3], [32, 0.58, 0.07, -17, 1.4, 19.1]]) {
        if ((detail === 0 && sz !== 14) || (detail === 1 && sz === 32)) continue;
        const opacity = detail === 2 ? al : detail === 1 ? al * 1.25 : 0.29;
        ctx.globalAlpha = Math.min(1, opacity * Math.min(1.7, 0.4 + 0.6 * k) * P.A);
        ctx.fillStyle = patternAt(ctx, tile, m, sz * P.size, P.T.x * v + o * sz, P.T.y * v + o * 0.6 * sz, ang + rot, sx);
        ctx.fillRect(0, 0, Wd, Hd);
      }
      ctx.restore();
    },
    // (10 Dec 2026) cloud shadows: shaped clouds, two layers of different size and pace over each other, so the shapes
    // change as they pass and never repeat in sight
    clouds(ctx, P) {
      const m = ctx.getTransform(); const tile = tinted(cloudTile('cloud'), P.col);
      const ang = (Math.atan2(P.dy, P.dx) * 180) / Math.PI; const k = clamp(0.5 + 0.5 * P.amt, 0.3, 2);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const Wd = ctx.canvas.width; const Hd = ctx.canvas.height;
      for (const [sz, v, al, rot, sx, o] of [[28, 0.38, 0.3, 0, 1.25, 0], [41, 0.3, 0.18, 31, 1.15, 0.37]]) {
        ctx.globalAlpha = Math.min(1, al * k * P.A);
        ctx.fillStyle = patternAt(ctx, tile, m, sz * P.size, P.T.x * v + o * sz, P.T.y * v + o * 1.7 * sz, ang + rot, sx);
        ctx.fillRect(0, 0, Wd, Hd);
      }
      ctx.restore();
    },
    lightning(ctx, P, L) {
      const f = flashOf(L, P.t, P.amt, P.s);
      if (!f) return;
      ctx.fillStyle = rgba(P.col, f.a * P.A);
      ctx.fillRect(-1, -1, P.W + 2, P.H + 2);
      if (f.ph < 0.22) bolt(ctx, P.W, P.H, f.k + P.s, (1 - f.ph / 0.22) * P.A, P.size, P.col);
    },
    fireflies(ctx, P) {
      ctx.globalCompositeOperation = 'lighter';
      const glow = sprite(P.col); const core = sprite(mix(P.col, '#ffffff', 0.5), 0.5);
      const n = Math.floor(40 * P.amt * Q);
      const tt = P.ts * 0.25;
      for (let i = 0; i < n; i++) {
        const x = h(i + P.s) * P.W + Math.sin(tt * (0.7 + h(i * 3)) + i) * 0.9 + Math.sin(tt * 2.3 + i * 1.3) * 0.25;
        const y = h(i * 5 + P.s) * P.H + Math.cos(tt * (0.6 + h(i * 7)) + i * 2) * 0.7 + Math.sin(tt * 1.9 + i) * 0.25;
        const b = Math.max(0, Math.sin(P.ts * (0.9 + h(i * 11) * 0.8) + i * 2.1)) ** 3;
        dot(ctx, glow, x, y, 0.22 * P.size, 0.35 * b * P.A);
        dot(ctx, core, x, y, 0.035 * P.size, 0.95 * b * P.A);
      }
    },
    spores(ctx, P) {
      const img = sprite(P.col, 0.3);
      const n = Math.floor(90 * P.amt * P.dens * Q);
      for (let i = 0; i < n; i++) {
        const p = drift(P, i, 0.12 + h(i * 3) * 0.12, 0.5);
        const w1 = Math.sin(P.t * 0.6 + i) * 0.3;
        dot(ctx, img, p.x - P.dy * w1, p.y + P.dx * w1, (0.018 + h(i * 9) * 0.025) * P.size, (0.35 + 0.3 * Math.sin(P.t + i)) * P.A);
      }
    },
    // ---------- Beta 2 ----------
    // light rippling over the whole table, as on the bottom of shallow water
    caustics(ctx, P) {
      const m = ctx.getTransform();
      const tile = causticTile(P.col);
      const v = 0.18;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = Math.min(1, 0.07 * P.A);
      ctx.fillStyle = '#1e6f9a';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.globalCompositeOperation = 'lighter';
      const sz = 7.5 * P.size;
      ctx.globalAlpha = Math.min(1, 0.17 * P.A * Math.min(2, P.amt));
      ctx.fillStyle = patternAt(ctx, tile, m, sz, P.T.x * v, P.T.y * v, 0);
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.globalAlpha = Math.min(1, 0.14 * P.A * Math.min(2, P.amt));
      ctx.fillStyle = patternAt(ctx, tile, m, sz * 1.41, -P.T.y * v * 0.8, P.T.x * v * 0.8, 33);
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
    },
    // bubbles come up here and there, wobble, and pop
    // (review 14 Dec 2026, point 14) rising to the surface is rising toward the eye over the TV's middle: they spread
    // outward as they come up and grow a little (they drifted "up the screen"); their way only when the GM turned it
    bubbles(ctx, P, L) {
      const n = Math.floor(120 * P.amt * Q);
      const hi = sprite('#ffffff', 0.5);
      ctx.strokeStyle = P.col;
      const { eye, pr } = eyeOf(P); const top = 0.2 * eye; const wd = L && L.dir != null ? 0.4 : 0;
      for (let i = 0; i < n; i++) {
        const u = P.ts / (2.4 + h(i * 3) * 2) + h(i * 11 + P.s);
        const k = Math.floor(u); const ph = u - k;
        const [x, y, zk] = pr(h(i * 7 + k * 1.37 + P.s) * P.W + P.dx * ph * wd + Math.sin(P.t * 3 + i) * 0.03, h(i * 13 + k * 2.71 + P.s) * P.H + P.dy * ph * wd + Math.cos(P.t * 2.7 + i) * 0.03, Math.min(ph, 0.86) * top);
        const r = (0.06 + 0.15 * h(i * 5 + k) ** 1.5) * P.size * (0.4 + 0.6 * Math.min(1, ph / 0.8)) * zk;
        if (ph < 0.86) {
          ctx.globalAlpha = Math.min(1, 0.8 * P.A * Math.min(1, ph * 6));
          ctx.lineWidth = Math.max(0.014, r * 0.16);
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
          dot(ctx, hi, x - r * 0.35, y - r * 0.35, r * 0.3, 0.7 * P.A);
        } else { // pop: a ring that opens and is gone
          const q = (ph - 0.86) / 0.14;
          ctx.globalAlpha = Math.min(1, (1 - q) * 0.5 * P.A);
          ctx.lineWidth = 0.006;
          ctx.beginPath(); ctx.arc(x, y, r * (1 + q * 1.8), 0, TAU); ctx.stroke();
        }
      }
    },
    // the wind itself: long thin streaks rushing past, bowing a little
    wind(ctx, P) {
      const n = Math.floor(120 * P.amt * P.dens * Q);
      ctx.lineCap = 'round';
      ctx.strokeStyle = P.col;
      ctx.lineWidth = 0.028 * P.size;
      for (let i = 0; i < n; i++) {
        const p = drift(P, i, 4.5 + h(i * 3) * 3, 3);
        const k = 1 - 0.45 * P.g + 1.6 * p.q; // with gusts: fainter between them, strong where one blows
        const stretch = clamp(0.7 + 0.3 * P.speed * p.v, 0.7, 3.5);
        const life = fract(P.t * (0.22 + h(i * 7) * 0.18) + h(i * 9));
        const a = Math.sin(Math.PI * life) ** 2;
        if (a < 0.03) continue;
        const len = (1.2 + h(i * 5) * 1.8) * P.size * stretch;
        const bow = (h(i * 13) - 0.5) * 0.5 + Math.sin(P.t * 0.8 + i) * 0.15;
        const x1 = p.x - P.dx * len; const y1 = p.y - P.dy * len;
        ctx.globalAlpha = Math.min(1, 0.55 * a * P.A * k);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo((p.x + x1) / 2 - P.dy * bow, (p.y + y1) / 2 + P.dx * bow, p.x, p.y);
        ctx.stroke();
      }
    },
    // heat rising off the ground: faint bands of brighter and darker air wavering upwards (a shimmer, not a
    // real distortion of the picture: that would cost the TV too much)
    // (review 14 Dec 2026, point 14: the bands slid "up the screen") the bands flow outward from the TV's middle, as
    // the heat rises toward the eye over it: each pattern swells about that middle, twice over a round, and fades out as
    // its twin (half a round behind) fades in, so nothing jumps. The round runs on the layer's anchored clock (P.ts)
    haze(ctx, P) {
      const m = ctx.getTransform();
      const E = eyeOf(P); const ex = m.e + E.cx * m.a; const ey = m.f + E.cy * m.a;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const Wd = ctx.canvas.width; const Hd = ctx.canvas.height;
      ctx.globalAlpha = Math.min(1, 0.05 * P.A * P.amt);
      ctx.fillStyle = P.col;
      ctx.fillRect(0, 0, Wd, Hd);
      const L2 = [[tinted(noiseTile(), P.col), 'lighter', 0.09, 1.6, 0, 2.5], [tinted(noiseTile(), '#2a1a08'), 'source-over', 0.045, 1.15, 0.37, 2.2]];
      for (const [tile, op, al, sz, salt, sx] of L2) {
        let byG = pats.get(tile); if (!byG) { byG = new WeakMap(); pats.set(tile, byG); }
        let pat = byG.get(ctx); if (!pat) { pat = ctx.createPattern(tile, 'repeat'); byG.set(ctx, pat); }
        const k = (m.a * sz * P.size) / tile.width;
        ctx.globalCompositeOperation = op;
        for (let j = 0; j < 2; j++) {
          const u = P.ts * 0.045 + salt + j / 2; const c = Math.floor(u); const q = u - c; // (q: 0 … 1 of its round)
          const rot = (c * 47 + j * 90) % 360; const ox = h(c * 3.7 + salt) * tile.width; const oy = h(c * 5.3 + salt) * tile.width;
          pat.setTransform(new DOMMatrix().translateSelf(ex, ey).scaleSelf(2 ** q, 2 ** q).rotateSelf(rot).scaleSelf(k * sx, k).translateSelf(-ox, -oy));
          ctx.globalAlpha = Math.min(1, 0.8 * al * P.A * P.amt * Math.sin(Math.PI * q)); // (0.8: the two together about as strong as the one before)
          ctx.fillStyle = pat;
          ctx.fillRect(0, 0, Wd, Hd);
        }
      }
      ctx.restore();
    },
  };
  WDRAW.ash = WDRAW.snow;
  WDRAW.neon = () => {}; // (Neon fog lies on the map, on a layer of its own: scene-view.js drawWet)
  WDRAW.petals = WDRAW.leaves;

  // G (11 Dec 2026): with Drop or Rise on the map, the ground under the weather: { eye, cx, cy, zHi, at(x, y) } (falling)
  function weather(ctx, w, W, H, t, now = Date.now(), G = null) {
    if (!w || !Array.isArray(w.layers)) return;
    const fadeMs = FXDATA.CHANGE_S * 1000; // (review 14 Dec, second walkthrough: one time for every change)
    // (10 Dec 2026) a layer's frame; peer: for Splashes, the rain or hail they splash for
    const mk = (L, A) => {
      const def = wtype(L.type);
      const s = seedOf(L.id || L.type);
      const speed = clamp(L.speed ?? 1, 0.05, 10);
      const g = def.nogust ? 0 : clamp(L.gust || 0, 0, 1);
      const ang = (L.dir ?? def.dir ?? 90) * D2R;
      const dx = Math.cos(ang); const dy = Math.sin(ang);
      const tr = FXDATA.wxTravel(L, t); // T: where the wind has carried things (anchored); ts: how far
      // gust fronts start just upwind of the table and cross it in GUST_CROSS seconds
      const u0 = Math.min(0, W * dx) + Math.min(0, H * dy) - 1; const u1 = Math.max(0, W * dx) + Math.max(0, H * dy) + 1;
      const P = {
        W, H, t, T: tr, ts: tr.s, A, s, g, speed, dx, dy, blow: L.dir != null && L.dir !== def.dir, // (14 Dec 2026: blow: the GM turned its Direction himself; a layer added from its tile carries its kind's own way, which counts as untouched)
        fronts: gustFronts(t, g, s % 7, ang), u0, uc: (u1 - u0) / GUST_CROSS,
        dens: ((W + 2 + 2 * GUST_MAX) * (H + 2 + 2 * GUST_MAX)) / ((W + 2) * (H + 2)), // the wider wrap margin, made up for
        amt: clamp(L.amount ?? 1, 0.05, 4), size: clamp(L.size ?? 1, 0.2, 4),
        col: L.color || def.color || '#ffffff', kind: L.type, G,
      };
      return P;
    };
    const falls = w.layers.find((x) => (x.type === 'rain' || x.type === 'hail') && !x.hidden && layerAlpha(x, now, fadeMs) > 0.003);
    for (const L of w.layers) {
      const A = layerAlpha(L, now, fadeMs);
      if (A <= 0.003 || !WDRAW[L.type]) continue;
      const P = mk(L, A);
      if (L.type === 'splash' && falls) P.peer = () => mk(falls, 1);
      ctx.save();
      ctx.globalAlpha = 1;
      WDRAW[L.type](ctx, P, L);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  // lightning flashes going on right now (the table plays thunder for them)
  function flashes(w, t, now = Date.now()) {
    const out = [];
    if (!w || !Array.isArray(w.layers)) return out;
    const fadeMs = FXDATA.CHANGE_S * 1000; // (review 14 Dec, second walkthrough: one time for every change)
    for (const L of w.layers) {
      if (L.type !== 'lightning' || L.hidden || L.thunder === false || layerAlpha(L, now, fadeMs) < 0.2) continue;
      const f = flashOf(L, t);
      if (f && f.ph < 0.2) out.push({ ...f, size: L.size ?? 1 });
    }
    return out;
  }
  const weatherOn = (w) => !!(w && Array.isArray(w.layers) && w.layers.some((l) => !l.hidden || hidK > 0 || (l.hidAt && Date.now() - l.hidAt < HIDE_MS + 200))); // (YF6, YF8: fading out; faint on the GM screen)

  // =====================================================================
  // Spell areas
  // =====================================================================
  // Deterministic point inside the template.
  function inside(tpl, i, salt) {
    const [x0, y0, x1, y1] = tpl.bbox;
    for (let k = 0; k < 10; k++) {
      const x = x0 + h(i * 31 + k * 7 + salt) * (x1 - x0);
      const y = y0 + h(i * 37 + k * 11 + salt * 3) * (y1 - y0);
      if (tpl.contains(x, y)) return [x, y];
    }
    return [tpl.cx, tpl.cy];
  }

  // envelope: how strong the spell is right now (cast flash, steady loop, fade out)
  function envelope(sp, now) {
    const tb = Math.max(0, (now - sp.t0) / 1000);
    const intro = Math.min(1, tb / 0.35);
    const level = sp.mode === 'stay' ? 0.85 : tb < 1.4 ? 1 : Math.max(0.35, 1 - (tb - 1.4) * 0.35);
    const fade = sp.expires ? clamp((sp.expires - now) / 1200, 0, 1) : 1;
    return { tb, intro, level, A: intro * fade };
  }

  // the look of a spell, with its own colour if the GM picked one
  function skinOf(sp) {
    const base = FXDATA.SKINS[sp.skin] || FXDATA.SKINS.arcane;
    return sp.color ? { ...base, c: sp.color, l: mix(sp.color, '#ffffff', 0.6), d: mix(sp.color, '#000000', 0.7) } : base;
  }

  // the squares of an area as one path, and the line round them all (an edge two squares share is inside)
  const cellPathCache = new WeakMap();
  function cellPaths(cells) {
    let p = cellPathCache.get(cells); if (p) return p;
    const fill = new Path2D(); const rim = new Path2D(); const edges = new Map();
    // (26 Dec 2026: a corner two hexes share is worked out from two middles, a hair apart: the one there already within a
    // hair is it. Rounded alone, some fell to two sides, and lines showed inside the area)
    const ids = new Map(); const spot = (x, y) => { const X = Math.round(x * 200); const Y = Math.round(y * 200); const k0 = `${X},${Y}`; if (ids.has(k0)) return k0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = `${X + i},${Y + j}`; if (ids.has(k)) return k; } ids.set(k0, 1); return k0; };
    for (const c of cells) {
      const q = c.poly; const n = q.length;
      fill.moveTo(q[0], q[1]); for (let i = 2; i < n; i += 2) fill.lineTo(q[i], q[i + 1]); fill.closePath();
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n; const a = spot(q[i], q[i + 1]); const b = spot(q[j], q[j + 1]); const k = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (edges.has(k)) edges.set(k, null); else edges.set(k, [q[i], q[i + 1], q[j], q[j + 1]]);
      }
    }
    for (const e of edges.values()) if (e) { rim.moveTo(e[0], e[1]); rim.lineTo(e[2], e[3]); }
    p = { fill, rim }; cellPathCache.set(cells, p); return p;
  }
  function spell(ctx, sp, tpl, cells, now, opts = {}) {
    // (7 Dec 2026) a Cyberpunk RED area placed before its preset had a look of its own: drawn in the new one (a copy
    // only for such old areas)
    if (typeof RULES_CPRED === 'object' && RULES_CPRED.lookOf) { const k = RULES_CPRED.lookOf(sp); if (k !== sp.skin) sp = { ...sp, skin: k }; }
    const sk = skinOf(sp);
    const env = envelope(sp, now);
    const { tb, level } = env;
    // (7 Dec 2026) Cyberpunk RED's eleven play their own arrival (a shot, a blast): not faded in over the first third of a second
    const A = (typeof Grenades === 'object' && Grenades.CP && Grenades.CP.has(sp.skin) ? (sp.expires ? Math.min(1, Math.max(0, (sp.expires - now) / 1200)) : 1) : env.A) * (opts.alpha ?? 1);
    if (A <= 0.003) return;
    const t = now / 1000;
    const S = tpl.S || tpl.extent;
    const s = seedOf(sp.id);
    const lw = opts.px || 0.02; // one screen pixel in inches

    // affected squares under everything
    // (25 Dec 2026) "Squares only": the squares alone, clearer, with a line round them all; no effect, no outline
    if (cells && cells.length && opts.squares === 'only') {
      const p = cellPaths(cells); const a = env.A * (opts.alpha ?? 1);
      ctx.fillStyle = rgba(sk.c, 0.36 * a); ctx.fill(p.fill);
      ctx.strokeStyle = rgba(sk.l, 0.3 * a); ctx.lineWidth = lw * 1.2; ctx.stroke(p.fill);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = rgba('#000000', 0.45 * a); ctx.lineWidth = lw * 5; ctx.stroke(p.rim);
      ctx.strokeStyle = rgba(sk.l, 0.95 * a); ctx.lineWidth = lw * 2.5; ctx.stroke(p.rim);
      if (opts.selected) { Geom.tracePath(ctx, tpl); ctx.strokeStyle = '#e3963e'; ctx.lineWidth = lw * 3; ctx.setLineDash([lw * 8, lw * 5]); ctx.stroke(); ctx.setLineDash([]); }
      return;
    }
    if (cells && cells.length && opts.squares) {
      ctx.beginPath();
      for (const c of cells) { ctx.moveTo(c.poly[0], c.poly[1]); for (let i = 2; i < c.poly.length; i += 2) ctx.lineTo(c.poly[i], c.poly[i + 1]); ctx.closePath(); }
      ctx.fillStyle = rgba(sk.c, 0.2 * A);
      ctx.fill();
      ctx.strokeStyle = rgba(sk.l, 0.45 * A);
      ctx.lineWidth = lw * 1.5;
      ctx.stroke();
    }

    // Second Builder (second-spell-looks): with a graphics card the area is drawn by spell-gl.js; the old drawing
    // below stays for PCs without one
    // (6 Dec 2026: the grenades and the EMP of Cyberpunk RED have a drawing of their own, grenades.js)
    if (tpl.loop) { ctx.save(); Geom.tracePath(ctx, tpl); ctx.clip(); } // (26 Dec 2026: an aura on hexes: the round glow ends at the hexes it counts)
    const ground = !!(FXDATA.SKINS[sp.skin] && FXDATA.SKINS[sp.skin].ground) && spellGround(ctx, sp, tpl, now, A, opts); // (YF11: Web and Grease as webs and oil)
    const own = !ground && typeof Grenades === 'object' && Grenades.has(sp.skin) && Grenades.draw(ctx, sp, tpl, env, now, { ...opts, alpha: A, quality: Q }); // (7 Dec 2026: and the other eleven of that game, their fields by SpellGL at the effects' quality)
    const gpu = ground || own || (!opts.flat && typeof SpellGL === 'object' && SpellGL.draw(ctx, sp, tpl, sk, env, now, { alpha: A, cell: opts.cell, seed: s, quality: Q }));
    if (tpl.loop) ctx.restore();
    if (!gpu) {
    ctx.save();
    Geom.tracePath(ctx, tpl);
    ctx.clip();
    // body
    const dark = sp.skin === 'darkness';
    const g = ctx.createRadialGradient(tpl.origin.x, tpl.origin.y, 0, tpl.origin.x, tpl.origin.y, tpl.extent);
    g.addColorStop(0, rgba(dark ? sk.d : sk.c, (dark ? 0.9 : 0.3) * A * (0.6 + 0.4 * level)));
    g.addColorStop(1, rgba(dark ? sk.c : sk.d, (dark ? 0.86 : 0.16) * A * (0.6 + 0.4 * level)));
    ctx.fillStyle = g;
    ctx.fillRect(tpl.bbox[0], tpl.bbox[1], tpl.bbox[2] - tpl.bbox[0], tpl.bbox[3] - tpl.bbox[1]);
    particles(ctx, sp, tpl, sk, t, tb, S, s, A * level, lw);
    // cast flash
    if (tb < 0.5) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgba(sk.l, 0.55 * (1 - tb / 0.5) * A);
      ctx.fillRect(tpl.bbox[0], tpl.bbox[1], tpl.bbox[2] - tpl.bbox[0], tpl.bbox[3] - tpl.bbox[1]);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();

    // shockwave from the point of origin while casting
    if (tb < 0.8) {
      const ph = tb / 0.8;
      ctx.globalAlpha = (1 - ph) * A;
      ctx.strokeStyle = sk.l;
      ctx.lineWidth = Math.max(lw * 2, S * 0.015);
      ctx.beginPath();
      ctx.arc(tpl.origin.x, tpl.origin.y, Math.max(0.01, ph * S), 0, TAU);
      ctx.save();
      Geom.tracePath(ctx, tpl);
      ctx.clip();
      ctx.beginPath();
      ctx.arc(tpl.origin.x, tpl.origin.y, Math.max(0.01, ph * S), 0, TAU);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    } // (the old drawing)
    // outline
    // (7 Dec 2026, Glinn's mock-ups) Cyberpunk RED's own areas: a dark line under it, so it reads on a bright map too; a
    // burst that is over keeps its outline faint and dashed: where it was
    const cp = typeof Grenades === 'object' && Grenades.CP && Grenades.CP.has(sp.skin); const spent = cp && !opts.selected ? Grenades.spent(sp, now) : 0;
    Geom.tracePath(ctx, tpl);
    if (spent > 0.5) ctx.setLineDash([lw * 5, lw * 5]);
    if (cp && !opts.selected) { ctx.strokeStyle = rgba('#000000', 0.55 * A * (1 - 0.6 * spent)); ctx.lineWidth = lw * 3.5; ctx.stroke(); }
    ctx.strokeStyle = rgba(opts.selected ? '#e3963e' : sk.l, (opts.selected ? 1 : cp ? 0.9 - 0.55 * spent : 0.75) * A);
    ctx.lineWidth = opts.selected ? lw * 3 : cp ? lw * 1.6 : lw * 2;
    if (opts.selected) ctx.setLineDash([lw * 8, lw * 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // (YF11) a spell area drawn as a painted element (Web: webs; Grease: an oil slick): a box over the area, with dots as
  // the Elements' boxes have (mapstate.js groundStrokes), clipped to the area's own shape; made again when it moves
  const grounds = new Map();
  function spellGround(ctx, sp, tpl, now, A, opts) {
    const b = tpl.bbox; if (!b || !(b[2] > b[0] && b[3] > b[1])) return false;
    const g = opts.cell > 0 ? opts.cell : Math.max(0.01, (b[2] - b[0]) / 4);
    const [x0, y0, x1, y1] = b; const preset = FXDATA.SKINS[sp.skin].ground;
    const key = `${preset}|${sp.color || ''}|${b.map((v) => Math.round(v * 100)).join(',')}|${Math.round(g * 1000)}`;
    let fx = grounds.get(sp.id);
    if (!fx || fx._k !== key) {
      const strokes = [{ sid: 'm', r: 0, poly: true, pts: [x0, y0, x1, y0, x1, y1, x0, y1] }];
      let s = g * 0.9; const rows = ((x1 - x0) / s) * ((y1 - y0) / s); if (rows > 380) s *= Math.sqrt(rows / 380);
      const dotR = (g * 0.55 * s) / (g * 0.9); let n = 0;
      for (let y = y0 + s / 2; y < y1 && n < 400; y += s) for (let x = x0 + s / 2; x < x1 && n < 400; x += s) { const d = Math.min(x - x0, x1 - x, y - y0, y1 - y); if (d >= g * 0.15) strokes.push({ sid: `d${n++}`, r: Math.min(dotR, d), pts: [x, y], nm: true }); }
      if (!n) strokes.push({ sid: 'd0', r: Math.max(0.05, Math.min(g * 0.4, (x1 - x0) / 2, (y1 - y0) / 2)), pts: [(x0 + x1) / 2, (y0 + y1) / 2], nm: true });
      fx = { id: `sp-${sp.id}`, kind: 'region', preset, strokes, intensity: 1, color: sp.color || null, density: 1, speed: 1, _k: key };
      grounds.set(sp.id, fx); if (grounds.size > 64) grounds.delete(grounds.keys().next().value);
    }
    ctx.save();
    Geom.tracePath(ctx, tpl);
    ctx.clip();
    try { region(ctx, A < 0.999 ? { ...fx, intensity: A } : fx, now / 1000 - FXDATA.TBASE, g); } finally { ctx.restore(); } // (the animation's small time, never the raw one)
    return true;
  }
  function particles(ctx, sp, tpl, sk, t, tb, S, s, A, lw) {
    const P = (i, salt = 0) => inside(tpl, i + s, salt);
    switch (FXDATA.lookOf(sp.skin)) { // (5 Dec 2026: a Remaster damage name is drawn as the look it is a name over)
      case 'fire': {
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 46; i++) {
          const [x, y] = P(i);
          const ph = fract(t * 1.2 + h(s + i));
          const k = rise(x + Math.sin(t * 6 + i) * S * 0.01, y, ph * S * 0.12, 0, -ph * S * 0.12); // (point 14: the licks' tips at their own height, toward the table's eye)
          dot(ctx, sprite(i % 3 ? sk.c : sk.l), RX, RY, S * 0.075 * (1 - ph * 0.6) * k, (1 - ph) * 0.55 * A);
        }
        for (let i = 0; i < 24; i++) {
          const [x, y] = P(i, 5);
          const ph = fract(t * 0.6 + h(s + i * 3));
          const k = rise(x + Math.sin(t * 2 + i) * S * 0.03, y, ph * S * 0.45, 0, -ph * S * 0.3); // (sparks, tall: 0.45 S)
          dot(ctx, sprite('#ffd27a', 0.5), RX, RY, Math.max(lw * 1.5, S * 0.006 * k), (1 - ph) * A);
        }
        break;
      }
      case 'cold': {
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 10; i++) {
          const [x, y] = P(i, 2);
          dot(ctx, sprite('#dff3ff'), x + Math.sin(t * 0.3 + i) * S * 0.04, y, S * 0.16, 0.12 * A);
        }
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(lw, S * 0.002);
        for (let i = 0; i < 44; i++) {
          const [x, y] = P(i, 4);
          const tw = Math.max(0, Math.sin(t * 2.2 + h(s + i) * TAU)) ** 3;
          const r = S * 0.012 * (0.5 + h(s + i * 9));
          ctx.globalAlpha = tw * A;
          ctx.beginPath();
          for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3 + i; ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
          ctx.stroke();
          dot(ctx, sprite(sk.c), x, y, r * 2.2, 0.35 * tw * A);
        }
        break;
      }
      case 'lightning': {
        ctx.globalCompositeOperation = 'lighter';
        const k = Math.floor(t * 11);
        for (let b = 0; b < 3; b++) {
          if (h(k * 7 + b + s) < 0.25 && tb > 0.5) continue;
          let a; let z;
          if (sp.shape === 'line') {
            // from the caster to the far end of the line
            a = [tpl.origin.x, tpl.origin.y];
            z = [(tpl.poly[2] + tpl.poly[4]) / 2, (tpl.poly[3] + tpl.poly[5]) / 2];
          } else { a = P(k * 3 + b, 11); z = P(k * 3 + b, 23); }
          const seg = 9;
          const dx = z[0] - a[0]; const dy = z[1] - a[1]; const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len; const ny = dx / len;
          const path = [];
          for (let i = 0; i <= seg; i++) {
            const f = i / seg;
            const j = i === 0 || i === seg ? 0 : (h(k * 13 + b * 5 + i) - 0.5) * Math.min(len * 0.16, S * 0.3);
            path.push(a[0] + dx * f + nx * j, a[1] + dy * f + ny * j);
          }
          for (const [w, c, al] of [[S * 0.03, sk.c, 0.3], [S * 0.008, sk.l, 0.95]]) {
            ctx.globalAlpha = al * A;
            ctx.strokeStyle = c;
            ctx.lineWidth = Math.max(lw, w);
            ctx.beginPath();
            ctx.moveTo(path[0], path[1]);
            for (let i = 2; i < path.length; i += 2) ctx.lineTo(path[i], path[i + 1]);
            ctx.stroke();
          }
        }
        break;
      }
      case 'thunder': {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = sk.l;
        for (let k = 0; k < 3; k++) {
          const ph = fract(t * 0.8 + k / 3);
          ctx.globalAlpha = (1 - ph) * 0.55 * A;
          ctx.lineWidth = Math.max(lw * 2, S * 0.012);
          ctx.beginPath();
          ctx.arc(tpl.origin.x, tpl.origin.y, Math.max(0.01, ph * S), 0, TAU);
          ctx.stroke();
        }
        dust(ctx, P, s, S, t, A, '#cfd8ea');
        break;
      }
      case 'acid':
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 34; i++) {
          const [x, y] = P(i, 3);
          const ph = fract(t * 0.7 + h(s + i));
          const r = S * 0.03 * ph + lw;
          ctx.globalAlpha = (1 - ph) * 0.8 * A;
          ctx.strokeStyle = sk.l;
          ctx.lineWidth = Math.max(lw, S * 0.003);
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
          dot(ctx, sprite(sk.c), x, y, r * 1.6, 0.25 * (1 - ph) * A);
        }
        break;
      case 'poison':
      case 'cloud': {
        ctx.globalCompositeOperation = 'source-over';
        const n = sp.skin === 'cloud' ? 26 : 20;
        for (let i = 0; i < n; i++) {
          const [x, y] = P(i, 6);
          const dx = Math.sin(t * 0.25 + i) * S * 0.05; const dy = Math.cos(t * 0.2 + i * 2) * S * 0.03;
          dot(ctx, sprite(i % 3 ? sk.c : sk.l), x + dx, y + dy, S * (sp.skin === 'cloud' ? 0.2 : 0.16), (sp.skin === 'cloud' ? 0.4 : 0.24) * A);
        }
        break;
      }
      case 'necrotic':
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 16; i++) {
          const [x, y] = P(i, 7);
          const ph = fract(t * 0.18 + h(s + i));
          const k = rise(x + Math.sin(t * 0.4 + i) * S * 0.04, y, ph * S * 0.36, 0, -ph * S * 0.15); // (point 14: wisps toward the table's eye, tall: 0.36 S)
          dot(ctx, sprite('#140a22'), RX, RY, S * 0.14 * (0.5 + ph) * k, 0.45 * Math.sin(ph * Math.PI) * A);
        }
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 18; i++) {
          const [x, y] = P(i, 8);
          const tw = Math.max(0, Math.sin(t * 1.6 + h(s + i * 3) * TAU)) ** 2;
          dot(ctx, sprite(sk.l, 0.3), x, y, Math.max(lw, S * 0.008), tw * A);
        }
        break;
      case 'radiant': {
        ctx.globalCompositeOperation = 'lighter';
        const cx = tpl.kind === 'circle' ? tpl.cx : tpl.origin.x; const cy = tpl.kind === 'circle' ? tpl.cy : tpl.origin.y;
        ctx.strokeStyle = sk.l;
        ctx.lineWidth = S * 0.035;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU + t * 0.15;
          ctx.globalAlpha = (0.08 + 0.06 * Math.sin(t * 2 + i)) * A;
          ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * S, cy + Math.sin(a) * S); ctx.stroke();
        }
        dot(ctx, sprite(sk.c), cx, cy, S * 0.5, 0.3 * A);
        for (let i = 0; i < 30; i++) {
          const [x, y] = P(i, 9);
          const tw = Math.max(0, Math.sin(t * 2.4 + h(s + i * 3) * TAU)) ** 4;
          dot(ctx, sprite(sk.l, 0.4), x, y, Math.max(lw, S * 0.01), tw * A);
        }
        break;
      }
      case 'force': {
        ctx.globalCompositeOperation = 'lighter';
        const hs = S * 0.07;
        const [x0, y0, x1, y1] = tpl.bbox;
        ctx.strokeStyle = sk.l;
        ctx.lineWidth = Math.max(lw, S * 0.003);
        const dx = hs * 1.5; const dy = hs * Math.sqrt(3);
        let n = 0;
        for (let i = 0; x0 + i * dx <= x1 + hs && n < 700; i++) {
          for (let j = -1; y0 + j * dy <= y1 + hs && n < 700; j++) {
            const x = x0 + i * dx; const y = y0 + j * dy + (i % 2 ? dy / 2 : 0);
            n++;
            const d = Math.hypot(x - tpl.origin.x, y - tpl.origin.y);
            ctx.globalAlpha = (0.12 + 0.3 * Math.max(0, Math.sin((d / S) * 9 - t * 3))) * A;
            ctx.beginPath();
            for (let k = 0; k <= 6; k++) { const a = (k * Math.PI) / 3; const px = x + Math.cos(a) * hs * 0.95; const py = y + Math.sin(a) * hs * 0.95; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
            ctx.stroke();
          }
        }
        break;
      }
      case 'psychic': {
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 44; i++) {
          const [x, y] = P(i, 10);
          const a = h(s + i) * TAU + t * (0.8 + h(s + i * 2) * 0.8);
          const rr = S * 0.06 * (0.4 + h(s + i * 3));
          dot(ctx, sprite(i % 2 ? sk.c : sk.l, 0.3), x + Math.cos(a) * rr, y + Math.sin(a) * rr, Math.max(lw, S * 0.012), (0.5 + 0.5 * Math.sin(t * 3 + i)) * A);
        }
        ctx.strokeStyle = sk.c;
        ctx.lineWidth = Math.max(lw, S * 0.006);
        for (let k = 0; k < 3; k++) {
          const ph = fract(t * 0.45 + k / 3);
          ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.35 * A;
          ctx.beginPath();
          ctx.arc(tpl.cx, tpl.cy, Math.max(0.01, ph * S * 0.6), 0, TAU);
          ctx.stroke();
        }
        break;
      }
      case 'nature': {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = sk.c;
        ctx.lineWidth = Math.max(lw, S * 0.008);
        for (let i = 0; i < 14; i++) {
          const [x, y] = P(i, 12);
          const sw = Math.sin(t * 0.8 + i) * S * 0.03;
          ctx.globalAlpha = 0.8 * A;
          ctx.beginPath();
          ctx.moveTo(x, y);
          // (review 14 Dec, point 14: with the table's eye the vine stands up toward it, leaning outward; its heights
          // half as tall again; without it it curls up the picture as before)
          rise(x + S * 0.06 + sw, y, S * 0.075, 0, -S * 0.05); const ax = RX; const ay = RY;
          rise(x - S * 0.05, y, (S * 0.1 - sw) * 1.5, 0, -S * 0.1 + sw); const bx = RX; const by = RY;
          rise(x + sw, y, S * 0.24, 0, -S * 0.16);
          ctx.bezierCurveTo(ax, ay, bx, by, RX, RY);
          ctx.stroke();
          ctx.fillStyle = sk.l;
          ctx.beginPath(); ctx.ellipse(RX, RY, S * 0.018, S * 0.008, i, 0, TAU); ctx.fill();
        }
        break;
      }
      case 'darkness':
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 10; i++) {
          const [x, y] = P(i, 13);
          dot(ctx, sprite('#000000'), x + Math.sin(t * 0.3 + i) * S * 0.05, y, S * 0.25, 0.5 * A);
        }
        break;
      // ---------- Beta 2 ----------
      case 'water': {
        const round = tpl.kind === 'circle';
        ctx.globalCompositeOperation = 'lighter';
        if (round) { // a whirl: foam arcs turning round the middle
          ctx.strokeStyle = sk.l;
          for (let j = 0; j < 7; j++) {
            const rr = S * (0.2 + 0.11 * j);
            const a0 = (t * (1.4 - j * 0.12) + h(s + j) * TAU) % TAU; // (spells run on the clock's seconds: the graphics card rounds big angles)
            ctx.globalAlpha = (0.45 + 0.2 * Math.sin(t * 2 + j)) * A;
            ctx.lineWidth = Math.max(lw * 1.5, S * 0.02);
            ctx.beginPath(); ctx.arc(tpl.cx, tpl.cy, rr, a0, a0 + 1.6 + h(s + j * 3)); ctx.stroke();
          }
        } else { // foam streaks running away from the caster
          ctx.strokeStyle = sk.l;
          ctx.lineCap = 'round';
          for (let i = 0; i < 26; i++) {
            const [x, y] = P(i, 21);
            const dx = x - tpl.origin.x; const dy = y - tpl.origin.y; const l = Math.hypot(dx, dy) || 1;
            const ph = fract(t * 0.9 + h(s + i));
            const len = S * 0.08;
            const ox = (dx / l) * ph * S * 0.15; const oy = (dy / l) * ph * S * 0.15;
            ctx.globalAlpha = Math.sin(Math.PI * ph) * 0.6 * A;
            ctx.lineWidth = Math.max(lw, S * 0.01);
            ctx.beginPath(); ctx.moveTo(x + ox, y + oy); ctx.lineTo(x + ox + (dx / l) * len, y + oy + (dy / l) * len); ctx.stroke();
          }
        }
        // ripples, churned foam, spray when it lands
        ctx.strokeStyle = sk.l;
        for (let i = 0; i < 10; i++) {
          const [x, y] = P(i, 22);
          const ph = fract(t * 0.6 + h(s + i * 3));
          ctx.globalAlpha = (1 - ph) * 0.45 * A;
          ctx.lineWidth = Math.max(lw, S * 0.006);
          ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, S * 0.07 * ph), 0, TAU); ctx.stroke();
        }
        const fk = Math.floor(t * 9);
        for (let i = 0; i < 30; i++) {
          const [x, y] = P(i + fk * 31, 23);
          dot(ctx, sprite('#ffffff', 0.4), x, y, Math.max(lw, S * 0.01), 0.55 * A);
        }
        if (tb < 1.3) {
          for (let i = 0; i < 40; i++) {
            const [x, y] = P(i, 24);
            const u = tb / 1.3;
            const dx = x - tpl.origin.x; const dy = y - tpl.origin.y;
            dot(ctx, sprite(sk.l, 0.4), tpl.origin.x + dx * ease01(u * 1.6), tpl.origin.y + dy * ease01(u * 1.6), Math.max(lw, S * 0.012), (1 - u) * A);
          }
        }
        break;
      }
      case 'earth': {
        // cracks from where it starts, then stones bursting up and settling, dust
        ctx.globalCompositeOperation = 'source-over';
        const o = tpl.kind === 'circle' ? { x: tpl.cx, y: tpl.cy } : tpl.origin;
        const grow = ease01(tb / 0.5);
        for (const [c, w, al] of [[sk.d, 0.016, 0.7], [sk.l, 0.006, 0.45]]) {
          ctx.strokeStyle = c; ctx.lineWidth = Math.max(lw, S * w); ctx.globalAlpha = al * A;
          ctx.beginPath();
          for (let j = 0; j < 9; j++) {
            let a = h(s + j * 3.1) * TAU; let x = o.x; let y = o.y;
            ctx.moveTo(x, y);
            for (let k = 0; k < 6; k++) { a += (h(s + j * 7 + k) - 0.5) * 0.9; const st = S * 0.16 * grow * (0.6 + h(s + j * 11 + k)); x += Math.cos(a) * st; y += Math.sin(a) * st; ctx.lineTo(x, y); }
          }
          ctx.stroke();
        }
        const pop = (i) => { const q = tb - 0.1 - h(s + i * 5) * 0.4; return q <= 0 ? 0 : q < 0.25 ? 1.3 * ease01(q / 0.25) : 1 + 0.3 * Math.max(0, 1 - (q - 0.25) / 0.3); };
        for (let i = 0; i < 18; i++) {
          const [x, y] = P(i, 25);
          const k = pop(i);
          if (k <= 0) continue;
          const r = S * (0.035 + 0.05 * h(s + i * 9)) * k;
          ctx.globalAlpha = 0.95 * A;
          ctx.fillStyle = sk.d;
          ctx.beginPath();
          for (let q = 0; q <= 7; q++) { const a = (q / 7) * TAU; const rr = r * (0.75 + 0.35 * h(s + i * 13 + q)); if (q) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = sk.c;
          ctx.beginPath(); ctx.arc(x - r * 0.2, y - r * 0.2, r * 0.5, 0, TAU); ctx.fill();
        }
        for (let i = 0; i < 14; i++) {
          const [x, y] = P(i, 26);
          const ph = fract(t * 0.25 + h(s + i * 3));
          const burst = tb < 2 ? 1 - tb / 2 : 0;
          dot(ctx, sprite(sk.l), x + Math.sin(t * 0.4 + i) * S * 0.03, y, S * (0.08 + 0.1 * ph + 0.12 * burst), (0.12 + 0.3 * burst) * Math.sin(Math.PI * ph) * A);
        }
        break;
      }
      case 'swarm': {
        // a cloud of insects: specks buzzing round their spots, a faint shadow where they are thickest
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 9; i++) { const [x, y] = P(i, 27); dot(ctx, sprite(sk.d), x + Math.sin(t * 0.5 + i) * S * 0.05, y + Math.cos(t * 0.4 + i) * S * 0.05, S * 0.2, 0.18 * A); }
        ctx.fillStyle = sk.d;
        for (let i = 0; i < 150; i++) {
          const [hx, hy] = P(i, 28);
          const x = hx + Math.sin(t * 7.1 + i * 1.3) * S * 0.03 + Math.sin(t * 13.3 + i * 2.1) * S * 0.012 + Math.sin(t * 0.7 + i) * S * 0.04;
          const y = hy + Math.cos(t * 6.3 + i * 1.7) * S * 0.03 + Math.sin(t * 11.9 + i * 0.7) * S * 0.012 + Math.cos(t * 0.6 + i * 2) * S * 0.04;
          const r = Math.max(lw * 0.9, S * 0.0045);
          ctx.globalAlpha = 0.9 * A;
          ctx.beginPath(); ctx.ellipse(x, y, r * 1.6, r, (t * 9 + i) % TAU, 0, TAU); ctx.fill();
        }
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 30; i++) { // wings catching the light
          const [hx, hy] = P(i, 29);
          const tw = Math.max(0, Math.sin(t * 19 + i * 3.7)) ** 6;
          dot(ctx, sprite(sk.l, 0.4), hx + Math.sin(t * 7.1 + i) * S * 0.03, hy + Math.cos(t * 6.3 + i) * S * 0.03, Math.max(lw, S * 0.006), tw * 0.6 * A);
        }
        break;
      }
      default: // arcane
        ctx.globalCompositeOperation = 'lighter';
        dot(ctx, sprite(sk.c), tpl.cx, tpl.cy, S * 0.55, (0.18 + 0.08 * Math.sin(t * 2)) * A);
        for (let i = 0; i < 34; i++) {
          const [x, y] = P(i, 14);
          const ph = fract(t * 0.3 + h(s + i));
          const k = rise(x + Math.sin(t + i) * S * 0.02, y, ph * S * 0.15, 0, -ph * S * 0.08); // (point 14: motes toward the table's eye, tall: 0.15 S)
          dot(ctx, sprite(sk.l, 0.4), RX, RY, Math.max(lw, S * 0.009 * k), Math.sin(ph * Math.PI) * A);
        }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // Preview while placing: affected squares and a dashed outline, no animation.
  function ghost(ctx, sp, tpl, cells, px) {
    const sk = skinOf(sp);
    if (cells && cells.length) {
      ctx.beginPath();
      for (const c of cells) { ctx.moveTo(c.poly[0], c.poly[1]); for (let i = 2; i < c.poly.length; i += 2) ctx.lineTo(c.poly[i], c.poly[i + 1]); ctx.closePath(); }
      ctx.fillStyle = rgba(sk.c, 0.22);
      ctx.fill();
    }
    Geom.tracePath(ctx, tpl);
    ctx.fillStyle = rgba(sk.c, 0.12);
    ctx.fill();
    ctx.strokeStyle = '#e3963e';
    ctx.lineWidth = px * 2.5;
    ctx.setLineDash([px * 10, px * 6]);
    ctx.stroke();
    ctx.setLineDash([]);
    // point of origin
    ctx.beginPath();
    ctx.arc(tpl.origin.x, tpl.origin.y, px * 5, 0, TAU);
    ctx.fillStyle = '#e3963e';
    ctx.fill();
  }

  function dust(ctx, P, s, S, t, A, col) {
    for (let i = 0; i < 14; i++) {
      const [x, y] = P(i, 15);
      dot(ctx, sprite(col, 0.4), x + Math.sin(t + i) * S * 0.02, y + Math.cos(t * 0.7 + i) * S * 0.02, S * 0.008, 0.6 * A);
    }
  }

  // how much things travelling along a painted stroke turn per step (degrees): for the self-test
  function flowTurn(st, step = 0.01, span = 0) {
    const f = smoothLine(st, `turn|${Math.random()}`);
    let max = 0; let prev = null;
    for (let d = 0; d <= f.len; d += step) {
      const q = span ? heading(f, d, span) : along(f, d);
      const a = Math.atan2(q.dy, q.dx);
      if (prev != null) { let da = Math.abs(a - prev); if (da > Math.PI) da = TAU - da; max = Math.max(max, da); }
      prev = a;
    }
    return (max * 180) / Math.PI;
  }
  // Beta 3.1: Sway. The map picture itself moves where the area is painted, as if the wind moved it: the picture under
  // the area is copied (sharp, at the layer's pixels), cut into thin strips across the wind and every strip pushed a
  // little along it and sideways by waves that travel with the wind (the way the strokes were painted); the moved copy
  // is laid over the map, cut to the painted area with a soft edge, so nothing outside it moves.
  //   bg: { el, x, y, w, h, turn, key } the map picture and where it lies (map units), k: one grid square (map units)
  const swaySrc = new Map();
  // Q3 (open point): a map switched: the picture copies of effects that are not on it go (they stayed for the session)
  function idleOut(map, max) { if (map.size <= max) return; const old = performance.now() - 2000; for (const [k, v] of [...map]) { if (map.size <= max) break; if ((v.at || 0) < old) map.delete(k); } }
  function forget(keep) {
    for (const id of [...swaySrc.keys()]) if (!keep.has(id)) swaySrc.delete(id);
    for (const id of [...bloodCache.keys()]) if (!keep.has(id)) bloodCache.delete(id); // (bug hunt FX6, 30 Nov 2026: a layer-sized picture per blood area was kept for good)
    for (const M of [maskSets.get(''), flatCache]) for (const id of [...M.keys()]) if (!keep.has(id.split('|')[0])) M.delete(id); // (audit 25 Dec 2026: and the soft masks and still pictures of its painted areas, up to 80 as large as the table)
    if (typeof Neon === 'object') Neon.forget(keep); // (and its neon tubes)
  }
  function sway(ctx, fx, t, k, bg) {
    const el = bg && bg.el;
    if (!el || !(fx.strokes || []).length) return;
    const video = el.tagName === 'VIDEO';
    if (video ? el.readyState < 2 : !(el.complete && el.naturalWidth)) return;
    const m = ctx.getTransform(); const W = ctx.canvas.width; const H = ctx.canvas.height;
    const px = m.a; // layer pixels per map unit
    const I = fx.intensity ?? 1;
    const amp = 0.09 * k * I; // how far it moves at most (map units): about a tenth of a square at Strength 100 %
    const B = regionBox(ctx, fx, 0.5 * k);
    if (!B || !(px > 0)) return;
    const grow = Math.ceil(amp * px * 1.7) + 2;
    const P = { x: Math.max(0, B.x - grow), y: Math.max(0, B.y - grow) };
    P.w = Math.min(W, B.x + B.w + grow) - P.x; P.h = Math.min(H, B.y + B.h + grow) - P.y;
    if (P.w <= 0 || P.h <= 0) return;
    // 1. the picture under the area (a still picture is kept until the view or the area changes)
    const key = `${bg.key}|${m.a.toFixed(5)},${m.e.toFixed(2)},${m.f.toFixed(2)}|${P.x},${P.y},${P.w},${P.h}|${bg.x},${bg.y},${bg.w},${bg.h},${bg.turn || 0}`;
    let e = swaySrc.get(fx.id);
    if (!e) { e = { key: '', c: document.createElement('canvas') }; swaySrc.set(fx.id, e); }
    e.at = performance.now(); idleOut(swaySrc, 40); // (bug hunt FX8, 30 Nov 2026: past its number, only one not drawn for two seconds goes. The oldest went, though it was drawn in the same frame: with more than 40 on a map each was rebuilt every frame)
    const src = e.c;
    if (video || e.key !== key) {
      if (src.width !== P.w || src.height !== P.h) { src.width = P.w; src.height = P.h; }
      const g = src.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, P.w, P.h);
      g.setTransform(m.a, m.b, m.c, m.d, m.e - P.x, m.f - P.y);
      if (bg.turn) { const cx = bg.x + bg.w / 2; const cy = bg.y + bg.h / 2; g.translate(cx, cy); g.rotate((bg.turn * Math.PI) / 180); g.translate(-cx, -cy); }
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      try { g.drawImage(el, bg.x, bg.y, bg.w, bg.h); } catch { return; }
      e.key = video ? '' : key;
    }
    // 2. the moved copy, in strips across the wind
    const s = seedOf(fx.routeSeed || fx.id);
    const T = FXDATA.phaseT(fx, t); // (M2)
    const [dx, dy] = flowDir(fx, s);
    const cols = Math.abs(dx) >= Math.abs(dy); // the wind blows mostly across: columns, else rows
    const len = cols ? P.w : P.h;
    const strip = Math.max(Math.max(2, Math.round(3 / Q)), Math.ceil(len / 420)); // finer on Full, never more than ~420 strips
    const lam = (1.8 * k) / Math.min(4, Math.max(0.25, fx.density ?? 1)); // the length of one gust wave (map units); Amount: finer waves
    const sc = scratch(7, W, H, B); // (a scratch canvas of its own: the Sway layer is sharper than the others)
    const g = sc.g;
    const gust = 0.72 + 0.28 * Math.sin(T * 0.53 + s) * Math.sin(T * 0.31 + s * 0.7); // the wind comes and goes
    const sign = cols ? Math.sign(dx) || 1 : Math.sign(dy) || 1; // waves travel downwind
    for (let u = 0; u < len; u += strip) {
      const um = ((cols ? P.x : P.y) + u + strip / 2 - (cols ? m.e : m.f)) / px * sign; // map units along the wind
      const ph = (TAU * um) / lam - T * 1.9;
      const along = amp * gust * (0.62 * Math.sin(ph + s) + 0.38 * Math.sin(2.7 * ph - T * 1.3 + s * 1.7));
      const side = amp * gust * 0.45 * Math.sin(1.6 * ph + T * 0.7 + s * 0.3);
      const ox = (along * dx - side * dy) * px; const oy = (along * dy + side * dx) * px;
      const w = Math.min(strip + 1, len - u); // one pixel more, so no seam shows between strips
      if (cols) g.drawImage(src, u, 0, w, P.h, P.x + u + ox, P.y + oy, w, P.h);
      else g.drawImage(src, 0, u, P.w, w, P.x + ox, P.y + u + oy, P.w, w);
    }
    stamp(ctx, sc, regionMask(ctx, fx, 0.35 * k));
  }

  // Beta 3.1: Roof. The weather is cut away where it is painted (with a soft edge), so it rains outside the house
  // and not in it. Strength under 100 % lets some of it through. On the GM screen a faint blue tint shows where it is.
  function roof(ctx, fx, k, gm) {
    if (!(fx.strokes || []).length) return;
    const B = regionBox(ctx, fx, 0.4 * k);
    if (!B) return;
    const mask = regionMask(ctx, fx, 0.2 * k);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = clamp(fx.intensity ?? 1, 0, 1);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask, B.x, B.y, B.w, B.h, B.x, B.y, B.w, B.h);
    ctx.restore();
    if (gm) {
      const sc = scratch(8, ctx.canvas.width, ctx.canvas.height, B);
      sc.g.fillStyle = '#96beff';
      sc.g.fillRect(B.x, B.y, B.w, B.h);
      stamp(ctx, sc, mask, 'source-over', 0.24);
    }
  }

  // What an effect looks like where it is not drawn (SceneView.flatPreview, standIn): one still tint. Its own colour
  // where it has one, else the colour of what it is
  const FLAT_TINT = { drop: '#0d1018', rise: '#efd3a1', water: '#397d97', grass: '#588443', ember: '#e2571f', shimmer: '#cfe0ff', pulse: '#9db4ff', ripple: '#86cdf5', wet: '#4d7f9e', gsmoke: '#b9c4cf', wisps: '#a4e6c0', firelight: '#f0993c', flicker: '#cf6bff', void: '#5a3a8a', fire: '#ff8a2a', torch: '#ffae55', smoke: '#8d9399', lava: '#e2571f', acid: '#93c83e', blood: '#8c1d1d', ice: '#a9d8ea', oil: '#2b2630',
    campfire: '#ff9a3c', candle: '#ffc46b', barrel: '#ff8a2a', burning: '#ff7a2a', current: '#397d97', rapids: '#5b9db5', surf: '#5b9db5', whirl: '#397d97', falls: '#86cdf5', geyser: '#86cdf5', swamp: '#5f7042', bubbling: '#7a7352', mist: '#b9c4cc', vent: '#c9c2b8', arcs: '#9fc8ff', wire: '#9fc8ff' };
  const flatTint = (fx) => FLAT_TINT[fx.preset] || (/^#[0-9a-f]{6}$/i.test(String(fx.color || '')) ? fx.color : (FXDATA.EMITTERS.find((d) => d.id === fx.preset) || {}).color || '#9aa7b4');
  // (erase strokes stay local to their own painted area)
  function flatPreview(ctx, fx) {
    const tint = flatTint(fx);
    const layer = flat(ctx, fx, `preview-${fx.preset}-${tint}`, 0.3, (g) => {
      g.fillStyle = g.strokeStyle = tint;
      drawStrokes(g, fx.strokes || []);
    });
    if (layer) putFlat(ctx, layer, 'source-over', Math.min(1, Math.max(0, (fx.intensity ?? 1) * (fx.preset === 'drop' ? 0.7 : 0.38))));
  }
  // the same for one with a place: a soft spot of its size
  function flatSpot(ctx, fx, x, y) {
    const r = Math.max(0.2, fx.r || 1); const c = flatTint(fx);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `${c}c0`); g.addColorStop(0.55, `${c}80`); g.addColorStop(1, `${c}00`);
    ctx.save(); ctx.globalAlpha *= Math.min(1, Math.max(0, fx.intensity ?? 1)); ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  return { simple: () => detail === 0, flatPreview, flatSpot, drawStrokes, strokeSig, // (Beta 3.58: painted grass's blades, living.js)
    // Second Builder (second-water-works): the helpers creatures.js draws with
    samples, flowLines, along, heading, regionMask, regionBox, scratch, stamp, patternAt, noiseTile, causticTile, tinted, flowDir, h, count, dot, smoke, centreOf,
    areaOf, // (Beta 3.63: how big a painted area really is)
    hits, edge, scratchSet, forget, _webShapes: (fx) => webShapes(fx, seedOf(fx.routeSeed || fx.id)), _orbSpider: orbSpider, /* (for the self-test, XA8) */ swayOf: (id) => swaySrc.get(id) || null, // (swayOf: for the self-test, WI7) // (Beta 3.64: a click in an area picks it; its outline; the playing picture's own scratch canvases)
    layerAlpha, gmHidden: (k) => { hidK = clamp(Number(k) || 0, 0, 1); }, // (YF8: the GM screen's faint hidden weather) (second-birds: the Birds layer fades in and out like the others)
    maxInfo: () => ({ ...maxStats, card: !!MG, forced: maxForce }), maxWay: (way) => { maxForce = way === 'cpu' ? 'cpu' : null; }, // (how overlapping lights are worked out, and the self-test's switch)
    setRise, riseEye, riseSet, riseTo, riseOn: () => RISE.on, // (review 14 Dec, point 14: what rises goes outward from the table's middle)
    setQuality, emitter, waveOf, ventLevel, wireLevel, wireEmbers, wireStill, region, regionLights, anchor, sway, roof, lightMask, windowIcon, darkness, glow, weather, flashes, strike, weatherOn, spell, ghost, envelope, seedOf, sprite, rgba, mix, skinOf, flowTurn };
})();
