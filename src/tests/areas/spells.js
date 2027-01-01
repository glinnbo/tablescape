// Spell areas
'use strict';

module.exports = (area) => {
  area.title('Spells');
  area.before(async (K) => { await K.openDemo(); await K.send(); K.handle('fog.enabled', { enabled: false }); });

  area.quick('A opens Spells; Fireball cast with a click lands on a grid corner and shows on the TV', async (t) => {
    t.gm().webContents.focus();
    await t.key('A');
    t.eq(await t.tool(), 'spell', 'the tool after A');
    t.eq(await t.popTitle(), 'Spells', 'the panel after A');
    await t.clickText('#pop .spell-row', 'Fireball');
    const k = t.L().grid.size;
    const n0 = t.L().spells.length;
    const at = await t.scr(14.3 * k, 9.8 * k);
    await t.click(at.x, at.y);
    await t.until(() => t.L().spells.length === n0 + 1, 3000, 'the spell');
    const fb = t.L().spells[n0];
    t.eq(fb.name, 'Fireball', 'the spell cast');
    t.eq(fb.shape, 'sphere', 'its shape');
    const onCorner = (v) => Math.abs(v / k - Math.round(v / k)) < 0.001;
    t.ok(onCorner(fb.x - (t.L().grid.ox || 0)) && onCorner(fb.y - (t.L().grid.oy || 0)), 'it sits on a grid corner', [fb.x / k, fb.y / k]);
    await t.until(async () => { const d = await t.tvDebug(); return d.fx && d.fx.spells >= 1; }, 3000, 'the spell on the TV');
    await t.until(async () => (await t.tool()) === 'select', 2000, '(YU11) a Burst cast: back to Select');
    await t.click(at.x + 40, at.y + 40);
    await t.sleep(300);
    t.eq(t.L().spells.length, n0 + 1, '(YU11) the next press casts nothing');
    // a Stays area keeps Spells in hand
    await t.g(`Play.setTool('spell')`);
    const mode0 = await t.g(`Play.ui.spell.mode`);
    await t.g(`Play.ui.spell.mode = 'stay'`);
    try {
      const at2 = await t.scr(6 * k, 6 * k);
      await t.click(at2.x, at2.y);
      await t.until(() => t.L().spells.length === n0 + 2, 3000, 'the lasting area');
      await t.sleep(200);
      t.eq(await t.tool(), 'spell', '(YU11) Stays: Spells stays in hand');
    } finally {
      await t.g(`Play.ui.spell.mode = ${JSON.stringify(mode0)}`);
      t.handle('spell.clear', { mapId: t.L().id }); // (no burst left to fade in the middle of the next check)
      await t.g(`Play.setTool('select')`);
    }
  });

  // (review 14 Dec 2026, point 4) after a Burst the tool is Select; a spell picked in the Spells panel that is still open
  // takes Spells in hand again, so the next click on the map places it (before, it did nothing until the panel was reopened)
  area.quick('after a Burst, another spell clicked in the still-open Spells panel is placed with the next click on the map', async (t) => {
    await t.g(`Play.setTool('select'); Play.closePop(); 1`);
    t.gm().webContents.focus();
    await t.sleep(950); // (an Enter in a search field before holds the letter keys back for 0.9 s)
    await t.key('A');
    await t.until(async () => (await t.popTitle()) === 'Spells', 3000, 'the Spells panel');
    await t.g(`(() => { const s = document.querySelector('#pop .spell-search'); s.value = ''; s.dispatchEvent(new Event('input')); return 1; })()`);
    await t.clickText('#pop .spell-row', 'Fireball');
    const k = t.L().grid.size;
    const n0 = t.L().spells.length;
    try {
      const at = await t.scr(14 * k, 9 * k);
      await t.click(at.x, at.y);
      await t.until(() => t.L().spells.length === n0 + 1, 3000, 'the Fireball');
      await t.until(async () => (await t.tool()) === 'select', 2000, 'a Burst cast: back to Select');
      t.eq(await t.popTitle(), 'Spells', 'the Spells panel is still open');
      await t.g(`(() => { const s = document.querySelector('#pop .spell-search'); s.value = 'Shatter'; s.dispatchEvent(new Event('input')); return 1; })()`);
      // (a click on the row itself: the panel can still shift while the Burst ends, so a click by position may miss it)
      await t.until(() => t.g(`(() => { const r = document.querySelector('#pop .spell-list .spell-row[data-n="Shatter"]'); if (!r) return false; r.click(); return true; })()`), 3000, 'Shatter in the list, clicked');
      await t.until(async () => (await t.tool()) === 'spell', 2000, 'the pick takes Spells in hand again');
      const at2 = await t.scr(6 * k, 6 * k);
      await t.click(at2.x, at2.y);
      await t.until(() => t.L().spells.length === n0 + 2, 3000, 'the second spell on the map');
      t.eq(t.L().spells[n0 + 1].name, 'Shatter', 'the spell picked in the panel is placed');
    } finally {
      await t.g(`(() => { const s = document.querySelector('#pop .spell-search'); if (s) { s.value = ''; s.dispatchEvent(new Event('input')); } return 1; })()`);
      t.handle('spell.clear', { mapId: t.L().id });
      await t.g(`Play.setTool('select'); Play.closePop(); 1`);
    }
  });

  // (22 Dec 2026) the GM screen as a new installation has it (Balanced: standing still; the kit runs it at 'light'): only the
  // first instant of an area was drawn, at size nothing, and one taken away stayed until the view was moved
  area.deep('the GM screen standing still: an area just placed is there, stands still, and is gone when it is taken away', async (t) => {
    const m = t.L(); const k = m.grid.size; const own = t.state.editMapId; t.handle('edit.open', { id: m.id }); await t.settle();
    const ink = () => t.g(`(() => { const c = Play.view().cv.spell; const e = c.el || c.ctx.canvas; if (!e.width) return 0; const s = document.createElement('canvas'); s.width = 64; s.height = 36; const g = s.getContext('2d'); g.drawImage(e, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i]; return n; })()`);
    const frames = () => t.g('Play.view().stats.frames');
    await t.g(`ts.settings({ basePreset: 'Custom', dmDetail: 25, tvDetail: 100, gmFx: 'still', gmAnim: 'still' })`); await t.sleep(400);
    try {
      t.handle('spell.clear', { mapId: m.id }); await t.until(async () => (await ink()) === 0, 4000, 'no area yet');
      for (const mode of ['stay', 'burst']) {
        t.handle('spell.add', { mapId: m.id, name: 'Still test', shape: 'sphere', size: 20, skin: 'fire', x: 10 * k, y: 6 * k, mode });
        await t.until(async () => (await ink()) > 2000, 4000, `${mode}: the area on the GM screen`);
        await t.sleep(3200); t.ok((await ink()) > 2000, `${mode}: still there`);
        const f0 = await frames(); await t.sleep(700); t.ok((await frames()) - f0 <= 1, `${mode}: the GM screen stands still again`, (await frames()) - f0);
        t.handle('spell.clear', { mapId: m.id }); await t.until(async () => (await ink()) === 0, 4000, `${mode}: gone`);
      }
    } finally {
      t.handle('spell.clear', { mapId: m.id });
      await t.g(`ts.settings({ fpsWatch: false, basePreset: 'Custom', dmDetail: 100, gmFx: 'light', gmAnim: 'light' })`); t.handle('edit.open', { id: own }); await t.settle();
    }
  }, { ms: 60000 });

  // YI17: a lasting area hidden, shown again or removed fades out and in on the TV instead of going in one frame
  area.deep('a lasting area hidden, shown again and removed fades on the TV', async (t) => {
    const m = t.L(); const k = m.grid.size;
    const r = t.handle('spell.add', { mapId: m.id, name: 'Fade test', shape: 'cube', size: 15, x: 8 * k, y: 8 * k, mode: 'stay' });
    const id = (r && r.id) || t.L().spells[t.L().spells.length - 1].id;
    const F = (what) => t.t(`(() => { const v = Table.liveView(); const F = v && v.spF; return F ? F.${what}.has(${JSON.stringify(id)}) : null; })()`);
    try {
      await t.until(async () => { const d = await t.tvDebug(); return d.fx && d.fx.spells >= 1; }, 3000, 'the area on the TV');
      await t.sleep(1100);
      t.handle('spell.update', { mapId: m.id, id, hidden: true });
      await t.until(() => F('gone'), 1500, 'hidden: it fades away');
      await t.until(async () => (await F('gone')) === false, 2000, 'and is gone after the fade');
      t.handle('spell.update', { mapId: m.id, id, hidden: false });
      await t.until(() => F('back'), 1500, 'shown again: it fades in');
      await t.sleep(500);
      t.handle('spell.remove', { mapId: m.id, id });
      await t.until(() => F('gone'), 1500, 'removed: it fades away');
      await t.until(async () => (await F('gone')) === false, 2000, 'and is gone after the fade');
    } finally { if (t.L().spells.some((s) => s.id === id)) t.handle('spell.remove', { mapId: m.id, id }); }
  });

  area.quick('the search finds a spell by name; Enter picks it', async (t) => {
    t.gm().webContents.focus();
    await t.key('A');
    await t.g(`(() => { const s = document.querySelector('#pop .spell-search'); s.value = ''; s.dispatchEvent(new Event('input')); s.focus(); })()`);
    await t.type('burning');
    await t.key('Enter');
    t.eq(await t.g('Play.ui.spell && Play.ui.spell.name'), 'Burning Hands', 'the spell picked');
  });

  area.quick('YI36: Up and Down move through the search matches; Enter takes the lit one', async (t) => {
    t.gm().webContents.focus();
    await t.sleep(950); // (the Enter in the search field of the check before holds the letter keys back for 0.9 s, so A did nothing here on a fast run)
    for (let i = 0; i < 2 && !(await t.g(`!!document.querySelector('#pop .spell-search')`)); i++) { await t.key('A'); await t.sleep(400); } // (A again when it found Spells already in hand)
    await t.until(() => t.g(`!!document.querySelector('#pop .spell-search')`), 3000, 'the Spells panel');
    await t.g(`(() => { const s = document.querySelector('#pop .spell-search'); s.value = ''; s.dispatchEvent(new Event('input')); s.focus(); })()`);
    await t.type('cone');
    const third = await t.g(`(() => { const r = [...document.querySelectorAll('#pop .spell-list .spell-row')][2]; return r ? r.dataset.n || r.textContent : null; })()`);
    t.ok(third, 'three cones at least');
    await t.key('Down'); await t.key('Down'); await t.key('Down');
    t.eq(await t.count('#pop .spell-row.hi'), 1, 'one row is lit');
    await t.key('Enter');
    t.eq(await t.g('Play.ui.spell && Play.ui.spell.name'), third, 'the third match picked');
  });

  area.quick('Clear all spell areas empties the map; Undo brings them back', async (t) => {
    const m = t.L(); const k = m.grid.size;
    t.handle('spell.add', { mapId: m.id, name: 'Test area', shape: 'cube', size: 15, x: 6 * k, y: 6 * k, mode: 'stay', color: '#ff7a3c' });
    await t.sleep(200);
    const n = t.L().spells.length;
    t.ok(n >= 1, 'a spell area to clear', n);
    t.handle('spell.clear', { mapId: m.id });
    await t.sleep(200);
    t.eq(t.L().spells.length, 0, 'spell areas after Clear');
    t.handle('history.undo');
    await t.sleep(200);
    t.eq(t.L().spells.length, n, 'spell areas after Undo');
  });

  // Second Builder (second-spell-looks): with a graphics card the areas are drawn by spell-gl.js, each damage type its
  // own look; a colour the GM picks still colours it; the outline stays where it was
  area.quick('spell looks are drawn by the graphics card: fire burns orange, cold is blue, a picked colour is used', async (t) => {
    const m = t.L(); const k = m.grid.size;
    t.handle('spell.clear', { mapId: m.id });
    await t.t('SpellGL.allowSoft(true)'); // (Second Builder, second-spell-warmup: software graphics only in the self-test)
    const st = await t.t('SpellGL.warm()');
    const gl = st && st.state === 'ready';
    if (!gl) { t.ok(true, `no WebGL 2 here (${st && st.state}: ${st && st.why}): the old drawing is used (checked by the other spell checks)`); return; }
    const cast = async (skin, at, color) => {
      t.handle('spell.add', { mapId: m.id, name: `Look ${skin}`, shape: 'sphere', size: 15, skin, x: at.x * k, y: at.y * k, mode: 'stay', ...(color ? { color } : {}) });
      await t.sleep(150);
    };
    await cast('fire', { x: 6, y: 6 });
    await cast('cold', { x: 16, y: 6 });
    await cast('fire', { x: 11, y: 14 }, '#3cff6e');
    const n0 = await t.t('SpellGL.stats.drawn');
    await t.until(async () => (await t.t('SpellGL.stats.drawn')) > n0 + 6, 8000, 'the TV drawing the spells with the graphics card');
    await t.sleep(1200); // (past the cast)
    // the average colour over the middle of each area
    const avg = (x, y) => t.t(`(() => { let r = 0, g = 0, b = 0, n = 0; for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) { const p = window.__table.probeMap('spell', (${x} + i * 0.25) * ${k}, (${y} + j * 0.25) * ${k}); if (p) { r += p[0] * p[3] / 255; g += p[1] * p[3] / 255; b += p[2] * p[3] / 255; n++; } } return [r / n, g / n, b / n]; })()`);
    const fire = await avg(6, 6); const cold = await avg(16, 6); const green = await avg(11, 14);
    await t.shot(t.tv(), 'spell-looks-tv');
    t.ok(fire[0] > 60 && fire[0] > fire[2] * 1.6, 'the fire is orange-red where it burns', fire);
    t.ok(cold[2] >= cold[0] && cold[2] > 30, 'the cold is blue-white', cold);
    t.ok(green[1] > green[0] && green[1] > green[2], 'a fire the GM made green burns green', green);
    t.handle('spell.clear', { mapId: m.id });
  });

  // (27 Dec 2026, Glinn: "for auras, make it so the token is not hidden below the effect")
  area.quick('a token shows above its own aura, with its number; it stays so when it moves; another token\'s aura and a sphere still lie over it', async (t) => {
    const m = t.L(); const k = m.grid.size; const toks = m.layers.filter((l) => l.role === 'token').slice(0, 2); const was = toks.map((l) => ({ id: l.id, x: l.x, y: l.y })); const [A, B] = toks;
    const at = (x, y) => t.t(`(window.__table.probeMap('spell', ${x}, ${y}) || [0, 0, 0, 0])[3]`); const put = (l, x, y) => t.handle('layer.update', { mapId: m.id, id: l.id, x, y });
    const aura = (l) => t.handle('spell.add', { mapId: m.id, name: 'Aura', shape: 'aura', size: 15, skin: 'fire', mode: 'stay', x: l.x, y: l.y, attachTo: l.id });
    const x0 = 8.5 * k; const y0 = 6.5 * k;
    try {
      t.handle('spell.clear', { mapId: m.id }); put(A, x0, y0); put(B, x0 + 2 * k, y0); await t.settle(); aura(t.store.map(m.id).layers.find((l) => l.id === A.id));
      await t.until(async () => (await at(x0 - 1.3 * k, y0)) > 25, 8000, 'the aura on the TV'); await t.sleep(700);
      t.ok((await at(x0, y0)) < 6 && (await at(x0 + 0.25 * k, y0 - 0.2 * k)) < 6, 'nothing of it over its own token'); t.ok((await at(x0 + 2 * k, y0)) > 25, 'the token beside it lies in it');
      const b = await t.t(`(() => { const e = document.querySelector('.sv-token[data-id="${A.id}"]'); const n = e.querySelector('.sv-token-n').getBoundingClientRect(); const r = e.getBoundingClientRect(); return n.width ? [(n.left + n.width / 2 - r.left - r.width / 2) / r.width, (n.top + n.height / 2 - r.top - r.height / 2) / r.width, n.width / r.width] : null; })()`);
      t.ok(b, 'the token has a number'); if (b) for (const d of [0, 0.35]) t.ok((await at(x0 + (b[0] + d * b[2]) * k, y0 + (b[1] + d * b[2] * 0.7) * k)) < 40, 'nor over its number', [d, b]);
      aura(t.store.map(m.id).layers.find((l) => l.id === B.id)); await t.until(async () => (await at(x0 + 4 * k, y0)) > 25, 8000, 'a second aura'); await t.sleep(700);
      t.ok((await at(x0, y0)) > 25 && (await at(x0 + 2 * k, y0)) > 25, "each lies in the other's");
      { // (what the two paint together is as before, but for the tokens' own places: compared at one moment, with and without the cut)
        const r = await t.t(`(() => { const v = Table.liveView(); const c = v.cv.spell; const W = c.el.width; const H = c.el.height; const now = Date.now(); const D = Date.now; Date.now = () => now; const shot = () => { v.drawSpells(now); return c.ctx.getImageData(0, 0, W, H).data; }; try { const on = shot(); const at = v.auraAt; v.auraShape = () => {}; v.auraKeep = () => null; const off = shot(); delete v.auraShape; delete v.auraKeep; const m = c.ctx.getTransform(); const k = v.ppi * v.v.zoom * c.res; const spots = ${JSON.stringify([0, 2])}.map((i) => [(v.v.x * v.ppi - (v.R ? v.R.x : 0)) * c.res + (${x0} + i * ${k}) * k, (v.v.y * v.ppi - (v.R ? v.R.y : 0)) * c.res + ${y0} * k]); let far = 0; let near = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const d = Math.max(Math.abs(on[i] - off[i]), Math.abs(on[i + 1] - off[i + 1]), Math.abs(on[i + 2] - off[i + 2]), Math.abs(on[i + 3] - off[i + 3])); if (d < 5) continue; if (spots.some(([a, b]) => Math.hypot(x - a, y - b) < 0.95 * ${k} * k)) near++; else far++; } return [near, far]; } finally { Date.now = D; } })()`);
        t.ok(r[0] > 50 && r[1] === 0, 'two auras that overlap shine as before everywhere but on the tokens', r);
      }
      t.handle('spell.remove', { mapId: m.id, id: t.store.map(m.id).spells[1].id }); put(A, x0, y0 + k); await t.settle(); await t.until(async () => (await at(x0, y0)) > 25 && (await at(x0, y0 + k)) < 6, 5000, 'one square on: free there, covered where it stood');
      t.handle('spell.add', { mapId: m.id, name: 'Ball', shape: 'sphere', size: 10, skin: 'cold', mode: 'stay', x: x0, y: y0 + k }); await t.until(async () => (await at(x0, y0 + k)) > 25, 8000, 'a sphere cast there lies over it');
    } finally { t.handle('spell.clear', { mapId: m.id }); for (const w of was) t.handle('layer.update', { mapId: m.id, ...w }); await t.settle(); }
  });

  // (YF11) Web and Grease look like the Elements' webs and oil slick
  area.quick('YF11: Web and Grease are drawn as webs and an oil slick', async (t) => {
    const F = require('../../renderer/fx-data');
    t.eq(['Web', 'Grease'].map((n) => F.SPELLS.find((s) => s.name === n).skin), ['web', 'grease'], 'their looks');
    const m = t.L(); const k = m.grid.size;
    t.handle('spell.clear', { mapId: m.id });
    t.handle('spell.add', { mapId: m.id, name: 'Grease', shape: 'cube', size: 10, skin: 'grease', x: 6 * k, y: 6 * k, mode: 'stay' });
    t.handle('spell.add', { mapId: m.id, name: 'Web', shape: 'cube', size: 20, skin: 'web', x: 16 * k, y: 6 * k, mode: 'stay' });
    await t.sleep(1500);
    const scan = (x, y, light) => t.t(`(() => { let n = 0; for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) { const p = window.__table.probeMap('spell', (${x} + i * 0.25) * ${k}, (${y} + j * 0.25) * ${k}); if (p && p[3] > 30 && (${light} ? p[0] + p[1] + p[2] > 450 : p[0] + p[1] + p[2] < 200)) n++; } return n; })()`);
    const oil = await scan(6, 6, false); const web = await scan(16, 6, true);
    await t.shot(t.tv(), 'web-grease-tv');
    t.ok(oil > 20, 'Grease: a dark slick on the TV', oil);
    t.ok(web > 3, 'Web: pale strands on the TV', web);
    t.handle('spell.clear', { mapId: m.id });
  });

  // Second Builder (second-spell-warmup): the spells' program is built in the background from the start; a spell
  // never waits for it (before, the first spell held the GM window for ten seconds on Windows), each window writes
  // what it found into the log, and Options → Performance switches the realistic spell areas off on both screens
  area.quick('the spells\' program builds in the background: a spell never waits for it; the log says how it went', async (t) => {
    const how = await t.g('SpellGL.warm()');
    t.ok(how && ['ready', 'slow', 'off', 'failed'].includes(how.state), 'the GM window settled on a way to draw spells', how);
    const logFile = (await t.g('window.ts.app("about")')).log;
    const log = () => require('fs').readFileSync(logFile, 'utf8');
    t.ok(/\[gm\] spells: /.test(log()), 'the GM window wrote how it draws spells into the log');
    await t.until(() => /\[table\] spells: /.test(log()), 8000, 'the TV writing it too');
    // built again from nothing (software graphics allowed): asking right away returns at once, the old drawing meanwhile
    await t.t('SpellGL.allowSoft(true)');
    const r = await t.t(`(() => { SpellGL.retry(); const a = performance.now(); const ok = SpellGL.supported(); return { ok, ms: performance.now() - a, state: SpellGL.status().state }; })()`);
    t.ok(r.ms < 50, 'asking while it builds does not wait', r);
    t.ok(!r.ok || r.state === 'ready', 'while it builds, the old drawing', r);
    const after = await t.t('SpellGL.warm()');
    t.ok(['ready', 'off', 'failed'].includes(after.state), 'then it is ready (or there are no graphics for it here)', after);
  });

  area.quick('Options → Performance: Realistic spell areas off draws the simple ones on both screens', async (t) => {
    await t.g('window.ts.settings({ spellGpu: false })');
    await t.until(() => t.settings.spellGpu === false, 3000, 'the setting');
    await t.until(async () => (await t.t('SpellGL.status().off')) && (await t.g('SpellGL.status().off')), 5000, 'both screens to switch to the simple spells');
    const m = t.L(); const k = m.grid.size;
    t.handle('spell.add', { mapId: m.id, name: 'Simple', shape: 'sphere', size: 15, skin: 'fire', x: 8 * k, y: 8 * k, mode: 'stay' });
    const n0 = await t.t('SpellGL.stats.drawn');
    await t.sleep(600);
    t.eq(await t.t('SpellGL.stats.drawn'), n0, 'nothing drawn by the graphics card while it is off');
    const px = await t.t(`window.__table.probeMap('spell', ${8 * k}, ${8 * k})`);
    t.ok(px && px[3] > 0, 'the spell still shows on the TV (the simple drawing)', px);
    await t.g('window.ts.settings({ spellGpu: true })');
    await t.until(async () => !(await t.t('SpellGL.status().off')), 5000, 'the realistic spells back');
    t.handle('spell.clear', { mapId: m.id });
  });

  // ---------- deep: exact results on a map of its own ----------
  let own = null;
  const ownMap = async (t) => {
    if (own && t.store.map(own)) { if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); } } else { own = await t.newMap('Spells (test)', { tv: true }); t.handle('fog.enabled', { mapId: own, enabled: false }); }
    const m = t.store.map(own);
    t.handle('spell.clear', { mapId: own });
    for (const l of m.layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    await t.settle();
    return t.store.map(own);
  };
  const sp = (t) => t.store.map(own).spells;
  const last = (t) => sp(t)[sp(t).length - 1];
  const cells = (t, id) => t.g(`(() => { const v = Play.view(); return v.spellGeom(v.map.spells.find((s) => s.id === ${JSON.stringify(id)})).cells.length; })()`);
  const pick = async (t, q) => {
    t.gm().webContents.focus();
    await t.key('A');
    await t.g(`(() => { const s = document.querySelector('#pop .spell-search'); s.value = ''; s.dispatchEvent(new Event('input')); s.focus(); })()`);
    await t.type(q);
    await t.key('Enter');
  };
  // (the Spells panel lies over the left of the map: everything is cast to the right of it)

  area.deep('Fireball (20 ft radius) covers the squares the rules give it', async (t) => {
    const m = await ownMap(t); const k = m.grid.size;
    await pick(t, 'fireball');
    const at = await t.scr((m.grid.ox || 0) + 20 * k, (m.grid.oy || 0) + 8 * k);
    await t.click(at.x, at.y);
    await t.until(() => sp(t).length === 1, 3000, 'the spell');
    const fb = last(t);
    t.eq([fb.name, fb.shape], ['Fireball', 'sphere'], 'the spell');
    const n = await cells(t, fb.id);
    t.ok(n >= 44 && n <= 60, 'a 20 ft sphere covers between 44 and 60 squares', n);
    t.ok(await t.g(`!!document.querySelector('#token-card.on .card-title')`), 'the cast spell shows its card');
  });

  area.quick('Players see: Effect, Both or Squares only; the choice on a placed area stays for the next one', async (t) => {
    const live = t.state.liveMapId; const id = await t.newMap('Squares only (test)', { blank: true, tv: true }); const s = t.store.map(id).grid.size; const was = await t.g('Play.ui.spell.squares');
    try {
      const sp = t.handle('spell.add', { mapId: id, name: 'Fireball', shape: 'sphere', size: 20, skin: 'fire', mode: 'stay', x: 14 * s, y: 9 * s, squares: 'only' }).selected;
      const of = () => t.store.map(id).spells.find((x) => x.id === sp).squares;
      t.eq(of(), 'only', 'kept as squares only');
      // the middle of two squares: with the effect alone it moves, the squares alone stand still
      const px = () => t.t(`[...(window.__table.probeMap('spell', ${14.5 * s}, ${9.5 * s}) || [0, 0, 0, 0])]`);
      await t.until(async () => (await px())[3] > 60, 4000, 'the squares on the TV');
      await t.sleep(700); const a = await px(); await t.sleep(400); t.eq(await px(), a, 'they stand still');
      t.handle('spell.update', { mapId: id, id: sp, squares: false }); t.eq(of(), false, 'the effect alone');
      t.handle('spell.update', { mapId: id, id: sp, squares: 'only' }); t.eq(of(), 'only', 'and back');
      await t.g(`Play.setTool('spell'); Play.openPop('spell')`);
      const b = `[...document.querySelectorAll('.seg-btn')].find((x) => x.dataset.v === 'only')`;
      await t.until(() => t.g(`!!${b}`), 3000, 'the choice in the panel'); await t.g(`${b}.click()`);
      t.eq(await t.g('Play.ui.spell.squares'), 'only', 'the next one placed shows its squares only');
    } finally { await t.g(`Play.ui.spell.squares = ${JSON.stringify(was)}`); await t.key('V'); t.handle('map.remove', { id }); if (live) { t.handle('edit.open', { id: live }); await t.send(live); } await t.settle(); }
  });

  area.deep('a cone is aimed by dragging; Shift snaps the aim to steps of 15°', async (t) => {
    const m = await ownMap(t); const k = m.grid.size;
    await pick(t, 'burning');
    t.eq(await t.g('Play.ui.spell.name'), 'Burning Hands', 'the spell picked');
    await t.drag(await t.scr(16.2 * k, 9 * k), await t.scr(20.5 * k, 9 * k), 8);
    await t.until(() => sp(t).length === 1, 3000, 'the cone');
    const cone = last(t);
    t.eq(cone.shape, 'cone', 'its shape');
    t.near(cone.angle, 0, 1.5, 'it points where it was dragged (east)');
    const n = await cells(t, cone.id);
    t.ok(n >= 3 && n <= 12, 'a 15 ft cone covers between 3 and 12 squares', n);
    await pick(t, 'lightning bolt');
    const a = await t.scr(17 * k, 3 * k);
    const b = await t.scr(17 * k + 5 * k * Math.cos(0.65), 3 * k + 5 * k * Math.sin(0.65));
    await t.drag(a, b, 8, ['shift']);
    await t.until(() => sp(t).length === 2, 3000, 'the bolt');
    const bolt = last(t);
    t.eq(bolt.name, 'Lightning Bolt', 'the second spell');
    t.near(Math.abs(bolt.angle) % 15, 0, 0.001, 'its aim is a multiple of 15°');
    t.ok(Math.abs(bolt.angle) > 1, 'and not simply east', bolt.angle);
  });

  area.deep('an aura cast on a token stays with the token when it moves', async (t) => {
    const m = await ownMap(t); const k = m.grid.size;
    const tok = t.handle('layer.add', { mapId: own, path: t.pic('tokens', /Hero/i), role: 'token', x: 18.5 * k, y: 8.5 * k, size: 1 }).selected;
    await t.until(() => t.rect(`.sv-token[data-id="${tok}"]`), 3000, 'the token');
    await pick(t, 'spirit guardians');
    const L0 = t.store.map(own).layers.find((l) => l.id === tok);
    const p = await t.scr(L0.x, L0.y);
    await t.click(p.x, p.y);
    await t.until(() => sp(t).length === 1, 3000, 'the aura');
    const aura = last(t);
    t.eq(aura.attachTo, tok, 'the aura belongs to the token');
    await t.cmd('layer.update', { mapId: own, id: tok, x: L0.x + 3 * k, y: L0.y - 2 * k });
    const c = await t.g(`(() => { const v = Play.view(); const g = v.spellGeom(v.map.spells.find((s) => s.id === ${JSON.stringify(aura.id)})).tpl; return { x: g.cx, y: g.cy }; })()`);
    const L1 = t.store.map(own).layers.find((l) => l.id === tok);
    t.ok(Math.hypot(c.x - L1.x, c.y - L1.y) < 0.01, 'the aura is centred on the token after the move', [c, L1.x, L1.y]);
  });

  area.deep('right-click a spell area: its own menu; Round +1 counts its rounds and the TV shows them', async (t) => {
    const m = await ownMap(t); const k = m.grid.size;
    await t.cmd('spell.add', { mapId: own, name: 'Wall of test', shape: 'cube', size: 20, x: 18 * k, y: 8 * k, mode: 'stay', color: '#6cc3ff' });
    t.eq(sp(t).length, 1, 'a lasting spell area');
    t.gm().webContents.focus();
    await t.key('V');
    const g = await t.g(`(() => { const v = Play.view(); const g = v.spellGeom(v.map.spells[0]).tpl; return { x: g.cx, y: g.cy }; })()`);
    const p = await t.scr(g.x, g.y);
    await t.click(p.x, p.y, 'right');
    await t.until(() => t.g(`!!document.querySelector('#radial.on')`), 3000, 'the spell\'s menu');
    const items = await t.g(`[...document.querySelectorAll('#radial.on .radial-item span')].map((x) => x.textContent)`);
    for (const want of ['Cast again', 'Remove', 'Round +1']) t.has(items, want, 'the spell\'s menu');
    await t.clickText('.radial-item', 'Round +1');
    await t.until(() => sp(t)[0] && sp(t)[0].rounds === 1, 3000, 'the round to be counted');
    await t.until(() => t.t(`document.querySelectorAll('.tv-layer.shown .sv-spell-label b').length >= 1`), 3000, 'the round on the TV');
  });

  // (audit YJ3) the Cast wheel and the spell in hand belong to the game played: seven Cyberpunk RED areas cast last
  // leave D&D's wheel full, and D&D's own spell comes back to hand
  area.deep('the Cast wheel and the spell in hand belong to the game: after seven Cyberpunk RED areas, the D&D wheel shows D&D spells and its own spell is in hand', async (t) => {
    const m = await ownMap(t); const k = m.grid.size;
    const rules0 = t.settings.rules || 'dnd2014';
    try {
      if (rules0 !== 'dnd2014') { await t.g(`window.ts.settings({ rules: 'dnd2014' })`); await t.sleep(400); }
      await pick(t, 'Fireball');
      await t.g(`window.ts.settings({ rules: 'cpred' })`);
      await t.until(() => t.g(`document.body.dataset.rules === 'cpred'`), 3000, 'Cyberpunk RED');
      await t.g(`(() => { const red = FXDATA.spellsFor('cpred').slice(0, 7).map((s) => s.name); Play.ui.recent = [...red, ...Play.ui.recent.filter((n) => !red.includes(n))]; })()`);
      t.ok(await t.g(`FXDATA.spellsFor('cpred').some((s) => s.name === Play.ui.spell.name)`), 'a Cyberpunk RED area in hand', await t.g('Play.ui.spell.name'));
      await t.g(`window.ts.settings({ rules: 'dnd2014' })`);
      await t.until(() => t.g(`document.body.dataset.rules === 'dnd2014'`), 3000, 'D&D again');
      t.eq(await t.g('Play.ui.spell.name'), 'Fireball', 'D&D\'s own spell back in hand');
      t.gm().webContents.focus();
      await t.key('V');
      const p = await t.scr(18.5 * k, 10.5 * k);
      await t.click(p.x, p.y, 'right');
      await t.until(() => t.g(`!!document.querySelector('#radial.on')`), 3000, 'the map\'s wheel');
      await t.clickText('.radial-item', 'Cast spell');
      await t.until(() => t.g(`[...document.querySelectorAll('#radial.on .radial-item.arc span')].some((x) => /^More /.test(x.textContent))`), 3000, 'the Cast wheel');
      const items = await t.g(`[...document.querySelectorAll('#radial.on .radial-item.arc span')].map((x) => x.textContent)`);
      const dnd = await t.g(`FXDATA.spellsFor('dnd2014').map((s) => s.name)`);
      const own = items.filter((n) => !/^More /.test(n));
      t.ok(own.length >= 5 && own.every((n) => dnd.includes(n)), 'the wheel full of D&D spells, none of Cyberpunk RED (five, the rest under More)', items);
      await t.key('Escape');
    } finally {
      await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0)} })`); await t.sleep(300);
    }
  });

  area.deep('a spell that lasts two rounds ends when its time is up', async (t) => {
    const m = await ownMap(t); const k = m.grid.size;
    await t.cmd('spell.add', { mapId: own, name: 'Short spell', shape: 'cube', size: 10, x: 18 * k, y: 8 * k, mode: 'stay', rounds: 0, duration: 2 });
    const s0 = last(t);
    t.ok(s0 && s0.duration === 2 && s0.rounds === 0, 'a spell lasting two rounds', s0);
    await t.cmd('round.next', { mapId: own });
    await t.cmd('round.next', { mapId: own });
    t.eq(sp(t).length, 1, 'still there in its second round');
    await t.cmd('round.next', { mapId: own });
    t.eq(sp(t).length, 0, 'gone after its second round');
  });

  area.deep('a burst fades from the map on its own; a lasting area stays', async (t) => {
    const m = await ownMap(t); const k = m.grid.size;
    await t.g('window.ts.settings({ burstSeconds: 2 })');
    await t.cmd('spell.add', { mapId: own, name: 'Stays', shape: 'cube', size: 10, x: 22 * k, y: 4 * k, mode: 'stay' });
    await t.cmd('spell.add', { mapId: own, name: 'Counted', shape: 'sphere', size: 10, x: 4 * k, y: 4 * k, mode: 'burst', rounds: 1, duration: 3 }); // (YI4)
    const cn = sp(t).find((x) => x.name === 'Counted');
    t.ok(cn && cn.mode === 'stay' && cn.expires == null, 'a burst cast to last 3 rounds stays', cn);
    await pick(t, 'shatter');
    const at = await t.scr(18 * k, 9 * k);
    await t.click(at.x, at.y);
    await t.until(() => sp(t).some((x) => x.name === 'Shatter'), 3000, 'the burst');
    await t.until(() => !sp(t).some((x) => x.name === 'Shatter'), 8000, 'the burst to fade');
    t.ok(sp(t).some((x) => x.name === 'Stays'), 'the lasting area is still there');
    t.ok(sp(t).some((x) => x.name === 'Counted'), 'the one lasting 3 rounds is still there');
    await t.g('window.ts.settings({ burstSeconds: 8 })');
  });

  // Glinn's log, 26 Nov 2026: the TV found his graphics card "too slow" for the spells twice (it was busy with the map)
  area.quick('a graphics card found "too slow" for the spells while it was busy is timed again by itself and draws them after all; one that stays slow is left alone after three more tries; nothing waits for any of it', async (t) => {
    const st0 = await t.t('SpellGL.warm()');
    if (st0.state !== 'ready') { t.note('no graphics card for the spells here: ' + JSON.stringify(st0)); t.ok(true, 'nothing to time here'); return; }
    try {
      // busy at the first two timings, free at the third
      const first = await t.t(`(async () => { SpellGL.TEST.follow = false; SpellGL.TEST.waits = [250, 250, 250]; SpellGL.TEST.fakeSlow = 2; const a = performance.now(); const st = await SpellGL.retry(); return { state: st.state, why: st.why, ok: SpellGL.supported(), ms: Math.round(performance.now() - a) }; })()`);
      t.eq([first.state, first.ok], ['slow', false], 'found too slow: the old drawing for now, and whoever waited is told at once', first);
      t.ok(/too slow/.test(first.why), 'it says why', first.why);
      const back = await t.until(async () => { const st = await t.t('SpellGL.status()'); return st.state === 'ready' && st; }, 6000, 'it to be timed again by itself and found fast enough');
      t.eq([back.state, await t.t('SpellGL.supported()'), await t.t('SpellGL.TEST.fakeSlow')], ['ready', true, 0], 'timed again twice: the third time it is free, and the spells are drawn by the card', back);
      // a card that really is too slow: three more tries, then it is left alone
      const slow = await t.t(`(async () => { SpellGL.TEST.fakeSlow = 9; const st = await SpellGL.retry(); return st.state; })()`);
      t.eq(slow, 'slow', 'slow at once');
      await t.until(async () => (await t.t('SpellGL.TEST.fakeSlow')) === 5, 6000, 'three more timings after the first');
      await t.sleep(1200);
      t.eq([await t.t('SpellGL.TEST.fakeSlow'), (await t.t('SpellGL.status()')).state], [5, 'slow'], 'and then no more: four timings in all, the old drawing stays');
    } finally {
      await t.t(`(async () => { SpellGL.TEST.fakeSlow = 0; SpellGL.TEST.waits = [5000, 15000, 45000]; SpellGL.TEST.follow = true; await SpellGL.retry(); return 0; })()`);
    }
    t.eq((await t.t('SpellGL.status()')).state, 'ready', 'left as it was found: drawn by the card');
    // Glinn, 27 Nov 2026 (laptop and TV): the GM screen draws them by the card, the TV found itself too slow while it
    // painted the table. Same graphics card: the TV follows the GM screen
    if ((await t.g('SpellGL.status()')).state === 'ready') {
      const fol = await t.t(`(async () => { SpellGL.TEST.follow = true; SpellGL.TEST.fakeSlow = 1; const st = await SpellGL.retry(); return [st.state, SpellGL.supported(), SpellGL.status().testMs]; })()`);
      t.eq([fol[0], fol[1], fol[2]], ['ready', true, 999], 'the TV timed slow while the GM screen draws them by the card: the TV draws them by the card too');
      const logFile = (await t.g('window.ts.app("about")')).log;
      await t.until(() => /\[table\] spells: drawn by the graphics card .*the TV's own timing \(999 ms\)/.test(require('fs').readFileSync(logFile, 'utf8')), 4000, 'the log to say why');
    }
    await t.t(`(async () => { SpellGL.TEST.fakeSlow = 0; await SpellGL.retry(); return 0; })()`);
  });

  // YI27: the 5e presets go by level, the breaths last; YI26: an area placed hidden stays off the TV
  area.quick('YI27, YI26: spells by level; an area placed hidden is hidden', async (t) => {
    const F = require('../../renderer/fx-data');
    const lv = F.SPELLS_2024.map((s) => s.level ?? 99);
    t.ok(lv.every((v, i) => !i || v >= lv[i - 1]), 'the 2024 list goes by level', lv);
    t.eq([F.SPELLS_2024.find((s) => s.name === 'Sleep').level, F.levelLabel(1), F.levelLabel(0)], [1, '1st', 'Cantrip'], 'Sleep is 1st level');
    t.ok(/breath/.test(F.SPELLS[F.SPELLS.length - 1].name), 'the breaths last');
    const m = t.L();
    const r = t.handle('spell.add', { mapId: m.id, name: 'Glyph', shape: 'sphere', size: 10, x: 100, y: 100, mode: 'stay', hidden: true });
    t.ok(r.ok && t.L().spells.find((s) => s.id === r.selected).hidden, 'placed hidden', r);
    t.handle('spell.clear', { mapId: m.id });
  });

  // (24 Dec 2026, a player's report) squares whose sample points lie on the shape's edge: rounding dropped some of them
  area.quick('an area marks as many squares whichever way it points: straight, and at 45 degrees', async (t) => {
    const Geom = require('../../renderer/geom');
    const shapes = { cone: { shape: 'cone' }, 'quarter cone': { shape: 'cone', cone: 'quarter' }, line: { shape: 'line', width: 5 }, cube: { shape: 'cube' } };
    const off = [];
    for (const g of [{ type: 'square', size: 1, angle: 0, ox: 0, oy: 0 }, { type: 'square', size: 0.87, angle: 0, ox: 0.13, oy: 0.41 }]) {
      for (const at of [[20, 20], [7, 13]]) {
        const c = Geom.snap(g, at[0], at[1], 2); // (a grid corner)
        for (const [name, s] of Object.entries(shapes)) for (const size of [15, 40, 60]) for (const turn of [0, 45]) {
          const n = [0, 90, 180, 270].map((a) => Geom.affected(g, Geom.template(g, { ...s, x: c.x, y: c.y, angle: a + turn, size })).length);
          if (new Set(n).size > 1) off.push(`${name} ${size} ft at ${turn}: ${n}`);
        }
      }
    }
    t.eq(off, [], 'the same count in all four directions');
    const g = { type: 'square', size: 1, angle: 0, ox: 0, oy: 0 };
    t.eq([40, 60].map((size) => Geom.affected(g, Geom.template(g, { shape: 'cone', x: 20, y: 20, angle: 225, size })).length), [36, 72], 'the cones of the report');
  });
};
