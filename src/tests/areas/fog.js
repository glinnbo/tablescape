// Fog of war
'use strict';

module.exports = (area) => {
  area.title('Fog');
  area.before(async (K) => { await K.openDemo(); await K.send(); });

  area.quick('R opens Fog of war; a brush stroke with the mouse reveals, reaches the TV, and Ctrl + Z takes it back', async (t) => {
    t.gm().webContents.focus();
    await t.key('R');
    t.eq(await t.tool(), 'fog', 'the tool after R');
    t.eq(await t.popTitle(), 'Fog of war', 'the panel after R');
    const m = t.L();
    const n0 = m.fog.ops.length;
    const vp = await t.viewport();
    const bx = vp.x + vp.w * 0.45; const by = vp.y + vp.h * 0.55;
    await t.mouse('mouseMove', bx, by);
    await t.mouse('mouseDown', bx, by);
    for (let i = 1; i <= 14; i++) await t.mouse('mouseMove', bx + i * 22, by - i * 6, 'left', { modifiers: ['leftButtonDown'] });
    await t.mouse('mouseUp', bx + 308, by - 84);
    await t.until(() => t.L().fog.ops.length === n0 + 1, 3000, 'the stroke to become one fog step');
    await t.until(() => { const op = t.L().fog.ops[n0]; return op && op.pts && op.pts.length / 2 >= 4; }, 3000, 'the stroke to follow the mouse');
    t.eq(t.L().fog.ops.length, n0 + 1, 'one stroke is one fog step');
    await t.until(async () => (await t.tvDebug()).fogOps === n0 + 1, 3000, 'the stroke on the TV');
    await t.key('Z', ['control']);
    await t.until(() => t.L().fog.ops.length === n0, 3000, 'Ctrl + Z to take the stroke back');
    await t.until(async () => (await t.tvDebug()).fogOps === n0, 3000, 'the TV to follow the undo');
  });

  area.quick('right-click on the map: the wheel (fog, area, Ping, Ruler, Place, Light); Reveal here reveals and closes it, the next wheel there offers Cover', async (t) => {
    t.gm().webContents.focus();
    await t.key('V');
    const vp = await t.viewport();
    const at = [vp.x + vp.w * 0.62, vp.y + vp.h * 0.6];
    const wheel = async () => {
      await t.click(...at, 'right');
      await t.until(() => t.g(`!!document.querySelector('#radial.on')`), 3000, 'the wheel');
      return t.g(`[...document.querySelectorAll('.radial-item > span:not(.radial-thumb)')].map((s) => s.textContent)`);
    };
    // (9 Dec 2026, Glinn: only what plays on the map; Effect, Send to table and Undo left it) six slices, nothing folded away
    const items = await wheel();
    t.eq(items.slice(1), ['Cast spell', 'Ping', 'Ruler', 'Place', 'Light'], 'the six slices', items);
    t.ok(/^(Reveal|Cover) /.test(items[0]), 'the fog first', items);
    t.ok(await t.g(`[...document.querySelectorAll('.radial-item')].every((b) => b.style.clipPath.startsWith('path('))`), 'each a slice of a ring');
    // the fog covered here (cover the spot first, so the test does not hang on what an earlier test left)
    if (items[0] !== 'Reveal here') { await t.clickText('.radial-item', items[0]); await t.sleep(400); }
    const fogOn = !!t.L().fog.enabled;
    const n0 = t.L().fog.ops.length;
    if ((await wheel())[0] !== 'Reveal here') throw new Error('no Reveal here on a covered spot');
    await t.clickText('.radial-item', 'Reveal here');
    await t.until(() => t.L().fog.ops.length === n0 + 1, 3000, 'the reveal');
    t.ok(!(await t.g(`!!document.querySelector('#radial.on')`)), 'the wheel closed');
    await t.sleep(600); // (the fog drawn anew)
    const again = await wheel();
    if (fogOn) t.eq(again[0], 'Cover here', 'open there now: the next wheel offers Cover', again);
    else t.eq(again[0], 'Reveal here', 'no fog on this map: always Reveal', again);
    // Place unfolds a second ring outside its slice; the first stays
    await t.clickText('.radial-item', 'Place');
    await t.until(() => t.g(`document.querySelectorAll('.radial-item.arc').length > 0 || !document.querySelector('#radial')`), 3000, 'Place to unfold (or the Library)');
    if (await t.g(`!!document.querySelector('#radial')`)) {
      t.ok(await t.g(`!!document.querySelector('.radial-item.open') && document.querySelectorAll('.radial-item:not(.arc)').length === 6`), 'the first ring stays, Place lit');
      t.has(await t.g(`[...document.querySelectorAll('.radial-item.arc > span:not(.radial-thumb)')].map((s) => s.textContent)`), 'Library', 'the second ring');
    }
    await t.key('Escape'); await t.g(`document.querySelector('#radial .radial-center') && document.querySelector('#radial .radial-center').click()`);
    await t.g(`document.getElementById('drawer') && document.getElementById('drawer').classList.contains('on') && Play.closeDrawer && Play.closeDrawer()`);
  });

  area.quick("the wheel's Ruler measures from where the wheel opened to the pointer; a click ends it, whatever tool is in hand", async (t) => {
    t.gm().webContents.focus();
    await t.key('R'); // (the Fog tool in hand: the click that ends the ruler paints nothing)
    const vp = await t.viewport();
    const a = [vp.x + vp.w * 0.4, vp.y + vp.h * 0.5];
    await t.click(...a, 'right');
    await t.until(() => t.g(`!!document.querySelector('#radial.on')`), 3000, 'the wheel');
    await t.clickText('.radial-item', 'Ruler');
    t.ok(await t.g(`document.body.classList.contains('ruler-armed')`), 'the ruler follows the pointer');
    await t.mouse('mouseMove', a[0] + 160, a[1]); await t.sleep(150);
    await t.mouse('mouseMove', a[0] + 240, a[1]); await t.sleep(200);
    const live = await t.g(`[...document.querySelectorAll('.sv-measure-label')].filter((e) => e.style.display === 'block').map((e) => e.textContent).join(' ')`);
    const n0 = t.L().fog.ops.length;
    await t.click(a[0] + 240, a[1]);
    await t.sleep(300);
    t.ok(!(await t.g(`document.body.classList.contains('ruler-armed')`)), 'the click ended it');
    t.eq(t.L().fog.ops.length, n0, 'the click painted no fog');
    t.ok(/\d/.test(live), 'a length on the ruler', live);
    await t.key('V');
  });

  area.quick('fog can be switched off and on without losing it', async (t) => {
    const m = t.L();
    const n0 = m.fog.ops.length;
    t.handle('fog.enabled', { mapId: m.id, enabled: false });
    await t.sleep(300);
    t.eq(t.L().fog.enabled, false, 'fog off');
    t.eq(t.L().fog.ops.length, n0, 'fog steps while it is off');
    t.handle('fog.enabled', { mapId: m.id, enabled: true });
    await t.sleep(300);
    t.eq(t.L().fog.enabled, true, 'fog on again');
    t.eq((await t.tvDebug()).fogOps, n0, 'fog steps on the TV');
  });

  // YE1, YE2 (audit night, 13 Dec 2026)
  area.quick('YE1: on the live map the Fog switch asks first, No keeps the fog, Yes and Ctrl + Z bring it back; YE2: a reveal with the fog off leaves it off and says so', async (t) => {
    const m = t.L();
    t.handle('fog.enabled', { mapId: m.id, enabled: true });
    await t.sleep(300);
    t.gm().webContents.focus();
    await t.key('R');
    const flip = () => t.g(`[...document.querySelectorAll('.fog-pop .ctl-toggle')].find((l) => l.textContent.includes('Fog on this map')).querySelector('input').click()`);
    await flip();
    await t.until(() => t.g(`!!document.querySelector('.door-ask')`), 2000, 'the question');
    t.eq(t.L().fog.enabled, true, 'still on while it asks');
    await t.key('N'); await t.sleep(200);
    t.eq(t.L().fog.enabled, true, 'No keeps the fog');
    await flip();
    await t.until(() => t.g(`!!document.querySelector('.door-ask')`), 2000, 'the question again');
    await t.key('Y');
    await t.until(() => t.L().fog.enabled === false, 2000, 'Yes: the fog off');
    await t.key('Z', ['control']);
    await t.until(() => t.L().fog.enabled === true, 2000, 'Ctrl + Z: the fog back');
    // YE2: the fog off, a reveal on the live map keeps it off
    t.handle('fog.enabled', { mapId: m.id, enabled: false });
    await t.sleep(300);
    const n0 = t.L().fog.ops.length;
    await t.g(`(() => { const r = document.querySelector('.fog-modes .tile'); if (r) r.click(); })()`); // (Reveal)
    const vp = await t.viewport();
    await t.click(vp.x + vp.w * 0.62, vp.y + vp.h * 0.6, 'right');
    await t.until(() => t.g(`!!document.querySelector('#radial.on')`), 3000, 'the wheel');
    await t.clickText('.radial-item', 'Reveal here');
    await t.until(() => t.L().fog.ops.length === n0 + 1, 3000, 'the reveal kept');
    await t.sleep(300);
    t.eq(t.L().fog.enabled, false, 'the fog stays off');
    t.ok(await t.g(`[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes('Fog is off'))`), 'a note says the fog is off');
    t.handle('fog.op', { mapId: m.id, mode: 'cover', shape: 'circle', x: 0, y: 0, r: 1, keepOff: true });
    t.eq(t.L().fog.enabled, true, 'Cover still switches it on');
    await t.key('V');
  });

  // YE14, YE16 (audit night, 13 Dec 2026)
  area.quick('YE14: a marked area lights while open and its hotbar slot covers it again; YE16: Reveal all before Cover all, the rail keeps "Fog", ] with another tool leaves the Fog brush', async (t) => {
    const m = t.L();
    t.handle('fog.enabled', { mapId: m.id, enabled: true });
    const a = t.handle('area.add', { mapId: m.id, name: 'Crypt (test)', rings: [[1, 1, 3, 1, 3, 3, 1, 3]] }).selected;
    try {
      const slot = { kind: 'fog', ref: { map: m.id, area: a }, label: 'Crypt (test)', icon: 'polygon' };
      const lit = () => t.g(`Play.hotLive(${JSON.stringify(slot)})`);
      t.eq(await lit(), false, 'not lit before it is revealed');
      await t.g(`Play.hotRun(${JSON.stringify(slot)})`);
      await t.until(() => (t.L().areas.find((x) => x.id === a) || {}).open === true, 3000, 'the slot to reveal it');
      await t.until(() => lit(), 2000, 'the slot to light');
      await t.g(`Play.setTool('fog'); Play.ui.folds.fog = 'fogAreas'; Play.openPop('fog')`);
      await t.until(() => t.g(`[...document.querySelectorAll('.area-row.on')].some((r) => r.textContent.includes('Crypt (test)'))`), 3000, 'its row to light');
      t.ok(await t.g(`[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes('Crypt (test) revealed'))`), 'a note says it was revealed, with Undo');
      t.eq(await t.g(`[...document.querySelectorAll('.fog-pop .pop-two .btn')].map((b) => b.textContent.trim())`), ['Reveal all', 'Cover all'], 'Reveal all | Cover all, as the tiles');
      t.eq(await t.text('#rail [data-id="fog"] .rail-label'), 'Fog', 'the rail button keeps its name');
      await t.g(`Play.hotRun(${JSON.stringify(slot)})`);
      await t.until(() => !(t.L().areas.find((x) => x.id === a) || {}).open, 3000, 'a second press to cover it');
      await t.until(async () => !(await lit()), 2000, 'the slot to go out');
      t.eq(t.L().fog.ops[t.L().fog.ops.length - 1].mode, 'cover', 'it was covered');
      await t.g(`Play.setTool('select')`); await t.sleep(150);
      const b0 = await t.g(`Play.ui.brushIn`);
      t.gm().webContents.focus();
      await t.key(']'); await t.sleep(150);
      t.eq(await t.g(`Play.ui.brushIn`), b0, '] with Select: the Fog brush unchanged');
    } finally {
      t.handle('area.remove', { mapId: m.id, id: a });
      await t.key('V');
    }
  });

  // ---------- deep: exact results on a map of its own ----------
  let own = null;
  const ownMap = async (t) => {
    if (own && t.store.map(own)) { if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); } } else own = await t.newMap('Fog (test)', { tv: true });
    await t.cmd('fog.base', { mapId: own, base: 'cover' });
    return t.store.map(own);
  };
  const fogAt = (t, x, y) => t.t(`window.__table.fogAt(${x}, ${y})`);
  // (the TV fades a reveal in: wait for it)
  const clear = (t, x, y, what) => t.until(async () => (await fogAt(t, x, y)) < 30, 6000, `${what} to be clear on the TV`);
  const covered = (t, x, y, what) => t.until(async () => (await fogAt(t, x, y)) > 200, 6000, `${what} to be covered on the TV`);

  area.deep('Cover everything covers the whole map on the TV; a revealed circle is clear inside and covered around it', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    await covered(t, 10 * s, 10 * s, 'the middle');
    await covered(t, 3 * s, 3 * s, 'a corner');
    await t.cmd('fog.op', { mapId: m.id, mode: 'reveal', shape: 'circle', x: 10 * s, y: 10 * s, r: 2 * s });
    await clear(t, 10 * s, 10 * s, 'the middle of the circle');
    await clear(t, 11.2 * s, 10 * s, 'a point inside the circle');
    t.ok(await fogAt(t, 13.5 * s, 10 * s) > 200, 'outside the circle it stays covered', await fogAt(t, 13.5 * s, 10 * s));
    t.ok(await fogAt(t, 10 * s, 6.5 * s) > 200, 'above the circle it stays covered');
  });

  area.deep('a covered rectangle hides again what was revealed; a revealed one opens exactly its squares', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    await t.cmd('fog.op', { mapId: m.id, mode: 'reveal', shape: 'rect', x: 4 * s, y: 4 * s, w: 6 * s, h: 4 * s });
    await clear(t, 5 * s, 5 * s, 'inside the rectangle');
    await clear(t, 9.5 * s, 7.5 * s, 'its far corner');
    t.ok(await fogAt(t, 11 * s, 5 * s) > 200, 'right of the rectangle it stays covered');
    t.ok(await fogAt(t, 5 * s, 9 * s) > 200, 'below the rectangle it stays covered');
    await t.cmd('fog.op', { mapId: m.id, mode: 'cover', shape: 'rect', x: 4 * s, y: 4 * s, w: 3 * s, h: 4 * s });
    await covered(t, 5 * s, 5 * s, 'the part covered again');
    t.ok(await fogAt(t, 9 * s, 5 * s) < 30, 'the rest of the rectangle stays clear');
  });

  area.deep('Reveal everything clears the map; Undo walks back through the fog one step at a time', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    await t.cmd('fog.op', { mapId: m.id, mode: 'reveal', shape: 'circle', x: 6 * s, y: 6 * s, r: 1.5 * s });
    await t.cmd('fog.op', { mapId: m.id, mode: 'reveal', shape: 'circle', x: 14 * s, y: 6 * s, r: 1.5 * s });
    await clear(t, 14 * s, 6 * s, 'the second circle');
    await t.cmd('history.undo');
    t.eq(t.store.map(own).fog.ops.length, 1, 'fog steps after one Undo');
    await covered(t, 14 * s, 6 * s, 'the second circle after Undo');
    t.ok(await fogAt(t, 6 * s, 6 * s) < 30, 'the first circle is still clear');
    await t.cmd('history.redo');
    await clear(t, 14 * s, 6 * s, 'the second circle after Redo');
    await t.cmd('fog.base', { mapId: m.id, base: 'clear' });
    await clear(t, 3 * s, 3 * s, 'a corner after Reveal everything');
    await clear(t, 18 * s, 10 * s, 'the far side after Reveal everything');
    t.eq(t.store.map(own).fog.ops.length, 0, 'fog steps after Reveal everything');
  });

  area.deep('a brush stroke reveals along its path and nowhere else', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    t.gm().webContents.focus();
    await t.key('R');
    // (to the right of the Fog panel, which lies over the left of the map)
    const a = await t.scr(12 * s, 8 * s); const b = await t.scr(20 * s, 8 * s);
    await t.drag(a, b, 14);
    await t.until(() => t.store.map(own).fog.ops.length === 1, 3000, 'the stroke');
    await clear(t, 16 * s, 8 * s, 'the middle of the stroke');
    await clear(t, 12.2 * s, 8 * s, 'its start');
    const r = t.store.map(own).fog.ops[0].r;
    t.ok(await fogAt(t, 16 * s, 8 * s + r + 1.2 * s) > 200, 'beside the stroke it stays covered', r / s);
    t.ok(await fogAt(t, 20 * s + r + 1.5 * s, 8 * s) > 200, 'beyond its end it stays covered');
  });

  area.quick('Stop at walls: the brush opens one side of a wall, a door lets it through once it is open; switched off, the wall counts for nothing. The lasso opens just what was drawn', async (t) => {
    const V = require('../../renderer/vision');
    const m = await ownMap(t); const s = m.grid.size; const shut = () => t.cmd('fog.base', { mapId: own, base: 'cover' });
    // a room from 11 to 21 across and 4 to 12 down, cut in two at 16 by a wall with a door in the middle
    t.handle('wall.add', { mapId: own, segs: [[11, 4, 21, 4], [21, 4, 21, 12], [21, 12, 11, 12], [11, 12, 11, 4], [16, 4, 16, 7], [16, 9, 16, 12]].map((w) => w.map((v) => v * s)) });
    t.handle('wall.add', { mapId: own, segs: [[16 * s, 7 * s, 16 * s, 9 * s]], door: 1 });
    const door = t.store.map(own).walls.find((w) => w.door).id;
    const stroke = async (pts) => { const P = []; for (const [x, y] of pts) P.push(await t.scr(x * s, y * s)); await t.mouse('mouseMove', P[0].x, P[0].y); await t.mouse('mouseDown', P[0].x, P[0].y); for (let i = 1; i < P.length; i++) for (let k = 1; k <= 6; k++) await t.mouse('mouseMove', P[i - 1].x + ((P[i].x - P[i - 1].x) * k) / 6, P[i - 1].y + ((P[i].y - P[i - 1].y) * k) / 6, 'left', { modifiers: ['leftButtonDown'] }); const e = P[P.length - 1]; await t.mouse('mouseUp', e.x, e.y); };
    try {
      t.gm().webContents.focus(); await t.key('R');
      await t.until(() => t.g(`Vision.blockers(Play.view().map).length === 28`), 3000, 'the walls on the GM screen');
      const b0 = await t.g('Play.ui.brushIn'); await t.g(`Play.ui.brushIn = ${3 * s}`);
      // ---------- the brush, along the wall one square away from it
      await stroke([[15, 5.5], [15, 10.5]]);
      await t.until(() => t.store.map(own).fog.ops.length === 1, 3000, 'the stroke');
      t.eq(t.store.map(own).fog.ops[0].shape, 'dabs', 'a stroke cut by walls');
      await clear(t, 15 * s, 8 * s, 'the middle of the stroke'); await clear(t, 15.7 * s, 8 * s, 'right up to the wall');
      t.ok(await fogAt(t, 16.35 * s, 8 * s) > 200, 'behind the closed door it stays covered');
      const seen = require('../../fogpoint').make(t.store.map(own));
      t.eq([seen(15 * s, 8 * s), seen(16.35 * s, 8 * s)], [true, false], 'the phones and the turn order know it the same way');
      { // (audit 25 Dec 2026) the brush's middle a hair from the wall: no dab, not one into the room behind; and a stroke that grows leaves the undo steps' copy alone
        const W = { walls: [{ id: 'a', x1: 5, y1: 0, x2: 5, y2: 10 }], grid: { size: 1 } }; const far = (x) => { const p = V.dab(W, x, 5, 2); return p ? Math.max(...p.filter((v, i) => i % 2 === 0)) : null; };
        t.eq([far(4.9995), far(5)], [null, null], 'right on the wall: nothing'); t.ok(far(4.99) < 5.05 && far(4.99) > 4.9, 'beside it: up to the wall', far(4.99));
        const op = t.store.map(own).fog.ops[0]; const n = op.polys.length; t.handle('fog.stroke', { mapId: own, id: op.id, mode: op.mode, r: op.r, polys: [op.polys[0]] });
        t.eq([op.polys.length, t.store.map(own).fog.ops[0].polys.length], [n, n + 1], 'the stroke grew in a new copy'); t.handle('history.undo', { mapId: own }); t.eq(t.store.map(own).fog.ops[0].polys.length, n, 'Undo: as it was');
      }
      await t.key('Z', ['control']); await t.until(() => t.store.map(own).fog.ops.length === 0, 3000, 'one Undo for the stroke');
      t.handle('wall.update', { mapId: own, id: door, open: true });
      await t.until(() => t.g(`Vision.blockers(Play.view().map).length === 24`), 3000, 'the open door on the GM screen');
      await stroke([[15.6, 7.7], [15.6, 8.3]]);
      await clear(t, 16.35 * s, 8 * s, 'through the open door');
      t.handle('wall.update', { mapId: own, id: door, open: false });
      // ---------- the lasso, from the left half well over the wall
      await shut(); await t.g(`Play.hotRun({ kind: 'fog', ref: 'lasso' })`);
      await stroke([[12, 5], [18, 5], [18, 11], [12, 11], [12, 5.2]]);
      await t.until(() => t.store.map(own).fog.ops.length === 1, 3000, 'the lasso');
      await clear(t, 13 * s, 8 * s, 'inside the lasso');
      const rings = t.store.map(own).fog.ops[0].rings;
      t.eq([V.inRings(rings, 15.8 * s, 8 * s), V.inRings(rings, 16.4 * s, 8 * s), V.inRings(rings, 11.5 * s, 8 * s)], [true, true, false], 'through the wall, nothing outside the line'); t.ok(rings.length === 1, 'one plain shape');
      t.eq(await t.g(`document.querySelectorAll('.sv-areas-svg .room, .sv-areas-svg .draft').length`), 0, 'the outline is gone');
      // ---------- switched off
      const sw = `[...document.querySelectorAll('.fog-pop .ctl-toggle')].find((l) => l.textContent.includes('Stop at walls')).querySelector('input')`;
      t.eq(await t.g(`${sw}.checked`), true, 'on by itself');
      await t.g(`${sw}.click()`); await t.until(() => t.settings.fogWalls === false, 3000, 'the switch');
      await shut(); await t.g(`Play.hotRun({ kind: 'fog', ref: 'brush' })`); await stroke([[15.6, 7.7], [15.6, 8.3]]);
      await clear(t, 16.35 * s, 8 * s, 'the other side of the closed door with the switch off');
      await t.g(`Play.ui.brushIn = ${b0}`);
    } finally {
      await t.g(`ts.settings({ fogWalls: true })`); await t.g(`Play.hotRun({ kind: 'fog', ref: 'brush' })`);
      t.handle('wall.remove', { mapId: own, ids: t.store.map(own).walls.map((w) => w.id) }); await shut(); await t.key('V');
    }
  });

  area.deep('switching fog off shows the whole map on the TV without changing the fog; on again covers it as before', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    await t.cmd('fog.op', { mapId: m.id, mode: 'reveal', shape: 'circle', x: 10 * s, y: 10 * s, r: 2 * s });
    await clear(t, 10 * s, 10 * s, 'the circle');
    const seen = (x, y) => t.t(`(() => { const d = window.__table.debug(); const f = document.querySelector('.tv-layer.shown .sv-fog, .tv-layer.shown canvas.fog, .tv-layer.shown [class*="fog"]'); return f ? getComputedStyle(f).display !== 'none' && getComputedStyle(f).visibility !== 'hidden' && Number(getComputedStyle(f).opacity) > 0.05 : null; })()`);
    await t.until(async () => (await seen()) === true, 4000, 'the fog is drawn on the TV');
    await t.cmd('fog.enabled', { mapId: m.id, enabled: false });
    await t.until(async () => (await seen()) === false, 4000, 'the fog to be taken off the TV');
    t.eq(t.store.map(own).fog.ops.length, 1, 'fog steps while it is off');
    await t.cmd('fog.enabled', { mapId: m.id, enabled: true });
    await t.until(async () => (await seen()) === true, 4000, 'the fog to be back on the TV');
    await covered(t, 16 * s, 4 * s, 'the covered ground');
    t.ok(await fogAt(t, 10 * s, 10 * s) < 30, 'the circle is still clear');
  });

  area.deep('a long fog is folded into one picture after a quiet moment; the TV shows the same fog', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    // 256 small holes in a grid: more steps than the app keeps one by one
    for (let i = 0; i < 256; i++) t.handle('fog.op', { mapId: m.id, mode: 'reveal', shape: 'circle', x: (2 + (i % 16)) * s, y: (1 + Math.floor(i / 16) * 0.75) * s, r: 0.3 * s });
    await t.settle();
    await clear(t, 2 * s, 1 * s, 'the first hole');
    await clear(t, 17 * s, 12.25 * s, 'the last hole');
    const pts = [[2, 1], [9, 4], [17, 12.25], [2.5, 1.375], [9.5, 4.375], [12.5, 6.625], [21, 14]];
    const read = async () => { const out = []; for (const [x, y] of pts) out.push((await fogAt(t, x * s, y * s)) > 128); return out; };
    const before = await read();
    t.eq(before, [false, false, false, true, true, true, true], 'clear holes and covered ground before folding');
    await t.until(() => t.store.map(own).fog.ops.length < 256 && t.store.map(own).fog.ops[0].shape === 'mask', 20000, 'the fog to be folded');
    t.ok(t.store.map(own).fog.ops.length <= 31, 'the newest 30 steps stay, the rest is one picture', t.store.map(own).fog.ops.length);
    await t.sleep(1000);
    t.eq(await read(), before, 'the same holes and ground after folding');
  }, { ms: 60000 });

  // bug hunt MP2 (30 Nov 2026; Glinn: the side it came from)
  area.quick('a token standing exactly on a wall sees the side its step came from, not both', async (t) => {
    const V = require('../../renderer/vision');
    const id = await t.newMap('MP2 (test)', { blank: true });
    try {
      const k = t.store.map(id).grid.size;
      t.handle('fog.enabled', { mapId: id, enabled: false });
      // a room of eight squares with a wall from corner to corner: it runs through the middles of its squares
      t.handle('wall.add', { mapId: id, segs: [[0, 0, 8 * k, 0], [8 * k, 0, 8 * k, 8 * k], [8 * k, 8 * k, 0, 8 * k], [0, 8 * k, 0, 0], [0, 0, 8 * k, 8 * k]] });
      t.handle('vision.update', { mapId: id, on: true });
      const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: 2.5 * k, y: 3.5 * k, size: 1 }).selected;
      t.handle('fx.add', { mapId: id, kind: 'light', preset: 'party', x: 2.5 * k, y: 3.5 * k, bright: 20, dim: 40 });
      t.handle('fx.update', { mapId: id, id: t.store.map(id).fx.find((f) => f.preset === 'party').id, attachTo: tok });
      const sees = () => { const s = V.sights(structuredClone(t.store.map(id)))[0]; return { area: Math.round(V.area(s.pts) / (k * k)), lower: V.inPoly(s.pts, 1 * k, 6 * k), upper: V.inPoly(s.pts, 6 * k, 1 * k) }; };
      t.eq(sees(), { area: 32, lower: true, upper: false }, 'below the wall: its half of the room');
      t.handle('layer.update', { mapId: id, id: tok, x: 2.5 * k, y: 2.5 * k, final: true });
      const L = t.store.map(id).layers.find((l) => l.id === tok);
      t.eq([L.px / k, L.py / k], [2.5, 3.5], 'the token knows where its step began');
      t.eq(sees(), { area: 32, lower: true, upper: false }, 'stepped onto the wall from below: still the lower half only');
      t.handle('layer.update', { mapId: id, id: tok, x: 3.5 * k, y: 2.5 * k, final: true });
      t.eq(sees(), { area: 32, lower: false, upper: true }, 'on, above the wall: the upper half');
      t.handle('layer.update', { mapId: id, id: tok, x: 3.5 * k, y: 3.5 * k, final: true });
      t.eq(sees(), { area: 32, lower: false, upper: true }, 'onto the wall from above: the upper half only');
    } finally { t.handle('map.remove', { id }); await t.settle(); }
  });

  // bug hunt MP1 (30 Nov 2026)
  area.quick('on a dark map the party sees by its own light only while it is lit, and by a bullseye lantern only in its cone', async (t) => {
    const V = require('../../renderer/vision');
    const id = await t.newMap('MP1 (test)', { blank: true });
    try {
      t.handle('light.update', { mapId: id, darkness: 0.9 });
      const k = t.store.map(id).grid.size;
      t.handle('fx.add', { mapId: id, kind: 'light', preset: 'party', x: 12 * k, y: 8 * k, bright: 20, dim: 40 });
      const map = () => structuredClone(t.store.map(id));
      const mine = (m) => { const s = V.sights(m); return s.length === 1 ? (s[0].lit || []) : null; };
      const lit = map();
      t.eq((mine(lit) || []).length, 1, 'lit: one area of light, its own');
      const full = V.area(mine(lit)[0]);
      t.ok(full > 10, 'and it has a size', full);
      const out = map(); out.fx.find((f) => f.preset === 'party').lit = false;
      t.eq(mine(out), [], 'put out: nothing is lit for the party to see');
      const cone = map(); Object.assign(cone.fx.find((f) => f.preset === 'party'), { cone: 60, angle: 0 });
      const a = mine(cone)[0]; const eye = V.eyes(cone)[0];
      t.ok(V.area(a) > full * 0.12 && V.area(a) < full * 0.3, 'a lantern of 60 degrees: about a fifth of the full circle', [V.area(a) / full]);
      t.ok(V.inPoly(a, eye.x + eye.D * 0.6, eye.y) && !V.inPoly(a, eye.x - eye.D * 0.6, eye.y) && !V.inPoly(a, eye.x, eye.y + eye.D * 0.6), 'ahead of it is lit; behind it and beside it is not');
      // carried: it points the way its token faces
      const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: 12.5 * k, y: 8.5 * k, size: 1 }).selected;
      const held = map(); Object.assign(held.fx.find((f) => f.preset === 'party'), { cone: 60, angle: 0, attachTo: tok }); held.layers.find((l) => l.id === tok).rotation = 90;
      const b = mine(held)[0]; const e2 = V.eyes(held)[0];
      t.ok(V.inPoly(b, e2.x, e2.y + e2.D * 0.6) && !V.inPoly(b, e2.x + e2.D * 0.6, e2.y), 'carried by a token turned a quarter: the cone turns with it');
    } finally { t.handle('map.remove', { id }); await t.settle(); }
  });

  // Speed 5 (Open Point WE6, first half): player steps keep the fog small
  area.quick('WE6: on a dark map one player\'s step records only what changed: the other tokens, standing still and seeing the same, add nothing; after the GM covers something they record again', async (t) => {
    const MS = require('../../mapstate'); const V = require('../../renderer/vision');
    const id = await t.newMap('WE6 (test)', { blank: true });
    const M = () => t.store.map(id);
    const k = M().grid.size;
    try {
      t.handle('light.update', { mapId: id, darkness: 0.9 });
      t.handle('fog.enabled', { mapId: id, enabled: true });
      // four player tokens far apart, each seeing for itself, with a candle (light for two squares)
      const at = [[2, 2], [2, 14], [24, 2], [13, 8]];
      const toks = at.map(([x, y]) => t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: (x + 0.5) * k, y: (y + 0.5) * k, size: 1 }).selected);
      for (const tok of toks) t.handle('fx.add', { mapId: id, kind: 'light', preset: 'party', attachTo: tok, carry: 'candle' }); // (a party light on the token: the app takes a player's eye away from a token that is no player's)
      await t.settle();
      const sights = () => M().fog.ops.filter((o) => o.shape === 'sight');
      const eyeOf = (tok) => M().fx.find((x) => x.attachTo === tok && x.preset === 'party').id;
      t.eq([V.eyes(M()).length, V.isDark(M())], [4, true], 'eyes on the map; the map is dark');
      t.ok(toks.every((tok) => sights().some((o) => o.eye === eyeOf(tok))), 'each of them has a record of what it sees', sights().length);
      // twenty steps of the fourth, a square to and fro
      const n0 = sights().length; const s0 = { ...MS.sightStats }; const bytes0 = JSON.stringify(M().fog.ops).length;
      for (let i = 0; i < 20; i++) t.handle('layer.update', { mapId: id, id: toks[3], x: (13.5 + (i % 2 ? 0 : 1)) * k, final: true });
      const made = sights().slice(n0);
      t.eq([made.length, made.every((o) => o.eye === eyeOf(toks[3])), MS.sightStats.made - s0.made, MS.sightStats.same - s0.same], [20, true, 20, 60], 'records for 20 steps: all of the token that stepped; made; left out because they said nothing new');
      t.note('20 steps with four tokens: ' + made.length + ' records, ' + Math.round((JSON.stringify(M().fog.ops).length - bytes0) / 1024) + ' KB more fog (before: 80 records)');
      // every eye's newest record still says what it sees now
      const rnd = (pts) => pts.map((v) => Math.round(v * 100) / 100);
      const walled = V.on(M()); const sig = walled ? V.wallSig(M()) : 'open';
      const right = V.eyes(M()).every((e) => { const o = sights().filter((x) => x.eye === e.id).pop(); const now = V.sight(M(), e, sig, walled); return JSON.stringify([o.pts, o.lit]) === JSON.stringify([rnd(now.pts), now.lit ? now.lit.map(rnd) : null]); });
      t.ok(right, 'the newest record of each token is what it sees now');
      // the GM covers what the first token sees: with the next step it is recorded again (the fog as it always came out)
      t.handle('fog.op', { mapId: id, mode: 'cover', shape: 'circle', x: 2.5 * k, y: 2.5 * k, r: 3 * k });
      const n1 = sights().length;
      t.handle('layer.update', { mapId: id, id: toks[3], x: 14.5 * k, final: true });
      const after = sights().slice(n1).map((o) => o.eye).sort();
      t.eq(after, [eyeOf(toks[3]), ...toks.slice(0, 3).map(eyeOf)].sort(), 'after a cover: every token records what it sees once more');
      const n2 = sights().length;
      t.handle('layer.update', { mapId: id, id: toks[3], x: 13.5 * k, final: true });
      t.eq(sights().slice(n2).map((o) => o.eye), [eyeOf(toks[3])], 'and with the step after that, only the one that stepped again');
      // a token that comes near another: its candle lights what the other sees, so the other records too
      const n3 = sights().length;
      t.handle('layer.update', { mapId: id, id: toks[3], x: 4.5 * k, y: 2.5 * k, final: true });
      const near = sights().slice(n3).map((o) => o.eye);
      t.ok(near.includes(eyeOf(toks[3])) && near.includes(eyeOf(toks[0])) && !near.includes(eyeOf(toks[1])) && !near.includes(eyeOf(toks[2])), 'next to the first token: the two of them record, the two far away do not', near.length);
    } finally {
      for (const l of M().layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: id, id: l.id });
      t.handle('fog.enabled', { mapId: id, enabled: false });
      await t.settle();
    }
  });

  // (1 Jan 2027, Glinn: "see explored rooms, but not the tokens in it", "a way to go to 100%")
  area.quick('explored rooms keep their floor but not the tokens the party does not see: on the TV and in the turn order; the switch shows them, 100 % hides the room', async (t) => {
    const V = require('../../renderer/vision');
    const id = await t.newMap('Out of sight (test)', { tv: true });
    const M = () => t.store.map(id); const k = M().grid.size; const at = (n) => (n + 0.5) * k;
    const shows = (x) => t.t(`(() => { const e = document.querySelector('.tv-layer.shown .sv-token[data-id="${x}"]'); return !!e && e.style.display !== 'none' && !e.getAnimations().some((a) => a.playState === 'running'); })()`);
    const all = async () => [await shows(foe), await shows(near), await shows(hero)];
    const is = (want, what) => t.until(async () => JSON.stringify(await all()) === JSON.stringify(want), 3000, what);
    // a wall across the map: the party left of it; one enemy beside them, one beyond the wall; everything was revealed
    t.handle('wall.add', { mapId: id, segs: [[8 * k, -20 * k, 8 * k, 60 * k]] });
    t.handle('vision.update', { mapId: id, on: true });
    t.handle('fog.base', { mapId: id, base: 'cover' });
    t.handle('fog.op', { mapId: id, mode: 'reveal', shape: 'rect', x: 0, y: 0, w: 20 * k, h: 10 * k });
    const put = (x, y) => t.handle('layer.add', { mapId: id, path: t.pic('tokens', /Goblin/i), role: 'token', x: at(x), y: at(y), size: 1 }).selected;
    const foe = put(11, 4); const near = put(5, 4); const hero = put(3, 4);
    try {
      await is([true, true, true], 'nobody looks: every token on revealed ground shows');
      t.handle('fx.add', { mapId: id, kind: 'light', preset: 'party', attachTo: hero, x: at(3), y: at(4) });
      await is([false, true, true], 'the one beyond the wall is gone from the TV');
      t.ok(await t.g(`(() => { const e = document.querySelector('.sv-token[data-id="${foe}"]'); return !!e && e.style.display !== 'none'; })()`), 'the GM screen still shows it');
      t.handle('vision.update', { mapId: id, toks: true }); await is([true, true, true], 'Tokens out of sight on: it shows');
      t.handle('vision.update', { mapId: id, toks: false }); await is([false, true, true], 'and off: gone again');
      t.eq('toks' in M().vision, false, 'off is how a map is without it');
      // the turn order: not named until seen, named from then on
      t.handle('layer.update', { mapId: id, id: foe, name: 'Vampire Lord', named: true }); t.handle('layer.update', { mapId: id, id: near, name: 'Ogre Chief', named: true });
      const named = async () => { const n = await t.t('JSON.stringify(window.__table.debug().over.init || null)'); return [/Vampire/.test(n), /Ogre/.test(n)]; };
      await t.g('window.ts.cmd("init.start", { roll: true })');
      await t.until(async () => (await named())[1], 4000, 'the enemy in sight to be named in the turn order'); t.eq(await named(), [false, true], 'the one beyond the wall is not');
      // it steps to the party's side: seen
      t.handle('layer.update', { mapId: id, id: foe, x: at(6), final: true }); await is([true, true, true], 'on the party\'s side: it shows');
      await t.until(async () => (await named())[0], 4000, 'seen: named in the turn order');
      t.handle('layer.update', { mapId: id, id: foe, x: at(11), final: true }); await is([false, true, true], 'and back: gone');
      t.eq(await named(), [true, true], 'once seen in this fight it keeps its name');
      // in the dark of the same room, out of the light
      t.handle('light.update', { mapId: id, darkness: 0.9 }); t.handle('fx.update', { mapId: id, id: M().fx.find((f) => f.preset === 'party').id, carry: 'custom', bright: 5, dim: 5, darkvision: 0 });
      await is([false, false, true], 'two squares away in the dark with 5 ft of light: gone');
      t.handle('light.update', { mapId: id, darkness: 0 }); await is([false, true, true], 'bright again: back');
      t.handle('fog.base', { mapId: id, base: 'clear' }); await is([true, true, true], 'after Reveal all every token shows');
      t.handle('vision.update', { mapId: id, dim: 1 }); t.eq([M().vision.dim, V.dimWord(1), V.dimWord(0.9)], [1, 'Hidden', '90% darker'], 'the slider goes to 100 %');
    } finally { t.handle('init.clear', {}); t.handle('map.remove', { id }); await t.settle(); await t.openDemo(); await t.send(); }
  });
};
