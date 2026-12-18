// Cyberpunk RED: the security pieces, traps and cover on the map (8 Dec 2026; their data: security-data.js). A piece is a
// mark of kind 'sec'. scene-view.js draws it in two layers:
//   bodies (under the tokens, darkened by the night like the map): the picture, turned to the piece's direction; cracks
//     on cover below half its HP, rubble at 0; a broken device grey; on the GM screen a small HP bar, and a hidden piece
//     faint (its dashed outline is the mark's own, styles.css)
//   glow (over the light, 'screen'): a camera's or turret's cone, cut by the walls like a light (red; a runner's when
//     hacked: cyan), the laser grid's beams, the small lamps, and a turret's shot (fireAt) for under a second
// A piece's direction a: degrees, 0 to the right, 90 down (the picture's front faces down at 90). A beam (laser grid,
// tripwire) runs from (x, y) in direction a, len squares long; its other post stands at the far end.
'use strict';
(function (root) {
  const D = typeof SECURITY_DATA !== 'undefined' ? SECURITY_DATA : require('./security-data'); // (a const of a page script is no window property)
  const RED = [255, 46, 58]; const CYAN = [79, 214, 255];
  const rad = (deg) => (deg * Math.PI) / 180;
  const pics = new Map(); // file -> Image
  const waiting = new Set(); // callbacks for a picture that came in
  function pic(file, cb) {
    let im = pics.get(file);
    if (!im) {
      im = new Image(); im.decoding = 'async';
      im.onload = () => { for (const f of [...waiting]) { try { f(); } catch {} } waiting.clear(); };
      im.src = `security/${file}.webp`;
      pics.set(file, im);
    }
    if (!(im.complete && im.naturalWidth) && cb) waiting.add(cb);
    return im.complete && im.naturalWidth ? im : null;
  }
  const hash = (s, i = 0) => { let h = 2166136261 ^ i; for (let j = 0; j < s.length; j++) { h ^= s.charCodeAt(j); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10007) / 10007; };
  const lit = (m) => m.st === 'on' || m.st === 'hacked' || m.st === 'armed' || (!m.st && true);
  const colOf = (m) => (m.st === 'hacked' ? CYAN : RED);
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  // where a beam's two posts stand (map units)
  function ends(m, k) {
    const d = D.of(m.sec); const L = (m.len ?? (d && d.beam ? d.beam.len : 2)) * k; const a = rad(m.a ?? 0);
    return [{ x: m.x, y: m.y }, { x: m.x + Math.cos(a) * L, y: m.y + Math.sin(a) * L }];
  }
  // (8 Dec 2026, Glinn: "Rules + Grid = Scale") a piece's long side in squares: its real size by the metres of one
  // square (mps: Geom.metresPerCell of the map), times its own Bigger / Smaller (sz)
  const len = (d, m, mps) => D.sq(d, mps) * (m.sz || 1);
  // the box to pick it by (map units): its middle, width and height, turned by rot (degrees)
  function box(m, k, mps) {
    const d = D.of(m.sec); if (!d) return { cx: m.x, cy: m.y, w: 0.5 * k, h: 0.5 * k, rot: 0 };
    if (d.beam) { const [p, q] = ends(m, k); const s0 = D.sq(d, mps); return { cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, w: Math.hypot(q.x - p.x, q.y - p.y) + s0 * k, h: Math.max(0.3 * k, s0 * k), rot: m.a ?? 0 }; }
    const im = pic(d.file); const s = len(d, m, mps) * k;
    const r = im ? im.naturalWidth / im.naturalHeight : 1;
    const w = r >= 1 ? s : s * r; const h = r >= 1 ? s / r : s;
    return { cx: m.x, cy: m.y, w: Math.max(w, 0.3 * k), h: Math.max(h, 0.3 * k), rot: (m.a ?? 90) - 90 };
  }
  // (8 Dec 2026, Glinn: "The Tactical assets have no shadow") a soft shadow from the picture's outline, the light from
  // the top left of the map: the same for every piece, the cars of Traffic and the people of Crowd (crowd.js LIGHT).
  // The blurred outline is made once a picture, small; drawing it is one more picture.
  const SHADE = [0.6, 0.8]; // the way a shadow falls on the map (right and down)
  const shades = new Map();
  function shade(im, key) {
    let s = shades.get(key); if (s) return s;
    const f = Math.min(1, 160 / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.max(1, Math.round(im.naturalWidth * f)); const h = Math.max(1, Math.round(im.naturalHeight * f)); const pad = Math.ceil(Math.max(w, h) * 0.12);
    const c = document.createElement('canvas'); c.width = w + 2 * pad; c.height = h + 2 * pad;
    const g = c.getContext('2d'); g.filter = `blur(${(pad / 2.5).toFixed(1)}px)`; g.drawImage(im, pad, pad, w, h);
    g.filter = 'none'; g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    s = { c, px: pad / w, py: pad / h }; shades.set(key, s); if (shades.size > 120) shades.delete(shades.keys().next().value);
    return s;
  }
  // a picture's shadow: its box w × h (map units) at x, y turned rot (radians), off by d (map units), alpha a
  function drawShade(g, im, key, x, y, rot, w, h, d, a) {
    if (!im || a <= 0.005) return; const s = shade(im, key);
    g.save(); g.globalAlpha *= a; g.translate(x + SHADE[0] * d, y + SHADE[1] * d); g.rotate(rot);
    g.drawImage(s.c, -w / 2 - s.px * w, -h / 2 - s.py * h, w * (1 + 2 * s.px), h * (1 + 2 * s.py));
    g.restore();
  }
  // the picture, its long side size squares, turned so its front faces a (sh: only its shadow)
  function drawPic(g, m, d, k, x, y, rotDeg, sz, cb, sh) {
    const im = pic(d.file, cb); if (!im) return;
    const s = sz * k; const r = im.naturalWidth / im.naturalHeight;
    const w = r >= 1 ? s : s * r; const h = r >= 1 ? s / r : s;
    if (sh) { drawShade(g, im, d.file, x, y, rad(rotDeg), w, h, Math.min(0.35 * k, Math.max(0.04 * k, 0.1 * s)), 0.6); return; }
    g.save(); g.translate(x, y); g.rotate(rad(rotDeg));
    g.drawImage(im, -w / 2, -h / 2, w, h);
    g.restore();
  }
  function cracks(g, m, k, w, f, px) { // (below half: a few dark cracks, more the lower it goes)
    const n = f < 0.25 ? 5 : 3;
    g.save(); g.translate(m.x, m.y); g.rotate(rad((m.a ?? 90) - 90));
    g.strokeStyle = 'rgba(12, 12, 14, 0.85)'; g.lineWidth = Math.max(0.6 * px, 0.025 * k); g.lineJoin = 'round';
    for (let i = 0; i < n; i++) {
      let x = (hash(m.id, i) - 0.5) * w * 0.8; let y = (hash(m.id, i + 9) - 0.5) * w * 0.35;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 4; j++) { x += (hash(m.id, i * 7 + j) - 0.5) * 0.25 * k; y += (hash(m.id, i * 5 + j + 3) - 0.3) * 0.22 * k; g.lineTo(x, y); }
      g.stroke();
    }
    g.restore();
  }
  function rubble(g, m, k, w) {
    g.save(); g.translate(m.x, m.y); g.rotate(rad((m.a ?? 90) - 90));
    for (let i = 0; i < 16; i++) {
      const x = (hash(m.id, i) - 0.5) * w; const y = (hash(m.id, i + 40) - 0.5) * w * 0.45; const r = (0.03 + 0.06 * hash(m.id, i + 80)) * k;
      const v = 60 + Math.round(50 * hash(m.id, i + 120));
      g.fillStyle = `rgb(${v},${v},${v + 4})`; g.beginPath(); g.ellipse(x, y, r * 1.3, r, hash(m.id, i + 7) * 3, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // bodies: o = { k, gm, cb, mps } (cb: draw again once a picture has come in; mps: metres in one square)
  function drawBodies(g, marks, o) {
    const k = o.k; const px = o.px || 0.02; const mps = o.mps; let n = 0; // (px: one screen pixel in map units, the thinnest a line gets)
    for (const m of marks) { // the shadows first, all of them on the ground under every piece
      const d = D.of(m.sec); if (!d || (m.hidden && !o.gm)) continue;
      if (d.group === 'cover' && m.hpMax && (m.hp ?? m.hpMax) <= 0) continue; // (rubble: none)
      g.save(); if (m.hidden) g.globalAlpha = 0.55;
      if (d.beam) {
        const [p, q] = ends(m, k);
        if (d.beam.kind === 'wire') { const s0 = len(d, m, mps) * k * 0.23; const ar = rad(m.a ?? 0); drawPic(g, m, d, k, p.x + Math.cos(ar) * s0, p.y + Math.sin(ar) * s0, (m.a ?? 0), len(d, m, mps), o.cb, true); }
        else { drawPic(g, m, d, k, p.x, p.y, (m.a ?? 0), len(d, m, mps), o.cb, true); drawPic(g, m, d, k, q.x, q.y, (m.a ?? 0) + 180, len(d, m, mps), o.cb, true); }
      } else drawPic(g, m, d, k, m.x, m.y, (m.a ?? 90) - 90, len(d, m, mps), o.cb, true);
      g.restore();
    }
    for (const m of marks) {
      const d = D.of(m.sec); if (!d) continue;
      if (m.hidden && !o.gm) continue;
      n++;
      g.save();
      if (m.hidden) g.globalAlpha = 0.55;
      const frac = m.hpMax ? Math.max(0, Math.min(1, (m.hp ?? m.hpMax) / m.hpMax)) : 1;
      const gone = d.group === 'cover' && m.hpMax && (m.hp ?? m.hpMax) <= 0;
      if (d.beam) {
        const [p, q] = ends(m, k);
        if (d.beam.kind === 'wire') { // (the stake with its trigger box at the start, a thin wire to a small stake at the far end)
          g.strokeStyle = 'rgba(225, 230, 240, 0.75)'; g.lineWidth = Math.max(0.5 * px, 0.012 * k);
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
          g.fillStyle = '#3d4049'; g.beginPath(); g.arc(q.x, q.y, 0.05 * k, 0, Math.PI * 2); g.fill();
          const s0 = len(d, m, mps) * k * 0.23; const ar = rad(m.a ?? 0); // (the picture's stake sits a quarter of its width in from its left: on the start)
          drawPic(g, m, d, k, p.x + Math.cos(ar) * s0, p.y + Math.sin(ar) * s0, (m.a ?? 0), len(d, m, mps), o.cb);
        } else {
          if (m.st === 'broken') g.filter = 'grayscale(1) brightness(0.6)';
          drawPic(g, m, d, k, p.x, p.y, (m.a ?? 0), len(d, m, mps), o.cb);
          drawPic(g, m, d, k, q.x, q.y, (m.a ?? 0) + 180, len(d, m, mps), o.cb);
        }
      } else if (gone) {
        g.globalAlpha *= 0.35; drawPic(g, m, d, k, m.x, m.y, (m.a ?? 90) - 90, len(d, m, mps), o.cb); g.globalAlpha = m.hidden ? 0.55 : 1;
        rubble(g, m, k, len(d, m, mps) * k);
      } else {
        if (m.st === 'broken') g.filter = 'grayscale(1) brightness(0.6)';
        drawPic(g, m, d, k, m.x, m.y, (m.a ?? 90) - 90, len(d, m, mps), o.cb);
        g.filter = 'none';
        if (d.group === 'cover' && frac < 0.5) cracks(g, m, k, len(d, m, mps) * k, frac, px);
      }
      g.filter = 'none';
      if (o.gm && m.hpMax) { // (the GM's HP bar under it)
        const b = box(m, k, mps); const w = Math.min(1.2 * k, Math.max(0.5 * k, b.w * 0.8)); const y = b.cy + Math.max(b.w, b.h) * 0.5 * (d.beam ? 0.4 : 1) + 0.06 * k; const hh = 0.07 * k;
        g.globalAlpha = 0.9; g.fillStyle = 'rgba(0,0,0,0.7)'; g.fillRect(b.cx - w / 2, y, w, hh);
        g.fillStyle = frac > 0.5 ? '#e2614f' : '#ff2e3a'; g.fillRect(b.cx - w / 2 + 0.01 * k, y + 0.01 * k, (w - 0.02 * k) * frac, hh - 0.02 * k);
      }
      g.restore();
    }
    return n;
  }
  // (8 Dec 2026, Glinn: "Rain effect is on top of a placed car") where each piece's picture lies as drawBodies draws it,
  // for the wet floor's mirror to be cut round it (scene-view.js wetUnderTokens): { im, x, y, rot (radians), w, h } in
  // map units; a hidden piece only on the GM screen (o.gm), a beam's posts each, rubble by its picture's outline. o = { k, gm, mps }
  function places(marks, o) {
    const k = o.k; const mps = o.mps; const out = [];
    const at = (d, m, x, y, rotDeg) => {
      const im = pic(d.file); if (!im) return; // (not in yet: drawBodies asked to be drawn again when it is)
      const s = len(d, m, mps) * k; const r = im.naturalWidth / im.naturalHeight;
      out.push({ im, x, y, rot: rad(rotDeg), w: r >= 1 ? s : s * r, h: r >= 1 ? s / r : s });
    };
    for (const m of marks) {
      const d = D.of(m.sec); if (!d || (m.hidden && !o.gm)) continue;
      if (d.beam) {
        const [p, q] = ends(m, k);
        if (d.beam.kind === 'wire') { const s0 = len(d, m, mps) * k * 0.23; const ar = rad(m.a ?? 0); at(d, m, p.x + Math.cos(ar) * s0, p.y + Math.sin(ar) * s0, m.a ?? 0); }
        else { at(d, m, p.x, p.y, m.a ?? 0); at(d, m, q.x, q.y, (m.a ?? 0) + 180); }
      } else at(d, m, m.x, m.y, (m.a ?? 90) - 90);
    }
    return out;
  }
  // (8 Dec 2026, Glinn: small devices and traps "get a blinking light") a lamp flashes for ON seconds once every P
  // seconds (a trap a little faster), each piece at its own moment, at a steady rate. 1: the flash, 0: dim.
  const BLINK = { security: 1.6, trap: 1.1 }; const ON = 0.2;
  const phase = (m, P, t) => { const f = (t / P + hash(String(m.id || ''), 3)) % 1; return f < 0 ? f + 1 : f; };
  function blink(m, d, t) { const P = BLINK[d.group]; return P && Number.isFinite(t) && phase(m, P, t) < ON / P ? 1 : 0; }
  // the lamps that flash (lit, shown) and when the next of them turns on or off: seconds from t (Infinity: none)
  function nextBlink(marks, t, gm) {
    let best = Infinity;
    for (const m of marks) {
      const d = m.kind === 'sec' && D.of(m.sec); const P = d && BLINK[d.group];
      if (!P || (m.hidden && !gm) || m.st === 'off' || m.st === 'broken' || m.st === 'disarmed') continue;
      const f = phase(m, P, t) * P; const w = f < ON ? ON - f : P - f;
      if (w < best) best = w;
    }
    return best;
  }
  // the cone's wall-cut shape: the visibility polygon (Vision), kept while nothing it depends on changes
  const polys = new Map();
  function seen(segs, wsig, x, y, R) {
    const key = `${wsig}|${Math.round(x * 100)}|${Math.round(y * 100)}|${Math.round(R * 10)}`;
    let p = polys.get(key);
    if (!p) { const V = typeof Vision !== 'undefined' ? Vision : root.Vision; p = V ? V.visibility(segs, x, y, R) : null; if (polys.size > 300) polys.clear(); polys.set(key, p); }
    return p;
  }
  function clipTo(g, poly) { if (!poly || poly.length < 6) return; g.beginPath(); g.moveTo(poly[0], poly[1]); for (let i = 2; i < poly.length; i += 2) g.lineTo(poly[i], poly[i + 1]); g.closePath(); g.clip(); }
  const seedOf = (id) => { let s = 0; for (let i = 0; i < String(id).length; i++) s = (s * 31 + String(id).charCodeAt(i)) % 100003; return s; }; // (a piece's own stagger under an EMP, as fx.js seeds)
  // glow: o = { k, gm, t (seconds), now (ms), segs, wsig, emps (the EMPs on the map, scene-view empAreas), empNow }
  function drawGlow(g, marks, o) {
    const k = o.k; const px = o.px || 0.02; let cones = 0; let beams = 0; let shots = 0; let cut = 0;
    const G = o.emps && o.emps.length ? (typeof Grenades !== 'undefined' ? Grenades : root.Grenades) : null;
    for (const m of marks) {
      const d = D.of(m.sec); if (!d) continue;
      if (m.hidden && !o.gm) continue;
      if (m.st === 'off' || m.st === 'broken' || m.st === 'disarmed') continue;
      // (audit YJ5) an EMP that reaches a camera, a turret or a laser grid puts its glow out for about two seconds, as it
      // does the lights; it flickers back with them (only the look: the piece's state stays the GM's)
      const ek = G ? G.empK(o.emps, m.x, m.y, o.empNow || o.now, seedOf(m.id)) : 1; if (ek < 1) cut++;
      const c = colOf(m); const fade = (m.hidden ? 0.5 : 1) * Math.min(1.3, ek);
      g.save();
      if (d.cone) {
        const R = d.cone.range * k; const a = rad(m.a ?? 90); const sp = rad(d.cone.spread);
        const poly = o.segs ? seen(o.segs, o.wsig, m.x, m.y, R) : null;
        if (poly) { g.save(); clipTo(g, poly); }
        const gr = g.createRadialGradient(m.x, m.y, 0.1 * k, m.x, m.y, R);
        const A = (d.group === 'trap' ? 0.12 : 0.2) * fade;
        gr.addColorStop(0, rgba(c, A)); gr.addColorStop(0.6, rgba(c, A * 0.45)); gr.addColorStop(1, rgba(c, 0));
        g.fillStyle = gr; g.beginPath();
        if (d.cone.spread >= 360) g.arc(m.x, m.y, R, 0, Math.PI * 2);
        else { g.moveTo(m.x, m.y); g.arc(m.x, m.y, R, a - sp / 2, a + sp / 2); g.closePath(); }
        g.fill();
        if (d.cone.spread < 360) { // (its edges, dashed)
          g.strokeStyle = rgba(c, 0.45 * fade); g.lineWidth = Math.max(0.5 * px, 0.02 * k); g.setLineDash([0.12 * k, 0.14 * k]);
          g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(m.x + Math.cos(a - sp / 2) * R, m.y + Math.sin(a - sp / 2) * R); g.moveTo(m.x, m.y); g.lineTo(m.x + Math.cos(a + sp / 2) * R, m.y + Math.sin(a + sp / 2) * R); g.stroke();
          g.setLineDash([]);
        }
        if (poly) g.restore();
        cones++;
      }
      if (d.beam && d.beam.kind === 'laser') {
        const [p, q] = ends(m, k); const L = Math.hypot(q.x - p.x, q.y - p.y) || 1; const nx = -(q.y - p.y) / L; const ny = (q.x - p.x) / L;
        const n = d.beam.n; const gap = 0.07 * k;
        g.lineCap = 'round';
        for (let i = 0; i < n; i++) {
          const off = (i - (n - 1) / 2) * gap; const sh = 0.92; // (audit YJ30: steady; a shimmer that ran only while something else moved froze in between)
          for (const [w, a] of [[0.09, 0.18], [0.035, 0.5], [0.012, 0.95]]) {
            g.strokeStyle = rgba(c, a * sh * fade); g.lineWidth = Math.max(0.4 * px, w * k);
            g.beginPath(); g.moveTo(p.x + nx * off, p.y + ny * off); g.lineTo(q.x + nx * off, q.y + ny * off); g.stroke();
          }
        }
        beams++;
      }
      // the small lamp (cover has none): a dim glow that flashes now and then (blink), so a small piece is found at once
      const lampAt = d.group === 'cover' ? [] : d.beam ? ends(m, k) : [{ x: m.x, y: m.y }];
      const on = blink(m, d, o.t);
      for (const p of lampAt) {
        const r = (on ? 0.22 : 0.09) * k; const a0 = (on ? 1 : 0.4) * fade; const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        gr.addColorStop(0, rgba([255, 255, 255], 0.95 * a0)); gr.addColorStop(on ? 0.14 : 0.3, rgba(c, 0.85 * a0)); gr.addColorStop(on ? 0.4 : 1, rgba(c, on ? 0.28 * a0 : 0)); if (on) gr.addColorStop(1, rgba(c, 0));
        g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
      }
      // a shot (Fire on its sheet): a flash at the muzzle and a few tracers down its middle, under a second
      if (d.fire && m.fireAt && o.now - m.fireAt < 900 && o.now >= m.fireAt) {
        const e = (o.now - m.fireAt) / 900; const a = rad(m.a ?? 90); const mz = 0.45 * len(d, m, o.mps) * k;
        const fx = m.x + Math.cos(a) * mz; const fy = m.y + Math.sin(a) * mz;
        const fr = (0.35 + 0.25 * Math.sin(e * 40)) * k * (1 - e);
        const gr = g.createRadialGradient(fx, fy, 0, fx, fy, fr);
        gr.addColorStop(0, `rgba(255,250,220,${0.95 * (1 - e)})`); gr.addColorStop(0.35, `rgba(255,190,90,${0.7 * (1 - e)})`); gr.addColorStop(1, 'rgba(255,120,40,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(fx, fy, fr, 0, Math.PI * 2); g.fill();
        const R = (d.cone ? d.cone.range : 6) * k; const poly = o.segs ? seen(o.segs, o.wsig, m.x, m.y, R) : null;
        if (poly) { g.save(); clipTo(g, poly); }
        g.strokeStyle = `rgba(255,220,150,${0.8 * (1 - e)})`; g.lineWidth = Math.max(0.5 * px, 0.025 * k);
        for (let i = 0; i < 3; i++) {
          const da = (hash(m.id + m.fireAt, i) - 0.5) * 0.12; const s0 = ((e * 3 + i * 0.33) % 1) * R; const s1 = Math.min(R, s0 + 0.8 * k);
          g.beginPath(); g.moveTo(fx + Math.cos(a + da) * s0, fy + Math.sin(a + da) * s0); g.lineTo(fx + Math.cos(a + da) * s1, fy + Math.sin(a + da) * s1); g.stroke();
        }
        if (poly) g.restore();
        shots++;
      }
      g.restore();
    }
    return { cones, beams, shots, cut };
  }
  // something moves by itself: a shot under a second old
  const moving = (marks, now) => marks.some((m) => m.kind === 'sec' && m.fireAt && now - m.fireAt < 1000 && now >= m.fireAt);
  const api = { D, pic, ends, box, len, drawBodies, places, drawGlow, moving, lit, blink, nextBlink, shade, drawShade, SHADE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Security = api;
})(typeof window !== 'undefined' ? window : globalThis);
