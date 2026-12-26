// Grenades and EMP (6 Dec 2026, Glinn's Nightcity mock-ups): four looks of the Areas tool (Cyberpunk RED), drawn here
// instead of by the spell engine. u: seconds since the area was placed (its throw). R: its radius.
//   Frag (burst): a hard white-orange flash, a shock ring out to the edge in 0.3 s, sparks, then a star-shaped scorch
//     with embers and chips that stays while the area does, dark smoke drifting off.
//   Flashbang (burst): the whole table goes white (at most 70 %, Glinn) and clears from the edges in; faint rings drift
//     out for the ringing. One flash only.
//   Smoke (stay): a pop, then a thick grey cloud swells to the edge and turns slowly; it hides the tokens under it.
//   EMP (burst): a pale blue flash and a crisp ring out to the edge with jagged arcs on it. Every light the ring passes
//     blinks bright once and dies, stays dark about 2 s, then flickers back (empK, used by scene-view for the lights
//     and the neon signs); never more than 3 flashes a second.
//   All four land first with a white-hot flash and a shock ring on the spot (0.28 s, impact()) and a bang
//   (sfx/grenade-bang.wav, FXDATA.spellBang; the Frag's own explosion is its bang).
// The time is seconds since the area was placed: small numbers; nothing of the big clock reaches a canvas.
'use strict';

const Grenades = (() => {
  const TAU = Math.PI * 2;
  const SKINS = new Set(['frag', 'flashbang', 'smoke', 'emp']);
  function hash(a, b = 0, c = 0) {
    let x = (Math.floor(a) * 374761393 + Math.floor(b) * 668265263 + Math.floor(c) * 2147483647) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  }
  const seedOf = (id) => { let s = 0; for (let i = 0; i < String(id).length; i++) s = (s * 31 + String(id).charCodeAt(i)) % 100003; return s; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sm = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const rgba = (r, g, b, a) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${clamp(a, 0, 1)})`;
  const stats = { drawn: 0, emp: 0, cut: 0, impact: 0, cp: 0, cpGL: 0 };

  // a soft round blob in a colour (cached), drawn centred
  const blobs = new Map();
  function blob(r, g, b, hard = 0) {
    const key = `${r},${g},${b},${hard}`;
    let c = blobs.get(key);
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgba(r, g, b, 1)); gr.addColorStop(hard, rgba(r, g, b, 1)); gr.addColorStop(1, rgba(r, g, b, 0));
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    blobs.set(key, c);
    return c;
  }
  const put = (ctx, img, x, y, r, a) => { if (a <= 0.003 || r <= 0) return; ctx.globalAlpha = clamp(a, 0, 1); ctx.drawImage(img, x - r, y - r, 2 * r, 2 * r); };
  // a puff of smoke: a few blobs lumped together (cached per shade)
  const puffs = new Map();
  function puff(v, seed) {
    const key = `${Math.round(v * 40)}|${seed % 6}`;
    let c = puffs.get(key);
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 96;
    const x = c.getContext('2d');
    for (let i = 0; i < 9; i++) {
      const a = hash(seed % 6, i, 1) * TAU; const d = hash(seed % 6, i, 2) * 22; const r = 14 + hash(seed % 6, i, 3) * 16;
      const sh = v * (0.78 + 0.32 * hash(seed % 6, i, 4));
      const gr = x.createRadialGradient(48 + Math.cos(a) * d, 48 + Math.sin(a) * d, 0, 48 + Math.cos(a) * d, 48 + Math.sin(a) * d, r);
      gr.addColorStop(0, rgba(sh * 1.04, sh * 1.06, sh * 1.1, 0.55)); gr.addColorStop(0.6, rgba(sh, sh * 1.02, sh * 1.06, 0.32)); gr.addColorStop(1, rgba(sh, sh, sh, 0));
      x.fillStyle = gr; x.fillRect(0, 0, 96, 96);
    }
    if (puffs.size > 64) puffs.clear();
    puffs.set(key, c);
    return c;
  }

  // ---------- Frag ----------
  function frag(ctx, O, R, k, u, s, A, lw) {
    const ox = O.x; const oy = O.y;
    const q = R / (4 * k); // the mock-up's numbers are for a 4-square radius
    // the scorch: a star of dark rays, a dark middle; it stays while the area does
    const sc = sm(0.02, 0.25, u) * A;
    if (sc > 0) {
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 26; i++) {
        const a = hash(s, i, 5) * TAU; const len = (1 + 2 * hash(s, i, 6) ** 1.5) * k * q; const wd = (0.18 + 0.25 * hash(s, i, 7)) * k * q;
        ctx.save(); ctx.translate(ox, oy); ctx.rotate(a);
        const g = ctx.createLinearGradient(0, 0, len, 0); g.addColorStop(0, rgba(0.03, 0.025, 0.02, 0.75 * sc)); g.addColorStop(1, rgba(0.03, 0.025, 0.02, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -wd); ctx.lineTo(len, 0); ctx.lineTo(0, wd); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      put(ctx, blob(0.03, 0.025, 0.02, 0.3), ox, oy, 1.3 * k * q, 0.85 * sc);
    }
    // chips and embers thrown out, stopping 0.5 – 3 squares away; the embers glow for about a second
    for (let i = 0; i < 46; i++) {
      const a = hash(s, i, 8) * TAU; const far = (0.5 + 2.5 * hash(s, i, 9)) * k * q;
      const d = far * (1 - Math.exp(-u * 7)); const x = ox + Math.cos(a) * d; const y = oy + Math.sin(a) * d;
      const r = (0.03 + 0.05 * hash(s, i, 10)) * k;
      if (hash(s, i, 11) < 0.3) { ctx.globalCompositeOperation = 'lighter'; put(ctx, blob(1, 0.45, 0.12), x, y, r * 2.4, Math.exp(-u / 0.9) * A); }
      ctx.globalCompositeOperation = 'source-over'; put(ctx, blob(0.06, 0.05, 0.04, 0.6), x, y, r, 0.9 * sm(0, 0.1, u) * A);
    }
    // dark smoke drifting off, gone by about 4.6 s
    if (u < 5) {
      ctx.globalCompositeOperation = 'source-over';
      const wa = hash(s, 1, 12) * TAU;
      for (let i = 0; i < 18; i++) {
        const a = hash(s, i, 13) * TAU; const d0 = hash(s, i, 14) * 1.6 * k * q; const life = sm(0.05, 0.6, u) * (1 - sm(2.4, 4.6, u));
        up(ox + Math.cos(a) * d0 * (0.6 + 0.5 * u), oy + Math.sin(a) * d0 * (0.6 + 0.5 * u), u * 2.6 * k, Math.cos(wa) * u * 1.2 * k, Math.sin(wa) * u * 1.2 * k); // (point 14: rising toward the table's eye, tall)
        put(ctx, puff(0.13, i + s), UP[0], UP[1], (0.9 + 0.5 * u) * k * q * UP[2], 0.72 * life * A);
      }
    }
    // the light: a warm wash over the ground, a white core, an orange halo
    ctx.globalCompositeOperation = 'lighter';
    if (u < 0.8) {
      put(ctx, blob(1, 0.62, 0.28), ox, oy, R * 1.25, 0.85 * Math.exp(-u / 0.12) * A);
      put(ctx, blob(1, 0.55, 0.2), ox, oy, 1.5 * k * q * (1 + u), Math.exp(-u / 0.16) * A);
      put(ctx, blob(1, 0.96, 0.88, 0.35), ox, oy, 0.45 * k * q * (1 + 4 * u), Math.min(1, 3 * Math.exp(-u / 0.06)) * A);
    }
    // the shock ring, out to the edge in 0.3 s, the ground behind it lit as it passes
    if (u < 0.42) {
      const p = Math.min(1, u / 0.3); const r = R * 1.02 * (1 - (1 - p) ** 3); const a = (1 - sm(0.14, 0.4, u)) * A;
      const g = ctx.createRadialGradient(ox, oy, Math.max(0, r - 0.8 * k), ox, oy, r);
      g.addColorStop(0, rgba(1, 0.75, 0.45, 0)); g.addColorStop(1, rgba(1, 0.75, 0.45, 0.45 * a));
      ctx.fillStyle = g; ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(ox, oy, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = rgba(1, 0.9, 0.75, a); ctx.lineWidth = Math.max(lw * 2, 0.05 * k); ctx.beginPath(); ctx.arc(ox, oy, Math.max(0.01, r), 0, TAU); ctx.stroke();
    }
    // sparks: 80 streaks, fast, slowed by the air, cooling from white to red
    if (u < 0.8) {
      ctx.lineCap = 'round'; ctx.lineWidth = Math.max(lw * 1.5, 0.03 * k); ctx.globalAlpha = 1;
      for (let i = 0; i < 80; i++) {
        const life = 0.25 + 0.5 * hash(s, i, 15); if (u > life) continue;
        const a = hash(s, i, 16) * TAU; const v = (6 + 18 * hash(s, i, 17)) * k * q; const C = 5;
        const at = (w) => (v / C) * (1 - Math.exp(-C * Math.max(0, w)));
        const d1 = at(u); const d0 = at(u - 0.045); const f = u / life;
        const col = f < 0.3 ? [1, 0.95, 0.7] : f < 0.65 ? [1, 0.62, 0.2] : [0.9, 0.25, 0.08];
        ctx.strokeStyle = rgba(col[0], col[1], col[2], (1 - f) * A);
        ctx.beginPath(); ctx.moveTo(ox + Math.cos(a) * d0, oy + Math.sin(a) * d0); ctx.lineTo(ox + Math.cos(a) * d1, oy + Math.sin(a) * d1); ctx.stroke();
      }
    }
  }

  // ---------- Flashbang ----------
  const FLASH_MAX = 0.7; // (Glinn: soft, about 70 %)
  const whiteAt = (u) => (u < 0.045 ? u / 0.045 : u < 0.22 ? 1 : 1 - sm(0.22, 2.0, u));
  function flashbang(ctx, O, R, k, u, s, A, gm) {
    const ox = O.x; const oy = O.y;
    const m = ctx.getTransform();
    // the whole table white, clearing from the edges in (they clear 0.45 s before the middle)
    const mid = whiteAt(u) * FLASH_MAX * A; const edge = whiteAt(u + 0.45) * FLASH_MAX * A;
    if (mid > 0.003) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      const W = ctx.canvas.width; const H = ctx.canvas.height;
      const cx = m.a * ox + m.c * oy + m.e; const cy = m.b * ox + m.d * oy + m.f;
      // (audit YJ18) on the GM screen only a glow round the spot: his map stays readable while the TV goes white
      const far = gm ? Math.max(1, Math.hypot(m.a, m.b) * R * 1.6) : Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, far);
      if (gm) { g.addColorStop(0, `rgba(247,251,255,${(mid * 0.5).toFixed(3)})`); g.addColorStop(1, 'rgba(247,251,255,0)'); } else { g.addColorStop(0, `rgba(247,251,255,${mid})`); g.addColorStop(0.35, `rgba(247,251,255,${(mid * 0.6 + edge * 0.4).toFixed(3)})`); g.addColorStop(1, `rgba(247,251,255,${edge})`); }
      ctx.fillStyle = g; if (gm) { ctx.beginPath(); ctx.arc(cx, cy, far, 0, TAU); ctx.fill(); } else ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    // the burst at the spot
    ctx.globalCompositeOperation = 'lighter';
    if (u < 1.2) put(ctx, blob(0.95, 0.97, 1, 0.3), ox, oy, (0.6 + 1.2 * u) * k, Math.min(1, 1.4 * Math.exp(-u / 0.25)) * A);
    // the ringing: faint, slightly wobbly rings drifting out
    const ra = (1 - sm(1.4, 3.4, u)) * A * 0.17;
    if (ra > 0.003) {
      ctx.lineWidth = 0.05 * k; ctx.globalAlpha = 1;
      const sp = 1.3 * k; const off = (u * 2.6 * k) % sp;
      for (let r = off; r < R * 1.6 + sp; r += sp) {
        if (r < 0.2 * k) continue;
        ctx.strokeStyle = rgba(0.8, 0.9, 1, ra * (1 - sm(R * 0.9, R * 1.6, r)));
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) { const a = (i / 48) * TAU; const w = r * (1 + 0.035 * Math.sin(a * 5 + s + r / k)); const x = ox + Math.cos(a) * w; const y = oy + Math.sin(a) * w; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.stroke();
      }
    }
  }

  // ---------- Smoke ----------
  function smoke(ctx, O, R, k, u, s, A, dark) {
    const ox = O.x; const oy = O.y;
    // the pop: a ring out to 1.8 squares in 0.35 s
    if (u < 0.5) {
      const p = Math.min(1, u / 0.35); ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = rgba(0.85, 0.87, 0.9, (1 - p) * 0.6 * A); ctx.lineWidth = 0.06 * k;
      ctx.beginPath(); ctx.arc(ox, oy, Math.max(0.01, 1.8 * k * (1 - (1 - p) ** 2)), 0, TAU); ctx.stroke();
    }
    const rc = R * (1 - Math.exp(-u / 0.85)); // how far it has swollen
    if (rc < 0.05 * k) return;
    const v = 0.4 * (1 - 0.55 * clamp(dark || 0, 0, 1)); // grey, darker on a dark map
    // a soft shadow on the ground just outside the rim
    ctx.globalCompositeOperation = 'source-over';
    put(ctx, blob(0, 0, 0, 0.6), ox + 0.15 * k, oy + 0.2 * k, rc * 1.12, 0.25 * A);
    // a thick even body, then puffs on rings that turn slowly (slower further out); the rim pushed in and out
    put(ctx, blob(v, v * 1.03, v * 1.1, 0.55), ox, oy, rc * 0.95, 0.92 * A);
    // (Glinn 25 Dec 2026: at most 12 rings, what a smoke of 20 m has, about 520 puffs; at 100 m it was 12 000 in every
    // frame. A larger one has the same puffs, as much larger as the cloud is, so it stays as thick)
    const rings = clamp(Math.round(R / k * 1.2), 3, 12); const wide = Math.max(1, R / k / 10); const pr = k * (0.6 + 0.6 * (R / k / wide) / 4) * wide;
    for (let j = 0; j < rings; j++) {
      const f = (j + 0.5) / rings; const r0 = f * rc;
      const n = Math.max(5, Math.round(TAU * f * rings * 1.1));
      const turn = (0.22 * u) / (1 + 0.35 * (r0 / k)); // (seconds since it was thrown: a small number)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + turn + hash(s, j, i) * 0.6;
        const push = 1 + (hash(s, j * 31 + i, 21) - 0.5) * 0.35 * f;
        const x = ox + Math.cos(a) * r0 * push; const y = oy + Math.sin(a) * r0 * push;
        const breath = 1 + 0.06 * Math.sin(u * 0.7 + i * 1.3 + j);
        const shade = v * (0.72 + 0.38 * hash(s, j, i + 99));
        put(ctx, puff(shade, i * 7 + j), x, y, (0.75 + 0.5 * hash(s, i, j + 3)) * pr * breath, (f > 0.85 ? 0.6 : 0.85) * A);
      }
    }
  }

  // ---------- EMP ----------
  const RING_T = 0.85;
  const empRing = (R, u) => R * (1 - (1 - Math.min(1, u / RING_T)) ** 3);
  function emp(ctx, O, R, k, u, s, A, lw) {
    const ox = O.x; const oy = O.y;
    ctx.globalCompositeOperation = 'lighter';
    // the flash: a pale core, a blue halo
    if (u < 0.6) { put(ctx, blob(0.82, 0.93, 1, 0.3), ox, oy, 0.6 * k, Math.exp(-u / 0.07) * A); put(ctx, blob(0.45, 0.75, 1), ox, oy, 2 * k, 0.8 * Math.exp(-u / 0.2) * A); }
    // a faint blue haze in the middle until about 2.6 s
    if (u < 2.8) put(ctx, blob(0.35, 0.6, 1), ox, oy, R * 0.8, 0.22 * (1 - sm(0.8, 2.6, u)) * sm(0, 0.2, u) * A);
    if (u > 1.2) return;
    const r = empRing(R, u); const a = (1 - sm(0.62, 1.15, u)) * A;
    if (r < 0.02 * k || a <= 0.003) return;
    // the ring: a blue halo, a crisp pale line
    const g = ctx.createRadialGradient(ox, oy, Math.max(0, r - 0.5 * k), ox, oy, r + 0.3 * k);
    g.addColorStop(0, rgba(0.45, 0.75, 1, 0)); g.addColorStop(0.62, rgba(0.45, 0.75, 1, 0.3 * a)); g.addColorStop(1, rgba(0.45, 0.75, 1, 0));
    ctx.fillStyle = g; ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(ox, oy, r + 0.3 * k, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(0.82, 0.93, 1, a); ctx.lineWidth = Math.max(lw * 2, 0.04 * k); ctx.beginPath(); ctx.arc(ox, oy, r, 0, TAU); ctx.stroke();
    // jagged arcs crawling along it, a new shape every 1/12 s
    const fr = Math.floor(u * 12);
    ctx.lineWidth = Math.max(lw * 1.5, 0.025 * k); ctx.lineJoin = 'round'; ctx.strokeStyle = rgba(0.85, 0.95, 1, a);
    for (let i = 0; i < 14; i++) {
      const a0 = hash(s, i, 30) * TAU + u * (hash(s, i, 31) - 0.5) * 1.2; const span = (0.12 + 0.18 * hash(s, i, 32)) * (2.2 * k / Math.max(r, k));
      ctx.beginPath();
      const steps = 7;
      for (let j = 0; j <= steps; j++) {
        const aa = a0 + (span * j) / steps; const off = j === 0 || j === steps ? 0 : (hash(s * 7 + i, j, fr) - 0.5) * 0.44 * k;
        const x = ox + Math.cos(aa) * (r + off); const y = oy + Math.sin(aa) * (r + off);
        if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }
  // ---------- the impact ----------
  // (6 Dec 2026, Glinn: "a violent impact at first") every grenade lands with a white-hot flash and a shock ring out to
  // IMPACT_R squares (never past the area's edge), both gone by IMPACT_T; small and on the spot, not the Flashbang's whiteout.
  // Then the look's own drawing carries on as before. A function of u only.
  const IMPACT_T = 0.28; const IMPACT_R = 2.4; // (the first build's 1.6 squares and a core of half a square looked tame in a still frame)
  function impactAt(u) {
    if (!(u >= 0) || u >= IMPACT_T) return null;
    const p = u / IMPACT_T;
    return { flash: Math.min(1, u / 0.012) * (1 - sm(0.03, IMPACT_T, u)) ** 2, ring: 1 - (1 - p) ** 3, ringA: 1 - sm(0.3, 1, p), p };
  }
  function impact(ctx, O, R, k, u, A, lw) {
    const I = impactAt(u); if (!I) return false;
    const ox = O.x; const oy = O.y;
    ctx.globalCompositeOperation = 'lighter';
    put(ctx, blob(1, 0.85, 0.62), ox, oy, 2.8 * k, I.flash * A); // the hot halo
    const rc = 0.85 * k * (1 + 1.5 * I.p);
    ctx.globalCompositeOperation = 'source-over'; put(ctx, blob(1, 0.98, 0.93, 0.5), ox, oy, rc, I.flash * A); // the white core, white over anything
    ctx.globalCompositeOperation = 'lighter'; put(ctx, blob(1, 0.98, 0.93, 0.4), ox, oy, rc * 1.2, I.flash * A);
    const r = Math.min(IMPACT_R * k, R) * I.ring; const a = I.ringA * A;
    if (r > 0.02 * k && a > 0.003) {
      const g = ctx.createRadialGradient(ox, oy, Math.max(0, r - 0.45 * k), ox, oy, r);
      g.addColorStop(0, rgba(1, 0.9, 0.75, 0)); g.addColorStop(1, rgba(1, 0.9, 0.75, 0.5 * a));
      ctx.fillStyle = g; ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(ox, oy, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = rgba(1, 0.97, 0.9, a); ctx.lineWidth = Math.max(lw * 2.5, 0.13 * k * (1 - 0.5 * I.p));
      ctx.beginPath(); ctx.arc(ox, oy, r, 0, TAU); ctx.stroke();
    }
    return true;
  }

  // ---------- the jolt ----------
  // (7 Dec 2026, Glinn: "Make all grenade type areas have a little short screen shake on exploding.") What goes off
  // with a bang jolts the TV's picture for a moment: [how far, in table inches; how long, in seconds]. Little and
  // short: a Screen effect's explosion is 0.16 inches for 0.8 s. The gas canisters only pop. Guns and fire do not jolt.
  // Returns { x, y } in table inches and k, how strong it is right now (for the small zoom that hides the edges).
  const SHAKE = { charge: [0.11, 0.5], frag: [0.08, 0.38], sonicblast: [0.07, 0.4], incendiary: [0.055, 0.32], flashbang: [0.055, 0.32], emp: [0.035, 0.26], smoke: [0.03, 0.22], teargas: [0.022, 0.18], poisongas: [0.022, 0.18] };
  function shake(spells, now) {
    let x = 0; let y = 0; let k = 0;
    for (const sp of spells || []) {
      if (!sp) continue;
      const S = SHAKE[typeof RULES_CPRED === 'object' && RULES_CPRED.lookOf ? RULES_CPRED.lookOf(sp) : sp.skin]; if (!S) continue;
      const age = (now - sp.t0) / 1000; if (!(age >= 0) || age >= S[1]) continue;
      const e = Math.min(1, age / 0.03) * (1 - age / S[1]) ** 1.6 * S[0]; const s = (sp.t0 % 1000) * 0.0063; // (each cast shakes its own way)
      x += e * (Math.sin(age * 71 + s) * 0.6 + Math.sin(age * 43.3 + s * 1.7) * 0.4);
      y += e * (Math.sin(age * 59 + s * 2.3) * 0.6 + Math.sin(age * 33.1 + s * 0.7) * 0.4);
      k = Math.max(k, e);
    }
    return { x, y, k };
  }

  // how bright a light at (x, y) is under the EMPs on the map right now (1: untouched). spells: the EMPs shown, each with
  // _O (its middle) and _R (its radius) from scene-view. The ring reaches it, it blinks
  // bright for 70 ms, stays dark 2.1 s (each light a little later than the next), then flickers back in steps of
  // 0.2 s (at most 2.5 flashes a second). salt: something of the light's own, for its stagger.
  function empK(spells, x, y, now, salt = 0) {
    let lo = 1; let hi = 1;
    for (const sp of spells || []) {
      if (sp.skin !== 'emp' || !sp._O) continue;
      const u = (now - sp.t0) / 1000; if (u < 0 || u > 6) continue;
      const R = sp._R; const d = Math.hypot(x - sp._O.x, y - sp._O.y);
      if (d > R * 1.02) continue;
      const p = 1 - Math.cbrt(Math.max(0, 1 - Math.min(1, d / R))); const hit = p * RING_T;
      const w = u - hit; if (w < 0) continue;
      const dark = 2.1 + 0.35 * hash(salt, seedOf(sp.id), 40);
      let f;
      if (w < 0.07) f = 1.6;
      else if (w < dark) f = 0.03;
      else if (w < dark + 0.8) f = Math.floor((w - dark) / 0.2) % 2 ? 0.03 : 0.85;
      else f = 1;
      lo = Math.min(lo, f); hi = Math.max(hi, f);
    }
    if (lo < 1 || hi > 1) stats.cut++;
    return lo < 1 ? lo : hi; // (dark under one EMP stays dark; the blink only where none has cut it)
  }

  // ======================================================================================================================
  // 7 Dec 2026: the other eleven areas of Cyberpunk RED (they borrowed fantasy looks until now), as Glinn approved them in
  // the mock-ups (notes/mockups/areas-cpred: areas-sheet-1, areas-sheet-2, areas-all, after). Each is drawn in the area's
  // own frame: the origin where it starts (a circle's middle, a cone's tip, a line's or a square's near side), +x the way
  // it points, sizes in metres (M map units a metre: a square is 2 m; q: one pixel of the mock-ups, 22 a metre). What
  // covers the area as a field (flames, gas, the acid pool, scorch and dust) is drawn by the spells' shader from the
  // area's outline (spell-gl.js, looks 17 to 24); what flies or lies about (tracers, sparks, casings, holes, debris,
  // puffs) is drawn here from pictures made once. Without the shader (no graphics card, Options → Performance) the
  // fields are drawn plainly here. A burst plays once (the shot, the blast) and leaves what it did (holes, brass,
  // scorch, debris, dust) while the area lies on the map; an area that stays plays its loop. u: seconds since placed.
  const CP = new Set(['autofire', 'suppress', 'shotgun', 'flamer', 'burnground', 'incendiary', 'charge', 'teargas', 'poisongas', 'acidspill', 'sonicblast']);
  const FIELD = { flamer: 1, burnground: 1, incendiary: 1, charge: 1, teargas: 1, poisongas: 1, acidspill: 1, sonicblast: 1 }; // (drawn by the shader)
  // when a burst is over (seconds): from then on its outline is dashed and faint, "where it was" (after.png)
  const SPENT = { autofire: 2.2, shotgun: 1.3, flamer: 2.2, charge: 1.3, sonicblast: 1.5 };
  // the moment a tile picture shows: a burst at its peak, an area that stays in its loop (the mock-ups' areas-all.png)
  const PEAK = { autofire: 0.65, suppress: 1.55, shotgun: 0.075, flamer: 0.75, burnground: 1.5, incendiary: 1.4, charge: 0.22, teargas: 4, poisongas: 4, acidspill: 1.4, sonicblast: 0.42 };

  // ---------- pictures made once (no drawing of a look makes a gradient or a canvas at a frame) ----------
  const glowM = new Map(); const discM = new Map(); const streakM = new Map(); const puffM = new Map(); const spr = {};
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  // the mock-ups' glow: full in the middle, 45 % at 0.4 of the way out, none at the edge
  function glowS(c) {
    let im = glowM.get(c); if (im) return im;
    im = canvas(64, 64); const x = im.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgba(${c},1)`); g.addColorStop(0.4, `rgba(${c},0.45)`); g.addColorStop(1, `rgba(${c},0)`); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    glowM.set(c, im); return im;
  }
  function discS(c) { let im = discM.get(c); if (im) return im; im = canvas(16, 16); const x = im.getContext('2d'); x.fillStyle = `rgb(${c})`; x.beginPath(); x.arc(8, 8, 7.5, 0, TAU); x.fill(); discM.set(c, im); return im; }
  // a streak: from nothing at its tail to full at its head, soft at the sides (drawn from (0, -w) to (len, w))
  function streakS(c) {
    let im = streakM.get(c); if (im) return im;
    im = canvas(128, 16); const x = im.getContext('2d'); const g = x.createLinearGradient(0, 0, 128, 0);
    g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(0.7, `rgba(${c},0.7)`); g.addColorStop(1, `rgba(${c},1)`); x.fillStyle = g; x.fillRect(0, 0, 128, 16);
    const v = x.createLinearGradient(0, 0, 0, 16); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.3, 'rgba(0,0,0,1)'); v.addColorStop(0.7, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalCompositeOperation = 'destination-in'; x.fillStyle = v; x.fillRect(0, 0, 128, 16);
    streakM.set(c, im); return im;
  }
  // a puff: five soft blobs lumped together (six shapes a colour); drawn with radius r it reaches about 1.4 r
  function puffS(c, i) {
    let arr = puffM.get(c);
    if (!arr) {
      arr = [];
      for (let v = 0; v < 6; v++) {
        const im = canvas(96, 96); const x = im.getContext('2d');
        for (let j = 0; j < 5; j++) {
          const an = hash(v, j, 1) * TAU; const d = hash(v, j, 2) * 0.45 * 34; const r = 34 * (0.55 + hash(v, j, 3) * 0.4);
          const g = x.createRadialGradient(48 + Math.cos(an) * d, 48 + Math.sin(an) * d, 0, 48 + Math.cos(an) * d, 48 + Math.sin(an) * d, r);
          g.addColorStop(0, `rgba(${c},0.55)`); g.addColorStop(0.55, `rgba(${c},0.3)`); g.addColorStop(1, `rgba(${c},0)`); x.fillStyle = g; x.fillRect(0, 0, 96, 96);
        }
        arr.push(im);
      }
      puffM.set(c, arr);
    }
    return arr[((i % 6) + 6) % 6];
  }
  // a bullet hole: a pale ring of chipped ground, a dark hole, a glint (radius 8 of its 32)
  function pockS() {
    if (spr.pock) return spr.pock;
    const im = canvas(32, 32); const x = im.getContext('2d'); const dot = (cx, cy, r, f) => { x.fillStyle = f; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); };
    dot(16, 16, 15.2, 'rgba(200,195,180,0.28)'); dot(16, 16, 8, 'rgba(8,8,10,0.85)'); dot(16 - 7.2, 16 - 7.2, 2.8, 'rgba(230,225,210,0.35)');
    return (spr.pock = im);
  }
  // a spent case: brass (rifle) or a red shotgun shell, 60 dots a metre, its middle at the picture's middle
  function caseS(shell) {
    const key = shell ? 'shell' : 'brass'; if (spr[key]) return spr[key];
    const im = canvas(shell ? 40 : 32, shell ? 20 : 16); const x = im.getContext('2d'); x.translate(im.width / 2, im.height / 2);
    const l = (shell ? 0.5 : 0.34) * 60; const w = (shell ? 0.22 : 0.13) * 60; const o = 60 / 22;
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(-l / 2 + o, -w / 2 + o, l, w);
    if (shell) { x.fillStyle = '#c3262a'; x.fillRect(-l / 2, -w / 2, l, w); x.fillStyle = '#ff6a5c'; x.fillRect(-l / 2, -w / 2, l, w * 0.3); x.fillStyle = '#d9b050'; x.fillRect(l / 2 - l * 0.28, -w / 2, l * 0.28, w); }
    else { x.fillStyle = '#c99a3c'; x.fillRect(-l / 2, -w / 2, l, w); x.fillStyle = '#ffe39a'; x.fillRect(-l / 2, -w / 2, l, w * 0.35); x.fillStyle = '#8a6420'; x.fillRect(l / 2 - w * 0.5, -w / 2, w * 0.5, w); }
    return (spr[key] = im);
  }
  // the muzzle flash: a long spike forward, four short ones, an orange glow, a white core (40 dots a metre, the muzzle at 70, 80)
  function muzzleS() {
    if (spr.muzzle) return spr.muzzle;
    const im = canvas(200, 160); const x = im.getContext('2d'); const k = 40; x.translate(70, 80); x.globalCompositeOperation = 'lighter';
    const glow = (cx, r, c, a) => { const g = x.createRadialGradient(cx, 0, 0, cx, 0, r); g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.4, `rgba(${c},${a * 0.45})`); g.addColorStop(1, `rgba(${c},0)`); x.fillStyle = g; x.beginPath(); x.arc(cx, 0, r, 0, TAU); x.fill(); };
    glow(0.3 * k, 1.7 * k, '255,150,50', 0.55);
    const spike = (an, l, w) => { x.save(); x.rotate(an); const g = x.createLinearGradient(0, 0, l, 0); g.addColorStop(0, 'rgba(255,245,210,1)'); g.addColorStop(1, 'rgba(255,170,60,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(0, -w); x.lineTo(l, 0); x.lineTo(0, w); x.closePath(); x.fill(); x.restore(); };
    spike(0, 1.7 * k, 0.22 * k); spike(0.9, 0.7 * k, 0.12 * k); spike(-0.9, 0.7 * k, 0.12 * k); spike(0.35, 1.0 * k, 0.1 * k); spike(-0.35, 1.0 * k, 0.1 * k);
    glow(0, 0.45 * k, '255,255,240', 1);
    return (spr.muzzle = im);
  }

  // ---------- drawing in the area's frame ----------
  const BM = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; // (the frame's matrix, kept as numbers)
  const home = (ctx) => ctx.setTransform(BM.a, BM.b, BM.c, BM.d, BM.e, BM.f);
  // the frame moved to (x, y) and turned so that +x points along (c, s)
  const at = (ctx, x, y, c, s) => ctx.setTransform(BM.a * c + BM.c * s, BM.b * c + BM.d * s, -BM.a * s + BM.c * c, -BM.b * s + BM.d * c, BM.a * x + BM.c * y + BM.e, BM.b * x + BM.d * y + BM.f);
  function streak(ctx, x1, y1, x2, y2, w, c, a) {
    const dx = x2 - x1; const dy = y2 - y1; const len = Math.hypot(dx, dy);
    if (len < 1e-6 || a <= 0.003) return;
    at(ctx, x1, y1, dx / len, dy / len); ctx.globalAlpha = clamp(a, 0, 1); ctx.drawImage(streakS(c), 0, -w, len, 2 * w); home(ctx);
  }
  const puffAt = (ctx, x, y, r, c, a, i) => put(ctx, puffS(c, i), x, y, r * 1.41, a);
  // (review 14 Dec 2026, point 14: smoke and fumes drifted one way, forward and to the area's left, or one random way per
  // throw) what rises rises toward the eye over the TV's middle (FX.rise, in the map's frame): a puff z high over (x, y)
  // in the frame being drawn in (FR: the area's own while one is drawn) is drawn at UP[0], UP[1], UP[2] times bigger.
  // Without that eye (a tile): (x + ox, y + oy), the old drift
  const UP = [0, 0, 1]; const FR = { x: 0, y: 0, c: 1, s: 0 };
  function up(x, y, z, ox, oy) {
    if (typeof FX !== 'object' || !FX.riseTo) { UP[0] = x + ox; UP[1] = y + oy; UP[2] = 1; return UP; }
    const { c, s } = FR;
    FX.riseTo(FR.x + c * x - s * y, FR.y + s * x + c * y, z, c * ox - s * oy, s * ox + c * oy, UP);
    const dx = UP[0] - FR.x; const dy = UP[1] - FR.y; UP[0] = c * dx + s * dy; UP[1] = -s * dx + c * dy;
    return UP;
  }
  const puffUp = (ctx, x, y, z, ox, oy, r, c, a, i) => { up(x, y, z, ox, oy); puffAt(ctx, UP[0], UP[1], r * UP[2], c, a, i); };
  const pockAt = (ctx, x, y, r, a) => { if (a <= 0.003) return; ctx.globalAlpha = clamp(a, 0, 1); ctx.drawImage(pockS(), x - 2 * r, y - 2 * r, 4 * r, 4 * r); };
  function casing(ctx, x, y, ang, M, shell, a) {
    const im = caseS(shell); at(ctx, x, y, Math.cos(ang), Math.sin(ang)); ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(im, (-im.width / 2 / 60) * M, (-im.height / 2 / 60) * M, (im.width / 60) * M, (im.height / 60) * M); home(ctx);
  }
  function muzzle(ctx, x, y, M, a, dir, big) {
    if (a <= 0.01) return;
    const im = muzzleS(); const s = (M * big) / 40; ctx.globalCompositeOperation = 'lighter';
    at(ctx, x, y, Math.cos(dir), Math.sin(dir)); ctx.globalAlpha = clamp(a, 0, 1); ctx.drawImage(im, -70 * s, -80 * s, 200 * s, 160 * s); home(ctx);
  }
  function tracer(ctx, x1, y1, x2, y2, w, a, core, gc) {
    ctx.globalCompositeOperation = 'lighter';
    streak(ctx, x1, y1, x2, y2, w * 6, gc, a * 0.14); streak(ctx, x1, y1, x2, y2, w * 2.4, gc, a * 0.6); streak(ctx, x1, y1, x2, y2, w, core, a);
    put(ctx, glowS(gc), x2, y2, w * 5, a * 0.5);
  }
  // a spray of sparks thrown back from a hit (dir: the way they fly, spread: how wide)
  function sparks(ctx, x, y, n, len, seed, a, dir, spread, q) {
    if (a <= 0.003) return;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const an = dir + (hash(seed, i, 1) - 0.5) * spread; const l = len * (0.35 + 0.65 * hash(seed, i, 2)); const d0 = len * 0.15 * hash(seed, i, 3);
      const c = Math.cos(an); const s = Math.sin(an);
      streak(ctx, x + c * d0, y + s * d0, x + c * (d0 + l), y + s * (d0 + l), 1.1 * q, '255,222,150', a);
    }
    put(ctx, glowS('255,170,80'), x, y, len * 0.7, a * 0.55); put(ctx, glowS('255,250,230'), x, y, len * 0.22, a * 0.9);
  }

  // ---------- the area's shape in its own frame ----------
  const G = { kind: 'circle', ox: 0, oy: 0, ang: 0, L: 1, W: 1, tan: 0.5, cosH: 0.894, M: 1, q: 1, mx: 0, reach: 1 }; // (one, filled in for each area)
  function frameOf(sp, tpl, cell) {
    const P = tpl.poly; const o = tpl.origin;
    G.ox = o.x; G.oy = o.y; G.ang = ((sp.angle || 0) * Math.PI) / 180; G.M = cell / 2; G.q = G.M / 22; G.tan = 0.5;
    if (tpl.kind === 'circle') { G.kind = 'circle'; G.L = G.W = tpl.R; G.ox = tpl.cx; G.oy = tpl.cy; }
    else if (sp.shape === 'cone') {
      G.kind = 'cone';
      if (tpl.quarter) { G.L = Math.hypot(P[2] - o.x, P[3] - o.y); G.tan = 1; }
      else { const mx = (P[2] + P[4]) / 2 - o.x; const my = (P[3] + P[5]) / 2 - o.y; G.L = Math.hypot(mx, my); G.ang = Math.atan2(my, mx); G.tan = Math.hypot(P[2] - P[4], P[3] - P[5]) / 2 / Math.max(1e-6, G.L); }
      G.W = G.L * G.tan;
    } else { G.kind = sp.shape === 'line' ? 'line' : 'cube'; const dx = P[2] - P[0]; const dy = P[3] - P[1]; G.L = Math.hypot(dx, dy); G.ang = Math.atan2(dy, dx); G.W = Math.hypot(P[0] - P[6], P[1] - P[7]) / 2; }
    G.L = Math.max(G.L, 1e-3); G.W = Math.max(G.W, 1e-3);
    G.cosH = Math.cos(Math.atan(G.tan)); G.mx = G.kind === 'circle' ? 0 : G.L / 2; G.reach = G.kind === 'cube' ? Math.hypot(G.L, G.L / 2) : G.kind === 'line' ? Math.hypot(G.L, G.W) : G.L;
    return G;
  }
  // how far (x, y) lies inside the edge (map units; below 0: outside)
  function edge(g, x, y) {
    if (g.kind === 'circle') return g.L - Math.hypot(x, y);
    if (g.kind === 'cone') return Math.min(x, g.L - x, (x * g.tan - Math.abs(y)) * g.cosH);
    return Math.min(x, g.L - x, g.W - Math.abs(y));
  }
  function shapePath(ctx, g, inset = 0) { ctx.beginPath(); shapeInto(ctx, g, inset); }
  const box = (g) => (g.kind === 'circle' ? [-g.L, -g.L, 2 * g.L, 2 * g.L] : [0, -g.W, g.L, 2 * g.W]);
  // a point inside the area (the same for the same seed and number)
  function insidePt(g, s, i, salt, margin = 0) {
    const [x0, y0, w, h] = box(g);
    for (let k = 0; k < 16; k++) { const x = x0 + hash(s + salt, i, k * 2) * w; const y = y0 + hash(s + salt, i, k * 2 + 1) * h; if (edge(g, x, y) > margin) return [x, y]; }
    return [g.mx, 0];
  }
  // how far a ray from the origin along (c, s) stays inside
  function rayIn(g, c, s, from) { let lo = from; let hi = g.reach * 1.5; if (edge(g, c * lo, s * lo) < 0) return lo; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (edge(g, c * m, s * m) >= 0) lo = m; else hi = m; } return lo; }

  // ---------- what each area keeps: worked out once, kept while it lies on the map ----------
  const plans = new Map();
  function planOf(sp, g, s) {
    const p0 = plans.get(sp.id);
    if (p0 && p0.skin === sp.skin && p0.kind === g.kind && p0.L === g.L && p0.W === g.W && p0.M === g.M) return p0;
    if (plans.size > 64) plans.clear();
    const P = { skin: sp.skin, kind: g.kind, L: g.L, W: g.W, M: g.M }; const M = g.M; const H = (i, n) => hash(s, i, n);
    const ray = (o, sx, sy, ex, ey) => { const dx = ex - sx; const dy = ey - sy; const d = Math.max(1e-6, Math.hypot(dx, dy)); Object.assign(o, { sx, sy, ex, ey, d, cx: dx / d, cy: dy / d, back: Math.atan2(-dy, -dx) }); return o; };
    const k = sp.skin;
    if (k === 'autofire') {
      P.rounds = [];
      for (let i = 0; i < 22; i++) {
        const r = { t: 0.02 + i * 0.055, tr: i % 3 === 0, bx: (0.2 + H(i, 3) * 1.2) * M, by: (1.1 + H(i, 4) * 1.6) * M, ba: H(i, 5) * TAU, s: Math.floor(H(i, 6) * 1e6) };
        if (g.kind === 'line') { const y = (H(i, 1) - 0.5) * 1.5 * g.W; ray(r, 0, y * 0.4, g.L * (0.42 + 0.58 * H(i, 2) ** 0.45), y); }
        else { const [x, y] = insidePt(g, s, i, 11, 0.1 * M); ray(r, 0, 0, x, y); }
        P.rounds.push(r);
      }
      P.last = 0.02 + 21 * 0.055;
    } else if (k === 'suppress') {
      P.pocks = []; P.ev = []; P.lanes = [];
      const at2 = (i, salt, ax, ay) => (g.kind === 'line' ? [g.L * (ax + (1 - ax) * H(i, salt) ** ay), (H(i, salt + 1) - 0.5) * 2 * g.W * 0.9] : insidePt(g, s, i, salt, 0.05 * M));
      for (let i = 0; i < 55; i++) { const [x, y] = at2(i, 20, 0.12, 0.6); P.pocks.push({ x, y, r: (0.07 + H(i, 22) * 0.05) * M, t: (i / 55) * 2.4 + H(i, 23) * 0.1 }); }
      for (let i = 0; i < 26; i++) { const [x, y] = at2(i, 30, 0.15, 0.7); P.ev.push({ t: (i / 26) * 2.4 + H(i, 32) * 0.08, x, y, s: Math.floor(H(i, 33) * 1e6), back: Math.atan2(-y, -x) }); }
      for (let i = 0; i < 9; i++) { const y = (H(i, 40) - 0.5) * 1.6 * g.W; const r = { t: (i / 9) * 2.4 + 0.05 }; if (g.kind === 'line') ray(r, 0, y * 0.4, g.L, y); else { const [x, yy] = insidePt(g, s, i, 41, 0.1 * M); ray(r, 0, 0, x, yy); } P.lanes.push(r); }
      P.frame = hazardFrame(g, M);
    } else if (k === 'shotgun') {
      P.pel = [];
      const Hh = Math.atan(g.tan) * 0.97;
      for (let i = 0; i < 18; i++) {
        let x; let y;
        if (g.kind === 'cone') { const an = clamp((H(i, 1) + H(i, 2) - 1) * 1.15, -1, 1) * Hh; const de = g.L * (0.5 + 0.55 * Math.sqrt(H(i, 3))); const d = Math.min(de, (g.L * 0.985) / Math.cos(an)); x = Math.cos(an) * d; y = Math.sin(an) * d; }
        else if (g.kind === 'circle') { const an = H(i, 1) * TAU; const d = g.L * (0.45 + 0.5 * Math.sqrt(H(i, 3))); x = Math.cos(an) * d; y = Math.sin(an) * d; }
        else [x, y] = insidePt(g, s, i, 50, 0.05 * M);
        const r = ray({ s: Math.floor(H(i, 4) * 1e6) }, 0, 0, x, y); r.x = x; r.y = y; P.pel.push(r);
      }
    } else if (k === 'burnground') {
      P.emb = []; for (let i = 0; i < 26; i++) { const [x, y] = insidePt(g, s, i, 60, 0.05 * M); P.emb.push({ x, y, ph: H(i, 61) * TAU, sp: 0.4 + H(i, 62) }); }
      P.smoke = []; for (let i = 0; i < 4; i++) { const [x, y] = insidePt(g, s, i, 64, 0.3 * M); P.smoke.push({ x, y, ph: H(i, 65), r: 0.6 + 0.4 * H(i, 66) }); }
    } else if (k === 'incendiary') {
      const R0 = g.kind === 'circle' ? g.L : g.W;
      P.drops = []; for (let i = 0; i < 18; i++) { const an = H(i, 70) * TAU; P.drops.push({ c: Math.cos(an), sn: Math.sin(an), d: R0 * (0.55 + H(i, 71) * 0.4), r: (0.1 + H(i, 72) * 0.14) * M, i }); }
    } else if (k === 'charge') {
      const hs = g.kind === 'circle' ? g.L : g.L / 2;
      P.cracks = []; for (let i = 0; i < 7; i++) { let an = H(i, 80) * TAU; let x = g.mx; let y = 0; const len = hs * (0.5 + H(i, 81) * 0.5); const pts = []; for (let j = 0; j < 6; j++) { an += (H(i * 7 + j, 82) - 0.5) * 0.7; x += (Math.cos(an) * len) / 6; y += (Math.sin(an) * len) / 6; pts.push(x, y); } P.cracks.push(pts); }
      P.deb = [];
      for (let i = 0; i < 26; i++) {
        const an = H(i, 84) * TAU; const n = 4 + Math.floor(H(i, 85) * 3); const r = (0.1 + H(i, 86) * 0.2) * M; const sh = 90 + H(i, 87) * 50; const pts = [];
        for (let j = 0; j < n; j++) { const a = (j / n) * TAU; const rr = r * (0.6 + H(i * 9 + j, 88) * 0.5); pts.push(Math.cos(a) * rr, Math.sin(a) * rr); }
        const D = Math.min(hs * (0.35 + H(i, 89) ** 0.7 * 1.05), Math.max(0, rayFrom(g, g.mx, 0, Math.cos(an), Math.sin(an)) - r)); // (the chunks land inside the area)
        P.deb.push({ c: Math.cos(an), sn: Math.sin(an), D, r, rot: H(i, 90) * 6, pts, col: `rgb(${Math.round(sh)},${Math.round(sh - 5)},${Math.round(sh - 14)})` });
      }
      P.emb = []; for (let i = 0; i < 10; i++) { const an = H(i, 92) * TAU; const d = H(i, 93) * hs * 0.5; P.emb.push({ x: Math.cos(an) * d, y: Math.sin(an) * d, i }); }
      P.sp = []; for (let i = 0; i < 36; i++) { const an = H(i, 94) * TAU; P.sp.push({ c: Math.cos(an), sn: Math.sin(an), D: Math.min(hs * (0.6 + H(i, 95) * 0.9), rayFrom(g, g.mx, 0, Math.cos(an), Math.sin(an))) }); }
    } else if (k === 'acidspill') {
      const hs = g.kind === 'circle' ? g.L : g.W;
      P.bub = []; for (let i = 0; i < 16; i++) { const x = (H(i, 100) - 0.5) * 1.1 * hs; const y = (H(i, 101) - 0.5) * 1.1 * hs; if (edge(g, g.mx + x, y) > 0.1 * M) P.bub.push({ x, y, ph: H(i, 102), sz: H(i, 103) }); }
      P.fumes = []; for (let i = 0; i < 5; i++) P.fumes.push({ x: (H(i, 105) - 0.5) * 1.1 * hs, y: (H(i, 106) - 0.5) * 1.1 * hs, ph: H(i, 107), r: 0.4 + H(i, 108) * 0.35 });
    } else if (k === 'sonicblast') {
      P.dust = [];
      for (let i = 0; i < 170; i++) {
        let x; let y; if (g.kind === 'circle') { const an = H(i, 110) * TAU; const d = Math.sqrt(H(i, 111)) * g.L * 0.97; x = Math.cos(an) * d; y = Math.sin(an) * d; } else [x, y] = insidePt(g, s, i, 112, 0.02 * M);
        const d0 = Math.hypot(x, y); const c = d0 > 1e-6 ? x / d0 : 1; const sn = d0 > 1e-6 ? y / d0 : 0;
        P.dust.push({ c, sn, d0, max: g.kind === 'circle' ? g.L * 0.99 : rayIn(g, c, sn, d0) });
      }
      P.shards = []; for (let i = 0; i < 14; i++) { const an = H(i, 114) * TAU; const d = g.reach * (0.8 + H(i, 115) * 0.17); const x = Math.cos(an) * d; const y = Math.sin(an) * d; if (edge(g, x, y) >= 0) P.shards.push(x, y); }
    }
    plans.set(sp.id, P);
    return P;
  }
  // how far from (x0, y0) along (c, s) to the edge
  function rayFrom(g, x0, y0, c, s) { let lo = 0; let hi = g.reach * 2; if (edge(g, x0, y0) < 0) return 0; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (edge(g, x0 + c * m, y0 + s * m) >= 0) lo = m; else hi = m; } return lo; }
  // Suppressive fire's hazard frame: yellow and black stripes just inside the edge (a picture, made once for the area)
  function hazardFrame(g, M) {
    const [x0, y0, w, h] = box(g); const res = Math.min(32 / M, 2048 / Math.max(w, h)); // (32 dots a metre)
    const c = canvas(Math.max(2, Math.ceil(w * res)), Math.max(2, Math.ceil(h * res))); const x = c.getContext('2d');
    x.setTransform(res, 0, 0, res, -x0 * res, -y0 * res);
    const band = 0.32 * M;
    x.beginPath(); shapeInto(x, g, 0); shapeInto(x, g, band); x.clip('evenodd');
    x.fillStyle = 'rgba(10,10,10,0.6)'; x.fillRect(x0, y0, w, h);
    x.strokeStyle = 'rgba(255,196,40,0.8)'; x.lineWidth = band * 0.75;
    for (let s = -h; s < w + h; s += band * 2.1) { x.beginPath(); x.moveTo(x0 + s, y0 + h + 2 * band); x.lineTo(x0 + s + h + 4 * band, y0 - 2 * band); x.stroke(); }
    return { c, x0, y0, w, h };
  }
  function shapeInto(ctx, g, inset) { // (inset: drawn in by so much; a cone towards its inner circle)
    if (g.kind === 'circle') { ctx.moveTo(Math.max(0.001, g.L - inset), 0); ctx.arc(0, 0, Math.max(0.001, g.L - inset), 0, TAU); return; }
    if (g.kind === 'cone') {
      const hyp = Math.hypot(g.L, g.W); const per = 2 * hyp + 2 * g.W; const r = (g.L * g.W) / (per / 2); const icx = (2 * hyp * g.L) / per;
      const f = Math.max(0, (r - inset) / r); const px = (v) => icx + (v - icx) * f;
      ctx.moveTo(px(0), 0); ctx.lineTo(px(g.L), -g.W * f); ctx.lineTo(px(g.L), g.W * f); ctx.closePath(); return;
    }
    ctx.rect(inset, -g.W + inset, Math.max(0, g.L - 2 * inset), Math.max(0, 2 * (g.W - inset)));
  }

  // ---------- the looks ----------
  function autofire(ctx, g, u, s, A, P) {
    const M = g.M; const q = g.q; const V = g.reach / 0.3; const R = P.rounds; const last = P.last;
    ctx.globalCompositeOperation = 'source-over';
    for (const r of R) if (u - r.t >= r.d / V) pockAt(ctx, r.ex, r.ey, 0.11 * M, A); // (the holes stay)
    for (const r of R) { const dt = u - r.t; if (dt < 0) continue; const f = Math.min(1, dt / 0.28); casing(ctx, 0.3 * M + r.bx * f, 0.3 * M + r.by * f - Math.sin(f * Math.PI) * 0.5 * M, r.ba + (1 - f) * 9, M, false, A); } // (the brass stays)
    for (const r of R) { const ih = u - r.t - r.d / V; if (ih < 0 || ih > 1.8) continue; puffAt(ctx, r.ex - ih * 0.3 * M * r.cx, r.ey - ih * 0.3 * M * r.cy, (0.35 + ih * 0.7) * M, '150,140,124', 0.5 * (1 - ih / 1.8) * A, r.s); }
    const sa = sm(0, 0.3, u) * (1 - sm(last + 0.3, last + 3.5, u)); // gun smoke while it fires, gone after
    if (sa > 0.003) { let n = 0; for (const r of R) if (u >= r.t) n++; for (let i = 0; i < Math.min(n, 8); i++) puffUp(ctx, (0.3 + i * 0.25 + u * 0.4) * M, (hash(s, i, 51) - 0.5) * M, (0.5 + u * 0.6) * M, 0, -(0.2 + u * 0.25) * M, (0.4 + u * 0.25) * M, '170,170,176', sa * 0.3 * A, i); } // (point 14: the gun smoke rises toward the table's eye)
    const la = sm(0, 0.08, u) * (1 - sm(last, last + 0.4, u)); // a warm wash down the lane while it fires
    if (la > 0.003) { ctx.save(); shapePath(ctx, g); ctx.clip(); ctx.globalCompositeOperation = 'lighter'; put(ctx, glowS('255,110,40'), 0, 0, g.reach * 1.1, 0.22 * la * A); ctx.restore(); }
    let flash = 0;
    for (const r of R) {
      const dt = u - r.t; if (dt < 0) continue; if (dt < 0.04) flash = Math.max(flash, 1 - dt / 0.04);
      const ft = r.d / V;
      if (dt < ft) { const hd = dt * V; const td = Math.max(0, hd - 5 * M); tracer(ctx, r.sx + r.cx * td, r.sy + r.cy * td, r.sx + r.cx * hd, r.sy + r.cy * hd, (r.tr ? 2.2 : 1.3) * q, (r.tr ? 1 : 0.75) * A, '255,246,214', '255,96,36'); }
      else { const ih = dt - ft; if (ih < 0.14) sparks(ctx, r.ex, r.ey, 8, 0.75 * M, r.s + 1, (1 - ih / 0.14) * A, r.back, 2.6, q); }
    }
    muzzle(ctx, 0, 0, M, flash * A, 0, 1);
  }

  function suppress(ctx, g, u, s, A, P) {
    const M = g.M; const q = g.q; const T = 2.4; const on = sm(0, 0.3, u);
    ctx.globalCompositeOperation = 'source-over';
    ctx.save(); shapePath(ctx, g); ctx.clip(); ctx.globalAlpha = 0.07 * on * A; ctx.fillStyle = '#ff781e'; const [bx, by, bw, bh] = box(g); ctx.fillRect(bx, by, bw, bh); ctx.restore();
    for (const p of P.pocks) if (u >= p.t) pockAt(ctx, p.x, p.y, p.r, 0.85 * A); // (the holes come one by one in the first burst, then stay)
    const F = P.frame; ctx.globalAlpha = on * A; ctx.drawImage(F.c, F.x0, F.y0, F.w, F.h);
    for (const e of P.ev) { if (u < e.t) continue; const dt = (u - e.t) % T; if (dt < 1.3) puffUp(ctx, e.x - dt * 0.25 * M, e.y, dt * 0.9 * M, 0, 0, (0.3 + dt * 0.7) * M, '150,138,120', 0.5 * (1 - dt / 1.3) * A, e.s); } // (point 14: the dust of the hits rises a little toward the table's eye)
    const V = g.reach / 0.3;
    for (const l of P.lanes) { if (u < l.t) continue; const hd = ((u - l.t) % T) * V; if (hd > l.d) continue; const td = Math.max(0, hd - 2.8 * M); tracer(ctx, l.sx + l.cx * td, l.sy + l.cy * td, l.sx + l.cx * hd, l.sy + l.cy * hd, 1.4 * q, A, '255,246,214', '255,96,36'); }
    for (const e of P.ev) { if (u < e.t) continue; const dt = (u - e.t) % T; if (dt < 0.13) sparks(ctx, e.x, e.y, 8, 0.7 * M, e.s + 1, (1 - dt / 0.13) * A, e.back, 2.8, q); }
    muzzle(ctx, 0, 0, M, (0.5 + 0.5 * Math.sin((u * 40) % TAU)) * on * A, 0, 0.8);
  }

  function shotgun(ctx, g, u, s, A, P) {
    const M = g.M; const q = g.q; const V = g.reach / 0.11;
    ctx.globalCompositeOperation = 'source-over';
    for (const p of P.pel) { const ih = u - p.d / V; if (ih < 0) continue; pockAt(ctx, p.x, p.y, 0.075 * M, A); if (ih < 1.4) puffAt(ctx, p.x, p.y, (0.2 + ih * 0.45) * M, '150,140,124', 0.4 * (1 - ih / 1.4) * A, p.s); }
    if (u > 0.15) { const f = Math.min(1, (u - 0.15) / 0.3); casing(ctx, -0.2 * M + f * 0.3 * M, (0.4 + f * 1.3) * M - Math.sin(f * Math.PI) * 0.4 * M, 2.2 + (1 - f) * 6, M, true, A); }
    const sa = sm(0.02, 0.12, u) * (1 - sm(1.2, 6, u)); const uu = Math.min(u, 2);
    if (sa > 0.003) for (let i = 0; i < 6; i++) puffUp(ctx, (0.5 + i * 0.25 + uu * 0.35) * M, (hash(s, i, 61) - 0.5) * 0.8 * M, (0.3 + uu * 0.6) * M, 0, 0, (0.35 + uu * 0.35) * M, '190,190,196', sa * 0.38 * A, i); // (point 14: rising toward the table's eye)
    const d = u * V;
    for (const p of P.pel) {
      if (d < p.d) { ctx.globalCompositeOperation = 'lighter'; streak(ctx, 0, 0, p.cx * d, p.cy * d, 0.8 * q, '255,220,160', 0.22 * A); const d0 = Math.max(0.2 * M, d - M); tracer(ctx, p.cx * d0, p.cy * d0, p.cx * d, p.cy * d, 0.8 * q, 0.95 * A, '255,255,235', '255,214,140'); }
      else { const ih = u - p.d / V; if (ih < 0.07) sparks(ctx, p.x, p.y, 4, 0.4 * M, p.s + 1, (1 - ih / 0.07) * A, p.back, 2.4, q); }
    }
    const f = 1 - sm(0, 0.07, u); // the blast at the muzzle: a short wide fan
    if (f > 0) { ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 2.3 * M, -0.6, 0.6); ctx.closePath(); ctx.clip(); ctx.globalCompositeOperation = 'lighter'; put(ctx, glowS('255,226,160'), 0, 0, 2.3 * M, f * 0.95 * A); ctx.restore(); muzzle(ctx, 0, 0, M, f * A, 0, 1.1); }
  }

  function flamer(ctx, g, u, s, A, P, gl) {
    const M = g.M; const L = g.L;
    if (!gl) { // (no shader: the scorch, the fire and the puddles plainly)
      const sa = sm(0.25, 1.1, u); const fa = u < 1.15 ? 1 : Math.max(0, 1 - (u - 1.15) / 0.45); const front = L * Math.min(1, u / 0.32);
      ctx.save(); shapePath(ctx, g); ctx.clip();
      if (sa > 0) { ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.5 * sa * A; ctx.fillStyle = '#0c0806'; const [bx, by, bw, bh] = box(g); ctx.fillRect(bx, by, bw, bh); }
      ctx.globalCompositeOperation = 'lighter';
      if (fa > 0) for (let i = 0; i < 40; i++) { const x = front * hash(s, i, 120) ** 0.7; const y = (hash(s, i, 121) - 0.5) * x * g.tan * 1.6; put(ctx, glowS(i % 3 ? '255,120,30' : '255,210,120'), x, y, (0.4 + 0.6 * hash(s, i, 122)) * M * (0.5 + x / L), (0.45 + 0.2 * Math.sin(u * 13 + i)) * fa * A); }
      const pa = sm(0.6, 1.3, u) * (1 - 0.75 * sm(3, 12, u));
      if (pa > 0) for (let i = 0; i < 8; i++) { const a = L * (0.3 + 0.65 * hash(s, i, 123)); put(ctx, glowS('255,90,30'), a, (hash(s, i, 124) - 0.5) * a * 0.8 * g.tan * 2, 0.5 * M, 0.8 * pa * A); }
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    const ga = sm(1.0, 1.6, u) * (1 - sm(3, 9, u)); // grey smoke drifting off once the fire is out
    if (ga > 0.003) for (let i = 0; i < 7; i++) { const a = L * (0.45 + 0.55 * hash(s, i, 71)); puffUp(ctx, a, (hash(s, i, 72) - 0.5) * a * 0.7 * g.tan * 2, u * 0.75 * M, u * 0.3 * M, -u * 0.25 * M, (0.6 + 0.5 * hash(s, i, 73) + u * 0.2) * M, '70,66,64', ga * 0.45 * A, i); } // (point 14: toward the table's eye)
    const pl = 1 - sm(2.4, 3.4, u); // the pilot light, until it is put away
    if (pl > 0) { ctx.globalCompositeOperation = 'lighter'; put(ctx, glowS('90,150,255'), -0.1 * M, 0, 0.45 * M, 0.8 * pl * A); put(ctx, glowS('220,235,255'), -0.1 * M, 0, 0.15 * M, 0.9 * pl * A); }
  }

  function burnground(ctx, g, u, s, A, P, gl) {
    const M = g.M; const on = sm(0.2, 1.0, u);
    if (!gl) {
      ctx.save(); shapePath(ctx, g); ctx.clip(); const [bx, by, bw, bh] = box(g);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.6 * on * A; ctx.fillStyle = '#100b08'; ctx.fillRect(bx, by, bw, bh);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 22; i++) { const [x, y] = insidePt(g, s, i, 125); put(ctx, glowS(i % 3 ? '255,110,30' : '255,200,110'), x, y, (0.45 + 0.4 * hash(s, i, 126)) * M, (0.35 + 0.25 * Math.sin(u * (5 + hash(s, i, 127) * 4) + i)) * on * A); }
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const e of P.emb) { const x = e.x + Math.sin(u * e.sp + e.ph) * 0.35 * M; const y = e.y + Math.cos(u * e.sp * 1.3 + e.ph) * 0.35 * M; if (edge(g, x, y) < 0) continue; put(ctx, glowS('255,140,40'), x, y, 0.16 * M, 0.7 * on * A); put(ctx, discS('255,220,150'), x, y, 0.8 * g.q, 0.95 * on * A); }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < P.smoke.length; i++) { const p = P.smoke[i]; const life = (u * 0.11 + p.ph) % 1; puffUp(ctx, p.x, p.y, life * 4.5 * M, life * 1.8 * M, -life * 0.6 * M, (p.r + life * 0.5) * M, '90,86,84', 0.18 * Math.sin(Math.PI * life) * on * A, i); } // (point 14: toward the table's eye, tall)
  }

  function incendiary(ctx, g, u, s, A, P, gl) {
    const M = g.M; const q = g.q; const R0 = g.kind === 'circle' ? g.L : g.W; const cx = g.mx;
    const out = 1 - Math.exp(-u * 8); const on = sm(0, 0.15, u);
    if (!gl) {
      ctx.save(); shapePath(ctx, g); ctx.clip();
      ctx.globalCompositeOperation = 'source-over'; put(ctx, blob(0.06, 0.04, 0.03, 0.5), cx, 0, R0 * 0.95 * out, 0.7 * A);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) { const an = hash(s, i, 128) * TAU; const d = R0 * 0.8 * Math.sqrt(hash(s, i, 129)) * out; put(ctx, glowS(i % 3 ? '255,110,30' : '255,200,110'), cx + Math.cos(an) * d, Math.sin(an) * d, (0.35 + 0.35 * hash(s, i, 130)) * M, (0.35 + 0.25 * Math.sin(u * 7 + i)) * on * A); }
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const d of P.drops) { const x = cx + d.c * d.d * out; const y = d.sn * d.d * out; put(ctx, glowS('255,120,30'), x, y, d.r * 2.5, (0.4 + 0.25 * Math.sin(u * 7 + d.i)) * on * A); put(ctx, glowS('255,235,190'), x, y, d.r * 0.8, 0.8 * on * A); }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 6; i++) { const f = (i / 6 + u * 0.07) % 1; const a = 0.3 * (1 - f * 0.6) * sm(0, 0.12, f) * sm(1, 0.75, f) * sm(0.2, 1, u); puffUp(ctx, cx + 0.6 * M, 0, (0.4 + f * 6) * M, f * 2.6 * M, -(0.4 + f * 1.6) * M, (0.5 + f) * M, '230,230,226', a * A, i); } // (point 14: a column toward the table's eye, tall)
    // the core sputters: sparks fly out in arcs, some to the edge (a new spray ten times a second)
    const fr = Math.floor(u * 10) % 1000; const ss = s + fr * 7; ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 34; i++) {
      const an = hash(ss, i, 1) * TAU; const r1 = (0.5 + hash(ss, i, 2) ** 1.3 * Math.max(0, R0 / M - 0.6)) * M * out; const r0 = r1 * (0.55 + hash(ss, i, 3) * 0.25); const b = an + (hash(ss, i, 4) - 0.5) * 0.3;
      const x1 = cx + Math.cos(b) * r1; const y1 = Math.sin(b) * r1;
      streak(ctx, cx + Math.cos(an) * r0, Math.sin(an) * r0, x1, y1, 1.4 * q, '255,246,225', on * A); put(ctx, glowS('255,255,255'), x1, y1, 2.6 * q, 0.9 * on * A);
    }
    put(ctx, glowS('200,175,255'), cx, 0, 2.4 * M, 0.3 * on * A); put(ctx, glowS('255,245,230'), cx, 0, 1.2 * M, 0.95 * on * A); put(ctx, glowS('255,255,255'), cx, 0, 0.4 * M, on * A); put(ctx, glowS('255,255,255'), cx, 0, 0.4 * M, on * A);
    const turn = (u * 3) % TAU; for (let i = 0; i < 6; i++) { const an = (i * TAU) / 6 + turn; streak(ctx, cx, 0, cx + Math.cos(an) * 0.9 * M, Math.sin(an) * 0.9 * M, 2 * q, '255,255,255', 0.8 * on * A); }
  }

  function charge(ctx, g, u, s, A, P, gl) {
    const M = g.M; const q = g.q; const hs = g.kind === 'circle' ? g.L : g.L / 2; const cx = g.mx;
    if (!gl) {
      ctx.save(); shapePath(ctx, g); ctx.clip(); ctx.globalCompositeOperation = 'source-over';
      put(ctx, blob(0.035, 0.027, 0.024, 0.35), cx, 0, hs * 0.9, 0.9 * sm(0.06, 0.14, u) * A);
      const da = sm(0.12, 0.8, u) * (1 - 0.5 * sm(3, 10, u)); for (let i = 0; i < 9; i++) { const [x, y] = insidePt(g, s, i, 131); puffAt(ctx, x, y, hs * 0.5, '128,116,98', 0.35 * da * A, i); }
      const fb = sm(0, 0.05, u) * (1 - sm(0.2, 0.8, u)); if (fb > 0.01) { ctx.globalCompositeOperation = 'lighter'; const rf = hs * (0.45 + 0.6 * sm(0, 0.3, u)); put(ctx, glowS('255,140,40'), cx, 0, rf * 1.3, fb * A); put(ctx, glowS('255,230,170'), cx, 0, rf * 0.8, fb * A); }
      const fl = 1 - sm(0, 0.14, u); if (fl > 0.01) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55 * fl * A; ctx.fillStyle = '#fff5e1'; const [bx, by, bw, bh] = box(g); ctx.fillRect(bx, by, bw, bh); }
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    if (u > 0.35) { ctx.globalAlpha = 0.75 * sm(0.35, 0.7, u) * A; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.4 * q; ctx.lineJoin = 'round'; ctx.beginPath(); for (const c of P.cracks) { ctx.moveTo(cx, 0); for (let j = 0; j < c.length; j += 2) ctx.lineTo(c[j], c[j + 1]); } ctx.stroke(); }
    const f = 1 - Math.exp(-u * 6);
    for (const d of P.deb) {
      const dist = d.D * f; const x = cx + d.c * dist; const y = d.sn * dist;
      if (u < 0.5 && u > 0.02) streak(ctx, cx + d.c * dist * 0.6, d.sn * dist * 0.6, x, y, d.r * 1.2, '140,130,115', 0.45 * (1 - u / 0.5) * A);
      if (u < 0.02) continue;
      const rot = d.rot + u * 3 * (1 - f); const c = Math.cos(rot); const sn = Math.sin(rot);
      ctx.globalAlpha = A;
      for (let pass = 0; pass < 2; pass++) {
        at(ctx, x + (pass ? 0 : q), y + (pass ? 0 : 1.5 * q), c, sn); ctx.beginPath(); for (let j = 0; j < d.pts.length; j += 2) { if (j) ctx.lineTo(d.pts[j], d.pts[j + 1]); else ctx.moveTo(d.pts[j], d.pts[j + 1]); } ctx.closePath();
        if (pass) { ctx.fillStyle = d.col; ctx.fill(); ctx.strokeStyle = 'rgba(220,215,200,0.4)'; ctx.lineWidth = 0.8 * q; ctx.stroke(); } else { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill(); }
      }
      home(ctx);
    }
    if (u > 0.3) { const ea = 0.8 - 0.5 * sm(3, 10, u); ctx.globalCompositeOperation = 'lighter'; for (const e of P.emb) put(ctx, glowS('255,120,40'), cx + e.x, e.y, 0.15 * M, ea * (0.5 + 0.5 * Math.sin(u * 5 + e.i)) * A); }
    if (u < 0.5) { ctx.globalCompositeOperation = 'lighter'; const k = 1 - Math.exp(-u * 8); for (const p of P.sp) { const D = p.D * k; streak(ctx, cx + p.c * D * 0.7, p.sn * D * 0.7, cx + p.c * D, p.sn * D, 1.2 * q, '255,225,160', (1 - u / 0.5) * A); } }
    if (u < 0.45) { // the shock ring, inside the area
      const rr = hs * 1.42 * (1 - (1 - Math.min(1, u / 0.35)) ** 3); const ra = 1 - sm(0.22, 0.45, u);
      ctx.save(); shapePath(ctx, g); ctx.clip(); ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.25 * ra * A; ctx.lineWidth = 0.5 * M; ctx.strokeStyle = 'rgb(255,235,200)'; ctx.beginPath(); ctx.arc(cx, 0, Math.max(0.001, rr), 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.9 * ra * A; ctx.lineWidth = 2 * q; ctx.strokeStyle = 'rgb(255,250,235)'; ctx.stroke(); ctx.restore();
    }
    const fl = 1 - sm(0, 0.14, u); // the flash (lights the ground round it for a moment)
    if (fl > 0.01) { ctx.globalCompositeOperation = 'lighter'; put(ctx, glowS('255,220,170'), cx, 0, hs * 2.4, 0.6 * fl * A); put(ctx, glowS('255,255,255'), cx, 0, hs * 0.6, fl * A); }
  }

  function gasLook(ctx, g, u, s, A, P, gl, poison) {
    const M = g.M; const cx = g.mx;
    if (!gl) { // (no shader: rings of soft puffs, as the smoke grenade)
      const R0 = g.kind === 'circle' ? g.L : g.W; const rc = R0 * (1 - Math.exp(-u / (poison ? 1.6 : 0.85))); const col = poison ? '120,150,40' : '228,222,170';
      ctx.save(); shapePath(ctx, g); ctx.clip(); ctx.globalCompositeOperation = 'source-over';
      const rings = clamp(Math.round((R0 / M) * 0.6), 3, 12); const wide = Math.max(1, R0 / M / 20); // (Glinn 25 Dec 2026: no more puffs than at 20 m; a larger area has larger ones, as the smoke)
      for (let j = 0; j < rings; j++) { const f = (j + 0.5) / rings; const n = Math.max(5, Math.round(TAU * f * rings * 1.1)); const turn = ((poison ? 0.05 : 0.12) * u) / (1 + 0.2 * j); for (let i = 0; i < n; i++) { const a = (i / n) * TAU + turn + hash(s, j, i) * 0.6; const r = f * rc; puffAt(ctx, cx + Math.cos(a) * r, Math.sin(a) * r * (g.kind === 'circle' ? 1 : g.W / Math.max(g.W, g.L / 2)), (0.7 + 0.5 * hash(s, i, j + 3)) * M * wide * 1.3, col, (poison ? 0.45 : 0.5) * A, i * 7 + j); } }
      ctx.restore();
    }
    if (u < 0.5) { const p = Math.min(1, u / 0.35); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = (1 - p) * 0.6 * A; ctx.strokeStyle = 'rgb(220,224,230)'; ctx.lineWidth = 0.12 * M; ctx.beginPath(); ctx.arc(cx, 0, Math.max(0.01, 3.6 * M * (1 - (1 - p) ** 2)), 0, TAU); ctx.stroke(); } // (the pop as the can lands)
    // the can on the ground, hissing a jet that turns slowly
    const ja = ((poison ? 2.2 : 0.6) + u * (poison ? 0.1 : 0.15)) % TAU; const jc = Math.cos(ja); const js = Math.sin(ja); const sw = sm(0.1, 0.6, u);
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < (poison ? 4 : 5); i++) puffAt(ctx, cx + jc * (0.3 + i * 0.35) * M, js * (0.3 + i * 0.35) * M, ((poison ? 0.28 : 0.3) + i * (poison ? 0.16 : 0.18)) * M, poison ? '205,220,90' : '255,252,228', ((poison ? 0.45 : 0.5) - i * 0.08) * sw * A, i);
    at(ctx, cx, 0, -jc, -js); ctx.globalAlpha = A;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(-0.05 * M, -0.12 * M + g.q, 0.4 * M, 0.24 * M);
    ctx.fillStyle = poison ? '#4a4f3c' : '#5d6168'; ctx.fillRect(-0.06 * M, -0.13 * M, 0.4 * M, 0.26 * M);
    ctx.fillStyle = poison ? '#9ccf2a' : '#c9b23a'; ctx.fillRect(0.12 * M, -0.13 * M, 0.06 * M, 0.26 * M);
    home(ctx);
  }

  function acidspill(ctx, g, u, s, A, P, gl) {
    const M = g.M; const q = g.q; const hs = g.kind === 'circle' ? g.L : g.W; const cx = g.mx; const grow = sm(0, 1.2, u);
    if (!gl) {
      ctx.save(); shapePath(ctx, g); ctx.clip(); ctx.globalCompositeOperation = 'source-over';
      put(ctx, blob(0.66, 0.73, 0.55, 0.6), cx, 0, hs * 1.15, 0.3 * sm(0.6, 2, u) * A);
      put(ctx, blob(0.14, 0.5, 0.1, 0.62), cx, 0, hs * 0.92 * (0.2 + 0.8 * grow), 0.75 * A);
      ctx.globalCompositeOperation = 'lighter'; put(ctx, glowS('100,255,50'), cx, 0, hs * 0.9 * (0.2 + 0.8 * grow), 0.2 * A);
      ctx.restore();
    }
    const on = sm(0.4, 1.4, u); ctx.globalCompositeOperation = 'source-over'; ctx.lineWidth = q; ctx.strokeStyle = 'rgb(215,255,170)';
    for (const b of P.bub) { const life = (u * 0.8 + b.ph) % 1; const r = (0.04 + b.sz * 0.08) * M * (0.6 + life * 0.6); const a = (life < 0.85 ? 0.85 : (1 - life) / 0.15) * on * A; if (a <= 0.003) continue; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(cx + b.x, b.y, r, 0, TAU); ctx.stroke(); put(ctx, discS('255,255,255'), cx + b.x - r * 0.4, b.y - r * 0.4, 0.6 * q, a * 0.8); }
    for (let i = 0; i < P.fumes.length; i++) { const f = P.fumes[i]; const life = (u * 0.09 + f.ph) % 1; puffUp(ctx, cx + f.x, f.y, life * 4 * M, life * 1.4 * M, -life * 0.9 * M, f.r * M * (0.8 + life * 0.5), '205,245,170', 0.12 * Math.sin(Math.PI * life) * on * A, i); } // (point 14: toward the table's eye, tall)
  }

  function sonicblast(ctx, g, u, s, A, P, gl) {
    const M = g.M; const q = g.q; const R0 = g.reach; const V = R0 / 0.42; const gap = 0.1; const after = sm(1.5, 4, u); const dustA = 1 - 0.25 * after;
    if (!gl && u > 0.4) { // (no shader: the dust that collects at the edge, as puffs)
      ctx.save(); shapePath(ctx, g); ctx.clip(); ctx.globalCompositeOperation = 'source-over'; const da = sm(0.4, 1.4, u);
      const n = Math.round((TAU * R0) / M / 1.2); for (let i = 0; i < n; i++) { const an = (i / n) * TAU + hash(s, i, 132) * 0.2; const d = rayIn(g, Math.cos(an), Math.sin(an), 0) - 0.5 * M; puffAt(ctx, Math.cos(an) * d, Math.sin(an) * d, 0.7 * M, '165,150,135', 0.35 * da * A, i); }
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const d of P.dust) { // dust pushed out by each ring that passes it
      let dd = d.d0; let kick = 0;
      for (let i = 0; i < 4; i++) { const rr = (u - i * gap) * V; if (rr > d.d0) dd += 0.22 * M * (1 - (d.d0 / R0) * 0.5); const near = Math.abs(rr - d.d0); if (near < 0.5 * M) kick = Math.max(kick, 1 - near / (0.5 * M)); }
      dd = Math.min(dd, d.max); const x = d.c * dd; const y = d.sn * dd; const r = (0.9 + kick * 1.2) * q; const a = (0.35 + kick * 0.6) * dustA * A;
      put(ctx, discS('200,190,175'), x, y, r, a * (1 - kick)); if (kick > 0) put(ctx, discS('255,250,255'), x, y, r, a * kick);
      if (kick > 0.2) streak(ctx, x - d.c * 0.4 * M, y - d.sn * 0.4 * M, x, y, q, '230,220,255', kick * 0.6 * A);
    }
    ctx.globalAlpha = sm(0.2, 0.9, u) * 0.75 * A; ctx.fillStyle = 'rgb(200,225,255)'; ctx.beginPath();
    for (let i = 0; i < P.shards.length; i += 2) { const x = P.shards[i]; const y = P.shards[i + 1]; ctx.moveTo(x, y); ctx.lineTo(x + 2.5 * q, y + q); ctx.lineTo(x + 0.5 * q, y + 3 * q); ctx.closePath(); }
    ctx.fill();
    if (u < 0.6) { // the pressure rings: a bright front, a dark trough behind it, a little wobbly
      ctx.save(); shapePath(ctx, g); ctx.clip();
      const wob = (r, w, i) => { ctx.lineWidth = w; ctx.beginPath(); const wq = Math.min(1, r / (R0 * 0.5)); const ph = (u * 9) % TAU; for (let k = 0; k <= 96; k++) { const th = (k / 96) * TAU; const rad = Math.max(0.001, r + (Math.sin(th * 7 + i * 2 + ph) * 0.06 * M + Math.sin(th * 13 - i) * 0.04 * M) * wq); if (k) ctx.lineTo(Math.cos(th) * rad, Math.sin(th) * rad); else ctx.moveTo(Math.cos(th) * rad, Math.sin(th) * rad); } ctx.stroke(); };
      for (let i = 0; i < 4; i++) {
        const rr = (u - i * gap) * V; if (rr <= 0 || rr > R0 * 1.02) continue; const a = (1 - sm(0.55, 1.02, rr / R0)) * (1 - i * 0.18) * A;
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.45 * a; ctx.strokeStyle = 'rgb(0,0,8)'; wob(Math.max(0.001, rr - 0.45 * M), 0.5 * M, i);
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3 * a; ctx.strokeStyle = 'rgb(190,160,255)'; wob(rr, 0.5 * M, i);
        ctx.globalAlpha = 0.95 * a; ctx.strokeStyle = 'rgb(245,240,255)'; wob(rr, 1.8 * q, i);
        ctx.globalAlpha = 0.45 * a; ctx.strokeStyle = 'rgb(220,200,255)'; wob(rr + 0.2 * M, q, i);
      }
      ctx.restore();
    }
    const pa = 1 - sm(0, 0.18, u); ctx.globalCompositeOperation = 'lighter'; put(ctx, glowS('215,190,255'), 0, 0, 1.6 * M, 0.8 * pa * A);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = A; ctx.fillStyle = '#2a2d36'; ctx.beginPath(); ctx.arc(0, 0, 0.17 * M, 0, TAU); ctx.fill();
    ctx.globalAlpha = (0.95 - 0.45 * after) * A; ctx.strokeStyle = after > 0.5 ? 'rgb(150,120,200)' : 'rgb(205,170,255)'; ctx.lineWidth = 1.4 * q; ctx.stroke();
  }

  const LOOK = { autofire, suppress, shotgun, flamer, burnground, incendiary, charge, acidspill, sonicblast, teargas: (c, g, u, s, A, P, gl) => gasLook(c, g, u, s, A, P, gl, false), poisongas: (c, g, u, s, A, P, gl) => gasLook(c, g, u, s, A, P, gl, true) };
  const ENV = { tb: 0, level: 1, intro: 1, A: 1 }; const XS = [0, 0, 0, 0]; const GLO = { alpha: 1, cell: 1, seed: 0, quality: 1, x: XS };
  // one of the eleven (ctx in map units, as draw())
  function cpDraw(ctx, sp, tpl, u, s, A, now, opts) {
    const cell = opts.cell || (typeof SpellGL === 'object' && SpellGL.cellOf ? SpellGL.cellOf(sp, tpl) : (tpl.R || tpl.extent / 2) / 2);
    const g = frameOf(sp, tpl, cell); const P = planOf(sp, g, s);
    // the field first, by the spells' shader, in the map's own frame: XS: length and half width in metres, the cone's
    // half width a metre along, which gas
    let gl = false;
    if (FIELD[sp.skin] && !opts.flat && typeof SpellGL === 'object' && typeof FXDATA === 'object') {
      ENV.tb = u; XS[0] = g.L / g.M; XS[1] = g.W / g.M; XS[2] = g.tan; XS[3] = sp.skin === 'poisongas' ? 1 : 0;
      GLO.alpha = A; GLO.cell = cell; GLO.seed = s; GLO.quality = opts.quality || 1;
      gl = SpellGL.draw(ctx, sp, tpl, FXDATA.SKINS[sp.skin] || FXDATA.SKINS.arcane, ENV, now, GLO);
    }
    ctx.save();
    try {
      ctx.translate(g.ox, g.oy); ctx.rotate(g.ang);
      const m = ctx.getTransform(); BM.a = m.a; BM.b = m.b; BM.c = m.c; BM.d = m.d; BM.e = m.e; BM.f = m.f;
      FR.x = g.ox; FR.y = g.oy; FR.c = Math.cos(g.ang); FR.s = Math.sin(g.ang); // (point 14: what rises, in this frame)
      LOOK[sp.skin](ctx, g, u, s, A, P, gl);
    } finally { ctx.restore(); FR.x = 0; FR.y = 0; FR.c = 1; FR.s = 0; }
    stats.cp++; if (gl) stats.cpGL++;
    return true;
  }
  // how far a burst is over (0 while it plays, 1 once done): its outline turns dashed and faint (fx.js)
  const spent = (sp, now) => (SPENT[sp.skin] ? sm(SPENT[sp.skin], SPENT[sp.skin] + 0.6, (now - sp.t0) / 1000) : 0);

  // draw one area in one of these looks (ctx in map units). Returns false for other looks.
  function draw(ctx, sp, tpl, env, now, opts = {}) {
    if (!SKINS.has(sp.skin) && !CP.has(sp.skin)) return false;
    const O = { x: tpl.cx ?? tpl.origin.x, y: tpl.cy ?? tpl.origin.y }; const R = Math.max(0.01, tpl.R || tpl.extent / 2); // (the middle and the radius; another shape: its box)
    const k = opts.cell || R / 4; const u = Math.max(0, (now - sp.t0) / 1000);
    const s = seedOf(sp.id); const A = (opts.alpha ?? 1) * (sp.expires ? clamp((sp.expires - now) / 1200, 0, 1) : 1);
    const lw = opts.px || 0.02;
    ctx.save();
    try {
      if (sp.skin === 'frag') frag(ctx, O, R, k, u, s, A, lw);
      else if (sp.skin === 'flashbang') flashbang(ctx, O, R, k, u, s, A, !!opts.gm);
      else if (sp.skin === 'smoke') smoke(ctx, O, R, k, u, s, A, opts.dark);
      else if (sp.skin === 'emp') { emp(ctx, O, R, k, u, s, A, lw); stats.emp++; }
      else cpDraw(ctx, sp, tpl, u, s, opts.alpha ?? 1, now, opts); // (7 Dec 2026: the other eleven; fx.js has faded them out already)
      ctx.save();
      if ((SKINS.has(sp.skin) || sp.skin === 'incendiary') && impact(ctx, O, R, k, u, A, lw)) stats.impact++; // (on top: the first quarter second of every grenade; 7 Dec 2026: and of the incendiary one)
      ctx.restore();
    } finally { ctx.restore(); }
    stats.drawn++;
    return true;
  }
  return { draw, has: (skin) => SKINS.has(skin) || CP.has(skin), CP, spent, PEAK, shake, SHAKE, empK, stats, whiteAt: (u) => whiteAt(u) * FLASH_MAX, FLASH_MAX, impactAt, IMPACT_T, IMPACT_R, _hash: hash };
})();
if (typeof module === 'object') module.exports = Grenades;
