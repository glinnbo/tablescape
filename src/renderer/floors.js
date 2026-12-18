// Floors (14 Dec 2026, reworked 16 Dec 2026): the floors of a stack, seen through the holes of the floor on the table.
//
// Every floor below the one you stand on is a still of itself (everything it shows, its effects standing still), made
// once and kept; a floor deeper down is smaller, dimmer and more blurred (each depth a picture of its own, baked once).
// A move between floors only moves and fades those pictures. Only the floor you stand on is live. Both screens build the
// same stack the same way (class Stack).
//
// The hole is where the upper map's picture is see-through: the upper view's black backdrop, grid, fog of war,
// darkness and blend layers are masked with that picture's alpha (FloorBelow.hole).
'use strict';

const FloorBelow = (() => {
  const stats = { captures: 0, made: 0, makeMs: 0, bakes: 0, moves: 0, look: '' };
  const moving = { n: 0 }; // (a move between floors runs: no still is made meanwhile)
  // the map below as the floor below shows it: no weather, no mist (Glinn: "we can remove weather and fog effects from below")
  // (15 Dec 2026, night) a big map picture is never drawn into a canvas here itself (108 megapixels held the screen for
  // 1.5 s at every change of floor). One small copy per picture is made, once, and every use here shares it: the flat
  // picture of the floor below, the stills, the hole's mask. (Making it still takes the screen's own thread a moment
  // for a very big picture, 0.8 s for 108 megapixels, once per picture; the page may not read files itself, so it
  // cannot be made wholly beside it.) { bm, p, failed } or null for a picture that is small
  const SMALL_MAX = 2048; const smalls = new Map();
  function smallOf(img, done) {
    const url = img && (img.currentSrc || img.src);
    const long = img ? Math.max(img.naturalWidth, img.naturalHeight) : 0;
    if (!url || long <= SMALL_MAX || typeof createImageBitmap !== 'function') return null;
    let s = smalls.get(url);
    if (s) { smalls.delete(url); smalls.set(url, s); } // (used last: kept longest)
    else {
      const k = SMALL_MAX / long; const o = { resizeWidth: Math.max(1, Math.round(img.naturalWidth * k)), resizeHeight: Math.max(1, Math.round(img.naturalHeight * k)), resizeQuality: 'medium' };
      s = { bm: null, failed: false, p: null };
      s.p = createImageBitmap(img, o)
        .then((bm) => { if (smalls.get(url) === s) s.bm = bm; else if (bm.close) bm.close(); }, () => { s.failed = true; });
      smalls.set(url, s);
      while (smalls.size > 8) { const [u, x] = smalls.entries().next().value; smalls.delete(u); if (x.bm && x.bm.close) x.bm.close(); }
    }
    if (done && !s.bm && !s.failed) s.p.then(done);
    return s;
  }
  function plain(m) {
    // (15 Dec 2026, Glinn: "as much visual detail retention as possible"; "if it is … extremely foggy in the lowest floor, I
    // would like to see that fog. It doesn't have to move, but it has to be indicated") its weather and its mist stay in
    return { ...m };
  }

  // a view's pictures and canvases, where they lie on the screen, drawn into g (H: the rectangle g stands for).
  // o.still: only the map picture, its assets, its tokens and its fog (a floor two or more below: no effects, no lights).
  // o.cut: the floor has a floor under it: its full-screen layers and its fog leave the see-through parts of its picture
  // open, as hole() does for a live view.
  // (batch 2, M9 M10) o.cache: a Map of where each element lies and how it shows (kept while the camera and the view
  // rest); o.tmp: a kept canvas for the cut layers; o.bitmap(img): a smaller ready copy of the map picture, or null
  // (16 Dec 2026, Glinn: the Rise went "a little bit sporadic" at the click) glForce: the engine draws even when nothing in it
  // moved; it skips such a frame on the screen (the picture there stays), but read for a still it then has nothing (no Rise)
  const glNow = (v) => { if (!v || !v.map || v.dead || typeof v.drawTrees !== 'function') return; v.glForce = true; try { v.drawTrees(); } catch { /* no engine: the map picture alone */ } finally { v.glForce = false; } };
  function paint(g, v, H, sx, sy, o = {}) {
    const pic = v.bgNode && v.bgNode.kind === 'image' && v.bgNode.el && v.bgNode.el.complete && v.bgNode.el.naturalWidth ? v.bgNode.el : null;
    const picSrc = pic && o.bitmap ? o.bitmap(pic) || pic : pic;
    let tmp = o.tmp || null;
    const meta = (el) => {
      let m = o.cache && o.cache.get(el);
      if (m) return m;
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      const b = cs.mixBlendMode;
      m = { r, hide: r.width < 1 || r.height < 1 || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.01, op: Math.min(1, Number(cs.opacity) || 1), blend: b && b !== 'normal' ? b : 'source-over' };
      if (o.cache) o.cache.set(el, m);
      return m;
    };
    const rectOf = (el) => { const r = meta(el).r; return [(r.left - H.left) * sx, (r.top - H.top) * sy, r.width * sx, r.height * sy]; };
    // (batch 2, M4) the map's Look (a colour matrix as a CSS filter on the picture, the assets and Sway): drawImage
    // ignores CSS filters, so the canvas takes it, and brightness and colour do not step at the hand-over
    const lookUrl = v.lookM && v.lookId ? `url(#${v.lookId})` : null;
    const looked = lookUrl ? [v.bgLayer, v.assetsEl, v.assetsFrontEl, v.assetsOverEl, v.cv.sway && v.cv.sway.el].filter(Boolean) : [];
    const filterOf = (el) => (lookUrl && looked.some((c) => c === el || c.contains(el)) ? lookUrl : 'none');
    const draw = (el, op = 'source-over', cut = false) => {
      if (!el || !el.isConnected) return;
      if (el.tagName === 'VIDEO' && el.readyState < 2) return;
      if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth)) return;
      if (el.tagName === 'CANVAS' && (!el.width || !el.height)) return;
      const M = meta(el);
      if (M.hide) return;
      const at = rectOf(el);
      const src = el === pic ? picSrc : el;
      if (cut && o.cut && pic) { // drawn alone, cut with the picture's alpha, then laid on
        if (!tmp) tmp = document.createElement('canvas');
        if (tmp.width !== g.canvas.width || tmp.height !== g.canvas.height) { tmp.width = g.canvas.width; tmp.height = g.canvas.height; }
        const t = tmp.getContext('2d');
        t.globalCompositeOperation = 'copy'; t.globalAlpha = 1;
        t.filter = filterOf(el);
        try { t.drawImage(src, ...at); } catch { t.filter = 'none'; return; }
        t.filter = 'none';
        t.globalCompositeOperation = 'destination-in';
        try { t.drawImage(picSrc, ...rectOf(pic)); } catch {}
        g.globalCompositeOperation = op; g.globalAlpha = M.op;
        g.drawImage(tmp, 0, 0);
        return;
      }
      g.globalCompositeOperation = op;
      g.globalAlpha = M.op;
      g.filter = filterOf(el);
      try { g.drawImage(src, ...at); } catch {}
      g.filter = 'none';
    };
    const mode = (el) => meta(el).blend;
    for (const el of v.world.querySelectorAll('.sv-bg img, .sv-bg video, .sv-bg canvas')) draw(el);
    if (!o.still) { draw(v.cv.sway.el); if (v.lcv) draw(v.lcv.el); } // (the living layer: water, lava, grass, Drop's cliffs)
    for (const el of v.world.querySelectorAll('.sv-assets img, .sv-assets video, .sv-assets canvas' + (o.still ? '' : ', .sv-overlays img, .sv-overlays video, .sv-overlays canvas'))) draw(el, mode(el));
    if (!o.still) {
      for (const el of v.world.querySelectorAll('canvas.sv-trees')) draw(el); // (the living trees)
      draw(v.cv.sun.el, 'color-dodge', true);
      for (const k of ['atmo', 'crit', 'veil', 'sec']) draw(v.cv[k].el, 'source-over', k === 'atmo' || k === 'veil'); // (14 Dec 2026, Glinn: only the grid of the floor you are on shows; none below)
    } else draw(v.cv.veil.el, 'source-over', true); // (batch 3, S9: a still keeps its magical darkness)
    for (const el of v.world.querySelectorAll('.sv-tokens img, .sv-tokens video, .sv-tokens canvas')) draw(el);
    if (o.still) { draw(v.cv.light.el, 'source-over', true); draw(v.cv.dv.el, 'saturation', true); } // (S9: and its dark, its lights and darkvision, as its own TV picture: what the dark hides stays hidden)
    if (!o.still) {
      draw(v.cv.fly.el);
      draw(v.cv.light.el, 'source-over', true);
      draw(v.cv.glow.el, 'color', true);
      if (v.dgl) draw(v.dgl.el, 'screen', true); // (Drop's lit windows over the night)
      draw(v.cv.wet.el, 'screen', true);
      draw(v.cv.dv.el, 'saturation', true);
      draw(v.cv.spell.el);
    }
    draw(v.fogEl, 'source-over', true); // (the fog stays: it hides from the players what they have not seen)
    if (!o.still && v.map && typeof FX === 'object' && FX.weatherOn(v.map.weather)) draw(v.cv.weather.el, 'source-over', true); // (its weather, as it stood, on its own picture; never what the map before left on that layer)
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }

  // ---- the floor stack (16 Dec 2026, Glinn's video of five floors: "a drastic visual difference between the DM screen and
  // the TV-Screen", the floor below went black after a move and came back late, the GM screen flickered: "Re-Work it in
  // a way that makes everything smooth and pleasant to look at") ----
  // Every floor is a still of itself: everything it shows, its effects standing still. A still is made once and kept:
  // the floor you leave becomes its own still at the click, a floor below that has none gets one made beside the screen's
  // work, once. A move between floors only moves and fades those pictures: none is made during a move, none is thrown
  // away after it, nothing goes black. A floor d floors deep is smaller (about the table's middle), dimmer and more
  // blurred; each depth has a picture of its own, baked once from the still, and a move fades the next depth's picture
  // in while the floor shrinks or grows. Only the floor you stand on is live; at the end of a move it fades in over its
  // still once it shows itself whole. The GM screen and the TV build the same stack the same way.
  const MOVE_MS = 3000; /* (14 Dec 2026, Glinn: "make it like three seconds") */ const OUTSIDE = 1.35; const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
  const moveMs = (L) => (L && Number.isFinite(Number(L.move)) ? Math.max(0, Math.min(6000, Number(L.move) * 1000)) : MOVE_MS); // (the stack's own length of the move; 0: at once)
  const calm = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const MARGIN = 0.25; // (a still reaches a quarter screen beyond each edge: a floor deep down is smaller, and still fills the hole)
  const RAW_PX = 10e6; // (the pixels of a still's own picture at most: a 1080p screen's whole, with its margin; a 4K one's at 0.73)
  const SWAP_MS = 400; // (a new still of a floor fades in over the one before)
  const LIVE_MS = 1000; const LIVE_EASE = 'ease-in-out'; // (the floor you arrive on fades in over its still: its effects come to life. 16 Dec 2026, Glinn: "come in smooth and fade in and not just pop in"; 0.35 s linear read as a pop)
  const READY_MS = 3000; // (how long a still waits for the live floor to show itself whole)
  const KEEP = 8; // (stills kept: the floors of the stack, and a few more)
  const sleep = (ms) => new Promise((k) => setTimeout(k, ms));
  const frames = (n = 2) => new Promise((k) => { const f = () => (--n <= 0 ? k() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  // what a still of a map shows; the same map as the floor on the table and as a floor below (that one comes without its
  // fog when the fog did not change: the window's fog cache has it)
  const fogSig = (m) => { const f = m.fog || (typeof FogCache === 'object' ? FogCache.get(m.id) : null); const on = typeof m.fogOn === 'boolean' ? m.fogOn : !!(f && f.enabled); return f ? [on, (f.ops || []).length, f.base] : [on]; };
  const stillSig = (m) => JSON.stringify([m.id, m.bg, m.layers, m.frame, fogSig(m), m.light, m.walls, m.fx, m.weather, m.live, m.look, m.ground, m.os ? m.os.rev || 0 : 0, m.spells, m.draw, m.marks]); // (audit FLOOR-11: spell areas, the pen and the marks are in the still too)
  const lookOf = (L = {}) => ({ small: Number.isFinite(L.small) ? L.small : 0.07, dim: Number.isFinite(L.dim) ? L.dim : 0.35, blur: Number.isFinite(L.blur) ? L.blur : 1.5 });

  // the bottom floor: black under its own picture (where that is see-through), as a map alone shows; nothing beyond it
  // (a black field the size of the screen showed as a dark box around the floors while they shrank)
  function baseUnder(g, v, R, sx, sy) {
    const el = v.bgNode && v.bgNode.el;
    if (!el || !el.isConnected) return;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return;
    g.fillStyle = '#000'; g.fillRect((r.left - R.left) * sx, (r.top - R.top) * sy, r.width * sx, r.height * sy);
  }
  // a still of view: R the rectangle it covers, H the host's; vo where the view's own corner lies in the host (its camera
  // is kept in the host's pixels). Its full-screen layers and its weather lie on its own picture only, its see-through
  // parts stay open: shrunk as a floor below, nothing of it shows as a box. o.cut: floors lie under it; without, black
  // under its picture, as a map alone shows
  function stillFrom(view, R, H, vo, o = {}) {
    const q = Math.min(Math.max(1, window.devicePixelRatio || 1), Math.sqrt(RAW_PX / Math.max(1, R.width * R.height)));
    const raw = document.createElement('canvas'); raw.className = 'fl-pic';
    raw.width = Math.max(2, Math.round(R.width * q)); raw.height = Math.max(2, Math.round(R.height * q));
    // (the engine's layers keep no picture between frames, and a resting one skips its frames: drawn now, in this task)
    try { if (view.map && !view.dead && typeof view.drawFrame === 'function') { view.drawFrame(); view.lastFrame = performance.now(); } } catch { /* as it is */ }
    glNow(view);
    const g = raw.getContext('2d'); const sx = raw.width / R.width; const sy = raw.height / R.height;
    if (!o.cut) baseUnder(g, view, R, sx, sy);
    paint(g, view, R, sx, sy, { cut: true });
    return { raw, rect: { x: R.left - H.left, y: R.top - H.top, w: R.width, h: R.height }, pose: { v: { ...view.v }, c: { s: view.cam.s, tx: view.cam.tx + vo.x, ty: view.cam.ty + vo.y }, ppi: view.ppi }, cut: !!o.cut, baked: new Map(), used: performance.now(), sig: '', kind: '' };
  }
  // the floor you leave, as it is on the screen now (host: the element its view fills). o.gm: the GM screen's own look
  // (its fog see-through, its weather fainter): made again as the TV shows it once the move is over
  function capture(view, host, o = {}) {
    const H = host.getBoundingClientRect();
    if (H.width < 50 || H.height < 50) return null; // (a screen not shown: nothing to picture)
    const mx = H.width * MARGIN; const my = H.height * MARGIN;
    const R = { left: H.left - mx, top: H.top - my, width: H.width + 2 * mx, height: H.height + 2 * my };
    const s = stillFrom(view, R, H, { x: 0, y: 0 }, o);
    s.sig = (view.map ? stillSig(view.map) : '') + (o.cut ? '+' : ''); s.kind = o.gm ? 'gm' : 'live'; s.redo = !!o.gm;
    s.grid = gridOf(view, R, s.raw);
    stats.captures++;
    return s;
  }
  // the grid of the floor left, on its own: it fades out at the start of the move (only the floor you stand on has one)
  function gridOf(view, R, raw) {
    const el = view.cv && view.cv.grid && view.cv.grid.el;
    if (!el || !el.isConnected || !el.width || !el.height) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.01) return null;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null;
    const c = document.createElement('canvas'); c.className = 'fl-pic'; c.width = raw.width; c.height = raw.height;
    const sx = c.width / R.width; const sy = c.height / R.height; const g = c.getContext('2d');
    g.globalAlpha = Math.min(1, Number(cs.opacity) || 1);
    try { g.drawImage(el, (r.left - R.left) * sx, (r.top - R.top) * sy, r.width * sx, r.height * sy); } catch { return null; }
    return c;
  }
  // the picture of a still d floors deep: dimmed and blurred into it once (depth 0: the still itself); at half its pixels
  // where the blur hides them anyway
  function picAt(s, d, L) {
    if (d <= 0) return s.raw;
    const key = `${d}|${L.dim}|${L.blur}`;
    let c = s.baked.get(key);
    if (c) return c;
    const q = s.raw.width / s.rect.w; // (the still's pixels per screen pixel)
    const k = L.blur * Math.sqrt(d) >= 1 ? 0.5 : 1;
    c = document.createElement('canvas'); c.className = 'fl-pic';
    c.width = Math.max(2, Math.round(s.raw.width * k)); c.height = Math.max(2, Math.round(s.raw.height * k));
    const g = c.getContext('2d'); const b = L.blur * Math.sqrt(d) * q * k;
    g.filter = `brightness(${Math.pow(1 - L.dim, d)})${b > 0.05 ? ` blur(${Math.round(b * 100) / 100}px)` : ''}`;
    g.drawImage(s.raw, 0, 0, c.width, c.height); g.filter = 'none';
    s.baked.set(key, c); stats.bakes++;
    return c;
  }
  function freeStill(s) { for (const c of [s.raw, s.grid, ...s.baked.values()]) if (c && c.width) { c.width = 0; c.height = 0; } s.baked.clear(); }
  function place(c, s) { Object.assign(c.style, { left: `${s.rect.x}px`, top: `${s.rect.y}px`, width: `${s.rect.w}px`, height: `${s.rect.h}px`, opacity: '' }); }
  // where a still's picture goes: from where its map lay under the camera it was taken with (P) to where it lies now (v1)
  // under the camera now (c1); in the host's pixels
  function poseXf(P, v1, c1) {
    const v0 = P.v; const c0 = P.c; const ppi = P.ppi;
    const k = ((v1.zoom || 1) * c1.s) / ((v0.zoom || 1) * (c0.s || 1));
    const x = c1.tx + v1.x * ppi * c1.s - k * (c0.tx + v0.x * ppi * c0.s);
    const y = c1.ty + v1.y * ppi * c1.s - k * (c0.ty + v0.y * ppi * c0.s);
    return Math.abs(k - 1) < 1e-6 && Math.abs(x) < 0.01 && Math.abs(y) < 0.01 ? '' : `translate(${x}px, ${y}px) scale(${k})`;
  }

  class Stack {
    // host: the element the live view fills (the TV's stage, the GM screen's map area); the stack goes first in it
    constructor(host) {
      this.host = host;
      this.el = document.createElement('div'); this.el.className = 'fl-stack';
      host.prepend(this.el);
      this.floors = []; // (the floors below the one you stand on, nearest first: { id, map, depth, cut, ownV, el, layer: { still, pose, pic } })
      this.stills = new Map(); // (mapId -> its still)
      this.flyers = new Set(); // (a floor in a move outside the stack: the floor left going down, the one arrived at going up)
      this.L = lookOf({}); this.lookSig = ''; this.cam = null; this.origin = '50% 50%'; this.on = false;
      this.queue = []; this.busy = false; this.run = null; this.hidden = []; this.alive = true; this.aligned = false;
      // (the window made bigger or smaller: a still that no longer fills it is made again)
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => { clearTimeout(this.camT); this.camT = setTimeout(() => this.camRest(), 700); }).observe(host);
    }
    get mapId() { return this.floors[0] ? this.floors[0].id : null; }
    // below: { map, look, deeper } as the state gives it (the floor right below, the stack's look, the floors deeper);
    // cam: the camera of the floor you stand on; upV: where that floor lies on the table (a drag of the table's frame
    // moves the whole stack: follow)
    set(below, viewInfo, cam, upV) {
      this.args = [below, viewInfo, cam, upV];
      const maps = below && below.map ? [below.map, ...(below.deeper || [])].filter((m) => m && m.id) : [];
      if (viewInfo) this.viewInfo = viewInfo;
      if (below && below.look) this.look(below.look);
      if (cam) this.cam = { s: cam.s, tx: cam.tx, ty: cam.ty };
      this.upV = upV ? { ...upV } : null; this.lastV = this.upV;
      for (const m of maps) this.maps().set(m.id, m);
      if (this.run) { this.pendingArgs = this.args; return; } // (a move runs: the state is taken at its end)
      this.on = maps.length > 0;
      const ids = maps.map((m) => m.id);
      for (const r of this.floors) if (!ids.includes(r.id)) this.drop(r, true);
      let moved = false;
      this.floors = maps.map((m, i) => {
        const r = this.floors.find((x) => x.id === m.id) || this.record(m.id);
        if (r.layer && r.depth !== i + 1) moved = true;
        r.map = m; r.depth = i + 1; r.cut = i < maps.length - 1; r.ownV = m.view ? { ...m.view } : null;
        return r;
      });
      { const want = this.floors.map((r) => r.el).reverse(); const now = [...this.el.children].filter((e) => e.classList.contains('fl-floor')); // (the deepest first; moved only when out of order: a move in the DOM ends a fade)
        if (want.length !== now.length || want.some((e, i) => e !== now[i])) for (const e of want) this.el.append(e); }
      if (moved && !calm()) this.ease(); // (a floor one step deeper or nearer outside a move: it eases there)
      for (const r of this.floors) { this.want(r); this.show(r); }
      this.sortQueue();
      this.follow();
      this.prebake(); this.kick(); this.trim(); // (audit FLOOR-9: a stack left lets its stills go)
    }
    maps() { return this.mapsById || (this.mapsById = new Map()); }
    record(id) {
      const el = document.createElement('div'); el.className = 'fl-floor'; el.style.transformOrigin = this.origin;
      return { id, map: null, depth: 1, cut: false, ownV: null, el, layer: null };
    }
    still(id) { const s = this.stills.get(id); if (s) s.used = performance.now(); return s || null; }
    // a still made afresh when there is none, or the map changed (the old one stays until the new one is in)
    want(r) {
      const s = this.stills.get(r.id);
      const sig = r.map ? stillSig(r.map) + (r.cut ? '+' : '') : '';
      if (s && (!r.layer || r.layer.still !== s) && (!r.layer || s.sig === sig)) this.swap(r, s, !!r.layer);
      if ((!s || s.sig !== sig || s.redo) && !this.queue.includes(r.id)) this.queue.push(r.id);
    }
    sortQueue() {
      const rank = (id) => { const r = this.floors.find((x) => x.id === id); if (!r) return 999; const s = this.stills.get(id); const fresh = s && r.map && s.sig === stillSig(r.map) + (r.cut ? '+' : ''); return (!r.layer ? 0 : !fresh ? 100 : 200) + r.depth; };
      this.queue = this.queue.filter((id) => this.floors.some((x) => x.id === id)).sort((a, b) => rank(a) - rank(b));
    }
    layerOf(s, d) {
      const pose = document.createElement('div'); pose.className = 'fl-pose';
      const pic = picAt(s, d, this.L); place(pic, s); pose.append(pic);
      return { still: s, pose, pic };
    }
    depthOf(r) { return this.aligned && r === this.floors[0] ? 0 : r.depth; }
    // the floor's picture for its depth, and its size (instant: a look in the hand, a floor made)
    show(r) {
      r.el.style.transformOrigin = this.origin;
      r.el.style.transform = `scale(${Math.pow(1 - this.L.small, this.aligned && r === this.floors[0] ? 0 : r.depth)})`;
      r.el.style.opacity = this.aligned && r !== this.floors[0] ? '0' : '';
      if (!r.layer) return;
      const c = picAt(r.layer.still, this.depthOf(r), this.L);
      if (c !== r.layer.pic) { r.layer.pic.remove(); place(c, r.layer.still); r.layer.pose.append(c); r.layer.pic = c; }
    }
    // a new still of a floor: fading in (over the one before, if it had one), or at once
    swap(r, s, fade = true) {
      const old = r.layer;
      r.layer = this.layerOf(s, this.depthOf(r)); r.el.append(r.layer.pose);
      this.posit(r.layer, r.ownV);
      if (fade && !calm()) {
        const a = r.layer.pose.animate({ opacity: [0, 1] }, { duration: SWAP_MS, easing: 'linear' });
        if (old) a.finished.then(() => old.pose.remove(), () => old.pose.remove());
      } else if (old) old.pose.remove();
    }
    drop(r, fade) {
      if (fade && r.el.isConnected && !calm()) { const a = r.el.animate({ opacity: [Number(getComputedStyle(r.el).opacity) || 1, 0] }, { duration: 250, fill: 'forwards' }); a.finished.then(() => r.el.remove(), () => r.el.remove()); } else r.el.remove();
    }
    // the pictures where their floors lie now: the camera of the floor you stand on (cam), and a drag of the table's
    // frame (stack: the whole stack moves with the floor you stand on until its own new place comes; the Map tool moves
    // that floor alone)
    follow(v, cam, stack) {
      if (stack !== undefined) this.stackPan = !!stack;
      if (cam) this.cam = { s: cam.s, tx: cam.tx, ty: cam.ty };
      if (v) this.lastV = { x: v.x, y: v.y, zoom: v.zoom };
      for (const r of this.floors) if (r.layer) this.posit(r.layer, r.ownV);
      for (const f of this.flyers) this.posit(f.layer, f.ownV, true);
    }
    posit(layer, ownV, still = false) {
      if (!layer || !this.cam) return;
      const u = this.upV; const w = this.lastV;
      const d = !still && u && w && this.stackPan && Math.abs((w.zoom || 1) - (u.zoom || 1)) < 1e-9 ? { x: w.x - u.x, y: w.y - u.y } : { x: 0, y: 0 };
      const w0 = ownV || layer.still.pose.v;
      layer.pose.style.transform = poseXf(layer.still.pose, { x: w0.x + d.x, y: w0.y + d.y, zoom: w0.zoom }, this.cam);
    }
    // the camera of the floor you stand on (the GM's own zoom and pan; the TV's fit), and the table's middle on the screen
    camera(cam, origin) {
      if (origin && origin !== this.origin) { this.origin = origin; for (const r of this.floors) r.el.style.transformOrigin = origin; for (const f of this.flyers) f.el.style.transformOrigin = origin; }
      if (!cam) return;
      const c = this.cam;
      if (c && c.s === cam.s && c.tx === cam.tx && c.ty === cam.ty) return;
      this.follow(null, cam);
      // a still taken at another zoom, or that no longer fills the screen, is made again once the camera rests
      clearTimeout(this.camT); this.camT = setTimeout(() => this.camRest(), 700);
    }
    camRest() {
      if (!this.cam || this.run) return;
      const H = this.host.getBoundingClientRect();
      for (const r of this.floors) {
        const s = r.layer && r.layer.still; if (!s) continue;
        const z = this.cam.s / (s.pose.c.s || 1);
        const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(r.layer.pose.style.transform || '');
        const [x, y, k] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 1];
        const covers = x + k * s.rect.x <= 1 && y + k * s.rect.y <= 1 && x + k * (s.rect.x + s.rect.w) >= H.width - 1 && y + k * (s.rect.y + s.rect.h) >= H.height - 1;
        // (audit FLOOR-10) a floor deeper than the next one is dimmed and blurred: made again for a zoom only when it is far
        // off (or no longer covers the screen), not on every zoom past the nearest floor's limits
        const far = r.depth > 1 ? z > 3 || z < 0.4 : z > 1.6 || z < 0.62;
        if ((far || !covers) && !this.queue.includes(r.id)) { s.redo = true; this.queue.push(r.id); }
      }
      this.kick();
    }
    look(L0) {
      const L = lookOf(L0); const sig = `${L.small},${L.dim},${L.blur}`;
      if (sig === this.lookSig) return;
      this.lookSig = sig; this.L = L; stats.look = `${L.dim},${L.blur}`;
      for (const s of this.stills.values()) for (const k of [...s.baked.keys()]) if (!k.endsWith(`|${L.dim}|${L.blur}`)) s.baked.delete(k);
      if (this.run) return; // (a move runs: it ends in the new look)
      cancelAnimationFrame(this.lookRaf); this.lookRaf = requestAnimationFrame(() => { if (this.run) return; for (const r of this.floors) this.show(r); this.prebake(); });
    }
    // (the Map tool moving or sizing the floor you stand on, on the GM screen) the floor below at full size and sharp, the
    // deeper ones away, to line the floors up; back to the stack's look once the hand is off
    align(on) {
      on = !!on && this.floors.length > 0 && !this.run;
      if (on === this.aligned) return;
      this.aligned = on;
      this.ease();
      for (const r of this.floors) this.show(r);
    }
    ease() { this.el.classList.add('fl-ease'); clearTimeout(this.easeT); this.easeT = setTimeout(() => this.el.classList.remove('fl-ease'), 400); }
    // the pictures of the next depth up and down, baked before a move needs them
    prebake() {
      clearTimeout(this.bakeT);
      const next = () => {
        if (this.run || !this.alive) return;
        for (const r of this.floors) {
          const s = r.layer && r.layer.still; if (!s) continue;
          for (const d of [r.depth + 1, r.depth - 1]) if (d >= 1 && !s.baked.has(`${d}|${this.L.dim}|${this.L.blur}`)) { picAt(s, d, this.L); this.bakeT = setTimeout(next, 30); return; }
        }
      };
      this.bakeT = setTimeout(next, 300);
    }
    trim() {
      const keep = new Set(this.floors.map((r) => r.id));
      const old = [...this.stills.entries()].filter(([id]) => !keep.has(id)).sort((a, b) => a[1].used - b[1].used);
      // (audit FLOOR-9) the stack's own stills and two more for a quick way back; a still let go gives its pixels back (a
      // moment later: it may still be fading out)
      while ((this.stills.size > KEEP || this.stills.size > keep.size + 2) && old.length) { const [id, s] = old.shift(); this.stills.delete(id); setTimeout(() => freeStill(s), 1500); }
      for (const [id, s] of this.stills) if (!keep.has(id)) s.baked.clear(); // (a floor not in the stack needs its still alone)
    }
    // ---- stills made afresh, one at a time, never during a move ----
    kick() {
      if (this.busy || !this.queue.length || !this.alive) return;
      clearTimeout(this.kickT); this.kickT = setTimeout(() => this.makeNext(), this.run ? 300 : 120);
    }
    async makeNext() {
      if (this.busy || !this.alive) return;
      if (this.run || moving.n) { this.kickT = setTimeout(() => this.makeNext(), 300); return; }
      { const H = this.host.getBoundingClientRect(); if (H.width < 50 || H.height < 50) { this.kickT = setTimeout(() => this.makeNext(), 1000); return; } } // (a screen not shown: later)
      const id = this.queue.shift();
      const r = id && this.floors.find((x) => x.id === id);
      if (!r || !r.map) { this.kick(); return; }
      this.busy = true;
      try {
        const s = await this.make(r);
        const now = this.floors.find((x) => x.id === id);
        if (s && this.alive && now) {
          this.stills.set(id, s); this.trim();
          const sig = now.map ? stillSig(now.map) + (now.cut ? '+' : '') : '';
          if (!this.run) this.swap(now, s, true); else this.queue.push(id);
          if (s.sig !== sig && !this.queue.includes(id)) this.queue.push(id); // (changed while it was made)
          this.prebake();
        }
      } catch (e) { stats.makeFailed = (stats.makeFailed || 0) + 1; stats.makeError = String(e && e.message || e); } finally { this.busy = false; }
      this.kick();
    }
    // a view of its own for this still, beyond the screen by the margin, at this camera; everything that floor shows
    // (its weather, mist, water, Rise, effects, lights), pictured once its picture and its Rise are there; then let go
    async make(r) {
      const t0 = performance.now();
      const map = r.map; const cut = r.cut; const sig = stillSig(map) + (cut ? '+' : '');
      const src = document.createElement('div'); src.className = 'fl-src';
      this.host.prepend(src);
      const v = new SceneView(src, { gm: false }); v.noTokFade = true;
      this.hidden.push(v);
      try {
        v.setQuality('medium'); v.setPlaying(true); // (its effects run while it gets ready: its weather spread, its Rise built)
        if (this.viewInfo) v.setView(this.viewInfo);
        const H0 = this.host.getBoundingClientRect(); const R0 = src.getBoundingClientRect();
        const ox = R0.left - H0.left; const oy = R0.top - H0.top;
        if (this.cam) v.setCamera({ s: this.cam.s, tx: this.cam.tx - ox, ty: this.cam.ty - oy });
        v.setMap(plain(map));
        hole(v, false);
        await v.whenReady(4000, true);
        const t1 = performance.now();
        while (performance.now() - t1 < 6000 && this.alive && !v.dead && !riseReady(v)) await sleep(100);
        while ((this.run || moving.n) && this.alive) await sleep(150); // (never during a move)
        await frames(2);
        if (!this.alive || v.dead) return null;
        const H = this.host.getBoundingClientRect(); const R = src.getBoundingClientRect();
        const s = stillFrom(v, R, H, { x: R.left - H.left, y: R.top - H.top }, { cut });
        s.sig = sig; s.kind = 'made';
        stats.made++; stats.makeMs += performance.now() - t0; stats.lastMake = Math.round(performance.now() - t0);
        return s;
      } finally {
        this.hidden = this.hidden.filter((x) => x !== v);
        v.destroy(); src.remove();
      }
    }
    // a fog change of a floor below (it came alone, not with a state): its still is made again
    fogOf(mapId) { const r = this.floors.find((x) => x.id === mapId); if (r && !this.queue.includes(mapId)) { this.queue.push(mapId); const s = this.stills.get(mapId); if (s) s.redo = true; this.kick(); } }
    views() { return this.hidden.filter((v) => !v.dead); }
    flyer(s, after, ownV) {
      const el = document.createElement('div'); el.className = 'fl-fly'; el.style.transformOrigin = this.origin;
      const layer = this.layerOf(s, 0); el.append(layer.pose);
      after.after(el);
      const f = { el, layer, ownV: ownV || s.pose.v };
      this.flyers.add(f); this.posit(layer, f.ownV, true);
      return f;
    }
    // ---- a move between floors ----
    // o: { up, from, to, left (the still of the floor left), look (the stack's), live (the wrapper of the floor arrived at),
    // after (the element the floor left goes over, going down), arrive (going up: a still of the floor arrived at, kept
    // from before), arriveV (where that floor lies), ready() (the floor arrived at shows itself whole) } → 'finished' or
    // 'cancelled'. Going up the floor left joins the stack on top and every floor goes one deeper; the floor arrived at
    // comes in from outside. Going down the floor left flies out over the rest; every floor comes one nearer, the one
    // you arrive on to full size and sharp, and the live floor fades in over it.
    async move(o) {
      if (this.run) this.run.cancel();
      const L = lookOf(o.look || {}); this.look(o.look || {});
      if (this.aligned) { this.aligned = false; for (const r of this.floors) this.show(r); }
      const quiet = calm(); const ms = moveMs(o.look);
      const opt = { duration: quiet ? Math.min(250, ms) : Math.max(1, ms), easing: quiet ? 'linear' : EASE, fill: 'forwards' };
      const sc = (d) => `scale(${Math.pow(1 - L.small, d)})`;
      const run = { anims: [], swaps: [], fly: [], extra: [], cancelled: false, cancel: null };
      this.run = run; moving.n++; stats.moves++;
      const live = o.live;
      const stop = () => { for (const a of run.anims) { try { a.cancel(); } catch { /* gone */ } } run.anims = []; };
      const end = () => { // (the end poses, at once: also when a newer move stops this one)
        for (const [r, from, to] of run.swaps) { from.remove(); to.style.opacity = ''; if (r.layer && r.layer.pic === from) r.layer.pic = to; }
        run.swaps = [];
        for (const r of this.floors) { r.el.style.transform = sc(r.depth); r.el.style.opacity = ''; }
        for (const e of run.extra) e.remove();
        run.extra = [];
        stop();
      };
      const finish = () => { moving.n = Math.max(0, moving.n - 1); if (this.run === run) this.run = null; };
      run.cancel = () => {
        if (run.cancelled) return; run.cancelled = true;
        end();
        for (const f of run.fly) { f.el.remove(); this.flyers.delete(f); }
        run.fly = [];
        if (live) live.style.opacity = '';
        if (!o.up && this.floors[0] && this.floors[0].id === o.to) { const r = this.floors.shift(); r.el.remove(); }
        this.on = this.floors.length > 0;
        finish();
      };
      const step = (r, d0, d1) => { // one floor from depth d0 to d1 (its depth is d1 already): its size, and the picture of the new depth fading in
        r.el.style.transformOrigin = this.origin;
        if (!quiet) run.anims.push(r.el.animate([{ transform: sc(d0) }, { transform: sc(d1) }], opt));
        else r.el.style.transform = sc(d1);
        if (!r.layer) return;
        const from = r.layer.pic; const to = picAt(r.layer.still, d1, L);
        if (to === from) return;
        place(to, r.layer.still); r.layer.pose.append(to);
        run.anims.push(to.animate({ opacity: [0, 1] }, opt));
        run.anims.push(from.animate([{ opacity: 1 }, { offset: 0.85, opacity: 1 }, { opacity: 0 }], opt)); // (under the new one till near the end: never see-through between them)
        run.swaps.push([r, from, to]);
      };
      // ---- the start pose, in this frame: the floor left stands where it stood, as a still ----
      let f = null; let near = null; let gridAt = null; // (gridAt: the pose the grid of the floor left goes on)
      if (o.up) {
        if (o.left) { // the floor left joins the stack on top
          this.stills.set(o.from, o.left); o.left.used = performance.now();
          const old = this.floors.find((x) => x.id === o.from); if (old) { this.floors = this.floors.filter((x) => x !== old); old.el.remove(); }
          const r = this.record(o.from); r.depth = 0; r.ownV = o.left.pose.v; r.cut = this.floors.length > 0;
          r.map = o.leftMap || this.maps().get(o.from) || null; if (r.map) this.maps().set(o.from, r.map);
          r.layer = this.layerOf(o.left, 0); r.el.append(r.layer.pose); r.el.style.transform = sc(0);
          this.el.append(r.el); this.posit(r.layer, r.ownV);
          this.floors.unshift(r); gridAt = r.layer.pose;
        }
        this.on = this.floors.length > 0;
        if (o.arrive && live) { f = this.flyer(o.arrive, live, o.arriveV); f.el.style.opacity = '0'; run.fly.push(f); }
        if (live) live.style.opacity = '0';
      } else {
        if (o.left) { this.stills.set(o.from, o.left); o.left.used = performance.now(); }
        if (o.left && o.after) { f = this.flyer(o.left, o.after); run.fly.push(f); gridAt = f.layer.pose; } // (the floor left, over everything)
        near = this.floors[0] && this.floors[0].id === o.to ? this.floors[0] : null;
        if (live) live.style.opacity = '0';
      }
      const grid = o.left && o.left.grid; if (o.left) o.left.grid = null;
      if (grid && gridAt) { place(grid, o.left); gridAt.append(grid); run.extra.push(grid); }
      // every floor's new depth, now: a move stopped half way (a newer one, before its wait is over) leaves them where they belong
      const plan = this.floors.map((r) => [r, r.depth, o.up ? r.depth + 1 : r.depth - 1]);
      for (const [r, , d1] of plan) r.depth = d1;
      if (o.wait) { await o.wait(); if (run.cancelled) return 'cancelled'; }
      // ---- the move ----
      if (grid && gridAt) run.anims.push(grid.animate({ opacity: [1, 0] }, { duration: Math.max(1, opt.duration * 0.4), easing: 'linear', fill: 'forwards' }));
      if (o.up) {
        for (const [r, d0, d1] of plan) step(r, d0, d1);
        const inEl = f ? f.el : live; // (the floor arrived at comes in from outside: its still where one is kept)
        if (inEl) { inEl.style.transformOrigin = this.origin; run.anims.push(inEl.animate(quiet ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `scale(${OUTSIDE})`, opacity: 0 }, { offset: 0.5, opacity: 1 }, { transform: 'scale(1)', opacity: 1 }], opt)); }
        if (f) f.el.style.opacity = ''; else if (live) live.style.opacity = '';
      } else {
        if (f) { f.el.style.transformOrigin = this.origin; run.anims.push(f.el.animate(quiet ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'scale(1)', opacity: 1 }, { offset: 0.5, opacity: 1 }, { transform: `scale(${OUTSIDE})`, opacity: 0 }], opt)); }
        if (live && !(near && near.layer)) { // (no still of the floor arrived at: it comes up itself)
          live.style.transformOrigin = this.origin;
          run.anims.push(live.animate(quiet ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: sc(1), opacity: 0 }, { offset: 0.4, opacity: 1 }, { transform: 'scale(1)', opacity: 1 }], opt));
          live.style.opacity = '';
        }
        for (const [r, d0, d1] of plan) step(r, d0, d1);
      }
      const how = await Promise.all(run.anims.map((a) => a.finished)).then(() => 'finished', () => 'cancelled');
      if (run.cancelled) return 'cancelled';
      end();
      for (const x of run.fly) if (x !== f || !o.up) { x.el.remove(); this.flyers.delete(x); }
      run.fly = o.up && f ? [f] : [];
      // ---- the floor arrived at, live, once it shows itself whole (at most READY_MS) ----
      const whole = async () => { const t0 = performance.now(); while (!run.cancelled && performance.now() - t0 < READY_MS && o.ready && !o.ready()) await sleep(50); await frames(2); };
      const fade = async (el, a, b) => { const x = el.animate({ opacity: [a, b] }, { duration: quiet ? 150 : LIVE_MS, easing: quiet ? 'linear' : LIVE_EASE, fill: 'forwards' }); run.anims.push(x); await x.finished.catch(() => {}); };
      if (o.up && f && live) { // the live floor fades in under its still (its grid and what lies beyond its picture come softly);
        // the still goes once the live one is whole and half in: its effects come to life
        const dur = quiet ? 150 : LIVE_MS;
        const inLive = live.animate({ opacity: [0, 1] }, { duration: dur, easing: quiet ? 'linear' : LIVE_EASE, fill: 'forwards' }); run.anims.push(inLive);
        live.style.opacity = '';
        const half = sleep(dur / 2);
        await whole(); if (run.cancelled) return 'cancelled';
        await half; if (run.cancelled) return 'cancelled';
        await fade(f.el, 1, 0); if (run.cancelled) return 'cancelled';
      } else if (!o.up && near && near.layer && live) { // the live floor over its still, once it is whole
        await whole(); if (run.cancelled) return 'cancelled';
        await fade(live, 0, 1); if (run.cancelled) return 'cancelled';
      }
      if (!o.up && near && this.floors[0] === near) { this.floors.shift(); near.el.remove(); } // (live now; its still is kept)
      for (const x of run.fly) { x.el.remove(); this.flyers.delete(x); }
      run.fly = [];
      if (live) live.style.opacity = '';
      stop();
      this.on = this.floors.length > 0;
      finish();
      if (this.pendingArgs) { const a = this.pendingArgs; this.pendingArgs = null; this.set(...a); } // (a state that came during the move)
      else { for (const r of this.floors) this.show(r); this.prebake(); this.kick(); }
      this.trim();
      return how;
    }
    // a move still running stops at its end pose: before the floor on the screen is pictured (mid-move it is scaled, and
    // its still would keep that size)
    halt() { if (this.run) this.run.cancel(); }
    destroy() { this.alive = false; if (this.run) this.run.cancel(); clearTimeout(this.kickT); clearTimeout(this.camT); clearTimeout(this.bakeT); this.el.remove(); this.stills.clear(); }
  }


  // ---- the hole: the upper view's own backdrop and full-screen layers leave the see-through parts of its picture open ----
  const HOLE_KEYS = ['veil', 'light', 'glow', 'sun', 'dv', 'wet', 'atmo']; // (14 Dec 2026, Glinn: the grid is not cut at the hole by itself; the Grid tool's Erase does that by hand)
  // (batch 2, M11) the mask is a small alpha-only copy of the picture (at most 1024 px long, an object URL), made once
  // per picture and let go of when no view uses it any more: not the full map picture on 8 canvases. At 4K it is
  // scaled up about 3.5 times with smoothing: the hole's edge gets softer, it does not step
  const MASK_MAX = 1024;
  const masks = new Map(); // url -> { url (object URL or null while it is made), users: Set }
  function maskFor(img, sv) {
    const src = img.currentSrc || img.src;
    for (const [k, x] of masks) { for (const v of x.users) if (v.dead) x.users.delete(v); if (!x.users.size && k !== src) { if (x.url && x.url.startsWith('blob:')) URL.revokeObjectURL(x.url); masks.delete(k); } } // (views gone)
    let m = masks.get(src);
    if (!m) {
      m = { url: null, users: new Set() }; masks.set(src, m);
      const k = Math.min(1, MASK_MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      const tell = () => { for (const v of m.users) { v.holeSig = ''; if (v.holeAgain) v.holeAgain(); } };
      const from = (pic) => {
        try {
          g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, c.width, c.height);
          g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); // (only the alpha counts)
          c.toBlob((b) => { if (!b || masks.get(src) !== m) return; m.url = URL.createObjectURL(b); tell(); }, 'image/png');
        } catch { m.url = src; tell(); } // (a picture that cannot be read back: the picture itself)
      };
      // (15 Dec 2026, night: a big map picture drawn small here, in one go, held the screen for a second and more: the
      // small copy is made beside the screen's own work, and the mask from that)
      const sm = smallOf(img);
      if (sm && !sm.bm && !sm.failed) sm.p.then(() => { if (masks.get(src) === m) from(sm.bm || img); });
      else from((sm && sm.bm) || img);
    }
    if (sv.holeSrc !== src) { maskDrop(sv); sv.holeSrc = src; }
    m.users.add(sv);
    return m.url;
  }
  function maskDrop(sv) {
    const m = sv.holeSrc && masks.get(sv.holeSrc);
    if (m) { m.users.delete(sv); if (!m.users.size) { if (m.url && m.url.startsWith('blob:')) URL.revokeObjectURL(m.url); masks.delete(sv.holeSrc); } }
    sv.holeSrc = null;
  }
  function hole(sv, on) {
    if (!sv || !sv.world) return;
    const els = [...HOLE_KEYS.map((k) => sv.cv[k] && sv.cv[k].el), sv.fogEl].filter(Boolean);
    const img = on && sv.bgNode && sv.bgNode.kind === 'image' && sv.bgNode.el && sv.bgNode.el.naturalWidth ? sv.bgNode.el : null;
    sv.world.classList.toggle('fl-holed', !!on);
    if (!img) {
      if (sv.holeSig) { for (const el of els) { el.style.webkitMaskImage = ''; el.style.maskImage = ''; } sv.holeSig = ''; }
      if (sv.holeSrc) maskDrop(sv);
      return;
    }
    sv.holeAgain = () => hole(sv, sv.world.classList.contains('fl-holed'));
    // (the picture itself for the moment its small mask takes; a big one not: as the mask of eight layers it held the screen)
    const url = maskFor(img, sv) || (Math.max(img.naturalWidth, img.naturalHeight) > SMALL_MAX ? null : img.currentSrc || img.src);
    if (!url) return;
    const P = img.getBoundingClientRect();
    const R = (x) => Math.round(x); // (whole pixels: a layer being scaled does not make a new signature every frame)
    const parts = els.map((el) => {
      const r = el.getBoundingClientRect();
      const kx = r.width / (el.offsetWidth || 1) || 1; const ky = r.height / (el.offsetHeight || 1) || 1;
      return [el, `${R((P.left - r.left) / kx)}px ${R((P.top - r.top) / ky)}px`, `${R(P.width / kx)}px ${R(P.height / ky)}px`];
    });
    const sig = url + parts.map((p) => p[1] + p[2]).join('|');
    if (sig === sv.holeSig) return;
    sv.holeSig = sig;
    for (const [el, pos, size] of parts) {
      for (const pre of ['webkitMask', 'mask']) {
        el.style[`${pre}Image`] = `url("${url}")`;
        el.style[`${pre}Position`] = pos;
        el.style[`${pre}Size`] = size;
        el.style[`${pre}Repeat`] = 'no-repeat';
      }
    }
  }

  // the view's engine shows its Rise (or it has none): a floor's still can give way to it
  function riseReady(v) {
    const m = v && v.map;
    if (!m || v.dead || v.livingDead || typeof v.livingOn !== 'function' || !v.livingOn() || !v.anyRise(m)) return true;
    const st = v.stats && v.stats.living;
    return !!(st && st.on && st.drop && (!v.bothDrop(m) || st.drop.both));
  }

  return { Stack, capture, hole, stats, moving, calm, MOVE_MS, moveMs, riseReady, stillSig };
})();
