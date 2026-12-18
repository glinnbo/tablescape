// Beta 3.60: small pictures of the effects, drawn once by the effects' own code (fx.js) over a stone floor, for the
// tiles and the banner of Effects → Elements. A picture is made when it is first asked for and kept while the app runs.
// Only on the GM screen.
'use strict';
const FxThumbs = (() => {
  const cache = new Map(); // key → Promise<data url | null>
  const floors = {};
  const ground = (file = 'old_cobblestone-small.webp') => {
    if (!floors[file]) floors[file] = new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = new URL(`tiles/${file}`, document.baseURI).href; });
    return floors[file];
  };
  // Second Builder (second-water-works): effects that belong on water are shown on water
  const FLOOR = { 'region|rapids': 'clear_water-small.webp', 'region|bubbling': 'old_cobblestone-small.webp', 'emitter|whirl': 'deep_water-small.webp', 'emitter|geyser': 'old_cobblestone-small.webp', 'emitter|wire': 'cable_nest-small.webp', 'emitter|circling': 'meadow-small.webp', 'emitter|insects': 'meadow-small.webp', 'region|fish': 'clear_water-small.webp', 'region|leafsun': 'mossy_flagstones-small.webp', 'region|dapple': 'meadow-small.webp', 'region|godrays': 'old_cobblestone-small.webp', 'emitter|flare': 'old_cobblestone-small.webp', 'emitter|glass': 'grey_ceramic_tiles-small.webp', 'emitter|sunpatch': 'old_cobblestone-small.webp', 'region|drift': 'dune_sand-small.webp', 'emitter|devil': 'desert_sand-small.webp', 'region|critters': 'old_cobblestone-small.webp', 'region|crowd': 'old_cobblestone-small.webp', 'region|traffic': 'concrete_slabs-small.webp', 'region|neon': 'concrete_slabs-small.webp', 'emitter|bats': 'sandstone_tiles-small.webp', 'region|batflight': 'sandstone_tiles-small.webp',
    'region|water': 'clear_water-small.webp', 'region|ember': 'lava_flow-small.webp', 'region|shimmer': 'glowing_cave-small.webp', 'region|pulse': 'lava_runes-small.webp', 'region|ripple': 'glowing_blue-small.webp', 'region|wet': 'grey_ceramic_tiles-small.webp',
    'region|gsmoke': 'glowing_cave-small.webp', 'region|wisps': 'glowing_cave-small.webp', 'region|firelight': 'dark_cobblestone-small.webp', 'region|flicker': 'neon_lit_slabs-small.webp', 'region|zap': 'cable_nest-small.webp', 'region|void': 'rune_floor-small.webp' }; // (15 Dec 2026: the new lights, on a floor that has what they react to) // (Beta 3.65: what moves the map's own picture is shown on a picture that has it) // (second-birds: and animals on grass)
  // what makes a faint effect read at this size: [size or strength, strength or amount, amount or colour]
  const E_CELL = { insects: 3.2, bats: 1.8, circling: 1.5 }; // (second-bats-insects) // (Beta 3.66: circling birds too; on a tile they circle close in and slowly, E_BOOST)
  const R_ZOOM = { birdflight: 1.6, batflight: 2.2, critters: 1.8, fish: 1.5, crowd: 1.3, traffic: 0.9 }; // (Beta 3.66: animals that live in a painted area are a few pixels long on a tile: a closer look)
  const E_BOOST = { circling: [0.36, 1, 1], bats: [0.9, 1, 1], insects: [0.75, 1, 1], smoke: [1.6, 2.2, 1.5], steam: [1.3, 1.6, 1.3], fireflies: [0.7, 2, 3], sparkles: [1, 1.6, 2], glow: [1.2, 1.5, 1], vent: [1.2, 1.4, 1.4], wire: [1.9, 1.3, 1.6] };
  const R_BOOST = { batflight: [1, 2.5, null], bubbling: [1.5, 1.4, null], dust: [2, 3, '#e8d9b0'], grass: [2, 1, '#8fbf4a'], lava: [1.5, 2, null], swamp: [1.6, 2, null], mist: [1.2, 1, null] };
  // draw one effect on g (w × h dots, ppi dots a square) at time t; look: { color, variant }
  // (Beta 3.64: look.play: seconds the playing picture has run; an effect that only shows now and then (a geyser, a
  // dust devil, a stream of bats) plays that moment over and over)
  function draw(g, w, h, ppi, kind, id, t, look = {}, bg = null) {
    FX.scratchSet('thumb'); // (canvases of its own: the map's layers keep theirs at their size)
    try { drawOn(g, w, h, ppi, kind, id, t, look, bg); } finally { FX.scratchSet(''); }
  }
  // Beta 3.65: Ember glow, Shimmer, Pulse and Ripple are drawn by the engine (living.js) from the map picture. Their
  // small pictures imitate that here: the floor's own picture added to itself where the effect is, in its rhythm
  const LIGHTS = { ember: 1, shimmer: 1, pulse: 1, ripple: 1 };
  const tmp = {};
  const plane = (n, w, h) => { let c = tmp[n]; if (!c) { c = document.createElement('canvas'); tmp[n] = c; } if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, w, h); return { c, g }; };
  const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  // the floor at one size, drawn once and copied at every frame. Filling with the floor's pattern at every frame of the
  // playing banner made the GM window give up the graphics card for new canvases after ~10 s; the map's layers made
  // after that (the panel closing resizes them) were drawn by the processor, and the GM screen stalled for seconds
  const floorPics = new Map();
  function floorPic(bg, w, h, k) {
    const key = `${bg.src}|${w}x${h}|${k.toFixed(4)}`;
    let c = floorPics.get(key);
    if (!c) {
      c = document.createElement('canvas'); c.width = w; c.height = h;
      const fg = c.getContext('2d'); fg.scale(k, k); fg.fillStyle = fg.createPattern(bg, 'repeat'); fg.fillRect(0, 0, w / k, h / k);
      if (floorPics.size > 24) floorPics.delete(floorPics.keys().next().value);
      floorPics.set(key, c);
    }
    return c;
  }
  // (15 Dec 2026) the new lights of the map's own, imitated in a few strokes over their floor: Glow smoke, Wisps,
  // Firelight, Neon flicker, Live wires, Void tendrils (W × H squares; g already in squares)
  const NEWL = { gsmoke: 1, wisps: 1, firelight: 1, flicker: 1, zap: 1, void: 1 };
  function newPic(g, w, h, ppi, id, t, bg) {
    const W = w / ppi; const H = h / ppi;
    const dot = (x, y, r, col, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${col},${a})`); q.addColorStop(1, `rgba(${col},0)`); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); };
    g.save();
    if (id === 'gsmoke' || id === 'wisps') {
      mapLight(g, w, h, ppi, 'shimmer', t, bg);
      g.globalCompositeOperation = id === 'gsmoke' ? 'source-over' : 'lighter';
      if (id === 'gsmoke') for (let i = 0; i < 9; i++) { const ph = (t * 0.12 + hash(i + 3)) % 1; dot(0.8 + hash(i + 7) * (W - 1.6) + ph * 1.2, H * 0.75 - ph * H * 0.6, 0.5 + ph * 0.7, '120,235,205', 0.4 * Math.sin(ph * 3.1416)); }
      else for (let i = 0; i < 12; i++) { const ph = (t * 0.18 + hash(i + 3)) % 1; const x = 0.6 + hash(i + 11) * (W - 1.2) + Math.sin(ph * 6 + i) * 0.2; const y = 0.5 + hash(i + 19) * (H - 1) - ph * 0.5; const a = Math.sin(ph * 3.1416); dot(x, y, 0.32, '110,240,210', 0.5 * a); dot(x, y, 0.09, '235,255,250', 0.95 * a); }
    } else if (id === 'firelight') {
      const fl = 0.8 + 0.2 * Math.sin(t * 9) * Math.sin(t * 3.7 + 1);
      g.fillStyle = 'rgba(0,4,16,0.45)'; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter'; dot(W / 2, H / 2, Math.min(W, H) * 0.62 * fl, '255,140,50', 0.55);
      dot(W / 2, H / 2, 0.42, '255,200,90', 0.95); dot(W / 2 + 0.05, H / 2 - 0.08, 0.2, '255,245,200', 1);
    } else if (id === 'flicker') {
      g.fillStyle = 'rgba(0,0,8,0.45)'; g.fillRect(0, 0, W, H);
      const on = Math.sin(t * 2.3) > -0.6 || Math.sin(t * 40) > 0; g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      for (const [y, col, lit] of [[H * 0.36, '255,60,200', on], [H * 0.66, '60,220,255', true]]) {
        if (!lit) continue;
        g.strokeStyle = `rgba(${col},0.35)`; g.lineWidth = 0.5; g.beginPath(); g.moveTo(W * 0.2, y); g.lineTo(W * 0.8, y); g.stroke();
        g.strokeStyle = `rgba(${col},1)`; g.lineWidth = 0.12; g.stroke(); g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 0.04; g.stroke();
      }
    } else if (id === 'zap') {
      g.fillStyle = 'rgba(0,0,10,0.35)'; g.fillRect(0, 0, W, H);
      const k = Math.floor(t * 3); const live = (k % 4) !== 3;
      if (live) {
        const ax = W * 0.3; const ay = H * 0.55; const bx = W * 0.7; const by = H * 0.4;
        g.globalCompositeOperation = 'lighter'; dot((ax + bx) / 2, (ay + by) / 2, 1.6, '150,190,255', 0.35);
        g.beginPath(); g.moveTo(ax, ay); for (let i = 1; i < 8; i++) { const u = i / 8; g.lineTo(ax + (bx - ax) * u + (hash(i + k * 13) - 0.5) * 0.15, ay + (by - ay) * u + (hash(i * 3 + k * 7) - 0.5) * 0.7 * Math.sin(u * 3.1416)); } g.lineTo(bx, by);
        g.lineJoin = 'round'; g.strokeStyle = 'rgba(140,180,255,0.6)'; g.lineWidth = 0.12; g.stroke(); g.strokeStyle = 'rgba(240,248,255,1)'; g.lineWidth = 0.04; g.stroke();
        for (let i = 0; i < 8; i++) { const a = hash(i + k * 5) * 6.28; const r = 0.2 + 0.5 * hash(i + 31 + k); g.fillStyle = 'rgba(255,220,150,0.9)'; g.beginPath(); g.arc(bx + Math.cos(a) * r, by + Math.sin(a) * r, 0.035, 0, 6.2832); g.fill(); }
      }
    } else if (id === 'void') { // (15 Dec 2026, third round) many small tufts of thin dark smoke along a glowing line
      mapLight(g, w, h, ppi, 'shimmer', t, bg);
      g.globalCompositeOperation = 'source-over'; g.lineCap = 'round'; g.filter = `blur(${Math.max(0.6, ppi * 0.035).toFixed(1)}px)`;
      const n = Math.max(5, Math.round(W * 1.6));
      for (let i = 0; i < n; i++) {
        const rx = 0.9 + (W - 1.8) * ((i + 0.5) / n); const ry = H / 2 + Math.sin((i + 0.5) * 0.9 * (10 / n)) * 0.35;
        for (let k = 0; k < 3; k++) {
          const ph = (t * 0.1 + hash(i * 7 + k * 3)) % 1; const gr = Math.min(1, ph / 0.38) * (ph > 0.7 ? Math.max(0, 1 - (ph - 0.7) / 0.28) : 1);
          const L = (0.35 + 0.5 * hash(i + k * 11)) * gr; if (L < 0.05) continue;
          const a0 = (k / 3) * 6.2832 + hash(i * 3 + k) * 1.5 + 0.3 * Math.sin(t * 0.2 + i);
          for (let j = 0; j < 8; j++) {
            const u0 = j / 8; const u1 = (j + 1) / 8; const pt = (u) => { const off = L * 0.18 * Math.sin(u * 5 - t * 0.6 + i) * u; return [rx + Math.cos(a0) * L * u - Math.sin(a0) * off, ry + Math.sin(a0) * L * u + Math.cos(a0) * off]; };
            const [x0, y0] = pt(u0); const [x1, y1] = pt(u1);
            g.strokeStyle = `rgba(10,4,18,${(0.5 * (1 - u0) ** 1.3).toFixed(3)})`; g.lineWidth = 0.11 * (1 - 0.75 * u0) + 0.02;
            g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
          }
        }
      }
      g.filter = 'none';
    }
    g.restore();
  }
  function mapLight(g, w, h, ppi, id, t, bg) {
    if (!bg) return;
    const W = w / ppi; const H = h / ppi;
    // where it is: the wavy band the painted effects' pictures use, its edge soft
    const A = plane('a', w, h);
    A.g.filter = `blur(${Math.max(1, ppi * 0.12).toFixed(1)}px)`; A.g.setTransform(ppi, 0, 0, ppi, 0, 0);
    A.g.strokeStyle = '#fff'; A.g.lineCap = 'round'; A.g.lineJoin = 'round'; A.g.lineWidth = 2 * Math.min(1.25, H * 0.3);
    A.g.beginPath(); const n = Math.max(10, Math.round(W * 2)); for (let i = 0; i <= n; i++) { const x = 0.9 + (W - 1.8) * (i / n); const y = H / 2 + Math.sin(i * 0.9 * (10 / n)) * 0.35; if (i) A.g.lineTo(x, y); else A.g.moveTo(x, y); } A.g.stroke();
    A.g.filter = 'none';
    // its rhythm: how strongly each spot shines right now
    const R = plane('r', w, h); const rg = R.g; rg.setTransform(ppi, 0, 0, ppi, 0, 0);
    const blob = (x, y, r, a) => { const q = rg.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(255,255,255,${a})`); q.addColorStop(1, 'rgba(255,255,255,0)'); rg.fillStyle = q; rg.beginPath(); rg.arc(x, y, r, 0, 6.2832); rg.fill(); };
    if (id === 'pulse') { const b = 0.5 - 0.5 * Math.cos(t * 1.2566); rg.fillStyle = `rgba(255,255,255,${0.15 + 0.85 * b * b * (3 - 2 * b)})`; rg.fillRect(0, 0, W, H); }
    else if (id === 'ripple') { for (let k = 0; k < 6; k++) { const d = ((t / 1.6 + k) % 6) * 0.9; rg.strokeStyle = `rgba(255,255,255,${0.9 * Math.max(0, 1 - d / 5)})`; rg.lineWidth = 0.32; rg.beginPath(); rg.arc(W / 2, H / 2, d + 0.05, 0, 6.2832); rg.stroke(); } rg.fillStyle = 'rgba(255,255,255,0.12)'; rg.fillRect(0, 0, W, H); }
    else { const m = Math.round(W * 3.2); for (let i = 0; i < m; i++) blob(hash(i + 1) * W, hash(i + 31) * H, 0.5 + 0.5 * hash(i + 77), 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * (id === 'ember' ? 0.8 : 0.9) + hash(i + 5) * 40))); }
    // the floor's own picture, kept where the band and the rhythm are, then added to what is there
    const P = plane('p', w, h); const k = (ppi / 34) * 0.55;
    P.g.drawImage(floorPic(bg, w, h, k), 0, 0);
    P.g.globalCompositeOperation = 'destination-in'; P.g.drawImage(A.c, 0, 0); P.g.drawImage(R.c, 0, 0);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'lighter';
    g.globalAlpha = id === 'ember' ? 1 : 0.9; g.drawImage(P.c, 0, 0); if (id === 'ember') { g.globalAlpha = 0.7; g.drawImage(P.c, 0, 0); }
    g.restore();
    if (id === 'ember') { // a few embers drifting off
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 14; i++) { const ph = (t * (0.25 + 0.2 * hash(i + 3)) + hash(i + 9)) % 1; const x = 0.9 + hash(i + 13) * (W - 1.8) + ph * 0.5; const y = H / 2 + (hash(i + 17) - 0.5) * 1.6 - ph * 0.4; g.fillStyle = `rgba(255,${150 + Math.round(80 * hash(i))},70,${0.9 * (1 - ph) * Math.min(1, ph * 8)})`; g.beginPath(); g.arc(x, y, 0.035, 0, 6.2832); g.fill(); }
      g.restore();
    }
  }
  // (6 Dec 2026) Draw's Wet floor: water in the joints of a tiled floor, here strong, there thin or none, a few tiles
  // flooded, a soft glint drifting over it. Its floor (grey ceramic tiles) has eight tiles across its picture, the
  // joints at its edges
  // (7 Dec 2026) variant: one of the card's presets (damp, puddles, flooded, mirror): more or less water, darker or
  // clearer, a pale mirror; none: the default
  const WET_LOOK = { damp: [0.3, 0.25, 0.6], puddles: [0.5, 0.4, 0.55], flooded: [0.85, 0.5, 0.35], mirror: [0.7, 0.95, 0.08] };
  // (9 Dec 2026) Drop: two roofs with a gap between, seen from above its middle: their walls go down, storeys of
  // windows, to a street far below
  function dropPic(g, W, H) {
    const x0 = W * 0.36; const x1 = W * 0.64; const cx = W / 2; const k = 1 / 1.7; const b0 = cx + (x0 - cx) * k; const b1 = cx + (x1 - cx) * k;
    const st = g.createLinearGradient(b0, 0, b1, 0); st.addColorStop(0, '#0b0c12'); st.addColorStop(0.5, '#1a1b24'); st.addColorStop(1, '#0b0c12');
    g.fillStyle = st; g.fillRect(x0, 0, x1 - x0, H);
    g.fillStyle = 'rgba(230,190,90,0.5)'; for (let y = 0.1; y < H; y += 0.5) g.fillRect(cx - 0.015, y, 0.03, 0.22);
    for (const [ex, bx] of [[x0, b0], [x1, b1]]) {
      const wg = g.createLinearGradient(ex, 0, bx, 0); wg.addColorStop(0, '#6a676c'); wg.addColorStop(1, '#16161c');
      g.fillStyle = wg; g.fillRect(Math.min(ex, bx), 0, Math.abs(bx - ex), H);
      for (let f = 0.12; f < 0.95; f += 0.16) for (let y = 0.15; y < H; y += 0.32) { const x = ex + (bx - ex) * f; g.fillStyle = Math.sin(x * 91 + y * 37) > 0.9 ? 'rgba(255,200,110,0.9)' : 'rgba(10,12,18,0.85)'; g.fillRect(x - 0.025, y, 0.05, 0.12); }
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(ex - 0.02, 0, 0.04, H);
    }
  }
  // (10 Dec 2026) Rise: a block of ground standing up, seen from above the middle: its top the map itself with a lit
  // rim, its rock walls toward the middle, its shadow away from the sun at the top left
  function risePic(g, W, H) {
    const x0 = W * 0.16; const x1 = W * 0.54; const y0 = H * 0.14; const y1 = H * 0.56; const d = Math.min(W, H) * 0.17;
    const poly = (...p) => { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); };
    g.fillStyle = 'rgba(0,0,0,0.5)'; poly(x1, y0 + d * 0.4, x1 + d * 2.6, y0 + d * 1.9, x1 + d * 2.6, y1 + d * 2.6, x0 + d * 1.9, y1 + d * 2.6, x0 + d * 0.4, y1); g.fill();
    const rock = (ax, ay, bx, by, c0, c1) => { const gr = g.createLinearGradient(ax, ay, bx, by); gr.addColorStop(0, c0); gr.addColorStop(1, c1); return gr; };
    g.fillStyle = rock(x1, 0, x1 + d, 0, '#5d5a55', '#2a2826'); poly(x1, y0, x1 + d, y0 + d, x1 + d, y1 + d, x1, y1); g.fill();
    g.fillStyle = rock(0, y1, 0, y1 + d, '#4a4743', '#1f1e1c'); poly(x0, y1, x1, y1, x1 + d, y1 + d, x0 + d, y1 + d); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 0.03;
    for (let f = 0.3; f < 1; f += 0.3) { g.beginPath(); g.moveTo(x1 + d * f, y0 + d * f); g.lineTo(x1 + d * f, y1 + d * f); g.lineTo(x0 + d * f, y1 + d * f); g.stroke(); }
    g.fillStyle = 'rgba(255,248,230,0.07)'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.strokeStyle = 'rgba(255,240,205,0.6)'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0, y0); g.lineTo(x1, y0); g.stroke();
    g.strokeStyle = 'rgba(255,240,205,0.3)'; g.beginPath(); g.moveTo(x1, y0); g.lineTo(x1, y1); g.lineTo(x0, y1); g.stroke();
  }
  function wetPic(g, w, h, ppi, t, bg, variant) {
    if (!bg) return;
    if (variant === 'asphalt') { asphaltPic(g, w, h, ppi, bg); return; }
    const own = /^own:/.test(variant || '') ? variant.slice(4).split(',').map(Number) : null; // (7 Dec 2026: a look of the GM's own: its Amount, Reflection and Transparency)
    const [amt, refl, clear] = (own && own.length === 3 && own.every(Number.isFinite) ? own : null) || WET_LOOK[variant] || [0.5, 0.4, 0.55];
    const k = (ppi / 34) * 0.55; const T = ((bg.naturalWidth || bg.width) * k) / 8; // (one tile, in dots)
    const A = plane('a', w, h); const a = A.g; a.fillStyle = '#fff'; a.strokeStyle = '#fff'; a.lineCap = 'round';
    const nx = Math.ceil(w / T) + 1; const ny = Math.ceil(h / T) + 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const r = hash(i * 7.1 + j * 13.3 + 1);
      if (r < 0.04 + 0.32 * amt ** 1.5) { const m = T * (0.06 + 0.08 * hash(i + j * 3.7)); a.beginPath(); a.roundRect(i * T + m, j * T + m, T - 2 * m, T - 2 * m, T * 0.3); a.fill(); } // a flooded tile
      for (const [x0, y0, x1, y1, s] of [[i * T, j * T, (i + 1) * T, j * T, 2.3], [i * T, j * T, i * T, (j + 1) * T, 5.9]]) { // its joints, above and to the left
        const q = hash(i * 3.3 + j * 5.7 + s); if (q < 0.25 + (0.5 - amt) * 0.8) continue;
        a.globalAlpha = Math.min(1, 0.4 + q); a.lineWidth = T * (0.07 + 0.11 * hash(i + j * 9.1 + s)) * (0.6 + 0.8 * amt); a.beginPath(); a.moveTo(x0, y0); a.lineTo(x1, y1); a.stroke();
      }
    }
    a.globalAlpha = 1;
    const R = plane('r', w, h); const rg = R.g; rg.filter = `blur(${Math.max(0.6, T * 0.04).toFixed(1)}px)`; rg.drawImage(A.c, 0, 0); rg.filter = 'none'; // (soft at its edges)
    const fall = rg.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.15, w / 2, h / 2, Math.max(w, h) * 0.55); fall.addColorStop(0, '#fff'); fall.addColorStop(1, 'rgba(255,255,255,0)');
    rg.globalCompositeOperation = 'destination-in'; rg.fillStyle = fall; rg.fillRect(0, 0, w, h); rg.globalCompositeOperation = 'source-over';
    // the water: the floor under it darker and bluer, a glint over it
    const P = plane('p', w, h); const pg = P.g;
    pg.drawImage(floorPic(bg, w, h, k), 0, 0);
    const f = (1 - clear) / 0.45; const mul = (c0) => Math.round(255 * Math.max(0.12, 1 - (1 - c0 / 255) * f)); // (as dark as the water is clear)
    pg.globalCompositeOperation = 'multiply'; pg.fillStyle = `rgb(${mul(105)},${mul(140)},${mul(180)})`; pg.fillRect(0, 0, w, h);
    if (refl > 0.4) { pg.globalCompositeOperation = 'source-over'; pg.globalAlpha = Math.min(0.9, (refl - 0.4) * 1.6); pg.filter = `blur(${Math.max(1, T * 0.25).toFixed(1)}px)`; pg.drawImage(floorPic(bg, w, h, k), 0, 0); pg.filter = 'none'; pg.globalAlpha = 1; } // (a mirror: the floor's own colours, softened)
    const gx = w * (0.3 + 0.25 * Math.sin(t * 0.21)); const gy = h * (0.4 + 0.2 * Math.cos(t * 0.17)); const ga = Math.min(0.9, 0.5 * (refl / 0.4));
    const gl = pg.createRadialGradient(gx, gy, 0, gx, gy, Math.max(w, h) * 0.35); gl.addColorStop(0, `rgba(170,205,235,${ga})`); gl.addColorStop(1, 'rgba(170,205,235,0)');
    pg.globalCompositeOperation = 'lighter'; pg.fillStyle = gl; pg.fillRect(0, 0, w, h);
    pg.globalCompositeOperation = 'destination-in'; pg.drawImage(R.c, 0, 0);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(P.c, 0, 0); g.restore();
  }
  // (7 Dec 2026) the preset Asphalt: a near black wet street, the lights' colours in it as glittering streaks
  function asphaltPic(g, w, h, ppi, bg) {
    const k = (ppi / 34) * 0.55;
    const P = plane('p', w, h); const pg = P.g;
    pg.globalCompositeOperation = 'source-over'; pg.drawImage(floorPic(bg, w, h, k), 0, 0);
    pg.globalCompositeOperation = 'multiply'; pg.fillStyle = 'rgb(40,46,56)'; pg.fillRect(0, 0, w, h);
    const S = plane('s', w, h); const sg = S.g; sg.clearRect(0, 0, w, h); sg.globalCompositeOperation = 'lighter';
    for (const [fx, c] of [[0.22, '34,211,238'], [0.52, '226,60,255'], [0.8, '255,194,26']]) {
      const x = fx * w; const gr = sg.createLinearGradient(x - w * 0.16, 0, x + w * 0.16, 0);
      gr.addColorStop(0, `rgba(${c},0)`); gr.addColorStop(0.5, `rgba(${c},0.95)`); gr.addColorStop(1, `rgba(${c},0)`);
      sg.fillStyle = gr; sg.fillRect(x - w * 0.16, 0, w * 0.32, h);
    }
    // grain: most grains dark, more of them lit where the light is strong
    const img = sg.getImageData(0, 0, w, h); const d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; const I = Math.max(d[i], d[i + 1], d[i + 2]) / 255 * (1 - 0.6 * (y / h)); const lit = 0.1 + 0.75 * I;
      const r = hash(x * 1.7 + y * 31.3 + 0.5); const on = r > 1 - lit ? 0.6 + 0.9 * hash(x * 3.1 + y * 7.7) : 0.08;
      const m = Math.min(2.2, on * (1 - 0.6 * (y / h))) + (I > 0.85 ? (I - 0.85) * 4 : 0);
      d[i] = Math.min(255, d[i] * m + (I > 0.85 ? 90 : 0)); d[i + 1] = Math.min(255, d[i + 1] * m + (I > 0.85 ? 90 : 0)); d[i + 2] = Math.min(255, d[i + 2] * m + (I > 0.85 ? 90 : 0)); d[i + 3] = 255;
    }
    sg.putImageData(img, 0, 0);
    pg.globalCompositeOperation = 'screen'; pg.drawImage(S.c, 0, 0);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.drawImage(P.c, 0, 0); g.restore();
  }
  // the moment such an effect shows (looked up once in a while, not at every frame)
  const whens = new Map();
  function when(fn, id, since) {
    const key = `${fn}|${id}|${since}`; const e = whens.get(key); const now = performance.now();
    if (e && now - e.at < 5000) return e.v;
    const v = Creatures[fn]({ id: `th-${id}` }, since); whens.set(key, { v, at: now }); return v;
  }
  function drawOn(g, w, h, ppi, kind, id, t, look, bg) {
    const play = look.play;
    if (kind === 'region' && R_ZOOM[id]) ppi *= R_ZOOM[id];
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.filter = 'none';
    g.fillStyle = '#2a2622'; g.fillRect(0, 0, w, h);
    if (bg) g.drawImage(floorPic(bg, w, h, (ppi / 34) * 0.55), 0, 0);
    g.fillStyle = `rgba(4,6,12,${kind === 'region' && id === 'darkness' ? 0.2 : 0.45})`; g.fillRect(0, 0, w, h);
    g.save(); g.setTransform(ppi, 0, 0, ppi, 0, 0);
    // (review 14 Dec 2026, point 14) a tile is a picture, not the table: what rises goes straight up the tile as before,
    // not toward the eye over the TV's middle (which the map's drawing sets)
    const eye = FX.riseEye(); FX.setRise(0, 0, 0);
    try {
      const W = w / ppi; const H = h / ppi;
      if (typeof Daylight === 'object' && Daylight.isSun({ kind, preset: id })) Daylight.thumb(g, w, h, ppi, kind, id, t, look); // (review 14 Dec 2026: Daylight's new kinds light the floor itself)
      else if (kind === 'emitter') {
        const d = FXDATA.EMITTERS.find((x) => x.id === id); if (!d) return;
        const B = E_BOOST[id] || [1.1, 1, 1];
        const big = E_CELL[id] && typeof Creatures === 'object'; // (second-bats-insects: small creatures drawn larger on their tile)
        const stream = id === 'bats' && (look.variant || d.kinds[0][0]) === 'stream'; // (Beta 3.66: the stream is its first kind)
        if (big) Creatures.scene({ cell: E_CELL[id] });
        try {
        FX.emitter(g, { id: `th-${id}`, kind: 'emitter', preset: id, r: d.r * B[0], intensity: B[1], density: B[2], speed: id === 'circling' ? 0.3 : 1, color: look.color || d.color || null, flicker: true,
          ...(d.turn ? { angle: id === 'shaft' ? 35 : id === 'window' ? 60 : 0 } : {}), ...(d.kinds ? { variant: look.variant || d.kinds[0][0] } : {}),
          ...(id === 'window' ? { shape: 'arched', grid: 'cross', stretch: 1.5, dust: 1 } : {}), ...(id === 'shaft' ? { dust: 1 } : {}) }, stream ? W * 0.12 : W / 2, H / 2 + 0.3,
          id === 'geyser' && typeof Creatures === 'object' ? when('eruptionAt', id, play == null ? 1.2 : 0.1) + (play == null ? 0 : (play % 7) - 1) : id === 'devil' && typeof Creatures === 'object' ? when('devilAt', id, play == null ? 6 : 0.5) + (play == null ? 0 : play % 11) : stream ? when('streamAt', id, play == null ? 1.3 : 0.2) + (play == null ? 0 : play % 6) : id === 'wire' ? FX.wireStill({ id: `th-${id}` }) + (play == null ? 0 : play % 8) : t); // (second-water-works: a geyser is shown erupting; second-bats-insects: a stream pouring out)
        } finally { if (big) Creatures.scene(null); }
      } else if (LIGHTS[id]) mapLight(g, w, h, ppi, id, t, bg);
      else if (kind === 'region' && NEWL[id]) newPic(g, w, h, ppi, id, t, bg);
      else if (kind === 'region' && id === 'wet') wetPic(g, w, h, ppi, t, bg, look.variant);
      else if (kind === 'region' && id === 'drop') dropPic(g, W, H);
      else if (kind === 'region' && id === 'rise') risePic(g, W, H);
      else {
        const B = R_BOOST[id] || [1, 1, null];
        const wide = id === 'batflight'; const m = wide ? 0.5 : 0.9; // (bats fly all over the tile)
        const pts = []; const n = Math.max(10, Math.round(W * 2)); for (let i = 0; i <= n; i++) pts.push(m + (W - 2 * m) * (i / n), H / 2 + Math.sin(i * 0.9 * (10 / n)) * 0.35);
        FX.region(g, { id: `th-${id}-${Math.round(w)}`, kind: 'region', preset: id, intensity: B[0], density: B[1], speed: 1, color: look.color || B[2], ...(look.variant ? { variant: look.variant } : {}), strokes: [{ sid: 'a', r: wide ? H * 0.42 : Math.min(1.25, H * 0.3), pts, t0: 0 }] }, t + 2, 1);
      }
    } catch (err) { console.warn(`effect picture ${kind} ${id}: ${err && err.message}`); } finally { g.restore(); FX.riseSet(eye); }
  }
  // a picture as a data url (null where it cannot be made); o: { w, h (CSS px), color, variant }
  function url(kind, id, o = {}) {
    const w = Math.round((o.w || 104) * 2); const h = Math.round((o.h || 72) * 2);
    const key = `${kind}|${id}|${w}x${h}|${o.color || ''}|${o.variant || ''}`;
    if (!cache.has(key)) {
      const pics = Promise.all([typeof Creatures === 'object' && Creatures.ready ? Creatures.ready() : null, typeof Traffic === 'object' ? Traffic.ready() : null]); // (second-birds: the painted creatures)
      cache.set(key, Promise.all([ground(FLOOR[`${kind}|${id}`]), pics]).then(([bg]) => new Promise((res) => {
        const run = () => {
          try {
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            draw(c.getContext('2d'), w, h, (w / 208) * 34 * (o.zoom || 1), kind, id, 7.3, o, bg);
            res(c.toDataURL('image/webp', 0.88));
          } catch (err) { console.warn(`effect picture ${kind} ${id}: ${err && err.message}`); res(null); }
        };
        (window.requestIdleCallback || ((f) => setTimeout(f, 0)))(run, { timeout: 400 });
      })));
      if (cache.size > 160) cache.delete(cache.keys().next().value);
    }
    return cache.get(key);
  }
  // an <img> that gets its picture when it is ready
  function img(kind, id, o) {
    const el = document.createElement('img'); el.alt = ''; el.draggable = false; el.className = 'fx-pic blank';
    url(kind, id, o).then((u) => { if (u) { el.src = u; el.classList.remove('blank'); } });
    return el;
  }
  // Beta 3.64: the same picture playing: a canvas that draws the effect as time goes by, about 24 times a second,
  // while it is on the page (it stops by itself once it is taken off). o as for img()
  function play(kind, id, o = {}) {
    const w = Math.round((o.w || 284) * 2); const h = Math.round((o.h || 86) * 2);
    const el = document.createElement('canvas'); el.width = w; el.height = h; el.className = 'fx-pic fx-play blank';
    const g = el.getContext('2d'); let bg = null; let ready = false; let seen = false; let last = 0; const t0 = performance.now();
    const pics = Promise.all([typeof Creatures === 'object' && Creatures.ready ? Creatures.ready() : null, typeof Traffic === 'object' ? Traffic.ready() : null]);
    Promise.all([ground(FLOOR[`${kind}|${id}`]), pics]).then(([im]) => { bg = im; ready = true; });
    const tick = (ms) => {
      if (el.isConnected) seen = true; else if (seen || ms - t0 > 3000) return; // (taken off the page: over)
      requestAnimationFrame(tick);
      if (!ready || !el.isConnected || ms - last < 40 || document.hidden) return;
      last = ms; const sec = (ms - t0) / 1000;
      try { draw(g, w, h, (w / 208) * 34 * (o.zoom || 1), kind, id, 7.3 + sec, { ...o, play: sec }, bg); el.classList.remove('blank'); } catch (err) { /* (drawn again at the next frame) */ }
    };
    requestAnimationFrame(tick);
    return el;
  }
  // 7 Dec 2026: Cyberpunk RED's own eleven areas have a picture for their tile in the looks (styles.css: the block
  // "Cyberpunk RED's area tiles"): each drawn once by grenades.js at its fullest moment on concrete, then set as
  // --cp-tile-<id> on the page. Until then (and if it fails) the tile shows its icon.
  // [shape, squares long (a circle: its radius), squares wide (a line), the moment (else its fullest, Grenades.PEAK)]: smaller than the presets, so they fill a tile
  const AREA_PIC = { autofire: ['line', 5, 1], suppress: ['line', 5, 2], shotgun: ['cone', 3, 0, 0.05], flamer: ['cone', 3.4], burnground: ['cube', 2], incendiary: ['sphere', 2.5], charge: ['cube', 2.4],
    teargas: ['sphere', 2.5], poisongas: ['sphere', 2.5], acidspill: ['cube', 2], sonicblast: ['sphere', 2.6] };
  const AREA_FIT = { sphere: [2, 2, 0.62], cone: [1, 1, 0.9], cube: [1, 1, 0.86], line: [1, 1, 0.9] }; // ([across, along] in sizes, the share of the tile it takes)
  function areaPic(id, bg, w = 128, h = 60) {
    const [shape, n, wid, at] = AREA_PIC[id]; const C = Geom.unit().cell;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.fillStyle = '#2a2622'; g.fillRect(0, 0, w, h);
    if (bg) g.drawImage(floorPic(bg, w, h, 0.32), 0, 0);
    g.fillStyle = 'rgba(4,6,12,0.45)'; g.fillRect(0, 0, w, h);
    // a square in dots: the area fits the tile (a round one is cut at top and bottom, as it is the gas that tells)
    const k = shape === 'line' ? (w * 0.9) / n : shape === 'sphere' ? (h * 1.25) / (2 * n) : shape === 'cone' ? Math.min((w * 0.8) / n, (h * 0.92) / n) : (h * AREA_FIT.cube[2]) / n;
    const ox = shape === 'line' ? w * 0.05 : shape === 'cone' ? (w - n * k) / 2 : w / 2; const oy = shape === 'cube' ? h / 2 - (n * k) / 2 : h / 2; // (a cube: from the middle of its near side)
    const sp = { id: `tile-${id}`, skin: id, shape, size: n * C, width: (wid || 1) * C, angle: shape === 'cube' ? 90 : 0, x: ox, y: oy, t0: 1e6, mode: 'burst' };
    const tpl = Geom.template({ type: 'square', size: k, angle: 0, ox: 0, oy: 0 }, sp);
    FX.scratchSet('thumb'); const eye = FX.riseEye(); FX.setRise(0, 0, 0); // (point 14: straight up the tile, as before)
    try { FX.spell(g, sp, tpl, null, sp.t0 + (at || (typeof Grenades === 'object' && Grenades.PEAK[id]) || 1) * 1000, { cell: k, px: 0.9, alpha: 1 }); } finally { FX.scratchSet(''); FX.riseSet(eye); }
    return c.toDataURL('image/webp', 0.9);
  }
  let areaTiles = null;
  function areaTilesOn() {
    if (areaTiles || typeof Grenades !== 'object' || !Grenades.CP) return areaTiles;
    const gl = typeof SpellGL === 'object' && SpellGL.warmCP ? SpellGL.warmCP().catch(() => null) : Promise.resolve();
    areaTiles = Promise.all([ground('concrete_slabs-small.webp'), gl]).then(([bg]) => {
      const root = document.documentElement.style; let made = 0;
      for (const id of Grenades.CP) { try { root.setProperty(`--cp-tile-${id}`, `url("${areaPic(id, bg)}")`); made++; } catch (err) { console.warn(`area picture ${id}: ${err && err.message}`); } }
      if (made) root.setProperty('--cp-tile-ico', '0');
      return made;
    });
    return areaTiles;
  }
  // (the GM screen: made in the background a little after the start, once the spells' drawing is built)
  if (typeof window === 'object' && !/role=(table|sound)/.test(location.search)) setTimeout(() => { try { areaTilesOn(); } catch { /* the icons stay */ } }, 1500);
  return { url, img, draw, play, areaPic, areaTilesOn, AREA_PIC };
})();
