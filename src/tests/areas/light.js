// Effects, light, darkness and weather
'use strict';

module.exports = (area) => {
  area.title('Effects, light and weather');
  let own = null;
  area.before(async (K) => { await K.openDemo(); own = await K.newMap('Light (test)', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });

  const M = (t) => t.store.map(own);
  // as on a PC without a graphics card (true), on any PC (trees.js has the same): the engine's tiles and water drop out
  const noCard = async (t, on) => { await t.g(`Trees.never(${on})`); await t.t(`Trees.never(${on})`); await t.settle(); };
  const clean = async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    for (const f of [...M(t).fx]) t.handle('fx.remove', { mapId: own, id: f.id });
    for (const w of [...M(t).weather.layers]) t.handle('weather.remove', { mapId: own, id: w.id });
    t.handle('light.update', { mapId: own, darkness: 0 });
    await t.settle();
    return M(t);
  };
  // (Beta 3.60) Effects → Elements: pick an effect by its tile ('r:mist', 'e:smoke'), a shape tool at the side
  const element = async (t, key) => { await t.g(`(() => { Play.setTool('fx'); if (Play.ui.fxMode !== 'place' && Play.ui.fxMode !== 'paint') Play.ui.fxMode = 'paint'; if (['roof', 'dapple', 'godrays'].includes(Play.ui.region)) Play.ui.region = 'mist'; if (['window', 'shaft', 'flare', 'glass', 'sunpatch'].includes(Play.ui.emitter)) Play.ui.emitter = 'smoke'; Play.ui.fxFam = 'all'; Play.openPop('fx'); document.querySelector('#pop .fx-gal .fx-t[data-v="${key}"]').click(); })()`); await t.sleep(250); }; // (Beta 3.64: a daylight in hand is Lights; review 14 Dec 2026: so are the five new kinds)
  const select = async (t) => { await t.g(`(() => { if (!document.querySelector('#pop .os-tabs2')) { Play.setTool('fx'); Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.openPop('fx'); } const b = document.querySelector('#pop .os-tabs2 .tile[data-v="fxt-select"]'); if (b && !b.classList.contains('on')) b.click(); })()`); await t.sleep(250); }; // (Beta 3.66: markers and outlines show with the Select tool, and only it picks)
  const shape = async (t, v) => { await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="fxt-${v}"]').click()`); await t.sleep(250); };
  // how dark the TV is at a point of the map: 0 (lit) to 255 (black)
  const dark = async (t, x, y) => { const p = await t.t(`window.__table.probeMap('light', ${x}, ${y})`); return p ? p[3] : null; };

  area.quick('E opens Effects; a click on the map places a torch that gives light (Beta 3.54: Light sources → Flame)', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.key('E');
    t.eq(await t.tool(), 'fx', 'the tool after E');
    t.eq(await t.popTitle(), 'Effects', 'the panel after E');
    await t.g(`Object.assign(Play.ui.lt, { group: 'flame', flame: 'torch', color: '', lit: true, reach: null, sat: null, intensity: 1, size: 1 }); Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.openPop('fx')`);
    const at = await t.scr(18 * k, 6 * k);
    await t.click(at.x, at.y);
    await t.until(() => M(t).fx.length === 1, 3000, 'the effect');
    const torch = M(t).fx[0];
    t.eq(torch.preset, 'torch', 'what was placed');
    t.ok(torch.bright > 0, 'it gives light', torch);
    await t.until(async () => { const d = await t.tvDebug(); return d.fx && (d.fx.emitters >= 1 || d.fx.lights >= 1 || d.fx.particles > 0); }, 4000, 'the torch on the TV').catch(async (e) => { throw new Error(`${e.message} (the TV says ${JSON.stringify((await t.tvDebug()).fx)})`); });
  });

  area.quick('an effect\'s marker can be dragged to move it', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const r = await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'torch', x: 18 * k, y: 6 * k, r: 1 });
    t.gm().webContents.focus();
    await t.key('E');
    const id = M(t).fx[0].id;
    t.eq(await t.count(`.sv-handle[data-id="${id}"]`), 0, 'no marker without the Select tool (Beta 3.66)');
    await select(t);
    const h = await t.until(() => t.rect(`.sv-handle[data-id="${id}"]`), 3000, 'the marker');
    const a = { ...M(t).fx[0] };
    await t.drag({ x: h.cx, y: h.cy }, { x: h.cx + 60, y: h.cy + 30 }, 6);
    const b = M(t).fx[0];
    t.ok(Math.hypot(b.x - a.x, b.y - a.y) > 0.2 * k, 'the effect moved', [a.x, a.y, b.x, b.y, r]);
    // YF22: E again, with Effects open, switches between Select and the effect in hand
    const selOn = () => t.g(`[Play.ui.fxSel, !!document.querySelector('#pop .os-tabs2 .tile[data-v="fxt-select"].on')]`);
    await t.key('E'); await t.sleep(250);
    t.eq(await selOn(), [false, false], 'E: Select off, the effect in hand');
    await t.key('E'); await t.sleep(250);
    t.eq(await selOn(), [true, true], 'E again: Select on, its tab lit');
  });

  // M2 (open point): an effect's Speed changed: its own clock goes on from where it was (no jump), at the new pace
  area.quick('changing an effect\'s Speed doesn\'t make it jump: its clock goes on from where it was', async (t) => {
    const F = require('../../renderer/fx-data');
    const m = await clean(t); const k = m.grid.size;
    await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'torch', x: 14 * k, y: 7 * k, r: 1, bright: 20, dim: 20 });
    const id = M(t).fx[0].id;
    const now = () => Date.now() / 1000 - F.TBASE;
    for (const sp of [2.5, 0.35, 1.7]) {
      const before = F.phaseT(M(t).fx.find((f) => f.id === id), now());
      t.handle('fx.update', { mapId: own, id, speed: sp });
      const fx = M(t).fx.find((f) => f.id === id);
      const after = F.phaseT(fx, now());
      t.ok(Math.abs(after - before) < 0.05, `to Speed ${sp}: the clock goes on where it was`, [before, after]);
      t.near(F.phaseT(fx, now() + 1) - F.phaseT(fx, now()), sp, 0.01, `and runs at ${sp}`);
    }
  });

  // M1 (open point): a geyser building up: two frames close together look nearly the same (before, the bubbles and
  // rings jumped to new places every frame, as their rate rose with the time multiplied in)
  area.quick('a geyser building up changes little from one frame to the next', async (t) => {
    const r = await t.g(`(() => {
      const fx = { id: 'm1-geyser', kind: 'emitter', preset: 'geyser', r: 3, intensity: 1, speed: 1 };
      // (at the real clock, millions of seconds: where the old rate × time jumped most) the next eruption from now
      const T = Date.now() / 1000 - 1.7e9; let te = null;
      for (let tt = T; tt < T + 200 && te == null; tt += 0.05) if (Creatures.erupting(fx, tt) && !Creatures.erupting(fx, tt - 0.05)) te = tt;
      const tb = te - 3; // three seconds before it erupts
      const shot = (tt) => { const c = document.createElement('canvas'); c.width = 240; c.height = 240; const g = c.getContext('2d'); g.setTransform(30, 0, 0, 30, 0, 0); FX.emitter(g, fx, 4, 4, tt, 1); return g.getImageData(0, 0, 240, 240).data; };
      const a = shot(tb); const b = shot(tb + 1 / 120);
      let moved = 0; let lit = 0;
      for (let i = 3; i < a.length; i += 4) { if (a[i] > 20 || b[i] > 20) lit++; if (Math.abs(a[i] - b[i]) > 60) moved++; }
      return { moved, lit, share: lit ? moved / lit : 0 };
    })()`);
    t.ok(r.lit > 200, 'the geyser is drawn', r);
    t.ok(r.share < 0.015, 'what changed in 1/120 s of the build-up (the old code: about 3 %; the new about 1 %)', r); // (Beta 3.68: was 0.01, failed now and then at 1.05 %)
  });

  // K6 (open point): a fire that is put out draws nothing, so with nothing else moving the TV stops redrawing
  area.quick('a fire put out lets the TV rest; lit again, it moves again', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'torch', x: 14 * k, y: 7 * k, r: 1, bright: 20, dim: 20 });
    const id = M(t).fx[0].id;
    await t.until(async () => (await t.tvDebug()).fx.animating, 4000, 'the TV draws the flame');
    await t.cmd('fx.lit', { mapId: own, id, on: false });
    await t.until(async () => !(await t.tvDebug()).fx.animating, 4000, 'put out: the TV rests');
    await t.cmd('fx.lit', { mapId: own, id, on: true });
    await t.until(async () => (await t.tvDebug()).fx.animating, 4000, 'lit again: it moves');
  });

  // K1/K2 (open points): a painted mist makes its fill patterns and its mask once, not again every frame. Drawn here
  // straight onto a canvas, 20 frames (a test TV behind the GM window draws nothing: the browser rests covered windows)
  area.quick('a painted mist makes no new fill patterns or masks from frame to frame', async (t) => {
    const r = await t.g(`(() => {
      const c = document.createElement('canvas'); c.width = 640; c.height = 360; const ctx = c.getContext('2d');
      ctx.setTransform(20, 0, 0, 20, 0, 0);
      const f = { id: 'k2-test', kind: 'region', preset: 'mist', intensity: 1, density: 1, speed: 1, strokes: [{ sid: 'a', r: 2, pts: [6, 8, 24, 8] }] };
      const P = CanvasRenderingContext2D.prototype; const cp = P.createPattern; const mk = document.createElement; let pats = 0; let cans = 0;
      FX.region(ctx, f, 1e8, 1); // (warm: its tiles, patterns and mask)
      P.createPattern = function (...a) { pats++; return cp.apply(this, a); };
      document.createElement = function (tag, ...a) { if (String(tag).toLowerCase() === 'canvas') cans++; return mk.call(this, tag, ...a); };
      try { for (let i = 1; i <= 20; i++) FX.region(ctx, f, 1e8 + i / 30, 1); } finally { P.createPattern = cp; document.createElement = mk; }
      return { pats, cans };
    })()`);
    t.eq(r, { pats: 0, cans: 0 }, 'new patterns and new canvases in 20 frames of mist (were 2 to 4 patterns a frame)');
  });

  // a light a token carries: its marker is a badge on the token's rim (upper left), not on its face; a click picks it
  area.quick('a carried light\'s marker sits on the token\'s rim, upper left, and a click picks the light', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const tid = (await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 12.5 * k, y: 8.5 * k, size: 1 })).selected;
    try {
      await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'torch', attachTo: tid, x: 12.5 * k, y: 8.5 * k, bright: 20, dim: 20 });
      const fid = M(t).fx.find((f) => f.attachTo === tid).id;
      t.gm().webContents.focus();
      await t.key('E');
      await select(t);
      const h = await t.until(() => t.rect(`.sv-handle.rim[data-id="${fid}"]`), 3000, 'the marker on the rim');
      const tk = await t.rect(`.sv-token[data-id="${tid}"]`);
      const d = Math.hypot(h.cx - tk.cx, h.cy - tk.cy);
      t.ok(h.cx < tk.cx && h.cy < tk.cy && d > tk.w * 0.4, 'upper left, out on the rim (not on the face)', { h, tk, d });
      await t.click(h.cx, h.cy);
      await t.until(() => t.g(`Play.ui.selFx === ${JSON.stringify(fid)}`), 3000, 'a click picks the light');
    } finally { await t.cmd('layer.remove', { mapId: own, id: tid }); }
  });

  // (YF12) Sparkles in hand, a click on a token: the token carries them; it moves, they follow; Leave here drops them
  area.quick('YF12: Sparkles clicked on a token ride on it, and Leave here drops them', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const tid = (await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 12.5 * k, y: 8.5 * k, size: 1 })).selected;
    try {
      t.gm().webContents.focus();
      await element(t, 'e:sparkles');
      t.eq([await t.g('Play.ui.fxMode'), await t.g('Play.ui.emitter')], ['place', 'sparkles'], 'Sparkles in hand');
      const tk = await t.until(() => t.rect(`.sv-token[data-id="${tid}"]`), 3000, 'the token');
      await t.click(tk.cx, tk.cy);
      await t.until(() => M(t).fx.some((f) => f.preset === 'sparkles'), 3000, 'the sparkles');
      const f = M(t).fx.find((x) => x.preset === 'sparkles');
      t.eq(f.attachTo, tid, 'the token carries them');
      t.handle('layer.update', { mapId: own, id: tid, x: 16.5 * k, y: 8.5 * k }); await t.settle();
      const p = await t.g(`Play.view().fxPos(${JSON.stringify(f)})`);
      t.near(p.x, 16.5 * k, 0.5, 'they follow the token');
      t.handle('fx.update', { mapId: own, id: f.id, attachTo: null, x: p.x, y: p.y }); // (what Leave here sends)
      t.eq(M(t).fx.find((x) => x.id === f.id).attachTo, null, 'left there');
    } finally { await t.cmd('layer.remove', { mapId: own, id: tid }); }
  });

  // (YF14) ] sizes what is in hand: Portal's Size; the look is kept for the next start
  area.quick('YF14: Portal in hand, ] makes it bigger; its look is kept', async (t) => {
    await clean(t);
    t.gm().webContents.focus();
    await element(t, 'e:portal');
    await t.g(`Play.ui.look.size = 1`);
    await t.key(']'); await t.sleep(200);
    t.near(await t.g('Play.ui.look.size'), 1.1, 0.001, 'Size after ]');
    t.ok(await t.g(`JSON.parse(localStorage.getItem('fxLooks') || '{}')['e:portal'].size === 1.1`), 'kept for the next start');
    await t.key('['); await t.g(`Play.closePop(); Play.setTool('select')`);
  });

  // Beta 3.9: a map turned with everything on it. A painted area away from the middle kept its old cut-out (its
  // points moved, their number did not), so it showed nothing at its new place.
  area.quick('painted areas follow when the map is turned, also away from the middle (Beta 3.9)', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const geo = await t.g(`(() => { const v = Play.view(); const p = v.bgPlacement(); const r = v.tableRectInMap(); return { p, r }; })()`);
    const piv = { x: geo.r.x + geo.r.w / 2, y: geo.r.y + geo.r.h / 2 };
    const cen = { x: geo.p.x + geo.p.w / 2, y: geo.p.y + geo.p.h / 2 };
    const rot0 = m.bg.rotation || 0;
    const a = { x: piv.x + 5 * k, y: piv.y };
    const areas = { water: 'atmo', mist: 'atmo', ice: 'atmo', darkness: 'veil', sway: 'sway' };
    for (const preset of Object.keys(areas)) t.handle('fx.stroke', { mapId: own, id: `turn-${preset}`, preset, sid: 's1', r: 1.2 * k, pts: [a.x - 0.5 * k, a.y, a.x + 0.5 * k, a.y] });
    const drawn = (x, y) => t.t(`(() => { const o = {}; for (const [p, L] of ${JSON.stringify(Object.entries(areas))}) { const q = window.__table.probeMap(L, ${x}, ${y}); o[L] = Math.max(o[L] || 0, q ? q[3] : 0); } return o; })()`);
    const all = (d) => d && Object.values(d).every((v) => v > 0);
    try {
      await t.until(async () => all(await drawn(a.x, a.y)), 6000, 'the areas on the TV');
      t.handle('bg.turn', { mapId: own, to: rot0 + 90, mode: 'all', pivot: piv, center: cen });
      const s = M(t).fx.find((f) => f.id === 'turn-water').strokes[0].pts;
      const b = { x: (s[0] + s[2]) / 2, y: (s[1] + s[3]) / 2 };
      t.near(b.x, piv.x, 0.01, 'a quarter turn round the middle of the table: the area lies below it now'); t.near(b.y, piv.y + 5 * k, 0.01, 'five squares below');
      await t.until(async () => all(await drawn(b.x, b.y)), 6000, 'every area to be drawn at its new place').catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await drawn(b.x, b.y))}`); });
      t.eq(Object.values(await drawn(a.x, a.y)).filter((v) => v > 0).length, 0, 'layers that still show something at the old place');
    } finally {
      t.handle('bg.turn', { mapId: own, to: rot0, mode: 'all', pivot: piv, center: cen });
    }
  });

  // review 14 Dec 2026, second walkthrough (Glinn: "I want it just to be a default that it just comes in over two
  // seconds"): new weather fades in and the old out over FXDATA.CHANGE_S; a snapshot "At once" stays at once; the
  // command weather.fade does nothing. On a map in memory, no window
  area.quick('Weather and light come in over 2 s; a snapshot at once stays at once', async (t) => {
    const MS = require('../../mapstate'); const FD = require('../../renderer/fx-data'); const was = MS.CHANGE.s;
    try {
      MS.CHANGE.s = FD.CHANGE_S;
      const m = MS.emptyMap('x'); const now = Date.now();
      MS.apply(m, 'weather.preset', { name: 'Rain', layers: [{ type: 'rain' }] });
      t.ok(m.weather.layers.length === 1 && m.weather.layers[0].born >= now, 'new weather is born now and fades in', m.weather.layers);
      MS.apply(m, 'weather.preset', { name: 'Snow', layers: [{ type: 'snow' }] });
      t.eq(m.weather.layers.map((l) => [l.type, !!l.dying]), [['rain', true], ['snow', false]], 'the old fades out meanwhile');
      t.eq(MS.expire(m, Date.now() + 2100) && m.weather.layers.map((l) => l.type), ['snow'], 'gone after 2 s');
      MS.apply(m, 'light.update', { darkness: 0.8, fade: true });
      t.eq(m.light.from && m.light.from.s, 2, 'light.update fade: true: over 2 s');
      t.eq(MS.apply(m, 'weather.fade', { fade: 10 }).changed, null, 'weather.fade does nothing');
      t.ok(!('fade' in MS.emptyMap('y').weather), 'a new map has no weather.fade');
      const snap = MS.sceneOf(MS.emptyMap('z')); // (a snapshot of a bright map without weather)
      MS.apply(m, 'scene.apply', { scene: snap, fade: 0 });
      t.eq([m.weather.layers.length, !!m.light.from], [0, false], 'a snapshot At once: weather and light at once');
      MS.CHANGE.s = 0;
      MS.apply(m, 'weather.preset', { name: 'Rain', layers: [{ type: 'rain' }] });
      t.eq(m.weather.layers.map((l) => l.born), [0], 'the self-test\'s own: at once');
    } finally { MS.CHANGE.s = was; }
  });

  // bug hunt MP3 and FX2 (30 Nov 2026)
  area.quick('a painted line that only crosses the table is drawn on the TV; a big box has its dots all over it', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const tr = await t.g(`Play.view().tableRectInMap()`);
    const cx = tr.x + tr.w / 2; const cy = tr.y + tr.h / 2;
    // one stroke of mist from far left of the table to far right of it: no point of it is anywhere near the table
    t.handle('fx.stroke', { mapId: own, id: 'mp3-line', preset: 'mist', sid: 's1', r: 1.5 * k, pts: [tr.x - 40 * k, cy, tr.x + tr.w + 40 * k, cy] });
    await t.until(async () => { const q = await t.t(`window.__table.probeMap('atmo', ${cx}, ${cy})`); return q && q[3] > 0; }, 6000, 'the mist on the TV where the line crosses the table');
    t.handle('fx.remove', { mapId: own, id: 'mp3-line' });
    // FX2: a box of 30 by 20 squares
    t.handle('fx.shape', { mapId: own, id: 'fx2-box', preset: 'lava', sid: 's1', shape: 'rect', x: 0, y: 0, w: 30 * k, h: 20 * k });
    const dots = (M(t).fx.find((f) => f.id === 'fx2-box').strokes || []).filter((s) => s.nm).map((s) => s.pts[1] / k);
    t.ok(dots.length > 300 && dots.length <= 400, 'a few hundred dots', dots.length);
    t.ok(Math.min(...dots) < 2 && Math.max(...dots) > 18, 'from its top row to its bottom row', [Math.min(...dots), Math.max(...dots)]);
    t.handle('fx.remove', { mapId: own, id: 'fx2-box' });
    await t.settle();
  });

  area.quick('Sway moves the map picture where it is painted, and nothing else (Beta 3.1)', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('fx.stroke', { mapId: own, id: 'sway-test', preset: 'sway', sid: 's1', r: 2 * k, pts: [6 * k, 6 * k, 10 * k, 6.5 * k, 14 * k, 6 * k] });
    await t.until(async () => (await t.t(`window.__table.coverage('sway')`)) > 0.005, 6000, 'the Sway layer on the TV');
    const probe = (x, y) => t.t(`window.__table.probeMap('sway', ${x}, ${y})`);
    const at = [[8 * k, 6 * k], [10 * k, 6.3 * k], [12 * k, 6 * k], [9 * k, 5.5 * k]];
    const a = []; for (const [x, y] of at) a.push(await probe(x, y));
    t.ok(a.every((p) => p && p[3] > 200), 'inside the painted area the layer shows the map picture', a);
    await t.sleep(700);
    const b = []; for (const [x, y] of at) b.push(await probe(x, y));
    const moved = a.some((p, i) => p && b[i] && Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]) > 6);
    t.ok(moved, 'it moves', { a, b });
    const out = await probe(24 * k, 14 * k);
    t.ok(!out || out[3] === 0, 'outside the painted area nothing is drawn', out);
    // (Beta 3.2) the map's colours (Build → Map) go over the moving picture too, so Sway doesn't change the colours
    t.handle('bg.look', { mapId: own, sat: 0.3, warm: 0.5 });
    const looks = () => t.t(`(() => { const L = document.querySelector('.tv-layer.shown'); return [L.querySelector('.sv-bg').style.filter, L.querySelector('.sv-sway').style.filter]; })()`);
    await t.until(async () => { const [a1, b1] = await looks(); return !!a1 && a1 === b1; }, 3000, 'the map\'s colours on the Sway layer too');
    t.handle('bg.look', { mapId: own, bright: 1, contrast: 1, sat: 1, warm: 0 });
    await t.until(async () => { const [a1, b1] = await looks(); return !a1 && !b1; }, 3000, 'plain colours on both again');
    t.handle('fx.remove', { mapId: own, id: 'sway-test' });
    await t.until(async () => (await t.t(`window.__table.coverage('sway')`)) === 0, 4000, 'the layer empty again');
  });

  area.quick('Roof keeps the weather off where it is painted, and only there (Beta 3.1)', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    // (underwater light: it covers the whole map; fog banks and sand drift in patches and made the check flaky)
    t.handle('weather.preset', { mapId: own, name: 'Underwater', layers: [{ type: 'caustics', amount: 2, opacity: 1, speed: 1 }] });
    await t.until(async () => (await t.t(`window.__table.coverage('weather')`)) > 0.05, 6000, 'the weather on the TV');
    // how many of 35 points in a box (in squares) have weather on them
    const hits = (x0, y0, x1, y1) => t.t(`(() => { let n = 0; for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) { const p = window.__table.probeMap('weather', ${x0 * k} + (${(x1 - x0) * k}) * (i + 0.5) / 7, ${y0 * k} + (${(y1 - y0) * k}) * (j + 0.5) / 5); if (p && p[3] > 3) n++; } return n; })()`);
    const roofBox = [7, 5.5, 13, 9]; const outBox = [14, 5.5, 20, 9];
    await t.until(async () => (await hits(...roofBox)) >= 4, 6000, 'before: the weather over the house too'); // (it drifts in)
    t.handle('fx.stroke', { mapId: own, id: 'roof-test', preset: 'roof', sid: 's1', r: 3 * k, pts: [6 * k, 7.25 * k, 14 * k, 7.25 * k] });
    await t.until(async () => (await hits(...roofBox)) === 0, 6000, 'no weather under the roof');
    await t.until(async () => (await hits(...outBox)) >= 4 && (await hits(...roofBox)) === 0, 6000, 'the weather to go on outside it (and stay off under it)'); // (the drifting weather is patchy)
    t.handle('fx.remove', { mapId: own, id: 'roof-test' });
    t.handle('weather.preset', { mapId: own, name: 'None', layers: [] });
    await t.until(async () => (await t.t(`window.__table.coverage('weather')`)) === 0, 6000, 'the weather gone again');
  });

  area.deep('in the dark a light opens a hole: lit near the torch, dark far from it; at 100 % the rest is pitch black', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: 10 * k, y: 8 * k, r: 4 * k });
    await t.cmd('light.update', { mapId: own, darkness: 0.7 });
    const far = await t.until(async () => { const v = await dark(t, 24 * k, 14 * k); return v > 120 && v; }, 15000, 'the darkness on the TV');
    const near = await dark(t, 10 * k, 8 * k);
    t.ok(near < far - 60, 'it is clearly lighter at the torch', [near, far]);
    t.ok(far < 250, 'at 70 % the map still shows through', far);
    await t.cmd('light.update', { mapId: own, darkness: 1 });
    await t.until(async () => (await dark(t, 24 * k, 14 * k)) >= 250, 15000, 'pitch black far from the light');
    t.ok(await dark(t, 10 * k, 8 * k) < 150, 'the torch still cuts through', await dark(t, 10 * k, 8 * k));
  }, { ms: 60000 });

  // 29 Nov 2026 (Glinn's yes): where lights overlap, the strongest counts. That was worked out by reading a canvas back
  // and walking every pixel, twice in every frame; now the graphics card does it (fx.js maxLights)
  area.deep('lights that overlap in the dark are worked out by the graphics card, and the TV shows the same as the old way gave', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    for (const [x, color] of [[10, '#ff4040'], [13, '#40a0ff']]) {
      const r = await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: x * k, y: 8 * k, r: 4 * k });
      await t.cmd('fx.update', { mapId: own, id: r.id, flicker: false, color });
    }
    await t.cmd('light.update', { mapId: own, darkness: 0.8 });
    await t.until(async () => (await dark(t, 24 * k, 14 * k)) > 120, 15000, 'the darkness on the TV');
    const P = [[10, 8], [11.5, 8], [13, 8], [11.5, 10], [8, 8], [15, 9], [11.5, 6.5], [24, 14]];
    const sample = async () => {
      await t.t('window.__table.treeProbe(null)'); await t.sleep(250); // (a picture drawn anew)
      const out = [];
      for (const [x, y] of P) for (const layer of ['light', 'glow']) { const c = await t.t(`window.__table.probeMap(${JSON.stringify(layer)}, ${x * k}, ${y * k})`); out.push([Math.round((c[0] * c[3]) / 255), Math.round((c[1] * c[3]) / 255), Math.round((c[2] * c[3]) / 255), c[3]]); }
      return out;
    };
    try {
      await t.t('FX.maxWay(null)');
      const i0 = await t.t('FX.maxInfo()');
      const card = await sample();
      const i1 = await t.t('FX.maxInfo()');
      await t.t(`FX.maxWay('cpu')`);
      const old = await sample();
      const i2 = await t.t('FX.maxInfo()');
      t.ok(i2.cpu > i1.cpu, 'the old way ran when asked for', [i1, i2]);
      t.ok(old[0][3] < old[old.length - 2][3] - 60, 'lit at the torch, dark far from it', [old[0], old[old.length - 2]]);
      t.ok(old[3][3] > 8 && old[1][3] > 8, 'the lights throw their colour', [old[1], old[3]]);
      if (!i1.card) { t.note('no graphics card for it here: the old way is used, and only that was checked'); return; }
      t.ok(i1.gl > i0.gl && i1.cpu === i0.cpu, 'the graphics card worked them out, nothing was read back', [i0, i1]);
      const worst = Math.max(...card.map((c, i) => Math.max(...c.map((v, j) => Math.abs(v - old[i][j])))));
      t.ok(worst <= 3, 'the same picture both ways, at eight places, the darkness and the colour (the biggest difference of 255)', { worst, card, old });
      t.note(`the biggest difference between the two ways: ${worst} of 255`);
    } finally { await t.t('FX.maxWay(null)'); }
  }, { ms: 60000 });

  // Beta 3.68 (Glinn: a wall torch beside a door lit the whole far side through the thin wall line): a light on a wall
  // lights only its own side of that wall; doors and windows in the same wall let none of it through
  area.quick('Beta 3.68: a wall torch beside an open door lights only its own side of the wall', async (t) => {
    const r = await t.g(`(() => {
      const walls = [{ id: 'a', x1: 5, y1: 0, x2: 5, y2: 2 }, { id: 'd', x1: 5, y1: 2, x2: 5, y2: 3, door: 1, open: true },
        { id: 'b', x1: 5, y1: 3, x2: 5, y2: 6 }, { id: 'win', x1: 5, y1: 6, x2: 5, y2: 7, kind: 'window' }, { id: 'c', x1: 5, y1: 7, x2: 5, y2: 9 }];
      const map = { id: 'zz-walltorch', grid: { size: 1 }, vision: { on: true }, walls, layers: [], fx: [] };
      const torch = { id: 't', kind: 'emitter', holder: 'wall_torch', wall: 'b', x: 4.6, y: 3.3, rotation: 90 };
      const onLine = { ...torch, id: 't2', x: 5, y: 4.5 };
      const at = (p, x, y) => !!p && Vision.inPoly(p, x, y);
      const T = Vision.lightPoly(map, torch.x, torch.y, 12, torch);
      const plain = Vision.lightPoly(map, torch.x, torch.y, 12, { id: 'p', kind: 'light', x: torch.x, y: torch.y });
      const L = Vision.lightPoly(map, onLine.x, onLine.y, 12, onLine);
      return { room: at(T, 3, 1), roomBelow: at(T, 3, 8), door: at(T, 8, 0.5), window: at(T, 5.5, 10.5), plainDoor: at(plain, 8, 0.5),
        lineRoom: at(L, 3, 4.5), lineFar: at(L, 7, 4.5) };
    })()`);
    t.ok(r.room && r.roomBelow, 'it lights its own room', r);
    t.ok(!r.door && !r.window, 'nothing through the open door or the window beside it', r);
    t.ok(r.plainDoor, 'a light that is not on a wall still shines through the open door', r);
    t.ok(r.lineRoom && !r.lineFar, 'a wall torch right on the line: its side from the way it is turned', r);
  });

  // Beta 3.49: the lights that come with the app (a picture with the app's own flame or glow on it), from Light sources
  // on any map: a lamp post where clicked, a wall torch on the wall near the click; a wall stops its light
  area.deep('Beta 3.49: Light sources → With its holder: a lamp post where clicked gives light; a wall torch sits on the wall near the click and the wall stops its light', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    for (const w of [...M(t).walls]) t.handle('wall.remove', { mapId: own, id: w.id });
    await t.g(`Object.assign(Play.ui.lt, { group: 'holder', holder: 'wall_torch', color: '', lit: true, reach: null, sat: null, intensity: 1, size: 1 }); Play.setTool('fx'); Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.openPop('fx')`);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .light-card .tile')].map((b) => b.textContent.trim())`), ['Wall torch', 'Wall lantern', 'Lamp post', 'Street lamp', 'Candles', 'Cooking fire'], 'Holder: the six lights with their holder');
    await t.clickText('#pop .light-card .tile', 'Lamp post');
    let at = await t.scr(10 * k, 8 * k); await t.click(at.x, at.y);
    const lamp = await t.until(() => M(t).fx.find((f) => f.holder), 4000, 'a lamp post');
    const glow = lamp;
    t.eq([lamp.holder, glow.kind, glow.preset, glow.bright, glow.dim, glow.hidden, glow.lit], ['lamp_post', 'emitter', 'glow', 30, 60, false, undefined], 'one light: its holder and a glow with a lantern\'s light', glow);
    t.ok(Math.abs(lamp.x - 10 * k) < 0.1 * k && Math.abs(lamp.y - 8 * k) < 0.1 * k && !M(t).layers.some((l) => l.fixture), 'where clicked; no picture of its own', [lamp.x, lamp.y]);
    await t.until(async () => (await t.count(`.sv-holder[data-id="h-${lamp.id}"]`)) === 1, 3000, 'its holder drawn on your screen');
    await t.cmd('light.update', { mapId: own, darkness: 1 });
    await t.until(async () => (await dark(t, 24 * k, 14 * k)) >= 250, 15000, 'pitch black far from the lamp');
    t.ok(await dark(t, 10.5 * k, 8.5 * k) < 150, 'the lamp cuts through the dark', await dark(t, 10.5 * k, 8.5 * k));
    // a wall, and a wall torch clicked beside it: on the wall, turned to it; no light behind the wall
    t.handle('fx.remove', { mapId: own, id: lamp.id });
    t.eq(M(t).fx.length, 0, 'the lamp gone with its glow');
    t.handle('wall.add', { mapId: own, segs: [[16 * k, 4 * k, 16 * k, 12 * k]] });
    await t.settle();
    await t.clickText('#pop .light-card .tile', 'Wall torch');
    at = await t.scr(16.4 * k, 8 * k); await t.click(at.x, at.y);
    const torch = await t.until(() => M(t).fx.find((f) => f.holder), 4000, 'a wall torch');
    t.ok(torch.x > 16.1 * k && torch.x < 16.5 * k && Math.abs(Math.abs(torch.rotation) - 90) < 1, 'on the wall\'s side that was clicked, turned to the wall', [torch.x / k, torch.rotation]);
    await t.until(async () => (await dark(t, 17.5 * k, 8 * k)) < 150, 15000, 'light in front of the wall');
    t.ok(await dark(t, 14 * k, 8 * k) >= 250, 'none behind it', await dark(t, 14 * k, 8 * k));
    t.ok(torch.wall && M(t).walls.some((w) => w.id === torch.wall), 'hung on that wall', torch.wall);
    t.handle('fx.remove', { mapId: own, id: torch.id });
    for (const w of [...M(t).walls]) t.handle('wall.remove', { mapId: own, id: w.id });
  }, { ms: 90000 });

  // Beta 3.68 (Glinn): Layers: a section folds at its title; two or more of a kind are one row (folded) that opens to each
  area.quick('Beta 3.68: Layers: sections fold, and three candles are one row that opens to each', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    for (let i = 0; i < 3; i++) t.handle('fx.add', { mapId: own, kind: 'light', preset: 'candle', x: (4 + i) * k, y: 4 * k, bright: 5, dim: 10 });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: 9 * k, y: 4 * k, bright: 20, dim: 40 });
    await t.settle();
    // (22 Dec 2026) the groups are folded at first, with their count; what is picked on the map opens its own
    await t.g(`Play.ui.lyFold = {}; Play.setTool('select'); Play.openPop('layers')`);
    await t.until(() => t.count('#pop .layer-group'), 3000, 'Layers');
    t.eq([await t.count('#pop .layer-row'), await t.text('#pop .layer-group[data-g="Lights"] .layer-n')], [0, '4'], 'every group folded at first, with its count');
    const torch = M(t).fx.find((f) => f.preset === 'torch').id;
    await t.g(`Play.ui.selFx = ${JSON.stringify(torch)}; Play.openPop('layers')`);
    await t.until(async () => (await t.count('#pop .layer-kind')) === 1, 3000, 'the torch picked: its group opens by itself');
    await t.clickSel('#pop .layer-group[data-g="Lights"]');
    await t.until(async () => (await t.count('#pop .layer-row')) === 0, 3000, 'it can be folded all the same');
    await t.g(`Play.ui.selFx = null; Play.ui.lyFold = { 's:Lights': true }; Play.openPop('layers')`);
    await t.until(async () => (await t.count('#pop .layer-kind')) === 1, 3000, 'Layers with one kind row');
    const kindRow = () => t.g(`(() => { const r = document.querySelector('#pop .layer-kind'); return r && { text: r.querySelector('.layer-main').textContent.trim(), n: r.querySelector('.layer-n').textContent }; })()`);
    const kr = await kindRow();
    t.ok(kr && kr.n === '3' && !/Torch/.test(kr.text), 'the three candles: one row with 3', kr);
    t.eq(await t.count('#pop .layer-row.in-kind'), 0, 'folded at first');
    t.eq(await t.count('#pop .layer-row:not(.layer-kind):not(.in-kind)'), 1, 'the torch has its own row');
    await t.clickSel('#pop .layer-kind .layer-main');
    await t.until(async () => (await t.count('#pop .layer-row.in-kind')) === 3, 3000, 'opened: each candle');
    await t.clickSel('#pop .layer-kind .lt-bulb');
    await t.until(() => M(t).fx.filter((f) => f.preset === 'candle').every((f) => f.lit === false), 3000, 'its bulb puts them all out');
    t.ok(M(t).fx.find((f) => f.preset === 'torch').lit !== false, 'the torch stays lit');
    await t.clickSel('#pop .layer-kind .icon-btn[aria-label^="Hide them all"]');
    await t.until(() => M(t).fx.filter((f) => f.preset === 'candle').every((f) => f.hidden), 3000, 'its eye hides them all');
    await t.clickSel('#pop .layer-group[data-g="Lights"]');
    await t.until(async () => (await t.count('#pop .layer-row')) === 0, 3000, 'Lights folded: no rows');
    t.eq(await t.text('#pop .layer-group[data-g="Lights"] .layer-n'), '4', 'the folded section says how many');
    await t.clickSel('#pop .layer-group[data-g="Lights"]');
    await t.until(async () => (await t.count('#pop .layer-row.in-kind')) === 3, 3000, 'open again, as it was left');
    await t.clickSel('#pop .layer-kind .icon-btn[aria-label="Remove them all"]');
    await t.until(() => M(t).fx.length === 1, 3000, 'its trash removes the three');
    await t.cmd('history.undo', { mapId: own });
    await t.until(() => M(t).fx.length === 4, 3000, 'one Undo brings all three back');
    await t.g(`Play.closePop()`);
  });

  // Beta 3.68 (Glinn): Effects → Lights shows where a click puts the light, as Draw does; Select and Place beside it
  // are solid (the one on was see-through)
  area.deep('Beta 3.68: Effects → Lights shows where the next light goes; Select and Place are solid', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    for (const w of [...M(t).walls]) t.handle('wall.remove', { mapId: own, id: w.id });
    t.handle('wall.add', { mapId: own, segs: [[16 * k, 4 * k, 16 * k, 12 * k]] });
    await t.settle();
    await t.g(`Object.assign(Play.ui.lt, { group: 'holder', holder: 'wall_torch', color: '', lit: true, reach: null, sat: null, intensity: 1, size: 1 }); Play.setTool('fx'); Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.ui.fxSel = false; Play.openPop('fx')`);
    await t.sleep(400);
    const bg = await t.g(`[...document.querySelectorAll('.os-tabs2.g-lights .tile')].map((b) => getComputedStyle(b).backgroundImage !== 'none' || !/rgba\\(0, 0, 0, 0\\)|transparent/.test(getComputedStyle(b).backgroundColor))`);
    t.ok(bg.length === 2 && bg.every(Boolean), 'Select and Place: both solid', bg);
    const ghost = async (x, y) => { const at = await t.scr(x, y); await t.mouse('mouseMove', at.x, at.y); await t.sleep(150);
      return t.g(`(() => { const b = document.querySelector('.lt-ghost .lt-ghost-box'); const r = document.querySelector('.lt-ghost .lt-ghost-ring');
        if (!r) return null; const v = Play.view(); const q = (e) => { const c = e.getBoundingClientRect(); return v.toMap(c.left + c.width / 2, c.top + c.height / 2); };
        return { box: b ? q(b) : null, ring: q(r), faint: r.getAttribute('opacity'), px: Math.round(r.getScreenCTM().a * +r.getAttribute('stroke-width') * 10) / 10 }; })()`); };
    let g1 = await ghost(16.4 * k, 8 * k);
    t.ok(g1 && Math.abs(g1.px - 1.5) < 0.3, 'thin: the ring drawn 1.5 pixels wide', g1);
    t.ok(g1 && g1.box && g1.box.x > 16.05 * k && g1.box.x < 16.5 * k && Math.abs(g1.box.y - 8 * k) < 0.1 * k && g1.faint === '1', 'a wall torch: its box on the wall\'s face where the click would put it', g1);
    g1 = await ghost(10 * k, 8 * k);
    t.ok(g1 && g1.box && g1.faint === '0.4', 'no wall near: faint', g1);
    await t.g(`Object.assign(Play.ui.lt, { group: 'plain', plain: 'torch' }); Play.openPop('fx')`);
    g1 = await ghost(10 * k, 6 * k);
    t.ok(g1 && !g1.box && Math.abs(g1.ring.x - 10 * k) < 0.1 * k && Math.abs(g1.ring.y - 6 * k) < 0.1 * k, 'just light: a ring at the pointer', g1);
    await t.g(`Play.ui.fxSel = true; Play.openPop('fx')`);
    t.eq(await ghost(10 * k, 6 * k), null, 'none with the Select tool');
    // YF19: a Portal in hand: a dashed ring of the size it lands at follows the pointer
    await t.g(`Play.ui.fxSel = false; Play.ui.fxMode = 'place'; Play.ui.emitter = 'portal'; Play.ui.look.size = 2; Play.openPop('fx')`);
    g1 = await ghost(10 * k, 6 * k);
    const rr = await t.g(`(() => { const r = document.querySelector('.lt-ghost .fx-ghost-ring'); return r ? +r.getAttribute('r') : null; })()`);
    t.ok(g1 && Math.abs(g1.ring.x - 10 * k) < 0.1 * k && rr && Math.abs(rr - 1.4 * 2 * k) < 0.01 * k, 'YF19: a Portal in hand: a ring where and how big it lands', [g1, rr]);
    await t.g(`Play.ui.look.size = 1`);
    await t.g(`Play.ui.fxSel = false; Play.setTool('select')`);
    for (const w of [...M(t).walls]) t.handle('wall.remove', { mapId: own, id: w.id });
  }, { ms: 60000 });

  // Beta 3.51 (Glinn): by day a light in its own colour throws no colour on the map (only its flame burns); it comes in
  // with the dark. A light given a colour colours the map by day too. For every light: flames, presets, the app's lights
  area.deep('Beta 3.51: by day a light in its own colour throws no colour on the map; it comes in with the dark; a picked colour shows by day too', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const glow = async (x, y) => { const p = await t.t(`window.__table.probeMap('glow', ${x}, ${y})`); return p ? p[3] : 0; };
    await t.cmd('fx.fixture', { mapId: own, kind: 'lamp_post', x: 8 * k, y: 8 * k });
    await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'lantern', x: 8 * k, y: 16 * k, bright: 30, dim: 60, color: '#ffd28a' });
    await t.cmd('fx.fixture', { mapId: own, kind: 'lamp_post', x: 24 * k, y: 8 * k, color: '#55ff55' });
    await t.sleep(1200);
    const day = [await glow(9 * k, 9 * k), await glow(9 * k, 17 * k), await glow(25 * k, 9 * k)];
    t.ok(day[0] < 6 && day[1] < 6, 'daylight: no colour from the lamp of the app nor from the Lantern preset, each in its own colour', day);
    t.ok(day[2] > 12, 'daylight: the green one colours the map', day);
    await t.cmd('light.update', { mapId: own, darkness: 0.2 });
    const dusk = await t.until(async () => { const v = await glow(9 * k, 9 * k); return v > 3 && v; }, 15000, 'a little colour at dusk');
    await t.cmd('light.update', { mapId: own, darkness: 0.6 });
    const dark = await t.until(async () => { const v = await glow(9 * k, 9 * k); return v > dusk + 6 && v; }, 15000, 'its colour in the dark');
    t.ok((await glow(9 * k, 17 * k)) > 12, 'the Lantern preset as well', [dusk, dark]);
    // a reach of its own, and changed afterwards
    const lamp = M(t).fx.find((x) => x.holder);
    await t.cmd('fx.lightSet', { mapId: own, id: lamp.id, bright: 10 });
    const f = M(t).fx.find((x) => x.id === lamp.id);
    t.eq([f.bright, f.dim], [10, 20], 'Reach: bright and dim together');
    await t.cmd('fx.lightSet', { mapId: own, id: lamp.id, color: '#3366ff' });
    t.eq([f.color, f.sat], ['#3366ff', 0.7], 'a colour picked afterwards: strong');
    await t.cmd('fx.lightSet', { mapId: own, id: lamp.id, color: '' });
    t.eq([f.color, f.sat], ['#ffd28a', undefined], 'back to its own colour');
    for (const x of [...M(t).fx]) t.handle('fx.remove', { mapId: own, id: x.id });
  }, { ms: 90000 });

  // Beta 3.54 (Glinn: a flame removed in Effects left its holder behind, which could not be removed): a light is one
  // thing. Maps from before fold the picture and its flame together when they open (and after any change).
  area.quick('Beta 3.54: lights from before (a picture and its flame) become one light; a picture whose flame was removed becomes a light that is put out', async (t) => {
    const ms = require('../../mapstate');
    const old = { name: 'old', grid: { size: 1 }, layers: [
      { id: 'la', role: 'asset', kind: 'image', x: 5, y: 3.278, w: 0.171, rotation: 90, name: 'Wall torch', fixture: { kind: 'wall_torch', fx: 'xa' } },
      { id: 'lb', role: 'asset', kind: 'image', x: 8, y: 8, w: 0.329, rotation: 0, hidden: true, name: 'Lamp post', fixture: { kind: 'lamp_post', fx: 'xgone' } },
      { id: 'lc', role: 'asset', kind: 'image', x: 9, y: 9, w: 0.342, rotation: 0, name: 'Wall torch', fixture: { kind: 'wall_torch', fx: 'xa' } }], // (a copy that shared its flame)
    fx: [
      { id: 'xa', kind: 'emitter', preset: 'torch', x: 5, y: 3.278, r: 0.2, color: '#55ff55', sat: 0.7, hidden: true, bright: 15, dim: 30, flicker: true, fixture: 'la' },
      { id: 'xz', kind: 'emitter', preset: 'glow', x: 1, y: 1, r: 0.3, hidden: false, bright: 30, dim: 60, fixture: 'lgone' }, // (its picture was gone)
      { id: 'xs', kind: 'emitter', preset: 'smoke', x: 2, y: 2, r: 1, hidden: false }] };
    const m = ms.normalize(JSON.parse(JSON.stringify(old)));
    t.eq(m.layers.length, 0, 'the pictures are gone');
    const a = m.fx.find((f) => f.id === 'xa');
    t.eq([a.holder, a.x, a.y, a.rotation, a.lit, a.hidden, a.color, a.bright, a.fixture], ['wall_torch', 5, 3.278, 90, false, false, '#55ff55', 15, undefined], 'picture and flame: one light, put out as it was, in its colour', a);
    const b = m.fx.find((f) => f.holder === 'lamp_post');
    t.ok(b && b.lit === false && b.hidden === true && b.x === 8 && b.preset === 'glow' && b.bright === 30, 'a picture without its flame: a lamp post, put out, hidden as its picture was', b);
    const c = m.fx.filter((f) => f.holder === 'wall_torch');
    t.ok(c.length === 2 && c[1].id !== 'xa' && c[1].x === 9 && c[1].hs === 2, 'a copied picture: a light of its own (made twice as big: its holder too)', c.map((x) => [x.id, x.x, x.hs]));
    t.ok(!m.fx.some((f) => f.id === 'xz') && m.fx.some((f) => f.id === 'xs'), 'a flame whose picture was gone goes; other effects stay');
    // a map that is open: the next change folds it too
    const m2 = ms.normalize({ name: 'open' });
    m2.layers.push(JSON.parse(JSON.stringify(old.layers[0]))); m2.fx.push(JSON.parse(JSON.stringify(old.fx[0])));
    ms.apply(m2, 'fx.update', { id: 'xa', intensity: 1 });
    t.ok(!m2.layers.length && m2.fx.length === 1 && m2.fx[0].holder === 'wall_torch', 'folded after a change', m2.fx);
    // one thing: removed, nothing is left; put out and hidden apart
    t.eq(ms.apply(m2, 'fx.lit', { id: 'xa', on: true }).changed, 'all', 'lit');
    t.eq([m2.fx[0].lit, m2.fx[0].hidden], [undefined, false], 'lit, not hidden');
    ms.apply(m2, 'fx.remove', { id: 'xa' });
    t.ok(!m2.fx.length && !m2.layers.length, 'removed: nothing left behind');
  });

  area.quick('Beta 3.54: on a drawn map a wall light goes with its wall (another wall right there keeps it); Undo brings both back; a light standing free stays', async (t) => {
    const ms = require('../../mapstate');
    const media = () => ({});
    const m = ms.normalize({ name: 'drawn', grid: { size: 1 }, os: { items: [] } });
    const walls = (list) => ms.apply(m, 'os.result', { walls: list.map(([key, c]) => ({ key, c })) }, media);
    walls([['top', [0, 0, 10, 0]], ['left', [0, 0, 0, 10]]]);
    const wid = (key) => (m.walls.find((w) => w.os === key) || {}).id;
    const top = ms.apply(m, 'fx.fixture', { kind: 'wall_torch', x: 5, y: 0.5, wall: wid('top') }).id;
    const left = ms.apply(m, 'fx.fixture', { kind: 'wall_lantern', x: 0.5, y: 5, wall: wid('left') }).id;
    const lamp = ms.apply(m, 'fx.fixture', { kind: 'lamp_post', x: 5, y: 5 }).id;
    const ids = () => m.fx.map((f) => f.id);
    const h = new ms.History();
    h.before(m, null, 'os.add', 'Erased'); // (the drawing changed: an undo step; its walls come after, without one)
    walls([['top', [0, 0, 10, 0]]]);
    t.ok(ids().includes(top) && !ids().includes(left) && ids().includes(lamp), 'the left wall gone: its lantern goes; the torch on the top wall and the lamp post stay', ids());
    walls([['top2', [0, 0.1, 10, 0.1]]]);
    t.ok(ids().includes(top) && m.fx.find((f) => f.id === top).wall === wid('top2'), 'the top wall made anew right there: the torch is hung on it', m.fx.find((f) => f.id === top));
    h.step(m, 'undo');
    t.ok(ids().includes(left) && ids().includes(top) && m.walls.some((w) => w.id === m.fx.find((f) => f.id === left).wall), 'Undo: the wall and its lantern back', ids());
    walls([]);
    t.eq(ids(), [lamp], 'no walls at all: only the lamp post is left');
  });

  area.deep('Beta 3.54: a light is one thing: the Light panel picks and changes it; put out it keeps its holder; hidden it leaves the TV; one row in Layers; Delete in Effects takes it all; Place has no torches; only the Select tool asks', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    for (const w of [...M(t).walls]) t.handle('wall.remove', { mapId: own, id: w.id });
    const fxNow = (id) => M(t).fx.find((f) => f.id === id);
    // Place: no torches, campfires or candles any more (they are lights)
    await t.g(`Play.setTool('fx'); Play.ui.fxMode = 'place'; Play.ui.fxFam = 'all'; Play.openPop('fx')`);
    const place = await t.g(`[...document.querySelectorAll('#pop .fx-gal .fx-t')].map((b) => b.textContent.trim())`);
    t.ok(!['Torch', 'Campfire', 'Candles'].some((x) => place.includes(x)) && place.includes('Smoke') && place.includes('Magic glow'), 'Elements keeps the rest', place);
    // Light sources: Holder, Flame, Just light
    await t.g(`Object.assign(Play.ui.lt, { group: 'holder', holder: 'cooking_fire', color: '', lit: true, reach: null, sat: null, intensity: 1, size: 1 }); Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.openPop('fx')`);
    const tilesNow = () => t.g(`[...document.querySelectorAll('#pop .lt-kinds .tile')].map((b) => b.textContent.trim())`);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .lt-groups .seg-btn')].map((b) => b.textContent.trim())`), ['Holder', 'Flame', 'Just light', 'Daylight'], 'four kinds of light (Beta 3.64: Daylight)');
    await t.clickText('#pop .lt-groups .seg-btn', 'Flame');
    t.eq(await tilesNow(), ['Torch', 'Campfire', 'Candles'], 'Flame');
    await t.clickText('#pop .lt-groups .seg-btn', 'Just light');
    t.eq(await tilesNow(), ['Candle', 'Torch', 'Lantern', 'Light cantrip', 'Moonlight', 'Bullseye lantern'], 'Just light');
    await t.clickText('#pop .lt-groups .seg-btn', 'Holder');
    t.eq((await tilesNow()).length, 6, 'Holder');
    let at = await t.scr(10 * k, 8 * k); await t.click(at.x, at.y);
    const fire = await t.until(() => M(t).fx.find((f) => f.holder === 'cooking_fire'), 4000, 'a cooking fire');
    // its marker picks it: the same rows now change it
    await select(t);
    const hm = await t.until(() => t.rect(`.sv-handle[data-id="${fire.id}"]`), 3000, 'its marker');
    await t.click(hm.cx, hm.cy);
    await t.until(() => t.g('Play.ui.selFx').then((v) => v === fire.id), 3000, 'picked');
    await t.until(async () => (await t.count('#pop .lt-remove')) === 1, 3000, 'the panel of the picked light');
    t.eq([await t.text('#pop .look-head b'), await t.count('#pop .lt-kinds')], ['Cooking fire', 0], 'its name, no kinds');
    await t.send(own);
    // put out: no flame and no light, the holder stays; not hidden
    await t.clickText('#pop .lt-lit .seg-btn', 'Unlit');
    await t.until(() => fxNow(fire.id).lit === false, 3000, 'put out');
    t.eq(fxNow(fire.id).hidden, false, 'not hidden: the players see the cold fire');
    await t.until(async () => (await t.t(`[...document.querySelectorAll('.sv-holder')].filter((e) => e.style.display !== 'none').length`)) === 1, 4000, 'its holder on the TV');
    await t.until(async () => { const d = await t.tvDebug(); return d.fx && d.fx.emitters === 0; }, 4000, 'no flame on the TV');
    await t.clickText('#pop .lt-lit .seg-btn', 'Lit');
    await t.until(async () => { const d = await t.tvDebug(); return d.fx && d.fx.emitters === 1; }, 4000, 'its flame on the TV again');
    // hidden (the eye): holder and flame leave the TV; it stays lit
    t.handle('fx.update', { mapId: own, id: fire.id, hidden: true });
    await t.until(async () => (await t.t(`[...document.querySelectorAll('.sv-holder')].filter((e) => e.style.display !== 'none').length`)) === 0, 4000, 'hidden: its holder gone from the TV');
    await t.until(async () => { const d = await t.tvDebug(); return d.fx && d.fx.emitters === 0; }, 4000, 'and its flame');
    t.eq(fxNow(fire.id).lit, undefined, 'still lit');
    t.handle('fx.update', { mapId: own, id: fire.id, hidden: false });
    // Layers: one row, with a bulb
    await t.g(`Play.ui.lyFold = { 's:Lights': true }; Play.openPop('layers')`);
    await t.until(async () => (await t.count('#pop .layer-row')) >= 1, 3000, 'Layers');
    const rows = await t.g(`[...document.querySelectorAll('#pop .layer-list > *')].map((e) => e.textContent.trim()).filter(Boolean)`);
    t.ok(rows.includes('Lights') && rows.filter((r) => r.startsWith('Cooking fire')).length === 1 && (await t.count('#pop .layer-row .lt-bulb.on')) === 1, 'one row under Lights, lit', rows);
    await t.clickSel('#pop .layer-row .lt-bulb');
    await t.until(() => fxNow(fire.id).lit === false, 3000, 'the bulb puts it out');
    await t.clickSel('#pop .layer-row .lt-bulb');
    await t.until(() => fxNow(fire.id).lit !== false, 3000, 'and lights it');
    // Delete in Effects takes the whole light (in 3.53 it left the holder behind)
    await t.g(`Play.setTool('fx'); Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.openPop('fx')`);
    await select(t);
    const hm2 = await t.until(() => t.rect(`.sv-handle[data-id="${fire.id}"]`), 3000, 'its marker');
    await t.click(hm2.cx, hm2.cy);
    await t.until(() => t.g('Play.ui.selFx').then((v) => v === fire.id), 3000, 'picked again');
    t.gm().webContents.focus();
    await t.key('Delete');
    await t.until(() => !M(t).fx.length, 3000, 'Delete: the light gone');
    await t.until(async () => (await t.count('.sv-holder')) === 0, 3000, 'its holder too, on your screen');
    t.ok(!M(t).layers.some((l) => l.role === 'asset'), 'no picture left behind');
    await t.cmd('history.undo', {});
    await t.until(() => fxNow(fire.id), 3000, 'Undo brings it back whole');
    await t.until(async () => (await t.count(`.sv-holder[data-id="h-${fire.id}"]`)) === 1, 3000, 'with its holder');
    // only the Select tool asks: a fog stroke that starts on it does its job
    await t.g(`Play.setTool('fog')`);
    at = await t.scr(fire.x, fire.y); await t.click(at.x, at.y); await t.sleep(300);
    t.eq(await t.count('.light-ask'), 0, 'the Fog tool does not ask');
    await t.g(`Play.setTool('select')`);
    await t.click(at.x, at.y);
    await t.until(async () => (await t.count('.light-ask')) === 1, 3000, 'the Select tool asks');
    t.eq(await t.text('.light-ask b'), 'Put out the cooking fire?', 'it asks');
    await t.clickText('.light-ask .btn', 'Yes');
    await t.until(() => fxNow(fire.id).lit === false, 3000, 'put out');
    // a flame and just light ask too
    const fl = (await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'campfire', x: 16 * k, y: 8 * k, r: 1.2 * k, bright: 20, dim: 40 })).selected;
    at = await t.scr(16 * k, 8 * k); await t.click(at.x, at.y);
    await t.until(async () => (await t.count('.light-ask')) === 1, 3000, 'a campfire asks');
    t.eq(await t.text('.light-ask b'), 'Put out the campfire?', 'the campfire');
    await t.clickText('.light-ask .btn', 'No');
    t.ok(fxNow(fl).lit !== false, 'No: it burns on');
    for (const x of [...M(t).fx]) t.handle('fx.remove', { mapId: own, id: x.id });
  }, { ms: 120000 });

  area.deep('without darkness the light layer leaves the map alone', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    await t.sleep(600);
    t.ok(await dark(t, 24 * k, 14 * k) < 20, 'no darkness is drawn', await dark(t, 24 * k, 14 * k));
  });

  area.deep('rain covers the whole TV and stops when the layer is removed', async (t) => {
    await clean(t);
    const r = await t.cmd('weather.add', { mapId: own, type: 'rain' });
    t.eq(M(t).weather.layers.map((l) => l.type), ['rain'], 'the weather on the map');
    await t.until(async () => (await t.t(`window.__table.coverage('weather')`)) > 0.002, 8000, 'rain on the TV');
    await t.cmd('weather.remove', { mapId: own, id: r.selected });
    await t.until(async () => (await t.t(`window.__table.coverage('weather')`)) < 0.0005, 8000, 'the rain to stop');
  });

  area.deep('mist painted with the mouse becomes an area on the map and drifts on the TV', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.key('E');
    await element(t, 'r:mist'); await shape(t, 'brush');
    await t.drag(await t.scr(15 * k, 9 * k), await t.scr(22 * k, 10 * k), 12);
    const mist = await t.until(() => M(t).fx.find((f) => f.kind === 'region' && f.preset === 'mist'), 3000, 'the mist area');
    t.ok(mist.strokes.length === 1 && mist.strokes[0].pts.length / 2 >= 4, 'one stroke that follows the mouse', mist.strokes.map((s) => s.pts.length / 2));
    await t.until(async () => (await t.t(`window.__table.coverage('atmo')`)) > 0.002, 8000, 'the mist on the TV');
  });

  area.deep('Paint → Box and Round lie where the mouse is, off the grid (review 14 Dec, point 5; they snapped since Beta 3.41); Erase takes painted effects away, with the brush or (Alt) with a box', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    // (in squares of the map's grid, which need not begin at the map's corner)
    const ox = m.grid.ox || 0; const oy = m.grid.oy || 0; const X = (n) => ox + n * k; const Y = (n) => oy + n * k;
    const sq = (pts) => pts.map((v, i) => Math.round(((v - (i % 2 ? oy : ox)) / k) * 100) / 100);
    const near = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.06); // (in squares: a pixel or so of the mouse)
    await t.g(`Play.setTool('fx'); Play.ui.fxMode = 'paint'; Play.ui.paintShape = 'brush'; Play.openPop('fx')`);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.textContent)`), ['Select', 'Box', 'Round', 'Brush', 'Erase'], 'Select and four ways to paint, at the side (Beta 3.60; 3.66: Select)');
    t.ok(await t.findText('#pop .ctl-label', 'Brush size'), 'the brush has a size');
    await element(t, 'r:acid');
    await shape(t, 'box');
    t.ok(await t.g(`[...document.querySelectorAll('#pop .ctl')].some((c) => c.classList.contains('ctl-grey') && /Brush size/.test(c.textContent) && c.querySelector('input[type=range]').disabled)`), 'YF14: a box: the brush size stays in place, greyed (was: gone, and the panel jumped)');
    // a drag that begins and ends a little off the grid's lines: the box lies where the mouse was, not on the lines
    await t.sleep(250); // allow the panel to finish switching shape before the drag
    await t.drag(await t.scr(X(16.2), Y(5.1)), await t.scr(X(20.9), Y(8.8)), 8);
    const acid = () => M(t).fx.find((f) => f.kind === 'region' && f.preset === 'acid');
    await t.until(() => acid(), 3000, 'the box of acid');
    const outline = acid().strokes[0];
    t.ok(outline.poly && !outline.cut, 'an outline, filled');
    t.ok(near(sq(outline.pts), [16.2, 5.1, 20.9, 5.1, 20.9, 8.8, 16.2, 8.8]), 'its corners where the mouse began and ended, not on the grid\'s lines', sq(outline.pts));
    t.ok(outline.line && outline.line[2] > outline.line[0] && outline.line[1] === outline.line[3], 'it flows along its longer side, the way it was dragged', outline.line);
    const alpha = (x, y) => t.t(`Math.max(...['surf','atmo'].map(layer => (window.__table.probeMap(layer, ${X(x)}, ${Y(y)}) || [0, 0, 0, 0])[3]))`);
    await t.until(async () => (await alpha(18.5, 7)) > 40, 8000, 'the acid on the TV');
    t.ok((await alpha(22.5, 7)) < 8 && (await alpha(18.5, 10.5)) < 8 && (await alpha(14.5, 7)) < 8, 'nothing of it outside the box', [await alpha(22.5, 7), await alpha(18.5, 10.5), await alpha(14.5, 7)]);
    // a round with Shift: a circle; it joins the same area
    await shape(t, 'round');
    await t.drag(await t.scr(X(21.8), Y(5)), await t.scr(X(24.7), Y(9.2)), 8, ['shift']); // (YF4: it starts within a square of the box)
    await t.until(() => acid().strokes.filter((st) => st.poly).length === 2, 3000, 'the round');
    const ring = acid().strokes.filter((st) => st.poly)[1].pts; const xs = ring.filter((_, i) => i % 2 === 0); const ys = ring.filter((_, i) => i % 2 === 1);
    const rb = sq([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    t.ok(near(rb, [21.8, 5, 26, 9.2]), 'a circle 4.2 squares across (the longer side of the drag), from where the drag began', rb);
    t.eq(M(t).fx.filter((f) => f.kind === 'region').length, 1, 'box and round are one area');
    // Alt with Box erases a box: the middle of the acid goes, its rim stays
    await shape(t, 'box');
    await t.drag(await t.scr(X(17.5), Y(6)), await t.scr(X(19.5), Y(8)), 8, ['alt']);
    await t.until(() => acid().strokes.some((st) => st.cut), 3000, 'the erased box');
    const cut = acid().strokes.find((st) => st.cut);
    t.ok(near(sq(cut.pts), [17.5, 6, 19.5, 6, 19.5, 8, 17.5, 8]), 'the erasing box where the mouse was too', sq(cut.pts));
    await t.until(async () => (await alpha(18.5, 7)) < 8, 8000, 'the middle free of acid on the TV');
    t.ok((await alpha(16.6, 7)) > 40 && (await alpha(20.4, 7)) > 40, 'the rest stays', [await alpha(16.6, 7), await alpha(20.4, 7)]);
    // Erase: the brush takes the round away altogether, in one step that undo brings back
    await shape(t, 'erase');
    t.eq([await t.text('#pop .fx-ban .cap b'), await t.count('#pop .fx-panel .swatches'), await t.count('#pop .fx-gal .fx-t.on')], ['Erase', 0, 0], 'erasing: no effect in hand, no colour');
    await t.g('Play.ui.paintIn = 8'); // (a brush as wide as the round, on a table zoomed as it is)
    const r0 = await t.g(`Play.ui.paintIn / 2 / Play.state().map.view.zoom`);
    for (let y = 5; y <= 9; y += Math.max(0.5, (r0 / k) * 1.2)) await t.drag(await t.scr(X(22.5), Y(y)), await t.scr(X(27.5), Y(y)), 6);
    await t.until(async () => (await alpha(25, 7)) < 8, 8000, 'the round gone from the TV');
    t.ok((await alpha(16.6, 7)) > 40, 'the box is still there', await alpha(16.6, 7));
    // what is erased everywhere leaves no empty area behind
    t.handle('fx.cut', { mapId: own, sid: 'all', shape: 'rect', x: X(10), y: Y(2), w: 22 * k, h: 12 * k });
    await t.settle();
    t.eq(M(t).fx.filter((f) => f.kind === 'region').length, 0, 'an area with nothing left goes');
    t.handle('history.undo', { mapId: own }); await t.settle();
    t.eq(M(t).fx.filter((f) => f.kind === 'region').length, 1, 'undo brings it back');
    await t.g(`Play.ui.paintIn = 2; Play.ui.paintShape = 'box'`);
  }, { ms: 120000 });

  area.deep('Beta 3.60: Effects in three groups: Scene (time of day, weather, wind, Indoors), Lights, Elements (picture tiles by family); each effect keeps its own look; letting go places nothing; another colour starts a new area', async (t) => {
    await noCard(t, true); try { // (written for a PC without a graphics card: with one the engine draws these, see Trees)
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.fxMode = 'weather'; Play.ui.fxOnMap = true; Play.ui.wxOpen = null; Play.ui.wxMore = false; Play.ui.folds = {}; Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxFly = false; Play.ui.paintShape = 'box'`);
    await t.key('E');
    const groups = () => t.g(`[...document.querySelectorAll('#pop .fx-groups .tile')].map((b) => b.textContent + (b.classList.contains('open') ? '*' : ''))`);
    const group = async (g) => { await t.g(`document.querySelector('#pop .fx-groups .tile[data-g="${g}"]').click()`); await t.sleep(300); };
    t.eq(await groups(), ['Scene*', 'Lights', 'Elements', 'Wind', 'Sounds'], 'five groups at the side, Scene open');
    // Scene: the whole map's weather (review 14 Dec 2026, point 13: its light is on top of Lights)
    t.eq([await t.count('#pop .fx-moods'), await t.count('#pop .ml-block'), !!(await t.findText('#pop .fx-sec', 'Light'))], [0, 0, false], 'Scene: no time of day, no Darkness, no Light heading');
    t.eq([await t.count('#pop .wx-fade'), !!(await t.findText('#pop .hint, #pop .ctl-label', 'Changes come in'))], [0, false], 'review 14 Dec, second walkthrough: no Changes come in in Scene\'s foot');
    const mixes = await t.g(`[...document.querySelectorAll('#pop .wx-presets .tile')].map((b) => b.textContent)`);
    t.ok(mixes.length === require('../../renderer/fx-data').WEATHER.length && mixes[0] === 'None' && (await t.count('#pop .wx-add')) === 0, 'every mix in one list (22 Dec 2026: no More any more); no single-layer tiles', mixes);
    await t.clickText('#pop .wx-presets .tile', 'Rain');
    await group('lights');
    // (point 13) Lights: Map light on top (the setup order), the lights you place under it
    t.eq(await t.g(`(() => { const b = document.querySelector('#pop .fx-panel > .ml-block'); return [!!b && b === b.parentNode.firstElementChild, b && b.querySelector('.fx-sec').textContent.trim(), [...b.querySelectorAll('.fx-moods .tile')].map((x) => x.textContent), [...b.querySelectorAll(':scope > .ctl-slider .ctl-label, :scope > .ctl > .ctl-label, :scope > .ml-fade .ctl-label, .fold-label')].map((x) => x.textContent), !!b.nextElementSibling && b.nextElementSibling.classList.contains('light-card')]; })()`),
      [true, 'Map light', ['Day', 'Dawn', 'Dusk', 'Night', 'Cave'], ['Darkness', 'Colour of the dark'], true], 'Lights: Map light on top (time of day, Darkness, Colour of the dark), the lights under it');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .ml-block .color-row .swatch')].map((b) => b.dataset.v || (b.classList.contains('pick') ? 'pick' : '?'))`), ['#03040a', '#0a1634', '#1b0a2a', '#07160d', '#3a1d48', '#5c2c08', '#3a0a0c', '#04222c', '#1e1f24', 'pick'], 'the colour of the dark: its nine swatches and Any colour, as a light\'s colour');
    // (review 14 Dec, second walkthrough) one line, filled from edge to edge: the first swatch at the row's left, Any colour at its right
    t.eq(await t.g(`(() => { const r = document.querySelector('#pop .ml-block .color-row'); const b = r.getBoundingClientRect(); const s = [...r.children].map((x) => x.getBoundingClientRect()); return [new Set(s.map((x) => Math.round(x.top))).size, Math.abs(s[0].left - b.left) <= 1, Math.abs(s[s.length - 1].right - b.right) <= 1, s.every((x) => x.width >= 18 && Math.abs(x.width - x.height) <= 1)]; })()`),
      [1, true, true, true], 'Colour of the dark: one line, from edge to edge, square swatches of 18 px or more');
    // (review 14 Dec, second walkthrough, Glinn: "one line of colors, and at the very end is the color picker") Colour of
    // its light the same way: one line, Any colour last at the right edge, the same swatch size as Colour of the dark
    t.eq(await t.g(`(() => { const rows = [...document.querySelectorAll('#pop .fx-panel .color-row')].filter((r) => r.offsetParent); return rows.map((r) => { const b = r.getBoundingClientRect(); const s = [...r.children].map((x) => x.getBoundingClientRect()); return [r.closest('.ctl').querySelector('.ctl-label').textContent, new Set(s.map((x) => Math.round(x.top))).size, r.lastElementChild.classList.contains('pick'), Math.abs(s[s.length - 1].right - b.right) <= 1, Math.round(s[0].width)]; }); })()`),
      [['Colour of the dark', 1, true, true, 24], ['Colour of its light', 1, true, true, 24]], 'Lights: both colour rows one line, Any colour last at the edge, about 24 px swatches');
    await t.g(`document.querySelector('#pop .fx-moods .tile[data-v="night"]').click()`);
    await t.until(() => M(t).light.mood === 'night' && M(t).weather.layers.length === 2, 4000, 'night (Lights) and rain (Scene)');
    t.ok([...(await t.g(`[...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent)`))].some((x) => /^Night/.test(x)), 'YE28: a toast names the mood', await t.text('#toasts'));
    { // (YE31) after Dawn a colour of the dark is lit; by day the switches that only work in the dark are greyed, still there
      const mood = async (v) => { await t.g(`document.querySelector('#pop .fx-moods .tile[data-v="${v}"]').click()`); await t.until(() => M(t).light.mood === v, 3000, v); await t.sleep(300); };
      await mood('dawn');
      t.ok(await t.g(`!!document.querySelector('#pop .ml-block .swatch.on[data-v="#3a1d48"]')`), 'YE31: after Dawn its colour of the dark is lit');
      // (review 14 Dec, second walkthrough) no More in Map light: Moths round the lights went, Remember and Forget lit
      // areas are in Fog → Sight only
      t.eq([await t.count('#pop .ml-block .fold-row'), !!(await t.findText('#pop .ctl-toggle', 'Remember lit areas')), !!(await t.findText('#pop .ctl-toggle', 'Moths round the lights'))], [0, false, false], 'Map light: no More, no Remember lit areas, no Moths');
      // (point 13) any colour of the dark, end to end: the picker, the map, the TV's darkness
      await t.g(`(() => { const i = document.querySelector('#pop .ml-block .swatch.pick input'); i.value = '#3366aa'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await t.until(() => M(t).light.tint === '#3366aa', 3000, 'a colour of one\'s own on the map');
      await t.until(() => t.g(`(() => { const p = document.querySelector('#pop .ml-block .swatch.pick'); return p.classList.contains('on') && !document.querySelector('#pop .ml-block button.swatch.on'); })()`), 2000, 'the picker lit, no swatch');
      await t.cmd('light.update', { mapId: own, darkness: 1 });
      const px = await t.until(async () => { const p = await t.t(`window.__table.probeMap('light', ${24 * k}, ${14 * k})`); return p && p[3] > 240 && p; }, 15000, 'pitch dark on the TV');
      t.ok(Math.abs(px[0] - 0x33) < 14 && Math.abs(px[1] - 0x66) < 14 && Math.abs(px[2] - 0xaa) < 14, 'the TV\'s dark in that colour', px);
      // (review 14 Dec, second walkthrough) no Changes come in: a time of day comes in over FXDATA.CHANGE_S (2 s), always;
      // its toast names it, no time. (The self-test runs with changes at once, MapState.CHANGE.s = 0; here the real time)
      t.eq(await t.count('#pop .wx-fade'), 0, 'Map light: no Changes come in');
      const MS = require('../../mapstate'); const FD = require('../../renderer/fx-data'); const was = MS.CHANGE.s; MS.CHANGE.s = FD.CHANGE_S;
      try {
        await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove())`);
        await t.g(`document.querySelector('#pop .fx-moods .tile[data-v="night"]').click()`); await t.until(() => M(t).light.mood === 'night' && M(t).light.darkness < 1, 3000, 'night again');
        t.eq((M(t).light.from || {}).s, 2, 'Night comes in over 2 s');
        const ts = await t.g(`[...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent)`);
        t.ok(ts.some((x) => /^Night/.test(x) && !/over \d/.test(x)), 'its toast says Night, no time', ts);
      } finally { MS.CHANGE.s = was; }
      await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove())`); // (the moods' notes with Undo are not the ones the checks below click)
    }
    await group('scene');
    { // (YF2) a click on the lit Rain leaves the tuned rain as it is
      const L0 = M(t).weather.layers[0]; await t.cmd('weather.update', { mapId: own, id: L0.id, amount: 0.9 }); await t.sleep(200);
      const ids = M(t).weather.layers.map((l) => l.id).join();
      await t.clickText('#pop .wx-presets .tile.on', 'Rain'); await t.sleep(400);
      t.eq([M(t).weather.layers.filter((l) => !l.dying).map((l) => l.id).join(), M(t).weather.layers[0].amount], [ids, 0.9], 'YF2: Rain again keeps its layers and Amount');
    }
    t.eq(await t.count('#pop .fx-wind'), 0, 'wind controls have their own tab');
    t.ok((await t.count('#pop .fold-fly')) === 0 && (await t.count('#pop .fx-om')) === 1, 'no fold\'s card open; On this map slid out beside the rail (fixes C 3)');
    t.eq(await t.count('#pop .fold-row[data-v="fxMoreWx"]'), 0, 'no Fine-tune the weather any more');
    // (8 Dec 2026) On this map: a tile for each layer; Add puts one in, and its card opens beside the panel
    await t.until(async () => (await t.count('#pop .fx-onmap .om-t[data-k^="wx:"]')) === 2, 3000, 'On this map: the two layers of the rain');
    await t.clickSel('#pop .fx-onmap .om-add');
    t.ok(((await t.menu()) || []).includes('Lightning') && (await t.menu()).length === 21, 'Add: the 21 kinds in a menu', await t.menu()); // (second-birds: 18 and Birds; second-sun-sand-gears: Tumbleweeds; 6 Dec 2026: Wet ground)
    await t.menuPick('Lightning');
    await t.until(() => M(t).weather.layers.some((l) => l.type === 'lightning'), 3000, 'lightning in the mix');
    await t.until(() => t.g(`(() => { const b = document.querySelector('#pop .wx-strike'); return !!b && !b.closest('[hidden]'); })()`), 3000, 'the Lightning button');
    await t.until(() => t.g(`(() => { const f = document.querySelector('#pop .wx-fly .os-fly-head b'); return !!f && f.textContent === 'Lightning'; })()`), 3000, 'the new layer\'s card beside the panel');
    const lbl = await t.g(`[...document.querySelectorAll('#pop .wx-fly .ctl-label')].map((e) => e.textContent)`);
    t.ok(lbl.includes('How often') && lbl.includes('Bolt size') && (await t.count('#pop .fx-onmap .om-t.sel[data-k^="wx:"]')) === 1, 'its sliders; its tile marked', lbl);
    // H5 (open point): the trash on a layer's card shows Undo, and Undo brings the layer back
    const lit = () => M(t).weather.layers.some((l) => l.type === 'lightning' && !l.dying);
    await t.g(`document.querySelector('#pop .wx-fly .icon-btn[aria-label="Remove"]').click()`);
    await t.until(() => !lit(), 3000, 'the trash to take Lightning out');
    await t.until(async () => (await t.count('#pop .wx-fly')) === 0, 3000, 'its card goes with it');
    await t.until(() => t.rect('.toast .toast-undo'), 3000, 'a note with Undo');
    await t.clickSel('.toast .toast-undo');
    await t.until(lit, 3000, 'Undo to bring Lightning back');
    // Indoors: the Roof of before; the shape tools come out, the group stays Scene
    await t.g(`document.querySelector('#pop .fx-indoors').click()`); await t.sleep(300);
    t.eq([await t.g('[Play.ui.fxMode, Play.ui.region].join()'), await t.count('#pop .os-tabs2 .tile'), (await groups())[0]], ['paint,roof', 5, 'Scene*'], 'Indoors paints roofs, in Scene (Beta 3.66: Select and the four ways to paint)');
    await t.drag(await t.scr(16 * k, 9 * k), await t.scr(19 * k, 11 * k), 6);
    await t.until(() => M(t).fx.some((f) => f.kind === 'region' && f.preset === 'roof'), 3000, 'a roof');
    t.ok(await t.g(`(() => { const v = Play.view(); return !!v.areasOf && v.areasOf({ preset: 'roof' }) && !v.areasOf({ preset: 'mist' }); })()`), 'YF26: with Indoors in hand the roofs show');
    await t.g(`Play.closePop()`); await t.key('E'); await t.sleep(300);
    t.eq([await t.g('Play.ui.fxMode'), await t.g('!!Play.view().areasOf')], ['weather', false], 'YF26: Effects closed: Indoors is off');
    await t.g(`document.querySelector('#pop .fx-groups .tile[data-g="scene"]').click()`); await t.sleep(300);
    await t.g(`document.querySelector('#pop .fx-indoors').click()`); await t.sleep(300);
    await t.g(`document.querySelector('#pop .fx-indoors').click()`); await t.sleep(300);
    t.eq([await t.g('Play.ui.fxMode'), await t.count('#pop .os-tabs2 .tile')], ['weather', 0], 'Indoors off again');
    // Lights: the Light panel
    await group('lights');
    t.eq([await groups(), await t.count('#pop .lt-groups'), await t.count('#pop .lt-kinds .tile') > 0], [['Scene', 'Lights*', 'Elements', 'Wind', 'Sounds'], 1, true], 'Lights: the Light panel');
    // Elements: every effect a tile with a picture, sorted by family; a chip narrows them
    await group('elements');
    t.eq([await t.count('#pop .fx-gal .fx-t'), await t.count('#pop .fx-gal .fx-t.off[aria-disabled="true"][data-tip="Needs the graphics card"]')], [56, 12], 'every element on one screen; no card: the twelve of the engine greyed with the reason (YF20: were left out; 15 Dec 2026: Live wires are placed now)'); // (15 Dec 2026: and the six new glows) (8 Dec 2026: and Traffic) (6 Dec 2026: and Crowd, Neon sign) (Beta 3.66: and Bats, painted) // (Beta 3.64: 41 less Light shaft and Window light, now Lights → Daylight) // (Beta 3.63: 42 less Sun through leaves, held back for the one engine) // (second-water-works: 29 and Rapids, Whirlpool, Bubbling pool, Geyser; second-birds: Circling birds; second-bats-insects: Bats, Insects; second-ground-life: Fish, Critters; second-sun-sand-gears: Turning parts, Sun through leaves, Drifting sand, Dust devil)
    await t.until(() => t.g(`[...document.querySelectorAll('#pop .fx-gal .fx-t img')].filter((i) => /^data:image/.test(i.src)).length >= 20`), 15000, 'their pictures, drawn by the effects themselves');
    const gal = await t.g(`(() => { const g = document.querySelector('#pop .fx-gal'); const t0 = g.querySelector('.fx-t'); return { rows: Math.round(g.clientHeight / (t0.offsetHeight + 5)), scrolls: g.scrollHeight > g.clientHeight + 10, cols: getComputedStyle(g).gridTemplateColumns.split(' ').length }; })()`);
    t.eq(gal, { rows: 4, scrolls: true, cols: 5 }, 'five in a row, four rows show, the rest scrolls');
    // YF25: a D&D game: Traffic and Neon sign wait under More
    const later = () => t.g(`[[...document.querySelectorAll('#pop .fx-gal .fx-t')].filter((b) => b.hidden).map((b) => b.dataset.v), !!document.querySelector('#pop .fx-gal .fx-more')]`);
    await t.g('Play.ui.fxElMore = false; Play.openPop("fx")'); await t.sleep(200);
    t.eq(await later(), [['r:traffic', 'r:neon'], true], 'YF25: D&D: Traffic and Neon sign wait under More');
    await t.g(`document.querySelector('#pop .fx-gal .fx-more').click()`); await t.sleep(200);
    t.eq((await later())[0], [], 'More: they show');
    await t.g('Play.ui.fxElMore = false; Play.openPop("fx")'); await t.sleep(200);
    await t.g(`[...document.querySelectorAll('#pop .fx-chips .cs-chip')].find((b) => b.textContent === 'Elements').click()`); await t.sleep(250);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .fx-gal .fx-t')].map((b) => b.textContent)`), ['Water', 'Wet floor', 'River current', 'Surf', 'Swamp', 'Ice', 'Falling water', 'Rapids', 'Whirlpool', 'Bubbling pool', 'Geyser', 'Lava', 'Ember glow', 'Firelight', 'Burning ground', 'Vent', 'Smoke', 'Steam', 'Acid', 'Oil', 'Blood', 'Live wires'], 'the chip Elements: water, fire, then acid, oil, blood (15 Dec 2026: Firelight after Ember glow, Live wires after Blood) (8 Dec 2026; no card: Wet floor and Ember glow greyed, YF20)');
    // the effect knows how it goes down: Smoke with a click (no shape tools), Mist with a box
    await element(t, 'e:smoke');
    t.eq([await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join()`), await t.text('#pop .fx-ban .cap b'), await t.findText('#pop .ctl-label', 'Size') !== null], ['Select,Place*', 'Smoke', true], 'Smoke: a click (Beta 3.66: Select and Place at the side), its size');
    t.ok(!(await t.findText('#pop .ctl-label', 'Flames flicker')), 'no flame switch on effects without one');
    // each effect its own look: red smoke does not make the portal red
    await t.g(`document.querySelector('#pop .fx-panel .swatch[data-v="#ff3344"]').click()`); await t.sleep(150);
    const at = await t.scr(18 * k, 5 * k); await t.click(at.x, at.y);
    const smoke = await t.until(() => M(t).fx.find((f) => f.preset === 'smoke'), 3000, 'the smoke');
    t.eq(smoke.color, '#ff3344', 'red smoke');
    await element(t, 'e:portal');
    t.ok(await t.g(`document.querySelector('#pop .fx-panel .swatch.own').classList.contains('on')`), 'the portal still has its own colour');
    const at2 = await t.scr(23 * k, 5 * k); await t.click(at2.x, at2.y);
    const portal = await t.until(() => M(t).fx.find((f) => f.preset === 'portal'), 3000, 'the portal');
    t.ok(portal.color !== '#ff3344', 'in its own colour', portal.color);
    await element(t, 'e:smoke');
    t.ok(await t.g(`document.querySelector('#pop .fx-panel .swatch[data-v="#ff3344"]').classList.contains('on')`), 'Smoke remembers its red');
    // picked: the panel is its card; a click on the empty map lets go and places nothing
    await select(t);
    const mk = await t.rect(`.sv-handle[data-id="${portal.id}"]`); await t.click(mk.cx, mk.cy); await t.sleep(400);
    t.eq([await t.text('#pop .fx-ban-tag'), await t.text('#pop .fx-ban .cap b'), await t.count('#pop .fx-gal'), await t.count('#pop .fx-ban-acts .icon-btn')], ['picked', 'Portal', 0, 3], 'the portal picked: its card, with eye, copy and bin');
    const n0 = M(t).fx.length;
    const free = await t.scr(26 * k, 9 * k); await t.click(free.x, free.y); await t.sleep(400);
    t.eq([M(t).fx.length, await t.g('Play.ui.selFx'), await t.count('#pop .fx-gal'), await t.text('#pop .fx-gal .fx-t.on')], [n0, null, 1, 'Smoke'], 'a click beside it lets go: nothing placed, the tiles back, Smoke in hand again');
    // painted: strokes of one look join; another colour starts a new area by itself
    await element(t, 'r:mist');
    t.eq([await t.count('#pop .os-tabs2 .tile'), await t.count('#pop .os-tabs2 .tile.on[data-v="fxt-box"]'), await t.findText('#pop .btn', 'Start a new area')], [5, 1, null], 'Mist: Select and the shape tools, a box in hand; no "Start a new area"');
    const mists = () => M(t).fx.filter((f) => f.kind === 'region' && f.preset === 'mist');
    await t.drag(await t.scr(16 * k, 4 * k), await t.scr(18 * k, 6 * k), 6);
    await t.until(() => mists().length === 1, 3000, 'mist');
    await t.drag(await t.scr(18.8 * k, 4 * k), await t.scr(21 * k, 6 * k), 6);
    await t.until(() => mists().length === 1 && mists()[0].strokes.filter((st) => st.poly).length === 2, 3000, 'the second box joins it');
    await t.g(`document.querySelector('#pop .fx-panel .swatch[data-v="#5f9dff"]').click()`); await t.sleep(150);
    await t.drag(await t.scr(24 * k, 4 * k), await t.scr(26 * k, 6 * k), 6);
    await t.until(() => mists().length === 2, 3000, 'blue mist is an area of its own');
    t.eq(mists().map((f) => f.color), [null, '#5f9dff'], 'each in its colour');
    // (YF4) the same look painted four squares away: an area of its own, picked and removed alone
    await t.drag(await t.scr(24 * k, 10 * k), await t.scr(26 * k, 12 * k), 6);
    await t.until(() => mists().length === 3, 3000, 'YF4: blue mist painted apart is a second blue area');
    t.handle('fx.remove', { mapId: own, id: mists()[2].id }); await t.settle();
    t.eq(mists().map((f) => f.color), [null, '#5f9dff'], 'YF4: removing it leaves the other blue mist');
    // the settings card, behind its button
    t.eq(await t.count('#pop .fx-fly'), 0, 'no card until asked');
    await t.g(`document.querySelector('#pop .os-fxset').click()`); await t.sleep(300);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .fx-fly .ctl-label')].filter((e) => e.offsetParent).map((e) => e.textContent)`), ['Strength', 'Amount', 'Speed'], 'Mist settings');
    await t.g(`Play.ui.fxFly = false; Play.ui.looks = {}; Play.closePop(); Play.setTool('select')`);
  } finally { await noCard(t, false); } }, { ms: 120000 });

  // 8 Dec 2026 (fix 8, Glinn's layout A): Scene in three blocks: On this map (a tile per thing), Light, Weather
  area.deep('Scene, layout A (8 Dec 2026): On this map has a tile for each weather layer, each kind of effect and the lights; a click opens its settings, the eye hides it; the game\'s weather first (Neon fog under More in D&D, in front under Cyberpunk RED); Changes come in from the foot', async (t) => {
    const F = require('../../renderer/fx-data');
    const m = await clean(t); const k = m.grid.size;
    const rules0 = await t.g(`Play.state().settings.rules || null`);
    const setRules = async (id) => { await t.g(`window.ts.settings({ rules: ${JSON.stringify(id)} })`); await t.sleep(400); };
    const open = async () => { await t.g(`(() => { Play.closePop(); Play.setTool('fx'); Play.ui.fxMode = 'weather'; Play.ui.fxOnMap = true; Play.ui.wxMore = false; Play.ui.folds = {}; Play.openPop('fx'); })()`); await t.sleep(400); };
    const tiles = () => t.g(`[...document.querySelectorAll('#pop .fx-onmap .om-t:not(.om-add)')].map((e) => [e.dataset.k, e.querySelector('.om-nm').textContent, e.querySelector('.om-ty').textContent, e.classList.contains('off')])`);
    const tileOf = (key) => `#pop .fx-onmap .om-t[data-k="${key}"]`;
    const mixes = () => t.g(`[...document.querySelectorAll('#pop .wx-presets .tile')].map((b) => b.textContent)`);
    try {
      await setRules('dnd2014');
      // a street: Neon fog (two layers), two neon signs, Traffic, a wet floor, smoke, three lights, a roof (not shown)
      const nf = F.WEATHER.find((w) => w.id === 'neonfog');
      await t.cmd('weather.preset', { mapId: own, name: nf.label, layers: nf.layers.map((l) => ({ dir: (F.WEATHER_TYPES.find((d) => d.id === l.type) || {}).dir, ...l })) });
      t.handle('fx.stroke', { mapId: own, id: 'om-sign1', preset: 'neon', variant: 'steady', color: '#ff2ec8', sid: 's1', r: 0.3 * k, pts: [3 * k, 2 * k, 6 * k, 2 * k] });
      t.handle('fx.stroke', { mapId: own, id: 'om-sign2', preset: 'neon', variant: 'steady', color: '#31e0ff', sid: 's1', r: 0.3 * k, pts: [9 * k, 2 * k, 12 * k, 2 * k] });
      t.handle('fx.stroke', { mapId: own, id: 'om-road', preset: 'traffic', sid: 's1', r: 1.2 * k, pts: [1 * k, 7 * k, 22 * k, 7 * k] });
      t.handle('fx.shape', { mapId: own, id: 'om-wet', preset: 'wet', sid: 's1', shape: 'rect', x: 14 * k, y: 2 * k, w: 5 * k, h: 3 * k });
      t.handle('fx.shape', { mapId: own, id: 'om-roof', preset: 'roof', sid: 's1', shape: 'rect', x: 20 * k, y: 2 * k, w: 3 * k, h: 3 * k });
      await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'smoke', x: 12 * k, y: 10 * k, r: k });
      for (const x of [3, 6, 9]) await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: x * k, y: 11 * k, bright: 20, dim: 40 });
      await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'party', x: 15 * k, y: 11 * k }); // (YF1: the party's marker is not one of the Lights)
      t.handle('light.update', { mapId: own, darkness: 0.74, mood: 'night' });
      await t.settle();
      t.gm().webContents.focus();
      await open();
      const L = M(t).weather.layers;
      t.eq(await tiles(), [
        [`wx:${L[0].id}`, 'Fog banks', 'weather', false], [`wx:${L[1].id}`, 'Neon haze', 'weather', false],
        ['fx:region:neon', 'Neon sign', 'element', false], ['fx:region:traffic', 'Traffic', 'element', false], ['fx:region:wet', 'Wet floor', 'element', false], ['fx:emitter:smoke', 'Smoke', 'element', false],
        ['lights', 'Lights', '3 lights', false]], 'On this map: each weather layer, each kind of effect (two signs one tile), the lights; no roof');
      t.eq([await t.text(`${tileOf('fx:region:neon')} .om-count`), await t.count('#pop .fx-onmap .om-count')], ['×2', 1], 'two signs: one tile, ×2 on its picture');
      t.eq([await t.text('#pop .fx-om .os-fly-head .om-n'), await t.count('#pop .fx-onmap .om-add'), await t.g(`document.querySelector('#pop .fx-onmap').lastElementChild.classList.contains('om-add')`)], ['7', 1, true], 'its count, Add last');
      t.ok(await t.g(`[...document.querySelectorAll('#pop .fx-onmap .om-t[data-k^="fx:"] .om-pic img')].length >= 3`), 'effects with their pictures');
      // the game's weather first, then every other mix (22 Dec 2026, the Lab's panel: no More): D&D has Neon fog last
      const lit = () => t.g(`[...document.querySelectorAll('#pop .wx-presets .tile.on')].map((b) => b.textContent)`);
      const dnd = await mixes();
      t.ok(dnd.length === F.WEATHER.length && dnd[0] === 'None' && dnd[dnd.length - 1] === 'Neon fog', 'D&D: its own 14 mixes first, Neon fog after them', dnd);
      t.eq(await lit(), ['Neon fog'], 'the mix on the map is lit');
      await t.shot(t.gm(), 'scene-panel-a-dnd');
      // a click on a weather tile: its sliders beside the panel; again: closed
      await t.clickSel(`${tileOf(`wx:${L[1].id}`)} .om-main`);
      await t.until(() => t.g(`(() => { const b = document.querySelector('#pop .wx-fly .os-fly-head b'); return !!b && b.textContent === 'Neon haze'; })()`), 3000, 'Neon fog\'s card beside the panel');
      t.eq(await t.g(`[...document.querySelectorAll('#pop .wx-fly input[type=range]')].map((e) => e.getAttribute('aria-label'))`), ['Amount', 'Haze', 'Streaks', 'Lens flare', 'Opacity', 'Size'], 'its six sliders');
      await t.g(`(() => { const i = [...document.querySelectorAll('#pop .wx-fly input[type=range]')].find((e) => e.getAttribute('aria-label') === 'Haze'); i.value = 0.2; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await t.until(() => Math.abs((M(t).weather.layers.find((l) => l.type === 'neon') || {}).haze - 0.2) < 0.01, 3000, 'Haze set from the card');
      await t.sleep(500); // (16 Dec 2026: two clicks within 450 ms are a double click, which keeps the card open)
      await t.clickSel(`${tileOf(`wx:${L[1].id}`)} .om-main`);
      await t.until(async () => (await t.count('#pop .wx-fly')) === 0, 3000, 'a second click closes the card');
      // the eye hides a layer, and all of a kind at once
      await t.clickSel(`${tileOf(`wx:${L[0].id}`)} .om-eye`);
      await t.until(() => M(t).weather.layers.find((l) => l.id === L[0].id).hidden === true, 3000, 'the eye hides Fog banks');
      await t.until(() => t.g(`document.querySelector('${tileOf(`wx:${L[0].id}`)}').classList.contains('off')`), 3000, 'its tile dimmed');
      await t.clickSel(`${tileOf('fx:region:neon')} .om-eye`);
      await t.until(() => M(t).fx.filter((f) => f.preset === 'neon').every((f) => f.hidden), 3000, 'the eye hides both signs');
      await t.clickSel(`${tileOf('fx:region:neon')} .om-eye`);
      await t.until(() => M(t).fx.filter((f) => f.preset === 'neon').every((f) => !f.hidden), 3000, 'and shows them again');
      await t.clickSel(`${tileOf(`wx:${L[0].id}`)} .om-eye`);
      await t.until(() => !M(t).weather.layers.find((l) => l.id === L[0].id).hidden, 3000, 'Fog banks shown again');
      // (review 14 Dec, second walkthrough) Changes come in went from the foot
      t.eq([await t.count('#pop .os-status .wx-fade'), await t.count('#pop .seg[aria-label="Changes come in"]')], [0, 0], 'no Changes come in in the foot');
      // a click on an effect's tile picks the first of them: its card in Elements (also with Indoors in hand)
      await t.clickSel('#pop .fx-indoors'); await t.sleep(300);
      t.eq(await t.g('[Play.ui.fxMode, Play.ui.region].join()'), 'paint,roof', 'Indoors in hand');
      await t.clickSel(`${tileOf('fx:region:neon')} .om-main`);
      await t.until(async () => (await t.g('Play.ui.selFx')) === 'om-sign1', 3000, 'the first sign picked');
      await t.until(() => t.g(`(() => { const b = document.querySelector('#pop .fx-groups .tile.open'); return !!b && b.dataset.g === 'elements'; })()`), 3000, 'Elements open with its card');
      t.eq(await t.text('#pop .fx-ban .cap b'), 'Neon sign', 'the sign\'s card');
      t.eq([await t.count('#pop .fx-om'), await t.text('#pop .fx-om .om-n')], [1, '7'], 'YF9: On this map stays out beside Elements, with its count');
      await t.g(`Play.selectFx(null); document.querySelector('#pop .fx-groups .tile[data-g="scene"]').click()`); await t.sleep(300);
      // the Lights tile opens Lights
      await t.clickSel(`${tileOf('lights')} .om-main`);
      await t.until(() => t.g(`(() => { const b = document.querySelector('#pop .fx-groups .tile.open'); return !!b && b.dataset.g === 'lights'; })()`), 3000, 'the Lights tile opens Lights');
      // Cyberpunk RED: its weather, Neon fog among it
      await setRules('cpred');
      await open();
      const red = await mixes();
      t.eq(red.slice(0, 7), ['None', 'Rain', 'Thunderstorm', 'Foggy morning', 'Neon fog', 'Gale', 'Desert heat'], 'Cyberpunk RED: its mixes first, Neon fog among them');
      t.eq([...red].sort(), [...dnd].sort(), 'then the others, each once');
      t.eq(await lit(), ['Neon fog'], 'Neon fog lit');
      await t.clickSel(`${tileOf(`wx:${L[1].id}`)} .om-main`);
      await t.until(() => t.count('#pop .wx-fly'), 3000, 'the card again');
      await t.shot(t.gm(), 'scene-panel-a');
      const fit = await t.g(`(() => { const p = document.querySelector('#pop').getBoundingClientRect(); const s = document.querySelector('#pop .fx-om').getBoundingClientRect(); const f = document.querySelector('#pop .wx-fly').getBoundingClientRect(); return { top: p.top >= 0, fly: f.bottom <= innerHeight + 1 && f.left >= s.right - 2 && f.right <= innerWidth }; })()`);
      t.eq(fit, { top: true, fly: true }, 'the card stands beside On this map, on the screen');
    } finally {
      await setRules(rules0 || 'dnd2014');
      await t.g(`Play.ui.wxOpen = null; Play.ui.wxMore = false; Play.closePop(); Play.setTool('select')`);
      await clean(t);
    }
  }, { ms: 90000 });

  // fixes C 3 (8 Dec 2026, Glinn's mock-up A): On this map leaves the Scene panel for a slide-out beside the rail
  area.deep('On this map as a slide-out (fixes C 3): out beside the rail at first, its tiles two in a row; a tile\'s card beside it; ‹ slides it in to a tab with the count, the tab slides it out; it stays as left, also in the app\'s storage; only in Scene', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const rules0 = await t.g(`Play.state().settings.rules || null`);
    const stored0 = await t.g(`localStorage.getItem('fxOnMap')`);
    const setRules = async (id) => { await t.g(`window.ts.settings({ rules: ${JSON.stringify(id)} })`); await t.sleep(400); };
    const open = async () => { await t.g(`(() => { Play.closePop(); Play.setTool('fx'); Play.ui.fxMode = 'weather'; Play.ui.wxOpen = null; Play.ui.wxMore = false; Play.ui.folds = {}; Play.openPop('fx'); })()`); await t.sleep(500); };
    const names = () => t.g(`[...document.querySelectorAll('#pop .fx-om .om-t:not(.om-add)')].map((e) => e.querySelector('.om-nm').textContent)`);
    const box = (sel) => t.g(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; })()`);
    const outNow = async () => [await t.count('#pop .fx-om:not(.out)'), await t.count('#pop .fx-omtab')];
    try {
      if (stored0 === null) t.ok(await t.g('Play.ui.fxOnMap === true'), 'out the first time (nothing kept yet)');
      await setRules('cpred');
      // a Cyberpunk RED street as in the mock-up: rain, splashes and neon fog, three neon signs, a wet floor, 8 lights
      const F = require('../../renderer/fx-data'); const dir = (type) => (F.WEATHER_TYPES.find((d) => d.id === type) || {}).dir;
      await t.cmd('weather.preset', { mapId: own, name: 'Neon rain', layers: [{ type: 'rain' }, { type: 'splash', amount: 0.6 }, { type: 'neon' }].map((l) => ({ dir: dir(l.type), ...l })) });
      for (const [i, c] of [[1, '#ff2ec8'], [2, '#31e0ff'], [3, '#ffd23f']]) t.handle('fx.stroke', { mapId: own, id: `so-sign${i}`, preset: 'neon', variant: 'steady', color: c, sid: 's1', r: 0.3 * k, pts: [(3 * i) * k, 2 * k, (3 * i + 2) * k, 2 * k] });
      t.handle('fx.shape', { mapId: own, id: 'so-wet', preset: 'wet', sid: 's1', shape: 'rect', x: 4 * k, y: 5 * k, w: 12 * k, h: 5 * k });
      for (let i = 0; i < 8; i++) await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: (3 + i * 2) * k, y: 11 * k, bright: 15, dim: 30 });
      t.handle('light.update', { mapId: own, darkness: 0.74, mood: 'night' });
      await t.settle();
      t.gm().webContents.focus();
      await t.g(`Play.ui.fxOnMap = true`);
      await open();
      // the Scene panel keeps Light and Weather; On this map is beside the rail
      t.eq([await t.count('#pop .pop-body .fx-onmap'), await t.count('#pop .pop-body .om-t'), await t.g(`document.querySelector('#pop .pop-body').textContent.includes('On this map')`)], [0, 0, false], 'the Scene panel has no On this map any more');
      t.eq(await outNow(), [1, 0], 'On this map slid out, no tab');
      t.eq(await names(), ['Rain', 'Splashes', 'Neon haze', 'Neon sign', 'Wet floor', 'Lights'], 'its tiles: the three layers, the signs, the wet floor, the lights');
      t.eq([await t.text('#pop .fx-om .os-fly-head b'), await t.text('#pop .fx-om .os-fly-head .om-n'), await t.text('#pop .fx-om .om-t[data-k="fx:region:neon"] .om-count'), await t.text('#pop .fx-om .om-t[data-k="lights"] .om-ty'), await t.g(`document.querySelector('#pop .fx-om .fx-onmap').lastElementChild.classList.contains('om-add')`)], ['On this map', '6', '×3', '8 lights', true], 'its head with the count; Neon sign ×3, Lights 8 lights, Add last');
      t.eq(await t.g(`getComputedStyle(document.querySelector('#pop .fx-om .fx-onmap')).gridTemplateColumns.split(' ').length`), 2, 'two in a row');
      const pop = await box('#pop'); const rail = await box('#pop .fx-groups'); const so = await box('#pop .fx-om');
      // (review 14 Dec, second walkthrough, the one rule placeBeside: level with the panel's top; one taller than the panel
      // ends flush with its bottom and reaches above it)
      const tall = so.b - so.t > pop.b - pop.t;
      t.ok(so.l >= rail.r && so.l - rail.r <= 16 && (tall ? Math.abs(so.b - pop.b) <= 2 && so.t < pop.t : Math.abs(so.t - pop.t) <= 2), 'beside the rail, level with the panel (a taller one flush with its bottom)', { pop, rail, so, tall });
      // a tile: its card beside the slide-out, the tile marked
      const neon = M(t).weather.layers.find((l) => l.type === 'neon');
      await t.clickSel(`#pop .fx-om .om-t[data-k="wx:${neon.id}"] .om-main`);
      await t.until(() => t.g(`(() => { const b = document.querySelector('#pop .wx-fly .os-fly-head b'); return !!b && b.textContent === 'Neon haze'; })()`), 3000, 'Neon fog\'s card');
      t.eq(await t.g(`[...document.querySelectorAll('#pop .fx-om .om-t.sel .om-nm')].map((e) => e.textContent)`), ['Neon haze'], 'its tile marked');
      await t.sleep(400);
      const card = await box('#pop .wx-fly'); const so2 = await box('#pop .fx-om');
      t.ok(card.l >= so2.r && card.l - so2.r <= 20 && card.r <= (await t.g('innerWidth')) && card.b <= (await t.g('innerHeight')) + 1, 'the card to the right of the slide-out, on the screen', { so2, card, w: await t.g('innerWidth') });
      t.ok(card.r <= 1920, 'panel, rail, slide-out and card fit beside each other at 1920 wide', card.r);
      await t.shot(t.gm(), 'scene-onmap-out');
      // ‹ slides it in: a tab on the rail's edge with the count; the card goes with it
      await t.clickSel('#pop .fx-om .om-in');
      await t.until(async () => (await outNow()).join() === '0,1', 3000, 'slid in to a tab');
      t.eq([await t.count('#pop .wx-fly'), await t.g('Play.ui.fxOnMap'), await t.g(`localStorage.getItem('fxOnMap')`)], [0, false, '0'], 'the card gone; kept as slid in (the app\'s storage)');
      t.eq(await t.text('#pop .fx-omtab'), 'On this map6', 'the tab: On this map and the count');
      await t.sleep(450);
      const tab = await box('#pop .fx-omtab'); const rail2 = await box('#pop .fx-groups');
      t.ok(tab.r > rail2.r + 20 && tab.r - rail2.r <= 40 && Math.abs(tab.t - rail2.t) <= 2 && (await t.count('#pop .fx-om')) === 0, 'a narrow tab out from behind the rail, nothing else beside it', { tab, rail2 });
      await t.shot(t.gm(), 'scene-onmap-in');
      // it stays so: Effects closed and opened, another group and back
      await t.g('Play.closePop()'); await open();
      t.eq(await outNow(), [0, 1], 'Effects opened again: still slid in');
      await t.g(`document.querySelector('#pop .fx-groups .tile[data-g="lights"]').click()`); await t.sleep(300);
      t.eq([await t.count('#pop .fx-om'), await t.count('#pop .fx-omtab')], [0, 0], 'Lights: neither the slide-out nor the tab');
      await t.g(`document.querySelector('#pop .fx-groups .tile[data-g="scene"]').click()`); await t.sleep(300);
      t.eq(await outNow(), [0, 1], 'back in Scene: the tab');
      // the tab slides it out again
      await t.clickSel('#pop .fx-omtab');
      await t.until(async () => (await outNow()).join() === '1,0', 3000, 'slid out again');
      t.eq([await t.g('Play.ui.fxOnMap'), await t.g(`localStorage.getItem('fxOnMap')`), (await names()).length], [true, '1', 6], 'kept as slid out; its tiles');
      await t.g('Play.closePop()'); await open();
      t.eq(await outNow(), [1, 0], 'Effects opened again: still out');
    } finally {
      await t.g(`(() => { const v = ${JSON.stringify(stored0)}; if (v === null) localStorage.removeItem('fxOnMap'); else localStorage.setItem('fxOnMap', v); Play.ui.fxOnMap = v !== '0'; Play.ui.wxOpen = null; Play.closePop(); Play.setTool('select'); })()`);
      await setRules(rules0 || 'dnd2014');
      await clean(t);
    }
  }, { ms: 90000 });

  // Second Builder (second-water-works)
  area.deep('Water: Rapids, Whirlpool (its direction, Swirl the water), Bubbling pool (a kind per area) and a Geyser; they draw the same moment the same way', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false; Play.ui.paintShape = 'box'; Play.ui.look = { ...Play.ui.look, variant: 'steam' }`);
    await t.key('E');
    await t.g(`document.querySelector('#pop .fx-groups .tile[data-g="elements"]').click()`); await t.sleep(300);
    await t.g(`[...document.querySelectorAll('#pop .fx-chips .cs-chip')].find((b) => b.textContent === 'Elements').click()`); await t.sleep(250);
    t.eq((await t.g(`[...document.querySelectorAll('#pop .fx-gal .fx-t')].map((b) => b.textContent)`)).slice(0, 11), ['Water', 'Wet floor', 'River current', 'Surf', 'Swamp', 'Ice', 'Falling water', 'Rapids', 'Whirlpool', 'Bubbling pool', 'Geyser'], 'the chip Elements: the water first (8 Dec 2026: was the chip Water)');
    // Bubbling pool: its kinds (a Vent's "steam" in hand does not reach it); each kind an area of its own
    await element(t, 'r:bubbling');
    const kinds = () => t.g(`(() => { const l = [...document.querySelectorAll('#pop .ctl-label')].find((e) => e.textContent === 'Kind'); const c = l && l.closest('.ctl'); return c ? [...c.querySelectorAll('.seg-btn')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')) : null; })()`);
    t.eq(await kinds(), ['Mud*', 'Bog', 'Hot spring', 'Tar'], 'Kind: Mud first');
    const pools = () => M(t).fx.filter((f) => f.kind === 'region' && f.preset === 'bubbling');
    await t.drag(await t.scr(16 * k, 4 * k), await t.scr(19 * k, 6 * k), 6);
    await t.until(() => pools().length === 1 && pools()[0].variant === 'mud', 3000, 'a mud pool');
    await t.g(`(() => { const l = [...document.querySelectorAll('#pop .ctl-label')].find((e) => e.textContent === 'Kind'); [...l.closest('.ctl').querySelectorAll('.seg-btn')].find((b) => b.textContent === 'Tar').click(); })()`); await t.sleep(150);
    await t.drag(await t.scr(21 * k, 4 * k), await t.scr(24 * k, 6 * k), 6);
    await t.until(() => pools().length === 2, 3000, 'tar is an area of its own');
    t.eq(pools().map((f) => f.variant), ['mud', 'tar'], 'each with its kind');
    // Rapids: painted like River current
    await element(t, 'r:rapids');
    await t.drag(await t.scr(16 * k, 8 * k), await t.scr(26 * k, 10 * k), 6);
    await t.until(() => M(t).fx.some((f) => f.preset === 'rapids'), 3000, 'rapids');
    // Whirlpool: a click; Turns and Swirl the water on its card
    await element(t, 'e:whirl');
    t.eq(await kinds(), ['Whirlpool*', 'Maelstrom'], 'Kind: Whirlpool or Maelstrom');
    await t.g(`document.querySelector('#pop .os-fxset').click()`); await t.sleep(300);
    const labels = await t.g(`[...document.querySelectorAll('#pop .fx-fly .ctl-label')].filter((e) => e.offsetParent).map((e) => e.textContent)`);
    t.ok(labels.includes('Turns') && labels.includes('Swirl the water'), 'its card: which way it turns, whether the water turns', labels);
    await t.g(`(() => { const l = [...document.querySelectorAll('#pop .fx-fly .ctl-label')].find((e) => e.textContent === 'Turns'); [...l.closest('.ctl').querySelectorAll('.seg-btn')].find((b) => b.textContent === 'Anticlockwise').click(); })()`); await t.sleep(150);
    const at = await t.scr(22 * k, 13 * k); await t.click(at.x, at.y);
    const w = await t.until(() => M(t).fx.find((f) => f.preset === 'whirl'), 3000, 'a whirlpool');
    t.eq([w.variant, w.spin, w.swirl], ['whirlpool', -1, undefined], 'anticlockwise, the water turning with it');
    await t.g(`Play.ui.fxFly = false; Play.ui.look.spin = 1; Play.ui.looks = {}; Play.closePop(); Play.setTool('select')`);
    t.handle('fx.update', { mapId: own, id: w.id, swirl: false }); await t.settle();
    t.eq(M(t).fx.find((f) => f.id === w.id).swirl, false, 'Swirl the water off');
    // drawn: the same moment the same way (both screens), something on the canvas, a geyser erupting is a moment to see
    const r = await t.g(`(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
      const draw = (fx, t, kind) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 300); g.setTransform(40, 0, 0, 40, 0, 0); if (kind === 'r') FX.region(g, fx, t, 1); else FX.emitter(g, fx, 5, 3.75, t); return c.toDataURL(); };
      const ink = () => { const d = g.getImageData(0, 0, 400, 300).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++; return n; };
      const st = [{ sid: 'a', r: 1.2, pts: [1, 3.75, 4, 3.5, 7, 4, 9, 3.75], t0: 0 }];
      const out = {};
      for (const [name, fx, kind] of [['rapids', { id: 'tr', kind: 'region', preset: 'rapids', strokes: st }, 'r'], ['mud', { id: 'tb', kind: 'region', preset: 'bubbling', variant: 'mud', strokes: st }, 'r'], ['spring', { id: 'ts', kind: 'region', preset: 'bubbling', variant: 'spring', strokes: st }, 'r'], ['whirl', { id: 'tw', kind: 'emitter', preset: 'whirl', r: 2 }, 'e'], ['maelstrom', { id: 'tm', kind: 'emitter', preset: 'whirl', variant: 'maelstrom', r: 2, spin: -1 }, 'e']]) {
        const a = draw(fx, 12.3, kind); const n = ink(); const b = draw(fx, 12.3, kind);
        out[name] = [a === b, n > 500];
      }
      // foam on the whirlpool: light pixels over dark water
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#063040'; g.fillRect(0, 0, 400, 300); g.setTransform(40, 0, 0, 40, 0, 0);
      FX.emitter(g, { id: 'tw', kind: 'emitter', preset: 'whirl', r: 3 }, 5, 3.75, 95342390);
      { const d = g.getImageData(0, 0, 400, 300).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 90) n++; out.foam = n > 1500; }
      const gy = { id: 'tg', kind: 'emitter', preset: 'geyser', r: 1.5 };
      const te = Creatures.eruptionAt(gy, 1.2);
      const a1 = draw(gy, te, 'e'); const erupt = ink();
      out.geyser = [erupt > 2000 && a1 === draw(gy, te, 'e'), Creatures.erupting(gy, te), Creatures.erupting(gy, te - 15)];
      return out;
    })()`);
    t.eq(r, { rapids: [true, true], mud: [true, true], spring: [true, true], whirl: [true, true], maelstrom: [true, true], foam: true, geyser: [true, 1, 0] }, 'each draws, the same moment the same way; the geyser erupts now and then');
  }, { ms: 90000 });

  // C13, C14, C15 (Glinn): Rapids without the ladder of lines across it; Circling birds over a painted area, with a Height;
  // Size of the animals for every animal effect; webs that move (each on its own) and a spider now and then
  area.quick('C13–C15: Rapids has no long lines across the river; birds keep to their area; Size of the animals; webs move', async (t) => {
    // (the birds' pictures load on first use)
    await t.g(`(() => { const c = document.createElement('canvas'); c.width = 40; c.height = 40; const g = c.getContext('2d'); for (const v of ['gulls', 'vultures']) { FX.emitter(g, { id: 'w' + v, kind: 'emitter', preset: 'circling', variant: v, r: 1 }, 1, 1, 1); } })()`);
    await t.sleep(800);
    const r = await t.g(`(() => {
      const W = 400; const H = 300;
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
      const clear = () => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.setTransform(40, 0, 0, 40, 0, 0); };
      const px = () => g.getImageData(0, 0, W, H).data;
      const out = {};
      // Rapids: a river along x at y = 3.75, 1.2 squares to each side: the longest bright run straight across it
      const river = { id: 'c13', kind: 'region', preset: 'rapids', intensity: 1.4, strokes: [{ sid: 'a', r: 1.2, pts: [0.5, 3.75, 9.5, 3.75], t0: 0 }] };
      let worst = 0;
      for (const tt of [3.1, 7.9, 12.3, 20.5, 33.2]) {
        clear(); FX.region(g, river, tt, 1); const d = px();
        for (let x = 40; x < 360; x++) { let run = 0; for (let y = 102; y < 198; y++) { const i = (y * W + x) * 4; if (d[i + 3] > 120 && d[i] > 190) { run++; worst = Math.max(worst, run); } else run = 0; } }
      }
      out.rapidsRun = worst; // in pixels, of 96 across
      // Circling birds over an area (low, so their shadows stay close): the ink outside the area and a square round it
      const area = { id: 'c14a', kind: 'region', preset: 'birdflight', variant: 'gulls', height: 0, density: 2, strokes: [{ sid: 'b', r: 1.5, pts: [3, 3.75, 7, 3.75], t0: 0 }] };
      let inside = 0; let outside = 0;
      for (const tt of [2, 9, 17, 26, 41]) {
        clear(); FX.region(g, area, tt, 1); const d = px();
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (d[(y * W + x) * 4 + 3] < 40) continue; const mx = x / 40; const my = y / 40; if (mx > 0.5 && mx < 9.5 && my > 1.25 && my < 6.25) inside++; else outside++; }
      }
      out.birdsInside = inside > 200 && outside < inside * 0.1;
      out.birds = [inside, outside];
      // Size of the animals: twice as big draws about four times the ink
      const ink = (fx) => { clear(); FX.emitter(g, fx, 5, 3.75, 12.3); const d = px(); let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n; };
      const v1 = ink({ id: 'c14b', kind: 'emitter', preset: 'circling', r: 2.5, height: 0.6 });
      const v2 = ink({ id: 'c14b', kind: 'emitter', preset: 'circling', r: 2.5, height: 0.6, critter: 2 });
      out.size = v2 > v1 * 2.5;
      out.sizes = [v1, v2];
      // webs move: what changes from one second to the next
      const web = { id: 'c15', kind: 'region', preset: 'web', strokes: [{ sid: 'c', r: 1.5, pts: [2, 3.75, 8, 3.75], t0: 0 }] };
      clear(); FX.region(g, web, 40, 1); const a = px().slice(); clear(); FX.region(g, web, 41, 1); const b = px();
      let moved = 0; let lit = 0; for (let i = 3; i < a.length; i += 4) { if (a[i] > 30 || b[i] > 30) lit++; if (Math.abs(a[i] - b[i]) > 60) moved++; }
      out.webMoves = lit > 500 && moved / lit > 0.15;
      out.web = [moved, lit];
      return out;
    })()`);
    t.ok(r.rapidsRun < 50, 'Rapids: no bright line runs more than half way across the river', r.rapidsRun);
    t.ok(r.birdsInside, 'Circling birds over an area keep to it', r.birds);
    t.ok(r.size, 'Size of the animals 2×: about four times as much bird', r.sizes);
    t.ok(r.webMoves, 'webs move from one second to the next', r.web);
    // the panel: How they fly, Size of the animals, Height
    await t.g(`Play.closePop(); Play.setTool('fx'); Play.ui.fxMode = 'place'; Play.ui.emitter = 'circling'; Play.ui.fxEl = { kind: 'emitter', id: 'circling' }; Play.ui.fxSel = false; Play.openPop('fx')`);
    await t.until(() => t.g(`!!document.querySelector('#pop .seg[aria-label="How they fly"]')`), 3000, 'How they fly');
    t.ok(await t.g(`[...document.querySelectorAll('#pop .ctl-label')].some((x) => x.textContent === 'Size of the animals')`), 'Size of the animals');
    await t.g(`document.querySelector('#pop .seg[aria-label="How they fly"] .seg-btn[data-v="birdflight"]').click()`);
    await t.until(() => t.g(`Play.ui.fxMode === 'paint' && Play.ui.region === 'birdflight'`), 3000, 'Over an area: painted');
    t.ok(await t.g(`!!document.querySelector('#pop .fx-t.on[data-v="e:circling"]')`), 'still the Circling birds tile');
    // (Glinn) every effect's Kind fits the panel: five kinds (Insects, Fish, Critters) in rows of three
    for (const [kind, id] of [['emitter', 'insects'], ['region', 'fish'], ['region', 'critters']]) {
      await t.g(`Play.closePop(); Play.ui.fxEl = { kind: '${kind}', id: '${id}' }; ${kind === 'emitter' ? `Play.ui.fxMode = 'place'; Play.ui.emitter = '${id}'` : `Play.ui.fxMode = 'paint'; Play.ui.region = '${id}'`}; Play.openPop('fx')`);
      const fit = await t.until(() => t.g(`(() => { const sg = document.querySelector('#pop .seg[aria-label="Kind"]'); if (!sg) return null; const r = sg.getBoundingClientRect(); return [...sg.querySelectorAll('.seg-btn')].every((b) => { const q = b.getBoundingClientRect(); return q.right <= r.right + 1 && q.left >= r.left - 1 && b.scrollWidth <= b.clientWidth + 1; }) ? 'fits' : 'cut'; })()`), 3000, `${id}: its kinds`);
      t.eq(fit, 'fits', `${id}: every kind fits, none cut off`);
    }
    await t.g(`Play.closePop(); Play.setTool('select')`);
  });

  // Second Builder (second-birds)
  area.deep('Birds: a weather layer with a kind (a flock now and then, on the fly layer, Indoors does not cut it), Circling birds in Animals, the moment Birds take flight', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false`);
    // the layer: in Add a layer, its card has a Kind and no Colour; the kind is kept (and in a snapshot's keys)
    const r = await t.cmd('weather.add', { mapId: own, type: 'birds', dir: 200 });
    const L = () => M(t).weather.layers.find((l) => l.type === 'birds');
    await t.until(() => L(), 3000, 'a Birds layer');
    t.handle('weather.update', { mapId: own, id: L().id, variant: 'geese' }); await t.settle();
    t.eq(L().variant, 'geese', 'its kind kept');
    t.ok(await t.g(`FXDATA.WEATHER_TYPES.some((d) => d.id === 'birds' && d.sky && d.kinds.length === 6)`), 'six kinds, drawn in the sky');
    t.ok(await t.g(`!!ICON_PATHS.feather`), 'the feather icon is in the app (no question mark on the tiles)');
    // a flock within 30 s at Amount 1, the same at the same moment, nothing on the weather layer
    const sky = await t.g(`(() => {
      const L = Play.view().map.weather.layers.find((l) => l.type === 'birds'); const w = { layers: [{ ...L, born: 0 }] };
      const c = document.createElement('canvas'); c.width = 600; c.height = 340; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(20, 0, 0, 20, 0, 0);
      let first = null; for (let t = 1000; t < 1030; t += 0.5) { if (Creatures.sky(g, w, 30, 17, t, 1e15, { sq: 1, dark: 0 }) > 0) { first = t; break; } }
      const at = first ?? 1000;
      const a = (g.setTransform(1, 0, 0, 1, 0, 0), g.clearRect(0, 0, 600, 340), g.setTransform(20, 0, 0, 20, 0, 0), Creatures.sky(g, w, 30, 17, at + 2, 1e15, { sq: 1, dark: 0 }), c.toDataURL());
      const b = (g.setTransform(1, 0, 0, 1, 0, 0), g.clearRect(0, 0, 600, 340), g.setTransform(20, 0, 0, 20, 0, 0), Creatures.sky(g, w, 30, 17, at + 2, 1e15, { sq: 1, dark: 0 }), c.toDataURL());
      return { first: first != null, same: a === b, wx: !!FX.weatherOn(Play.view().map.weather) };
    })()`);
    t.eq(sky, { first: true, same: true, wx: true }, 'a flock crosses within 30 s; the same moment the same way');
    // Indoors over the whole map: the fly layer still has the birds
    const R = await t.g(`Play.view().tableRectInMap()`);
    t.handle('fx.shape', { mapId: own, id: 'roof-all', preset: 'roof', sid: 'r1', shape: 'rect', x: R.x, y: R.y, w: R.w, h: R.h });
    await t.settle(); await t.sleep(300);
    // Circling birds: in Animals, with its kinds; drawn on the fly layer (not the effects layer)
    await t.g(`Play.ui.look = { ...Play.ui.look, variant: 'steam' }`);
    await element(t, 'e:circling');
    await t.g(`[...document.querySelectorAll('#pop .fx-chips .cs-chip')].find((b) => b.textContent === 'Life').click()`); await t.sleep(200);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .fx-gal .fx-t')].map((b) => b.textContent)`), ['Fish', 'Circling birds', 'Bats', 'Bat stream', 'Critters', 'Crowd', 'Traffic', 'Insects', 'Fireflies', 'Webs'], 'the chip Life (8 Dec 2026: was Animals; and Traffic, Fireflies, Webs)'); // (6 Dec 2026: and Crowd) // (Beta 3.66: Bats is painted, the old one is Bat stream) // (second-bats-insects: and Bats, Insects; second-ground-life: Fish, Critters)
    const at = await t.scr(20 * k, 8 * k); await t.click(at.x, at.y);
    const c = await t.until(() => M(t).fx.find((f) => f.preset === 'circling'), 3000, 'circling birds');
    t.eq(c.variant, 'vultures', 'Vultures first (a Vent\'s steam in hand does not reach it)');
    await t.g(`Play.closePop(); Play.setTool('select')`);
    const st = await t.until(() => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.fly >= 1 ? { fly: v.stats.fly, emitters: v.stats.emitters } : null; })()`), 4000, 'the fly layer draws');
    t.ok(st.fly >= 1 && st.emitters === 0, 'circling birds on the fly layer, not the effects layer (Indoors over the map)', st);
    // the moment: in the list, draws, gone after its time
    const mo = await t.g(`(() => {
      const d = Moments.LIST.find((x) => x.id === 'birds');
      const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(20, 0, 0, 20, 0, 0);
      const now = Date.now(); const m = { key: 'x', id: 'birds', seed: 3, x: 0, y: 0, t0: now - 1000 };
      Moments.draw(g, 30, 20, [m], now, () => ({ x: 15, y: 10 }), { sq: 1 });
      const d1 = g.getImageData(0, 0, 600, 400).data; let n = 0; for (let i = 3; i < d1.length; i += 4) if (d1[i] > 20) n++;
      return { dur: d.dur, spot: d.spot, ink: n > 200, over: !Moments.alive({ ...m, t0: now - 5000 }, now) };
    })()`);
    t.eq(mo, { dur: 4200, spot: true, ink: true, over: true }, 'Birds take flight: a spot, draws, over after 4.2 s');
  }, { ms: 90000 });

  // Second Builder (second-bats-insects)
  area.deep('Bats and insects: Bats (Flutter; a Stream pours out the way it faces), Insects (five kinds, a colour for butterflies only), the moment Bat swarm', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false; Play.ui.folds = {}`);
    t.ok(await t.g(`!!ICON_PATHS.bat && !!ICON_PATHS.butterfly`), 'the bat and butterfly icons are in the app');
    // Insects: its kinds; the colour row only for butterflies
    await element(t, 'e:insects');
    const kindSeg = (sel) => t.g(`(() => { const s = [...document.querySelectorAll('#pop .seg')].find((x) => x.getAttribute('aria-label') === 'Kind'); return s ? ${sel} : null; })()`);
    t.eq(await kindSeg(`[...s.querySelectorAll('.seg-btn')].map((b) => b.textContent)`), ['Butterflies', 'Bees', 'Dragonflies', 'Moths', 'Flies'], 'Insects: five kinds');
    const colourShown = () => t.g(`(() => { const r = document.querySelector('#pop .color-row'); return !!r && !r.closest('[hidden]'); })()`);
    t.ok(await colourShown(), 'butterflies: a colour row');
    await kindSeg(`[...s.querySelectorAll('.seg-btn')].find((b) => b.textContent === 'Bees').click()`); await t.sleep(300);
    t.ok(!(await colourShown()), 'bees: no colour row');
    const at = await t.scr(20 * k, 8 * k); await t.click(at.x, at.y);
    const ins = await t.until(() => M(t).fx.find((f) => f.preset === 'insects'), 3000, 'insects placed');
    t.eq(ins.variant, 'bees', 'placed as bees');
    // Bat stream (Beta 3.66: a Stream first, the way it faces; Flutter second)
    await element(t, 'e:bats');
    const at2 = await t.scr(22 * k, 10 * k); await t.click(at2.x, at2.y);
    const bat = await t.until(() => M(t).fx.find((f) => f.preset === 'bats'), 3000, 'bats placed');
    t.eq([bat.variant, bat.angle], ['stream', 0], 'a Stream first, facing right');
    await t.g(`Play.closePop(); Play.setTool('select')`);
    const st = await t.until(() => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.fly >= 2 ? { fly: v.stats.fly, emitters: v.stats.emitters } : null; })()`), 4000, 'the fly layer draws them');
    t.eq(st, { fly: 2, emitters: 0 }, 'both on the fly layer, not the effects layer');
    const draw = await t.g(`(async () => {
      await Creatures.ready();
      const c = document.createElement('canvas'); c.width = 600; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
      Creatures.scene({ cell: 1, dark: 0 });
      // ink left and right of the spot (x = 15 squares, the middle): more than 2 squares off it
      const ink = (fx, t) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 600, 300); g.setTransform(20, 0, 0, 20, 0, 0); FX.emitter(g, fx, 15, 7.5, t);
        const d = g.getImageData(0, 0, 600, 300).data; let L = 0; let R = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 30) { const x = ((i - 3) / 4) % 600; if (x < 260) L++; else if (x > 340) R++; } return { L, R, url: c.toDataURL() }; };
      const s = { id: 'tb', kind: 'emitter', preset: 'bats', variant: 'stream', angle: 0, r: 1.5, intensity: 1, density: 1, speed: 1 };
      const T = Creatures.streamAt(s, 3);
      const a = ink(s, T); const b = ink(s, T); const before = ink(s, T - 100);
      const left = ink({ ...s, angle: 180 }, T);
      const fl = ink({ ...s, variant: 'flutter' }, 50);
      const bees = ink({ id: 'ti', kind: 'emitter', preset: 'insects', variant: 'bees', r: 1.5, intensity: 1, density: 1, speed: 1 }, 20);
      const bf = { id: 'ti', kind: 'emitter', preset: 'insects', variant: 'butterflies', r: 1.5, intensity: 1, density: 1, speed: 1 };
      const own = ink(bf, 20); const blue = ink({ ...bf, color: '#3060ff' }, 20);
      const kinds = ['dragonflies', 'moths', 'flies'].map((v) => { const x = ink({ ...bf, variant: v }, 20); return x.L + x.R > 0 || x.url.length > 3000; });
      Creatures.scene(null);
      return { stream: a.R > 60 && before.R === 0, same: a.url === b.url, way: left.L > 60 && left.R === 0 && a.L === 0, flutter: fl.url !== before.url, bees: bees.url.length > 3000, tint: own.url !== blue.url, kinds };
    })()`);
    t.eq(draw, { stream: true, same: true, way: true, flutter: true, bees: true, tint: true, kinds: [true, true, true] }, 'a Stream pours out the way it faces (and not 100 s before), the same each time; flutter, bees, butterflies in a colour, the other kinds draw');
    // (review 14 Dec, second walkthrough: Moths round the lights went; the placed Moths keep their circling)
    t.ok(await t.g(`typeof Creatures.moths === 'undefined'`), 'no moths round the lights any more');
    // (Glinn: they moved far too fast) at today's time (about 1e8 s) a moth goes only a little way from frame to frame
    const step = await t.g(`(() => { const t0 = Date.now() / 1000 - 1.7e9; let max = 0; for (let i = 0; i < 4; i++) { let p = Creatures._orbitMoth(i, 11.3 + i * 9.1, t0, 0.4, 1); for (let f = 1; f <= 240; f++) { const q = Creatures._orbitMoth(i, 11.3 + i * 9.1, t0 + f / 60, 0.4, 1); max = Math.max(max, Math.hypot(q.x - p.x, q.y - p.y)); p = q; } } return max; })()`);
    t.ok(step < 0.06, 'a moth goes at most a few hundredths of a square from frame to frame', step);
    // the moment
    const mo = await t.g(`(async () => {
      await Creatures.ready();
      const d = Moments.LIST.find((x) => x.id === 'bats');
      const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(20, 0, 0, 20, 0, 0);
      const now = Date.now(); const m = { key: 'x', id: 'bats', seed: 3, x: 0, y: 0, t0: now - 1500 };
      Moments.draw(g, 30, 20, [m], now, () => ({ x: 15, y: 10 }), { sq: 1 });
      const d1 = g.getImageData(0, 0, 600, 400).data; let n = 0; for (let i = 3; i < d1.length; i += 4) if (d1[i] > 20) n++;
      return { label: d.label, dur: d.dur, spot: d.spot, ink: n > 200, over: !Moments.alive({ ...m, t0: now - 7000 }, now) };
    })()`);
    t.eq(mo, { label: 'Bat swarm', dur: 6500, spot: true, ink: true, over: true }, 'Bat swarm: a spot, draws, over after 6.5 s');
  }, { ms: 90000 });

  // Second Builder (second-ground-life)
  area.deep('Fish and critters: painted areas with a kind; fish stay in the paint (under water painted over them), critters on their own layer wander a wide area and run along a thin stroke', async (t) => {
    await noCard(t, true); try { // (written for a PC without a graphics card: with one the engine draws these, see Trees)
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false`);
    t.ok(await t.g(`!!ICON_PATHS.fish && !!ICON_PATHS.paw`), 'the fish and paw icons are in the app');
    const kinds = async (key) => { await element(t, key); return t.g(`(() => { const s = [...document.querySelectorAll('#pop .seg')].find((x) => x.getAttribute('aria-label') === 'Kind'); return s ? [...s.querySelectorAll('.seg-btn')].map((b) => b.textContent) : null; })()`); };
    t.eq(await kinds('r:fish'), ['Small fish', 'Koi', 'Trout (river)', 'Eels', 'Big shadow'], 'Fish: five kinds');
    t.eq(await kinds('r:critters'), ['Rats', 'Mice', 'Roaches', 'Spiders', 'Lizards'], 'Critters: five kinds');
    await t.g(`Play.closePop(); Play.setTool('select')`);
    // on the map: fish under a Water area, critters on their own layer
    t.handle('fx.stroke', { mapId: own, id: 'fish-t', preset: 'fish', variant: 'koi', sid: 's1', r: 1.5 * k, pts: [6 * k, 6 * k, 14 * k, 6 * k] });
    t.handle('fx.stroke', { mapId: own, id: 'water-t', preset: 'water', sid: 's1', r: 1.5 * k, pts: [6 * k, 6 * k, 14 * k, 6 * k] });
    t.handle('fx.stroke', { mapId: own, id: 'crit-t', preset: 'critters', variant: 'roaches', sid: 's1', r: 1.5 * k, pts: [6 * k, 11 * k, 12 * k, 11 * k] });
    await t.settle();
    t.eq([M(t).fx.find((f) => f.id === 'fish-t').variant, M(t).fx.find((f) => f.id === 'crit-t').variant], ['koi', 'roaches'], 'their kinds kept');
    const st = await t.until(() => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.critters >= 1 ? { critters: v.stats.critters, regions: v.stats.regions } : null; })()`), 4000, 'the critters layer draws');
    t.eq(st, { critters: 1, regions: 2 }, 'critters on their own layer; fish and water on the effects layer');
    const order = await t.g(`(() => { const v = Play.view(); const all = v.map.fx.filter((f) => f.kind === 'region' && f.preset !== 'critters'); all.sort((a, b) => (b.preset === 'fish') - (a.preset === 'fish')); return all.map((f) => f.preset); })()`);
    t.eq(order, ['fish', 'water'], 'fish are drawn first, under the water');
    const draw = await t.g(`(async () => {
      await Creatures.ready();
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
      // ink at moment t, and how much of it lies outside a box (in squares, 20 px a square)
      const ink = (fx, tt, box) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 300); g.setTransform(20, 0, 0, 20, 0, 0); FX.region(g, fx, tt, 1);
        const d = g.getImageData(0, 0, 400, 300).data; let n = 0; let out = 0; let line = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { n++; const x = ((i - 3) / 4) % 400 / 20; const y = Math.floor((i - 3) / 4 / 400) / 20; if (box && !box(x, y)) out++; if (Math.abs(y - 11) < 0.7) line++; }
        return { n, out, line, url: c.toDataURL() }; };
      const R = (id, preset, variant, strokes) => ({ id, kind: 'region', preset, variant, intensity: 1, density: 1, speed: 1, strokes });
      const pond = R('tf', 'fish', 'koi', [{ sid: 'a', r: 1.5, pts: [5, 5, 15, 5] }]);
      const inPond = (x, y) => x > 3.3 && x < 16.7 && y > 3.3 && y < 6.7;
      const fishAt = [10, 37, 81, 140, 222, 333].map((tt) => ink(pond, tt, inPond));
      const same = ink(pond, 81, inPond).url === fishAt[2].url;
      const kinds = ['small', 'trout', 'eels'].map((v) => ink({ ...pond, variant: v }, 30, inPond)).map((r) => r.n > 30 && r.out === 0);
      const big = [0, 20, 40, 60, 80, 100].some((tt) => ink({ ...pond, variant: 'shadow' }, tt).n > 100);
      // critters: a wide home (y 5) and a thin run (y 11)
      const crit = (v) => R('tc', 'critters', v, [{ sid: 'a', r: 1.4, pts: [5, 5, 15, 5] }, { sid: 'b', r: 0.25, pts: [4, 11, 16, 11] }]);
      const inCrit = (x, y) => (x > 3.2 && x < 16.8 && y > 3.2 && y < 6.8) || (x > 3.6 && x < 16.4 && y > 10.3 && y < 11.7);
      const ck = ['rats', 'mice', 'roaches', 'spiders', 'lizards'].map((v) => { let n = 0; let out = 0; let line = 0; for (let tt = 5; tt < 200; tt += 13) { const r = ink(crit(v), tt, inCrit); n += r.n; out += r.out; line += r.line; } return n > 200 && out === 0 && line > 0; });
      const cs = ink(crit('rats'), 50, inCrit).url === ink(crit('rats'), 50, inCrit).url;
      return { fish: fishAt.every((r) => r.n > 100 && r.out === 0), same, kinds, big, critters: ck, cs };
    })()`);
    t.eq(draw, { fish: true, same: true, kinds: [true, true, true], big: true, critters: [true, true, true, true, true], cs: true }, 'koi never outside the paint (six moments), the same each time; the other fish draw; the big shadow comes now and then; every critter kind keeps to its home and its run, and runs the thin stroke');
  } finally { await noCard(t, false); } }, { ms: 90000 });

  // Second Builder (second-sun-sand-gears)
  area.deep('Sun, sand and gears: Turning parts (a Round or a Box, no brush; a windmill follows the wind from an anchor the GM stores), Sun through leaves, Drifting sand, a Dust devil, Tumbleweeds with the wind', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false`);
    t.ok(await t.g(`!!ICON_PATHS['circle-dotted'] && FXDATA.WEATHER_TYPES.some((d) => d.id === 'tumble')`), 'Tumbleweeds in Add a layer, with its icon');
    const nature = await t.g(`FXDATA.ELEMENTS.filter((e) => e.family === 'nature').map((e) => e.id)`);
    t.ok(nature.indexOf('turn') === nature.indexOf('sway') + 1 && nature.slice(-2).join() === 'drift,devil' && !nature.includes('dapple'), 'Nature: Turning parts after Sway; Drifting sand, Dust devil at the end; Sun through leaves has no tile yet (Beta 3.63: it waits for the one engine)', nature);
    // Turning parts: only Round and Box
    await t.g(`Play.ui.paintShape = 'brush'`);
    await element(t, 'r:turn');
    const tools = await t.g(`[Play.ui.paintShape, [...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v)]`);
    t.eq(tools, ['round', ['fxt-select', 'fxt-box', 'fxt-round', 'fxt-erase']], 'no brush for Turning parts: the brush in hand becomes a Round');
    t.eq(await t.g(`(() => { const s = [...document.querySelectorAll('#pop .seg')].find((x) => x.getAttribute('aria-label') === 'Kind'); return s ? [...s.querySelectorAll('.seg-btn')].map((b) => b.textContent) : null; })()`), ['Steady', 'Windmill', 'Ticking'], 'three kinds');
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.paintShape = 'box'`);
    // a windmill: the GM stores its anchor, and a new one when the wind changes
    t.handle('fx.shape', { mapId: own, id: 'mill', preset: 'turn', variant: 'windmill', sid: 's1', shape: 'round', x: 8 * k, y: 5 * k, w: 3 * k, h: 3 * k });
    t.handle('fx.shape', { mapId: own, id: 'belt', preset: 'turn', variant: 'steady', sid: 's1', shape: 'rect', x: 14 * k, y: 5 * k, w: 4 * k, h: 1 * k, dx: 1, dy: 0 });
    const a1 = await t.until(() => { const f = M(t).fx.find((x) => x.id === 'mill'); return f && f.anc; }, 4000, 'the windmill\'s anchor');
    await t.cmd('wind.set', { mapId: own, auto: false, strength: 2.4 });
    const a2 = await t.until(() => { const f = M(t).fx.find((x) => x.id === 'mill'); return f && f.anc && f.anc.r1 > a1.r1 + 0.01 && f.anc; }, 4000, 'a new anchor in the gale');
    t.ok(a2.r0 <= a2.r1 && a2.at >= a1.at, 'it speeds up from where it was', [a1, a2]);
    const mill = M(t).fx.find((x) => x.id === 'mill');
    const now = Date.now();
    const gm = await t.g(`Creatures.turnsOf(${JSON.stringify(mill)}, 10, ${now})`); const tv = await t.t(`Creatures.turnsOf(${JSON.stringify(mill)}, 10, ${now})`);
    t.ok(Math.abs(gm - tv) < 1e-9, 'the GM and the TV turn it the same', [gm, tv]);
    const st = await t.until(() => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.turning >= 2 ? v.stats.turning : null; })()`), 6000, 'both parts on the Sway layer');
    t.eq(st, 2, 'the Round and the Box turn the map picture');
    t.eq(M(t).fx.filter((f) => f.preset === 'turn').map((f) => !!f.anc), [true, false], 'only the windmill has an anchor');
    // (review 14 Dec, point 15) a Box rolls one copy of its picture from one end to the other and in again at the start:
    // a thin white line in a black picture, a Box 10 squares long (a square: 10 px), Steady at Speed 1, Blend a hard cut
    const roll = await t.g(`(() => {
      const W = 200, H = 40; const pic = document.createElement('canvas'); pic.width = W; pic.height = H; const pg = pic.getContext('2d');
      pg.fillStyle = '#000'; pg.fillRect(0, 0, W, H); pg.fillStyle = '#fff'; pg.fillRect(60, 0, 2, H);
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
      const bg = { el: pic, x: 0, y: 0, w: W, h: H, turn: 0, key: 'ts-roll' };
      const fx = { id: 'ts-roll', kind: 'region', preset: 'turn', variant: 'steady', speed: 1, intensity: 1, blend: 0, strokes: [{ sid: 'm', poly: true, pts: [50, 10, 150, 10, 150, 30, 50, 30], line: [60, 20, 140, 20] }] };
      const at = (tt) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); Creatures.turnPart(g, fx, tt, bg, 10); const d = g.getImageData(0, 20, W, 1).data; const cols = []; for (let x = 0; x < W; x++) if (d[x * 4] > 110 && d[x * 4 + 3] > 110) cols.push(x); return cols; };
      return { a: at(1.3), b: at(4.3), c: at(10.3), rolled: [Creatures.rollOf(fx, 1.3, 0), Creatures.rollOf(fx, 10.3, 0)] };
    })()`);
    const one = (cols, x) => cols.length >= 1 && cols.length <= 3 && cols[cols.length - 1] - cols[0] <= 2 && Math.abs(cols[0] - x) <= 1;
    t.ok(one(roll.a, 73) && one(roll.b, 103), 'a Box: one copy of the line (no ghost), carried a square a second the way it was dragged', roll);
    t.ok(one(roll.c, 63) && roll.rolled[1] > roll.rolled[0], 'past the end it comes in again at the start (a wrap), while what it rolled keeps growing', roll);
    t.handle('fx.update', { mapId: own, id: 'belt', blend: 0.2 }); await t.settle();
    t.eq(M(t).fx.find((f) => f.id === 'belt').blend, 0.2, 'a Box keeps its Blend');
    // (review 14 Dec, second walkthrough) Soft edges: 0 % a sharp end (full at its very end), 100 % a fade of two squares,
    // not set: half a square, as every Box before it. A white picture, a Box 10 squares long (a square: 10 px)
    const edge = await t.g(`(() => {
      const W = 200, H = 40; const pic = document.createElement('canvas'); pic.width = W; pic.height = H; const pg = pic.getContext('2d'); pg.fillStyle = '#fff'; pg.fillRect(0, 0, W, H);
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
      const at = (edge) => { const fx = { id: 'ts-edge' + edge, kind: 'region', preset: 'turn', variant: 'steady', speed: 1, intensity: 1, blend: 0, strokes: [{ sid: 'm', poly: true, pts: [50, 10, 150, 10, 150, 30, 50, 30], line: [60, 20, 140, 20] }] };
        if (edge != null) fx.edge = edge; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); Creatures.turnPart(g, fx, 1.3, { el: pic, x: 0, y: 0, w: W, h: H, turn: 0, key: 'ts-edge' + edge }, 10);
        const d = g.getImageData(0, 20, W, 1).data; return [50, 60, 75].map((x) => d[x * 4 + 3]); };
      return { sharp: at(0), soft: at(1), old: at(null) };
    })()`);
    t.ok(edge.sharp[0] > 230 && edge.soft[0] < 40 && edge.soft[1] > 60 && edge.soft[1] < 200 && edge.soft[2] > 230 && edge.old[0] < 60 && edge.old[1] > 230, 'Soft edges: 0 % sharp, 100 % two squares, not set half a square', edge);
    t.handle('fx.update', { mapId: own, id: 'belt', edge: 0 }); await t.settle();
    t.eq(M(t).fx.find((f) => f.id === 'belt').edge, 0, 'a Box keeps its Soft edges');
    { // (review 14 Dec, second walkthrough) on a Turning part the slider is Opacity, up to 100 %; a stored 150 % shows 100 %
      t.handle('fx.update', { mapId: own, id: 'belt', intensity: 1.5 }); await t.settle();
      await t.g(`Play.setTool('fx'); Play.openPop('fx'); Play.selectFx('belt')`); await t.sleep(400);
      await t.clickSel('#pop .os-fxset'); await t.until(() => t.count('#pop .fx-fly .ctl-slider'), 3000, 'its settings card'); // (the sliders are on the settings card, opened from its button)
      const s1 = await t.g(`(() => { const l = [...document.querySelectorAll('#pop .ctl-slider')].find((x) => /^(Opacity|Strength)$/.test(x.querySelector('.ctl-label').textContent)); return l && [l.querySelector('.ctl-label').textContent, l.querySelector('input').max, l.querySelector('output').textContent]; })()`);
      t.eq(s1, ['Opacity', '1', '100%'], 'Turning parts: Opacity, up to 100 %, a stored 150 % shows 100 %');
      const labels = await t.g(`[...document.querySelectorAll('#pop .ctl-slider')].filter((l) => l.offsetParent).map((l) => l.querySelector('.ctl-label').textContent)`);
      t.ok(!labels.includes('Amount') && labels.includes('Blend') && labels.indexOf('Soft edges') === labels.indexOf('Blend') + 1, 'a Box: no Amount (never read), Soft edges right after Blend', labels);
      await t.g(`Play.closePop(); Play.setTool('select')`);
      t.handle('fx.update', { mapId: own, id: 'belt', intensity: 1 }); await t.settle();
    }
    // the rest draws, the same at the same moment; tumbleweeds only with wind
    const draw = await t.g(`(async () => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
      const ink = (fn) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 300); g.setTransform(20, 0, 0, 20, 0, 0); fn(); const d = g.getImageData(0, 0, 400, 300).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 12) n++; return { n, url: c.toDataURL() }; };
      const R = (preset, variant) => ({ id: 'ts-' + preset + variant, kind: 'region', preset, variant, intensity: 1, density: 1, speed: 1, strokes: [{ sid: 'a', r: 2, pts: [6, 7, 14, 7] }] });
      Creatures.wind({ dir: 0, strength: 1.8, from: 'own' }); Creatures.scene({ cell: 1, dark: 0 });
      const both = (f) => { FX.region(g, f, 30, 1); if (f.preset === 'dapple') Daylight.light(g, f, 30, 1); }; // (review 14 Dec 2026: Sun through leaves' light is Daylight's, its shade FX's)
      const regions = ['dapple:sunlight', 'dapple:moonlight', 'dapple:rays', 'drift:sand', 'drift:snow', 'drift:ash'].map((x) => { const [p, v] = x.split(':'); const a = ink(() => both(R(p, v))); const b = ink(() => both(R(p, v))); return a.n > 300 && a.url === b.url; });
      const dv = { id: 'ts-devil', kind: 'emitter', preset: 'devil', variant: 'dust', r: 0.8, intensity: 1, density: 1, speed: 1 };
      const devil = ink(() => FX.emitter(g, dv, 10, 7, Creatures.devilAt(dv, 5))).n > 200;
      const w = { layers: [{ id: 'ts-tw', type: 'tumble', amount: 2, size: 1, speed: 1, born: 0 }] };
      const rolls = (from) => { Creatures.wind({ dir: 0, strength: 1.8, from }); for (let tt = 100; tt < 160; tt += 0.5) if (Creatures.tumble(g, w, 20, 15, tt, 1e15, { sq: 1, dark: 0 }) > 0) return true; return false; };
      const tumble = [rolls('own'), rolls('calm')];
      Creatures.scene(null);
      return { regions, devil, tumble };
    })()`);
    t.eq(draw, { regions: [true, true, true, true, true, true], devil: true, tumble: [true, false] }, 'Sun through leaves and Drifting sand (each kind) draw, the same each time; a dust devil; tumbleweeds roll in a wind and none come in calm air');
  }, { ms: 90000 });

  // Beta 3.63 (main Builder): what the review of the four ambient-life packages turned up
  area.deep('Beta 3.63: an area counts its real size however it was painted; fish and critters live in a Box or a Round; circling birds keep their places; the Big shadow is one soft shape; the creature layers hide while empty; seven family chips fit', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false`);
    // empty map: the two creature layers take no part in the picture
    const hid = await t.until(() => t.t(`(() => { const f = document.querySelector('.sv-fly'); const c = document.querySelector('.sv-crit'); return f && c && getComputedStyle(f).display === 'none' && getComputedStyle(c).display === 'none'; })()`), 5000, 'both layers hidden on the TV');
    t.ok(hid, 'no flyer and no critter: the fly and the critters layers are not shown');
    // the same pond as a Box, as a Round and scrubbed with the brush
    t.handle('fx.shape', { mapId: own, id: 'p-box', preset: 'fish', variant: 'koi', sid: 'a', shape: 'rect', x: 4 * k, y: 4 * k, w: 5 * k, h: 3 * k });
    t.handle('fx.shape', { mapId: own, id: 'p-round', preset: 'fish', variant: 'small', sid: 'a', shape: 'round', x: 12 * k, y: 4 * k, w: 5 * k, h: 3 * k });
    t.handle('fx.shape', { mapId: own, id: 'p-rats', preset: 'critters', variant: 'rats', sid: 'a', shape: 'rect', x: 4 * k, y: 10 * k, w: 5 * k, h: 3 * k });
    for (let p = 0; p < 5; p++) { const pts = []; for (let i = 0; i <= 40; i++) pts.push((12.6 + 3.8 * (i / 40)) * k, (10.6 + 0.45 * p + 0.1 * Math.sin(i)) * k); t.handle('fx.stroke', { mapId: own, id: 'p-brush', preset: 'fish', variant: 'koi', sid: 's' + p, r: 0.6 * k, pts }); }
    await t.settle();
    const fxs = M(t).fx.filter((f) => /^p-/.test(f.id)).map((f) => ({ ...f, strokes: f.strokes.map((s) => ({ ...s, r: s.r / k, pts: s.pts.map((v) => v / k) })) }));
    const shown = await t.until(() => t.t(`getComputedStyle(document.querySelector('.sv-crit')).display !== 'none'`), 5000, 'the critters layer shows once rats live on the map');
    t.ok(shown, 'with rats on the map the critters layer is shown again');
    const res = await t.g(`(async () => {
      await Creatures.ready();
      const FXS = ${JSON.stringify(fxs)}; const F = (id) => FXS.find((f) => f.id === id);
      const area = { box: FX.areaOf(F('p-box'), 't'), round: FX.areaOf(F('p-round'), 't'), brush: FX.areaOf(F('p-brush'), 't') };
      const c = document.createElement('canvas'); c.width = 440; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
      // where the ink lies at a moment (20 px a square): its box, and how many pixels
      const ink = (fn, min = 40) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 440, 300); g.setTransform(20, 0, 0, 20, 0, 0); fn();
        const d = g.getImageData(0, 0, 440, 300).data; let n = 0; let x0 = 1e9; let x1 = -1; let y0 = 1e9; let y1 = -1; let top = 0;
        for (let i = 3; i < d.length; i += 4) { if (d[i] > top) top = d[i]; if (d[i] > min) { n++; const x = ((i - 3) / 4) % 440; const y = Math.floor((i - 3) / 4 / 440); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
        return { n, x0: x0 / 20, x1: x1 / 20, y0: y0 / 20, y1: y1 / 20, top }; };
      // koi in the Box: over many moments they are seen all over it, never outside (its soft edge is a quarter square)
      let bx0 = 1e9; let bx1 = -1; let by0 = 1e9; let by1 = -1; let koiOut = 0; let koiN = 0;
      for (let tt = 5; tt < 400; tt += 9) { const r = ink(() => FX.region(g, F('p-box'), tt, 1)); if (!r.n) continue; koiN++; bx0 = Math.min(bx0, r.x0); bx1 = Math.max(bx1, r.x1); by0 = Math.min(by0, r.y0); by1 = Math.max(by1, r.y1); if (r.x0 < 3.75 || r.x1 > 9.25 || r.y0 < 3.75 || r.y1 > 7.25) koiOut++; }
      const small = ink(() => FX.region(g, F('p-round'), 30, 1)).n;
      // rats in the Box: they draw, and they wander (not one spot)
      let rx0 = 1e9; let rx1 = -1; let ratN = 0; let ratFar = 0;
      for (let tt = 5; tt < 300; tt += 7) { const r = ink(() => FX.region(g, F('p-rats'), tt, 1)); if (r.n) ratN++; rx0 = Math.min(rx0, r.x0); rx1 = Math.max(rx1, r.x1); if (r.x0 < 3.4 || r.x1 > 9.6 || r.y0 < 9.4 || r.y1 > 13.6) ratFar++; }
      const ways = [0, 1, 2].map((v) => Creatures.tourOf(F('p-rats'), 'wide', (p) => p[3] || p[2] > 0.6, v)).map((T) => T.P.slice(0, 6).map((p) => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' '));
      // the Big shadow: one soft shape, nowhere darker than its own shade (overlapping strips showed as bars)
      let shTop = 0; let shN = 0; const sea = { ...F('p-box'), id: 'p-sea', variant: 'shadow' };
      for (let tt = 0; tt < 200; tt += 4) { const r = ink(() => FX.region(g, sea, tt, 1), 20); if (r.n > shN) { shN = r.n; shTop = r.top; } }
      // circling vultures (Beta 3.66: each at its own height, so they may pass over one another): three of them, and at the real time of day they glide (no jumps)
      const pos = (tt) => { const out = []; const q = document.createElement('canvas').getContext('2d'); const seen = new Set(); q.drawImage = function () { const m = this.getTransform(); const key = m.e.toFixed(2) + '|' + m.f.toFixed(2); if (!seen.has(key)) { seen.add(key); out.push([m.e, m.f]); } }; // (a bird is three pieces at one place)
        Creatures.scene({ dark: 0.7, cell: 1 }); q.setTransform(1, 0, 0, 1, 0, 0); FX.emitter(q, { id: 'tc-vult', kind: 'emitter', preset: 'circling', variant: 'vultures', r: 2, intensity: 1, density: 1, speed: 1 }, 10, 7, tt); Creatures.scene(null); return out; };
      let near = 0; let birds = 1e9; let apart = 1e9; const NOW = Date.now() / 1000 - 1.7e9;
      for (let tt = NOW; tt < NOW + 900; tt += 3.7) { const P = pos(tt); const Q = pos(tt + 1 / 30); birds = Math.min(birds, P.length); for (const p of P) near = Math.max(near, Math.min(...Q.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))); for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) apart = Math.min(apart, Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1])); } // (near: the furthest any bird moves in a frame; apart: the closest two come)
      return { area, koi: { n: koiN, out: koiOut, w: bx1 - bx0, h: by1 - by0 }, small, rats: { n: ratN, far: ratFar, w: rx1 - rx0 }, ways, sh: { n: shN, top: shTop }, near, birds, apart };
    })()`);
    t.ok(Math.abs(res.area.box - 15) < 0.4 && Math.abs(res.area.round - 11.8) < 0.5 && res.area.brush > 12 && res.area.brush < 18, 'a Box of 5 × 3 counts 15 squares, the Round its ellipse, the scrubbed pond what it covers (not each pass again)', res.area);
    t.ok(res.koi.n > 30 && res.koi.out === 0 && res.koi.w > 3.5 && res.koi.h > 1.8, 'koi in a Box swim all through it and never leave it', res.koi);
    t.ok(res.small > 20, 'small fish in a Round draw', res.small);
    t.ok(res.rats.n > 35 && res.rats.far === 0 && res.rats.w > 3.5, 'rats in a Box are there, wander through it and stay with it', res.rats);
    t.ok(new Set(res.ways).size === 3, 'three ways round an area, so they do not all take one path', res.ways);
    t.ok(res.sh.n > 100 && res.sh.top < 110, 'the Big shadow is one faint shape (no darker bars where its strips overlap)', res.sh);
    t.ok(res.birds === 3 && res.near < 0.15 && res.apart > 1.2, 'three vultures circle: none jumps from one frame to the next, and they keep apart round the circle', [res.birds, res.near, res.apart]);
    // the family chips
    await t.g(`(() => { Play.setTool('fx'); Play.ui.fxMode = 'place'; Play.ui.fxFam = 'all'; Play.openPop('fx'); })()`);
    await t.until(async () => (await t.count('#pop .fx-chips .cs-chip')) >= 5, 4000, 'the family chips');
    const chips = await t.g(`(() => { const b = document.querySelector('#pop .pop-body').getBoundingClientRect(); return [...document.querySelectorAll('#pop .fx-chips .cs-chip')].map((c) => { const r = c.getBoundingClientRect(); return [c.textContent, r.right <= b.right + 0.5 && c.scrollWidth <= c.clientWidth]; }); })()`);
    t.ok(chips.length === 5 && chips.every((c) => c[1]), 'All and four families: every chip inside the panel, none cut off', chips);
    t.eq(chips.map((c) => c[0]), ['All', 'Elements', 'Nature', 'Life', 'Magic'], 'the families (8 Dec 2026): All, Elements, Nature, Life, Magic');
    await t.g(`Play.closePop(); Play.setTool('select')`);
  }, { ms: 120000 });

  // Beta 3.64 (Effects step 2, open point C11)
  area.deep('Beta 3.64 and 3.66: painted areas show an outline with the Select tool only; a click inside one picks it, a second click the one under it; with any other tool a click or a drag paints or places; the outlines follow a zoom; the banner plays; Daylight is in Lights', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false; Play.ui.ltDay = false`);
    t.handle('fx.shape', { mapId: own, id: 'p-water', preset: 'water', sid: 'a', shape: 'round', x: 11 * k, y: 3 * k, w: 6 * k, h: 5 * k });
    t.handle('fx.shape', { mapId: own, id: 'p-mist', preset: 'mist', sid: 'a', shape: 'rect', x: 18 * k, y: 2 * k, w: 7 * k, h: 7 * k });
    t.handle('fx.stroke', { mapId: own, id: 'p-blood', preset: 'blood', sid: 's1', r: 0.6 * k, pts: [20 * k, 5 * k, 21 * k, 5.6 * k, 21.6 * k, 5 * k] });
    t.handle('fx.shape', { mapId: own, id: 'p-lava', preset: 'lava', sid: 'a', shape: 'rect', x: 12 * k, y: 10 * k, w: 5 * k, h: 3 * k });
    t.handle('fx.cut', { mapId: own, sid: 'c1', shape: 'round', x: 13.5 * k, y: 10.5 * k, w: 2 * k, h: 2 * k });
    await t.settle();
    const edge = () => t.g(`(() => { const c = document.querySelector('.sv-edge'); if (!c || getComputedStyle(c).display === 'none') return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n; })()`);
    t.eq(await edge(), 0, 'no outlines outside Effects');
    await element(t, 'r:mist'); await shape(t, 'box');
    await t.sleep(400);
    t.eq([await edge(), await t.g(`Play.ui.fxSel`), await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v + (b.classList.contains('on') ? '*' : ''))`)], [0, false, ['fxt-select', 'fxt-box*', 'fxt-round', 'fxt-brush', 'fxt-erase']], 'Elements with the Box in hand: no outlines (Beta 3.66), Select is the first tool');
    // a click inside an area with the Box in hand picks nothing
    const pw0 = await t.scr(14 * k, 5.5 * k); await t.mouse('mouseMove', pw0.x, pw0.y); await t.click(pw0.x, pw0.y); await t.sleep(300);
    t.eq([await t.g(`Play.ui.selFx`), await t.g(`document.body.classList.contains('fx-pick')`)], [null, false], 'the Box in hand: a click inside an area picks nothing, no hand');
    await select(t);
    const lines = await t.until(async () => { const n = await edge(); return n > 300 ? n : 0; }, 4000, 'the outlines with Select');
    t.ok(lines > 300 && await t.g(`Play.ui.fxSel === true && document.body.classList.contains('fx-select')`), 'Select: the painted areas are outlined', lines);
    // the outlines follow a zoom (in 3.64 they stayed where they were until something else redrew them)
    const box = async () => { const b = await t.g(`(() => { const c = document.querySelector('.sv-edge'); const r = c.getBoundingClientRect(); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let x0 = 1e9; let x1 = -1; let y0 = 1e9; let y1 = -1; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) { const x = ((i - 3) / 4) % c.width; const y = Math.floor((i - 3) / 4 / c.width); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } const kx = r.width / c.width; const ky = r.height / c.height; return [r.left + x0 * kx, r.top + y0 * ky, r.left + x1 * kx, r.top + y1 * ky]; })()`); const a = await t.scr(11 * k, 2 * k); const z = await t.scr(25 * k, 13 * k); return [b, [a.x, a.y, z.x, z.y]]; };
    const off = ([b, w]) => Math.max(...b.map((v, i) => Math.abs(v - w[i])));
    const fit0 = await box();
    const v0 = { ...M(t).view };
    await t.cmd('view.update', { mapId: own, ...v0, zoom: v0.zoom * 0.8 }); await t.sleep(500);
    const fit1 = await box();
    await t.cmd('view.update', { mapId: own, ...v0 }); await t.sleep(500);
    t.ok(off(fit0) < 8 && off(fit1) < 8 && Math.abs(fit1[1][0] - fit0[1][0]) + Math.abs(fit1[1][2] - fit0[1][2]) > 20, 'the outlines lie on their areas, also after a zoom', [fit0, fit1]);
    // the point is in the area (and not where it was erased)
    const hit = await t.g(`(() => { const fx = Play.state().map.fx; const F = (id) => fx.find((f) => f.id === id); const k = ${k}; return [FX.hits(F('p-water'), 14 * k, 5.5 * k), FX.hits(F('p-water'), 11.3 * k, 3.3 * k), FX.hits(F('p-lava'), 12.5 * k, 10.5 * k), FX.hits(F('p-lava'), 14.5 * k, 11.5 * k), FX.hits(F('p-blood'), 21 * k, 5.5 * k)]; })()`);
    t.eq(hit, [true, false, true, false, true], 'in a Round, outside its corner, in a Box, in its erased hole, on a brush line');
    // hover and click
    const pw = await t.scr(14 * k, 5.5 * k); await t.mouse('mouseMove', pw.x, pw.y);
    const hov = await t.until(() => t.g(`Play.view().hoverArea === 'p-water' && document.body.classList.contains('fx-pick')`), 3000, 'the water lights up under the pointer');
    t.ok(hov, 'the area a click would pick lights up, the pointer is a hand');
    await t.click(pw.x, pw.y);
    await t.until(() => t.g(`Play.ui.selFx === 'p-water'`), 3000, 'the click picks the water');
    t.ok(await t.until(() => t.g(`!!document.querySelector('#pop .fx-ban-tag') && !document.querySelector('#pop .fx-gal')`), 3000, 'its card'), 'a click inside the water picks it: the panel is its card');
    const pb = await t.scr(21 * k, 5.5 * k); await t.click(pb.x, pb.y);
    await t.until(() => t.g(`Play.ui.selFx === 'p-blood'`), 3000, 'the blood, the smaller of the two there');
    await t.click(pb.x, pb.y);
    await t.until(() => t.g(`Play.ui.selFx === 'p-mist'`), 3000, 'a second click takes the mist under it');
    const ph = await t.scr(14.5 * k, 11.5 * k); await t.click(ph.x, ph.y);
    await t.until(() => t.g(`Play.ui.selFx == null`), 3000, 'a click in the erased hole lets go');
    t.ok(await t.until(() => t.g(`!!document.querySelector('#pop .fx-gal')`), 3000, 'the tiles again'), 'the smallest area first, then the one under it; a click on no area lets go');
    // Select draws nothing; the Box draws again and picks nothing
    const strokes = () => M(t).fx.reduce((n, f) => n + (f.strokes ? f.strokes.length : 0), 0);
    let n0 = strokes();
    await t.drag(await t.scr(26 * k, 11 * k), await t.scr(28 * k, 13 * k)); await t.sleep(400);
    t.eq(strokes(), n0, 'a drag with Select draws nothing');
    await shape(t, 'box');
    t.eq([await t.g(`Play.ui.fxSel`), await edge()], [false, 0], 'the Box in hand again: no outlines');
    await t.drag(await t.scr(26 * k, 11 * k), await t.scr(28 * k, 13 * k));
    await t.until(() => strokes() > n0, 4000, 'the box is drawn');
    t.eq(await t.g(`Play.ui.selFx`), null, 'a drag draws and picks nothing');
    // the brush paints inside an area; a click effect is placed inside an area
    await shape(t, 'brush'); n0 = strokes();
    await t.click(pw.x, pw.y);
    await t.until(() => strokes() > n0, 4000, 'a dab of the brush');
    t.eq(await t.g(`Play.ui.selFx`), null, 'the brush paints inside an area (it picks nothing)');
    await element(t, 'e:smoke'); const e0 = M(t).fx.length;
    await t.click(pw.x, pw.y);
    await t.until(() => M(t).fx.length === e0 + 1, 4000, 'the smoke is placed');
    t.eq(await t.g(`Play.ui.selFx`), null, 'a click effect is placed inside an area');
    // the banner plays, with canvases of its own
    const ban = await t.until(() => t.g(`(() => { const c = document.querySelector('#pop .fx-ban canvas.fx-play:not(.blank)'); return c ? c.toDataURL().length : 0; })()`), 5000, 'the playing banner');
    await t.sleep(600);
    const ban2 = await t.g(`document.querySelector('#pop .fx-ban canvas.fx-play').toDataURL().length`);
    t.ok(ban > 2000 && ban !== ban2, 'the banner is a playing picture', [ban, ban2]);
    // Lights → Daylight
    t.eq(await t.g(`FXDATA.ELEMENTS.filter((e) => e.id === 'shaft' || e.id === 'window').length`), 0, 'Light shaft and Window light are no Elements tiles');
    await t.g(`document.querySelector('[data-v="fxg-lights"]').click()`);
    await t.until(() => t.g(`!!document.querySelector('#pop .lt-groups')`), 3000, 'the Light panel');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .lt-groups .seg-btn')].map((b) => b.textContent)`), ['Holder', 'Flame', 'Just light', 'Daylight'], 'four kinds of light');
    t.eq([await edge(), await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v + (b.classList.contains('on') ? '*' : ''))`)], [0, ['fxt-select', 'fxt-place*']], 'no outlines in Lights; its tools are Select and Place');
    await t.g(`[...document.querySelectorAll('#pop .lt-groups .seg-btn')].find((b) => b.textContent === 'Daylight').click()`);
    await t.until(() => t.g(`document.querySelectorAll('#pop .lt-day .tile').length === 8`), 3000, 'the daylights'); // (review 14 Dec 2026: eight kinds)
    t.eq(await t.g(`[[...document.querySelectorAll('#pop .lt-day .tile')].slice(0, 2).map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')), document.querySelector('[data-v="fxg-lights"]').classList.contains('open'), [...document.querySelectorAll('#pop .lt-day-fly .win-picks')].length]`), [['Window light*', 'Light shaft'], true, 2], 'Daylight: Window light in hand, in Lights, with its window and bars on its card (review 14 Dec 2026)');
    const pd = await t.scr(20 * k, 12 * k); await t.click(pd.x, pd.y);
    const win = await t.until(() => M(t).fx.find((f) => f.preset === 'window'), 4000, 'a window light on the map');
    t.ok(win.shape === 'arched' && win.grid === 'cross', 'a click places it', win);
    await t.g(`Play.selectFx(${JSON.stringify(win.id)})`);
    t.ok(await t.until(() => t.g(`document.querySelector('[data-v="fxg-lights"]').classList.contains('open') && !!document.querySelector('#pop .fx-back') && !document.querySelector('#pop .lt-day')`), 3000, 'the picked window light'), 'picked: its card, in Lights');
    await t.g(`Play.selectFx(null)`);
    t.ok(await t.until(() => t.g(`document.querySelector('[data-v="fxg-lights"]').classList.contains('open') && document.querySelectorAll('#pop .lt-day .tile').length === 8`), 3000, 'Daylight again'), 'let go: Daylight again');
    await t.g(`[...document.querySelectorAll('#pop .lt-groups .seg-btn')].find((b) => b.textContent === 'Holder').click()`);
    t.ok(await t.until(() => t.g(`!!document.querySelector('#pop .light-card') && Play.ui.fxMode === 'light'`), 3000, 'the holders'), 'Holder brings the Light panel back');
    await t.g(`Play.closePop(); Play.setTool('select')`);
    t.eq(await edge(), 0, 'outlines gone with the tool');
  }, { ms: 120000 });

  // (review 14 Dec 2026, Glinn: "at least four more types of daylight"; and their settings on a card beside the panel)
  area.deep('review 14 Dec 2026: Daylight has eight kinds (Sun through leaves, Dappled light, God rays, Lens flare, Stained glass, Sun patch new); the row of four stays; settings on a card; each places or paints, draws on GM and TV, brightens the map rather than whitening it; old Sun through leaves areas still draw', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('fx'); Play.ui.looks = {}; Play.ui.dayFly = true; Play.ui.ltDay = false; Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Object.assign(Play.ui.lt, { group: 'holder' }); Play.openPop('fx')`);
    await t.until(() => t.g(`!!document.querySelector('#pop .lt-groups')`), 3000, 'the Light panel');
    const rowNow = () => t.g(`(() => { const r = document.querySelector('#pop .lt-groups').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; })()`);
    // (read where the panel has come to rest: it slides in when it opens)
    const rowAt = async () => { let a = await rowNow(); for (let i = 0; i < 20; i++) { await t.sleep(120); const b = await rowNow(); if (b.join() === a.join()) return b; a = b; } return a; };
    const was = await rowAt();
    await t.g(`[...document.querySelectorAll('#pop .lt-groups .seg-btn')].find((b) => b.textContent === 'Daylight').click()`);
    await t.until(() => t.g(`document.querySelectorAll('#pop .lt-day .tile').length === 8`), 3000, 'the daylights');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .lt-day .tile')].map((b) => b.textContent)`), ['Window light', 'Light shaft', 'Sun through leaves', 'Dappled light', 'God rays', 'Lens flare', 'Stained glass', 'Sun patch'], 'eight kinds under Daylight, the names as asked (Sun through leaves, 14 Dec 2026, before Dappled light)');
    t.ok(await t.g(`(() => { const r = [...document.querySelectorAll('#pop .lt-day .tile')].map((b) => Math.round(b.getBoundingClientRect().top)); return r.slice(0, 4).every((v) => v === r[0]) && r.slice(4).every((v) => v === r[4]) && r[4] > r[0]; })()`), 'two rows of four');
    const CARD = { window: ['Size', 'Facing', 'Length (a low sun throws it further)', 'Strength', 'Dust', 'Speed', 'Dust size'], shaft: ['Size', 'Facing', 'Strength', 'Dust', 'Speed', 'Dust size'], leafsun: ['Strength', 'Blur', 'Leaf size', 'Wind', 'Hue', 'Brush size'], dapple: ['Strength', 'Spot size', 'Blur', 'Wind', 'Hue', 'Brush size'], godrays: ['Direction', 'Spread', 'Strength', 'Dust', 'Hue', 'Brush size'], flare: ['Size', 'Streaks'], glass: ['Direction', 'Length', 'Hue'], sunpatch: ['Size', 'Warmth', 'Hue'] }; // (Hue: review 14 Dec 2026)
    const SEGS = { leafsun: 'Sunlight', dapple: 'Sunlight', flare: 'Sun', glass: 'Cathedral' };
    const rows = [];
    for (const id of Object.keys(CARD)) {
      await t.g(`document.querySelector('#pop .lt-day .tile[data-v="${id}"]').click()`);
      await t.until(() => t.g(`!!document.querySelector('#pop .lt-day .tile.on[data-v="${id}"]') && !!document.querySelector('#pop .lt-day-fly')`), 3000, `${id} in hand, its card`);
      await t.sleep(150);
      rows.push(await rowAt());
      const card = await t.g(`(() => { const c = document.querySelector('#pop .lt-day-fly'); return { head: c.querySelector('.os-fly-head b').textContent, sl: [...c.querySelectorAll('.ctl-slider')].filter((e) => !e.hidden && !e.closest('[hidden]')).map((e) => e.querySelector('.ctl-label').textContent), seg: [...c.querySelectorAll('.seg-btn.on')].map((b) => b.textContent) }; })()`);
      t.eq(card.sl, CARD[id], `${id}: its settings on its card`, card);
      if (SEGS[id]) t.ok(card.seg.includes(SEGS[id]), `${id}: its kinds on its card, the first chosen`, card);
      if (id === 'leafsun') t.eq(await t.g(`[...document.querySelectorAll('#pop .lt-day-fly .ctl-slider')].map((e) => e.querySelector('output').textContent).slice(1, 4)`), ['20%', '0.7×', '1×'], 'Sun through leaves: Blur 20 %, Leaf size 0.7× (Glinn, 14 Dec 2026: "our middle of the road should be 0.7"), Wind 1×');
      if (CARD[id].includes('Hue')) t.eq(await t.g(`(() => { const r = document.querySelector('#pop .lt-day-fly .ctl-hue'); return r && [r.querySelector('output').textContent, getComputedStyle(r.querySelector('input')).backgroundImage.includes('gradient')]; })()`), [id === 'glass' ? 'As is' : 'Own', true], `${id}: Hue starts at its own colour, the track the hue circle`);
      const loose = await t.g(`[...document.querySelectorAll('#pop .ctl-slider, #pop .seg')].filter((e) => e.offsetParent && !e.closest('.os-fly') && !e.closest('.ml-block') && !e.closest('.lt-groups') && !e.classList.contains('lt-groups')).length`);
      t.eq(loose, 0, `${id}: nothing of it in the panel below the tiles`);
    }
    t.ok(rows.every((r) => r.join() === was.join()), 'the row of Holder, Flame, Just light and Daylight does not move', { was, rows });
    await t.g(`document.querySelector('#pop .lt-day-fly .os-fly-head .icon-btn').click()`);
    t.ok(await t.until(() => t.g(`!document.querySelector('#pop .lt-day-fly')`), 2000, 'the card closed'), 'the card closes');
    t.eq(await rowAt(), was, 'closing the card moves nothing');
    // a click places Lens flare, Stained glass and Sun patch with their settings
    const placed = {};
    for (const [id, x] of [['flare', 8], ['glass', 16], ['sunpatch', 24]]) {
      await t.g(`document.querySelector('#pop .lt-day .tile[data-v="${id}"]').click()`); await t.sleep(200);
      const p = await t.scr(x * k, 10 * k); await t.click(p.x, p.y);
      placed[id] = await t.until(() => M(t).fx.find((f) => f.preset === id), 4000, `a ${id} on the map`);
    }
    t.ok(placed.flare.kind === 'emitter' && placed.flare.variant === 'sun' && placed.flare.streaks === 4, 'Lens flare: placed, Sun, four streaks', placed.flare);
    t.ok(placed.glass.variant === 'cathedral' && placed.glass.angle === 30 && placed.glass.stretch === 1.5, 'Stained glass: Cathedral, turned 30°, its length', placed.glass);
    t.ok(placed.sunpatch.warmth === 0.5 && !placed.sunpatch.attachTo, 'Sun patch: half warm', placed.sunpatch);
    // Sun through leaves and God rays are painted: a Box dragged on the map
    await t.g(`document.querySelector('#pop .lt-day .tile[data-v="godrays"]').click()`); await t.sleep(250);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v)`), ['fxt-select', 'fxt-box', 'fxt-round', 'fxt-brush', 'fxt-erase'], 'God rays: Box, Round, Brush and Erase beside the panel');
    const a0 = await t.scr(4 * k, 14 * k); const a1 = await t.scr(14 * k, 20 * k); await t.drag(a0, a1);
    const rays = await t.until(() => M(t).fx.find((f) => f.preset === 'godrays'), 4000, 'God rays on the map');
    t.ok(rays.kind === 'region' && rays.angle === 35 && rays.spread === 12 && rays.strokes.length > 0, 'God rays: painted, from 35°, spread 12°', rays);
    t.handle('fx.shape', { mapId: own, id: 'd-leaves', preset: 'dapple', sid: 'a', shape: 'rect', x: 18 * k, y: 14 * k, w: 8 * k, h: 6 * k, variant: 'sunlight', spot: 1 });
    t.handle('fx.shape', { mapId: own, id: 'd-sun', preset: 'leafsun', sid: 'a', shape: 'rect', x: 34 * k, y: 3 * k, w: 8 * k, h: 6 * k, variant: 'sunlight', leaf: 1, blur: 0.2, speed: 1 });
    // (14 Dec 2026, Glinn: "I also cannot change the amount of blur when I select and change") Blur on a picked area, through its
    // card's slider: the value arrives as set (it was stored as "soft", the commands' own flag for a move in the hand, and always became 100 %)
    await t.g(`Play.selectFx('d-sun')`); await t.sleep(400);
    await t.g(`(() => { const s = [...document.querySelectorAll('#pop .ctl-slider')].find((e) => /Blur/.test(e.textContent)); const i = s.querySelector('input[type=range]'); i.value = 0.65; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await t.until(() => M(t).fx.find((f) => f.id === 'd-sun').blur === 0.65, 3000, 'Blur 65 % on the picked Sun through leaves area, as set on its card');
    t.handle('fx.update', { mapId: own, id: 'd-sun', blur: 0.2 }); await t.g(`Play.selectFx(null)`); await t.sleep(200);
    t.handle('fx.shape', { mapId: own, id: 'd-old', preset: 'dapple', sid: 'a', shape: 'rect', x: 28 * k, y: 14 * k, w: 5 * k, h: 5 * k, variant: 'rays' }); // (an old Rays area)
    await t.settle();
    // picked with Select: its card, in Lights; the panel keeps its banner and All lights
    await t.g(`Play.selectFx('d-leaves')`);
    t.ok(await t.until(() => t.g(`document.querySelector('[data-v="fxg-lights"]').classList.contains('open') && !!document.querySelector('#pop .fx-back') && !!document.querySelector('#pop .lt-day-fly') && !document.querySelector('#pop .lt-day')`), 3000, 'the picked leaves'), 'a painted daylight picked: in Lights, its card beside the panel');
    await t.g(`Play.selectFx(null)`); await t.sleep(250);
    // both screens draw them on the sun layer (out of the picture with none on the map)
    t.ok(await t.until(async () => { const d = await t.tvDebug(); return d.fx && d.fx.sun === 7; }, 5000, 'the TV draws the seven'), 'the TV draws them on its sun layer');
    t.ok(await t.until(() => t.g(`Play.view().stats.sun === 7`), 3000, 'the GM screen draws the seven'), 'the GM screen draws them too');
    t.ok(await t.t(`window.__table.coverage('sun')`) > 0.01, 'the TV\'s sun layer has light on it');
    // (review 14 Dec 2026, Glinn: "a color slider for all of them … Maybe a hue slider") a blue Hue turns the Sun
    // patch's light on the TV blue; Own (0) keeps no field and draws exactly as before
    const sp = placed.sunpatch; const near = async () => t.t(`(() => { let r = 0; let b = 0; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const p = window.__table.probeMap('sun', ${sp.x} + i * ${(sp.r || 1.5) * k * 0.3}, ${sp.y} + j * ${(sp.r || 1.5) * k * 0.3}); if (p) { r += p[0]; b += p[2]; } } return b / Math.max(1, r); })()`);
    const was0 = await near();
    t.handle('fx.update', { mapId: own, id: sp.id, hue: 230 });
    t.ok(await t.until(async () => (await near()) > was0 + 0.3, 5000, 'the patch blue on the TV'), 'Hue: a blue one lights the floor blue on the TV', { was0, now: await near() });
    t.handle('fx.update', { mapId: own, id: sp.id, hue: 0 });
    await t.settle();
    t.ok(!('hue' in M(t).fx.find((f) => f.id === sp.id)), 'Hue back to Own: no field kept');
    t.ok(await t.until(async () => Math.abs((await near()) - was0) < 0.05, 5000, 'the patch its own colour again'), 'Hue back to Own: the TV its own colour again');
    t.ok(await t.g(`(() => { const one = (o) => { const c = document.createElement('canvas'); c.width = 200; c.height = 160; const g = c.getContext('2d'); g.setTransform(20, 0, 0, 20, 0, 0); Daylight.light(g, { id: 'hu-a', kind: 'emitter', preset: 'sunpatch', intensity: 1, r: 1.5, warmth: 0.5, ...o }, 9.5e7, 1, { x: 5, y: 4 }); return c.toDataURL(); }; const a = one({}); return a === one({ hue: 0 }) && a !== one({ hue: 230 }); })()`), 'Hue Own draws exactly the pixels of today; a hue draws others');
    // (14 Dec 2026, Glinn: "Blur looks the same with all of them") Blur shows: a crisp area has few half-lit pixels, a soft one many; no Blur stored is the half
    const blur = await t.g(`(() => { const one = (soft) => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(20, 0, 0, 20, 0, 0); Daylight.light(g, { id: 'bl-a', kind: 'region', preset: 'dapple', variant: 'sunlight', intensity: 1, density: 1, speed: 1, spot: 2, ...(soft == null ? {} : { blur: soft }), strokes: [{ sid: 'a', r: 4, pts: [6, 7, 14, 7] }] }, 30, 1); const d = g.getImageData(0, 0, 400, 300).data; let lit = 0; let mid = 0; for (let i = 0; i < d.length; i += 4) { const v = (Math.max(d[i], d[i + 1], d[i + 2]) * d[i + 3]) / 255; if (v > 12) lit++; if (v > 12 && v < 110) mid++; } return { url: c.toDataURL(), lit, share: mid / Math.max(1, lit) }; }; const a = one(0); const b = one(null); const h = one(0.5); const e = one(1); return { same: b.url === h.url, crisp: Math.round(a.share * 100), half: Math.round(h.share * 100), soft: Math.round(e.share * 100), lit: [a.lit, h.lit, e.lit] }; })()`);
    t.ok(blur.same && blur.lit[0] > 300 && blur.crisp + 8 < blur.half && blur.lit[2] > blur.lit[1] * 1.05, 'Blur: at 0 % fewer half-lit pixels than at the half (crisp edges); at 100 % the spots reach further; none stored is the half', blur);
    t.eq(await t.t(`getComputedStyle(document.querySelector('.tv-layer.shown .sv-sun') || document.querySelector('.sv-sun')).mixBlendMode`), 'color-dodge', 'it is laid on the map in color-dodge: the map multiplied up');
    t.ok(await t.t(`(() => { const w = document.querySelector('.tv-layer.shown .sv-world') || document.querySelector('.sv-world'); const k = [...w.children]; const s = k.findIndex((e) => e.classList && e.classList.contains('sv-sun')); const a = k.findIndex((e) => e.classList && e.classList.contains('sv-atmo')); return s >= 0 && s < a; })()`), 'the sun layer lies under the effects layer, over the map picture');
    // brighter, not whiter: on a mid-grey and a dark floor, as the screens lay it (the light alone, no sparks)
    const look = await t.g(`(() => {
      const W = 240; const H = 160; const P = 20; const out = {};
      const kinds = [['emitter', 'flare', { variant: 'sun', r: 1 }], ['emitter', 'glass', { variant: 'cathedral', angle: 30, stretch: 1.5, r: 1.5 }], ['emitter', 'sunpatch', { warmth: 0.5, r: 1.5 }], ['region', 'dapple', { variant: 'sunlight' }], ['region', 'dapple', { variant: 'moonlight' }], ['region', 'godrays', { angle: 35, spread: 12 }], ['region', 'leafsun', { variant: 'sunlight', speed: 0 }]];
      for (const [base, nm] of [[[110, 110, 110], 'grey'], [[36, 31, 27], 'dark']]) for (const [kind, id, o] of kinds) {
        const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
        g.fillStyle = 'rgb(' + base + ')'; g.fillRect(0, 0, W, H);
        const s = document.createElement('canvas'); s.width = W; s.height = H; const sg = s.getContext('2d'); sg.setTransform(P, 0, 0, P, 0, 0);
        const f = { id: 'lk-' + id + (o.variant || ''), kind, preset: id, intensity: 1, density: 1, speed: 1, ...o, ...(kind === 'region' ? { strokes: [{ sid: 'a', r: 3, pts: [3, 4, 9, 4], t0: 0 }] } : {}) };
        Daylight.light(sg, f, 9.5e7, 1, { x: 6, y: 4 });
        g.globalCompositeOperation = 'color-dodge'; g.drawImage(s, 0, 0);
        const d = g.getImageData(0, 0, W, H).data; let lit = 0; let top = 0; let warm = 0; let sum = 0;
        for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; if (v > base[0] + base[1] + base[2] + 24) { lit++; sum += v / 3; if (d[i] >= d[i + 2]) warm++; } top = Math.max(top, v / 3); }
        out[id + (o.variant === 'moonlight' ? 'Moon' : '') + '|' + nm] = { lit, mean: lit ? Math.round(sum / lit) : 0, top: Math.round(top), warm: lit ? Math.round((warm / lit) * 100) / 100 : 0 };
      }
      return out;
    })()`);
    for (const id of ['flare', 'glass', 'sunpatch', 'dapple', 'dappleMoon', 'godrays', 'leafsun']) {
      const gr = look[`${id}|grey`]; const dk = look[`${id}|dark`];
      t.ok(gr.lit > 200 && gr.mean > 120, `${id}: the grey floor under it gets lighter`, gr);
      t.ok(dk.top < 150 && dk.mean < 95, `${id}: a dark floor stays dark-ish, no milky white`, dk);
      if (id === 'flare' || id === 'sunpatch' || id === 'dapple' || id === 'godrays' || id === 'leafsun') t.ok(gr.warm > 0.95 && dk.warm > 0.95, `${id}: sunlight warms the floor (more red than blue)`, [gr, dk]);
      if (id === 'dappleMoon') t.ok(gr.warm < 0.1, 'Moonlight: cool', gr);
    }
    // (14 Dec 2026) Sun through leaves: the shadow of branches; still at Wind 0, moving in a wind, the same picture for
    // the same moment (GM and TV agree), Blur changes it; a canopy of any size stays within its draws
    const leaf = await t.g(`(() => {
      const one = (o, at) => { const c = document.createElement('canvas'); c.width = 480; c.height = 320; const g = c.getContext('2d'); g.setTransform(24, 0, 0, 24, 0, 0); Daylight.light(g, { id: 'lf-a', kind: 'region', preset: 'leafsun', variant: 'sunlight', intensity: 1, density: 1, speed: 1, blur: 0.2, leaf: 1, ...o, strokes: [{ sid: 'a', shape: 'rect', poly: true, r: 0, pts: [1, 1, 19, 1, 19, 12, 1, 12] }] }, 9.5e7 + at, 1); return c.toDataURL(); };
      for (let i = 0; i < 8; i++) for (const soft of [0, 0.2, 1]) one({ blur: soft, speed: 2 }, i * 0.1); // (the branch pictures, made a few a frame)
      const T = 41.3;
      return { still: one({ speed: 0 }, T) === one({ speed: 0 }, T + 5.2), moves: one({ speed: 2 }, T) !== one({ speed: 2 }, T + 0.7), same: one({ speed: 1.6 }, T) === one({ speed: 1.6 }, T), blur: one({ blur: 0 }, T) !== one({ blur: 1 }, T), draws: Daylight.leafStats().draws };
    })()`);
    t.ok(leaf.still && leaf.moves && leaf.same && leaf.blur && leaf.draws > 50, 'Sun through leaves: still at Wind 0; moving at Wind 2; the same moment draws the same; Blur changes it', leaf);
    const huge = await t.g(`(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1000; const g = c.getContext('2d'); g.setTransform(8, 0, 0, 8, 0, 0); Daylight.light(g, { id: 'lf-b', kind: 'region', preset: 'leafsun', variant: 'sunlight', intensity: 1, speed: 1, leaf: 0.6, strokes: [{ sid: 'a', shape: 'rect', poly: true, r: 0, pts: [0, 0, 200, 0, 200, 125, 0, 125] }] }, 9.5e7, 1); return Daylight.leafStats(); })()`);
    t.ok(huge.draws <= 2860 && huge.size > 0.6, 'a huge area at the smallest leaves: fewer, bigger branches, the draws capped', huge);
    // the tiles have their pictures
    await t.g(`Play.ui.fxSel = false; Play.ui.ltDay = true; Play.openPop('fx')`);
    t.ok(await t.until(() => t.g(`[...document.querySelectorAll('#pop .lt-day .tile img.fx-pic')].filter((i) => !i.classList.contains('blank')).length === 8`), 8000, 'the tile pictures'), 'every Daylight tile shows its picture');
    await t.g(`Play.closePop(); Play.setTool('select')`);
  }, { ms: 150000 });

  // 24 Dec 2026: the light Sun through leaves and Dappled light at 50 % and 25 %
  area.quick('at 50 % and 25 % the TV sways kept pictures of Sun through leaves and Dappled light, 20 times a second; strength and hue follow without new pictures; at 100 % the full ones again', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const s0 = Object.fromEntries(['basePreset', 'dmDetail', 'tvDetail'].map((n) => [n, t.settings[n]]));
    const ids = { leafsun: 'lite-leaf', dapple: 'lite-dap' };
    t.handle('fx.shape', { id: ids.leafsun, preset: 'leafsun', sid: 'a', shape: 'rect', x: 3 * k, y: 3 * k, w: 8 * k, h: 7 * k, variant: 'sunlight', leaf: 0.7, blur: 0.2, speed: 1 });
    t.handle('fx.shape', { id: ids.dapple, preset: 'dapple', sid: 'a', shape: 'rect', x: 13 * k, y: 3 * k, w: 8 * k, h: 7 * k, variant: 'sunlight', speed: 1 });
    await t.send();
    // how bright the sun layer is over an area (red, mean), and what is kept
    const look = () => t.t(`(() => { const v = Table.liveView(); const c = v.cv.sun; const d = (x) => { const a = v.mapToPx(x * ${k}, 4 * ${k}); const b = v.mapToPx((x + 6) * ${k}, 9 * ${k}); const q = c.el.getContext('2d').getImageData(a.x * c.res, a.y * c.res, (b.x - a.x) * c.res, (b.y - a.y) * c.res).data; let r = 0; let u = 0; for (let i = 0; i < q.length; i += 4) { r += q[i] * q[i + 3] / 255; u += q[i + 2] * q[i + 3] / 255; } return [r / (q.length / 4), u / (q.length / 4)]; }; return { lite: v.lite, ...Daylight.kept(), leaf: d(4), dap: d(14) }; })()`);
    const rate = () => t.t(`(async () => { const v = Table.liveView(); const f = v.drawFrame; let n = 0; v.drawFrame = function () { n++; return f.call(this); }; const t0 = performance.now(); await new Promise((r) => setTimeout(r, 1500)); delete v.drawFrame; return (n * 1000) / (performance.now() - t0); })()`);
    try {
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 100 })`); await t.sleep(1500);
      const full = await look(); t.ok(!full.lite && full.n === 0 && full.leaf[0] > 8 && full.dap[0] > 1, 'at 100 %: both drawn in full, nothing kept', full);
      for (const d of [50, 25]) {
        await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: ${d} })`);
        const x = await t.until(async () => { const y = await look(); return y.lite && y.n === 2 && y.leaf[0] > 8 && y; }, 8000, `the kept pictures at ${d} %`); await t.sleep(1200);
        t.ok(Math.abs(x.leaf[0] / full.leaf[0] - 1) < 0.3 && Math.abs(x.dap[0] / full.dap[0] - 1) < 0.5, 'as bright as the full ones', [x, full]);
        const a = await look(); const n = await rate(); const b = await look();
        t.ok(n < 24, 'nothing else moves: at most about 20 pictures a second', n);
        t.ok(b.taken === a.taken && b.leaf[0] !== a.leaf[0] && b.dap[0] !== a.dap[0], 'they sway, no picture is taken again', [a, b]);
      }
      const a = await look(); t.handle('fx.update', { id: ids.leafsun, intensity: 0.4 });
      await t.until(async () => (await look()).leaf[0] < a.leaf[0] * 0.8, 3000, 'half the strength on the TV');
      t.handle('fx.update', { id: ids.leafsun, intensity: 1, hue: 230 });
      const b = await t.until(async () => { const y = await look(); return y.leaf[1] > y.leaf[0] && y; }, 3000, 'a blue one on the TV');
      t.eq(b.taken, a.taken, 'strength and hue need no new picture');
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 100 })`);
      await t.until(async () => { const y = await look(); return !y.lite && y.n === 0 && y.leaf[1] > 8; }, 8000, 'the full ones again, the kept pictures gone');
    } finally { await t.g(`ts.settings(${JSON.stringify(s0)})`); for (const id of Object.values(ids)) t.handle('fx.remove', { id }); }
  }, { ms: 60000 });

  area.deep('on the TV the effects lie under the fog, the weather above it', async (t) => {
    await clean(t);
    const order = await t.t(`(() => { const w = document.querySelector('.tv-layer.shown .sv-world'); return [...w.querySelectorAll('canvas')].map((e) => (e.className.baseVal ?? e.className).split(' ').pop()); })()`);
    const at = (name) => order.findIndex((x) => x.includes(name));
    t.ok(at('atmo') >= 0 && at('fog') >= 0 && at('weather') >= 0, 'the TV has its layers', order);
    t.ok(at('atmo') < at('fog'), 'effects under the fog', order);
    t.ok(at('fog') < at('weather'), 'weather above the fog', order);
  });
  // Beta 3.66 (Glinn's nine points on Effects)
  area.deep('Beta 3.66: one Wind slider makes the wind the map\'s own; Bats painted over an area fly on the fly layer and glide at the real time; a tour is a round trip with no about-turn; the whirlpool\'s twist is steady; a canvas turns smoothly at the real time', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.gm().webContents.focus();
    t.handle('wind.set', { mapId: own, auto: true, storm: false }); await t.settle();
    // Scene: the one slider
    await t.g(`(() => { Play.closePop(); Play.setTool('fx'); Play.openPop('fx'); document.querySelector('[data-v="fxg-wind"]').click(); })()`);
    await t.until(() => t.count('#pop .fx-wind input'), 3000, 'the Wind slider');
    t.ok(await t.findText('#pop .fx-wind .ctl-label', 'Strength') && await t.findText('#pop .wind-switch button', 'Storm'), 'wind strength and storm');
    await t.g(`(() => { const i = document.querySelector('#pop .fx-wind input'); i.value = 2; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const w = await t.until(() => { const x = M(t).wind; return x && x.auto === false && Math.abs(x.strength - 2) < 0.01 ? x : null; }, 3000, 'the wind is the map\'s own');
    t.ok(w.lean > 0 && w.branches > 0 && w.rustle > 0 && !w.storm, 'the slider sets the strength, and lean, branches and leaves with it', w);
    t.ok((await t.g("document.querySelector('#pop .fx-wind output').textContent")).startsWith('2'), 'strength readout');
    await t.clickText('#pop .wind-switch .ctl-label', 'Follows the weather');
    await t.until(() => M(t).wind && M(t).wind.auto === true, 3000, 'YF23: the ↺ gives the wind back to the weather');
    await t.until(() => t.g("document.querySelector('#pop .wind-switch input').checked"), 3000, "the switch reflects automatic wind");
    await t.g(`(() => { const i = document.querySelector('#pop .fx-wind input'); i.value = 2; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await t.until(() => M(t).wind && M(t).wind.auto === false, 3000, 'the map\'s own again');
    for (const label of ['Lean', 'Branches', 'Leaves']) t.ok(await t.findText('#pop .ctl-label', label), label);
    t.handle('wind.set', { mapId: own, auto: true, storm: false }); await t.settle();
    // Bats, painted: a tile of its own, on the fly layer
    await t.g('Play.ui.fxOnMap = false'); // (YF9: On this map, left out by an earlier check, would stand over the drag)
    await element(t, 'r:batflight'); await shape(t, 'box');
    t.eq(await t.g(`[document.querySelector('#pop .fx-gal .fx-t[data-v="r:batflight"]').textContent, document.querySelector('#pop .fx-gal .fx-t[data-v="e:bats"]').textContent]`), ['Bats', 'Bat stream'], 'Bats is painted; the old one is Bat stream');
    await t.drag(await t.scr(12 * k, 3 * k), await t.scr(20 * k, 8 * k));
    const bats = await t.until(() => M(t).fx.find((f) => f.preset === 'batflight'), 4000, 'the bats\' area');
    await t.g(`Play.closePop(); Play.setTool('select')`);
    const st = await t.until(() => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.fly >= 1 ? { fly: v.stats.fly, layer: getComputedStyle(v.cv.fly.el).display !== 'none' } : null; })()`), 4000, 'the fly layer draws them');
    t.ok(st.fly >= 1 && st.layer, 'painted bats fly on the fly layer (over the trees)', st);
    const fxs = M(t).fx.map((f) => ({ ...f, strokes: f.strokes && f.strokes.map((q) => ({ ...q, r: q.r / k, pts: q.pts.map((v) => v / k), ...(q.line ? { line: q.line.map((v) => v / k), lr: q.lr / k } : {}) })) }));
    const res = await t.g(`(async () => {
      await Creatures.ready();
      const F = ${JSON.stringify(fxs)}.find((f) => f.preset === 'batflight');
      const NOW = Date.now() / 1000 - 1.7e9;
      // where the pictures are drawn (a bat is a few pieces at one place)
      const pos = (tt) => { const out = []; const q = document.createElement('canvas').getContext('2d'); const seen = new Set(); q.drawImage = function () { const m = this.getTransform(); const key = m.e.toFixed(2) + '|' + m.f.toFixed(2); if (!seen.has(key)) { seen.add(key); out.push([m.e, m.f]); } };
        Creatures.scene({ dark: 0, cell: 1 }); q.setTransform(1, 0, 0, 1, 0, 0); FX.region(q, F, tt, 1); Creatures.scene(null); return out; };
      let step = 0; let n = 1e9; let x0 = 1e9; let x1 = -1e9;
      for (let tt = NOW; tt < NOW + 40; tt += 1.3) { const P = pos(tt); const Q = pos(tt + 1 / 30); n = Math.min(n, P.length); for (const p of P) { step = Math.max(step, Math.min(...Q.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); } }
      // a tour: a round trip, and no two steps in a row turn about
      // (the way itself has short kinks where its lanes meet; what a walker does on it, rounded off, is what shows)
      const tours = [0, 1, 2].map((v) => Creatures.tourOf(F, 'all', () => true, v)).filter(Boolean).map((T) => { const P = T.P; let worst = 0; let prev = null;
        for (let u = 0; u < T.L; u += 0.02) { const a = Creatures.walker(T, u, 0, 0.6).ang; if (prev != null) { let d = Math.abs(a - prev) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d; worst = Math.max(worst, d); } prev = a; }
        return { n: P.length, closed: Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-6, worst }; });
      // the whirlpool's twist: steady from one frame to the next, and never more than it may be
      const wh = { id: 'tw', spin: 1, variant: 'maelstrom', intensity: 1, speed: 1 }; let dT = 0; let top = 0;
      for (let i = 0; i < 300; i++) { const a = Creatures.twistOf(wh, NOW + i / 30); const b = Creatures.twistOf(wh, NOW + (i + 1) / 30); dT = Math.max(dT, Math.abs(b - a)); top = Math.max(top, Math.abs(a)); }
      // a canvas turned by a very large angle (the time of day times a rate) lands where the same angle within one turn
      // lands: the browser's own rotate() stood still there for most of a turn, then jumped (boot.js)
      const rc = document.createElement('canvas'); rc.width = rc.height = 200; const rg = rc.getContext('2d', { willReadFrequently: true });
      const mark = (a) => { rg.setTransform(1, 0, 0, 1, 0, 0); rg.clearRect(0, 0, 200, 200); rg.translate(100, 100); rg.rotate(a); rg.fillStyle = '#fff'; rg.fillRect(78, -2, 4, 4);
        const d = rg.getImageData(0, 0, 200, 200).data; let sx = 0; let sy = 0; let m = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) { const p = (i - 3) / 4; sx += p % 200; sy += Math.floor(p / 200); m++; } return m ? Math.atan2(sy / m - 100, sx / m - 100) : 9; };
      let turnOff = 0; for (let j = 0; j < 12; j++) { const a = NOW * 0.52 + j * 0.2; let d = Math.abs(mark(a) - mark(a % (2 * Math.PI))); if (d > Math.PI) d = 2 * Math.PI - d; turnOff = Math.max(turnOff, d); }
      let turnStep = 0; for (let j = 0; j < 12; j++) { let d = Math.abs(mark(NOW * 0.52 + (j + 1) * 0.2) - mark(NOW * 0.52 + j * 0.2)); if (d > Math.PI) d = 2 * Math.PI - d; turnStep = Math.max(turnStep, Math.abs(d - 0.2)); }
      return { n, step, w: x1 - x0, tours, dT, top, back: Creatures.twistOf({ ...wh, spin: -1 }, NOW) < 0, turnOff, turnStep };
    })()`);
    t.ok(res.n >= 2 && res.step < 0.3 && res.w > 3, 'bats over the whole area, and none jumps from one frame to the next (at the real time of day)', [res.n, res.step, res.w]);
    t.ok(res.tours.length === 3 && res.tours.every((T) => T.closed && T.n > 8 && T.worst < 0.2), 'a way round an area is a round trip, and a walker on it never turns about in one step (fish and critters flipped at every dead end)', res.tours);
    t.ok(res.dT < 0.01 && res.top <= 1.5 && res.top > 0.5 && res.back, 'the whirlpool twists the water steadily, the other way when turned about', [res.dT, res.top]);
    t.ok(res.turnOff < 0.02 && res.turnStep < 0.03, 'a canvas turns smoothly at the real time of day: by 0.2 for every 0.2 (a whirlpool, a dust devil and a gear stood still, then jumped)', [res.turnOff, res.turnStep]);
  });

  // ---------- 26 Nov 2026 (Open Points WI1, WI2) ----------
  // WI1: six effects jumped once when a setting changed, because their pace (which follows that setting) was multiplied
  // by the time. Each is drawn at the real time of day, the setting is moved a little, and it is drawn a thirtieth of
  // a second later: every creature must be about where it was.
  area.quick('WI1: circling birds, butterflies, bats, a dust devil, tumbleweeds, a flock of birds and drifting sand go on from where they are when Size, the wind or the zoom of the map changes; the webs count Speed once', async (t) => {
    const res = await t.g(`(async () => {
      const NOW = Date.now() / 1000 - 1.7e9; const DT = 1 / 30;
      await Creatures.ready();
      Creatures._runForget();
      // where things are drawn (a creature is several pieces: every piece counts)
      const spy = (fn) => { const out = []; const q = document.createElement('canvas').getContext('2d'); q.drawImage = function (...a) { const m = this.getTransform(); const dx = a.length >= 9 ? a[5] : (a[1] || 0); const dy = a.length >= 9 ? a[6] : (a[2] || 0); out.push([m.a * dx + m.c * dy + m.e, m.b * dx + m.d * dy + m.f]); }; q.setTransform(1, 0, 0, 1, 0, 0); fn(q); return out; };
      // the furthest any piece of the first picture is from the nearest piece of the second
      const far = (A, B) => { if (!A.length || !B.length) return 999; let worst = 0; for (const p of A) { let best = 1e9; for (const q of B) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1])); worst = Math.max(worst, best); } return worst; };
      const out = {};
      // Size: circling birds, butterflies, bats
      Creatures.wind({ dir: 0, strength: 1, from: 'own' });
      for (const [name, fx, step] of [['circling', { preset: 'circling', variant: 'vultures', r: 4.5 }, 1.02], ['butterflies', { preset: 'insects', variant: 'butterflies', r: 1.5, density: 2 }, 1.02], ['bats', { preset: 'bats', variant: 'flutter', r: 1.5, density: 1.5 }, 1.02]]) {
        const F = { id: 'wi1-' + name, kind: 'emitter', intensity: 1, density: 1, speed: 1, ...fx };
        const draw = (f, tt) => spy((q) => { Creatures.scene({ dark: 0, cell: 1 }); FX.emitter(q, f, 10, 7, tt); Creatures.scene(null); });
        const a = draw(F, NOW); const same = draw(F, NOW + DT); const b = draw({ ...F, r: F.r * step }, NOW + 2 * DT);
        out[name] = { n: a.length, still: far(a, same), moved: far(same, b) };
      }
      // the wind: a dust devil (three of them, each six seconds old)
      out.devil = [];
      for (const id of ['wi1-d1', 'wi1-d2', 'wi1-d3']) {
        const F = { id, kind: 'emitter', preset: 'devil', variant: 'dust', r: 0.8, intensity: 1, density: 1, speed: 1 };
        Creatures.wind({ dir: 0, strength: 1.2, from: 'own' });
        const per = 26 / (1.2 - 0.2); const sd = FX.seedOf(id); let tt = NOW;
        for (; tt < NOW + per * 3; tt += 0.05) if (Math.abs(Creatures.cycle(tt, per, sd, 0.6).since - 6) < 0.03) break;
        const draw = (t2) => spy((q) => { Creatures.scene({ dark: 0, cell: 1 }); FX.emitter(q, F, 10, 7, t2); Creatures.scene(null); });
        const a = draw(tt); const same = draw(tt + DT);
        Creatures.wind({ dir: 0, strength: 1.23, from: 'own' });
        const b = draw(tt + 2 * DT);
        Creatures.wind({ dir: 0, strength: 2.2, from: 'own' });
        const gale = draw(tt + 3 * DT);
        out.devil.push({ n: a.length, still: far(a, same), moved: far(same, b), gale: gale.length });
      }
      // the wind: tumbleweeds (three layers, each with a weed on its way across)
      out.tumble = [];
      for (const id of ['wi1-t1', 'wi1-t2', 'wi1-t3']) {
        const w = { layers: [{ id, type: 'tumble', amount: 4, size: 1, speed: 1, born: 0 }] }; // (Amount 4: the next one then comes by how long a crossing takes, which follows the wind)
        Creatures.wind({ dir: 0, strength: 1.8, from: 'own' });
        const draw = (t2) => spy((q) => Creatures.tumble(q, w, 20, 15, t2, 1e15, { sq: 1, dark: 0 }));
        let tt = NOW; for (; tt < NOW + 120; tt += 0.25) if (draw(tt).length && draw(tt + 1.5).length) break;
        const a = draw(tt); const same = draw(tt + DT);
        Creatures.wind({ dir: 0, strength: 1.85, from: 'own' });
        const b = draw(tt + 2 * DT);
        out.tumble.push({ n: a.length, still: far(a, same), moved: far(same, b) });
      }
      // the zoom of the map: a flock of birds
      out.birds = [];
      for (const id of ['wi1-b1', 'wi1-b2', 'wi1-b3']) {
        const w = { layers: [{ id, type: 'birds', variant: 'geese', amount: 4, size: 1, speed: 1, dir: 200, born: 0 }] };
        const draw = (t2, sq) => spy((q) => Creatures.sky(q, w, 40, 22, t2, 1e15, { sq, dark: 0 }));
        let tt = NOW; for (; tt < NOW + 120; tt += 0.25) if (draw(tt, 1).length && draw(tt + 2, 1).length) break;
        const a = draw(tt, 1); const same = draw(tt + DT, 1); const b = draw(tt + 2 * DT, 1.02);
        out.birds.push({ n: a.length, still: far(a, same), moved: far(same, b) });
      }
      // the wind: drifting sand, by its picture (how much of it changes from one picture to the next)
      {
        const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
        const F = { id: 'wi1-sand', kind: 'region', preset: 'drift', variant: 'sand', intensity: 1.4, density: 1, speed: 1, strokes: [{ sid: 'a', r: 3, pts: [5, 7, 15, 7] }] };
        const shot = (tt) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 300); g.setTransform(20, 0, 0, 20, 0, 0); FX.region(g, F, tt, 1); return g.getImageData(0, 0, 400, 300).data; };
        const diff = (A, B) => { let d = 0; for (let i = 3; i < A.length; i += 4) d += Math.abs(A[i] - B[i]); return d / (A.length / 4); };
        Creatures.wind({ dir: 0, strength: 1, from: 'own' }); Creatures.scene({ dark: 0, cell: 1 });
        const a = shot(NOW); const same = shot(NOW + DT);
        Creatures.wind({ dir: 0, strength: 1.03, from: 'own' });
        const b = shot(NOW + 2 * DT);
        Creatures.scene(null);
        let ink = 0; for (let i = 3; i < a.length; i += 4) if (a[i] > 12) ink++;
        out.sand = { ink, still: diff(a, same), moved: diff(same, b) };
      }
      // the webs: Speed counts once. Two webs, one at twice the Speed with its clock set to the same moment: the same picture
      {
        const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
        const W = (extra) => ({ id: 'wi1-web', kind: 'region', preset: 'web', intensity: 1.6, density: 1, speed: 1, strokes: [{ sid: 'a', r: 2.5, pts: [6, 7, 14, 7] }], ...extra });
        const shot = (fx, tt) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 300); g.setTransform(20, 0, 0, 20, 0, 0); FX.region(g, fx, tt, 1); return g.getImageData(0, 0, 400, 300).data; };
        const diff = (A, B) => { let d = 0; for (let i = 3; i < A.length; i += 4) d += Math.abs(A[i] - B[i]); return d / (A.length / 4); };
        Creatures.wind({ dir: 0, strength: 1, from: 'own' }); Creatures.scene({ dark: 0, cell: 1 });
        const one = W({}); const p = FXDATA.phaseT(one, NOW);
        const two = W({ speed: 2, panc: { at: Math.round((NOW + 1.7e9) * 1000), p } }); // (Speed moved to 2 at this very moment)
        const tAt = Math.round((NOW + 1.7e9) * 1000) / 1000 - 1.7e9;
        const a = shot(one, tAt); const b = shot(two, tAt); const later = shot(one, tAt + 3);
        Creatures.scene(null);
        let ink = 0; for (let i = 3; i < a.length; i += 4) if (a[i] > 12) ink++;
        out.web = { ink, sameMoment: diff(a, b), threeSecondsOn: diff(a, later) };
      }
      Creatures.wind(null); Creatures._runForget();
      return out;
    })()`);
    t.note(JSON.stringify(res));
    for (const [name, lim] of [['circling', 0.4], ['butterflies', 0.25], ['bats', 0.4]]) {
      const r = res[name];
      t.ok(r.n >= 3 && r.still < lim && r.moved < lim, `${name}: a step of Size (2 %) moves none of them further than ${lim} squares in a thirtieth of a second`, r);
    }
    t.ok(res.devil.every((r) => r.n >= 3 && r.moved < Math.max(0.3, r.still * 3) && r.gale >= 3), 'three dust devils, six seconds old: a little more wind leaves each where it is, and in a gale each still stands (it was gone, or stood there half grown)', res.devil);
    t.ok(res.tumble.every((r) => r.n >= 1 && r.moved < 0.6), 'three tumbleweeds on their way across: a little more wind leaves each on its way', res.tumble);
    t.ok(res.birds.every((r) => r.n >= 3 && r.moved < 1), 'three flocks over the table: the map zoomed by 2 % leaves each where it flies', res.birds);
    t.ok(res.sand.ink > 2000 && res.sand.moved < res.sand.still * 2.5 + 0.5, 'drifting sand: a little more wind changes its picture no more than a moment of drifting does', res.sand);
    t.ok(res.web.ink > 500 && res.web.sameMoment < res.web.threeSecondsOn * 0.25 + 0.05, 'the webs: Speed set to 2 at this moment shows the picture of this moment (Speed counted twice, and they stood somewhere else)', res.web);
  }, { ms: 60000 });

  // WI2: the noise under water, lava and grass, drawn by the graphics card as the app draws it, at the start and after
  // twelve hours on one map: as much detail across as down, at both times
  area.quick('WI2: the noise of water, lava and grass is as fine after twelve hours as at the start (it turned into stripes after one to two); the clocks start anew after twelve hours', async (t) => {
    const res = await t.g(`(() => {
      const N = 192;
      const run = (tt, mode) => {
        const c = document.createElement('canvas'); c.width = c.height = N; const gl = c.getContext('webgl2', { preserveDrawingBuffer: true });
        if (!gl) return null;
        const sh = (ty, src) => { const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, ['#version 300 es', 'void main(){ vec2 v = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(v * 2.0 - 1.0, 0, 1); }'].join(String.fromCharCode(10))));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, ['#version 300 es', 'precision highp float; uniform float t; uniform int mode; out vec4 o;', Living.NOISE, 'void main(){ vec2 q = gl_FragCoord.xy / 48.0; float v = mode == 0 ? fbm(q * 2.2 + vec2(t * 0.33, t * 0.26)) : fbm(vec2(q.x * 5.0, q.y * 2.3 - t * 0.9)); o = vec4(v, v, v, 1); }'].join(String.fromCharCode(10))));
        gl.linkProgram(p); gl.useProgram(p); gl.uniform1f(gl.getUniformLocation(p, 't'), tt); gl.uniform1i(gl.getUniformLocation(p, 'mode'), mode);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const px = new Uint8Array(N * N * 4); gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let sx = 0; let sy = 0; const v = (x, y) => px[(y * N + x) * 4];
        for (let y = 0; y < N - 1; y++) for (let x = 0; x < N - 1; x++) { sx += Math.abs(v(x + 1, y) - v(x, y)); sy += Math.abs(v(x, y + 1) - v(x, y)); }
        const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
        const n = (N - 1) * (N - 1); return [sx / n, sy / n];
      };
      return { water: [run(10, 0), run(Living.CLOCK_MAX, 0)], lava: [run(10, 1), run(Living.CLOCK_MAX, 1)], max: Living.CLOCK_MAX };
    })()`);
    if (!res.water[0]) { t.note('no graphics card here: not checked'); return; }
    t.note(JSON.stringify(res));
    for (const k of ['water', 'lava']) {
      const [a, b] = res[k];
      t.ok(b[0] > a[0] * 0.8 && b[0] < a[0] * 1.25 && b[1] > a[1] * 0.8 && b[1] < a[1] * 1.25, `${k}: as much detail across and down after twelve hours as at the start`, res[k]);
    }
    t.eq(res.max, 43200, 'the clocks of the moving layer start anew after twelve hours');
  });

  // XA8 (Glinn, 26 Nov 2026): the spiders of the Webs effect popped in and out
  area.quick('XA8: an orb web\'s spider hides and walks inside what was painted (its hiding place lay outside for many webs, where the web is cut away), and turns round without a jump', async (t) => {
    const out = await t.g(`(() => {
      const res = { orbs: 0, spiders: 0, outBefore: 0, outNow: 0, worstTurn: 0, far: 0 };
      for (let n = 0; n < 12; n++) {
        const fx = { id: 'xa8-' + n, kind: 'region', preset: 'web', density: 1, strokes: [{ sid: 'a', r: 1.2, pts: [4, 5, 9, 5, 14, 6] }] };
        for (const wb of FX._webShapes(fx)) {
          if (wb.kind !== 'orb') continue; res.orbs++;
          if (!wb.spider) continue; res.spiders++;
          const ex = wb.cx + Math.cos(wb.ang[wb.home]) * wb.len[wb.home]; const ey = wb.cy + Math.sin(wb.ang[wb.home]) * wb.len[wb.home];
          if (Math.hypot(ex - wb.sx, ey - wb.sy) > wb.sr - 0.3) res.outBefore++; // (the end of its spoke: where it hid before)
          let last = null; let bad = false;
          for (let tt = 0; tt < 90; tt += 0.05) {
            const p = FX._orbSpider(wb, tt);
            const d = Math.hypot(p.x - wb.sx, p.y - wb.sy); res.far = Math.max(res.far, d - (wb.sr - 0.3));
            if (d > wb.sr - 0.3 + 1e-6) bad = true;
            if (last != null) { let da = Math.abs(p.a - last) % (2 * Math.PI); if (da > Math.PI) da = 2 * Math.PI - da; res.worstTurn = Math.max(res.worstTurn, da); }
            last = p.a;
          }
          if (bad) res.outNow++;
        }
      }
      return res;
    })()`);
    t.note('webs: ' + JSON.stringify(out));
    t.ok(out.spiders >= 8 && out.outBefore >= 1, 'webs with a spider, and some whose spoke ends outside the painted area (where the spider hid)', out);
    t.eq(out.outNow, 0, 'spiders that are ever nearer than 0.3 to the edge of their dab of the brush, or outside it');
    t.ok(out.worstTurn < 0.5, 'the most a spider turns in a twentieth of a second (half a turn at once was 3.14)', out.worstTurn);
  });

  // XA7 (Glinn, 26 Nov 2026): 79 lights, and their colour should change in one go
  area.quick('XA7: Layers: the open row of a kind starts with "All N": a colour, the reach, the brightness for all of them at once, as one undo step; while a slider moves only those lights are sent', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const ids = []; for (let i = 0; i < 6; i++) ids.push(t.handle('fx.add', { mapId: own, kind: 'light', preset: 'candle', x: (3 + i) * k, y: 4 * k, bright: 5, dim: 10 }).selected);
    const torch = t.handle('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: 11 * k, y: 4 * k, bright: 20, dim: 40 }).selected;
    await t.settle();
    const F = (id) => t.store.map(own).fx.find((x) => x.id === id);
    const cols = () => ids.map((id) => F(id).color);
    const own0 = cols(); const torch0 = { ...F(torch) };
    // the command: the same change to each, one undo step; only the three kinds of change it knows
    const r = await t.cmd('fx.many', { mapId: own, cmd: 'fx.lightSet', ids, patch: { color: '#3366ff' } });
    t.ok(r.ok, 'the command', r);
    t.eq([...new Set(cols())], ['#3366ff'], 'all six have the colour');
    t.eq(F(torch).color, torch0.color, 'the torch was not asked and keeps its own');
    t.handle('history.undo', { mapId: own });
    t.eq(cols(), own0, 'one Undo: all six as they were');
    t.eq((await t.cmd('fx.many', { mapId: own, cmd: 'fx.add', ids, patch: {} })).ok, false, 'a command it does not know is refused (XA7, second half: fx.remove it knows, for several picked on the map)');
    t.eq(t.store.map(own).fx.length, 7, 'and nothing changed');
    // while a slider moves: the small way (WE1), for a look and for a light's reach; not for what needs the whole state
    await t.sleep(400);
    const soft = (cmd, patch) => t.handle('fx.many', { mapId: own, cmd, ids, patch, coalesce: 'xa7', soft: true });
    t.eq([!!soft('fx.lightSet', { bright: 30 }).soft, !!soft('fx.update', { intensity: 0.6 }).soft, !!soft('fx.update', { hidden: true }).soft], [true, true, false], 'reach and brightness of all six go as small messages, hiding them goes whole');
    t.eq([[...new Set(ids.map((id) => F(id).bright))], [...new Set(ids.map((id) => F(id).dim))], [...new Set(ids.map((id) => F(id).intensity))], [...new Set(ids.map((id) => !!F(id).hidden))]], [[30], [60], [0.6], [true]], 'and each has what was set');
    t.handle('fx.many', { mapId: own, cmd: 'fx.update', ids, patch: { hidden: false } });
    await t.settle(); await t.sleep(400);
    // the panel
    await t.g(`Play.ui.lyFold = { 's:Lights': true }; Play.setTool('select'); Play.closePop(); Play.openPop('layers')`);
    await t.until(async () => (await t.count('#pop .layer-kind')) === 1, 3000, 'Layers with the candles as one row');
    t.eq(await t.count('#pop .layer-all'), 0, 'folded: no settings yet');
    await t.clickSel('#pop .layer-kind .layer-main');
    await t.until(async () => (await t.count('#pop .layer-all')) === 1, 3000, 'the row open: what they share');
    t.eq(await t.g(`[document.querySelector('#pop .layer-all-head').textContent, [...document.querySelectorAll('#pop .layer-all .ctl-label')].map((x) => x.textContent)]`), ['All 6', ['All 6', 'Colour', 'Reach', 'Brightness', 'Flicker']], 'All 6: Colour, Reach, Brightness, Flicker');
    await t.g(`document.querySelector('#pop .layer-all').scrollIntoView({ block: 'center' })`);
    await t.clickSel('#pop .layer-all .swatch[data-v="#5cff74"]');
    await t.until(() => [...new Set(cols())].join() === '#5cff74', 3000, 'a click on Hellfire green: all six green');
    t.ok(await t.g(`document.querySelector('#pop .layer-all .swatch[data-v="#5cff74"]').classList.contains('on')`), 'and the swatch is marked');
    await t.g(`(() => { const i = document.querySelector('#pop .layer-all input[aria-label="Reach"]'); i.value = 15; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await t.until(() => ids.every((id) => F(id).bright === 15 && F(id).dim === 30), 3000, 'the Reach slider: all six at 15 ft');
    await t.shot(t.gm(), 'layers-all-of-a-kind');
    t.eq([F(torch).bright, F(torch).color], [torch0.bright, torch0.color], 'the torch is left alone throughout');
    // one of them changed alone: the swatch no longer claims they are the same
    t.handle('fx.lightSet', { mapId: own, id: ids[0], color: '#ff8a2a' }); await t.settle();
    await t.until(() => t.g(`!document.querySelector('#pop .layer-all .swatch.on')`), 3000, 'they differ now: no swatch marked');
    await t.g(`Play.closePop()`);
  });

  // XA7, second half (1 Dec 2026; Glinn: a box picks lights and placed effects, painted areas only by Shift-click)
  area.quick('XA7: Effects → Select: Shift-click picks several lights, Shift and a box picks those in it; the card says how many, the panel changes all of them, a drag moves them together, Delete removes them, each as one undo step', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const X = 14; // (right of the panel)
    const add = (x, y, preset = 'candle', b = 5) => t.handle('fx.add', { mapId: own, kind: 'light', preset, x: (x + X) * k, y: y * k, bright: b, dim: b * 2 }).selected;
    const at = (x, y) => t.scr((x + X) * k, y * k);
    const row = [add(3, 4), add(5, 4), add(7, 4), add(9, 4)];
    const far = [add(4, 9), add(6, 9)]; const torch = add(14, 9, 'torch', 20);
    await t.settle();
    const F = (id) => t.store.map(own).fx.find((x) => x.id === id);
    const r1 = (v) => Math.round(v * 10) / 10;
    await t.g(`Play.closePop(); Play.setTool('fx'); Play.openPop('fx')`);
    await t.sleep(300);
    await t.clickSel('#pop .fx-groups .tile[data-g="lights"]'); await t.sleep(300);
    await t.clickSel('#pop .os-tabs2 .tile[data-v="fxt-select"]'); await t.sleep(300);
    t.ok(await t.g('Play.ui.fxSel'), 'Effects → Lights → Select');
    const picked = () => t.g('[Play.ui.selFx, Play.ui.selFxs.slice().sort()]');
    let a = await at(3, 4); await t.click(a.x, a.y);
    t.eq(await picked(), [row[0], []], 'a click picks one');
    a = await at(5, 4); await t.click(a.x, a.y, 'left', ['shift']);
    t.eq(await picked(), [null, [row[0], row[1]].sort()], 'Shift-click: a second one');
    t.eq(await t.g(`document.querySelector('#token-card.on .card-title').textContent`), '2 lights', 'the card says how many');
    // Shift and a box round the other two of the row (from empty map)
    await t.drag(await at(10, 5.5), await at(6, 3.2), 8, ['shift']); // (from below: the card stands above them)
    t.eq(await picked(), [null, row.slice().sort()], 'Shift and a box: the two in it join');
    t.eq(await t.count('.sv-handle.on'), 4, 'all four marked on the map');
    a = await at(5, 4); await t.click(a.x, a.y, 'left', ['shift']);
    t.eq((await picked())[1].length, 3, 'Shift-click on a picked one lets it go');
    a = await at(5, 4); await t.click(a.x, a.y, 'left', ['shift']);
    t.eq((await picked())[1].length, 4, 'and again: picked again');
    // the panel: what the four share, for all four
    await t.until(() => t.g(`(() => { const e = document.querySelector('#pop .layer-all-head'); return e && e.textContent; })()`), 3000, 'the Effects panel with "All 4"');
    t.eq(await t.g(`document.querySelector('#pop .layer-all-head').textContent`), 'All 4', 'the panel: All 4');
    await t.clickSel('#pop .layer-all .swatch[data-v="#5cff74"]');
    await t.until(() => row.every((id) => F(id).color === '#5cff74'), 3000, 'one colour for the four');
    t.ok(far.every((id) => F(id).color !== '#5cff74') && F(torch).color !== '#5cff74', 'the others keep their own');
    await t.shot(t.gm(), 'xa7-several-picked');
    // a drag on one of them moves all four by the same step, as one undo step
    const before = row.map((id) => [r1(F(id).x / k), r1(F(id).y / k)]);
    await t.drag(await at(5, 4), await at(5, 6), 8);
    const moved = row.map((id) => [r1(F(id).x / k), r1(F(id).y / k)]);
    t.eq(moved, before.map(([x, y]) => [x, r1(y + 2)]), 'all four two squares down');
    // (one undo step: one Undo puts all four back, one Redo moves them again; the map's undo list may be full here)
    t.handle('history.undo', { mapId: own });
    t.eq(row.map((id) => [r1(F(id).x / k), r1(F(id).y / k)]), before, 'one Undo: all four where they were');
    t.handle('history.redo', { mapId: own });
    t.eq(row.map((id) => [r1(F(id).x / k), r1(F(id).y / k)]), moved, 'one Redo: moved again');
    await t.settle();
    t.eq([r1(F(far[0]).y / k), r1(F(torch).y / k)], [9, 9], 'the others stay');
    // Delete: the four go; one Undo brings them back
    await t.key('Delete');
    await t.until(() => row.every((id) => !F(id)), 3000, 'Delete: the four removed');
    t.ok(far.every((id) => F(id)) && F(torch), 'the rest stays');
    t.eq(await picked(), [null, []], 'nothing picked any more');
    t.handle('history.undo', { mapId: own });
    t.ok(row.every((id) => F(id)), 'one Undo: all four back');
    // a click beside lets go of all
    await t.g(`Play.ui.fxSel = true`);
    await t.drag(await at(2, 5), await at(10, 7), 8, ['shift']);
    t.eq((await picked())[1].length, 4, 'picked again with a box');
    a = await at(12, 2); await t.click(a.x, a.y);
    t.eq(await picked(), [null, []], 'a click on empty map lets go of all');
    await t.g(`Play.ui.fxSel = false; Play.closePop(); Play.setTool('select')`);
  });

  // (review 14 Dec 2026, point 14: "flames and effects like that … always go outwards from the table") what rises is seen
  // from the eye over the TV's middle: an effect left of the middle sends it left, one right of it right, one in the
  // middle nowhere much. Measured on what each draws (the mean of its dots against where it stands), on both screens
  // (a placed fire; a painted area; a spell drawn without a graphics card; a hot spring's steam, in calm air)
  const RISE_FAM = `{
    fire: (g, x, y, t, id) => FX.emitter(g, { id, kind: 'emitter', preset: 'campfire', r: 1 }, x, y, t),
    lava: (g, x, y, t, id) => FX.region(g, { id, kind: 'region', preset: 'lava', strokes: [{ sid: 'a', r: 1, pts: [x - 0.5, y, x + 0.5, y], t0: 0 }] }, t, 1),
    spell: (g, x, y, t, id) => { const sp = { id, skin: 'fire', shape: 'sphere', size: 2 * Geom.unit().cell, x, y, t0: 0, mode: 'stay' }; FX.spell(g, sp, Geom.template({ type: 'square', size: 1, angle: 0, ox: 0, oy: 0 }, sp), null, 5e5 + t * 1000, { flat: true, cell: 1, px: 0.02 }); },
    spring: (g, x, y, t, id) => { Creatures.wind(null); FX.region(g, { id, kind: 'region', preset: 'bubbling', variant: 'spring', strokes: [{ sid: 'a', r: 1, pts: [x - 0.5, y, x + 0.5, y], t0: 0 }] }, t, 1); },
  }`;
  const riseDrift = (V) => `(() => {
    const V = ${V}; const E = V.riseEye(); const was = FX.riseEye(); FX.setRise(E.cx, E.cy, E.eye);
    const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d');
    let sx = 0; let sy = 0; let n = 0;
    g.drawImage = function (img, x, y, w, h) { if (arguments.length === 5 && img.width === 64 && img.height === 64) { sx += x + w / 2; sy += y + h / 2; n++; } };
    const F = ${RISE_FAM}; const D = E.eye * 0.3; const out = { eye: E };
    try {
      for (const [k, draw] of Object.entries(F)) {
        // (the mean of its dots seen from the eye, less the mean of the same dots seen from an eye so high nothing moves:
        // where they stand on the ground)
        const mean = (x, y) => { sx = 0; sy = 0; n = 0; for (let i = 0; i < 40; i++) draw(g, x, y, 1000 + i * 0.731, 'p14-' + k); return [sx / n, sy / n]; };
        const at = (x, y) => { FX.setRise(E.cx, E.cy, E.eye); const a = mean(x, y); FX.setRise(E.cx, E.cy, 1e9); const b = mean(x, y); FX.setRise(E.cx, E.cy, E.eye); return [a[0] - b[0], a[1] - b[1]]; };
        out[k] = { L: at(E.cx - D, E.cy), R: at(E.cx + D, E.cy), M: at(E.cx, E.cy), U: at(E.cx, E.cy - D) };
      }
      // a tile of the Effects panel draws without the table's eye: the fire's dots straight up the picture, as before
      FX.setRise(0, 0, 0); sx = 0; sy = 0; n = 0; for (let i = 0; i < 40; i++) F.fire(g, 0, 0, 1000 + i * 0.731, 'p14-tile'); out.tile = [sx / n, sy / n];
    } finally { FX.riseSet(was); }
    return out;
  })()`;
  area.deep('point 14: what rises goes outward from the TV\'s middle (left of it to the left, right of it to the right, in the middle about nowhere); the GM screen and the TV agree', async (t) => {
    await clean(t);
    const tv = await t.t(riseDrift('Table.liveView()')); const gm = await t.g(riseDrift('Play.view()'));
    t.note(JSON.stringify(tv));
    t.ok(Math.abs(tv.eye.cx - gm.eye.cx) < 1e-6 && Math.abs(tv.eye.cy - gm.eye.cy) < 1e-6 && Math.abs(tv.eye.eye - gm.eye.eye) < 1e-6, 'the same eye on both screens (the TV\'s middle, in map inches)', [tv.eye, gm.eye]);
    t.ok(tv.tile[1] < -0.3 && Math.abs(tv.tile[0]) < 0.1, 'without the table\'s eye (a tile): straight up the picture, as before', tv.tile);
    for (const k of Object.keys(tv).filter((x) => x !== 'eye' && x !== 'tile')) {
      const { L, R, M, U } = tv[k];
      t.ok(L[0] < -1e-3 && R[0] > 1e-3 && Math.abs(L[1]) < 0.3 * -L[0] && Math.abs(R[1]) < 0.3 * R[0], `${k}: left of the middle it goes left, right of it right`, [L, M, R]);
      t.ok(U[1] < -1e-3 && Math.abs(U[0]) < 0.3 * -U[1], `${k}: toward the top edge it goes toward that edge`, [U, M]);
      t.ok(Math.hypot(M[0], M[1]) < 0.2 * Math.min(-L[0], R[0]), `${k}: in the middle it goes nowhere much`, [M, L, R]);
      t.ok(gm[k].L[0] < -1e-3 && gm[k].R[0] > 1e-3, `${k}: the GM screen shows the same directions`, [gm[k].L, gm[k].M, gm[k].R]);
    }
  });

  area.quick('4.0: the last effect taken off a map leaves the TV clear', async (t) => {
    const id = await t.newMap('Last effect (test)', { tv: true }); t.handle('fog.enabled', { mapId: id, enabled: false }); await t.settle();
    const r = await t.t('Table.liveView().tableRectInMap()');
    const ink = () => t.t(`(() => { let n = 0; { const e = Table.liveView().cv.atmo.el; if (!e.width) return 0; const k = document.createElement('canvas'); k.width = 64; k.height = 36; const g = k.getContext('2d'); g.drawImage(e, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 4) n++; } return n; })()`);
    t.handle('fx.stroke', { mapId: id, id: 'last1', preset: 'blood', sid: 's1', r: r.h * 0.2, pts: [r.x + r.w * 0.4, r.y + r.h * 0.5, r.x + r.w * 0.6, r.y + r.h * 0.5] });
    await t.until(async () => (await ink()) > 40, 6000, 'the blood on the TV'); await t.sleep(2500); // (at rest: nothing else on the map moves, the TV's loop stops with the last effect)
    t.handle('fx.remove', { mapId: id, id: 'last1' });
    await t.until(async () => (await ink()) === 0, 6000, 'the TV clear again');
  });
  area.quick('A wet floor on a travelling map: its mirror on every copy of the picture, a token cut out where it shows; plain, with Grain and Wobble, and at 50 %', async (t) => {
    const s0 = Object.fromEntries(['basePreset', 'dmDetail', 'tvDetail'].map((k) => [k, t.settings[k]]));
    await t.t('Trees.allowSoft(true)');
    const was = t.state.editMapId; const id = await t.newMap('Wet travel (test)', { tv: true, blank: true }); t.handle('fog.enabled', { mapId: id, enabled: false });
    const png = await t.g('(() => { const c = document.createElement("canvas"); c.width = 700; c.height = 1400; const x = c.getContext("2d"); x.fillStyle = "#6b6f74"; x.fillRect(0, 0, 700, 1400); return c.toDataURL("image/png").split(",")[1]; })()');
    const file = require('path').join(require('os').tmpdir(), `ts-wet-${Date.now()}.png`); require('fs').writeFileSync(file, Buffer.from(png, 'base64'));
    try {
      await t.g("ts.settings({ basePreset: 'Custom', tvDetail: 100 })");
      t.handle('bg.set', { mapId: id, path: file }); await t.until(() => { const m = t.store.map(id); return m.bg && (m.bg.scale != null || m.bg.span); }, 8000, 'the picture placed');
      const b = await t.until(() => t.t('Table.liveView().bgNode && Table.liveView().bgNode.nw ? Table.liveView().bgBox() : null'), 8000, 'the picture on the TV');
      const L = { x: b.x + b.w * 0.5, y: b.y + b.h * 0.2 };
      t.handle('fx.shape', { mapId: id, id: 'wt', preset: 'wet', sid: 's1', shape: 'rect', x: b.x, y: b.y, w: b.w, h: b.h });
      t.handle('live.set', { mapId: id, fx: 'wet', set: { amount: 1, refl: 0.8 } }); t.handle('light.update', { mapId: id, darkness: 0.7 });
      t.handle('fx.add', { mapId: id, kind: 'light', preset: 'light', x: L.x, y: L.y, bright: 15, dim: 30, color: '#31e0ff' });
      const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens', /Goblin/i), role: 'token', x: L.x, y: L.y + b.h * 0.25 }).selected;
      t.handle('travel.set', { mapId: id, on: true, sq: 12, dir: 'e', go: true });
      await t.until(() => t.t('Table.liveView().stats.wetFloor > 0'), 25000, 'the wet floor on the TV');
      await t.until(() => t.t('Table.liveView().trv && Travel.pos(Table.liveView().trv.tr, Date.now())[0] > 1.5'), 15000, 'the ground to slide'); t.handle('travel.set', { mapId: id, go: false });
      await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest'); await t.sleep(500);
      // (how strong the mirror is just under the lamp on each copy that is wholly on the table; and in the token's middle)
      const ink = () => t.t(`(() => { const V = Table.liveView(); const T = V.trv; const c = V.cv.wet; const g = c.ctx; const gv = T.gv; const sum = (x, y, r) => { const k = V.ppi * c.res; const X = (gv.x + x * gv.zoom) * k; const Y = (gv.y + y * gv.zoom) * k; const R = Math.max(1, Math.round(r * gv.zoom * k)); if (X < 3 * R || X > c.el.width - 3 * R) return null; const d = g.getImageData(Math.round(X - R), Math.round(Y - R), 2 * R, 2 * R).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; return Math.round(s / (d.length / 4)); };
        const l = V.map.layers.find((x) => x.id === ${JSON.stringify(tok)}); const o = V.travelOff(l);
        return { n: V.stats.wetCopies, gl: V.stats.wetGL, lamps: T.J.map((j) => sum(${L.x} + j * T.L[0], ${L.y} + 1, 0.5)).filter((x) => x != null), tok: sum(l.x + o[0] + T.s[0], l.y + o[1] + T.s[1], 0.15) }; })()`);
      const fine = (r) => r.n >= 3 && r.lamps.length >= 2 && Math.min(...r.lamps) > 15 && Math.min(...r.lamps) > 0.4 * Math.max(...r.lamps) && r.tok <= 3;
      const see = async (what, gl) => { let r; try { await t.until(async () => { r = await ink(); return fine(r) && r.gl === gl; }, 6000, what); } catch { t.ok(false, what, r); } };
      await see('the plain mirror on every copy, none over the token', false);
      t.handle('live.set', { mapId: id, fx: 'wet', set: { film: 1, glow: 1.5, grain: 0.3, ripple: 0.2 } }); await see('with Grain and a damp film', true);
      t.handle('live.set', { mapId: id, fx: 'wet', set: { mwob: 0.5 } }); await see('with Wobble', true);
      await t.g("ts.settings({ basePreset: 'Custom', tvDetail: 50 })"); await t.until(() => t.t('Table.liveView().detail === 50'), 5000, 'the TV at 50 %'); await t.sleep(900); await see('and at 50 %', true);
    } finally { await t.t('Trees.allowSoft(false)'); await t.g(`ts.settings(${JSON.stringify(s0)})`); t.handle('edit.open', { id: was }); await t.send(); try { require('fs').unlinkSync(file); } catch {} }
  }, { ms: 60000 });
  area.quick('The light wet floor (25 %): drawn in fewer pictures from kept streaks, as strong and in the same place as at 100 %, stopped by a wall; a moved lamp takes its streak along, a moved token its cut', async (t) => {
    const s0 = Object.fromEntries(['basePreset', 'dmDetail', 'tvDetail'].map((k) => [k, t.settings[k]]));
    await t.t('Trees.allowSoft(true)');
    const id = await t.newMap('Light wet floor (test)', { tv: true }); t.handle('fog.enabled', { mapId: id, enabled: false }); await t.settle();
    const m = t.store.map(id); const k = m.grid.size; const r = await t.t('Table.liveView().tableRectInMap()');
    const X = r.x + r.w * 0.3; const X2 = r.x + r.w * 0.7; const Y = r.y + r.h * 0.3;
    const set = async (d) => { await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: ${d} })`); await t.until(() => t.t(`Table.liveView().detail === ${d}`), 5000, `the TV at ${d} %`); await t.sleep(900); };
    const band = (x, y0, y1) => t.t(`(() => { let s = 0; for (let y = ${y0}; y <= ${y1}; y += ${0.1 * k}) for (let x = ${x - 0.3 * k}; x <= ${x + 0.3 * k}; x += ${0.1 * k}) { const p = window.__table.probeMap('wet', x, y); if (p) s += p[3]; } return Math.round(s); })()`);
    try {
      t.handle('fx.shape', { mapId: id, id: 'lw-wet', preset: 'wet', sid: 's1', shape: 'rect', x: r.x, y: r.y, w: r.w, h: r.h });
      t.handle('live.set', { mapId: id, fx: 'wet', set: { amount: 0.9, refl: 0.6, film: 1, glow: 1.5, grain: 0.3, ripple: 0.2 } });
      t.handle('light.update', { mapId: id, darkness: 0.7 }); t.handle('weather.add', { mapId: id, type: 'rain' }); // (the rain keeps the TV drawing)
      t.handle('fx.add', { mapId: id, kind: 'light', preset: 'light', x: X, y: Y, bright: 15, dim: 30, color: '#31e0ff' });
      t.handle('wall.add', { mapId: id, segs: [[r.x, Y + 3 * k, r.x + r.w, Y + 3 * k]] }); t.handle('vision.update', { mapId: id, on: true });
      await t.settle(); await set(100);
      await t.until(async () => (await t.tvDebug()).fx.wetFloor > 0, 25000, 'the wet floor on the TV'); await t.sleep(600);
      const full = { near: await band(X, Y + 0.5 * k, Y + 2.3 * k), past: await band(X, Y + 3.3 * k, Y + 5 * k), kept: await t.t('!!Table.liveView().wetK') };
      await set(25);
      const lite = { near: await band(X, Y + 0.5 * k, Y + 2.3 * k), past: await band(X, Y + 3.3 * k, Y + 5 * k), kept: await t.t('!!Table.liveView().wetK') };
      t.ok(full.near > 300 && Math.abs(lite.near / full.near - 1) < 0.3 && lite.past <= lite.near * 0.03 && !full.kept && lite.kept, 'as strong as at 100 %, and nothing past the wall', { full, lite });
      const n = await t.t(`(async () => { const V = Table.liveView(); const o = V.drawWetFloor; let w = 0; V.drawWetFloor = function (...a) { w++; return o.apply(this, a); }; const f = V.stats.frames; const s = Neon.stats.kept; await new Promise((r) => setTimeout(r, 1500)); delete V.drawWetFloor; return { frames: V.stats.frames - f, wet: w, kept: Neon.stats.kept - s }; })()`);
      t.ok(n.wet > 4 && n.wet <= 31 && n.wet < n.frames * 0.75 && n.kept > 0 && n.kept < n.wet, 'at most 20 pictures a second, its streaks drawn anew more seldom still', n);
      t.handle('fx.update', { mapId: id, id: t.store.map(id).fx.find((f) => f.kind === 'light').id, x: X2 }); await t.settle(); await t.sleep(300);
      const moved = [await band(X, Y + 0.5 * k, Y + 2.3 * k), await band(X2, Y + 0.5 * k, Y + 2.3 * k)];
      t.ok(moved[0] < lite.near * 0.1 && moved[1] > lite.near * 0.5, 'the streak is where the lamp went', moved);
      await t.cmd('layer.add', { mapId: id, path: t.pic('tokens', /Goblin/i), role: 'token', x: X, y: Y + 1.4 * k, size: 1 }); await t.settle(); await t.sleep(500);
      const tok = t.store.map(id).layers.find((l) => l.role === 'token' && Math.abs(l.x - X) < 1e-6);
      t.handle('layer.update', { mapId: id, id: tok.id, x: X2 }); await t.settle(); await t.sleep(300);
      const cut = await band(X2, Y + 1.2 * k, Y + 1.6 * k); t.ok(cut <= 40, 'a token moved onto the streak: cut out under it', cut);
    } finally { await t.t('Trees.allowSoft(false)'); await t.g(`ts.settings(${JSON.stringify(s0)})`); }
  }, { ms: 60000 });


  // (Glinn 25 Dec 2026) up to 100 weather mixes of your own; the 25th was dropped and called saved
  area.quick('Save mix: a 25th mix is kept, up to 100; full, it says so and keeps what is there', async (t) => {
    await clean(t); const FX = require('../../renderer/fx-data');
    const was = t.settings.weatherPresets || []; const w0 = structuredClone(M(t).weather);
    const mix = (i) => ({ name: `Mix ${i}`, layers: [{ type: 'rain', amount: 0.5 }] });
    const names = () => t.settings.weatherPresets.map((o) => o.name);
    const save = async (name) => {
      await t.g(`(() => { Play.closePop(); Play.setTool('fx'); Play.ui.fxMode = 'weather'; Play.openPop('fx'); })()`);
      await t.until(() => t.g(`!!document.querySelector('#pop .fx-savemix')`), 4000, 'Save mix');
      await t.g(`document.querySelector('#pop .fx-savemix').click()`);
      await t.until(() => t.g(`!!document.querySelector('.modal input[aria-label="Name this weather mix"]')`), 3000, 'the name is asked');
      await t.g(`(() => { const i = document.querySelector('.modal input[aria-label="Name this weather mix"]'); i.value = ${JSON.stringify(name)}; i.closest('form').requestSubmit(); })()`);
    };
    try {
      await t.cmd('weather.preset', { name: 'Rain', layers: FX.WEATHER.find((x) => x.id === 'rain').layers });
      await t.g(`window.ts.settings({ weatherPresets: ${JSON.stringify(Array.from({ length: 24 }, (_, i) => mix(i + 1)))} })`); await t.settle();
      await save('Number 25');
      await t.until(() => names().length === 25 && names()[24] === 'Number 25', 3000, 'the 25th is kept');
      await t.g(`window.ts.settings({ weatherPresets: ${JSON.stringify(Array.from({ length: 100 }, (_, i) => mix(i + 1)))} })`); await t.settle();
      await save('One too many');
      await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((x) => /100 mixes are kept/.test(x.textContent))`), 3000, 'full: it says so');
      t.ok(names().length === 100 && !names().includes('One too many') && names()[99] === 'Mix 100', 'nothing dropped, nothing added', names().length);
      await save('Mix 7');
      await t.until(() => names().length === 100 && names()[99] === 'Mix 7', 3000, 'one of the same name is still replaced');
    } finally {
      await t.g(`window.ts.settings({ weatherPresets: ${JSON.stringify(was)} })`);
      await t.cmd('weather.preset', { name: w0.name || 'None', layers: w0.layers || [] });
      await t.g(`Play.closePop(); Play.setTool('select')`);
    }
  });
};
