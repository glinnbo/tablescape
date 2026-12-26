// Living trees (Beta 3.20): trees of crown layers that move in the wind, drawn by the graphics card (trees.js,
// tree-wind.js). On a machine without one (most test machines) this area runs with WebGL in software
// (scripts/run-tests.js) and tells the windows to draw the trees all the same; the still pictures are checked too.
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = (area) => {
  area.title('Living trees');
  const L = require('../../library');
  const still = (name) => L.resolveRef({ rel: `Assets/Living trees/${name}.webp` });
  const mapNow = (t) => t.store.map(t.state.editMapId);
  const trees = (t) => mapNow(t).layers.filter((l) => l.tree);
  const tv = async (t) => (await t.tvDebug()).trees;
  const gm = (t) => t.g('Play.view().stats.trees');
  // as on a PC without a graphics card (true), on any PC: with a real card, refusing software graphics changes nothing
  const noCard = async (t, on) => { await t.g(`Trees.never(${on})`); await t.t(`Trees.never(${on})`); };
  const clear = async (t) => { const ids = trees(t).map((l) => l.id); if (ids.length) t.handle('layer.removeMany', { ids }); t.handle('wind.set', { auto: true, storm: false }); t.handle('weather.preset', { name: 'None', layers: [] }); await t.settle(); };
  const add = (t, name, at, extra = {}) => t.handle('layer.add', { path: still(name), role: 'asset', x: at.x, y: at.y, w: 3 * mapNow(t).grid.size, ...extra }).selected;

  area.before(async (K) => {
    await K.openDemo(); await K.send();
    K.handle('fog.enabled', { enabled: false });
    await K.until(() => K.t('!!document.createElement("canvas").getContext("webgl2")'), 8000, 'WebGL on the TV');
    await K.g('Trees.allowSoft(true)'); await K.t('Trees.allowSoft(true)');
  });

  area.quick('the living effects\' programs are built ahead once: after it a new layer has them at once', async (t) => {
    await t.g('Living.warm()');
    await t.until(() => t.g('Living.stats.warmMs > 0'), 25000, 'the programs built ahead');
    const r = await t.g(`(async () => { const n0 = Living.stats.warmMs; Living.warm(); const L = Living.layer(document.createElement('canvas'), () => {}, () => {}); const t0 = performance.now();
      while (!L.mainProgs() && L.ok && performance.now() - t0 < 5000) await new Promise((k) => setTimeout(k, 20)); const ms = Math.round(performance.now() - t0); const ok = L.ok && !L.mbuild; L.destroy(); return { ok, ms, once: Living.stats.warmMs === n0 }; })()`);
    t.ok(r.ok && r.once && r.ms < 1500, 'a new layer draws at once', r);
  });

  area.quick('the living kinds come with the app: sixteen of them in three groups, each in its sizes, known by name', async (t) => {
    const list = t.lib('assets').filter((x) => x.builtin);
    t.eq(list.length, 47, 'every kind in every size it has (the rust dead tree has no small one)');
    t.ok(list.every((x) => x.rel.startsWith('Assets/Living trees/') && x.tree && fs.existsSync(x.path) && x.thumb), 'each with its still picture', list[0]);
    t.eq([...new Set(list.map((x) => x.tree.v))].length, 16, 'kinds');
    t.eq(await t.g('Trees.groups().map((g) => g.name + " " + g.ids.length).join(", ")'), 'Trees 12, Bushes 1, Mushrooms 3', 'by group');
    t.eq(await t.g('[Trees.squares("fungus_pale", "large"), Trees.squares("fungus_pale", "small"), Trees.squares("oak_dark_green", "medium"), Trees.squares("shrub_feathery", "large")].join()'), '2,1,3,2.5', 'each kind its own squares');
    t.eq(await t.g('Trees.sizesOf("dead_tree_rust").join()'), 'medium,large', 'sizes a kind has');
    // the palm: its widest crown sits near the top, and that crown is its box (and its still picture)
    const palm = await t.g('(() => { const v = Trees.variant("palm"); return { box: Trees.boxOf({ v: "palm", base: 0 }), w4: v.layers[4].w, w0: v.layers[0].w, fp: v.footprintLayer }; })()');
    t.ok(palm.fp === 4 && palm.box.w === palm.w4 && palm.w4 > palm.w0 * 2, 'the palm is as wide as its widest crown', palm);
    t.eq(L.toRef(still('Pine small')).rel, 'Assets/Living trees/Pine small.webp', 'known by its name, wherever the app lies');
    t.ok(!path.relative(L.root, still('Pine small')).startsWith('Assets'), 'not a file of the library folder');
  });

  area.quick('a living tree placed: a tree of its own, above the tokens, turned only as far as its kind allows; a copy and "Another look" are other trees', async (t) => {
    await clear(t);
    const id = add(t, 'Pine large', { x: 4, y: 4 }, { rotation: 180 });
    const l = mapNow(t).layers.find((x) => x.id === id);
    t.ok(l.tree && l.tree.v === 'pine' && l.tree.base === 0 && l.tree.seed >= 1, 'it is a tree', l.tree);
    t.ok(l.over === true && !l.flip && !l.shadow && !l.stretch, 'above the tokens, its own shape and shadows', l);
    t.ok(Math.abs(l.rotation) <= 40, 'a pine turns 40° at most', l.rotation);
    const seed = l.tree.seed;
    const copy = t.handle('layer.duplicate', { id, dx: 3, dy: 0 }).selected;
    const c = mapNow(t).layers.find((x) => x.id === copy);
    t.ok(c.tree.seed !== seed && c.tree.v === 'pine', 'the copy has a seed of its own', [seed, c.tree]);
    const r = t.handle('layer.reroll', { id });
    t.ok(r.ok && mapNow(t).layers.find((x) => x.id === id).tree.seed !== seed, 'Another look: a new seed', r);
    t.handle('history.undo', {});
    t.eq(mapNow(t).layers.find((x) => x.id === id).tree.seed, seed, 'undo brings the old look back');
    t.handle('layer.update', { id, stretch: 2 });
    t.ok(!mapNow(t).layers.find((x) => x.id === id).stretch, 'it cannot be made flat or long');
    const sid = add(t, 'Oak (dark green) small', { x: 8, y: 8 });
    const small = mapNow(t).layers.find((x) => x.id === sid);
    t.eq(small.tree.base, 2, 'a small tree starts at a higher layer');
  });

  area.quick('the TV and your screen draw the trees with the graphics card, level by level, and they move', async (t) => {
    await clear(t);
    const at = { x: 5, y: 5 };
    const a = add(t, 'Oak (dark green) large', at);
    add(t, 'Autumn (orange) medium', { x: 11, y: 5 }, { over: false });
    await t.send();
    await t.until(() => t.t(`window.__table.treeProbe(${JSON.stringify(at)})`), 8000, 'the map on the TV');
    const d = await t.until(async () => { const x = await tv(t); return x && x.drawn === 2 && x.px && x.px[3] > 200 && x; }, 30000, 'both trees drawn on the TV');
    t.eq(d.levels, ['ground', 'over'], 'one on the ground, one above the tokens');
    t.ok(d.px[1] > d.px[0] && d.px[1] > d.px[2], 'green leaves where the oak stands', d.px);
    t.ok(await t.t(`(() => { const c = document.querySelector('.sv-trees-over'); const tok = document.querySelector('.sv-tokens').parentNode; const li = document.querySelector('.sv-light'); const pos = (x, y) => !!(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING); return !!c && pos(tok, c) && pos(c, li) && pos(c, document.querySelector('.sv-fog')); })()`), 'its canvas lies above the tokens, under the light and the fog');
    t.ok(await t.t(`(() => { const g = document.querySelector('.sv-trees-ground'); return !!g && !!(g.compareDocumentPosition(document.querySelector('.sv-gridc')) & Node.DOCUMENT_POSITION_FOLLOWING); })()`), 'the one on the ground lies under the grid');
    const t0 = d.time;
    await t.until(async () => (await tv(t)).time > t0 + 0.3, 15000, 'the wind to go on');
    const g = await t.until(async () => { const x = await gm(t); return x && x.drawn === 2 && x; }, 15000, 'your screen draws them too');
    t.eq(g.n, 2, 'on your screen');
    t.ok(await t.g(`!!document.querySelector('.sv-asset[data-id="${a}"] .sv-treebox') && !document.querySelector('.sv-asset[data-id="${a}"] img')`), 'the tree itself is a box to click (no picture of its own)');
    // hidden from the players: not on the TV, still on yours
    t.handle('layer.update', { id: a, hidden: true });
    await t.until(async () => (await tv(t)).n === 1, 8000, 'the hidden tree off the TV');
    t.eq((await gm(t)).n, 2, 'still on your screen');
    t.handle('layer.update', { id: a, hidden: false });
  }, { ms: 90000 });

  // 24 Dec 2026 (Glinn's comparison films): the light trees and the light living layer (water, glows, grass) at 50 % and 25 %
  area.quick('at 50 % and 25 % the TV draws the light trees and living effects, 20 times a second; at 100 % the full ones again', async (t) => {
    await clear(t);
    const s0 = Object.fromEntries(['basePreset', 'dmDetail', 'tvDetail'].map((k) => [k, t.settings[k]]));
    const at = { x: 5, y: 5 };
    const a = add(t, 'Oak (dark green) large', at); add(t, 'Autumn (orange) medium', { x: 11, y: 5 }, { over: false });
    t.handle('fx.stroke', { id: 'litegrass', preset: 'grass', sid: 'lw1', r: 2, pts: [15, 9, 18, 9] });
    await t.send();
    await t.until(() => t.t(`window.__table.treeProbe(${JSON.stringify(at)})`), 8000, 'the map on the TV');
    const look = () => t.t(`(() => { const v = Table.liveView(); const L = v.tcv.over && v.tcv.over.L; const s = v.stats.trees || {}; return { lite: v.lite, tree: !!(L && L.lite), stills: L && L.lite ? L.lite.stills.size : 0, taken: L && L.lite ? L.lite.taken : 0, drawn: s.drawn, px: s.px, time: s.time, q: v.lcv && v.lcv.res / v.tcv.over.res }; })()`);
    try {
      for (const d of [50, 25]) {
        await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: ${d} })`);
        const x = await t.until(async () => { const y = await look(); return y.lite && y.tree && y.stills === 1 && y.drawn === 2 && y.px && y.px[3] > 200 && y.q && y; }, 12000, `the light trees at ${d} %`).catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await look())}`); });
        t.ok(x.px[1] > x.px[0] && x.px[1] > x.px[2], 'green leaves where the oak stands', x.px);
        t.ok(Math.abs(x.q - 0.5 / 0.8) < 0.02, 'the living layer at half the dots', x.q);
        const n = await t.t(`(async () => { const v = Table.liveView(); const f = v.drawTrees; let k = 0; v.drawTrees = function () { k++; return f.call(this); }; const t0 = performance.now(); await new Promise((r) => setTimeout(r, 1500)); delete v.drawTrees; return (k * 1000) / (performance.now() - t0); })()`);
        t.ok(n < 24, 'at most about 20 a second', n);
        const y = await look(); t.ok(y.time > x.time && y.taken === x.taken, 'the wind goes on, no picture is taken again', [x, y]);
      }
      const k0 = (await look()).taken; t.handle('layer.update', { id: a, hue: 90 });
      await t.until(async () => (await look()).taken === k0 + 1, 5000, 'another colour: its picture taken anew');
      { // (Glinn 26 Dec 2026) an even to and fro in strong wind: it leaned over, stayed there and snapped back
        const e = await t.t(`(() => { const v = Table.liveView().tcv.over.L.tw.variants.values().next().value; const p = []; const tw = { time: 0, wind: { dir: 0, strength: 2.4 }, _lean: { x: 0.85, y: 0 } }; for (let i = 0; i < 1200; i++) { tw.time += 0.05; p.push(TreeLite.sway(tw, v, { seed: 3, size: 1, x: 2, y: 3 }).top.x); } const sp = p.slice(1).map((x, i) => Math.abs(x - p[i])); let still = 0; let long = 0; const mean = sp.reduce((a, b) => a + b) / sp.length; for (const x of sp) { still = x < mean * 0.35 ? still + 1 : 0; long = Math.max(long, still); } return { fast: Math.max(...sp) / mean, long: long / 20, far: Math.max(...p) }; })()`);
        t.ok(e.fast < 2.2 && e.long < 0.7 && e.far < 0.1, 'no holding, no snapping back', e);
      }
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 0 })`); // (sharp where they stand still)
      await t.until(() => t.t(`(() => { const v = Table.liveView(); const c = v.tcv.over; return v.minimal && !!c.L.lite && v.stats.trees.drawn === 2 && c.L.lite.stills.size === 1 && v.resOf(c) === 1; })()`), 8000, 'at 0 % the trees as sharp pictures');
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 100 })`);
      await t.until(async () => { const y = await look(); return !y.lite && !y.tree && y.drawn === 2; }, 10000, 'the full trees again');
    } finally { await t.g(`ts.settings(${JSON.stringify(s0)})`); t.handle('fx.remove', { id: 'litegrass' }); }
  }, { ms: 90000 });

  area.quick('at 50 % the TV\'s effects slide along as pictures while the map is dragged and go on when it rests; the darkness is drawn at every step; not with magical darkness, not at 100 %', async (t) => {
    await clear(t);
    const s0 = Object.fromEntries(['basePreset', 'dmDetail', 'tvDetail'].map((k) => [k, t.settings[k]]));
    const v0 = { ...mapNow(t).view }; const l0 = mapNow(t).light.darkness;
    add(t, 'Oak (dark green) large', { x: 5, y: 5 }); t.handle('light.update', { darkness: 0.4 });
    await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 50 })`); await t.send();
    await t.until(() => t.t('(() => { const v = Table.liveView(); return v.lite && !!v.tcv.over && v.stats.trees.drawn === 1; })()'), 10000, 'the tree on the TV');
    // a drag of 30 steps in the TV's own page (the way every step of the GM's drag arrives), then the hand rests
    const drag = () => t.t(`(async () => {
      const V = Table.liveView(); const P = SceneView.prototype; const v = { ...V.map.view }; const n = { full: 0, light: 0, slid: 0, off: 0 };
      V.drawFrame = function () { n.full++; return P.drawFrame.call(this); }; V.drawLight = function (x) { n.light++; return P.drawLight.call(this, x); };
      const el = V.tcv.over.el;
      for (let i = 1; i <= 30; i++) {
        V.setViewLive({ x: v.x + i * 0.02, y: v.y, zoom: v.zoom });
        if (el.style.transform) { n.slid++; const dx = new DOMMatrix(getComputedStyle(el).transform).e; const want = (V.map.view.x - V.rest.base.x) * V.ppi; if (Math.abs(dx - want) > 0.6) n.off++; }
        await new Promise((r) => setTimeout(r, 16));
      }
      const steps = { ...n }; await new Promise((r) => setTimeout(r, 450));
      const rest = { moved: !!(V.rest && V.rest.moved), tf: el.style.transform }; const a = n.full; await new Promise((r) => setTimeout(r, 300));
      delete V.drawFrame; delete V.drawLight; V.setViewLive(v); return { ...steps, rest, on: n.full - a };
    })()`);
    const settle = async () => { t.handle('view.update', { ...v0 }); await t.until(() => t.t('(() => { const V = Table.liveView(); return !V.live && !V.rest && V.restEls().every((e) => !e.style.transform); })()'), 5000, 'the map at rest, every canvas in its place'); };
    try {
      const x = await drag();
      t.ok(x.slid >= 20 && x.off === 0, 'the trees slide with the map, exactly', x);
      t.ok(x.full <= 8, 'drawn anew only a few times', x); t.ok(x.light >= 30, 'the darkness at every step', x);
      t.ok(!x.rest.moved && !x.rest.tf, 'the hand rests: drawn where the map is now', x);
      await settle();
      t.handle('fx.stroke', { id: 'restdark', preset: 'darkness', sid: 'rd1', r: 1, pts: [12, 9, 13, 9] }); await t.send();
      await t.until(() => t.t("Table.liveView().map.fx.some((f) => f.id === 'restdark')"), 5000, 'the magical darkness on the TV');
      const y = await drag(); t.eq(y.slid, 0, 'with magical darkness nothing slides'); await settle();
      t.handle('fx.remove', { id: 'restdark' });
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 100 })`); await t.until(() => t.t('!Table.liveView().lite'), 8000, '100 %');
      const z = await drag(); t.eq(z.slid, 0, 'nor at 100 %'); await settle();
    } finally { t.handle('fx.remove', { id: 'restdark' }); t.handle('light.update', { darkness: l0 }); t.handle('view.update', { ...v0 }); await t.g(`ts.settings(${JSON.stringify(s0)})`); }
  }, { ms: 60000 });

  area.quick('at 50 % the TV\'s glows are drawn small, conditions step 12 times a second, a crowd 20 times, and Talk darkens the map without a blur; not at 100 %', async (t) => {
    await clear(t);
    const s0 = Object.fromEntries(['basePreset', 'dmDetail', 'tvDetail'].map((k) => [k, t.settings[k]]));
    const was = t.state.editMapId; const tok = mapNow(t).layers.find((l) => l.role === 'token' && !l.hidden);
    const own = await t.newMap('Light versions (test)', { tv: true }); const k = t.store.map(own).grid.size || 1;
    const pic = await t.g(`(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); g.fillStyle = 'rgb(60,56,64)'; g.fillRect(0, 0, 800, 600); g.fillStyle = 'rgb(220,40,230)'; g.fillRect(250, 200, 90, 90); return c.toDataURL('image/png'); })()`);
    const file = path.join(L.root, 'Maps', 'Light versions (test).png'); fs.writeFileSync(file, Buffer.from(pic.split(',')[1], 'base64'));
    const look = () => t.t(`(() => { const V = Table.liveView(); const L = V.lcv && V.lcv.L; const g = L && L.glowPart; const st = document.getElementById('table-stage');
      const a = V.root.getAnimations({ subtree: true }).filter((x) => /^cd-/.test(x.animationName || '') && x.effect.getTiming().iterations === Infinity);
      return { lite: !!V.lite, glow: g ? g.w / L.el.width : 0, n: a.length, run: a.filter((x) => x.playState === 'running').length, at: a.length ? Number(a[0].currentTime) : 0,
        soft: st.classList.contains('soft'), filter: getComputedStyle(st).filter, sheet: getComputedStyle(st, '::after').content === 'none' ? 0 : Number(getComputedStyle(st, '::after').opacity) }; })()`);
    try {
      t.handle('bg.set', { mapId: own, path: file });
      await t.until(() => { const m = t.store.map(own); return m.bg && (m.bg.scale != null || m.bg.span); }, 8000, 'the map picture to be placed');
      const [bx, by, bw, bh] = await t.until(() => t.g('(() => { const b = Play.view().bgBox(); return b && b.w > 0 && [b.x, b.y, b.w, b.h]; })()'), 8000, 'where the picture lies');
      t.handle('fx.shape', { mapId: own, id: 'liteglow', sid: 'lg1', preset: 'gsmoke', shape: 'rect', x: bx, y: by, w: bw, h: bh });
      t.handle('fx.stroke', { mapId: own, id: 'litecrowd', preset: 'crowd', variant: 'walking', sid: 'lc1', r: 1.2 * k, pts: [4 * k, 10 * k, 16 * k, 10 * k] });
      t.handle('layer.add', { mapId: own, path: tok.path, role: 'token', x: 8 * k, y: 8 * k, size: 1 });
      t.handle('layer.update', { mapId: own, id: t.store.map(own).layers.at(-1).id, cond: ['Burning'] });
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 50 })`); await t.send();
      let last; const x = await t.until(async () => { const y = last = await look(); return y.lite && y.glow > 0 && y.n > 0 && !y.run && y; }, 15000, 'the light versions on the TV').catch((e) => { throw new Error(`${e.message}: ${JSON.stringify(last)}`); });
      t.ok(x.glow > 0.3 && x.glow < 0.7, 'the glow drawn small', x);
      const measure = () => t.t(`(async () => { const V = Table.liveView(); const f = Crowd.scene; let k = 0; Crowd.scene = (o) => { k++; return f(o); }; const a = V.root.getAnimations({ subtree: true }).find((q) => /^cd-/.test(q.animationName || '') && q.effect.getTiming().iterations === Infinity);
        const seen = new Set(); const t0 = performance.now(); const c0 = Number(a.currentTime); while (performance.now() - t0 < 1500) { seen.add(a.currentTime); await new Promise(requestAnimationFrame); } const s = (performance.now() - t0) / 1000; Crowd.scene = f; return { crowd: k / s, steps: seen.size / s, gone: a.currentTime == null, pace: (Number(a.currentTime) - c0) / 1000 / s }; })()`);
      let n = await measure(); for (let i = 0; i < 2 && n.gone; i++) n = await measure(); // (the token's picture was just built anew: once more)
      t.ok(n.crowd > 5 && n.crowd < 24, 'the crowd about 20 times a second', n);
      t.ok(n.steps > 4 && n.steps < 15 && n.pace > 0.8 && n.pace < 1.2, 'the condition in steps, as fast as ever', n);
      t.handle('talk.toggle', { path: t.lib('portraits')[0].path });
      const y = await t.until(async () => { const q = await look(); return q.soft && q.sheet > 0.1 && q; }, 5000, 'the map darkened behind Talk');
      t.eq(y.filter, 'none', 'no blur');
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 100 })`);
      const z = await t.until(async () => { const q = await look(); return !q.lite && !q.glow && q.run > 0 && /blur/.test(q.filter) && q; }, 10000, 'everything as ever at 100 %');
      t.eq(z.sheet, 0, 'and no dark sheet');
    } finally { t.handle('talk.off', {}); await t.g(`ts.settings(${JSON.stringify(s0)})`); t.handle('edit.open', { id: was }); await t.send(); await t.settle(); try { fs.unlinkSync(file); } catch { /* */ } }
  }, { ms: 60000 });

  area.quick('on the TV a tree above the tokens opens where a token stands under it', async (t) => {
    await clear(t);
    const tok = mapNow(t).layers.find((l) => l.role === 'token' && !l.hidden);
    const was = { x: tok.x, y: tok.y };
    add(t, 'Dark green clumps large', { x: was.x, y: was.y });
    await t.send();
    const d = await t.until(async () => { const x = await tv(t); return x && x.drawn === 1 && x.mask && x; }, 30000, 'a window in the crown');
    t.ok(/radial-gradient/.test(d.mask), 'round the token', d.mask);
    t.handle('layer.update', { id: tok.id, x: was.x + 12, y: was.y + 9 });
    await t.until(async () => (await tv(t)).mask === '', 8000, 'the crown closes when the token walks off');
    t.handle('layer.update', { id: tok.id, ...was });
  }, { ms: 60000 });

  // Second Builder (second-tree-hue-solid): on your screen the crown is solid now (it used to be at 70 %), and opens
  // round a token as on the TV, right where the token is; also round a token hidden from the table (only you see it)
  area.quick('on your screen too: a tree above the tokens is solid and opens round a token, hidden ones as well', async (t) => {
    await clear(t);
    const tok = mapNow(t).layers.find((l) => l.role === 'token' && !l.hidden);
    const id = add(t, 'Dark green clumps large', { x: tok.x, y: tok.y });
    await t.send();
    t.eq(await t.g(`getComputedStyle(document.querySelector('.sv-trees-over')).opacity`), '1', 'solid on your screen');
    const where = () => t.g(`(() => { const c = Play.view().tcv.over; if (!c || !c.mask) return null;
      const m = /at (-?\\d+)px (-?\\d+)px/.exec(c.mask); const cr = c.el.getBoundingClientRect(); const k = cr.width / c.el.offsetWidth;
      const te = document.querySelector('.sv-token[data-id="${tok.id}"]') || document.querySelector('[data-id="${tok.id}"]'); const tr = te.getBoundingClientRect();
      return { mx: +m[1], my: +m[2], tx: (tr.left + tr.width / 2 - cr.left) / k, ty: (tr.top + tr.height / 2 - cr.top) / k, r: tr.width / k }; })()`);
    const w = await t.until(where, 15000, 'a window in the crown on your screen');
    t.ok(Math.hypot(w.mx - w.tx, w.my - w.ty) < Math.max(4, w.r * 0.15), 'right round the token', w);
    t.handle('layer.update', { id: tok.id, hidden: true });
    await t.sleep(400);
    t.ok(await where(), 'a token hidden from the table opens it on your screen too');
    await t.until(async () => !(await tv(t)).mask, 8000, 'the TV to close its window (the token is hidden from the table)'); // (not after a fixed wait: software graphics draw the TV's trees slowly)
    t.ok(!(await tv(t)).mask, 'but not on the TV');
    t.handle('layer.update', { id: tok.id, hidden: false });
    t.handle('layer.removeMany', { ids: [id] });
  }, { ms: 60000 });

  // Second Builder (second-tree-hue-solid): a tree's own Hue turns its colours as the browser turns every other asset and
  // the placing preview (CSS hue-rotate). The tree engine used to turn them its own way, the other way round
  area.quick('Hue on a living tree: the same colour as the placing preview and any other asset', async (t) => {
    await clear(t);
    const at = { x: 6, y: 6 };
    const id = add(t, 'Oak (dark green) large', at, { over: false });
    await t.send();
    await t.until(() => t.t(`window.__table.treeProbe(${JSON.stringify(at)})`), 8000, 'the map on the TV');
    const px = async (what) => (await t.until(async () => { const x = await tv(t); return x && x.drawn === 1 && x.px && x.px[3] > 200 && x; }, 30000, what)).px;
    const p0 = await px('the oak drawn');
    t.handle('layer.update', { id, hue: -90 });
    await t.sleep(600);
    const p1 = await px('the oak turned');
    const css = (c, d) => { const a = (d * Math.PI) / 180; const C = Math.cos(a); const S = Math.sin(a);
      const M = [[0.213 + C * 0.787 - S * 0.213, 0.715 - C * 0.715 - S * 0.715, 0.072 - C * 0.072 + S * 0.928], [0.213 - C * 0.213 + S * 0.143, 0.715 + C * 0.285 + S * 0.140, 0.072 - C * 0.072 - S * 0.283], [0.213 - C * 0.213 - S * 0.787, 0.715 - C * 0.715 + S * 0.715, 0.072 + C * 0.928 + S * 0.072]];
      return M.map((r) => Math.max(0, Math.min(255, r[0] * c[0] + r[1] * c[1] + r[2] * c[2]))); };
    const want = css(p0, -90);
    // the colour's share of red, green and blue, its brightness left out: the oak sways in the wind, so the two
    // pictures may catch a lighter or darker leaf at the same spot (with a graphics card it sways faster)
    const share = (c) => { const s = c[0] + c[1] + c[2] || 1; return [c[0] / s, c[1] / s, c[2] / s]; };
    const off = Math.max(...share(want).map((v, i) => Math.abs(v - share(p1)[i])));
    t.ok(off < 0.05, 'the turned oak has the colour the browser\'s hue-rotate(-90deg) gives it', { p0, p1, want, off: Math.round(off * 1000) / 1000 });
    t.ok(p1[0] > p1[2], 'leaf green at -90 degrees turns warm (reddish brown), not teal', p1);
    t.handle('layer.removeMany', { ids: [id] });
  }, { ms: 60000 });

  area.quick('the wind follows the weather; a wind of your own and Storm go over it', async (t) => {
    await clear(t);
    add(t, 'Light green medium', { x: 6, y: 6 });
    const wind = async () => (await gm(t)).wind;
    await t.until(async () => { const w = await wind(); return w && w.from === 'calm' && w.strength === 1; }, 10000, 'a breeze without weather');
    const storm = t.g('JSON.parse(JSON.stringify(FXDATA.WEATHER.find((x) => x.id === "storm")))');
    const st = await storm;
    t.handle('weather.preset', { name: st.label, layers: st.layers.map((l) => ({ dir: 100, ...l })) });
    const w = await t.until(async () => { const x = await wind(); return x && x.from === 'weather' && x; }, 8000, 'the thunderstorm in the trees');
    t.ok(w.strength > 2 && w.lean > 0.5 && w.dir === 100, 'hard, leaning, the way the rain goes', w);
    t.handle('weather.preset', { name: 'Snow', layers: [{ type: 'snow', dir: 95 }] });
    const s = await t.until(async () => { const x = await wind(); return x && x.strength < 1.3 && x; }, 8000, 'snow: gentle');
    t.eq(s.lean, 0, 'no lean in gentle wind');
    t.handle('wind.set', { auto: false, dir: 270, strength: 1.7, lean: 0.3 });
    const o = await t.until(async () => { const x = await wind(); return x && x.from === 'own' && x; }, 8000, 'your own wind');
    t.eq([o.dir, o.strength, o.lean], [270, 1.7, 0.3], 'as set, whatever the weather');
    // the Storm button (also on the hotbar): on, and off again
    t.gm().webContents.focus();
    await t.g(`Play.hotRun({ kind: 'do', ref: 'storm' })`);
    const x = await t.until(async () => { const y = await wind(); return y && y.from === 'storm' && y; }, 8000, 'the storm');
    t.ok(x.strength >= 2.4 && x.dir === 270 && mapNow(t).wind.storm, 'a storm from where your wind blows', x);
    t.ok(await t.g(`Play.hotLive({ kind: 'do', ref: 'storm' })`), 'the button is lit');
    await t.g(`Play.hotRun({ kind: 'do', ref: 'storm' })`);
    await t.until(async () => (await wind()).from === 'own', 8000, 'the storm has passed');
    t.eq((await t.g('Play.hotActions().filter((a) => a.ref === "storm").length')), 1, 'Storm is among the hotbar\'s actions');
  }, { ms: 60000 });

  area.quick('Assets → Living: the kinds as tiles by group, Small to Large or mixed, each placed turned at random; Another look; the wind lives here, no longer under Weather or in the library', async (t) => {
    await clear(t);
    t.gm().webContents.focus();
    const gs = mapNow(t).grid.size;
    // (Beta 3.60) Effects → Scene shows the wind in one line with Storm; setting it by hand is in its fold. The box
    // with its heading stays here in Living
    await t.g(`Play.setTool('fx'); Play.ui.fxMode = 'weather'; Play.ui.fxFly = false; Play.ui.wxOpen = null; Play.openPop('fx')`);
    await t.until(() => t.count('#pop .wx-presets'), 4000, 'the Scene group');
    t.eq(await t.count('#pop .wind-box'), 0, 'no Wind box in Scene');
    await t.g(`document.querySelector('#pop [data-v="fxg-wind"]').click()`);
    await t.until(() => t.count('#pop .fx-wind input'), 3000, 'wind strength');
    t.ok(await t.findText('#pop .wind-switch button', 'Storm'), 'Storm on Wind');
    await t.g(`document.querySelector('#pop [data-v="fxg-scene"]').click()`);
    await t.g(`Play.ui.folds = {}`);
    // the library: no Living trees folder (the Cartographer still finds them there)
    await t.g(`Play.Drawer.open({ cat: 'assets' })`);
    await t.until(() => t.findText('#drawer span', 'Nature'), 6000, 'the library\'s Assets');
    t.ok(!(await t.findText('#drawer span', 'Living trees')), 'no Living trees folder in the library');
    await t.key('Escape');
    // the Assets panel: Library | Living
    await t.g(`Play.setTool('asset'); Play.openPop('asset')`);
    await t.until(() => t.count('#pop .as-groups'), 4000, 'the groups at the side (Beta 3.61)');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .as-groups .tile')].map((b) => b.textContent).join('|')`), 'Library|Living', 'Library | Living');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .as-tools .tile')].map((b) => b.textContent).join('|')`), 'Stamp|Scatter', 'Stamp | Scatter beside them');
    await t.g(`document.querySelector('#pop .as-groups [data-v="living"]').click()`);
    await t.until(() => t.count('#pop .living-tiles .tile'), 4000, 'the Living tab');
    t.eq(await t.count('#pop .living-tiles .tile'), 16, 'every kind as a tile');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .living-group')].map((x) => x.textContent).join()`), 'Trees,Bushes,Mushrooms', 'by group');
    const pick = await t.g(`(() => { const b = document.querySelector('#pop .living-pick'); return { h: b.clientHeight, all: b.scrollHeight }; })()`);
    t.ok(pick.h < 240 && pick.all > pick.h + 100, 'two rows show, the rest scrolls', pick);
    t.eq(await t.count('#pop .wind-box'), 0, 'no wind box here any more: the wind is in Effects → Scene (Beta 3.61)');
    t.ok(await t.count('#pop .as-ban .cap b') && (await t.text('#pop .as-ban .cap b')).length > 2, 'the banner names the tree in hand', await t.text('#pop .as-ban .cap'));
    // free spots on the map, well apart, clear of the tokens and the panel (once the panel stands at its place)
    await t.until(() => t.g(`document.getElementById('pop').getAnimations().every((a) => a.playState !== 'running')`), 3000, 'the panel to stand still');
    const spots = await t.g(`(() => {
      const v = Play.view(); const pop = document.getElementById('pop').getBoundingClientRect();
      const toClient = (p) => { const q = v.mapToTable(p.x, p.y); const d = document.createElement('div'); d.style.cssText = 'position:absolute;width:0;height:0;left:' + q.x * v.ppi + 'px;top:' + q.y * v.ppi + 'px'; v.marks.appendChild(d); const r = d.getBoundingClientRect(); d.remove(); return { x: r.x, y: r.y }; };
      const m = Play.state().map; const g = m.grid.size; const toks = m.layers.filter((l) => l.role === 'token');
      const a = v.toMap(pop.right + 60, 140); const b = v.toMap(innerWidth - 60, innerHeight - 220);
      const out = [];
      for (let y = Math.min(a.y, b.y) + g; y < Math.max(a.y, b.y) - g && out.length < 8; y += 5 * g) {
        for (let x = Math.min(a.x, b.x) + g; x < Math.max(a.x, b.x) - g && out.length < 8; x += 5 * g) {
          if (toks.some((k) => Math.hypot(k.x - x, k.y - y) < 2.5 * g)) continue;
          const c = toClient({ x, y }); if (!(c.x > pop.right + 30 && c.x < innerWidth - 30 && c.y > 100 && c.y < innerHeight - 160)) continue;
          // only where a click reaches the map (on a smaller screen the preview, top right, lies over the map's corner)
          const hit = document.elementFromPoint(c.x, c.y); if (!hit || !hit.closest('#viewport')) continue;
          out.push({ x, y, cx: c.x, cy: c.y });
        }
      }
      return out;
    })()`);
    t.ok(spots.length >= 7, 'room on the map', spots.length);
    // a tile may lie below the first two rows: scrolled into view, then clicked
    const tile = async (v) => { await t.g(`document.querySelector('#pop .living-tiles [data-v="${v}"]').scrollIntoView({ block: 'nearest' })`); await t.clickSel(`#pop .living-tiles [data-v="${v}"]`); };
    // Pine, Small: two squares
    await tile('pine');
    await t.clickSel('#pop .living-sizes [data-v="small"]');
    t.ok(await t.findText('#pop .ctl-slider', '2 squares'), 'Small: two squares');
    await t.click(spots[0].cx, spots[0].cy);
    const pine = await t.until(() => trees(t).find((l) => l.tree.v === 'pine'), 5000, 'a pine placed by a click');
    t.ok(Math.abs(pine.w - 2 * gs) < 0.01 && /Pine small/.test(pine.rel) && Math.abs(pine.rotation) <= 40, 'small, turned no more than a pine may', pine);
    // a mushroom: its own squares; the rust dead tree has no small one
    await tile('fungus_pale');
    await t.clickSel('#pop .living-sizes [data-v="large"]');
    t.ok(await t.findText('#pop .ctl-slider', '2 squares'), 'a large mushroom: two squares');
    await tile('dead_tree_rust');
    t.ok(await t.g(`document.querySelector('#pop .living-sizes [data-v="small"]').disabled`), 'no Small for the rust dead tree');
    // Oak, Mixed: each one a size of its own, each turned its own way
    await tile('oak_dark_green');
    await t.clickSel('#pop .living-sizes [data-v="mixed"]');
    for (const p of spots.slice(1, 7)) { await t.click(p.cx, p.cy); await new Promise((r) => setTimeout(r, 120)); }
    const oaks = await t.until(() => { const l = trees(t).filter((x) => x.tree.v === 'oak_dark_green'); return l.length === 6 && l; }, 6000, 'six oaks');
    const ws = [...new Set(oaks.map((l) => Math.round(l.w / gs)))];
    t.ok(ws.length >= 2 && ws.every((w) => [2, 3, 4].includes(w)), 'mixed sizes', ws);
    t.ok(new Set(oaks.map((l) => l.rotation)).size >= 4 && oaks.every((l) => Math.abs(l.rotation) <= 70), 'each turned its own way, within what an oak allows', oaks.map((l) => l.rotation));
    // a placed tree selected: Another look in the panel, no Height, Shadow or Mirror, no Mirror on its card
    const id = oaks[0].id; const seed = oaks[0].tree.seed;
    const r = await t.until(() => t.rect(`.sv-asset[data-id="${id}"] .sv-treebox`), 6000, 'the tree\'s box');
    await t.click(r.cx, r.cy);
    await t.until(() => t.g(`[...document.querySelectorAll('#pop .as-look .btn')].some((b) => b.offsetParent && /Another look/.test(b.textContent))`), 5000, 'Another look in the panel');
    t.ok(/Oak/.test(await t.text('#pop .as-ban .cap b')) && (await t.text('#pop .as-ban .fx-ban-tag')) === 'picked', 'the panel is the picked tree\'s card (Beta 3.61)', await t.text('#pop .as-ban'));
    t.eq(await t.count('#pop .living-tiles, #pop .as-tools'), 0, 'no tiles and no Stamp or Scatter while one is picked');
    t.eq(await t.count('[data-tip="Mirror"]'), 0, 'no Mirror for a tree');
    t.ok(await t.g(`[...document.querySelectorAll('.as-look .ctl-label')].filter((x) => x.offsetParent && /^(Height|Shadow|Mirror)$/.test(x.textContent)).length === 0`), 'no Height, Shadow or Mirror in its look');
    t.ok(await t.g(`['Hue', 'Brightness', 'Contrast', 'Saturation', 'Turn'].every((k) => [...document.querySelectorAll('.as-look .ctl-label')].some((x) => x.offsetParent && x.textContent === k))`), 'Hue, Brightness, Contrast, Saturation and Turn for it');
    t.eq(await t.count('.sv-gizmo.no-sides'), 1, 'its frame: corners and the knob');
    await t.clickText('#pop .as-look .btn', 'Another look');
    await t.until(() => trees(t).find((l) => l.id === id).tree.seed !== seed, 4000, 'another look');
    // a living tree from the hotbar: the Living tab picks it
    const b = t.lib('assets').find((x) => x.builtin && x.name === 'Palm medium');
    await t.g(`Play.hotRun({ kind: 'asset', ref: ${JSON.stringify({ path: b.path, rel: b.rel, name: b.name })}, label: ${JSON.stringify(b.name)} })`);
    await t.until(async () => (await t.g('Play.ui.assetTab + " " + Play.ui.living.v + " " + Play.ui.living.size')) === 'living palm medium', 5000, 'the palm, medium, picked');
    await t.until(async () => (await t.g(`(document.querySelector('#pop .living-tiles .tile.on') || { dataset: {} }).dataset.v`)) === 'palm', 4000, 'the picked tree is let go: the tiles are back, on the palm');
    // the Library tab keeps its own pick
    await t.g(`document.getElementById('pop').scrollTop = 0`);
    await t.g(`document.querySelector('#pop .as-groups [data-v="library"]').click()`);
    await t.until(async () => (await t.count('#pop .as-ban')) && !(await t.count('#pop .living-tiles')), 4000, 'the Library group');
    t.eq(await t.count('#pop .living-tiles, #pop .wind-box'), 0, 'no trees and no wind there');
    await t.g('Play.closePop()'); await t.g(`Play.setTool('select')`);
  }, { ms: 120000 });

  area.quick('without a graphics card the trees are still pictures, like any asset', async (t) => {
    await clear(t);
    const id = add(t, 'Frosted (white) large', { x: 6, y: 6 });
    await t.send();
    await t.until(async () => (await tv(t)).drawn === 1, 30000, 'drawn by the graphics card first');
    await noCard(t, true);
    try {
      await t.until(async () => { const x = await tv(t); return x && !x.live && x.n === 0; }, 8000, 'no live trees on the TV');
      const img = await t.until(() => t.t(`(() => { const i = document.querySelector('.sv-asset[data-id="${id}"] img'); return i && i.naturalWidth ? { src: i.src, w: i.offsetWidth } : null; })()`), 8000, 'its still picture on the TV');
      t.ok(/trees\/frosted_white\/still-large\.webp$/.test(img.src) && img.w > 20, 'the tree\'s own still picture', img);
      t.ok(await t.g(`!!document.querySelector('.sv-asset[data-id="${id}"] img')`), 'and on your screen');
    } finally { await noCard(t, false); }
    await t.until(async () => (await tv(t)).drawn === 1, 30000, 'and live again');
  }, { ms: 90000 });

  area.quick('a campaign keeps a tree by its name: an export takes no file for it, and it is found again', async (t) => {
    await clear(t);
    const id = add(t, 'Frost (blue) medium', { x: 5, y: 9 });
    t.store.flush();
    const Transfer = require('../../transfer');
    const plan = Transfer.plan(t.store.cur.dir, { kind: 'full' });
    t.ok(!plan.lib.some((f) => /Living trees|still-/.test(f.rel)), 'no tree picture in the package', plan.lib.map((f) => f.rel));
    const m = plan.json.map((j) => JSON.parse(j.data)).find((j) => Array.isArray(j.layers) && j.layers.some((l) => l.id === id));
    const l = m.layers.find((x) => x.id === id);
    t.ok(l.rel === 'Assets/Living trees/Frost (blue) medium.webp' && !l.path && l.tree && l.tree.v === 'frost_blue', 'its name and its tree go along', l);
    // read on another PC (another place for the app): found by its name, the tree as it was; a stray "tree" is dropped
    const { hydrateMap } = require('../../campaigns');
    const MapState = require('../../mapstate');
    const back = hydrateMap(MapState.normalize(JSON.parse(JSON.stringify({ ...m, layers: [{ ...l, path: 'C:/elsewhere/still-medium.webp' }, { id: 'x1', role: 'asset', kind: 'image', rel: 'Assets/Nature/Oak tree.png', x: 0, y: 0, w: 1, tree: { v: 'pine', base: 0, seed: 5 } }] }))));
    t.ok(back.layers[0].path === still('Frost (blue) medium') && !back.layers[0].missing && back.layers[0].tree.seed === l.tree.seed, 'found again, the same tree', back.layers[0]);
    t.ok(!back.layers[1].tree, 'an ordinary picture is no living tree');
  });

  // Beta 3.58 (Glinn): grass painted in Effects → Paint grows the living blades of Oldschool maps on a picture map
  area.deep('Beta 3.58: grass painted on a picture map grows living blades (no waves); its card has Thickness; a colour, hidden, no graphics card', async (t) => {
    const was = t.state.editMapId;
    const own = await t.newMap('Grass (test)', { tv: true });
    t.handle('fog.enabled', { mapId: own, enabled: false });
    const M = () => t.store.map(own); const k = M().grid.size;
    t.ok(M().bg && M().bg.kind === 'image' && !M().bg.os, 'a map that is a picture', M().bg);
    t.handle('wind.set', { mapId: own, auto: false, dir: 20, strength: 1.6, lean: 0.4 });
    await t.cmd('fx.shape', { mapId: own, id: 'grass1', sid: 'a', preset: 'grass', shape: 'rect', x: 4 * k, y: 4 * k, w: 6 * k, h: 4 * k, dx: 1, dy: 0 });
    const s = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.blades > 0 && x; }, 30000, 'blades on the GM screen');
    t.ok(s.kinds.grass && !s.kinds.water && s.blades > 24 * 250 && s.blades < 24 * 630, 'grass blades, some hundred a square', s);
    await t.until(async () => (await t.g('Play.view().stats.regions')) === 0, 4000, 'no waves of light under the blades');
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    // (26 Nov 2026: the blades sway, so one dot at one moment can lie between two of them. It was read once, and passed
    // by the moment it happened to be read at; now each spot is read a few times and its strongest reading counts.)
    let inA = null; let inB = null; let out = null; let outMax = 0;
    for (let i = 0; i < 8 && !(inA && inA[3] > 60 && inB && inB[3] > 60); i++) {
      const [a, b2, o] = await spots([[7, 6], [9, 7], [15, 6]]);
      if (a && (!inA || a[3] > inA[3])) inA = a; if (b2 && (!inB || b2[3] > inB[3])) inB = b2; out = o; outMax = Math.max(outMax, o ? o[3] : 0);
    }
    t.ok(inA && inA[3] > 60 && inB && inB[3] > 60 && out && outMax === 0, 'blades where it was painted, nothing beside it', [inA, inB, out, outMax]);
    // Effects → Paint → Grass: the map's grass card (with Thickness) instead of Strength, Amount and Speed
    await t.g(`(() => { Play.setTool('fx'); Play.ui.fxMode = 'paint'; Play.ui.region = 'grass'; Play.ui.fxFly = true; Play.openPop('fx'); })()`); // (Beta 3.60: Elements → Grass, its settings card)
    await t.sleep(400);
    const labels = await t.g(`[...document.querySelectorAll('#pop .ctl-label')].filter((e) => e.offsetParent).map((e) => e.textContent.trim())`);
    for (const l of ['Amount', 'Length', 'Thickness', 'Calm', 'Colour variety', 'Grows on']) t.has(labels, l, 'the grass card');
    t.ok(!labels.includes('Strength') && !labels.includes('Speed'), 'no Strength or Speed for blades', labels);
    await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select')`);
    await t.cmd('live.set', { mapId: own, fx: 'grass', set: { thick: 3 } });
    t.eq(M().live.grass.thick, 3, 'Thickness 300 %');
    // XA10 (26 Nov 2026): Length, Thickness and Colour variety go twice as far
    await t.cmd('live.set', { mapId: own, fx: 'grass', set: { thick: 9, length: 9, vary: 9 } });
    t.eq([M().live.grass.thick, M().live.grass.length, M().live.grass.vary], [6, 5, 2], 'not beyond 600 %, 500 % and 200 %');
    await t.until(async () => { const l = (await t.g('Play.view().stats.living')) || {}; return l.on && l.blades > 0; }, 15000, 'the blades at their largest to be drawn');
    await t.cmd('live.set', { mapId: own, fx: 'grass', set: { thick: 1, length: 1, vary: 0.3 } });
    // a colour of its own: the blades grow again in it
    await t.cmd('fx.update', { mapId: own, id: 'grass1', color: '#d9b45a' });
    const tinted = await t.until(async () => { const [q] = await spots([[7, 6]]); return q && q[3] > 60 && q[0] > q[2] + 30 && q; }, 15000, 'wheat-coloured blades');
    t.ok(tinted[0] > tinted[2] + 30, 'its own colour', tinted);
    // the TV shows them; hidden from the players, it doesn't
    await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.blades > 0; }, 30000, 'blades on the TV');
    await t.cmd('fx.update', { mapId: own, id: 'grass1', hidden: true });
    await t.until(async () => { const d = (await t.tvDebug()).living; return d && !d.on; }, 15000, 'no blades on the TV once hidden');
    await t.until(async () => { const l = await t.g('Play.view().stats.living'); return l && !l.on; }, 15000, 'nor on your screen (Glinn, 16 Dec 2026: hidden is gone on both)');
    await t.cmd('fx.update', { mapId: own, id: 'grass1', hidden: false });
    // without a graphics card: the waves of light as before
    await noCard(t, true); t.handle('wind.set', { mapId: own, auto: false, dir: 25, strength: 1.6, lean: 0.4 }); await t.settle();
    await t.until(async () => (await t.g('Play.view().stats.regions')) === 1, 6000, 'the waves without a graphics card');
    await noCard(t, false);
    t.handle('fx.remove', { mapId: own, id: 'grass1' });
    t.handle('edit.open', { id: was }); await t.send(was);
  }, { ms: 120000 }); // (Beta 3.60: Elements draws its picture tiles when it opens, slow on software graphics)

  // Beta 3.65 (open point C12): the one engine for surfaces
  area.deep('Beta 3.65: Water painted on a picture map is drawn by the engine (no net of light over it), in its own colour, with the map\'s water card; Ember glow, Shimmer, Pulse and Ripple are tiles and areas of the engine; without a graphics card Water is drawn as before', async (t) => {
    const was = t.state.editMapId;
    const own = await t.newMap('Engine (test)', { tv: true });
    t.handle('fog.enabled', { mapId: own, enabled: false });
    const M = () => t.store.map(own); const k = M().grid.size;
    t.ok(M().bg && M().bg.kind === 'image' && !M().bg.os, 'a map that is a picture', M().bg);
    await t.cmd('fx.shape', { mapId: own, id: 'w1', sid: 'a', preset: 'water', shape: 'rect', x: 4 * k, y: 4 * k, w: 6 * k, h: 4 * k });
    const s = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.water && x; }, 30000, 'the engine\'s water on the GM screen');
    t.ok(s.kinds.water && !s.kinds.grass && !s.kinds.lava && !s.kinds.glow, 'water, and nothing else', s);
    await t.until(async () => (await t.g('Play.view().stats.regions')) === 0, 4000, 'no net of light drawn over it');
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const [inA, out] = await spots([[7, 6], [15, 6]]);
    t.ok(inA && inA[3] > 200 && out && out[3] === 0, 'the map drawn again where it was painted, nothing beside it', [inA, out]);
    // a colour of its own
    await t.cmd('fx.update', { mapId: own, id: 'w1', color: '#c0392b' });
    const red = await t.until(async () => { const [q] = await spots([[7, 6]]); return q && q[3] > 200 && q[0] > q[2] + 12 && q; }, 15000, 'red water');
    t.ok(red[0] > red[2] + 12, 'its own colour', red);
    await t.cmd('fx.update', { mapId: own, id: 'w1', color: null });
    // its card: the map's water (as Draw's), not Strength, Amount and Speed of the net of light
    await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'water'; Play.ui.paintShape = 'box'; Play.ui.fxFly = true; Play.openPop('fx'); })()`);
    await t.sleep(500);
    const labels = await t.g(`[...document.querySelectorAll('.fx-fly .ctl-label')].map((e) => e.textContent.trim())`);
    t.eq(labels, ['Transparency', 'Speed'], 'the water card: Transparency and Speed, for all the water of the map');
    await t.cmd('live.set', { mapId: own, fx: 'water', set: { clear: 0.8 } });
    t.eq(M().live.water.clear, 0.8, 'Transparency 80 %');
    // the tiles
    const tiles = await t.g(`[...document.querySelectorAll('#pop .fx-gal .fx-t')].map((b) => b.dataset.v)`);
    t.ok(tiles.length === 56 && tiles.indexOf('r:ember') === tiles.indexOf('r:lava') + 1 && ['r:shimmer', 'r:pulse', 'r:ripple', 'r:gsmoke', 'r:wisps', 'r:firelight', 'r:flicker', 'e:wire', 'r:void'].every((x) => tiles.includes(x)), 'Ember glow beside Lava; Shimmer, Pulse, Ripple in Magic: 56 tiles (Beta 3.66: and Bats, painted; Dec 2026: Crowd and Neon sign; 7 Dec 2026: Wet floor; 8 Dec 2026: Traffic; 9 Dec 2026: Drop; 10 Dec 2026: Rise; 15 Dec 2026: Glow smoke, Wisps, Firelight, Neon flicker, Live wires, Void tendrils)', tiles.length);
    await t.g(`document.querySelector('#pop .fx-gal .fx-t[data-v="r:ember"]').click()`); await t.sleep(400);
    t.eq(await t.g(`[[...document.querySelectorAll('.fx-fly .ctl-label')].map((e) => e.textContent.trim()), !!document.querySelector('#pop .swatches'), document.querySelector('#pop .fx-ban .cap').textContent]`), [['Glow', 'Embers', 'Heat shimmer', 'Speed', 'Picks up', 'Light', 'Reach'], false, 'Ember glowa box · lights up the map picture'], 'Ember glow: its card, no colour of its own, what it does on the banner');
    await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select')`);
    // the areas
    t.handle('fx.shape', { mapId: own, id: 'e1', sid: 'a', preset: 'ember', shape: 'round', x: 12 * k, y: 4 * k, w: 4 * k, h: 4 * k });
    t.handle('fx.shape', { mapId: own, id: 'g1', sid: 'a', preset: 'shimmer', shape: 'rect', x: 4 * k, y: 10 * k, w: 3 * k, h: 3 * k });
    t.handle('fx.shape', { mapId: own, id: 'g2', sid: 'a', preset: 'pulse', shape: 'rect', x: 8 * k, y: 10 * k, w: 3 * k, h: 3 * k });
    t.handle('fx.shape', { mapId: own, id: 'g3', sid: 'a', preset: 'ripple', shape: 'rect', x: 12 * k, y: 10 * k, w: 3 * k, h: 3 * k });
    const all = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.lava && x.kinds.glow && x.kinds.water && x; }, 30000, 'ember glow and the glows on the engine');
    t.ok(all.kinds.lava && all.kinds.glow, 'Ember glow, Shimmer, Pulse and Ripple are the engine\'s', all.kinds);
    t.eq(await t.g('Play.view().stats.regions'), 0, 'none of them is drawn by the effects layer');
    await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.kinds && d.kinds.water && d.kinds.glow; }, 30000, 'the same on the TV');
    // a whirlpool that swirls the water turns the engine's water (the map picture turned under it would be covered)
    t.handle('fx.add', { mapId: own, kind: 'emitter', preset: 'whirl', x: 7 * k, y: 6 * k, r: 1.5 * k, spin: 1, swirl: true, variant: 'whirlpool' });
    const wh = M().fx.find((f) => f.preset === 'whirl'); // (fx.add gives it an id of its own)
    await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.whirls === 1; }, 8000, 'the whirlpool turns the water');
    t.handle('fx.update', { mapId: own, id: wh.id, swirl: false });
    await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.whirls === 0; }, 8000, 'not with Swirl the water off');
    t.handle('fx.remove', { mapId: own, id: wh.id });
    // without a graphics card: Water as before (the net of light), the map's own light effects not at all, their tiles gone
    await noCard(t, true); await t.settle();
    await t.until(async () => (await t.g('Play.view().stats.regions')) === 1, 6000, 'the net of light without a graphics card');
    await t.g(`(() => { Play.setTool('fx'); Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'water'; Play.ui.fxFly = true; Play.openPop('fx'); })()`); await t.sleep(500);
    const plain = await t.g(`[document.querySelectorAll('#pop .fx-gal .fx-t').length, [...document.querySelectorAll('.fx-fly .ctl-label')].map((e) => e.textContent.trim()), document.querySelectorAll('#pop .fx-gal .fx-t.off').length]`);
    t.ok(plain[0] === 56 && plain[2] === 12 && plain[1].includes('Strength') && !plain[1].includes('Transparency'), 'no graphics card: 56 tiles, the twelve of the engine greyed (YF20: were left out; 15 Dec 2026: Live wires are placed now, not of the engine), Water has Strength, Amount and Speed again', plain);
    await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select')`);
    await noCard(t, false);
    for (const id of ['w1', 'e1', 'g1', 'g2', 'g3']) t.handle('fx.remove', { mapId: own, id });
    t.handle('edit.open', { id: was }); await t.send(was);
  }, { ms: 180000 });

  // 7 Dec 2026 (Glinn): Draw's Wet floor on picture maps too, in Effects → Paint beside Water, with Draw's card. A
  // picture has no joints the app knows: the water lies in its low places only (living.js puddles)
  area.deep('Wet floor painted on a picture map: a tile beside Water with Draw\'s card, drawn by the engine in puddles, on the TV; the lights mirror in it and not past it, a token is not covered; Water beside it as it was', async (t) => {
    const was = t.state.editMapId;
    const own = await t.newMap('Wet picture (test)', { tv: true });
    t.handle('fog.enabled', { mapId: own, enabled: false });
    const M = () => t.store.map(own); const k = M().grid.size;
    await t.g('Trees.allowSoft(true)'); await t.t('Trees.allowSoft(true)');
    // Water first, as it was
    await t.cmd('fx.shape', { mapId: own, id: 'w1', sid: 'a', preset: 'water', shape: 'rect', x: 15 * k, y: 3 * k, w: 4 * k, h: 3 * k });
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.water && x; }, 30000, 'the engine\'s water');
    const [wa] = await spots([[17, 4.5]]);
    // the tile and its card in Effects → Paint
    await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'wet'; Play.ui.paintShape = 'box'; Play.ui.fxFly = true; Play.openPop('fx'); })()`);
    await t.sleep(500);
    const tiles = await t.g(`[...document.querySelectorAll('#pop .fx-gal .fx-t')].map((b) => b.dataset.v)`);
    t.ok(tiles.indexOf('r:wet') === tiles.indexOf('r:water') + 1, 'Wet floor beside Water', tiles);
    t.eq(await t.g(`[[...document.querySelectorAll('.fx-fly .wet-presets .wet-preset')].map((b) => b.textContent), [...document.querySelectorAll('.fx-fly input[type="range"]')].filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label')), !!document.querySelector('#pop .swatches')]`), [['Damp', 'Puddles', 'Flooded', 'Mirror', 'Asphalt'], ['Water', 'Reflection', 'Glow', 'Drops'], false], 'its card is Draw\'s: the presets and four main sliders (7 Dec 2026: was Amount and More); no colour of its own');
    if (!(await t.count('.fx-fly .wet-grp[data-g="water"].open'))) { await t.clickSel('.fx-fly .wet-grp[data-g="water"] .wet-chev'); await t.sleep(400); }
    await t.until(() => t.g(`!!document.querySelector('.fx-fly .wet-preset img:not(.blank)')`), 8000, 'the presets\' pictures');
    await t.sleep(400); await t.shot(t.gm(), 'wet-card-paint');
    t.eq(await t.g(`[...document.querySelectorAll('.fx-fly input[type="range"]')].filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label'))`), ['Water', 'Damp film', 'Ripples', 'Ripple speed', 'Reflection', 'Glow', 'Drops'], 'the arrow beside Water opens its details under it');
    t.eq(await t.g(`[[...document.querySelectorAll('.fx-fly .wet-lies-l')].map((e) => e.textContent), [...document.querySelectorAll('.fx-fly .wet-lies .seg-btn')].filter((e) => e.offsetParent).map((b) => b.textContent)]`), [['Layout'], ['Grid', 'Puddles']], 'on a picture map: Layout, Grid or Puddles (7 Dec 2026)');
    await t.clickSel('.fx-fly .wet-preset[data-v="flooded"]'); await t.settle();
    t.eq([M().live.wet.amount, M().live.wet.refl, M().live.wet.clear, M().live.wet.ripple], [0.85, 0.5, 0.35, 0.3], 'a preset sets the map\'s wet floor');
    await t.clickSel('.fx-fly .wet-grp[data-g="water"] .wet-chev');
    await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select')`);
    // painted: the engine draws it, nothing else does
    const made0 = (await t.g('Living.wetStats')).made;
    await t.cmd('fx.shape', { mapId: own, id: 'v1', sid: 'a', preset: 'wet', shape: 'rect', x: 3 * k, y: 3 * k, w: 9 * k, h: 7 * k });
    const s = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.wet && x; }, 30000, 'the wet floor on the GM screen');
    t.ok(s.kinds.wet && s.kinds.water, 'a wet floor and the water', s.kinds);
    t.eq(await t.g('Play.view().stats.regions'), 0, 'not drawn by the effects layer');
    const ws = await t.g('Living.wetStats');
    t.ok(ws.made > made0 && ws.ms < 1500, 'its puddles worked out in the window', ws);
    // (7 Dec 2026, Glinn: "I'd like to make it so these bright and colorful spots are reflected") the map's own lights:
    // a small blurred picture of its bright, colourful spots, made once with the map picture, for the wet floor to mirror
    const gl0 = await t.g('({ made: Living.stats.glows || 0, ms: Living.stats.ms.glow, has: !!(Play.view().lcv && Play.view().lcv.L.glowCv) })');
    t.ok(gl0.made >= 1 && gl0.has && gl0.ms < 400, "the picture of the map's own lights is made with the map picture", gl0);
    const gw = await t.g(`(() => {
      const mk = (bg, spot) => { const c = document.createElement('canvas'); c.width = 400; c.height = 240; const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 400, 240); g.fillStyle = spot; g.fillRect(90, 60, 20, 20); return c; };
      const at = (c, x, y) => { const d = c.getContext('2d').getImageData(Math.round(x * c.width / 400), Math.round(y * c.height / 240), 1, 1).data; return [d[0], d[1], d[2]]; };
      const night = Living.makeGlow(mk('#101418', '#ff2aa0'), 400, 240, 20); const day = Living.makeGlow(mk('#b9b4a8', '#ffffff'), 400, 240, 20); const grey = Living.makeGlow(mk('#101418', '#8a8a8a'), 400, 240, 20);
      return { size: [night.width, night.height], near: at(night, 100, 85), below: at(night, 100, 120), above: at(night, 100, 20), far: at(night, 320, 180), day: at(day, 100, 85), grey: at(grey, 100, 85) }; })()`);
    t.note(`the map's own lights: ${JSON.stringify(gw)}`);
    t.ok(gw.near[0] > 60 && gw.near[0] > 2 * gw.near[1] && gw.near[2] > gw.near[1], 'a pink sign on a dark map glows pink round itself', gw.near);
    t.ok(gw.below[0] > gw.above[0] + 4, "further down the picture than up, as a light's streak runs", [gw.below, gw.above]);
    t.ok(Math.max(...gw.far) <= 2, 'and not far from it', gw.far);
    t.ok(Math.max(...gw.day) <= 3, 'a map by day has no such lights: a white spot on a bright floor glows not at all', gw.day);
    t.ok(Math.max(...gw.grey) < gw.near[0] * 0.5, 'a grey spot counts for much less than a colourful one', gw.grey);
    // (7 Dec 2026, Glinn: "we want to have the water follow the grid") along the grid as the tiles of a drawn floor; Puddles by choice
    t.note(`along the grid: ${JSON.stringify(ws)}`);
    t.ok(ws.grid === true && M().live.wet.lies === 'grid' && ws.line > ws.mid + 20, 'its water lies along the grid: deeper on the lines of the grid than in the middles of the squares', ws);
    t.handle('live.set', { mapId: own, fx: 'wet', set: { lies: 'puddles' } });
    const wp = await t.until(async () => { const x = await t.g('Living.wetStats'); return x.made > ws.made && x; }, 15000, 'the puddles made');
    t.note(`puddles: ${JSON.stringify(wp)}`);
    t.ok(wp.grid === false && Math.abs(wp.line - wp.mid) < 12, 'Puddles: soft puddles that know nothing of the grid', wp);
    t.handle('live.set', { mapId: own, fx: 'wet', set: { lies: 'grid' } });
    await t.until(async () => { const x = await t.g('Living.wetStats'); return x.made > wp.made && x.grid; }, 15000, 'along the grid again');
    await t.sleep(400);
    const grid = []; for (let y = 3.5; y < 9.6; y += 0.5) for (let x = 3.5; x < 11.6; x += 0.5) grid.push([x, y]);
    const px = await spots([...grid, [14, 8]]);
    const wet = px.slice(0, -1).filter((p) => p && p[3] > 128).length / grid.length;
    t.ok(wet > 0.08 && wet < 0.85 && px[px.length - 1][3] === 0, 'puddles in the low places, not all of it; nothing beside it', [wet, px[px.length - 1]]);
    const [wb] = await spots([[17, 4.5]]);
    t.ok(wa && wb && wa[3] > 200 && wb[3] > 200, 'Water beside it is drawn as it was', [wa, wb]);
    // on the TV, the lights mirror in it, not past it, and a token in it is not covered
    await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.kinds && d.kinds.wet; }, 30000, 'the wet floor on the TV');
    t.handle('light.update', { mapId: own, darkness: 0.75 });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 7 * k, y: 5 * k, bright: 10, dim: 20, color: '#31e0ff' });
    await t.settle();
    const mir = await t.until(async () => { const x = (await t.tvDebug()).fx; return x && x.wetFloor > 0 && x; }, 15000, 'the light mirrored in the wet floor');
    await t.sleep(800);
    const band = (x, y0, y1) => t.t(`(() => { let s = 0; for (let y = ${y0 * k}; y <= ${y1 * k}; y += ${0.05 * k}) for (let x = ${(x - 0.4) * k}; x <= ${(x + 0.4) * k}; x += ${0.1 * k}) { const p = window.__table.probeMap('wet', x, y); if (p) s += p[3]; } return Math.round(s); })()`);
    const inWet = await band(7, 5, 9.5); const past = await band(7, 10.6, 13);
    await t.shot(t.tv(), 'wet-picture-map');
    t.ok(mir.wetFloor > 0 && inWet > 50 && past === 0, 'the light mirrors in the wet floor, and not past it', [mir.wetFloor, inWet, past]);
    const at = (x, y) => t.t(`(() => { let s = 0; for (let dy = -0.3; dy <= 0.31; dy += 0.1) for (let dx = -0.3; dx <= 0.31; dx += 0.1) { const p = window.__table.probeMap('wet', ${x} + dx * ${k}, ${y} + dy * ${k}); if (p) s += p[3]; } return Math.round(s); })()`);
    // (where the mirror is strongest under the light: a token is put there)
    let best = [7, 6]; let bv = -1; for (const y of [5.6, 6.2, 6.8, 7.4, 8]) for (const x of [6.4, 7, 7.6]) { const v = await at(x * k, y * k); if (v > bv) { bv = v; best = [x, y]; } }
    await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: best[0] * k, y: best[1] * k, size: 1 });
    await t.settle(); await t.sleep(600);
    const cut = { bare: bv, under: await at(best[0] * k, best[1] * k), n: (await t.tvDebug()).fx.wetCut };
    t.ok(cut.bare > 50 && cut.under <= cut.bare * 0.05 && cut.n >= 1, 'a token standing in it is not covered by the mirror', cut);
    await t.shot(t.tv(), 'wet-picture-token');
    // (7 Dec 2026) Asphalt on a picture map: its own program, the token still not covered, nothing past the floor
    t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.34, refl: 0.4, clear: 0.55, ripple: 0, dark: 0.88, film: 1, glow: 1.5, grain: 0.9, broken: 0, len: 2.2, width: 2.1, drop: 0.3, dropStr: 1 } }); await t.settle(); await t.sleep(1500);
    const asp = { gl: (await t.tvDebug()).fx.wetGL, under: await at(best[0] * k, best[1] * k), near: await at(best[0] * k, (best[1] + 1.2) * k), past: await band(7, 10.6, 13) };
    await t.shot(t.tv(), 'wet-picture-asphalt');
    t.ok(asp.gl === true && asp.under <= cut.bare * 0.05 && asp.past === 0, 'Asphalt on a picture map: its own program; the token not covered; nothing past the floor', asp);
    for (const l of M().layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    for (const f of [...M().fx]) t.handle('fx.remove', { mapId: own, id: f.id });
    t.handle('light.update', { mapId: own, darkness: 0 });
    await t.g('Trees.allowSoft(false)'); await t.t('Trees.allowSoft(false)');
    t.handle('edit.open', { id: was }); await t.send(was);
  }, { ms: 180000 });

  // Glinn, 27 Nov 2026: Pulse and Ripple on a picture map lit nothing: only bright colours counted, white crystals
  // stayed dark (a colour had to be almost pure white). A pale spot clearly brighter than what is around it shines now
  area.deep('Pulse and Ripple on a picture map: white and pale crystals on a stone floor light up; the stone and a floor pale all over do not', async (t) => {
    const was = t.state.editMapId;
    const own = await t.newMap('Crystals (test)');
    t.handle('fog.enabled', { mapId: own, enabled: false });
    const M = () => t.store.map(own);
    // the picture: grey stone (left two thirds), a pale floor (right third); white crystals and pale grey ones on the stone
    const C = [[0.15, 0.25, 'w'], [0.35, 0.55, 'w'], [0.2, 0.8, 'p'], [0.55, 0.3, 'p']];
    const url = await t.g(`((W, H, C) => {
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
      let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      g.fillStyle = 'rgb(92,90,86)'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 4000; i++) { const v = Math.round(70 + rnd() * 45); g.fillStyle = 'rgb(' + v + ',' + (v - 2) + ',' + (v - 5) + ')'; g.fillRect(rnd() * W, rnd() * H, 6 + rnd() * 18, 6 + rnd() * 18); }
      g.fillStyle = 'rgb(200,198,194)'; g.fillRect(W * 0.7, 0, W * 0.3, H);
      for (const [x, y, k] of C) {
        g.fillStyle = k === 'w' ? 'rgb(222,226,232)' : 'rgb(188,190,194)';
        for (let j = 0; j < 5; j++) { const a = j * 1.2566; const cx = x * W + Math.cos(a) * 10; const cy = y * H + Math.sin(a) * 10; g.beginPath(); g.moveTo(cx, cy - 22); g.lineTo(cx + 7, cy); g.lineTo(cx, cy + 9); g.lineTo(cx - 7, cy); g.closePath(); g.fill(); }
      }
      return c.toDataURL('image/png');
    })(1600, 1200, ${JSON.stringify(C)})`);
    const file = path.join(L.root, 'Maps', 'Crystals (test).png');
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    try {
      t.handle('bg.set', { mapId: own, path: file });
      await t.until(() => { const m = M(); return m.bg && (m.bg.scale != null || m.bg.span); }, 8000, 'the map picture to be placed');
      await t.settle();
      const [bx, by, bw, bh] = await t.until(() => t.g('(() => { const b = Play.view().bgBox(); return b && b.w > 0 && [b.x, b.y, b.w, b.h]; })()'), 8000, 'where the picture lies');
      const P = (x, y) => ({ x: bx + bw * x, y: by + bh * y });
      t.handle('fx.shape', { mapId: own, id: 'cp', sid: 'a', preset: 'pulse', shape: 'rect', x: bx, y: by, w: bw * 0.45, h: bh });
      t.handle('fx.shape', { mapId: own, id: 'cr', sid: 'a', preset: 'ripple', shape: 'rect', x: bx + bw * 0.45, y: by, w: bw * 0.55, h: bh });
      await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.glow && x; }, 20000, 'Pulse and Ripple on the engine');
      // the crystals (Pulse: the first three, Ripple: the last), the stone between them, the pale floor and its rim (Ripple)
      const spots = [...C.map(([x, y]) => P(x, y)), P(0.25, 0.45), P(0.4, 0.15), P(0.6, 0.7), P(0.8, 0.3), P(0.9, 0.75), P(0.706, 0.4), P(0.706, 0.6)];
      const best = spots.map(() => 0);
      for (let i = 0; i < 8; i++) { // (over one breath of Pulse and more than one ring of Ripple)
        const px = await t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(spots)}; await new Promise((r) => setTimeout(r, 800)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
        px.forEach((p, j) => { if (p) best[j] = Math.max(best[j], p[0] + p[1] + p[2]); });
      }
      const [w1, w2, p1, p2, s1, s2, s3, f1, f2, e1, e2] = best;
      t.ok(Math.min(w1, w2) > 150 && Math.min(p1, p2) > 90, 'white and pale grey crystals light up (Pulse, Ripple)', best);
      t.ok(Math.max(s1, s2, s3) < 30, 'the stone between them stays as it is', best);
      t.ok(Math.max(f1, f2) < 40, 'a floor pale all over does not light up', best);
      t.ok(Math.max(e1, e2) < 60, 'nor the rim of the pale floor (it is brighter than the stone beside it, on one side only)', best);
    } finally {
      for (const id of ['cp', 'cr']) t.handle('fx.remove', { mapId: own, id });
      t.handle('edit.open', { id: was }); await t.settle();
      try { fs.unlinkSync(file); } catch { /* */ }
    }
  }, { ms: 90000 });

  // 15 Dec 2026 (Glinn: more of the kind of Ember glow): Glow smoke, Wisps, Firelight, Neon flicker, Live wires and Void
  // tendrils, the engine's like Ember glow; Shimmer's Glints and Ripple's Floor light, 0 as before
  area.deep('The new glows: each lights a picture with glowing spots, a fire and a neon bar; on a plain grey one the first four show nothing; their clocks wrap; Glints 0 and Floor light 0 draw as before', async (t) => {
    const was = t.state.editMapId;
    const own = await t.newMap('Glows (test)', { tv: true });
    t.handle('fog.enabled', { mapId: own, enabled: false });
    const M = () => t.store.map(own);
    await t.g('Trees.allowSoft(true)'); await t.t('Trees.allowSoft(true)');
    // the picture: dark stone, three magenta crystals, a fire, a cyan neon bar; and one plain grey all over
    const url = await t.g(`((W, H) => {
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
      let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      g.fillStyle = 'rgb(44,40,48)'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 3000; i++) { const v = Math.round(34 + rnd() * 22); g.fillStyle = 'rgb(' + v + ',' + (v - 3) + ',' + (v + 4) + ')'; g.fillRect(rnd() * W, rnd() * H, 6 + rnd() * 14, 6 + rnd() * 14); }
      const blob = (x, y, r, a, b) => { const q = g.createRadialGradient(x * W, y * H, 0, x * W, y * H, r); q.addColorStop(0, a); q.addColorStop(0.45, b); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x * W - r, y * H - r, 2 * r, 2 * r); };
      for (const [x, y] of [[0.2, 0.3], [0.45, 0.6], [0.25, 0.75]]) blob(x, y, 70, 'rgb(255,190,255)', 'rgb(220,40,230)');
      blob(0.75, 0.3, 60, 'rgb(255,240,190)', 'rgb(255,120,20)');
      g.fillStyle = 'rgb(20,240,255)'; g.fillRect(W * 0.62, H * 0.72, W * 0.26, 14); g.fillStyle = 'rgb(220,255,255)'; g.fillRect(W * 0.62, H * 0.72 + 5, W * 0.26, 4);
      g.fillStyle = 'rgb(255,40,200)'; for (let i = 0; i < 10; i++) g.fillRect(W * (0.55 + 0.035 * i), H * 0.885, W * 0.022, 10); // (15 Dec 2026: a sign of dashes)
      return c.toDataURL('image/png');
    })(1600, 1200)`);
    const grey = await t.g(`(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); g.fillStyle = 'rgb(118,118,116)'; g.fillRect(0, 0, 800, 600); return c.toDataURL('image/png'); })()`);
    const file = path.join(L.root, 'Maps', 'Glows (test).png'); const fileG = path.join(L.root, 'Maps', 'Grey (test).png');
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64')); fs.writeFileSync(fileG, Buffer.from(grey.split(',')[1], 'base64'));
    const place = async (f) => {
      t.handle('bg.set', { mapId: own, path: f });
      await t.until(() => { const m = M(); return m.bg && JSON.stringify(m.bg).includes(path.basename(f)) && (m.bg.scale != null || m.bg.span); }, 8000, 'the map picture to be placed');
      await t.settle();
      return t.until(() => t.g('(() => { const b = Play.view().bgBox(); return b && b.w > 0 && [b.x, b.y, b.w, b.h]; })()'), 8000, 'where the picture lies');
    };
    // the most each spot showed over some frames (r + g + b + a of the engine's layer there)
    const most = async (spots, n = 6, ms = 500) => {
      const best = spots.map(() => 0);
      for (let i = 0; i < n; i++) {
        const px = await t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(spots)}; await new Promise((r) => setTimeout(r, ${ms})); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
        px.forEach((p, j) => { if (p) best[j] = Math.max(best[j], p[0] + p[1] + p[2] + p[3]); });
      }
      return best;
    };
    const NEW = ['gsmoke', 'wisps', 'firelight', 'flicker', 'void']; // (Live wires are placed now, not painted: their own check below)
    try {
      let [bx, by, bw, bh] = await place(file);
      // their cards: few sliders; a colour (Auto first) on four of them
      await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'water'; Play.ui.paintShape = 'box'; Play.ui.fxFly = true; Play.openPop('fx'); })()`); await t.sleep(500);
      const cards = {};
      for (const fx of ['gsmoke', 'wisps', 'firelight', 'flicker', 'void', 'shimmer', 'ripple', 'pulse', 'ember']) {
        await t.g(`document.querySelector('#pop .fx-gal .fx-t[data-v="r:${fx}"]').click()`); await t.sleep(300);
        cards[fx] = await t.g(`[[...document.querySelectorAll('.fx-fly .ctl-label')].map((e) => e.textContent.trim()).join(', '), !!document.querySelector('.fx-fly .live-auto.on'), !!document.querySelector('#pop .fx-ban-tip, #pop .fx-t[data-v="r:${fx}"][data-tip]')]`);
      }
      await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select')`);
      t.eq(cards, {
        gsmoke: ['Strength, Speed, Picks up, Wind, Light, Reach, Colour', true, true], wisps: ['Strength, Amount, Speed, Picks up, Light, Reach, Colour', true, true], firelight: ['Strength, Speed, Picks up, Light, Reach', false, true], flicker: ['Strength, Speed, Picks up, Light, Reach', false, true],
        void: ['Reach, Amount, Eyes, Speed, Picks up, Colour', true, true], shimmer: ['Intensity, Glints, Speed, Picks up, Light, Reach', false, true], ripple: ['Intensity, Floor light, Speed, Picks up, Light, Reach', false, true],
        pulse: ['Intensity, Speed, Picks up, Light, Reach', false, true], ember: ['Glow, Embers, Heat shimmer, Speed, Picks up, Light, Reach', false, true],
      }, 'their cards: the sliders (Glow smoke with Wind; Void tendrils with Amount); Light and Reach on the eight that throw light (not Void tendrils); Colour (Auto) on Glow smoke, Wisps and Void tendrils; Shimmer with Glints, Ripple with Floor light; each tile with its tip');
      const P = (x, y) => ({ x: bx + bw * x, y: by + bh * y });
      const spots = { gsmoke: [P(0.2, 0.3), P(0.45, 0.6), P(0.2, 0.22), P(0.45, 0.52)], wisps: [P(0.2, 0.3), P(0.45, 0.6), P(0.25, 0.75), P(0.3, 0.45)], firelight: [P(0.75, 0.3), P(0.75, 0.38), P(0.68, 0.3)], flicker: [P(0.7, 0.705), P(0.8, 0.755), P(0.75, 0.78), P(0.66, 0.76)] /* (16 Dec 2026: beside the bar, where its halo lies: a tube at full brightness is not brightened, only round it) */, void: [] };
      for (const [cx, cy] of [[0.2, 0.3], [0.45, 0.6], [0.25, 0.75]]) for (let i = 0; i < 16; i++) { const r = 0.015 + 0.012 * (i % 4); const an = i * 2.4; spots.void.push(P(cx + r * Math.cos(an), cy + r * 1.33 * Math.sin(an))); } // (15 Dec 2026: small tufts round what glows)
      const lit = {};
      for (const fx of NEW) {
        t.handle('fx.shape', { mapId: own, id: 'nw', sid: 'a', preset: fx, shape: 'rect', x: bx, y: by, w: bw, h: bh });
        const st = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.glow && x.kinds[fx] && x; }, 20000, `${fx} on the engine`);
        if (fx === 'gsmoke') {
          t.eq(await t.g('Play.view().stats.regions'), 0, 'none of them is drawn by the effects layer');
          await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.kinds && d.kinds.gsmoke; }, 30000, 'the same on the TV');
        }
        lit[fx] = Math.max(...(await most(spots[fx], 6, 500)));
        t.handle('fx.remove', { mapId: own, id: 'nw' }); await t.settle();
        if (!st) break;
      }
      t.ok(NEW.every((fx) => lit[fx] > (fx === 'flicker' ? 8 : 20)), 'each lights the picture with glowing spots (the most at its spots, r + g + b + a)', lit);
      // (15 Dec 2026, Glinn: "on the DM screen most of the effects don't seem to move") on the GM screen at Lighter (about
      // 12 a second) each moves: another frame two seconds later; at Still the same
      {
        const rdG = (sp) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(sp)}; await new Promise((r) => setTimeout(r, 300)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
        const nd = (x, y) => x.filter((p, i) => p && y[i] && Math.max(...p.map((v, j) => Math.abs(v - y[i][j]))) > 2).length;
        const was = await t.g('Play.view().fxMode'); const gmMoves = {};
        await t.g('Living.stats.still = (Living.stats.still || 0) + 3'); // (16 Dec 2026: as after frames not drawn on a map where nothing moved: that count once stopped every clock)
        for (const fx of NEW) {
          t.handle('fx.shape', { mapId: own, id: 'gm', sid: 'a', preset: fx, shape: 'rect', x: bx, y: by, w: bw, h: bh });
          await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds[fx] && x; }, 20000, `${fx} on the engine`);
          await t.g(`Play.view().setFxMode('light')`); await t.sleep(600);
          const sp = fx === 'flicker' ? [...spots.flicker, ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => P(0.561 + 0.035 * i, 0.8875))] : spots[fx]; // (a sign is quiet between its bursts: look at both)
          let moved = 0; for (let k = 0; k < (fx === 'flicker' ? 8 : 2) && !moved; k++) { const a1 = await rdG(sp); await t.sleep(2000); moved = nd(a1, await rdG(sp)); }
          await t.g(`Play.view().setFxMode('still')`); await t.sleep(600);
          const s1 = await rdG(sp); await t.sleep(2000); const stood = nd(s1, await rdG(sp));
          gmMoves[fx] = [moved, stood];
          t.handle('fx.remove', { mapId: own, id: 'gm' }); await t.settle();
        }
        await t.g(`Play.view().setFxMode(${JSON.stringify(was)})`);
        t.ok(NEW.every((fx) => gmMoves[fx][0] > 0 && gmMoves[fx][1] === 0), 'on the GM screen each moves at Lighter and stands at Still ([changed spots, at Still])', gmMoves);
      }
      // (15 Dec 2026, Glinn: "the neon flickers are broken", blocks) a sign of dashes stutters as one piece: at every moment
      // each dash is as far on as the others (against its own brightest)
      {
        const dash = []; for (let i = 0; i < 10; i++) dash.push(P(0.561 + 0.035 * i, 0.8875));
        t.handle('fx.shape', { mapId: own, id: 'nf', sid: 'a', preset: 'flicker', shape: 'rect', x: bx, y: by, w: bw, h: bh });
        await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.flicker && x; }, 20000, 'Neon flicker on the engine');
        await t.sleep(800);
        const reads = []; for (let i = 0; i < 40; i++) reads.push((await t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(dash)}; await new Promise((r) => setTimeout(r, 120)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`)).map((p) => (p ? p[3] : 0)));
        t.handle('fx.remove', { mapId: own, id: 'nf' }); await t.settle();
        // (how far each dash is out: the layer darkens it, its alpha)
        const apart = Math.max(...reads.map((r) => (Math.max(...r) - Math.min(...r)) / 255)); const outs = reads.filter((r) => Math.max(...r) > 60).length;
        t.ok(apart < 0.3, 'Neon flicker: a sign of dashes stutters as one piece (each dash as far out as the others)', { apart: Math.round(apart * 100) / 100, outs });
      }
      const keys = await t.g('JSON.stringify(Living.stats.keys || null)');
      t.ok(/"auto":0\.(8|9)/.test(keys), 'the colour found by itself: the crystals\' magenta (a hue of 0.8 to 1)', keys);
      // the clocks, after a day and a half of play: below the wrap
      const clocks = await t.g(`(() => { const L = Play.view().lcv.L; const was = L.clock && { ...L.clock }; for (const k of ${JSON.stringify(NEW)}) L.clock[k] = Living.CLOCK_MAX - 0.01; return [${JSON.stringify(NEW)}.map((k) => L.clock[k]), Living.CLOCK_MAX]; })()`);
      t.handle('fx.shape', { mapId: own, id: 'nw', sid: 'a', preset: 'void', shape: 'rect', x: bx, y: by, w: bw, h: bh });
      for (const fx of NEW.slice(0, 4)) t.handle('fx.shape', { mapId: own, id: `n-${fx}`, sid: 'a', preset: fx, shape: 'rect', x: bx + bw * 0.1, y: by + bh * 0.1, w: bw * 0.1, h: bh * 0.1 });
      await t.sleep(2500);
      const after = await t.g(`(() => { const L = Play.view().lcv.L; return ${JSON.stringify(NEW)}.map((k) => L.clock[k]); })()`);
      t.ok(after.every((v) => v >= 0 && v < clocks[1]), 'their clocks wrap: each below Living.CLOCK_MAX after it', [clocks[0], after, clocks[1]]);
      for (const fx of NEW.slice(0, 4)) t.handle('fx.remove', { mapId: own, id: `n-${fx}` });
      t.handle('fx.remove', { mapId: own, id: 'nw' }); await t.settle();
      // (16 Dec 2026, Glinn's drawing) Glow smoke with Wind is a plume: at a strong wind its weight lies on the glow's lee
      // side and swaps sides when the wind turns round; without Wind the map's wind does not move it, and it rises
      // steadily: the smoke over the crystals summed over one life stays nearly flat (two waves read as a pulse)
      {
        t.handle('fx.shape', { mapId: own, id: 'gw', sid: 'a', preset: 'gsmoke', shape: 'rect', x: bx, y: by, w: bw, h: bh });
        await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.gsmoke && x; }, 20000, 'Glow smoke on the engine');
        const rdP = async (sp, ms = 300) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(sp)}; await new Promise((r) => setTimeout(r, ${ms})); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
        const alpha = (px) => px.reduce((o, p) => o + (p ? p[3] : 0), 0);
        const side = (sg) => { const o = []; for (const [cx, cy] of [[0.2, 0.3], [0.45, 0.6]]) for (const d of [0.06, 0.09, 0.12]) for (const e of [-0.02, 0, 0.02]) o.push(P(cx + sg * d, cy + e)); return o; };
        const lee = side(1); const up = side(-1);
        const weigh = async (dir) => { await t.cmd('wind.set', { mapId: own, auto: false, dir, strength: 3 }); await t.sleep(6000); let a = 0, b = 0; for (let i = 0; i < 6; i++) { a += alpha(await rdP(lee)); b += alpha(await rdP(up)); await t.sleep(300); } return [a, b]; };
        const w0 = await weigh(0); const w180 = await weigh(180);
        await t.g('Living.stats.freeze = true');
        const sp2 = []; for (let i = 0; i < 24; i++) sp2.push(P(0.1 + 0.8 * ((i * 0.618) % 1), 0.1 + 0.8 * ((i * 0.382) % 1)));
        const df = (x, y) => Math.max(0, ...x.map((p, i) => (p && y[i] ? Math.max(...p.map((v, j) => Math.abs(v - y[i][j]))) : 999)));
        await t.cmd('live.set', { mapId: own, fx: 'gsmoke', set: { wind: 0 } });
        await t.cmd('wind.set', { mapId: own, auto: false, dir: 0, strength: 1 }); await t.sleep(3500); const off0 = await rdP(sp2, 400);
        await t.cmd('wind.set', { mapId: own, dir: 120 }); await t.sleep(3500); const off1 = await rdP(sp2, 400);
        await t.g('Living.stats.freeze = false');
        const ring = []; for (const [cx, cy] of [[0.2, 0.3], [0.45, 0.6], [0.25, 0.75]]) for (let i = 0; i < 40; i++) { const a = i * 2.39996; const r = 0.015 + 0.1 * Math.sqrt((i + 0.5) / 40); ring.push(P(cx + r * Math.cos(a), cy + r * Math.sin(a) * 4 / 3)); }
        const sums = []; for (let i = 0; i < 12; i++) { sums.push(alpha(await rdP(ring, 200))); await t.sleep(560); } // (one life: about 9 s at Speed 1)
        await t.cmd('live.set', { mapId: own, fx: 'gsmoke', set: { wind: 1 } });
        t.handle('fx.remove', { mapId: own, id: 'gw' }); t.handle('wind.set', { mapId: own, auto: true }); await t.settle();
        const mean = sums.reduce((a, b) => a + b, 0) / sums.length; const swing = Math.max(...sums.map((v) => Math.abs(v - mean) / Math.max(1, mean)));
        const r = { east: w0, west: w180, offTurns: df(off0, off1), swing: Math.round(swing * 1000) / 1000, sums };
        t.ok(w0[0] > 1.8 * w0[1] && w180[1] > 1.8 * w180[0], 'Glow smoke with Wind, strong: its weight on the lee side ([lee, upwind]), and on the other side with the wind turned round', r);
        t.ok(r.offTurns <= 1, 'Glow smoke without Wind: the map\'s wind does not move it', r);
        t.ok(swing <= 0.08 && mean > 50, 'Glow smoke without Wind rises steadily: the smoke over the crystals over one life stays within 8 %', r);
      }
      // (15 Dec 2026) the map's real darkness: Firelight's light (the soft light) and the wisps (the canvas over the darkness, 'lgl') stay lit,
      // brighter at their place than far from it; without them that canvas is not shown
      {
        const lglAt = (pts) => t.g(`(() => { const v = Play.view(); const c = v.lgl; if (!c || !c.on || c.el.style.display === 'none') return null; const r = c.el.getBoundingClientRect(); const vp = document.querySelector('#viewport').getBoundingClientRect(); return ${JSON.stringify(pts)}.map((q) => { const s = v.mapToScreen(q.x, q.y); const x = Math.round((s.x + vp.x - r.x) / r.width * c.el.width); const y = Math.round((s.y + vp.y - r.y) / r.height * c.el.height); if (x < 0 || y < 0 || x >= c.el.width || y >= c.el.height) return 0; const d = c.ctx.getImageData(x, y, 1, 1).data; return d[0] + d[1] + d[2]; }); })()`);
        // (15 Dec 2026: Firelight's light is the soft light's flickering layer, laid into the darkness as a placed light: how much of it lies at a place, of 765)
        const softAt = (pts) => t.g(`(() => { const s = Play.view().softL; const ly = s && s.layers && s.layers.find((x) => x.fire); if (!ly) return null; const c = ly.img; const g = c.getContext('2d'); return ${JSON.stringify(pts)}.map((q) => 3 * g.getImageData(Math.round((q.x - ${bx}) / ${bw} * (c.width - 1)), Math.round((q.y - ${by}) / ${bh} * (c.height - 1)), 1, 1).data[3]); })()`);
        await t.cmd('light.update', { mapId: own, darkness: 0.9 });
        const darkLit = {};
        const round = (cx, cy) => { const a = []; for (let i = 0; i < 16; i++) { const r = 0.01 + 0.012 * (i % 4); a.push(P(cx + r * Math.cos(i * 2.4), cy + r * 1.33 * Math.sin(i * 2.4))); } return a; };
        for (const [fx, near, far] of [['firelight', [P(0.75, 0.3)], [P(0.15, 0.9)]], ['wisps', [...round(0.2, 0.3), ...round(0.45, 0.6)], [P(0.9, 0.95), P(0.05, 0.95)]]]) {
          t.handle('fx.shape', { mapId: own, id: 'dk', sid: 'a', preset: fx, shape: 'rect', x: bx, y: by, w: bw, h: bh });
          await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds[fx] && x; }, 20000, `${fx} on the engine`);
          let best = [0, 0];
          for (let i = 0; i < 8; i++) { await t.sleep(400); const v = fx === 'firelight' ? await softAt([...near, ...far]) : await lglAt([...near, ...far]); if (v) best = [Math.max(best[0], ...v.slice(0, near.length)), Math.max(best[1], ...v.slice(near.length))]; }
          const top = await t.g('(() => { const c = Play.view().lgl; if (!c || !c.on) return 0; const d = c.ctx.getImageData(0, 0, c.el.width, c.el.height).data; let m = 0; for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i] + d[i + 1] + d[i + 2]); return m; })()'); // (the brightest of it: a wisp is small and moves)
          t.handle('fx.remove', { mapId: own, id: 'dk' }); await t.settle(); await t.sleep(800);
          darkLit[fx] = { near: fx === 'wisps' ? top : best[0], far: best[1], gone: fx === 'firelight' ? await softAt(near.slice(0, 1)) : await lglAt(near.slice(0, 1)) };
        }
        await t.cmd('light.update', { mapId: own, darkness: 0 });
        t.ok(Object.values(darkLit).every((x) => x.near > x.far + 60 && !x.gone), 'in the dark Firelight and Wisps stay lit where they are, not far off; without them nothing is lit', darkLit);
      }
      // (16 Dec 2026, Glinn: "Everything shows on the DM screen as it should, but it's not on the player screen") on the TV
      // window itself, with his grid (a square a third of a stone) and a party light on the map, at darkness 0.36 and 0.9:
      // each light effect's place is clearly brighter with the effect than without (what the TV shows, read off its window)
      {
        const g0 = { ...M().grid };
        t.handle('grid.update', { mapId: own, size: 0.3535536782781034 });
        const party = await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'party', ...P(0.6, 0.5), bright: 20, dim: 40, color: '#ffcf8a' }); await t.settle();
        const tvLum = async (q, r, wide) => { const w = t.tv(); w.webContents.invalidate(); await t.sleep(80); const img = await w.webContents.capturePage(); const sz = img.getSize(); const bm = img.toBitmap();
          const a = await t.t(`(() => { const v = Table.liveView(); const a = v.mapToScreen(${q.x - r}, ${q.y - r}); const b = v.mapToScreen(${q.x + r}, ${q.y + r}); return [a.x, a.y, b.x, b.y, window.innerWidth]; })()`);
          const k = sz.width / a[4]; let sum = 0, n = 0; const all = [];
          for (let y = Math.max(0, Math.round(a[1] * k)); y < Math.min(sz.height, Math.round(a[3] * k)); y++) for (let x = Math.max(0, Math.round(a[0] * k)); x < Math.min(sz.width, Math.round(a[2] * k)); x++) { const i = (y * sz.width + x) * 4; const v = bm[i] + bm[i + 1] + bm[i + 2]; sum += v; n++; all.push(v); }
          all.sort((p, q) => p - q); return wide ? all[Math.floor(all.length * 0.99)] || 0 : sum / Math.max(1, n); }; // (wisps: small points of light: the brightest of the place, not its mean)
        const R = bw * 0.03; const at = { shimmer: P(0.2, 0.3), pulse: P(0.2, 0.3), ripple: P(0.2, 0.3), ember: P(0.75, 0.3), firelight: P(0.75, 0.3), wisps: P(0.2, 0.3) };
        const tvLit = {};
        for (const d of [0.36, 0.9]) {
          await t.cmd('light.update', { mapId: own, darkness: d }); await t.sleep(2500);
          for (const [fx, q] of Object.entries(at)) {
            let base = 0; for (let i = 0; i < 3; i++) { base = Math.max(base, await tvLum(q, fx === 'wisps' ? R * 3 : R, fx === 'wisps')); await t.sleep(150); }
            t.handle('fx.shape', { mapId: own, id: 'tvd', sid: 'a', preset: fx, shape: 'rect', x: bx, y: by, w: bw, h: bh });
            const kn = ({ shimmer: 'shim', ripple: 'rip', ember: 'lava' })[fx] || fx;
            await t.until(async () => { const x = (await t.tvDebug()).living; return x && x.on && x.kinds && x.kinds[kn]; }, 20000, `${fx} on the TV`); await t.sleep(2000);
            let top = 0; for (let i = 0; i < 6; i++) { top = Math.max(top, await tvLum(q, fx === 'wisps' ? R * 3 : R, fx === 'wisps')); await t.sleep(300); }
            tvLit[`${fx}@${d}`] = [Math.round(base), Math.round(top)];
            t.handle('fx.remove', { mapId: own, id: 'tvd' }); await t.settle(); await t.sleep(600);
          }
        }
        await t.cmd('light.update', { mapId: own, darkness: 0 });
        for (const f of M().fx.filter((x) => x.kind === 'light')) t.handle('fx.remove', { mapId: own, id: f.id });
        t.handle('grid.update', { mapId: own, size: g0.size }); await t.settle();
        // (15 Dec 2026, Glinn: "The glow has weird sqare boarders and edges ... The softer the edges the better"; "Slider
        // for vers soft light radius"; "Two sliders") the glows' soft light: a picture the darkness is lifted by, as by a
        // placed light. Wisps painted in a small box round one crystal, on the TV: at Light 1 it reaches past the box, with
        // no step anywhere (the largest step between two neighbouring dots of it is small); further with more Reach; none
        // at Light 0; and the TV's own picture is brighter a square outside the box with it than without
        {
          await t.cmd('light.update', { mapId: own, darkness: 0.9 });
          t.handle('fx.shape', { mapId: own, id: 'sf', sid: 'a', preset: 'wisps', shape: 'rect', x: bx + bw * 0.14, y: by + bh * 0.22, w: bw * 0.12, h: bh * 0.16 });
          await t.until(async () => { const x = (await t.tvDebug()).living; return x && x.on && x.kinds && x.kinds.wisps; }, 20000, 'Wisps on the TV');
          const out = P(0.26, 0.3); out.x += 1; // (one square right of the box)
          const softAt = async (set) => {
            await t.cmd('live.set', { mapId: own, fx: 'wisps', set }); await t.sleep(1800);
            const r = await t.t(`(() => { const v = Table.liveView(); const s = v.softL; if (!s || !s.layers || !s.layers.length) return { n: 0 }; const c = s.layers[0].img; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const W = c.width; const H = c.height;
              let top = 0, step = 0, lit = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = d[(y * W + x) * 4 + 3]; if (a > top) top = a; if (a > 8) lit++; if (x) step = Math.max(step, Math.abs(a - d[(y * W + x - 1) * 4 + 3])); if (y) step = Math.max(step, Math.abs(a - d[((y - 1) * W + x) * 4 + 3])); }
              const fx = (${out.x} - ${bx}) / ${bw}; const fy = (${out.y} - ${by}) / ${bh}; const o = d[(Math.round(fy * (H - 1)) * W + Math.round(fx * (W - 1))) * 4 + 3];
              return { n: s.layers.length, top, step, lit: Math.round(1000 * lit / (W * H)) / 10, out: o, w: W }; })()`);
            let lum = 0; for (let i = 0; i < 3; i++) { lum = Math.max(lum, await tvLum(out, 0.4)); await t.sleep(150); }
            return { ...r, lum: Math.round(lum) };
          };
          const off = await softAt({ light: 0, reach: 0.3 }); const on = await softAt({ light: 1, reach: 0.3 }); const far = await softAt({ light: 1, reach: 0.8 });
          await t.cmd('live.set', { mapId: own, fx: 'wisps', set: { light: null, reach: null } });
          t.handle('fx.remove', { mapId: own, id: 'sf' }); await t.settle(); await t.sleep(900);
          const gone = await t.t('!Table.liveView().softL');
          const r = { off, on, far, gone };
          t.ok(off.n === 0 && on.n === 1 && on.top > 180 && on.out > 30, 'the glows\' soft light: none at Light 0; at Light 1 a picture that lifts the darkness, reaching past the painted box', r);
          t.ok(on.step <= 24 && far.step <= 24, 'the soft light has no edge: no step between two neighbouring dots of it', r);
          t.ok(far.lit > on.lit * 1.5 && far.out >= on.out, 'more Reach: it lights more of the map', r);
          t.ok(on.lum > off.lum * 1.5 + 10, 'on the TV itself, a square outside the painted box: brighter with the light than without (mean r+g+b)', r);
          t.ok(gone, 'with the effect gone its light is gone', r);
          // (15 Dec 2026, Glinn: "Remove that as a draw effect and make a placeable effect from it") Live wires, placed:
          // a painted one of before is dropped by the map's clean-up; the placed one discharges now and then, and then
          // lights the dark map (a light of its own, only while it does)
          const w = await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'wire', ...P(0.6, 0.5), r: 1 }); await t.settle();
          const lv = () => t.t(`(() => { const v = Table.liveView(); const f = v.map.fx.find((x) => x.preset === 'wire'); return f ? [FX.wireLevel(f, Date.now() / 1000 - 1.7e9), FX.wireEmbers(f, Date.now() / 1000 - 1.7e9), v.stats.lights] : null; })()`);
          let hi = null, lo = null;
          for (let i = 0; i < 120 && !(hi && lo); i++) { const x = await lv(); if (x && x[0] > 0.5 && x[2] >= 1) hi = x; if (x && x[0] === 0 && x[1] === 0 && x[2] === 0) lo = x; await t.sleep(80); }
          for (const f of M().fx.filter((x) => x.preset === 'wire')) t.handle('fx.remove', { mapId: own, id: f.id }); await t.settle();
          t.ok(!!w && hi && lo, 'Live wires, placed: it discharges now and then, a light on the dark map while it does and none in between ([level, embers, lights])', { hi, lo });
          const old = require(path.join(__dirname, '..', '..', 'mapstate.js')).normalize({ id: 'o', name: 'old', fx: [{ id: 'a', kind: 'region', preset: 'zap', shapes: [] }, { id: 'b', kind: 'region', preset: 'wisps', shapes: [] }, { id: 'c', kind: 'emitter', preset: 'wire', x: 1, y: 1, r: 1 }], live: { zap: { often: 1 }, wisps: { radius: 0.5, light: 0.8 } } });
          t.eq([old.fx.map((f) => f.preset), 'zap' in old.live, 'radius' in old.live.wisps, old.live.wisps.light, old.live.wisps.reach], [['wisps', 'wire'], false, false, 0.8, 0.3], 'a map of before: its painted Live wires are dropped, the placed one stays; the old Reach of Wisps is dropped, Light kept, Reach at its default');
          await t.cmd('light.update', { mapId: own, darkness: 0 });
        }
        t.note(`party light ${JSON.stringify(party && (party.id || party.selected || 'placed'))}`);
        t.ok(Object.entries(tvLit).every(([k, [a, b]]) => (k.startsWith('wisps') ? b > a + 40 : b > a * 1.25 + 12)), 'on the TV, his grid and a party light, at darkness 0.36 and 0.9: each light effect\'s place is brighter with it than without ([without, with], mean r+g+b)', tvLit);
      }
      // Glints 0 and Floor light 0: Shimmer and Ripple as before. Every clock stands; the same frame with the slider at 0,
      // its default, and at 0 again
      const still = async (fx, f, sp) => {
        t.handle('fx.shape', { mapId: own, id: 'gx', sid: 'a', preset: fx, shape: 'rect', x: bx, y: by, w: bw, h: bh });
        await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.glow && x; }, 20000, `${fx} on the engine`);
        await t.g('Living.stats.freeze = true');
        const read = async (v) => { await t.cmd('live.set', { mapId: own, fx, set: { [f]: v } }); await t.sleep(700); return t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(sp)}; await new Promise((r) => setTimeout(r, 400)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`); };
        const a = await read(0); const b = await read(fx === 'shimmer' ? 1 : 1); const c = await read(0);
        await t.g('Living.stats.freeze = false');
        t.handle('fx.remove', { mapId: own, id: 'gx' }); t.handle('live.set', { mapId: own, fx, set: { [f]: fx === 'shimmer' ? 0.6 : 0.5 } }); await t.settle();
        const diff = (x, y) => Math.max(0, ...x.map((p, i) => (p && y[i] ? Math.max(...p.map((v, j) => Math.abs(v - y[i][j]))) : 999)));
        return { same: diff(a, c), moved: diff(a, b) };
      }
      const sp = []; for (let i = 0; i < 24; i++) sp.push(P(0.12 + 0.75 * ((i * 0.618) % 1), 0.15 + 0.7 * ((i * 0.382) % 1))); sp.push(P(0.2, 0.3), P(0.45, 0.6), P(0.25, 0.75), P(0.2, 0.36), P(0.45, 0.67));
      const gl = await still('shimmer', 'glint', sp); const fl = await still('ripple', 'floor', sp);
      t.ok(gl.same <= 1 && gl.moved > 3, 'Shimmer: Glints at 0 draws the same frame each time, Glints on changes it', gl);
      t.ok(fl.same <= 1 && fl.moved > 3, 'Ripple: Floor light at 0 draws the same frame each time, Floor light on changes it', fl);
      // on a plain grey picture: nothing (Void tendrils are meant to show anywhere)
      [bx, by, bw, bh] = await place(fileG);
      const Q = (x, y) => ({ x: bx + bw * x, y: by + bh * y });
      const gs = []; for (let i = 0; i < 9; i++) gs.push(Q(0.2 + 0.3 * (i % 3), 0.2 + 0.3 * Math.floor(i / 3)));
      const flat = {};
      for (const fx of NEW.slice(0, 4)) {
        t.handle('fx.shape', { mapId: own, id: 'nw', sid: 'a', preset: fx, shape: 'rect', x: bx, y: by, w: bw, h: bh });
        await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds[fx] && x; }, 20000, `${fx} on the grey`);
        flat[fx] = Math.max(...(await most(gs, 4, 400)));
        t.handle('fx.remove', { mapId: own, id: 'nw' }); await t.settle();
      }
      t.ok(Object.values(flat).every((v) => v < 6), 'on a plain grey picture Glow smoke, Wisps, Firelight and Neon flicker show nothing', flat);
    } finally {
      await t.g('Living.stats.freeze = false');
      for (const f of [...M().fx]) t.handle('fx.remove', { mapId: own, id: f.id });
      await t.g('Trees.allowSoft(false)'); await t.t('Trees.allowSoft(false)');
      t.handle('edit.open', { id: was }); await t.send(was);
      for (const f of [file, fileG]) try { fs.unlinkSync(f); } catch { /* */ }
    }
  }, { ms: 240000 });

  // XA9 (Glinn, 26 Nov 2026): the leaves flickered while the wind turned
  area.quick('XA9: the wind turns by a degree after the map was open for an hour: the leaves stay where they are (their noise was thrown whole cells away with every degree)', async (t) => {
    await clear(t);
    add(t, 'Oak (dark green) large', { x: 6, y: 5 });
    await t.until(async () => { const x = await gm(t); return x && x.drawn === 1 && x; }, 30000, 'the tree on your screen');
    const out = await t.g(`(() => {
      const v = Play.view(); const c = v.tcv.over || v.tcv.front || v.tcv.ground; const L = c.L; const tw = L.tw; const gl = L.gl;
      let args = null; const real = L.frame.bind(L);
      L.frame = (trees, o) => { args = [trees, o]; return real(trees, o); };
      try { v.drawTrees(); } finally { delete L.frame; }
      if (!args) return { error: 'no frame' };
      const W = c.el.width; const H = c.el.height;
      const shot = (dir) => { real(args[0], { ...args[1], dt: 0, wind: { ...args[1].wind, dir } }); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
      const diff = (A, B) => { let lit = 0; let n = 0; for (let i = 0; i < A.length; i += 4) { if (A[i + 3] > 20) { lit++; if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 24) n++; } } return [lit, n]; };
      const d0 = args[1].wind.dir; const a = (d0 * Math.PI) / 180;
      const was = [tw.rustleT, { ...tw.rustleOff }];
      tw.rustleT = 3600; tw.rustleOff = { x: Math.cos(a) * 3600, y: Math.sin(a) * 3600 }; // (as after an hour of this wind)
      const A = shot(d0); const same = diff(A, shot(d0)); const turned = diff(A, shot(d0 + 1));
      const on = shot(d0); tw.rustleOff.x += Math.cos(a) * 0.5; tw.rustleOff.y += Math.sin(a) * 0.5; const moved = diff(on, shot(d0)); // (half a second of rustling: the leaves do move)
      tw.rustleT = was[0]; tw.rustleOff = was[1];
      return { same, turned, moved, rustle: args[1].wind.rustle };
    })()`);
    t.note('leaves: ' + JSON.stringify(out));
    t.ok(out.same && out.same[0] > 2000 && out.same[1] === 0, 'the tree is drawn, and twice the same without a turn', out);
    t.ok(out.turned[1] < out.turned[0] * 0.03, 'a degree of turn: fewer than 3 in 100 dots of the tree change', out.turned);
    t.ok(out.moved[1] > 100 && out.moved[1] > out.turned[1] * 3, 'while half a second of wind does move the leaves (in calm air, a little)', out);
    await clear(t);
  }, { ms: 90000 });
  // 5 Dec 2026 (Glinn: "tilting, changing the colour of a map and the like sometimes make Ember glow not work"): a turned
  // map picture switched the engine layer off, and Ember glow, Shimmer, Pulse and Ripple have no other drawing; Original
  // let go left the loops off; a lost graphics context drew nothing and never healed
  area.deep('5 Dec 2026: Ember glow on a turned map picture is drawn, where the area lies on the table; Original let go keeps the engine on; a context the graphics card does not give back: Water drawn as before, then a new layer', async (t) => {
    const was = t.state.editMapId;
    const own = await t.newMap('Turned (test)', { tv: true });
    t.handle('fog.enabled', { mapId: own, enabled: false });
    const M = () => t.store.map(own); const k = M().grid.size;
    const liv = () => t.g('(() => { const v = Play.view(); const s = v.stats.living || {}; return { on: !!s.on, kinds: s.kinds, regions: v.stats.regions, turn: v.bgTurn(), lost: !!(v.lcv && v.lcv.L.lost), healed: v.stats.livingLost || 0 }; })()');
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    try {
      t.handle('fx.shape', { mapId: own, id: 'e1', sid: 'a', preset: 'ember', shape: 'round', x: 4 * k, y: 4 * k, w: 4 * k, h: 4 * k });
      t.handle('fx.shape', { mapId: own, id: 'w1', sid: 'a', preset: 'water', shape: 'rect', x: 10 * k, y: 4 * k, w: 3 * k, h: 3 * k });
      t.handle('fx.shape', { mapId: own, id: 'm1', sid: 'a', preset: 'mist', shape: 'rect', x: 4 * k, y: 12 * k, w: 3 * k, h: 2 * k });
      const a = await t.until(async () => { const x = await liv(); return x.on && x.kinds && x.kinds.lava && x.kinds.water && x; }, 30000, 'the engine: ember glow and water');
      t.eq(a.regions, 1, 'the effects layer draws the mist alone');
      // the picture turned under the areas (Map → Turn the map → only the picture): the glow stays where the area lies
      const p = M().bg; const cen = { x: p.x + (p.nw * p.scale) / 2, y: p.y + (p.nh * p.scale) / 2 };
      t.handle('bg.turn', { mapId: own, to: 30, mode: 'picture', center: cen });
      await t.settle();
      const b = await t.until(async () => { const x = await liv(); return x.turn === 30 && x.on && x.kinds && x.kinds.lava && x; }, 20000, 'the engine on a turned picture');
      t.eq(b.regions, 1, 'turned: Ember glow and Water are still the engine\'s, the mist the effects layer\'s');
      const [inA, beside] = await spots([[11.5, 5.5], [9, 9]]); // (the water: drawn wherever it lies; the glow only where the picture is red-hot)
      t.ok(inA && inA[3] > 0 && beside && beside[3] === 0, 'the water where its area is on the table, nothing beside it', [inA, beside]);
      await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.kinds && d.kinds.lava; }, 20000, 'the TV too');
      // everything turned a quarter (Straighten does this): the area goes round with the map, and so does the glow
      const T = await t.g('Play.view().tableRectInMap()'); const piv = { x: T.x + T.w / 2, y: T.y + T.h / 2 };
      t.handle('bg.turn', { mapId: own, to: 120, mode: 'all', center: cen, pivot: piv });
      await t.settle();
      const w1 = M().fx.find((f) => f.id === 'w1'); const q = w1.strokes[0].pts; const mid = [(q[0] + q[2]) / 2 / k, (q[1] + q[3]) / 2 / k];
      t.ok(Math.hypot(mid[0] - 11.5, mid[1] - 5.5) > 2, 'the area moved with the map', mid);
      await t.until(async () => { const x = await liv(); return x.turn === 120 && x.on && x.kinds && x.kinds.lava; }, 20000, 'the engine at 120°');
      const [moved, old] = await spots([mid, [11.5, 5.5]]);
      t.ok(moved && moved[3] > 0 && old && old[3] === 0, 'the water went round with its area', [moved, old]);
      t.handle('bg.turn', { mapId: own, to: 0, mode: 'all', center: cen, pivot: piv });
      await t.settle();
      await t.until(async () => { const x = await liv(); return x.turn === 0 && x.on; }, 20000, 'back at 0°');
      // Original (the map without its look), held and let go: the engine goes on by itself
      await t.g('Play.view().setPeek(true)'); await t.sleep(700);
      t.ok(!(await liv()).on, 'Original held: the engine rests');
      await t.g('Play.view().setPeek(false)');
      await t.until(async () => (await liv()).on, 4000, 'let go: the engine on again, with no other change');
      // the graphics card takes the context and keeps it: Water as before at once, a new layer within seconds
      await t.g(`(() => { const L = Play.view().lcv.L; L.gl.getExtension('WEBGL_lose_context').loseContext(); })()`);
      const c = await t.until(async () => { const x = await liv(); return x.lost && !x.on && x.regions === 2 && x; }, 5000, 'lost: the net of light over the water, the mist; the engine draws nothing');
      t.ok(c.lost && c.regions === 2, 'Water falls back to its old drawing while the context is lost', c);
      const d = await t.until(async () => { const x = await liv(); return x.healed === 1 && x.on && x.kinds && x.kinds.lava && x.kinds.water && x; }, 15000, 'a new layer, drawing again');
      t.eq(d.regions, 1, 'healed: Water is the engine\'s again');
    } finally {
      for (const id of ['e1', 'w1', 'm1']) t.handle('fx.remove', { mapId: own, id });
      t.handle('edit.open', { id: was }); await t.send(was);
    }
  }, { ms: 180000 });
  // (5 Dec 2026) Glinn: "changing colours still removes some of the effects". The look was a CSS filter on the engine's
  // canvas; a filter un-premultiplies the canvas first, which clamps colour to alpha, and the light of Ember glow (and
  // Shimmer, Pulse, Ripple), colour with next to no alpha, went to nothing. The shaders take the look themselves now
  area.deep('5 Dec 2026: Ember glow and Water keep showing under a map look (Muted, Cold); the engine canvas carries no CSS filter', async (t) => {
    const was = t.state.editMapId;
    const own = await t.newMap('Look (test)', { tv: true });
    t.handle('fog.enabled', { mapId: own, enabled: false });
    const M = () => t.store.map(own); const k = M().grid.size;
    const liv = () => t.g('(() => { const v = Play.view(); const s = v.stats.living || {}; return { on: !!s.on, kinds: s.kinds, filter: v.lcv ? getComputedStyle(v.lcv.el).filter : null }; })()');
    try {
      t.handle('fx.shape', { mapId: own, id: 'w1', sid: 'a', preset: 'water', shape: 'rect', x: 4 * k, y: 4 * k, w: 4 * k, h: 4 * k });
      t.handle('fx.shape', { mapId: own, id: 'e1', sid: 'a', preset: 'ember', shape: 'round', x: 10 * k, y: 4 * k, w: 4 * k, h: 4 * k });
      await t.until(async () => { const x = await liv(); return x.on && x.kinds && x.kinds.water && x.kinds.lava && x; }, 30000, 'the engine: water and ember glow');
      const vp = await t.rect('#viewport');
      await t.g(`(() => { const v = Play.view(); v.zoomAt(${vp.x + 40}, ${vp.y + 40}, 1.2 / v.cam.s); })()`);
      await t.sleep(800);
      const dpr = await t.g('window.devicePixelRatio');
      const at = async (x, y) => t.g(`(() => { const p = Play.view().mapToScreen(${x * k}, ${y * k}); return [p.x, p.y]; })()`);
      const read = (img, p) => { const b = img.toBitmap(); const s = img.getSize(); const i = (Math.round(p[1] * dpr) * s.width + Math.round(p[0] * dpr)) * 4; return [b[i + 2], b[i + 1], b[i]]; };
      // (11 Dec 2026) read in the middle of squares, never on a grid crossing: a new map's grid (white Shadow, 1.5 px) lies
      // over the engine there; the most any of four squares gains counts (the sea's lace and swells move)
      const pw = [await at(5.5, 5.5), await at(6.5, 5.5), await at(5.5, 6.5), await at(6.5, 6.5)];
      const pe = [await at(11.5, 5.5), await at(12.5, 5.5), await at(11.5, 6.5), await at(12.5, 6.5)];
      // the engine's canvas shown and hidden: what it adds to the screen at a spot in the water and one in the glow
      const adds = async (name) => {
        const on = await t.shot(t.gm(), `look-${name}`);
        await t.g('Play.view().lcv.el.style.visibility = "hidden"'); await t.sleep(300);
        const off = await t.shot(t.gm(), `look-${name}-bare`);
        await t.g('Play.view().lcv.el.style.visibility = ""');
        const d = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
        return { water: Math.max(...pw.map((p) => d(read(on, p), read(off, p)))), ember: Math.max(...pe.map((p) => read(on, p)[0] - read(off, p)[0])), filter: (await liv()).filter };
      };
      const nat = await adds('natural');
      t.ok(nat.water > 8 && nat.ember > 2, 'Natural: the water and the glow show', nat);
      for (const [name, v] of [['muted', { bright: 0.98, contrast: 0.92, sat: 0.6, warm: 0 }], ['cold', { bright: 0.96, contrast: 1.05, sat: 0.8, warm: -0.65 }]]) {
        t.handle('bg.look', { mapId: own, ...v, preset: name });
        await t.settle(); await t.sleep(1000);
        const r = await adds(name);
        t.ok(r.filter === 'none', `${name}: no CSS filter on the engine canvas`, r.filter);
        t.ok(r.water > 8 && r.ember > 2, `${name}: the water and the glow still show`, r);
      }
      t.handle('bg.look', { mapId: own, reset: true }); await t.settle(); await t.sleep(600);
      const back = await adds('back');
      t.ok(back.water > 8 && back.ember > 2, 'Natural again: both show', back);
    } finally {
      for (const id of ['e1', 'w1']) t.handle('fx.remove', { mapId: own, id });
      t.handle('edit.open', { id: was }); await t.send(was);
    }
  }, { ms: 180000 });
};
