// Walls, doors and line of sight
'use strict';

module.exports = (area) => {
  area.title('Walls, doors and line of sight');
  let own = null; let k = 1; let door = null; let party = null;
  const M = (t) => t.store.map(own);
  // one wall down the map at 12 squares from the left, with a door in the middle; the party stands to the left of it
  area.before(async (K) => {
    await K.openDemo();
    own = await K.newMap('Walls (test)', { tv: true });
    k = K.store.map(own).grid.size;
    K.handle('wall.add', { mapId: own, segs: [[12 * k, 1 * k, 12 * k, 7 * k]] });
    K.handle('wall.add', { mapId: own, segs: [[12 * k, 7 * k, 12 * k, 9 * k]], door: 1 });
    K.handle('wall.add', { mapId: own, segs: [[12 * k, 9 * k, 12 * k, 15 * k]] });
    door = K.store.map(own).walls.find((w) => w.door);
    K.handle('fx.add', { mapId: own, kind: 'light', preset: 'party', x: 8.5 * k, y: 8.5 * k, r: 6 * k });
    party = K.store.map(own).fx.find((f) => f.preset === 'party');
    K.handle('vision.update', { mapId: own, on: true });
    K.handle('fog.base', { mapId: own, base: 'cover' });
    await K.settle();
    await K.sleep(1200);
  });

  const sees = (t, x, y) => t.t(`window.__table.sees(${x * k}, ${y * k})`);
  const fogAt = (t, x, y) => t.t(`window.__table.fogAt(${x * k}, ${y * k})`);
  const shut = async (t) => { await t.cmd('wall.door', { mapId: own, id: door.id, open: false }); await t.sleep(500); };

  area.quick('the map has its walls, a door and the party', async (t) => {
    t.eq(M(t).walls.length, 3, 'walls on the map');
    t.ok(door && !door.open, 'a closed door', door);
    t.ok(party, 'the party marker', M(t).fx.map((f) => f.preset));
    t.eq(M(t).vision.on, true, 'line of sight is on');
  });

  // YT16 (UX audit, 12 Dec 2026): the undo arrow names a wall and a door, not "Last change"
  area.quick('YT16: Undo says Walls for a wall and Door for a door', async (t) => {
    const last = () => t.store.history(own).ul.slice(-1)[0];
    await t.cmd('wall.add', { mapId: own, segs: [[20 * k, 1 * k, 20 * k, 3 * k]] });
    t.eq(last(), 'Walls', 'a wall drawn: Walls');
    await t.cmd('wall.door', { mapId: own, id: door.id, open: true });
    t.eq(last(), 'Door', 'a door opened: Door');
    await t.cmd('history.undo', { mapId: own }); await t.cmd('history.undo', { mapId: own });
    await shut(t);
  });

  // (1 Jan 2027) a locked door: shut, no switch opens it, only the GM on purpose
  area.quick('a door can be locked: it shuts, a switch does not open it, its mark asks first; Unlock and a plain open free it', async (t) => {
    const D = () => M(t).walls.find((w) => w.id === door.id); const ask = () => t.g(`(document.querySelector('.door-ask') || {}).textContent || null`);
    await t.cmd('wall.door', { mapId: own, id: door.id, open: true });
    await t.cmd('wall.update', { mapId: own, id: door.id, locked: true });
    t.eq([D().open, D().locked], [false, true], 'locked: an open door shuts');
    const r = await t.cmd('wall.door', { mapId: own, id: door.id });
    t.eq([r.ok, D().open], [false, false], 'the hotbar and other switches do not open it');
    t.eq(require('../../mapstate').normalize(JSON.parse(JSON.stringify(M(t)))).walls.find((w) => w.id === door.id).locked, true, 'it is saved with the map');
    t.gm().webContents.focus(); await t.key('V');
    await t.until(() => t.rect(`.sv-door.locked[data-id="${door.id}"]`), 4000, 'its mark shows it');
    await t.clickSel(`.sv-door[data-id="${door.id}"]`); await t.sleep(200);
    t.ok(/Locked/.test(await ask() || ''), 'a click says so', await ask());
    await t.clickText('.door-ask button', 'Unlock'); await t.until(() => !D().locked, 2000, 'unlocked');
    t.eq(D().open, false, 'unlocked, still shut');
    await t.clickSel(`.sv-door[data-id="${door.id}"]`); await t.sleep(200);
    await t.clickText('.door-ask button', 'Lock'); await t.until(() => D().locked, 2000, 'locked from the question');
    await t.clickSel(`.sv-door[data-id="${door.id}"]`); await t.sleep(200); await t.key('Y');
    await t.until(() => D().open, 2000, 'Y opens it'); t.ok(!D().locked, 'and it is no longer locked');
    await t.cmd('wall.update', { mapId: own, id: door.id, locked: true }); await t.cmd('wall.update', { mapId: own, id: door.id, door: 0 });
    t.ok(!('locked' in D()), 'made a wall: no lock left');
    await t.cmd('wall.update', { mapId: own, id: door.id, door: 1 }); await shut(t);
  });

  // YC9 (UX audit, 12 Dec 2026): walls from a file added to the walls drawn by hand, or in their place
  area.quick('YC9: walls from a file are added to the walls there are (the grid stays), or replace them; Undo takes either back', async (t) => {
    const fsx = require('fs'); const pathx = require('path'); const os = require('os');
    const file = pathx.join(os.tmpdir(), `ts-yc9-${process.pid}.dd2vtt`);
    fsx.writeFileSync(file, JSON.stringify({ format: 0.3, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 12, y: 8 }, pixels_per_grid: 70 },
      line_of_sight: [[{ x: 1, y: 1 }, { x: 6, y: 1 }], [{ x: 8, y: 2 }, { x: 8, y: 6 }]], portals: [], lights: [] }));
    try {
      const n0 = M(t).walls.length; const g0 = JSON.stringify(M(t).grid);
      const a = t.handle('walls.load', { mapId: own, path: file, add: true }); await t.settle();
      t.ok(a.ok, 'loaded', a);
      t.eq(M(t).walls.length, n0 + 2, 'Add to them: the walls there were and the file\'s two');
      t.eq(JSON.stringify(M(t).grid), g0, 'and the grid stays');
      t.handle('history.undo', { mapId: own }); await t.settle();
      t.eq(M(t).walls.length, n0, 'Undo: the walls as they were');
      const r = t.handle('walls.load', { mapId: own, path: file }); await t.settle();
      t.eq(M(t).walls.length, 2, 'Replace them: only the file\'s walls');
      t.ok(!/grid/.test(r.label) || JSON.stringify(M(t).grid) !== g0, 'the toast names the grid only when it changed', r.label);
      t.handle('history.undo', { mapId: own }); await t.settle();
      t.eq(M(t).walls.length, n0, 'Undo: the walls as they were');
      t.eq(JSON.stringify(M(t).grid), g0, 'and the grid');
    } finally { try { fsx.unlinkSync(file); } catch {} }
  });

  // YC28 (UX audit, 12 Dec 2026): a walls file with no walls leaves the map's walls alone and says so
  area.quick('YC28: a walls file with no walls changes nothing and says the file has none', async (t) => {
    const fsx = require('fs'); const pathx = require('path'); const os = require('os');
    const file = pathx.join(os.tmpdir(), `ts-yc28-${process.pid}.dd2vtt`);
    fsx.writeFileSync(file, JSON.stringify({ format: 0.3, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 12, y: 8 }, pixels_per_grid: 70 }, line_of_sight: [], portals: [], lights: [] }));
    try {
      const n0 = M(t).walls.length;
      const r = t.handle('walls.load', { mapId: own, path: file }); await t.settle();
      t.ok(r && !r.ok && /no walls/.test(r.error || ''), 'not loaded, the file has no walls', r);
      t.eq(M(t).walls.length, n0, 'the walls stay');
    } finally { try { fsx.unlinkSync(file); } catch {} }
  });

  // (Glinn 25 Dec 2026: of two "Cellar" the first always came, a scene without a name brought the menu again)
  area.quick('A Foundry file with scenes of one name or none: each has its number in the menu, and the one picked is loaded', async (t) => {
    const fsx = require('fs'); const pathx = require('path'); const os = require('os');
    const file = pathx.join(os.tmpdir(), `ts-scenes-${process.pid}.json`);
    const scene = (name, n) => ({ name, width: 1200, height: 800, grid: 100, padding: 0, walls: Array.from({ length: n }, (_, i) => ({ c: [100, 100 * (i + 1), 900, 100 * (i + 1)] })) });
    fsx.writeFileSync(file, JSON.stringify([scene('Cellar', 2), scene('Cellar', 5), scene(undefined, 3), scene('', 4), scene('Attic', 1)]));
    try {
      const n0 = M(t).walls.length;
      const r = t.handle('walls.load', { mapId: own, path: file });
      t.eq((r.choose || []).map((x) => x.name), ['Cellar 1', 'Cellar 2', 'Scene 1', 'Scene 2', 'Attic'], 'the menu: equal names with a number, a single one as it is');
      for (const [i, n] of [[1, 5], [0, 2], [3, 4]]) {
        const a = t.handle('walls.load', { mapId: own, path: file, scene: r.choose[i].at }); await t.settle();
        t.eq([!!a.ok, M(t).walls.length], [true, n], `${r.choose[i].name}: its own walls`, a);
        t.handle('history.undo', { mapId: own }); await t.settle();
      }
      t.eq(M(t).walls.length, n0, 'Undo: the walls as they were');
    } finally { try { fsx.unlinkSync(file); } catch {} }
  });
  area.quick('A walls file that starts with a byte order mark is read (Universal VTT and Foundry)', async (t) => {
    const W = require('../../walls-import'); const fsx = require('fs'); const pathx = require('path'); const os = require('os'); const at = (e) => pathx.join(os.tmpdir(), `ts-bom-${process.pid}${e}`);
    const one = { name: 'Inn', width: 1200, height: 800, grid: 100, padding: 0, walls: [{ c: [100, 100, 900, 100] }] };
    fsx.writeFileSync(at('.dd2vtt'), `\uFEFF${JSON.stringify({ resolution: { map_size: { x: 12, y: 8 } }, line_of_sight: [[{ x: 1, y: 1 }, { x: 6, y: 1 }]] })}`);
    fsx.writeFileSync(at('.json'), `\uFEFF${JSON.stringify(one)}`); fsx.writeFileSync(at('.db'), `\uFEFF${JSON.stringify(one)}\n${JSON.stringify({ ...one, name: 'Yard' })}\n`);
    try {
      t.eq([W.vttBoth(at('.dd2vtt')).neutral.walls.length, W.read(at('.dd2vtt')).walls.length, W.read(at('.json')).walls.length], [1, 1, 1], 'their walls');
      t.eq(W.read(at('.db')).choose.map((x) => x.name), ['Inn', 'Yard'], 'and the first scene of a compendium');
    } finally { for (const e of ['.dd2vtt', '.json', '.db']) try { fsx.unlinkSync(at(e)); } catch {} }
  });

  // bug hunt DR6 (30 Nov 2026)
  // YH5 (audit 12 Dec 2026): on a drawn map a sight wall removed or moved in Walls stays so when Draw paints the map anew
  area.quick('a drawn map: a drawn sight wall removed or moved by hand stays so after the next picture; Undo and a cleared drawing bring it back', async (t) => {
    const ms = require('../../mapstate');
    const m = ms.normalize({ name: 'drawn', grid: { size: 1 }, os: { items: [] } });
    const list = [['top', [0, 0, 10, 0]], ['left', [0, 0, 0, 10]], ['right', [10, 0, 10, 10]]];
    const walls = () => ms.apply(m, 'os.result', { walls: list.map(([key, c]) => ({ key, c })) }, () => ({}));
    walls();
    const wid = (key) => (m.walls.find((w) => w.os === key) || {}).id;
    const h = new ms.History();
    h.before(m, null, 'wall.remove'); ms.apply(m, 'wall.remove', { id: wid('left') });
    const right = wid('right'); ms.apply(m, 'wall.update', { id: right, x1: 11, x2: 11 });
    walls();
    t.eq([m.walls.length, !!wid('top'), !wid('left'), m.walls.filter((w) => w.id === right).map((w) => [w.x1, !!w.os])], [2, true, true, [[11, false]]], 'after the next picture: the removed one is still gone, the moved one is his own where he put it', m.walls);
    h.step(m, 'undo'); walls();
    t.ok(!!wid('left'), 'Undo: the drawn wall is back', m.walls);
    ms.apply(m, 'wall.remove', { id: wid('top') }); ms.apply(m, 'os.add', { item: { kind: 'area', shape: 'rect', pts: [[0, 0], [2, 2]] } }); ms.apply(m, 'os.clear', {}); walls();
    t.ok(!!wid('top') && !m.os.cut, 'a cleared drawing starts again: its walls come from the drawing', m.os);
  });

  area.quick('a wall whose corner is dragged onto its other corner is gone, not a wall of no length', async (t) => {
    t.handle('wall.add', { mapId: own, segs: [[20 * k, 4 * k, 24 * k, 4 * k], [24 * k, 4 * k, 24 * k, 8 * k]] });
    const [a, b] = M(t).walls.slice(-2);
    const n0 = M(t).walls.length;
    // the corner the two share is dragged onto the first wall's other end
    t.handle('wall.many', { mapId: own, patches: [{ id: a.id, x2: 20 * k, y2: 4 * k }, { id: b.id, x1: 20 * k, y1: 4 * k }] });
    t.eq(M(t).walls.length, n0 - 1, 'one wall fewer');
    t.ok(!M(t).walls.some((w) => w.id === a.id) && M(t).walls.every((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 0.01), 'no wall of no length is left');
    t.handle('wall.remove', { mapId: own, ids: [b.id] });
    await t.settle();
  });

  // bug hunt SV9 (30 Nov 2026)
  area.quick('a door put into a wall that came with the picture: its pieces still belong to the picture', async (t) => {
    t.handle('wall.add', { mapId: own, segs: [[20 * k, 2 * k, 26 * k, 2 * k]] });
    const w = M(t).walls[M(t).walls.length - 1];
    w.file = true; // (as a wall from a walls file is marked)
    const n0 = M(t).walls.length;
    const r = t.handle('wall.split', { mapId: own, id: w.id, t0: 0.4, t1: 0.6, door: 1 });
    const parts = M(t).walls.slice(-3);
    t.ok(r.ok !== false && M(t).walls.length === n0 + 2 && parts.filter((x) => x.door).length === 1, 'the wall is two walls and a door now', parts);
    t.eq(parts.map((x) => !!x.file), [true, true, true], 'each piece is the picture\'s');
    t.handle('history.undo', { mapId: own });
    t.handle('wall.remove', { mapId: own, id: w.id });
    await t.settle();
  });

  area.quick('W opens Walls with its modes', async (t) => {
    t.gm().webContents.focus();
    await t.key('W');
    t.eq(await t.tool(), 'walls', 'the tool after W');
    t.eq(await t.popTitle(), 'Walls and doors', 'the panel after W');
    const modes = await t.count('#pop .wl-modes .seg-btn, #pop .wl-modes button');
    t.ok(modes >= 4, 'the ways to draw walls', modes);
  });

  area.quick('Walls → Kind: the button clicked lights up at once (Beta 3.1)', async (t) => {
    t.gm().webContents.focus();
    if ((await t.tool()) !== 'walls') await t.key('W');
    await t.until(() => t.popTitle(), 3000, 'the Walls panel');
    const lit = () => t.g(`[...document.querySelectorAll('#pop .wl-kinds .tile.on')].map((b) => b.dataset.v)`); // (Beta 3.61: three tiles)
    for (const kind of ['invisible', 'window', 'wall']) {
      await t.g(`document.querySelector('#pop .wl-kinds .tile[data-v="${kind}"]').click()`);
      const on = await lit();
      t.ok(on.includes(kind), `${kind} is lit right after the click`, on);
      t.ok(!['invisible', 'window', 'wall'].filter((x) => x !== kind).some((x) => on.includes(x)), 'and only that kind', on);
    }
  });

  area.quick('YC10: Edit, click a wall, click Window in the panel: it is a window; the bin removes it', async (t) => {
    t.gm().webContents.focus();
    if ((await t.tool()) !== 'walls') await t.key('W');
    await t.g(`Play.ui.walls.mode = 'edit'; Play.openPop('walls')`);
    await t.until(() => t.popTitle(), 3000, 'the Walls panel');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .wl-sel-kinds .tile')].every((b) => b.disabled)`), true, 'nothing picked: the Kind stays, greyed (YC34)');
    const top = M(t).walls.find((w) => !w.door && w.y1 < 2 * k);
    const q = await t.scr(12 * k, 4 * k); await t.click(q.x, q.y);
    await t.until(() => t.g(`!document.querySelector('#pop .wl-sel-kinds .tile').disabled`), 3000, 'the picked wall\'s Kind');
    await t.g(`document.querySelector('#pop .wl-sel-kinds .tile[data-v="window"]').click()`);
    await t.until(() => M(t).walls.find((w) => w.id === top.id).kind === 'window', 3000, 'the wall to be a window');
    await t.until(() => t.g(`document.querySelector('#pop .wl-sel-kinds .tile[data-v="window"]').classList.contains('on')`), 3000, 'Window lit');
    await t.cmd('wall.update', { mapId: own, id: top.id, kind: null });
    const n0 = M(t).walls.length;
    await t.g(`document.querySelector('#pop .wl-sel-bin').click()`);
    await t.until(() => M(t).walls.length === n0 - 1, 3000, 'the bin to remove the wall');
    t.handle('history.undo', { mapId: own }); await t.settle();
    t.eq(M(t).walls.length, n0, 'Undo brings it back');
    await t.g(`Play.ui.walls.mode = 'wall'`);
    await t.key('Escape');
  });

  // YC34 (UX audit, 12 Dec 2026)
  area.quick('YC34: W cycles Walls, Room, Door, Edit and never into Erase; Esc lets go of a picked wall first; arrows nudge it', async (t) => {
    t.gm().webContents.focus();
    if ((await t.tool()) !== 'walls') await t.key('W');
    await t.g(`Play.ui.walls.mode = 'wall'`);
    const seen = [];
    for (let i = 0; i < 5; i++) { await t.key('W'); seen.push(await t.g('Play.ui.walls.mode')); }
    t.ok(!seen.includes('erase'), 'W five times: never Erase', seen);
    t.eq(seen.slice(0, 4), ['room', 'door', 'edit', 'wall'], 'the four in order', seen);
    await t.g(`Play.ui.walls.mode = 'edit'; Play.openPop('walls')`);
    await t.until(() => t.popTitle(), 3000, 'the Walls panel');
    const q = await t.scr(12 * k, 4 * k); await t.click(q.x, q.y);
    await t.until(() => t.g(`Play.ui.walls.sel`), 3000, 'the wall picked');
    const sel = await t.g('Play.ui.walls.sel');
    const before = { ...M(t).walls.find((w) => w.id === sel) }; // (a copy: the store's wall changes in place)
    await t.key('Right');
    await t.until(() => Math.abs(M(t).walls.find((w) => w.id === sel).x1 - before.x1 - k / 2) < 1e-3, 3000, 'the wall half a square to the right');
    t.handle('history.undo', { mapId: own }); await t.settle();
    t.eq(M(t).walls.find((w) => w.id === sel).x1, before.x1, 'Undo puts it back');
    await t.key('Escape');
    t.eq(await t.g('Play.ui.walls.sel'), null, 'Esc lets go of the wall');
    t.ok(await t.popTitle(), 'and the panel stays open');
    await t.g(`Play.ui.walls.mode = 'wall'`);
    await t.key('Escape');
  });

  // (audit 25 Dec 2026) a pointer event counts no clicks: the line stayed in hand, and the next click drew one more wall
  area.quick('a double-click ends a line of walls', async (t) => {
    t.gm().webContents.focus();
    if ((await t.tool()) !== 'walls') await t.key('W');
    await t.g(`Play.ui.walls.mode = 'wall'`);
    const n0 = M(t).walls.length;
    const a = await t.scr(20 * k, 3 * k); const b = await t.scr(20 * k, 6 * k);
    await t.click(a.x, a.y); await t.sleep(500);
    t.ok(await t.g('!!Play.ui.walls.chain'), 'one click: a line in hand');
    await t.click(b.x, b.y); await t.click(b.x, b.y);
    await t.until(() => M(t).walls.length === n0 + 1, 3000, 'one wall');
    t.eq(await t.g('Play.ui.walls.chain'), null, 'and no line in hand');
    t.handle('history.undo', { mapId: own }); await t.settle();
    t.eq(M(t).walls.length, n0, 'Undo takes it back');
    await t.key('Escape');
  });

  // YC29 (UX audit, 12 Dec 2026)
  area.quick('YC29: Erase on a door leaves a closed wall, not a hole; Undo brings the door back', async (t) => {
    t.gm().webContents.focus();
    if ((await t.tool()) !== 'walls') await t.key('W');
    await t.g(`Play.ui.walls.mode = 'erase'`);
    const n0 = M(t).walls.length;
    const q = await t.scr(12 * k, 8 * k); await t.click(q.x, q.y);
    await t.until(() => !(M(t).walls.find((w) => w.id === door.id) || {}).door, 3000, 'the door to be a wall');
    t.eq(M(t).walls.length, n0, 'the segment stays, as a wall');
    t.handle('history.undo', { mapId: own }); await t.settle();
    t.eq((M(t).walls.find((w) => w.id === door.id) || {}).door, 1, 'Undo: the door is back');
    await t.g(`Play.ui.walls.mode = 'wall'`);
  });

  area.quick('a window opens and closes like a door: open the party sees through it, closed not; never shown on the TV (Beta 3.1)', async (t) => {
    await shut(t);
    const top = M(t).walls.find((w) => !w.door && w.y1 < 2 * k); // the wall above the door becomes a window
    await t.cmd('wall.update', { mapId: own, id: top.id, kind: 'window' });
    await t.until(() => sees(t, 16.5, 4.5), 6000, 'the party to see through the window');
    t.eq(await t.t(`document.querySelector('.sv-glass') ? document.querySelector('.sv-glass').childElementCount : 0`), 0, 'no line of glass on the TV');
    t.gm().webContents.focus();
    await t.key('V'); // a Play tool: doors and windows show their markers
    await t.until(() => t.rect(`.sv-door.win[data-id="${top.id}"]`), 4000, 'the window icon on your screen');
    const r = await t.cmd('wall.door', { mapId: own, id: top.id });
    t.ok(r && /Window closed/.test(r.label || ''), 'the window is closed', r);
    await t.until(async () => !(await sees(t, 16.5, 4.5)), 6000, 'the closed window to block the view');
    t.ok(M(t).walls.find((w) => w.id === top.id).shut, 'it is stored as closed');
    await t.cmd('wall.door', { mapId: own, id: top.id, open: true });
    await t.until(() => sees(t, 16.5, 4.5), 6000, 'the open window to let the view through again');
    await t.cmd('wall.update', { mapId: own, id: top.id, kind: null });
    await t.until(async () => !(await sees(t, 16.5, 4.5)), 6000, 'a wall again');
    await t.cmd('fog.base', { mapId: own, base: 'cover' }); // what the party saw through the window is covered again for the next checks
    await t.sleep(600);
  });

  area.quick('a see-through door: shut, the party sees through it and nobody walks through; its menu makes it solid again; the door kind in the panel; a secret one is never see-through', async (t) => {
    await shut(t); const d = M(t).walls.find((w) => w.door); const { id } = d; const now = () => M(t).walls.find((w) => w.id === id);
    await t.until(async () => !(await sees(t, 16.5, 8.5)), 6000, 'the shut door to block the view');
    await t.cmd('wall.update', { mapId: own, id, thru: true }); await t.until(() => sees(t, 16.5, 8.5), 6000, 'the party to see through the grid');
    t.eq([now().open, now().thru], [false, true], 'it is shut all the same');
    const V = require('../../renderer/vision.js'); const has = (s) => { for (let i = 0; i < s.length; i += 4) if (Math.hypot(s[i] - d.x1, s[i + 1] - d.y1, s[i + 2] - d.x2, s[i + 3] - d.y2) < 1e-6) return true; return false; };
    t.eq([has(V.blockers(M(t))), has(V.movers(M(t)))], [false, true], 'it stops feet, not sight');
    await t.cmd('wall.update', { mapId: own, id, door: 2 }); t.eq(now().thru, undefined, 'made secret: a wall to the eye'); await t.cmd('wall.update', { mapId: own, id, door: 1 });
    await t.until(async () => !(await sees(t, 16.5, 8.5)), 6000, 'solid again');
    const n = M(t).walls.length; await t.cmd('wall.add', { mapId: own, segs: [[1, 1, 2, 1]], door: 1, thru: true }); const a = M(t).walls[n]; t.eq([a.door, a.thru], [1, true], 'a new one'); await t.cmd('wall.remove', { mapId: own, id: a.id });
    { const W = require('../../walls-import.js'); const fsx = require('fs'); const f = require('path').join(require('os').tmpdir(), `ts-thru-${process.pid}.json`); const w = (y, more) => ({ c: [100, y, 200, y], ...more });
      fsx.writeFileSync(f, JSON.stringify({ name: 'Inn', width: 1200, height: 800, grid: 100, padding: 0, walls: [w(100, { door: 1, sight: 0, move: 20 }), w(200, { door: 1, sight: 20, move: 20 }), w(300, { door: 0, sight: 0, move: 20 }), w(400, { door: 1, sight: 0, move: 0 })] }));
      try { t.eq(W.read(f).walls.map((q) => [q[4], q[6] || 0]), [[1, 1], [1, 0]], 'a Foundry door that stops feet and no sight comes in see-through'); } finally { fsx.unlinkSync(f); } }
    await t.cmd('fog.base', { mapId: own, base: 'cover' }); await t.sleep(600);
  });

  area.deep('the party sees its own side of the wall and not what lies behind it', async (t) => {
    await shut(t);
    await t.until(() => sees(t, 9.5, 8.5), 6000, 'the party to see beside itself');
    t.eq(await sees(t, 6.5, 5.5), true, 'a point on its side');
    t.eq(await sees(t, 16.5, 4.5), false, 'a point behind the wall');
    t.eq(await sees(t, 16.5, 8.5), false, 'a point behind the closed door');
  });

  area.deep('what the party sees is revealed on the TV; behind the wall stays covered', async (t) => {
    await shut(t);
    await t.until(async () => (await fogAt(t, 9.5, 8.5)) < 60, 8000, 'the ground beside the party to be revealed');
    t.ok(await fogAt(t, 16.5, 4.5) > 200, 'behind the wall it stays covered', await fogAt(t, 16.5, 4.5));
    t.ok(await fogAt(t, 16.5, 8.5) > 200, 'behind the closed door it stays covered', await fogAt(t, 16.5, 8.5));
  });

  area.deep('opening the door lets the party see through it, and only through it', async (t) => {
    await shut(t);
    await t.cmd('wall.door', { mapId: own, id: door.id, open: true });
    await t.until(() => sees(t, 16.5, 8.5), 6000, 'the party to see through the open door');
    t.eq(await sees(t, 16.5, 3.5), false, 'the wall beside the door still blocks');
    await t.until(async () => (await fogAt(t, 15.5, 8.5)) < 60, 8000, 'the ground behind the door to be revealed');
    await shut(t);
    await t.until(async () => !(await sees(t, 16.5, 8.5)), 6000, 'the closed door to block again');
    t.ok(await fogAt(t, 15.5, 8.5) < 230, 'what was seen stays explored', await fogAt(t, 15.5, 8.5));
  });

  area.deep('a light does not shine through a wall: the same spot is lit from its own side and dark from the other', async (t) => {
    await shut(t);
    // a spot the party can see, out of reach of its own light; a torch four squares from it, first behind the wall, then on its side
    const W = [10.5, 1.6];
    await t.cmd('fog.enabled', { mapId: own, enabled: false });
    await t.cmd('light.update', { mapId: own, darkness: 0.95 });
    const dark = async (x, y) => { const p = await t.t(`window.__table.probeMap('light', ${x * k}, ${y * k})`); return p ? p[3] : null; };
    await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: 14.5 * k, y: 1.6 * k, r: 5 * k });
    const torch = M(t).fx.find((f) => f.preset === 'torch');
    await t.until(async () => (await dark(22, 13)) > 200, 15000, 'the darkness on the TV');
    await t.sleep(800);
    const behind = await dark(W[0], W[1]);
    await t.cmd('fx.update', { mapId: own, id: torch.id, x: 6.5 * k, y: 1.6 * k, final: true });
    const lit = await t.until(async () => { const v = await dark(W[0], W[1]); return v < behind - 60 && v + 1; }, 8000, `the spot to be lit from its own side (behind the wall it was ${behind})`);
    t.ok(behind > 150, 'with the torch behind the wall the spot is dark', [behind, lit - 1]);
    await t.cmd('fx.remove', { mapId: own, id: torch.id });
    await t.cmd('light.update', { mapId: own, darkness: 0 });
    await t.cmd('fog.enabled', { mapId: own, enabled: true });
  }, { ms: 60000 });

  area.deep('a door can be put into a wall, and a wall removed; Undo brings it back', async (t) => {
    const n0 = M(t).walls.length;
    const w = M(t).walls.find((x) => !x.door);
    const r = await t.cmd('wall.add', { mapId: own, segs: [[2 * k, 12 * k, 6 * k, 12 * k]] });
    t.eq(M(t).walls.length, n0 + 1, 'walls after adding one');
    const added = M(t).walls[M(t).walls.length - 1];
    await t.cmd('wall.remove', { mapId: own, id: added.id });
    t.eq(M(t).walls.length, n0, 'walls after removing it');
    await t.cmd('history.undo');
    t.eq(M(t).walls.length, n0 + 1, 'walls after Undo');
    await t.cmd('wall.remove', { mapId: own, id: M(t).walls[M(t).walls.length - 1].id });
    t.ok(w && r, 'done');
  });

  // (Glinn, 5 Dec 2026) the marker's sheet, like a token's: light, darkvision and the grid lock as chips; the Party
  // panel with its six lights in one row; a new party is not locked to the grid
  area.quick('5 Dec 2026: a click on the party marker in Select opens its sheet, a drag shuts it; the Party panel: the lights in one row, a new party unlocked', async (t) => {
    await t.key('V');
    await t.clickSel(`.sv-handle.party[data-id="${party.id}"]`);
    await t.until(() => t.g(`!!document.querySelector('#token-sheet.on .ts-p-light')`), 3000, "the marker's sheet");
    t.eq(await t.g(`document.querySelector('#token-sheet .ts-namebtn b').textContent`), 'Party', 'its name');
    t.ok(await t.g(`!!document.querySelector('#token-sheet .ts-name .ts-hide')`), 'the eye on its name line, as a token\'s (YD25)');
    // (Glinn, 17 Dec 2026: the token's menu logic) two rows: its name, and its parts
    t.eq(await t.g(`[...document.querySelectorAll('#token-sheet .ts-part')].map((c) => c.textContent)`), ['Torch', 'Vision', 'Grid'], 'its parts');
    await t.sleep(1000); // (once the lines have slid out: a part clicked while it moves is missed)
    await t.clickSel('#token-sheet .ts-p-light');
    await t.until(() => t.rect('#token-sheet .ts-fold-light .tsf-tile'), 3000, 'Light folds out its lights');
    await t.clickSel('#token-sheet .ts-fold-light .tsf-tile[data-v="lantern"]');
    await t.until(() => M(t).fx.find((f) => f.id === party.id).carry === 'lantern', 3000, 'a lantern carried');
    await t.until(async () => (await t.text('#token-sheet .ts-p-light span')) === 'Lantern', 3000, 'the part says Lantern');
    await t.clickSel('#token-sheet .ts-fold-light .tsf-tile[data-v="torch"]');
    await t.until(() => M(t).fx.find((f) => f.id === party.id).carry === 'torch', 3000, 'the torch again');
    await t.clickSel('#token-sheet .ts-p-lock');
    await t.until(() => M(t).fx.find((f) => f.id === party.id).snap === false, 3000, 'the lock part frees it');
    await t.until(() => t.g(`(document.querySelector('#token-sheet .ts-p-lock span') || {}).textContent === 'Free'`), 3000, 'the part says so');
    // a right-click: its big list; Vision opens the sheet with that part folded out
    await t.rightClickSel(`.sv-handle.party[data-id="${party.id}"]`);
    await t.until(() => t.rect('#tok-grid'), 3000, 'its big list');
    await t.sleep(500);
    t.eq(await t.g(`[...document.querySelectorAll('#tok-grid .tg-t')].map((b) => b.textContent)`), ['Light', 'Vision', 'Grid', 'Hide', 'Rename', 'Another party', 'Party panel', 'Remove'], 'its tiles');
    await t.clickText('#tok-grid .tg-t', 'Vision');
    await t.until(() => t.rect('#token-sheet.on .ts-fold-vision'), 3000, 'the sheet with Vision folded out');
    await t.key('Escape');
    const r = await t.rect(`.sv-handle.party[data-id="${party.id}"]`);
    await t.drag({ x: r.cx, y: r.cy }, { x: r.cx + 60, y: r.cy + 40 }, 8);
    await t.sleep(400);
    t.ok(!(await t.g(`!!document.querySelector('#token-sheet.on')`)), 'a drag shuts the sheet');
    await t.key('Escape');
    await t.key('U');
    await t.until(async () => (await t.popTitle()) === 'Party marker', 3000, 'the panel');
    t.eq(await t.count('#pop .lt-seg .seg-btn'), 6, 'the six lights in one row');
    await t.clickText('#pop .btn', 'Another party');
    const q = await t.scr(3.5 * k, 3.3 * k); await t.click(q.x, q.y);
    await t.until(() => M(t).fx.filter((f) => f.preset === 'party').length === 2, 4000, 'the second party');
    const p2 = M(t).fx.filter((f) => f.preset === 'party').find((f) => f.id !== party.id);
    t.ok(p2.snap === false && Math.abs(p2.x / k - 3.5) < 0.05 && Math.abs(p2.y / k - 3.3) < 0.05, 'not locked to the grid: it stands where it was put', [p2.snap, p2.x / k, p2.y / k]);
    t.eq(await t.g(`${JSON.stringify(M(t).fx.filter((f) => f.preset === 'party'))}.map((f) => Fixtures.labelOf(f, null))`), ['Party', 'Party 2'], 'YE32: two parties go by their own names');
    t.ok((await t.g(`[...document.querySelectorAll('#pop .seg-btn')].map((b) => b.textContent)`)).includes('90 ft'), 'YE32: Darkvision offers 90 ft too');
    await t.cmd('fx.remove', { mapId: own, id: p2.id });
    await t.cmd('fx.update', { mapId: own, id: party.id, x: 8.5 * k, y: 8.5 * k, snap: true }); // (back where the other checks expect it)
    await t.key('Escape');
    { // (YE32) picked with Select, the party walks one square with the arrow keys
      await t.key('V'); await t.clickSel(`.sv-handle.party[data-id="${party.id}"]`); await t.sleep(300);
      await t.key('Right');
      await t.until(() => Math.abs(M(t).fx.find((f) => f.id === party.id).x / k - 9.5) < 0.05, 3000, 'YE32: Select, Right: one square');
      await t.cmd('fx.update', { mapId: own, id: party.id, x: 8.5 * k, y: 8.5 * k, snap: true });
      await t.key('Escape');
    }
  });

  // YE22 (UX audit): on the live map a stray click with the Party tool only shows where the party would go
  area.quick('YE22: live map, Party tool: a click beside the marker moves nothing; a second click there moves it', async (t) => {
    await t.key('U');
    await t.until(async () => (await t.popTitle()) === 'Party marker', 3000, 'the panel');
    const q = await t.scr(5.5 * k, 4.5 * k);
    await t.click(q.x, q.y);
    await t.sleep(500);
    const f1 = M(t).fx.find((f) => f.id === party.id);
    t.ok(Math.abs(f1.x / k - 8.5) < 0.05 && Math.abs(f1.y / k - 8.5) < 0.05, 'one click: the party stays', [f1.x / k, f1.y / k]);
    await t.click(q.x, q.y);
    await t.until(() => Math.abs(M(t).fx.find((f) => f.id === party.id).x / k - 5.5) < 0.6, 3000, 'the second click there moves it');
    await t.cmd('fx.update', { mapId: own, id: party.id, x: 8.5 * k, y: 8.5 * k }); // (back where the other checks expect it)
    await t.key('Escape');
  });

  area.quick('4.0: a door between two rooms drawn side by side: open, one sees through it (both walls on the line get it)', async (t) => {
    const M = require('../../mapstate'); const V = require('../../renderer/vision');
    const room = (a, b, c, d) => [[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]];
    const m = M.normalize({ name: 'x', grid: { size: 1 }, vision: { on: true } }); const ap = (type, p) => M.apply(m, type, p, () => ({}));
    ap('wall.add', { segs: room(1, 1, 5, 5) }); ap('wall.add', { segs: room(5, 0, 9, 7) });
    const w = m.walls.find((q) => Math.abs(q.x1 - 5) < 0.01 && Math.abs(q.x2 - 5) < 0.01 && Math.min(q.y1, q.y2) <= 2.5 && Math.max(q.y1, q.y2) >= 3.5);
    const L = Math.abs(w.y2 - w.y1); const at = (3 - w.y1) / (w.y2 - w.y1);
    ap('wall.split', { id: w.id, t0: at - 0.5 / L, t1: at + 0.5 / L, door: 1 });
    const d = m.walls.find((q) => q.door); const sees = () => V.inPoly(V.visibility(V.blockers(m), 3, 3, 0, V.boundsFor(m, 3, 3)), 7, 3);
    t.eq(sees(), false, 'the closed door blocks');
    ap('wall.door', { id: d.id, open: true });
    t.eq(sees(), true, 'the open one shows the next room');
  });

  // (26 Dec 2026) on hexes the tool snaps to their corners and to the middles of their sides
  for (const [type, angle] of [['hex-pointy', 0], ['hex-flat', 0], ['hex-pointy', 12]]) {
    area.quick(`Walls on ${type === 'hex-flat' ? 'hex columns' : angle ? 'a tilted grid of hexes' : 'hex rows'}: a line, a box, a door, a corner, a whole wall and the arrows keep to the hexes' corners and sides; Alt is free`, async (t) => {
      const Geom = require('../../renderer/geom'); const id = await t.newMap('Walls on hexes');
      try {
        t.handle('grid.update', { mapId: id, type, angle, ox: 0.21, oy: 0.34, show: true }); await t.settle();
        await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(id)} && Play.state().map.grid.angle === ${angle}`), 5000, 'the map with its grid');
        t.gm().webContents.focus(); await t.g(`Play.setTool('walls'); Play.ui.walls.snap = true; Play.ui.walls.mode = 'wall'; Play.openPop('walls')`); await t.sleep(250);
        t.eq(await t.g(`[...document.querySelectorAll('.walls-pop label')].find((l) => /Snap to the grid/.test(l.textContent)).querySelector('input').disabled`), false, 'Snap to the grid can be used');
        await t.g('Play.closePop()'); await t.sleep(200);
        const m = t.store.map(id); const g = m.grid; const W = () => t.store.map(id).walls; const c = await t.g('Play.view().toMap(innerWidth * 0.45, innerHeight * 0.45)');
        const off = (x, y) => Geom.hexMarks(g, x, y)[0].d; const on = (w) => Math.max(off(w.x1, w.y1), off(w.x2, w.y2)) < 0.003;
        const h = Geom.hexAt(g, c.x, c.y); const corner = (q, r, i) => { const p = Geom.hexCorners(g, h.q + q, h.r + r); return { x: p[2 * i], y: p[2 * i + 1] }; };
        const side = (q, r, i) => { const a = corner(q, r, i); const b = corner(q, r, (i + 1) % 6); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
        const by = (p, d = 0.1) => t.scr(p.x + d * g.size, p.y - d * 0.6 * g.size); const at = (x, y, p) => Math.hypot(x - p.x, y - p.y) < 0.003;
        // a line: from a corner to the middle of a side
        const A = corner(0, 0, 1); const B = side(3, -1, 0); let p = await by(A); await t.click(p.x, p.y); p = await by(B); await t.click(p.x, p.y); await t.key('Enter');
        t.ok(W().length === 1 && at(W()[0].x1, W()[0].y1, A) && at(W()[0].x2, W()[0].y2, B), 'the line: from the corner to the side', { w: W()[0], A, B });
        // its corner dragged to another one, and with Alt to any place
        const C = corner(4, -3, 2); await t.drag(await t.scr(B.x, B.y), await by(C)); t.ok(at(W()[0].x2, W()[0].y2, C), 'the corner dragged: on the next corner', { w: W()[0], C });
        const F = Geom.hexCenter(g, h.q + 4, h.r - 2); await t.drag(await t.scr(C.x, C.y), await t.scr(F.x, F.y), 10, ['alt']); t.ok(off(W()[0].x2, W()[0].y2) > 0.3 * g.size, 'with Alt it stays where it is let go', W()[0]);
        t.handle('history.undo', { mapId: id }); await t.settle(); t.ok(at(W()[0].x2, W()[0].y2, C), 'one Undo: the corner back', W()[0]);
        // the whole wall: both ends stay on the hexes, by hand and by the arrow keys
        await t.g(`Play.ui.walls.mode = 'edit'`); let w = { ...W()[0] }; const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
        await t.drag(await t.scr(mid.x, mid.y), await t.scr(mid.x + 1.3 * g.size, mid.y + 0.8 * g.size));
        t.ok(!at(W()[0].x1, W()[0].y1, { x: w.x1, y: w.y1 }) && on(W()[0]), 'the wall moved: both ends on the hexes', [w, W()[0]]);
        for (const key of ['Right', 'Down', 'Down', 'Up', 'Left']) { const was = { ...W()[0] }; await t.key(key); await t.until(() => W()[0].x1 !== was.x1 || W()[0].y1 !== was.y1, 2500, key); t.ok(on(W()[0]) && Math.abs(Math.hypot(W()[0].x1 - was.x1, W()[0].y1 - was.y1) - g.size) < 0.003, `${key}: one hex on`, [was, W()[0]]); }
        await t.key('Escape'); t.handle('wall.clear', { mapId: id }); await t.settle();
        // a room box: two corners on the hexes, four straight walls
        await t.g(`Play.ui.walls.mode = 'room'`); const R1 = corner(-2, 0, 3); const R2 = side(1, 2, 1); await t.drag(await by(R1), await by(R2, -0.1));
        t.ok(W().length === 4 && at(W()[0].x1, W()[0].y1, R1) && at(W()[1].x2, W()[1].y2, R2) && W().every((q) => Math.min(Math.abs(q.x1 - q.x2), Math.abs(q.y1 - q.y2)) < 0.003), 'the room: a straight box between two points of the hexes', { w: W(), R1, R2 });
        t.handle('wall.clear', { mapId: id }); await t.settle();
        // a door in a wall along the hexes: from one side of a hex to the other
        const D = [0, 1, 2, 3, 4, 5].map((i) => side(-2, 0, i)).sort((a, b) => a.x - b.x)[0]; const a = Geom.hexCenter(g, h.q - 2, h.r); const n = { x: (a.x - D.x) * 2, y: (a.y - D.y) * 2 };
        t.handle('wall.add', { mapId: id, segs: [[D.x, D.y, D.x + 5 * n.x, D.y + 5 * n.y]] }); await t.settle(); await t.g(`Play.ui.walls.mode = 'door'`);
        p = await t.scr(D.x + 2.3 * n.x, D.y + 2.3 * n.y); await t.click(p.x, p.y); const d = W().find((q) => q.door);
        t.ok(d && at(d.x1, d.y1, { x: D.x + 2 * n.x, y: D.y + 2 * n.y }) && at(d.x2, d.y2, { x: D.x + 3 * n.x, y: D.y + 3 * n.y }), 'the door fills the hex that was clicked', { d, D, n });
      } finally { await t.g(`Play.ui.walls.mode = 'wall'; Play.setTool('select')`); t.handle('map.remove', { id }); await t.settle(); t.handle('edit.open', { id: own }); await t.settle(); }
    });
  }
};
