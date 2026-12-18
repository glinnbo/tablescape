// Snapshots: saved states of a map, played back with F1 to F8
'use strict';

module.exports = (area) => {
  area.title('Snapshots');
  let own = null;
  area.before(async (K) => { await K.openDemo(); own = await K.newMap('Snapshots (test)', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });

  const M = (t) => t.store.map(own);
  // E7 (open point): the name box comes with what the map shows ("Night, rain, 2 tokens"); a name taken gets (2)
  area.quick('a new snapshot\'s name says what the map shows: its light, its weather, its tokens', async (t) => {
    if (t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.settle(); }
    for (const s of [...(M(t).snaps || [])]) t.handle('snap.remove', { mapId: own, id: s.id });
    t.eq(await t.g(`Play.Snaps.suggestName(Play.state().map, 3)`), 'Snapshot 3', 'nothing on the map: Snapshot 3');
    // night and two tokens (one more, hidden, does not count)
    const g = M(t).grid.size || 1;
    t.handle('light.update', { mapId: own, darkness: 0.74, mood: 'night' });
    const ids = [1, 2, 3].map((i) => t.handle('layer.add', { mapId: own, path: t.pic('tokens'), role: 'token', x: (4 + i * 2) * g, y: 5 * g, size: 1 }).selected);
    t.handle('layer.update', { mapId: own, id: ids[2], hidden: true });
    await t.settle();
    await t.until(async () => (await t.g(`Play.state().map.light.mood`)) === 'night', 3000, 'night on the GM screen');
    const name = await t.g(`Play.Snaps.suggestName(Play.state().map, 3)`);
    t.eq(name, 'Night, 2 tokens', 'the light and the tokens the players see');
    t.handle('snap.save', { mapId: own, name });
    await t.until(() => (M(t).snaps || []).length === 1, 3000, 'the snapshot saved');
    await t.settle(); await t.sleep(300);
    t.eq(await t.g(`Play.Snaps.suggestName(Play.state().map, 4)`), 'Night, 2 tokens (2)', 'the same picture again: (2)');
    for (const s of [...(M(t).snaps || [])]) t.handle('snap.remove', { mapId: own, id: s.id });
    t.handle('layer.removeMany', { mapId: own, ids });
    t.handle('light.update', { mapId: own, darkness: 0, mood: 'day' });
    await t.settle();
  });
  const clean = async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    for (const s of [...(M(t).snaps || [])]) t.handle('snap.remove', { mapId: own, id: s.id });
    for (const f of [...M(t).fx]) t.handle('fx.remove', { mapId: own, id: f.id });
    for (const w of [...M(t).weather.layers]) t.handle('weather.remove', { mapId: own, id: w.id });
    for (const l of M(t).layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    t.handle('light.update', { mapId: own, darkness: 0 });
    await t.settle();
    return M(t);
  };

  area.quick('Save snapshot keeps the map as it is; the Snapshots panel lists it', async (t) => {
    await clean(t);
    const r = await t.cmd('snap.save', { mapId: own, name: 'Day' });
    t.ok(r.ok, 'the snapshot', r);
    t.eq((M(t).snaps || []).map((s) => s.name), ['Day'], 'the map\'s snapshots');
    await t.g(`Play.TB.openPanel('snaps')`);
    await t.until(async () => /Day/.test((await t.g(`document.body.textContent`)) || ''), 3000, 'the snapshot in the panel');
    // YC5: a click on its picture opens the details; it does not play it on the TV
    await t.cmd('light.update', { mapId: own, darkness: 0.6 });
    await t.clickSel('.snap-card .snap-thumb');
    await t.until(() => t.g(`!!document.querySelector('.snap-pop')`), 2000, 'the details to open');
    await t.sleep(400);
    t.near(M(t).light.darkness, 0.6, 0.001, 'the picture did not play the snapshot');
    await t.g(`document.querySelector('.snap-pop .icon-btn[aria-label="Close"]').click()`);
    // YC30: a shaky press on Play (it moved 5 px and became a drag) still plays
    await t.g(`(() => { const card = document.querySelector('.snap-card'); const play = [...card.querySelectorAll('.snap-row button')].find((b) => /Play/.test(b.textContent));
      const r = play.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
      play.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }));
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, clientX: x, clientY: y, dataTransfer: new DataTransfer() }));
      card.dispatchEvent(new DragEvent('dragend', { bubbles: true, clientX: x + 5, clientY: y })); })()`);
    await t.until(() => M(t).light.darkness < 0.001, 3000, 'Play to play the snapshot after a shaky press');
    await t.until(() => t.g(`!!document.querySelector('.modal-back')`), 3000, 'the question about the changed light');
    await t.g(`[...document.querySelectorAll('.modal-back button')].find((b) => b.textContent.trim() === 'Throw them away').click()`);
    await t.until(async () => !(await t.g(`!!document.querySelector('.modal-back')`)), 2000, 'the question to close');
    // YC31: the folded bar dragged by a snapshot chip moves and plays nothing
    await t.cmd('light.update', { mapId: own, darkness: 0.6 });
    await t.g(`document.querySelector('.fp[data-id="snaps"] .fp-fold').click()`);
    await t.until(() => t.g(`!!document.querySelector('.fp.folded[data-id="snaps"] .sc-snap')`), 2000, 'the folded bar with its chip');
    const moved = await t.g(`(async () => { const fp = document.querySelector('.fp[data-id="snaps"]'); const chip = fp.querySelector('.sc-snap');
      const x0 = fp.getBoundingClientRect().left; const r = chip.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
      chip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: x - 60, clientY: y }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: x - 60, clientY: y }));
      fp.querySelector('.fp-head').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((ok) => setTimeout(ok, 50));
      return x0 - fp.getBoundingClientRect().left; })()`);
    t.ok(moved > 20, 'the bar moved', moved);
    await t.sleep(400);
    t.near(M(t).light.darkness, 0.6, 0.001, 'nothing played');
    await t.g(`document.querySelector('.fp[data-id="snaps"] .fp-fold').click()`);
  });

  // YC36 (UX audit, 12 Dec 2026)
  area.quick('YC36: the first snapshot gets the same dialog without transitions; Save with nothing picked adds none; short names', async (t) => {
    await clean(t);
    t.eq(await t.g(`Play.Snaps.transWords({ moment: null, sound: null, music: 'keep', fade: false })`), null, 'nothing picked: no transition words');
    await t.g(`Play.Snaps.save()`);
    await t.until(() => t.g(`!!document.querySelector('.snap-dialog')`), 3000, 'the dialog for the first snapshot');
    t.eq(await t.count('.snap-dialog .st-grid'), 0, 'the first: no transition rows');
    t.ok(await t.count('.snap-dialog .snap-chip'), 'it shows what is kept');
    t.ok(await t.findText('.snap-dialog .btn', 'Just switch'), 'the first has Just switch too, as every snapshot dialog');
    await t.g(`document.querySelector('.snap-dialog .btn.primary').click()`);
    await t.until(() => (M(t).snaps || []).length === 1, 5000, 'the first snapshot saved');
    await t.g(`Play.Snaps.save()`);
    await t.until(() => t.g(`!!document.querySelector('.snap-dialog .st-grid')`), 3000, 'the dialog for the second, with its transition rows');
    await t.g(`document.querySelector('.snap-dialog .btn.primary').click()`);
    await t.until(() => (M(t).snaps || []).length === 2, 5000, 'the second snapshot saved');
    await t.g(`Play.TB.openPanel('snaps')`);
    await t.until(() => t.count('.snap-card'), 3000, 'the cards');
    await t.sleep(300);
    t.eq(await t.g(`document.querySelector('.snap-link:not(.end)').classList.contains('on')`), false, 'no transition between them: "+ Transition"');
    t.ok(await t.findText('.snap-card .snap-more', 'Details'), 'the card says Details');
    t.eq(await t.g(`document.querySelector('.snap-track').scrollWidth <= document.querySelector('.snap-track').clientWidth + 1`), true, 'no sideways scrollbar');
    for (const sn of [...(M(t).snaps || [])]) t.handle('snap.remove', { mapId: own, id: sn.id });
    await t.settle();
  });

  area.deep('F1 and F2 bring back light, weather and effects as they were saved; tokens stay where they are', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    await t.cmd('snap.save', { mapId: own, name: 'Day' });
    await t.cmd('light.update', { mapId: own, darkness: 0.8 });
    await t.cmd('weather.add', { mapId: own, type: 'rain' });
    await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'torch', x: 18 * k, y: 6 * k, r: 1 });
    await t.cmd('snap.save', { mapId: own, name: 'Stormy night' });
    const tok = t.handle('layer.add', { mapId: own, path: t.pic('tokens'), role: 'token', x: 15.5 * k, y: 8.5 * k, size: 1 }).selected;
    t.gm().webContents.focus();
    await t.key('F1');
    await t.until(() => M(t).light.darkness === 0 && M(t).weather.layers.filter((l) => !l.dying).length === 0 && M(t).fx.length === 0, 8000, 'F1 to bring the day back');
    t.ok(M(t).layers.some((l) => l.id === tok), 'the token placed afterwards is still there');
    await t.key('F2');
    await t.until(() => Math.abs(M(t).light.darkness - 0.8) < 0.001 && M(t).weather.layers.some((l) => l.type === 'rain' && !l.dying) && M(t).fx.length === 1, 8000, 'F2 to bring the stormy night back');
    t.ok(M(t).layers.some((l) => l.id === tok), 'the token is still there');
  });

  area.deep('a snapshot can be renamed, saved over and removed; Undo brings a removed one back', async (t) => {
    await clean(t);
    await t.cmd('snap.save', { mapId: own, name: 'One' });
    const id = M(t).snaps[0].id;
    await t.cmd('snap.update', { mapId: own, id, name: 'First' });
    t.eq(M(t).snaps[0].name, 'First', 'the name after renaming');
    await t.cmd('light.update', { mapId: own, darkness: 0.5 });
    const rs = await t.cmd('snap.resave', { mapId: own, id });
    t.ok(rs.ok !== false, 'saving over it', rs);
    t.near(M(t).snaps[0].data.light.darkness, 0.5, 0.001, 'the darkness kept in the snapshot');
    const gone = await t.cmd('snap.remove', { mapId: own, id });
    t.eq((M(t).snaps || []).length, 0, 'snapshots after removing it');
    if (gone.undo) await t.cmd(gone.undo.type, gone.undo.payload); else await t.cmd('snap.restore', { mapId: own });
    t.eq((M(t).snaps || []).length, 1, 'snapshots after Undo');
  });

  area.deep('a key without a snapshot says so and changes nothing', async (t) => {
    await clean(t);
    const r = t.handle('snap.play', { n: 3, mapId: own });
    t.ok(r.ok === false, 'no third snapshot to play', r);
  });

  // Speed 5 (Open Point WE5): does the map still look like its snapshot? Asked without copying its scenery
  area.quick('WE5: a map at its snapshot is compared without copying its scenery; a change shows, taking it back too, and a turned map still matches', async (t) => {
    const MS = require('../../mapstate');
    const m = await clean(t); const k = m.grid.size;
    t.handle('layer.add', { mapId: own, path: t.pic('assets'), role: 'asset', x: 12 * k, y: 6 * k, w: 2 * k });
    t.handle('fx.stroke', { mapId: own, id: 'we5-water', preset: 'water', sid: 's1', r: 1.2 * k, pts: [10 * k, 9 * k, 11 * k, 9 * k, 12 * k, 9.5 * k] });
    t.handle('fx.add', { mapId: own, kind: 'emitter', preset: 'torch', x: 18 * k, y: 6 * k, r: 1 });
    await t.cmd('snap.save', { mapId: own, name: 'As it is' });
    await t.settle();
    const snap = () => M(t).snaps[0];
    const changed = async () => { const st = await t.g('window.ts.state()'); return st.campaign.chapters.flatMap((c) => c.maps).find((x) => x.id === own).snaps[0]; };
    t.eq([M(t).snapAt === snap().id, (await changed()).at, (await changed()).changed], [true, true, false], 'the map stands at its snapshot, unchanged');
    // no copy is made to answer
    const real = global.structuredClone; let copies = 0;
    global.structuredClone = function (...a) { copies++; return real.apply(this, a); };
    let same; const p0 = MS.sceneStats.placed;
    try { same = MS.sceneMatches(M(t), snap().data); } finally { global.structuredClone = real; }
    t.eq([same, copies, MS.sceneStats.placed - p0], [true, 0, 0], 'it matches; copies made to find out; snapshots placed anew');
    // a change shows, and taking it back too
    await t.cmd('light.update', { mapId: own, darkness: 0.5 });
    t.eq((await changed()).changed, true, 'darker: the map no longer looks like its snapshot');
    await t.cmd('light.update', { mapId: own, darkness: 0 });
    t.eq((await changed()).changed, false, 'light again: it does');
    const tok = t.handle('layer.add', { mapId: own, path: t.pic('tokens'), role: 'token', x: 15.5 * k, y: 8.5 * k, size: 1 }).selected;
    t.eq((await changed()).changed, false, 'a token put down is not scenery: still the snapshot');
    const fx = M(t).fx.find((x) => x.preset === 'torch');
    t.handle('fx.update', { mapId: own, id: fx.id, x: fx.x + k });
    t.eq((await changed()).changed, true, 'a torch moved by a square: changed');
    t.handle('fx.update', { mapId: own, id: fx.id, x: fx.x - k });
    t.eq((await changed()).changed, false, 'and moved back: the snapshot again');
    // the map turned with everything on it: the snapshot is placed on the turned map and still matches
    const geo = await t.g(`(() => { const v = Play.view(); const p = v.bgPlacement(); const r = v.tableRectInMap(); return { p, r }; })()`);
    const piv = { x: geo.r.x + geo.r.w / 2, y: geo.r.y + geo.r.h / 2 }; const cen = { x: geo.p.x + geo.p.w / 2, y: geo.p.y + geo.p.h / 2 };
    const rot0 = M(t).bg.rotation || 0;
    try {
      t.handle('bg.turn', { mapId: own, to: rot0 + 90, mode: 'all', pivot: piv, center: cen });
      const p1 = MS.sceneStats.placed;
      t.eq([(await changed()).changed, MS.sceneStats.placed - p1 >= 1], [false, true], 'turned by a quarter: still the snapshot, found by placing it on the turned map');
    } finally {
      t.handle('bg.turn', { mapId: own, to: rot0, mode: 'all', pivot: piv, center: cen });
      t.handle('layer.remove', { mapId: own, id: tok });
      for (const l of M(t).layers.filter((x) => x.role === 'asset')) t.handle('layer.remove', { mapId: own, id: l.id });
    }
  });

  // 29 Nov 2026 (Glinn): a snapshot that comes in with a screen effect: the effect has its pictures from its first moment
  area.deep('a snapshot that comes in with Frost: the effect\'s pictures are there before it starts, and it plays on the TV', async (t) => {
    await clean(t);
    await t.cmd('snap.save', { mapId: own, name: 'Plain' });
    await t.cmd('light.update', { mapId: own, darkness: 0.4 });
    const r = await t.cmd('snap.save', { mapId: own, name: 'Cold', trans: { moment: 'frost' } });
    const id = (r && r.id) || M(t).snaps[M(t).snaps.length - 1].id;
    t.eq((M(t).snaps.find((x) => x.id === id).trans || {}).moment, 'frost', 'the snapshot comes in with Frost');
    await t.cmd('snap.play', { id: M(t).snaps[0].id });
    const p = await t.until(async () => { const x = (await t.tvDebug()).momentPics; return x && x.asked > 0 && x.ready === x.asked && x; }, 10000, 'the effects\' pictures on the TV');
    t.ok(p.ready >= 17, 'loaded and decoded ahead', p);
    await t.cmd('snap.play', { id });
    await t.until(() => t.state.moments.some((m) => m.id === 'frost' && !m.stop), 4000, 'Frost to start with the snapshot');
    await t.until(async () => ((await t.tvDebug()).moments.drawn || []).includes('frost'), 5000, 'Frost on the TV');
    t.near(M(t).light.darkness, 0.4, 0.001, 'and the snapshot\'s light is back');
    await t.cmd('moment.stop', {});
  });
};
