// The NET on a map view (6 Dec 2026, Cyberpunk RED). SceneView keeps one NetView once a jack-in point has a runner
// (setNet). It draws:
//   - netrun-gl.js's layer under the tokens on the runner's turn: the map as the floor shows it, growing from the
//     jack-in point when the runner jacks in or goes down a floor (the floor before tears first)
//   - a canvas above the light: the glow at the jack-in point and the cable from the runner's token (always while
//     jacked in); on the runner's turn the floor's content: a texture stretched over the floor near the point
//     (Password, File, Control Node), the Black ICE as a figure of red shards (idle, and shattering when broken), the
//     Control Node's data lines to what it controls
//   - on the runner's turn the map's walls as neon lines in the floor's colour, data running along them (faster
//     deeper); on the last floor they are nearly gone, a slow pulse going out from the jack-in point shows them now
//     and then. Doors are gaps between brackets (an open one glows), secret doors look like wall. The map's lights
//     are data nodes. The runner's token gets a ring, the other tokens fade (TV only)
//   - from floor 3 now and then a glitch, as if someone were watching the runner and hacking back: the map tears and
//     flashes red bars, the walls tear and split, a red reticle on the runner. More often deeper
//   - the floor indicator on both long sides of the table
// 7 Dec 2026 (Glinn, after testing): every floor by its number (NETRUN.look). On floors 1-4 the NET is a bubble round
// the point and the runner; walls outside it dim. Closed doors and security devices (cameras, turrets, sensors) red,
// brighter deeper; circuit traces from the point to the objects; pings from the objects on 2-5; the other tokens
// ringed in the floor's colour, the players' with a green chevron; 8 breathes red; 9-11 a pulse shows what is there;
// 12 a heartbeat and, now and then, a skull hidden in the dark
// 7 Dec 2026, second round (Glinn): the bubble twice as big with a long soft edge, and the map outside it untouched
// (its light and weather stay, tokens there are not dimmed, no walls drawn). The colour changes part by part: this
// file numbers the grid's squares (cellsFor) and each wall. From floor 7 glitch squares (gone, pushed, burnt out; the
// same squares are cut out of the walls here). 10-12: flowing shapes (NetGL.flowShow says where), on 12 three skulls
// that come and go inside them (skullsFor). The pulse and the heartbeat rings are gone
// 7 Dec 2026, third round (Glinn, after testing): strict rules. The table sees a line only to what a Control Node the
// runner knows of runs (drawNet: right angles, each line its own lane), and a Security marker only once it is linked
// so. 8 no alarm; 10 the squares change unevenly and a third of the screen freezes now and then; 11 tears; 12 the
// shapes drift faster, error messages, bigger skulls, a ring now and then shows more of the map
// 6 Dec 2026 (Glinn: "a pulse that just extends the visuals instead of reloading them from the start"): a floor
// change no longer tears the floor before and grows the new one from nothing. The NET stays; a ring goes out from the
// jack-in point, behind it the new floor (map, walls, objects, lights), ahead of it still the one before, and the
// bubble grows or shrinks from the size it has (ringNow). Only jacking in still grows from the point
// What the players may not know is never here: no REZ, no DV, no names of files; unknown floors are "?".
'use strict';

const NET_RING = 1400; const NET_RING_FAR = 2200; // (a floor change: how long the ring takes across a bubble; across the whole map)
const NET_WRAP = 600; // (the time handed to the graphics card and to canvas angles: seconds, wrapped; see CLAUDE.md)
const netTurns = (n) => (Math.PI * 2 * n) / NET_WRAP; // (audit YJ19: a rate of n whole turns in 600 s, so nothing jumps at the wrap)
const netEase = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const netHash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const netRgb = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const netHex = (s, d) => { const m = /^#?([0-9a-f]{6})$/i.exec(s || ''); if (!m) return d; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const netHot = (c) => [Math.min(255, c[0] + 120), Math.min(255, c[1] + 120), Math.min(255, c[2] + 120)];
const NET_DEEP = 5; // (from this floor the glitches come more often)
// a number 0..1 for a grid square (whole numbers in, so it is the same every frame and on every screen)
const netCell = (x, y, s) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

// a Black ICE's figure: shards (triangles) along the bones of its shape, in units of a grid square, facing right
function netFigure(shape, seed) {
  const B = {
    hound: [[-1.3, 0, 1.1, -0.1, 0.42], [1.1, -0.1, 1.75, -0.55, 0.3], [1.75, -0.55, 2.2, -0.35, 0.18], [-0.9, 0.15, -1.2, 1.05, 0.16], [-0.5, 0.15, -0.35, 1.05, 0.16], [0.6, 0.1, 0.45, 1.05, 0.16], [0.95, 0.05, 1.15, 1.0, 0.16], [-1.3, -0.05, -2.0, -0.6, 0.1]],
    serpent: (() => { const b = []; let px = -2.2; let py = 0.6; for (let i = 1; i <= 10; i++) { const x = -2.2 + i * 0.42; const y = 0.6 * Math.cos(i * 0.75) - 0.06 * i; b.push([px, py, x, y, 0.34 - i * 0.012]); px = x; py = y; } b.push([px, py, px + 0.6, py - 0.25, 0.28]); return b; })(),
    giant: [[0, -0.9, 0, 0.5, 0.5], [0, -0.9, 0, -1.55, 0.28], [-0.5, -0.75, -1.05, 0.25, 0.17], [0.5, -0.75, 1.1, 0.2, 0.17], [-0.25, 0.5, -0.4, 1.55, 0.2], [0.25, 0.5, 0.45, 1.55, 0.2], [-1.05, 0.25, -1.25, 0.6, 0.15], [1.1, 0.2, 1.35, 0.55, 0.15]],
    swarm: null,
  }[shape];
  const out = []; let k = seed;
  const rnd = () => netHash(k++);
  if (!B) { // a swarm: small shards round a middle
    for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2; const r = 0.3 + rnd() * 1.4; out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.8, s: 0.16 + rnd() * 0.14, a: rnd() * 6.28, orbit: 0.3 + rnd() * 0.7, r, a0: a }); }
    return { shards: out, eyes: [], h: 1.8 };
  }
  for (const [x1, y1, x2, y2, w] of B) {
    const len = Math.hypot(x2 - x1, y2 - y1); const n = Math.max(2, Math.round(len / (w * 0.9)));
    for (let i = 0; i < n; i++) { const t = (i + rnd() * 0.6) / n; out.push({ x: x1 + (x2 - x1) * t + (rnd() - 0.5) * w * 0.8, y: y1 + (y2 - y1) * t + (rnd() - 0.5) * w * 0.8, s: w * (0.9 + rnd() * 0.7), a: rnd() * 6.28 }); }
  }
  const head = B[shape === 'giant' ? 1 : shape === 'serpent' ? B.length - 1 : 1];
  const hx = shape === 'giant' ? head[2] : head[2]; const hy = shape === 'giant' ? head[3] + 0.15 : head[3];
  return { shards: out, eyes: shape === 'giant' ? [[hx - 0.1, hy], [hx + 0.1, hy]] : [[hx - 0.12, hy - 0.05]], h: 3 };
}

class NetView {
  constructor(sv) {
    this.sv = sv; this.info = null; this.st = new Map(); this.outs = new Map(); this.figs = new Map();
    this.gl = null; this.glDead = false; this.c2 = null; this.ind = null; this.indSig = '';
    this.stats = { on: false, active: false, floor: 0, n: 0, gl: 'off', drawn: 0, ice: null, lines: 0, texture: null, cable: false, hidden: false, walls: 0, doors: 0, packets: 0, lights: 0, carried: 0, areas: 0, fade: 1, glitch: 0, glitches: 0, runner: null };
    this.gKey = ''; this.gEv = null; this.gNext = 0;
    this.pk = 0; this.pkAt = 0; this.wc = null; this.runEl = null;
    this.cells = null; this.cellsAt = 0; this.sk = []; this.skKey = ''; this.dimmed = new Set(); this.maskSig = ''; this.flowNow = null;
    this.pulseNow = null; this.frz = null; this.errs = []; this.errAt = 0;
  }
  // what main.js sends: { mapId, jacks: [{ id, x, y, runner, floor, n, floors, active, since, at }], outs }
  set(info) {
    const sv = this.sv;
    this.info = info && sv.map && info.mapId === sv.map.id ? info : null;
    const now = Date.now();
    const seen = new Set();
    for (const j of (this.info && this.info.jacks) || []) {
      seen.add(j.id);
      let s = this.st.get(j.id);
      if (!s) { s = { floor: j.floor, at: j.at, from: null, act: !!j.active, actAt: now - 5000, n: j.n, map: sv.map.id }; this.st.set(j.id, s); if (now - j.at < 2000) s.from = null; }
      if (j.at !== s.at) { s.from = s.floor && j.at !== j.since ? NETRUN.look(s.floor, s.n) : null; s.at = j.at; }
      if (!!j.active !== s.act) { s.act = !!j.active; s.actAt = now; }
      s.floor = j.floor; s.n = j.n; s.last = j;
    }
    for (const id of [...this.st.keys()]) if (!seen.has(id)) { const s = this.st.get(id); this.outs.set(id, { at: now, map: s.map, x: s.last ? s.last.x : 0, y: s.last ? s.last.y : 0 }); this.st.delete(id); }
    this.renderIndicator();
    if (this.st.size && !this.activeJack()) this.warmSoon();
  }
  // (audit YJ8) the NET stalled the TV once as it began to grow (two frames over 34 ms): its graphics layer, its shader
  // and the map picture's upload and analysis were made on the first Netspace frame. They are made as soon as a jack-in
  // point is on the map, while nothing of the NET shows yet, when the window has a moment
  warmSoon() {
    if (this.warmT || this.glDead) return;
    const go = () => {
      this.warmT = 0;
      const sv = this.sv; const m = sv.map;
      if (sv.dead || !this.st.size || !m || !m.bg || !sv.bgNode) return;
      const g0 = this.glLayer(); if (!g0) return;
      this.fit(g0); this.fit(this.canvas2d());
      const el = sv.bgNode.el;
      g0.L.source(m.bg.kind === 'video' && el && el.tagName === 'VIDEO' ? { key: `v:${m.bg.url}`, video: el } : { key: m.bg.url, url: m.bg.url });
      this.stats.warm = (this.stats.warm || 0) + 1; sv.stats.net = this.stats; // (the self-test reads it before any frame is drawn)
    };
    this.warmT = typeof requestIdleCallback === 'function' ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 200);
  }
  // something moves: a runner jacked in, or one just jacked out
  moving() {
    const now = Date.now(); for (const [id, o] of this.outs) if (now - o.at > 1500) this.outs.delete(id);
    const on = this.st.size > 0 || this.outs.size > 0;
    if (!on && !this.cleared) { this.cleared = true; this.clearDrawn(); } // (the last frame drawn does not stay)
    if (on) this.cleared = false;
    return on;
  }
  // (audit 25 Dec 2026: for a GM screen that stands still) something of the NET is on its way: a runner in or out, the turn, a floor, a broken Black ICE
  changing() {
    const now = Date.now(); const near = (t0, ms) => !!t0 && now - t0 < ms;
    for (const s of this.st.values()) if (near(s.actAt, 1000) || (s.act && s.last && (near(s.last.at, 2400) || (s.last.floors || []).some((f) => near(f.deadAt, 1700))))) return true;
    for (const o of this.outs.values()) if (near(o.at, 1500)) return true;
    return false;
  }
  activeJack() { for (const s of this.st.values()) if (s.act || Date.now() - s.actAt < 600) return s; return null; }

  canvas2d() {
    if (this.c2) return this.c2;
    const el = document.createElement('canvas'); el.className = 'sv-canvas sv-net2';
    this.sv.world.insertBefore(el, this.sv.cv.spell.el.nextSibling);
    this.c2 = { el, ctx: el.getContext('2d'), res: 1 }; this.sv.sizeTrees(this.c2);
    return this.c2;
  }
  glLayer() {
    if (this.gl || this.glDead) return this.gl;
    if (typeof NetGL !== 'object') { this.glDead = true; return null; }
    const el = document.createElement('canvas'); el.className = 'sv-canvas sv-netgl';
    const gone = () => { const g = this.gl; if (!g || g.L !== L) return; g.L.destroy(); g.el.remove(); this.gl = null; this.sv.redrawSoon(); };
    const L = NetGL.layer(el, () => this.sv.redrawSoon(), gone);
    if (!L) { this.glDead = true; return null; }
    this.sv.world.insertBefore(el, this.sv.mapB);
    this.gl = { el, L, res: 1 }; this.sv.sizeTrees(this.gl);
    return this.gl;
  }
  fit(c) { const sv = this.sv; const sig = `${sv.rectSig}|${sv.cam.s}`; if (c.sig !== sig) { c.sig = sig; sv.sizeTrees(c); } }

  draw(tAbs) {
    const sv = this.sv; const m = sv.map;
    const st = this.stats; st.drawn++;
    const t = ((tAbs % NET_WRAP) + NET_WRAP) % NET_WRAP;
    const act = this.activeJack();
    const j = act ? act.last : null;
    const now = Date.now();
    // ---- the NET on the map (the runner's turn) ----
    let alpha = 0;
    if (act) alpha = act.act ? netEase((now - act.actAt) / 500) : 1 - netEase((now - act.actAt) / 500);
    st.on = this.st.size > 0; st.active = !!(act && act.act); st.floor = j ? j.floor : 0; st.n = j ? j.n : 0;
    const p = sv.bgPlacement();
    this.ringNow = null; let placed = false;
    const hide = alpha > 0.4;
    if (hide !== st.hidden) { st.hidden = hide; sv.root.classList.toggle('sv-net-on', hide); }
    this.markRunner(hide && j ? j.runner : null);
    const gl = j && alpha > 0 ? this.glitch(j, now) : 0; st.glitch = Math.round(gl * 100) / 100;
    if (alpha > 0 && j && p && sv.bgNode && m.bg) {
      const g0 = this.glLayer();
      if (g0) {
        this.fit(g0);
        const el = sv.bgNode.el;
        g0.L.source(m.bg.kind === 'video' && el && el.tagName === 'VIDEO' ? { key: `v:${m.bg.url}`, video: el } : { key: m.bg.url, url: m.bg.url });
        const v = sv.v; const k = sv.ppi * v.zoom * g0.res; const R = g0.rect;
        const L = NETRUN.look(j.floor, j.n);
        const g = m.grid && m.grid.size > 0 ? m.grid.size : 1;
        const diag = Math.hypot(p.w, p.h);
        const radOf = (x) => (x.zone >= 99 ? diag * 1.5 : x.zone * g);
        const look = L; let rad = radOf(L); let burst = 0; let angry = 0;
        const far = Math.hypot(j.x - (p.x + p.w / 2), j.y - (p.y + p.h / 2)) + diag / 2 + 6 * g; // (past the picture's farthest corner, whichever way it is turned)
        const u = (now - j.at) / (act.from && (act.from.zone >= 99 || L.zone >= 99) ? NET_RING_FAR : NET_RING);
        if (u < 1) {
          if (act.from) {
            // the ring runs out fast and slows; the bubble's edge goes with it when it grows, and eases in when it shrinks
            const e = u * (2 - u); const r0 = Math.min(radOf(act.from), far); const r1 = Math.min(rad, far);
            const rr = e * (Math.max(r0, r1) + 2 * g);
            if (!(act.from.zone >= 99 && L.zone >= 99)) rad = r1 >= r0 ? Math.max(r0, Math.min(rad, rr + 5 * g)) : r0 + (r1 - r0) * netEase(u); // (whole map to whole map: only the look changes)
            this.ringNow = { look: act.from, r: rr, w: 0.9 * g, glow: Math.min(1, (1 - u) / 0.3) };
          } else rad = radOf(L) * netEase(u); // (jacked in: the NET grows from the point)
        }
        if (gl > 0) { burst = Math.max(burst, 0.6 * gl); angry = 70 * gl; } // (a glitch: the map tears)
        if (L.tear && netHash(Math.floor(t * 2.2) + 0.3) > 0.5) burst = Math.max(burst, L.tear * (0.45 + 0.55 * netHash(Math.floor(t * 9) + 3.1))); // (11: it tears again and again)
        if (act.act && now - act.actAt < 900) rad *= netEase((now - act.actAt) / 900); // (the runner's turn comes: the NET grows from the point)
        const tok = sv.token(j.runner); const rx = tok ? tok.x : j.x; const ry = tok ? tok.y : j.y;
        this.zoneNow = { all: L.zone >= 99 && rad >= diag, rad, jx: j.x, jy: j.y, rx, ry, g }; placed = true;
        this.flowNow = L.flow ? { share: L.flow, t, n: L.drift } : null;
        const pulse = this.pulseNow = L.pulse ? this.pulseOf(g, t) : null;
        const cells = this.cellsFor(j, L, g, p, t, now);
        const skulls = this.skullsFor(j, L, g, p, t, now);
        const alarm = L.alarm ? L.alarm * (0.55 + 0.45 * Math.sin((t * Math.PI * 2) / 2)) : 0; // (floor 8: a red breath every 2 s)
        if (!sv.gm) sv.root.style.setProperty('--net-tok', L.f >= 11 ? '0.25' : '0.55');
        const ok = g0.L.frame({ k, E: (v.x * sv.ppi - R.x) * g0.res, F: (v.y * sv.ppi - R.y) * g0.res, turn: (sv.bgTurn() * Math.PI) / 180, cx: p.x + p.w / 2, cy: p.y + p.h / 2, p, jx: j.x, jy: j.y, rx, ry, g, rad, t, look, burst, angry, alarm, cells, skulls, pulse, ring: this.ringNow, alpha: alpha * (sv.gm ? 0.92 : 1) });
        st.ring = this.ringNow ? Math.round((this.ringNow.r / g) * 10) / 10 : null; st.ringFrom = this.ringNow ? this.ringNow.look.f : null; st.passes = g0.L.passes || 0;
        st.strong = g0.L.strongShare ?? null; st.fine = g0.L.fine ? g0.L.fine.map((x) => Math.round(x * 1000) / 1000) : null; st.strongMs = g0.L.strongMs ?? null; st.alarm = Math.round(alarm * 100) / 100; st.flow = L.flow || 0; st.skulls = g0.L.skullsDrawn || 0; st.pulse = pulse ? Math.round(pulse.r / g * 10) / 10 : null; st.frozen = !!(this.frz && now < this.frz.until); st.gone = cells ? cells.gone : 0; st.pushed = cells ? cells.pushed : 0; st.second = cells ? Math.round(cells.second(L.sh) * 100) / 100 : 0;
        st.gl = ok ? 'on' : g0.L.state; st.rad = Math.round(rad * 100) / 100;
        if (ok && this.probe) st.px = this.probe.map((q) => { const d = { x: k * q.x + (v.x * sv.ppi - R.x) * g0.res, y: k * q.y + (v.y * sv.ppi - R.y) * g0.res }; return g0.L.read(d.x, d.y); });
      }
    } else if (this.gl && this.gl.L.drawn) { this.gl.L.clear(); st.gl = 'off'; }
    // ---- the canvas above the light ----
    const c = this.canvas2d(); this.fit(c);
    const ctx = c.ctx; const W = c.el.width; const H = c.el.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
    const v = sv.v; const k = sv.ppi * v.zoom * c.res; const R = c.rect;
    ctx.setTransform(k, 0, 0, k, (v.x * sv.ppi - R.x) * c.res, (v.y * sv.ppi - R.y) * c.res);
    const g = m.grid && m.grid.size > 0 ? m.grid.size : 1;
    st.cable = false; st.ice = null; st.lines = 0; st.texture = null; st.walls = 0; st.doors = 0; st.packets = 0; st.lights = 0; st.carried = 0; st.areas = 0;
    const dt = this.pkAt ? Math.min(0.1, Math.max(0, (now - this.pkAt) / 1000)) : 0; this.pkAt = now;
    if (j && alpha > 0) {
      // (audit 25 Dec 2026: on a map without a picture the bubble was the first floor's for good: worked out here each time the map's part above did not)
      // (the packets' way along the walls grows by the floor's speed each frame: never the time times a speed, see CLAUDE.md)
      this.pk = (this.pk + dt * (1.1 + 0.32 * j.floor)) % 36000;
      if (!placed) { const L0 = NETRUN.look(j.floor, j.n); const tk = sv.token(j.runner); this.zoneNow = { all: L0.zone >= 99, rad: L0.zone * g, jx: j.x, jy: j.y, rx: tk ? tk.x : j.x, ry: tk ? tk.y : j.y, g }; this.flowNow = L0.flow ? { share: L0.flow, t, n: L0.drift } : null; this.pulseNow = L0.pulse ? this.pulseOf(g, t) : null; }
      const layers = (jj) => { this.drawWalls(ctx, c, jj, g, t, alpha, gl); this.drawObjects(ctx, jj, g, t, alpha); this.drawLights(ctx, jj, g, t, alpha); };
      const RN = this.ringNow;
      if (RN) {
        // a floor change: the floor before outside the ring, the new one inside it. The walls of the floor before come
        // from the picture already kept of them (wcOld): nothing is drawn anew for it
        if (!this.wcOld) { this.wcOld = this.wc; this.wc = null; }
        const keep = this.wc; this.wc = this.wcOld;
        ctx.save(); ctx.beginPath(); ctx.rect(j.x - 1e5, j.y - 1e5, 2e5, 2e5); ctx.arc(j.x, j.y, RN.r, 0, Math.PI * 2); ctx.clip('evenodd'); layers({ ...j, floor: RN.look.f }); ctx.restore();
        this.wcOld = this.wc; this.wc = keep;
        st.lines = 0; st.packets = 0; st.lights = 0; st.carried = 0; // (counted once, for the new floor)
        ctx.save(); ctx.beginPath(); ctx.arc(j.x, j.y, RN.r, 0, Math.PI * 2); ctx.clip(); layers(j); ctx.restore();
      } else { this.wcOld = null; layers(j); }
      this.drawAreas(ctx, j, g, t, now, alpha);
      this.drawNet(ctx, j, g, t, alpha);
      this.cutGone(ctx, j, g); // (glitch squares: the walls and objects are gone there too)
      this.drawErrors(ctx, j, g, t, now, alpha);
    } else { this.wc = null; this.wcOld = null; this.zoneNow = null; this.flowNow = null; this.pulseNow = null; this.cells = null; this.sk = []; this.skKey = ''; this.errs = []; this.frz = null; }
    this.maskLayers(hide && j ? this.zoneNow : null);
    this.dimTokens(hide && j ? j.runner : null);
    for (const s of this.st.values()) this.drawPoint(ctx, s.last, g, t, s === act && s.act ? alpha : 0);
    for (const [, o] of this.outs) if (o.map === m.id) this.drawOut(ctx, o, g, (now - o.at) / 1500); // (audit 25 Dec 2026: not on another map the GM went on to)
    if (j && alpha > 0) { this.drawRunner(ctx, j, g, t, alpha, gl); this.drawFloor(ctx, act, j, g, t, now, alpha); }
  }

  // the runner's token keeps its own look; the others fade (on the TV, while the NET shows)
  markRunner(id) {
    const el = id && !this.sv.gm ? this.sv.root.querySelector(`.sv-token[data-id="${CSS.escape(id)}"]`) : null;
    if (el === this.runEl) return;
    if (this.runEl) this.runEl.classList.remove('sv-net-runner');
    if (el) el.classList.add('sv-net-runner');
    this.runEl = el;
  }
  // how much of an object at x, y the NET shows now: inside the bubble (floors 1-4; its edge 6 squares wide, as the
  // shader's), inside the flowing shapes (10-12)
  zoneAt(x, y) {
    const Z = this.zoneNow; if (!Z || Z.all) return 1;
    const d = Math.min(Math.hypot(x - Z.jx, y - Z.jy), Math.hypot(x - Z.rx, y - Z.ry)); const z = Math.max(0, Math.min(1, (Z.rad - d) / (6 * Z.g)));
    return z * z * (3 - 2 * z);
  }
  visAt(x, y) {
    const Z = this.zoneNow; if (!Z) return 1;
    const z = this.zoneAt(x, y); const F = this.flowNow;
    if (!F || typeof NetGL !== 'object') return z;
    return z * Math.max(0.18 + 0.82 * NetGL.flowShow((x - Z.jx) / Z.g, (y - Z.jy) / Z.g, F.share, F.t, F.n), this.ringAt(x, y));
  }
  // floor 12: often (every 6 s, not every time) a ring goes out from somewhere on the table and shows more of
  // the map as it passes
  pulseOf(g, t) {
    const P = 6; const cyc = Math.floor(t / P); const ph = (t / P) % 1; // (600 s is a whole number of beats)
    if (ph > 0.6 || netHash(cyc * 3.7 + 1.1) < 0.15) return null;
    const u = ph / 0.6; const T = this.sv.tableRectInMap();
    return { x: T.x + T.w * (0.15 + 0.7 * netHash(cyc * 1.3 + 5)), y: T.y + T.h * (0.15 + 0.7 * netHash(cyc * 2.9 + 8)), r: u * 24 * g, w: 3.5 * g, a: 0.9 * Math.pow(1 - u, 0.6) };
  }
  ringAt(x, y) { const P = this.pulseNow; if (!P) return 0; const d = Math.abs(Math.hypot(x - P.x, y - P.y) - P.r); return d >= P.w ? 0 : netEase(1 - d / P.w) * P.a; }
  // floor 10: now and then a third of the screen stands still for 2 s
  freezeOf(L, now) {
    if (!L.freeze) { this.frz = null; return null; }
    let F = this.frz; if (!F) F = this.frz = { next: now + 2500 + Math.random() * 3000, until: 0, n: 0 };
    if (now >= F.next) { const T = this.sv.tableRectInMap(); const i = Math.floor(Math.random() * 3); F.x0 = T.x + (T.w * i) / 3; F.x1 = F.x0 + T.w / 3; F.until = now + 2000; F.next = F.until + 3500 + Math.random() * 4500; F.n++; }
    this.stats.freezes = F.n;
    return now < F.until ? F : null;
  }
  // the grid's squares over the picture, numbered: g (0-254) which part a square belongs to (blocks of 3 squares, four
  // in ten of them split into single squares), so the colour can change part by part; r what a glitch does to it now
  // (0 nothing, 1 gone, 2 and 3 pushed right and left, 4 burnt out). Each block keeps its state for the floor's step,
  // every block on its own beat, so the squares crawl and never all change at once
  cellsFor(j, L, g, p, t, now) {
    const half = Math.hypot(p.w, p.h) / 2; const cx = p.x + p.w / 2; const cy = p.y + p.h / 2;
    const ox = Math.floor((cx - half - j.x) / g) - 1; const oy = Math.floor((cy - half - j.y) / g) - 1;
    const cols = Math.min(400, Math.ceil((2 * half) / g) + 3); const rows = cols;
    const key = `${ox},${oy},${cols}`;
    let C = this.cells;
    if (!C || C.key !== key) {
      const data = new Uint8Array(cols * rows * 4); const part = new Uint8Array(cols * rows);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const X = x + ox; const Y = y + oy; const bx = Math.floor(X / 3); const by = Math.floor(Y / 3);
        const h = netCell(bx, by, 3) < 0.4 ? netCell(X, Y, 2) : netCell(bx, by, 1);
        part[y * cols + x] = Math.min(254, Math.floor(h * 255)); data[(y * cols + x) * 4 + 1] = part[y * cols + x]; data[(y * cols + x) * 4 + 3] = 255;
      }
      const sorted = Uint8Array.from(part).sort();
      C = this.cells = { key, ox, oy, cols, rows, data, part, ver: 1, gone: 0, pushed: 0, at: 0, gl: -1,
        second: (sh) => { let n = 0; const lim = sh * 255; while (n < sorted.length && sorted[n] < lim) n++; return n / sorted.length; } };
    }
    const gl = L.gl || 0;
    if (gl !== C.gl || (gl > 0 && now - C.at > 90)) {
      C.at = now; C.gl = gl; let gone = 0; let pushed = 0; let changed = false; const d = C.data; const step = L.step || 1;
      // (10, 11: uneven. Each block has its own pace, slow ones and quick ones, and now and then they all change at once)
      const un = L.uneven > 0; const wild = un && netHash(Math.floor(t * 2.5) + 0.7) > 0.8 ? Math.floor(t * 12) : 0;
      const fz = this.freezeOf(L, now);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        let st = 0;
        if (fz) { const wx = j.x + (x + ox + 0.5) * g; if (wx >= fz.x0 && wx < fz.x1) { const s0 = d[(y * cols + x) * 4]; if (s0 === 1) gone++; else if (s0 === 2 || s0 === 3) pushed++; continue; } }
        if (gl > 0) {
          const X = x + ox; const Y = y + oy; const b2x = Math.floor(X / 2); const b2y = Math.floor(Y / 2); const b4x = Math.floor(X / 4); const b4y = Math.floor(Y / 4);
          const r2 = un ? 0.35 + 2.2 * netCell(b2x, b2y, 21) ** 2 : 1; const r4 = un ? 0.4 + 1.8 * netCell(b4x, b4y, 22) ** 2 : 1; // (a block's pace never changes: see CLAUDE.md)
          const k2 = Math.floor((t / step) * r2 + netCell(b2x, b2y, 11)) + wild; const k4 = Math.floor((t / (step * 1.7)) * r4 + netCell(b4x, b4y, 12)) + wild;
          if (netCell(b2x, b2y, 40 + k2 * 7) < gl * 0.55 || netCell(b4x, b4y, 60 + k4 * 7) < gl * 0.45) st = 1;
          else if (netCell(b2x, b2y, 90 + k2 * 7) < gl * 0.6) st = netCell(b2x, b2y, 91 + k2 * 7) < 0.5 ? 2 : 3;
          else if (gl >= 0.2 && netCell(X, Y, 80 + Math.floor(t / (step * 0.6) + netCell(X, Y, 13)) * 7) < gl * 0.06) st = 4;
        }
        const i = (y * cols + x) * 4; if (d[i] !== st) { d[i] = st; changed = true; }
        if (st === 1) gone++; else if (st === 2 || st === 3) pushed++;
      }
      C.gone = gone; C.pushed = pushed; if (changed) C.ver++;
    }
    return C;
  }
  // the glitch's missing squares cut out of this canvas too (the walls, the traces, the nodes)
  cutGone(ctx, j, g) {
    const C = this.cells; if (!C || !C.gone) return;
    const d = C.data;
    for (let y = 0; y < C.rows; y++) for (let x = 0; x < C.cols; x++) if (d[(y * C.cols + x) * 4] === 1) ctx.clearRect(j.x + (x + C.ox) * g, j.y + (y + C.oy) * g, g, g);
  }
  // floor 12: three skulls come and go inside the flowing shapes, each where a shape is fullest then, away from the
  // runner and from each other; 5 s in, about 16 s there, 5 s out. On a table with players on both long sides some
  // look the other way
  skullsFor(j, L, g, p, t, now) {
    if (!L.skulls || typeof NetGL !== 'object') { this.sk = []; this.skKey = ''; return null; }
    const key = `${j.id}:${j.at}`;
    if (key !== this.skKey) { this.skKey = key; this.sk = [0, 1, 2].map((i) => ({ i, born: now + i * 2500, x: 0, y: 0, h: g * (30 - 4 * i), rot: 0, placed: false })); }
    const LIFE = 26000; const tok = this.sv.token(j.runner); const rx = tok ? tok.x : j.x; const ry = tok ? tok.y : j.y;
    for (const k of this.sk) {
      if (now - k.born > LIFE) { k.born = now + 1500 + Math.random() * 3000; k.placed = false; }
      if (!k.placed && now >= k.born) { // seat it: where the shapes are fullest under the whole skull, on what the table sees of the picture
        let best = null; const T = this.sv.tableRectInMap();
        let x0 = Math.max(p.x, T.x); let y0 = Math.max(p.y, T.y); let x1 = Math.min(p.x + p.w, T.x + T.w); let y1 = Math.min(p.y + p.h, T.y + T.h);
        if (x1 - x0 < 12 * g || y1 - y0 < 12 * g) { // (audit 25 Dec 2026: it was one and a half skulls; since they are 22 to 30 squares high no table was big enough, and they came up anywhere on the picture)
          x0 = p.x; y0 = p.y; x1 = p.x + p.w; y1 = p.y + p.h; }
        const at = (x, y) => NetGL.flowShow((x - j.x) / g, (y - j.y) / g, L.flow, t, L.drift);
        for (const q of [1, 0.5]) { // (a small map: closer to the edge, the runner and each other)
          const mg = k.h * 0.15 * q; // (bigger than the shapes and partly off the table: only parts of it show)
          for (let y = y0 + mg; y <= y1 - mg; y += g) for (let x = x0 + mg; x <= x1 - mg; x += g) {
            if (Math.hypot(x - rx, y - ry) < 8 * g * q || Math.hypot(x - j.x, y - j.y) < 6 * g * q) continue;
            if (this.sk.some((o) => o !== k && o.placed && Math.hypot(x - o.x, y - o.y) < (k.h + o.h) * 0.3 * q)) continue;
            let v = Math.random() * 0.02;
            for (const [dx, dy] of [[0, 0], [-0.27, 0], [0.27, 0], [0, -0.32], [0, 0.32], [-0.2, -0.25], [0.2, -0.25], [-0.2, 0.25], [0.2, 0.25]]) v += at(x + dx * k.h, y + dy * k.h) / 9;
            if (!best || v > best.v) best = { x, y, v };
          }
          if (best) break;
        }
        if (best) { k.sx = k.x = best.x; k.sy = k.y = best.y; k.o0 = NetGL.flowDrift(t, L.drift); k.placed = true; k.rot = this.sv.hudBoth !== false && Math.random() < 0.5 ? Math.PI : 0; } else k.born = now + 2000;
      }
      if (k.placed) { const o = NetGL.flowDrift(t, L.drift); k.x = k.sx - (o[0] - k.o0[0]) * 6 * g; k.y = k.sy - (o[1] - k.o0[1]) * 6 * g; } // (it goes with its shape)
      const age = now - k.born;
      k.a = k.placed && age >= 0 ? Math.max(0, Math.min(1, age / 5000, (LIFE - age) / 5000)) : 0;
    }
    return this.sk;
  }
  // floors 1-4: outside the bubble the map is untouched, so its light, glow, weather, birds, the wet floor's mirror
  // and the security pieces' cones and lamps stay there (8 Dec 2026: those two stayed in the NET as well). Each of
  // those layers (and the tree tops) gets a mask with a hole where the NET is (round the point and round the runner).
  // Once the NET is the whole map the layers fade out as before, the last mask still on them
  maskLayers(Z) {
    const sv = this.sv; const part = !!(Z && !Z.all);
    if (Z && Z.all) { if (this.maskPart) { this.maskPart = false; sv.root.classList.remove('sv-net-part'); } return; }
    let sig = '';
    if (part) {
      const v = sv.v; const k = sv.ppi * v.zoom; const ox = sv.wideOn && sv.R ? sv.R.x : 0; const oy = sv.wideOn && sv.R ? sv.R.y : 0;
      const r1 = Math.max(0, Z.rad * k); const r0 = Math.max(0, r1 - 6 * Z.g * k); const rm = (r0 + r1) / 2;
      const hole = (x, y) => `radial-gradient(circle at ${Math.round(k * x + v.x * sv.ppi - ox)}px ${Math.round(k * y + v.y * sv.ppi - oy)}px, transparent ${Math.round(r0)}px, rgba(0,0,0,0.5) ${Math.round(rm)}px, #000 ${Math.round(r1)}px)`;
      sig = `${hole(Z.jx, Z.jy)}, ${hole(Z.rx, Z.ry)}`;
    }
    const els = ['light', 'glow', 'fly', 'weather', 'wet', 'secg', ...(sv.gm ? [] : ['spell'])].map((n) => sv.cv && sv.cv[n] && sv.cv[n].el).filter(Boolean); // (8 Dec 2026: and the wet floor's mirror with Neon fog, the cones, lamps and car lights)
    if (sig || this.maskSig) els.push(...sv.world.querySelectorAll('.sv-trees-over'));
    const full = `${sig}|${els.length}`;
    if (full === this.maskSig || (!sig && !this.maskSig)) return;
    this.maskSig = sig ? full : '';
    if (part !== !!this.maskPart) { this.maskPart = part; sv.root.classList.toggle('sv-net-part', part); }
    for (const el of els) { el.style.maskImage = sig; el.style.maskComposite = sig ? 'intersect' : ''; }
    this.stats.mask = sig ? els.length : 0;
  }
  // on the TV the tokens in the NET are dimmed (not the runner); a token outside the bubble stays as it is
  dimTokens(runner) {
    const sv = this.sv; const want = new Set();
    if (runner && !sv.gm && sv.map) for (const l of sv.map.layers || []) if (l.role === 'token' && l.id !== runner && this.zoneAt(l.x, l.y) > 0.5) want.add(l.id);
    for (const id of this.dimmed) if (!want.has(id)) { const el = sv.root.querySelector(`.sv-token[data-id="${CSS.escape(id)}"]`); if (el) el.classList.remove('sv-net-dim'); }
    for (const id of want) { const el = sv.root.querySelector(`.sv-token[data-id="${CSS.escape(id)}"]`); if (el && !el.classList.contains('sv-net-dim')) el.classList.add('sv-net-dim'); }
    this.dimmed = want; this.stats.dimmed = want.size;
  }
  // what the NET shows of the objects: the security devices a known Control Node runs (the GM sees them all, the
  // others fainter), pings, the other tokens' rings. The lines to what a Control Node runs: drawNet
  drawObjects(ctx, j, g, t, alpha) {
    const sv = this.sv; const m = sv.map; const L = NETRUN.look(j.floor, j.n); const acc = L.acc; const f = L.f;
    const info = this.info || {};
    const R = NETRUN.RED; const hot = 1 + 0.15 * Math.max(0, f - 4); // (red glows more deeply down)
    const floorMin = f <= 4 ? 0 : L.flow ? 0.3 : 1; // (1-4: only inside the bubble; in the shapes' dark still faintly there)
    const objs = []; // [x, y, kind]
    for (const fx of m.fx || []) if ((fx.kind === 'light' || (fx.kind === 'emitter' && fx.bright > 0)) && sv.shown(fx)) { const q = sv.fxPos(fx); objs.push([q.x, q.y, 'light']); }
    const known = this.known(j);
    const secs = (info.sec || []).filter((d) => sv.gm || known.has(`m:${d.id}`));
    for (const d of secs) objs.push([d.x, d.y, 'sec']);
    for (const w of m.walls || []) if (w.door === 1 && w.kind !== 'invisible') objs.push([(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, 'door']);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalCompositeOperation = 'lighter';
    let pings = 0;
    // pings: now and then a ring goes out from an object (pink; on 3-4 pink and yellow)
    if (L.pings) objs.forEach(([x, y], i) => {
      const v = this.visAt(x, y); if (v < 0.2) return;
      const P = 4; const sd = netHash(i * 3.3 + 1.7); const cyc = Math.floor(t / P + sd); const ph = (t / P + sd) % 1;
      if (netHash(i * 7.7 + cyc * 1.3) < 0.45) return;
      const col = L.pings >= 2 && i % 3 === 0 ? NETRUN.YEL : NETRUN.PINK;
      ctx.globalAlpha = alpha * v * 0.8 * (1 - ph); ctx.strokeStyle = netRgb(col, 1); ctx.lineWidth = g * 0.04;
      ctx.beginPath(); ctx.arc(x, y, g * (0.4 + 1.5 * ph), 0, Math.PI * 2); ctx.stroke(); pings++;
    });
    // security devices: red; a camera's view cone, a turret's reach, a sensor's sweep
    let secN = 0;
    for (const d of secs) {
      const v = Math.max(this.visAt(d.x, d.y), floorMin * this.zoneAt(d.x, d.y)) * (known.has(`m:${d.id}`) ? 1 : 0.4); if (v < 0.03) continue;
      const a0 = ((d.a || 0) * Math.PI) / 180; const C = netRgb(R, 1);
      ctx.globalAlpha = alpha * v; ctx.strokeStyle = C; ctx.fillStyle = C;
      const glow = (fn) => { ctx.save(); ctx.globalAlpha = alpha * v * 0.25 * hot; ctx.lineWidth = g * 0.16 * hot; fn(); ctx.restore(); ctx.lineWidth = g * 0.045; fn(); };
      if (d.k === 'camera') {
        ctx.save(); ctx.globalAlpha = alpha * v * 0.45; ctx.lineWidth = g * 0.02; ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.arc(d.x, d.y, g * 4, a0 - 0.45, a0 + 0.45); ctx.closePath(); ctx.stroke(); ctx.globalAlpha = alpha * v * 0.06; ctx.fill(); ctx.restore();
        glow(() => { ctx.beginPath(); ctx.rect(d.x - g * 0.22, d.y - g * 0.22, g * 0.44, g * 0.44); ctx.stroke(); });
        ctx.beginPath(); ctx.arc(d.x + Math.cos(a0) * g * 0.08, d.y + Math.sin(a0) * g * 0.08, g * 0.08, 0, Math.PI * 2); ctx.fill();
      } else if (d.k === 'turret') {
        ctx.save(); ctx.globalAlpha = alpha * v * 0.35; ctx.lineWidth = g * 0.02; ctx.setLineDash([g * 0.15, g * 0.12]); ctx.beginPath(); ctx.arc(d.x, d.y, g * 2.5, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        glow(() => { ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; const px = d.x + Math.cos(a) * g * 0.3; const py = d.y + Math.sin(a) * g * 0.3; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + Math.cos(a0) * g * 0.6, d.y + Math.sin(a0) * g * 0.6); ctx.stroke(); });
      } else { // a sensor: a diamond, a sweep turning
        glow(() => { ctx.beginPath(); ctx.moveTo(d.x, d.y - g * 0.28); ctx.lineTo(d.x + g * 0.28, d.y); ctx.lineTo(d.x, d.y + g * 0.28); ctx.lineTo(d.x - g * 0.28, d.y); ctx.closePath(); ctx.stroke(); });
        const sw = (t * netTurns(153)) % (Math.PI * 2);
        ctx.save(); ctx.globalAlpha = alpha * v * 0.4; ctx.lineWidth = g * 0.025; ctx.beginPath(); ctx.arc(d.x, d.y, g * 1.6, sw, sw + 0.7); ctx.stroke(); ctx.beginPath(); ctx.arc(d.x, d.y, g * 1.1, sw, sw + 0.7); ctx.stroke(); ctx.restore();
      }
      secN++;
    }
    // the other tokens: a hexagon ring in the floor's colour; the players' green with a chevron
    const allies = new Set(info.allies || []); let rings = 0;
    const ringA = f >= 12 ? 0.3 : f >= 11 ? 0.6 : 1;
    for (const l of m.layers || []) {
      if (l.role !== 'token' || l.id === j.runner || (!sv.gm && l.hidden)) continue;
      const tk0 = sv.token(l.id); if (!tk0) continue; const sh = sv.shares && sv.shares.get(l.id); const f1 = sv.spanOf(tk0); const tk = sh ? { x: tk0.x + sh[0] * f1, y: tk0.y + sh[1] * f1, wide: f1 * (sh[2] || 0.5) } : { ...tk0, wide: f1 }; // (a shared square: round the token as it is drawn)
      const inz = this.zoneAt(tk.x, tk.y); if (inz < 0.05) continue; // (outside the bubble a token stays as it is)
      const ally = allies.has(l.id); const col = ally ? NETRUN.ALLY : acc; const r = tk.wide * 0.5 * 1.18;
      ctx.globalAlpha = alpha * ringA * inz; ctx.strokeStyle = netRgb(col, 0.95); ctx.lineWidth = g * 0.04;
      const hex = (cx, cy, rr) => { ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + Math.PI / 6; const px = cx + Math.cos(a) * rr; const py = cy + Math.sin(a) * rr; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); };
      hex(tk.x, tk.y, r); ctx.stroke();
      if (ally) { // the chevron badge, top right
        const bx = tk.x + r * 0.72; const by = tk.y - r * 0.72; const b = r * 0.3;
        ctx.globalCompositeOperation = 'source-over'; hex(bx, by, b); ctx.fillStyle = 'rgba(8,26,20,0.92)'; ctx.fill(); ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = g * 0.025; ctx.stroke();
        ctx.lineWidth = g * 0.035; ctx.beginPath(); ctx.moveTo(bx - b * 0.45, by + b * 0.05); ctx.lineTo(bx, by - b * 0.4); ctx.lineTo(bx + b * 0.45, by + b * 0.05); ctx.moveTo(bx - b * 0.45, by + b * 0.45); ctx.lineTo(bx, by); ctx.lineTo(bx + b * 0.45, by + b * 0.45); ctx.stroke();
      }
      rings++;
    }
    ctx.restore();
    Object.assign(this.stats, { pings, sec: secN, rings });
  }
  // now and then a glitch (from floor 3; deeper more often): 0 most of the time, up to 1 while one lasts (a third to
  // four fifths of a second, flickering)
  glitch(j, now) {
    const f = j.floor; // (7 Dec 2026: by the floor's number; 8, the alarm, most often; 9-12 quieter)
    const gap = f === 8 ? [5000, 10000] : f === 11 ? [3000, 6500] : f >= 9 ? [9000, 18000] : f >= NET_DEEP ? [7000, 14000] : f >= 3 ? [12000, 24000] : null;
    const key = `${j.id}:${f}`;
    if (key !== this.gKey) { this.gKey = key; this.gEv = null; this.gNext = gap ? now + gap[0] * 0.5 + Math.random() * (gap[1] - gap[0]) * 0.5 : 0; }
    if (!gap) return 0;
    if (!this.gEv && now >= this.gNext) { this.gEv = { at: now, dur: 350 + Math.random() * 450 }; this.stats.glitches++; }
    if (!this.gEv) return 0;
    const u = (now - this.gEv.at) / this.gEv.dur;
    if (u >= 1) { this.gEv = null; this.gNext = now + gap[0] + Math.random() * (gap[1] - gap[0]); return 0; }
    return Math.sin(Math.PI * u) * (netHash(Math.floor(now / 45)) > 0.3 ? 1 : 0.35);
  }
  // the runner: a cyan ring; in a glitch it flickers red and a red reticle closes on the token
  drawRunner(ctx, j, g, t, alpha, gl) {
    const tok0 = this.sv.token(j.runner); if (!tok0) return; const sh = this.sv.shares && this.sv.shares.get(j.runner); const f1 = this.sv.spanOf(tok0); const tok = sh ? { id: tok0.id, x: tok0.x + sh[0] * f1, y: tok0.y + sh[1] * f1, wide: f1 * (sh[2] || 0.5) } : { ...tok0, wide: f1 };
    this.stats.runner = tok.id;
    const C = gl > 0.3 && netHash(Math.floor(t * 20)) > 0.4 ? NETRUN.RED : NETRUN.CYAN; const r = tok.wide * 0.5 * 1.14;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha;
    ctx.strokeStyle = netRgb(C, 0.22); ctx.lineWidth = g * 0.16; ctx.beginPath(); ctx.arc(tok.x, tok.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = netRgb(C, 0.95); ctx.lineWidth = g * 0.05; ctx.stroke();
    const a0 = (t * netTurns(76)) % (Math.PI * 2);
    ctx.setLineDash([g * 0.12, g * 0.1]); ctx.strokeStyle = netRgb(C, 0.75); ctx.lineWidth = g * 0.03;
    ctx.beginPath(); ctx.arc(tok.x, tok.y, r * 1.18, a0, a0 + Math.PI * 1.9); ctx.stroke(); ctx.setLineDash([]);
    if (gl > 0) { // watched: the corners of a reticle
      const R = NETRUN.RED; const q = r * (2.2 - 0.6 * gl); const l = r * 0.5;
      ctx.strokeStyle = netRgb(R, 0.9 * gl); ctx.lineWidth = g * 0.05;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath(); ctx.moveTo(tok.x + sx * q, tok.y + sy * (q - l)); ctx.lineTo(tok.x + sx * q, tok.y + sy * q); ctx.lineTo(tok.x + sx * (q - l), tok.y + sy * q); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // (6 Dec 2026, Glinn: "Aoes are displayed in net space maybe just use an outlined area and a danger signal (small)")
  // a placed area (a grenade's smoke, fire, acid …) in the NET, on the TV: its picture is gone there (styles.css fades
  // .sv-spell, maskLayers cuts the bubble's hole into it); what is left is its outline, dashed in warning yellow (the
  // floor's own colour is the walls' and the links': it would read as one of them), and a small warning sign in its middle. The GM's screen keeps the areas as they are (they are placed and picked there)
  drawAreas(ctx, j, g, t, now, alpha) {
    const sv = this.sv; const m = sv.map; if (sv.gm || !m.spells || !m.spells.length) return;
    const Y = NETRUN.YEL;
    ctx.save(); ctx.lineJoin = 'round';
    for (const sp of m.spells) {
      if (!sv.shown(sp)) continue;
      const T = sv.spellGeom(sp).tpl; const z = this.zoneAt(T.cx, T.cy); if (z < 0.05) continue;
      const A = alpha * z * Math.min(1, Math.max(0, (now - sp.t0) / 350)) * (sp.expires ? Math.max(0, Math.min(1, (sp.expires - now) / 1200)) : 1);
      if (A <= 0.01) continue;
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = A;
      Geom.tracePath(ctx, T);
      ctx.fillStyle = netRgb(Y, 0.04); ctx.fill();
      ctx.strokeStyle = netRgb(Y, 0.14); ctx.lineWidth = g * 0.11; ctx.stroke();
      ctx.setLineDash([g * 0.22, g * 0.14]); ctx.lineCap = 'butt'; ctx.strokeStyle = netRgb(Y, 0.85); ctx.lineWidth = g * 0.035; ctx.stroke(); ctx.setLineDash([]);
      // the sign: a small triangle with a bar and a dot, breathing slowly (0.4 × 600 s is a whole number: no jump at the wrap)
      const s = g * 0.24; const x = T.cx; const y = T.cy + s * 0.12; const b = 0.75 + 0.25 * Math.sin(Math.PI * 2 * t * 0.4);
      ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.95, y + s * 0.62); ctx.lineTo(x - s * 0.95, y + s * 0.62); ctx.closePath();
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = 'rgba(8,14,22,0.9)'; ctx.fill();
      ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = netRgb(Y, 0.95 * b); ctx.lineWidth = g * 0.035; ctx.stroke();
      ctx.lineCap = 'round'; ctx.lineWidth = g * 0.04; ctx.beginPath(); ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x, y + s * 0.12); ctx.stroke();
      ctx.fillStyle = netRgb(Y, 0.95 * b); ctx.beginPath(); ctx.arc(x, y + s * 0.38, g * 0.024, 0, Math.PI * 2); ctx.fill();
      this.stats.areas++;
    }
    ctx.restore();
  }

  // the walls: a picture of them kept while nothing changes (and a cyan copy for a glitch's colour split); the doors
  // and the data running along drawn each frame
  drawWalls(ctx, c, j, g, t, alpha, gl) {
    const sv = this.sv; const m = sv.map;
    const look = NETRUN.look(j.floor, j.n); const wire = look.acc;
    const walls = (m.walls || []).filter((w) => w.kind !== 'invisible' && Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > g * 0.08);
    const solid = walls.filter((w) => w.door !== 1);
    const doors = walls.filter((w) => w.door === 1);
    const fade = look.fade;
    this.stats.walls = solid.length; this.stats.doors = doors.length; this.stats.fade = fade;
    if (!walls.length) return;
    const v = sv.v; const k = sv.ppi * v.zoom * c.res; const lw = Math.max(g * 0.06, 1.6 / k);
    const E = (v.x * sv.ppi - c.rect.x) * c.res; const F = (v.y * sv.ppi - c.rect.y) * c.res;
    const W = c.el.width; const H = c.el.height;
    // each wall in the first colour or, wall by wall, more each floor, in the second; on 3-4 a few yellow ones; from 6
    // the first pure red ones
    const yel = look.pings >= 2 ? 0.07 : 0; const red = (look.accents || 0) * 1.5;
    const sig = `${c.sig}|${W}x${H}|${v.x},${v.y},${v.zoom}|${look.colA.join()}|${look.colB.join()}|${look.sh}|${yel}|${red}`;
    let accents = 0;
    if (!this.wc || this.wc.walls !== m.walls || this.wc.sig !== sig) {
      const mk = (old) => { const el = old || document.createElement('canvas'); if (el.width !== W || el.height !== H) { el.width = W; el.height = H; } const x = el.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); return [el, x]; };
      const [el, x] = mk(this.wc && this.wc.el);
      x.setTransform(k, 0, 0, k, E, F); x.lineCap = 'round'; x.lineJoin = 'round';
      solid.forEach((w, i) => {
        const hs = netHash(i * 4.7 + 0.3); const h2 = netHash(i * 9.1 + 2.7);
        const col = h2 < yel ? NETRUN.YEL : hs < red ? NETRUN.RED : hs < look.sh ? look.colB : look.colA; if (col !== look.colA) accents++;
        this.neon(x, w.x1, w.y1, w.x2, w.y2, lw * (w.kind === 'window' ? 0.6 : 1), col);
      });
      const [tint, y] = mk(this.wc && this.wc.tint);
      y.drawImage(el, 0, 0); y.globalCompositeOperation = 'source-in'; y.fillStyle = netRgb(NETRUN.CYAN, 1); y.fillRect(0, 0, W, H); y.globalCompositeOperation = 'source-over';
      this.wc = { el, tint, sc: this.wc && this.wc.sc, mk: this.wc && this.wc.mk, walls: m.walls, sig, accents };
    }
    this.stats.accents = this.wc.accents;
    const scratch = () => { if (!this.wc.sc) this.wc.sc = document.createElement('canvas'); const sc = this.wc.sc; if (sc.width !== W || sc.height !== H) { sc.width = W; sc.height = H; } const x = sc.getContext('2d'); x.globalCompositeOperation = 'copy'; x.globalAlpha = 1; x.drawImage(this.wc.el, 0, 0); x.globalCompositeOperation = 'destination-in'; return [sc, x]; };
    const Z = this.zoneNow;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (Z && !Z.all) {
      // floors 1-4: the NET is a bubble round the point and the runner; outside it no walls (the map is as it was)
      const [sc, x] = scratch();
      if (!this.wc.mk) this.wc.mk = document.createElement('canvas');
      const mc = this.wc.mk; if (mc.width !== W || mc.height !== H) { mc.width = W; mc.height = H; }
      const y = mc.getContext('2d'); y.setTransform(1, 0, 0, 1, 0, 0); y.globalCompositeOperation = 'source-over'; y.clearRect(0, 0, W, H);
      const rr = Math.max(0, Z.rad) * k; const ed = 6 * Z.g * k; // (the same long soft edge as the shader's)
      for (const [px, py] of [[Z.jx, Z.jy], [Z.rx, Z.ry]]) {
        if (rr <= 0) break;
        const gr = y.createRadialGradient(k * px + E, k * py + F, Math.max(0, rr - ed), k * px + E, k * py + F, rr);
        gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.25, 'rgba(0,0,0,0.84)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.5)'); gr.addColorStop(0.75, 'rgba(0,0,0,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        y.fillStyle = gr; y.beginPath(); y.arc(k * px + E, k * py + F, rr, 0, Math.PI * 2); y.fill();
      }
      x.drawImage(mc, 0, 0); x.globalCompositeOperation = 'source-over';
      this.torn(ctx, sc, alpha * Math.max(fade, 0.85 * gl), gl, t, W, H, 0);
    } else {
      // the walls (deep down barely there; a glitch shows them, torn)
      this.torn(ctx, this.wc.el, alpha * Math.max(fade, 0.85 * gl), gl, t, W, H, 0);
    }
    if (gl > 0 && !(Z && !Z.all)) { ctx.globalCompositeOperation = 'lighter'; const d = W * 0.006 * (0.5 + gl); this.torn(ctx, this.wc.tint, alpha * 0.55 * gl, gl, t, W, H, d); this.torn(ctx, this.wc.el, alpha * 0.4 * gl, gl, t, W, H, -d); ctx.globalCompositeOperation = 'source-over'; }
    const P = this.pulseNow;
    if (P && P.a > 0.02) { // 12: the ring going out lights the walls as it passes
      const R = P.r * k; const wd = P.w * k; const px = k * P.x + E; const py = k * P.y + F;
      const [sc, x] = scratch();
      const gr = x.createRadialGradient(px, py, Math.max(0, R - wd), px, py, R + wd);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = gr; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha * 0.8 * P.a; ctx.drawImage(sc, 0, 0);
    }
    ctx.restore();
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha * (fade >= 1 ? 1 : Math.max(0.25, gl));
    this.packets(ctx, solid, g, lw, wire);
    const hot = 1 + 0.15 * Math.max(0, look.f - 4); const floorMin = look.f <= 4 ? 0 : 0.35; // (a closed door stays in the shapes' dark)
    for (const w of doors) {
      const mx = (w.x1 + w.x2) / 2; const my = (w.y1 + w.y2) / 2;
      const v = Math.max(this.visAt(mx, my), (w.open ? 0 : floorMin) * this.zoneAt(mx, my));
      if (v < 0.03) continue;
      ctx.globalAlpha = alpha * v; this.door(ctx, w, g, lw, w.open ? look.acc : NETRUN.RED, t, w.open ? 1 : hot);
    }
    ctx.restore();
  }
  // a picture drawn whole, or in a glitch in bands pushed aside (as the map's own tears)
  torn(ctx, src, a, gl, t, W, H, dx) {
    if (a <= 0.003) return;
    ctx.globalAlpha = a;
    if (gl <= 0) { ctx.drawImage(src, dx, 0); return; }
    const nb = 46; const bh = H / nb; const tk = Math.floor(t * 14);
    for (let b = 0; b < nb; b++) {
      const y0 = Math.floor(b * bh); const h = Math.floor((b + 1) * bh) - y0; if (h <= 0) continue;
      const sh = netHash(b * 7.1 + tk * 13.3) > 1 - 0.35 * gl ? (netHash(b + tk * 3.7) - 0.5) * W * 0.07 * gl : 0;
      ctx.drawImage(src, 0, y0, W, h, sh + dx, y0, W, h);
    }
  }
  // a line of light: a wide faint glow, a narrower one, the line, a white-hot core
  neon(x, x1, y1, x2, y2, lw, acc) {
    x.globalCompositeOperation = 'lighter';
    for (const [wk, a, col] of [[5, 0.1, acc], [2.4, 0.28, acc], [1, 0.9, acc], [0.4, 0.95, netHot(acc)]]) {
      x.strokeStyle = netRgb(col, a); x.lineWidth = lw * wk; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    }
    x.globalCompositeOperation = 'source-over';
  }
  // the data: a bright head and a fading tail, several on a long wall, each its own pace and way
  packets(ctx, solid, g, lw, acc) {
    const hot = netHot(acc); let n = 0;
    ctx.globalCompositeOperation = 'lighter';
    for (let wi = 0; wi < solid.length && n < 400; wi++) {
      const w = solid[wi]; const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      if (w.kind === 'window' || len < g * 1.5) continue; // (no data on a pillar's short sides)
 const ux = (w.x2 - w.x1) / len; const uy = (w.y2 - w.y1) / len;
      const cnt = Math.max(1, Math.round(len / (g * 4)));
      for (let i = 0; i < cnt; i++) {
        const s = netHash(wi * 7.3 + i * 3.1); const pace = 0.7 + 0.6 * netHash(wi + i * 11.7 + 5);
        const back = netHash(wi * 1.9 + i + 2) > 0.5;
        let d = (s * len + this.pk * g * pace) % len; if (back) d = len - d;
        const tail = Math.min(len * 0.6, g * 1.1);
        const hx = w.x1 + ux * d; const hy = w.y1 + uy * d;
        if (this.zoneNow && this.visAt(hx, hy) < 0.3) continue; // (floors 1-4: data only inside the bubble; 10-12 only inside the shapes)
        for (let q = 0; q < 3; q++) { // the tail in three steps, fading
          const a = Math.max(0, d - (back ? -1 : 1) * tail * (q + 1) / 3); const b = Math.max(0, d - (back ? -1 : 1) * tail * q / 3);
          ctx.strokeStyle = netRgb(hot, 0.7 - q * 0.22); ctx.lineWidth = lw * 1.3;
          ctx.beginPath(); ctx.moveTo(w.x1 + ux * Math.min(len, b), w.y1 + uy * Math.min(len, b)); ctx.lineTo(w.x1 + ux * Math.min(len, a), w.y1 + uy * Math.min(len, a)); ctx.stroke();
        }
        ctx.fillStyle = netRgb(hot, 0.22); ctx.beginPath(); ctx.arc(hx, hy, lw * 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(hx, hy, lw * 1.05, 0, Math.PI * 2); ctx.fill();
        n++;
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    this.stats.packets = n;
  }
  // a door: a gap with a bracket at each end; an open one glows and pulses
  door(ctx, w, g, lw, acc, t, hot = 1) {
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); const ux = (w.x2 - w.x1) / len; const uy = (w.y2 - w.y1) / len; const nx = -uy; const ny = ux;
    const kk = g * 0.22; const hook = Math.min(g * 0.12, len * 0.25);
    const line = (pts) => { this.neon(ctx, pts[0][0], pts[0][1], pts[1][0], pts[1][1], lw * 0.8, acc); };
    for (const [ex, ey, sg] of [[w.x1, w.y1, 1], [w.x2, w.y2, -1]]) {
      line([[ex + nx * kk + ux * hook * sg, ey + ny * kk + uy * hook * sg], [ex + nx * kk, ey + ny * kk]]);
      line([[ex + nx * kk, ey + ny * kk], [ex - nx * kk, ey - ny * kk]]);
      line([[ex - nx * kk, ey - ny * kk], [ex - nx * kk + ux * hook * sg, ey - ny * kk + uy * hook * sg]]);
    }
    if (!w.open) { // closed: the door itself, a red bar across the gap
      const sh = Math.min(lw * 1.5, len * 0.1);
      this.neon(ctx, w.x1 + ux * sh, w.y1 + uy * sh, w.x2 - ux * sh, w.y2 - uy * sh, lw * 0.9 * hot, acc);
    } else {
      const p = 0.55 + 0.45 * Math.sin(t * netTurns(382));
      ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createLinearGradient(w.x1, w.y1, w.x2, w.y2);
      gr.addColorStop(0, netRgb(acc, 0)); gr.addColorStop(0.5, netRgb(acc, 0.55 * p)); gr.addColorStop(1, netRgb(acc, 0));
      ctx.strokeStyle = gr; ctx.lineWidth = g * 0.5; ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  // the map's lights (and flames that carry light) as data nodes: a node in the light's own colour, a ring going out
  // from it; a light that is put out stays as a dim, empty node
  drawLights(ctx, j, g, t, alpha) {
    const sv = this.sv; const m = sv.map; const L = NETRUN.look(j.floor, j.n); const acc = L.acc;
    const list = (m.fx || []).filter((f) => (f.kind === 'light' || (f.kind === 'emitter' && f.bright > 0)) && sv.shown(f));
    if (!list.length) return;
    const floorMin = L.f <= 4 ? 0 : L.flow ? 0.3 : 1;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const f of list) {
      let q = sv.fxPos(f); const on = f.lit !== false;
      const vis = Math.max(this.visAt(q.x, q.y), floorMin); if (vis < 0.03) continue;
      // (6 Dec 2026, Glinn: "so that the token is not completely covered") a light a token carries is a small node on
      // the token's rim, lower left (the token's own badges are at its right), without the glow and the ping: the portrait stays free
      const tk = f.attachTo ? sv.token(f.attachTo) : null;
      if (tk) { const rr = sv.spanOf(tk) * 0.5 * 1.16 * Math.SQRT1_2; q = { x: q.x - rr, y: q.y + rr }; this.stats.carried++; }
      ctx.globalAlpha = alpha * vis;
      const col = netHex(f.color, f.kind === 'light' ? [255, 207, 138] : [255, 180, 90]);
      const sd = netHash(f.id.length * 13 + q.x * 7 + q.y * 3);
      const fl = f.flicker ? 0.75 + 0.25 * netHash(Math.floor(t * 12) + sd * 100) : 1;
      const r = g * (tk ? 0.15 : 0.26);
      if (on && !tk) {
        const R = Math.min(g * 3, Math.max(g, (f.bright || 10) / 5 * g * 0.5));
        const gr = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, R);
        gr.addColorStop(0, netRgb(col, 0.32 * fl)); gr.addColorStop(1, netRgb(col, 0));
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, Math.PI * 2); ctx.fill();
        const ph = (t * 0.5 + sd) % 1;
        ctx.strokeStyle = netRgb(acc, 0.7 * (1 - ph)); ctx.lineWidth = g * 0.03; ctx.beginPath(); ctx.arc(q.x, q.y, r * (1.2 + 2.6 * ph), 0, Math.PI * 2); ctx.stroke();
      }
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; const px = q.x + Math.cos(a) * r; const py = q.y + Math.sin(a) * r; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.closePath();
      if (tk) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = 'rgba(8,14,22,0.92)'; ctx.fill(); ctx.globalCompositeOperation = 'lighter'; } // (a dark back, as the players' badge has)
      ctx.strokeStyle = netRgb(acc, on ? 0.95 : 0.35); ctx.lineWidth = g * (tk ? 0.03 : 0.045); ctx.stroke();
      if (on) { ctx.fillStyle = netRgb(col, 0.55 * fl); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(q.x, q.y, g * (tk ? 0.035 : 0.06), 0, Math.PI * 2); ctx.fill(); }
      this.stats.lights++;
    }
    ctx.restore();
  }

  // the jack-in point: a glow, a ring turning, sparks; the cable from the runner's token
  drawPoint(ctx, j, g, t, inNet) {
    const sv = this.sv;
    const tok = sv.token(j.runner);
    const C = NETRUN.CYAN; const pulse = 0.6 + 0.4 * Math.sin(t * netTurns(296));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = g * (0.55 + 0.5 * inNet);
    const gr = ctx.createRadialGradient(j.x, j.y, 0, j.x, j.y, r * 1.8);
    gr.addColorStop(0, netRgb(C, 0.55 * pulse)); gr.addColorStop(0.35, netRgb(C, 0.18 * pulse)); gr.addColorStop(1, netRgb(C, 0));
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(j.x, j.y, r * 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = g * 0.045; ctx.strokeStyle = netRgb(C, 0.85);
    const a0 = (t * netTurns(124)) % (Math.PI * 2); const a1 = -((t * netTurns(87)) % (Math.PI * 2)); // (audit 25 Dec 2026: the outer arcs turned by 0.7 of the inner ring's angle and jumped back 18 degrees each time that came round, every 5 s)
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(j.x, j.y, r * 0.62, a0 + i * 2.094, a0 + i * 2.094 + 1.2); ctx.stroke(); }
    ctx.lineWidth = g * 0.025; ctx.strokeStyle = netRgb(C, 0.5);
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(j.x, j.y, r * 0.9, a1 + i * 1.571, a1 + i * 1.571 + 0.6); ctx.stroke(); }
    ctx.fillStyle = netRgb([220, 250, 255], 0.9); ctx.beginPath(); ctx.arc(j.x, j.y, g * 0.08, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 5; i++) { // sparks
      const ph = (t * 0.9 + i * 0.37) % 1; const a = netHash(i + Math.floor(t * 0.9 + i * 0.37) * 7) * 6.283;
      ctx.fillStyle = netRgb(C, 0.8 * (1 - ph)); ctx.beginPath(); ctx.arc(j.x + Math.cos(a) * r * ph * 1.4, j.y + Math.sin(a) * r * ph * 1.4, g * 0.03, 0, Math.PI * 2); ctx.fill();
    }
    if (tok) { // the cable: sagging from the token to the point, data running along it
      this.stats.cable = true;
      const x1 = tok.x; const y1 = tok.y; const dx = j.x - x1; const dy = j.y - y1; const len = Math.hypot(dx, dy);
      if (len > g * 0.3) {
        const mx = (x1 + j.x) / 2 + (-dy / len) * len * 0.12; const my = (y1 + j.y) / 2 + (dx / len) * len * 0.12 + len * 0.08;
        ctx.globalCompositeOperation = 'source-over';
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(8,14,22,0.85)'; ctx.lineWidth = g * 0.09; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, j.x, j.y); ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = netRgb(C, 0.55); ctx.lineWidth = g * 0.03; ctx.stroke();
        ctx.setLineDash([g * 0.08, g * 0.32]); ctx.lineDashOffset = -((t * g * 1.6) % (g * 0.4)); ctx.strokeStyle = netRgb([200, 245, 255], 0.95); ctx.lineWidth = g * 0.05; ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }
  drawOut(ctx, o, g, u) { // jacked out: the ring folds into the point
    if (u >= 1) return;
    const C = NETRUN.CYAN; const r = g * 1.6 * (1 - netEase(u));
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = netRgb(C, 0.8 * (1 - u)); ctx.lineWidth = g * 0.06; ctx.beginPath(); ctx.arc(o.x, o.y, Math.max(0.01, r), 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // where things of a floor stand: the content's texture on one side of the point, the Black ICE on the other
  places(j, g) {
    const tok = this.sv.token(j.runner);
    let ax = 1; let ay = 0;
    if (tok) { const dx = j.x - tok.x; const dy = j.y - tok.y; const l = Math.hypot(dx, dy); if (l > 0.01) { ax = dx / l; ay = dy / l; } }
    return { ice: { x: j.x + ax * g * 3.2, y: j.y + ay * g * 3.2, dir: ax >= 0 ? 1 : -1 }, tex: { x: j.x - ay * g * 2.6 + ax * g * 0.6, y: j.y + ax * g * 2.6 + ay * g * 0.6 } };
  }
  drawFloor(ctx, s, j, g, t, now, alpha) {
    const f = j.floors[j.floor - 1];
    if (!f || f.k === '?') return;
    const look = NETRUN.look(j.floor, j.n);
    const P = this.places(j, g);
    const grow = netEase((now - j.at) / 1400 - 0.3) * alpha;
    if (grow <= 0) return;
    ctx.save(); ctx.globalAlpha = grow;
    if (f.k === 'password' || f.k === 'file' || f.k === 'control') this.drawTexture(ctx, f.k, P.tex, g, t, look.acc);
    ctx.restore();
    if (f.k === 'ice') this.drawIce(ctx, j, f, P.ice, g, t, now, grow);
  }
  // the floor's content as a texture stretched over the floor: a slanted panel
  drawTexture(ctx, k, at, g, t, acc) {
    this.stats.texture = k;
    const w = g * 3.2; const h = g * 2;
    ctx.save();
    ctx.translate(at.x, at.y); ctx.transform(1, 0, -0.32, 0.78, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = netRgb(acc, 0.07); ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = netRgb(acc, 0.75); ctx.lineWidth = g * 0.035; ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.lineWidth = g * 0.02; ctx.strokeStyle = netRgb(acc, 0.35);
    for (let i = 1; i < 8; i++) { const x = -w / 2 + (w * i) / 8; ctx.beginPath(); ctx.moveTo(x, -h / 2); ctx.lineTo(x, -h / 2 + g * 0.12); ctx.stroke(); }
    const tick = Math.floor(t * 6);
    if (k === 'password') { // a lock and a code that keeps changing
      ctx.strokeStyle = netRgb(acc, 0.95); ctx.lineWidth = g * 0.06;
      ctx.strokeRect(-w / 2 + g * 0.35, -g * 0.05, g * 0.55, g * 0.45);
      ctx.beginPath(); ctx.arc(-w / 2 + g * 0.625, -g * 0.05, g * 0.18, Math.PI, 0); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const x = -w / 2 + g * 1.15 + i * g * 0.33; const on = netHash(i * 13 + tick) > 0.3;
        ctx.strokeStyle = netRgb(acc, 0.6); ctx.lineWidth = g * 0.025; ctx.strokeRect(x, -g * 0.3, g * 0.26, g * 0.5);
        if (on) { ctx.fillStyle = netRgb(acc, 0.85); const hgt = g * (0.12 + 0.3 * netHash(i * 7 + tick * 3)); ctx.fillRect(x + g * 0.06, g * 0.15 - hgt, g * 0.14, hgt); }
      }
    } else if (k === 'file') { // data blocks filling up, over and over
      const cols = 8; const rows = 4; const n = Math.floor((t * 5) % (cols * rows + 6));
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        const i = r * cols + q; const x = -w / 2 + g * 0.25 + q * ((w - g * 0.5) / cols); const y = -h / 2 + g * 0.35 + r * ((h - g * 0.6) / rows);
        ctx.fillStyle = netRgb(acc, i < n ? 0.75 : 0.12); ctx.fillRect(x, y, (w - g * 0.5) / cols - g * 0.06, (h - g * 0.6) / rows - g * 0.08);
      }
    } else { // a circuit, a pulse running through it
      ctx.strokeStyle = netRgb(acc, 0.8); ctx.lineWidth = g * 0.04;
      const pts = [[-1.4, 0.6], [-0.6, 0.6], [-0.6, -0.4], [0.3, -0.4], [0.3, 0.3], [1.3, 0.3], [1.3, -0.6]];
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * g, y * g) : ctx.moveTo(x * g, y * g))); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.6 * g, 0.1 * g); ctx.lineTo(-1.2 * g, 0.1 * g); ctx.lineTo(-1.2 * g, -0.5 * g); ctx.moveTo(0.3 * g, -0.1 * g); ctx.lineTo(0.9 * g, -0.1 * g); ctx.stroke();
      for (const [x, y] of pts) { ctx.fillStyle = netRgb(acc, 0.9); ctx.beginPath(); ctx.arc(x * g, y * g, g * 0.07, 0, Math.PI * 2); ctx.fill(); }
      const u = (t * 0.6) % 1; const i = Math.min(pts.length - 2, Math.floor(u * (pts.length - 1))); const fr = u * (pts.length - 1) - i;
      const px = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * fr; const py = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * fr;
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(px * g, py * g, g * 0.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  // where a Control Node's link lies: a door ("w:"), a light or effect ("f:"), a token ("t:"), a Security marker
  // ("m:"); and whether it is on
  linkAt(id) {
    const m = this.sv.map; const [kind, ref] = [id.slice(0, 1), id.slice(2)];
    if (kind === 'w') { const w = (m.walls || []).find((x) => x.id === ref); if (w) return { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2, on: !!w.open }; const d = m.os && (m.os.doors || []).find((x) => x.id === ref); return d ? { x: (d.x1 + d.x2) / 2, y: (d.y1 + d.y2) / 2, on: !!d.open } : null; }
    if (kind === 'f') { const f = (m.fx || []).find((x) => x.id === ref); if (!f) return null; const q = this.sv.fxPos(f); return { x: q.x, y: q.y, on: f.lit !== false }; }
    if (kind === 't') { const tk = this.sv.token(ref); return tk && (this.sv.gm || !tk.hidden) ? { x: tk.x, y: tk.y, on: true } : null; }
    if (kind === 'm') { const d = ((this.info && this.info.sec) || []).find((x) => x.id === ref); return d ? { x: d.x, y: d.y, on: true } : null; }
    return null;
  }
  // what the runner knows a Control Node runs: the links of every Control Node floor reached or revealed (main.js
  // sends an unknown floor as "?", without its links)
  // A Control Node with nothing picked runs everything: every door, light and Security marker on the map
  linksOf(f) {
    if (f.k !== 'control') return [];
    if (f.links && f.links.length) return f.links;
    const sv = this.sv; const m = sv.map; const out = [];
    for (const w of m.walls || []) if (w.door === 1 && w.kind !== 'invisible') out.push(`w:${w.id}`);
    for (const d of (m.os && m.os.doors) || []) if (d.door !== 2 && d.kind !== 'window') out.push(`w:${d.id}`); // (audit 25 Dec 2026: a line on the TV gave a drawn map's secret doors away)
    for (const x of m.fx || []) if ((x.kind === 'light' || (x.kind === 'emitter' && x.bright > 0)) && sv.shown(x)) out.push(`f:${x.id}`);
    for (const d of (this.info && this.info.sec) || []) out.push(`m:${d.id}`);
    return out;
  }
  known(j) { const K = new Set(); for (const f of j.floors || []) for (const id of this.linksOf(f)) K.add(id); return K; }
  // the lines from the point to what its Control Nodes run (7 Dec 2026, Glinn: diagonals again, quiet, red from floor
  // 9). They leave the point in four bundles (to whichever side the thing mostly lies), each on its own lane; a line
  // runs along its lane, turns off at 45° and ends on its thing. The one that turns off first has the outermost lane,
  // so no line crosses another of its bundle on the way out. The lines of the floor the runner is on are brighter
  drawNet(ctx, j, g, t, alpha) {
    const L = NETRUN.look(j.floor, j.n); const acc = L.f >= 9 ? NETRUN.RED : [120, 225, 255]; const O = { x: j.x, y: j.y };
    const T = []; const got = new Set();
    (j.floors || []).forEach((f, i) => { for (const id of this.linksOf(f)) { if (got.has(id)) continue; const to = this.linkAt(id); if (!to) continue; got.add(id); T.push({ ...to, cur: i === j.floor - 1 }); } });
    this.stats.lines = T.length; this.stats.lanes = 0;
    if (!T.length) return;
    const s = g * Math.max(0.12, Math.min(0.22, 2.6 / T.length)); const r0 = g * 0.55; // (the lanes' spacing, closer with many lines; where the lines leave the point)
    const B = new Map(); // the bundles: 'x1' east, 'x-1' west, 'y1' south, 'y-1' north
    for (const a of T) {
      const dx = a.x - O.x; const dy = a.y - O.y; const ax = Math.abs(dx) >= Math.abs(dy);
      a.ax = ax; a.d = (ax ? dx : dy) >= 0 ? 1 : -1; a.al = Math.abs(ax ? dx : dy); a.ac = ax ? dy : dx;
      const key = (ax ? 'x' : 'y') + a.d; if (!B.has(key)) B.set(key, []); B.get(key).push(a);
    }
    const at = (a, al, ac) => (a.ax ? [O.x + a.d * al, O.y + ac] : [O.x + ac, O.y + a.d * al]);
    for (const q of B.values()) {
      for (const sd of [-1, 1]) {
        const h = q.filter((a) => (a.ac < 0 ? -1 : 1) === sd).sort((a, b) => (a.al - Math.abs(a.ac)) - (b.al - Math.abs(b.ac)));
        h.forEach((a, i) => { a.off = sd * (h.length - i - 0.5) * s; });
      }
      if (q.length === 1) q[0].off = 0; // (one alone leaves from the middle)
      for (const a of q) {
        if (a.al <= r0) { a.pts = [at(a, r0, a.off), [a.x, a.y]]; continue; }
        const rem = Math.abs(a.ac - a.off); const sg = a.ac >= a.off ? 1 : -1; const room = a.al - r0; const mm = Math.min(room, rem);
        a.pts = [at(a, r0, a.off), at(a, a.al - mm, a.off), at(a, a.al, a.off + sg * mm), [a.x, a.y]];
      }
    }
    const lf = (L.f >= 12 ? 0.85 : 1) * alpha; // (they stay through the dark of 10-12)
    const pale = acc.map((v) => Math.round(v + (255 - v) * 0.6));
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    // the connector on the point each bundle leaves from
    ctx.globalAlpha = lf * 0.6; ctx.strokeStyle = netRgb(acc, 0.7); ctx.lineWidth = g * 0.035;
    for (const q of B.values()) {
      const lo = Math.min(...q.map((a) => a.off)) - s * 0.5; const hi = Math.max(...q.map((a) => a.off)) + s * 0.5;
      const p0 = at(q[0], r0, lo); const p1 = at(q[0], r0, hi); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
    }
    for (const a of T) {
      const k = a.cur ? 1 : 0.75; const on = a.on;
      ctx.globalAlpha = lf * k;
      const path = () => { ctx.beginPath(); a.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
      path(); ctx.strokeStyle = netRgb(acc, on ? 0.6 : 0.38); ctx.lineWidth = g * 0.03; ctx.stroke();
      path(); ctx.setLineDash([g * 0.1, g * 0.7]); ctx.lineDashOffset = -((t * g * (on ? 2.4 : 0.8)) % (g * 0.8)); // (the data running out to it: 600 s times the pace is whole dashes)
      ctx.strokeStyle = netRgb(pale, on ? 0.7 : 0.35); ctx.lineWidth = g * 0.03; ctx.stroke(); ctx.setLineDash([]);
      const pr = g * (0.33 + (on && a.cur ? 0.06 * Math.sin(t * netTurns(573)) : 0));
      ctx.strokeStyle = netRgb(acc, on ? 0.7 : 0.4); ctx.lineWidth = g * 0.03;
      ctx.strokeRect(a.x - pr, a.y - pr, pr * 2, pr * 2);
      if (on) { ctx.fillStyle = netRgb(acc, 0.1); ctx.fillRect(a.x - pr, a.y - pr, pr * 2, pr * 2); }
    }
    ctx.restore();
    this.stats.lanes = new Set(T.map((a) => `${a.pts[0][0].toFixed(3)},${a.pts[0][1].toFixed(3)}`)).size;
  }
  // floor 12: error messages come up here and there for a moment, and now and then a block of numbers running. Nothing
  // of the game is in them. With players on both long sides half of them face the other way
  drawErrors(ctx, j, g, t, now, alpha) {
    const L = NETRUN.look(j.floor, j.n);
    if (!L.errors) { this.errs = []; return; }
    const sv = this.sv; const R = sv.tableRectInMap();
    this.errs = this.errs.filter((e) => now - e.born < e.life);
    if (now >= this.errAt && this.errs.length < 4) {
      this.errAt = now + 500 + Math.random() * 1700;
      const hex = () => Math.floor(Math.random() * 65536).toString(16).toUpperCase().padStart(4, '0');
      const M = ['ERR 0x' + hex() + ' // SIGNAL LOST', 'ACCESS VIOLATION AT 0x' + hex(), 'TRACE FAILED', 'CONNECTION UNSTABLE', 'UNKNOWN PROCESS ' + hex(), 'MEMORY FAULT 0x' + hex(), 'NO RETURN PATH', 'HANDSHAKE REJECTED', 'DATA CORRUPT // ' + hex() + ':' + hex(), 'CHECKSUM MISMATCH', 'SYNC LOST', 'BUFFER OVERRUN', 'ICE SIGNATURE: NULL', 'WARNING: DEPTH LIMIT', 'FATAL: NO CARRIER', 'TURN BACK', 'NOT ALONE'];
      const col = Math.random() < 0.22;
      const tok = sv.token(j.runner); let x = 0; let y = 0;
      for (let n = 0; n < 6; n++) { x = R.x + R.w * (0.1 + 0.8 * Math.random()); y = R.y + R.h * (0.12 + 0.76 * Math.random()); if (!tok || Math.hypot(x - tok.x, y - tok.y) > 3.5 * g) break; }
      this.errs.push({ x, y, col, text: M[Math.floor(Math.random() * M.length)], seed: Math.random() * 1000, born: now, life: col ? 2600 + Math.random() * 1400 : 1100 + Math.random() * 1500, rot: sv.hudBoth !== false && Math.random() < 0.5 ? Math.PI : 0 });
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.textBaseline = 'middle';
    const C = [255, 70, 84];
    for (const e of this.errs) {
      const age = now - e.born; const u = age / e.life;
      const fl = netHash(Math.floor(now / 55) + e.seed) > 0.14 ? 1 : 0.25; // (it flickers)
      const a = alpha * Math.min(1, age / 120, (e.life - age) / 200) * fl; if (a <= 0.01) continue;
      ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.rot); ctx.globalAlpha = a;
      if (e.col) { // a block of numbers, running up
        const fs = g * 0.36; ctx.font = `600 ${fs}px ui-monospace, Consolas, monospace`; ctx.fillStyle = netRgb(C, 0.8); ctx.textAlign = 'left';
        const tick = Math.floor(now / 110);
        for (let r = 0; r < 9; r++) {
          const row = tick + r; let line = '';
          for (let q = 0; q < 4; q++) { const h = netHash(row * 7.3 + q * 13.1 + e.seed); line += (h < 0.25 ? '.' : (h * 9.99999).toFixed(q ? 0 : 5)).padEnd(q ? 3 : 9, ' '); }
          ctx.globalAlpha = a * (0.35 + 0.65 * netHash(row * 3.1 + e.seed));
          ctx.fillText(line, -g * 2.2, (r - 4) * fs * 1.25);
        }
      } else {
        const fs = g * 0.55; ctx.font = `700 ${fs}px ui-monospace, Consolas, monospace`; ctx.textAlign = 'left';
        const shown = e.text.slice(0, Math.max(1, Math.ceil(e.text.length * Math.min(1, age / 260)))); // (typed out)
        const w = ctx.measureText(e.text).width; const x0 = -w / 2; const jit = netHash(Math.floor(now / 80) + e.seed * 3) > 0.85 ? (netHash(now + e.seed) - 0.5) * g * 0.5 : 0;
        ctx.fillStyle = netRgb(C, 0.1); ctx.fillRect(x0 - fs * 0.5, -fs * 0.85, w + fs, fs * 1.7);
        ctx.fillStyle = netRgb(C, 0.9); ctx.fillRect(x0 - fs * 0.5, -fs * 0.85, fs * 0.14, fs * 1.7);
        ctx.fillStyle = netRgb([120, 220, 255], 0.35); ctx.fillText(shown, x0 + jit - fs * 0.05, 0); // (its colours split a little)
        ctx.fillStyle = netRgb(C, 0.95); ctx.fillText(shown, x0 + jit, 0);
        if (u > 0.2 && Math.floor(now / 300) % 2 === 0) ctx.fillRect(x0 + ctx.measureText(shown).width + fs * 0.12, -fs * 0.4, fs * 0.5, fs * 0.8); // (the cursor)
      }
      ctx.restore();
    }
    ctx.restore();
    this.stats.errors = this.errs.length;
  }
  // the Black ICE: a figure of red shards that never stands quite still; broken, it flies apart
  drawIce(ctx, j, f, at, g, t, now, grow) {
    const key = `${j.id}:${j.floor}:${f.ice}`;
    let fig = this.figs.get(key);
    if (!fig) { fig = netFigure(NETRUN.iceOf(f.ice).shape, (j.floor * 31 + j.id.length * 7) % 997); this.figs.set(key, fig); }
    const dead = f.dead ? (f.deadAt ? (now - f.deadAt) / 1600 : 2) : 0;
    this.stats.ice = { kind: f.ice, dead: !!f.dead, u: Math.round(Math.min(1, dead) * 100) / 100 };
    if (dead >= 1) return;
    const R = NETRUN.RED; const sc = g * (fig.h === 3 ? 1.05 : 0.9);
    const gl = netHash(Math.floor(t * 9)) > 0.86; // a twitch now and then
    ctx.save();
    ctx.translate(at.x, at.y); ctx.scale(sc * at.dir, sc * (1 + 0.03 * Math.sin(t * netTurns(210))));
    ctx.globalAlpha = grow * (dead ? 1 - netEase(dead) : 1);
    if (dead) { // the flash
      ctx.globalCompositeOperation = 'lighter';
      const fl = Math.max(0, 1 - dead * 3); const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 3);
      gr.addColorStop(0, netRgb(R, 0.8 * fl)); gr.addColorStop(1, netRgb(R, 0)); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
    }
    const gro = ctx.createRadialGradient(0, 0, 0, 0, 0, 2.6); gro.addColorStop(0, netRgb(R, 0.22)); gro.addColorStop(1, netRgb(R, 0));
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gro; ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, Math.PI * 2); ctx.fill();
    fig.shards.forEach((p, i) => {
      let x = p.x; let y = p.y; let a = p.a + Math.sin(t * netTurns(162) + i) * 0.15;
      if (p.orbit) { const aa = p.a0 + t * p.orbit; x = Math.cos(aa) * p.r; y = Math.sin(aa) * p.r * 0.8; }
      x += Math.sin(t * netTurns(220) + i * 1.7) * 0.04; y += Math.cos(t * netTurns(181) + i * 2.3) * 0.04;
      if (gl && netHash(i + Math.floor(t * 9)) > 0.6) x += (netHash(i * 3 + Math.floor(t * 9)) - 0.5) * 0.5;
      if (dead) { const d = netEase(dead) * 3.2; const l = Math.hypot(x, y) || 1; x += (x / l) * d * (0.6 + netHash(i) * 0.8); y += (y / l) * d * (0.6 + netHash(i + 9) * 0.8) - d * 0.2; a += dead * 6 * (netHash(i + 3) - 0.5); }
      const s = p.s;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a % (Math.PI * 2));
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.55, s * 0.6); ctx.lineTo(-s * 0.6, s * 0.35); ctx.closePath();
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = 'rgba(18,0,4,0.92)'; ctx.fill();
      ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = netRgb(R, 0.9); ctx.lineWidth = 0.05; ctx.stroke();
      ctx.restore();
    });
    if (!dead) for (const [ex, ey] of fig.eyes) { ctx.fillStyle = 'rgba(255,220,220,0.95)'; ctx.beginPath(); ctx.arc(ex, ey, 0.07, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = netRgb(R, 0.5); ctx.beginPath(); ctx.arc(ex, ey, 0.2, 0, Math.PI * 2); ctx.fill(); }
    if (gl && !dead) { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = netRgb([80, 220, 255], 0.25); ctx.fillRect(-2.4, (netHash(Math.floor(t * 9) + 5) - 0.5) * 3, 4.8, 0.18); }
    ctx.restore();
  }

  // the floor indicator: one copy at each long side of the table (the far one turned), on the runner's turn
  renderIndicator() {
    const sv = this.sv;
    const act = [...this.st.values()].find((s) => s.act);
    const j = act ? act.last : null;
    const sig = j ? JSON.stringify([j.floor, j.floors.map((f) => [f.k, f.br, f.ice, f.dead]), sv.W, sv.H, sv.ppi, sv.hud, sv.hudBoth]) : '';
    if (sig === this.indSig) return;
    this.indSig = sig;
    if (!this.ind) { this.ind = ['near', 'far'].map((side) => { const el = document.createElement('div'); el.className = `sv-net-ind ${side}`; sv.tableOv.append(el); return el; }); }
    for (const el of this.ind) el.classList.toggle('on', !!j);
    if (!j) return; // (audit YJ30: it keeps its pips and fades out with the NET)
    const pipCls = (f, i) => `sv-net-pip k-${f.k === '?' ? 'unknown' : f.k}${i + 1 === j.floor ? ' cur' : ''}${i + 1 < j.floor ? ' past' : ''}${f.br ? ' br' : ''}${f.dead ? ' dead' : ''}${i + 1 >= 7 ? ' deep' : i + 1 >= 5 ? ' mag' : ''}`;
    const fs = Math.round(sv.ppi * 0.4 * (sv.hud || 1) * 100) / 100;
    const shape = JSON.stringify([j.floors.map((f) => [f.k, f.br]), fs]);
    this.ind.forEach((el, side) => {
      el.style.fontSize = `${fs}px`;
      el.style.display = side === 1 && sv.hudBoth === false ? 'none' : '';
      el.classList.toggle('red', j.floor >= 5);
      const crit = el.querySelector('.sv-net-crit');
      if (el.dataset.shape === shape) { // (audit YJ30: same floors: only the classes move, so the lit pip eases to its new floor)
        el.querySelectorAll('.sv-net-pip').forEach((p, i) => { p.className = pipCls(j.floors[i], i); });
        if (j.floor === 8 && !crit) { const c = document.createElement('b'); c.className = 'sv-net-crit'; c.textContent = 'CRITICAL'; el.append(c); }
        if (j.floor !== 8 && crit) crit.remove();
        return;
      }
      el.innerHTML = ''; el.dataset.shape = shape;
      const head = document.createElement('b'); head.className = 'sv-net-head'; head.textContent = 'NET'; el.append(head);
      const row = document.createElement('div'); row.className = 'sv-net-row'; el.append(row);
      j.floors.forEach((f, i) => {
        const p = document.createElement('i');
        p.className = pipCls(f, i);
        p.innerHTML = f.k === '?' ? '<span>?</span>' : icon(NETRUN.floorOf(f.k).icon);
        const n = document.createElement('small'); n.textContent = String(i + 1); p.append(n);
        if (f.br) { const fk = document.createElement('em'); fk.innerHTML = icon('git-fork'); p.append(fk); }
        row.append(p);
      });
      if (j.floor === 8) { const c = document.createElement('b'); c.className = 'sv-net-crit'; c.textContent = 'CRITICAL'; el.append(c); } // (floor 8: all red)
    });
  }
  destroy() {
    if (this.gl) { this.gl.L.destroy(); this.gl.el.remove(); this.gl = null; }
    if (this.c2) { this.c2.el.remove(); this.c2 = null; }
    this.wc = null; this.markRunner(null);
    if (this.ind) { for (const el of this.ind) el.remove(); this.ind = null; }
    this.sv.root.classList.remove('sv-net-on');
  }
  // (audit 25 Dec 2026: and the hole in the light, the weather and the rest: jacked out while nothing was drawn, under a blackout, it stayed)
  clearDrawn() { this.maskLayers(null); this.dimTokens(null); if (this.c2) { this.c2.ctx.setTransform(1, 0, 0, 1, 0, 0); this.c2.ctx.clearRect(0, 0, this.c2.el.width, this.c2.el.height); } if (this.gl) this.gl.L.clear(); this.sv.root.classList.remove('sv-net-on'); this.markRunner(null); this.stats.hidden = false; }
}
