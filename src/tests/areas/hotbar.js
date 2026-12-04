// The hotbar: anything on a slot, used with 1 – 0
'use strict';

module.exports = (area) => {
  area.title('Hotbar');
  area.before(async (K) => { await K.openDemo(); await K.send(); });

  const set = async (t, slots) => { const r = await t.cmd('hotbar.set', { slots }); await t.sleep(150); return r; };
  // D9 (open point): a new campaign's page 1 says what it is for; the campaign goes again afterwards
  area.quick('a new campaign starts with page 1 of the hotbar filled: Blackout, Mute, Start the fight, Next turn, Lightning, Break, Join code', async (t) => {
    const fs = require('fs');
    const ids0 = new Set(t.store.list().map((c) => c.id));
    let id = null;
    try {
      await t.cmd('campaign.create', { name: 'Hotbar defaults (test)' });
      id = t.store.cur.meta.id;
      t.ok(!ids0.has(id), 'a new campaign');
      t.eq((t.store.cur.meta.hotbar || []).slice(0, 10).map((x) => x && x.ref), ['blackout', 'quiet', 'fight-start', 'next', 'strike', 'break:10', 'join'], 'page 1: seven of them, 8 to 0 free');
      t.ok((t.store.cur.meta.hotbar || []).every((x) => !x || (x.kind === 'do' && x.label && x.icon)), 'each with its name and icon');
    } finally {
      await t.openDemo(); await t.send();
      if (id && id !== t.store.cur.meta.id) { const dir = t.store.findDir(id); if (dir) fs.rmSync(dir, { recursive: true, force: true }); }
      await t.g('Home.refresh()').catch(() => {});
    }
  });
  const saved = (t) => t.store.cur.meta.hotbar || [];
  const press = async (t, k) => { t.gm().webContents.focus(); await t.key(k); await t.sleep(150); await t.settle(); };
  const slotMenu = async (t, i) => {
    const r = await t.g(`(() => { const r = document.querySelectorAll('.hb-slot')[${i}].getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    await t.click(r.x, r.y, 'right');
    if (!(await t.menu())) await t.g(`document.querySelectorAll('.hb-slot')[${i}].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${r.x}, clientY: ${r.y} }))`);
    return t.until(() => t.menu(), 3000, 'the slot menu');
  };

  area.quick('the hotbar shows ten slots with their keys', async (t) => {
    await set(t, []);
    t.eq(await t.count('.hb-slot'), 10, 'slots');
  });

  area.quick('tools on slots: the key picks the tool', async (t) => {
    await set(t, [{ kind: 'tool', ref: 'point:ping', label: 'Ping', icon: 'target' }, { kind: 'tool', ref: 'point:measure', label: 'Ruler', icon: 'ruler-measure' },
      { kind: 'tool', ref: 'walls', label: 'Walls', icon: 'wall' }, { kind: 'tool', ref: 'select', label: 'Select', icon: 'pointer' }]);
    t.eq(saved(t).slice(0, 4).map((x) => `${x.kind}:${x.ref}`), ['tool:point:ping', 'tool:point:measure', 'tool:walls', 'tool:select'], 'the saved slots');
    await press(t, '1'); t.eq([await t.tool(), await t.g('Play.ui.point.mode')], ['point', 'ping'], 'after 1');
    await press(t, '2'); t.eq([await t.tool(), await t.g('Play.ui.point.mode')], ['point', 'measure'], 'after 2');
    await press(t, '3'); t.eq(await t.tool(), 'walls', 'after 3');
    await press(t, '4'); t.eq(await t.tool(), 'select', 'after 4');
  });

  area.quick('actions on slots: Blackout, Mute, Grid and Next turn', async (t) => {
    await set(t, [{ kind: 'do', ref: 'blackout', label: 'Blackout', icon: 'screen-share-off' }, { kind: 'do', ref: 'quiet', label: 'Mute', icon: 'volume-off' }, { kind: 'do', ref: 'grid', label: 'Grid on/off', icon: 'grid-4x4' }]);
    await press(t, '1'); t.eq(t.state.blackout, true, 'blackout after 1');
    await press(t, '1'); t.eq(t.state.blackout, false, 'blackout after 1 again');
    await press(t, '2'); t.eq(!!t.state.quiet, true, 'mute after 2');
    await press(t, '2'); t.eq(!!t.state.quiet, false, 'mute after 2 again');
    const g0 = !!t.L().grid.show;
    await press(t, '3'); t.eq(!!t.L().grid.show, !g0, 'the grid after 3');
    await press(t, '3'); t.eq(!!t.L().grid.show, g0, 'the grid after 3 again');
  });

  area.quick('actions with a value: a countdown, a break and darkness', async (t) => {
    await set(t, [{ kind: 'do', ref: 'timer:90', label: 'Countdown 1:30', icon: 'hourglass' }, { kind: 'do', ref: 'break:5', label: 'Break 5 min', icon: 'coffee' }, { kind: 'do', ref: 'dark:60', label: 'Darkness 60 %', icon: 'moon' }]);
    await press(t, '1'); t.ok(t.state.timer && t.state.timer.total === 90, 'a 90 second countdown runs', t.state.timer);
    await press(t, '1'); t.ok(!t.state.timer, 'the same key stops it');
    await press(t, '2'); t.ok(!!t.state.brk, 'the break runs');
    await press(t, '2'); t.ok(!t.state.brk, 'the same key ends it');
    const d0 = t.L().light.darkness;
    await press(t, '3'); t.near(t.L().light.darkness, 0.6, 0.011, 'darkness after 3');
    t.handle('light.set', { mapId: t.L().id, patch: { darkness: d0 } });
  });

  area.quick('a panel on a slot opens and closes it', async (t) => {
    await set(t, [{ kind: 'panel', ref: 'timer', label: 'Countdown', icon: 'hourglass' }]);
    await press(t, '1');
    await t.until(async () => (await t.panels()).some((p) => p.id === 'timer'), 3000, 'the Countdown panel');
    await press(t, '1');
    await t.until(async () => !(await t.panels()).some((p) => p.id === 'timer'), 3000, 'the panel to close');
  });

  area.quick('a door on a slot opens and closes that door', async (t) => {
    const m = t.L();
    t.handle('wall.add', { mapId: m.id, segs: [[m.grid.size * 2, m.grid.size * 2, m.grid.size * 3, m.grid.size * 2]], door: 1 });
    const door = t.L().walls.find((w) => w.door);
    t.ok(door, 'a door on the map');
    await set(t, [{ kind: 'door', ref: { map: m.id, id: door.id }, label: 'Door', icon: 'door' }]);
    const open = () => !!t.L().walls.find((w) => w.id === door.id).open;
    const o0 = open();
    await press(t, '1'); t.eq(open(), !o0, 'the door after 1');
    await press(t, '1'); t.eq(open(), o0, 'the door after 1 again');
  });

  area.quick('right-click an empty slot: Add to slot … opens the list, the search finds Ruler and a click puts it there', async (t) => {
    await set(t, []);
    const menu = await slotMenu(t, 0);
    t.ok(menu.some((x) => /^Add to slot 1/.test(x)), 'the menu offers Add to slot 1', menu);
    await t.menuPick('Add to slot 1');
    await t.until(() => t.rect('.hot-pick'), 4000, 'the list');
    const groups = await t.until(async () => { const g = await t.g(`[...document.querySelectorAll('.hot-pick .dk-grp > summary')].map((x) => x.textContent.replace(/\\d+$/, '').trim())`); return g.length >= 5 && g; }, 5000, 'the groups of the list');
    for (const want of ['Tools', 'Map tools', 'Panels']) t.ok(groups.some((g) => g.startsWith(want)), `the list has ${want}`, groups);
    await t.g(`(() => { const q = document.querySelector('.hot-pick input'); q.value = 'ruler'; q.dispatchEvent(new Event('input')); })()`);
    await t.sleep(250);
    const found = await t.g(`[...document.querySelectorAll('.hot-pick .dk-item')].map((x) => x.textContent.trim())`);
    t.ok(found.length >= 1 && found.every((x) => /ruler/i.test(x)), 'the search narrows the list to Ruler', found);
    await t.clickSel('.hot-pick .dk-item');
    await t.until(() => saved(t)[0] && saved(t)[0].ref === 'point:measure', 3000, 'Ruler on slot 1');
    t.ok(!(await t.rect('.hot-pick')), 'the list closed');
  });

  area.quick('right-click a tool on the rail: Put on the hotbar takes the first free slot', async (t) => {
    await set(t, []);
    await t.rightClickSel('.rail-btn[data-id="fog"]');
    const menu = await t.until(() => t.menu(), 3000, 'the menu');
    t.has(menu, 'Put on the hotbar', 'the menu');
    await t.menuPick('Put on the hotbar');
    await t.until(() => saved(t)[0] && saved(t)[0].kind === 'tool' && saved(t)[0].ref === 'fog', 3000, 'Fog on slot 1');
  });

  area.quick('a slot whose thing is gone shows it and does nothing harmful', async (t) => {
    await set(t, [{ kind: 'door', ref: { map: t.L().id, id: 'no-such-door' }, label: 'Old door', icon: 'door' }, { kind: 'token', ref: { path: '/no/such/file.png' }, label: 'Gone', icon: 'user' }]);
    const cls = await t.g(`[...document.querySelectorAll('.hb-slot')].slice(0, 2).map((e) => e.className)`);
    t.ok(cls.every((c) => /missing/.test(c)), 'both slots are marked as missing', cls);
    await press(t, '1'); await press(t, '2');
  });

  // ---------- deep ----------
  area.deep('every single action can sit on a slot and runs without an error, twice', async (t) => {
    const all = await t.g('Play.hotActions()');
    t.ok(all.length >= 20, 'the actions the app knows', all.length);
    t.ok(all.every((a) => a.label && a.icon), 'each has a name and an icon', all.filter((a) => !a.label || !a.icon));
    // (Send to table and the pages are checked on their own)
    const list = all.filter((a) => !['send', 'page-next', 'page-prev'].includes(a.ref));
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
    const ran = [];
    for (let i = 0; i < list.length; i += 10) {
      const part = list.slice(i, i + 10);
      await set(t, part);
      t.eq(saved(t).slice(0, part.length).map((x) => x && x.ref), part.map((x) => x.ref), 'the saved slots');
      for (let k = 0; k < part.length; k++) { await press(t, keys[k]); await press(t, keys[k]); ran.push(part[k].ref); await t.calm(); }
    }
    t.note(`ran: ${ran.join(', ')}`);
    if (t.state.init && t.state.init.running) t.handle('init.end', {});
    if (t.state.blackout) t.handle('table.blackout', {});
    if (t.state.quiet) t.handle('sound.quiet', {});
  }, { ms: 120000 });

  area.deep('three pages of ten: the page keys turn the pages, a slot on page 2 runs from there', async (t) => {
    const slots = new Array(30).fill(null);
    slots[0] = { kind: 'do', ref: 'page-next', label: 'Next page', icon: 'chevron-down' };
    slots[10] = { kind: 'do', ref: 'page-prev', label: 'Previous page', icon: 'chevron-up' };
    slots[11] = { kind: 'tool', ref: 'walls', label: 'Walls', icon: 'wall' };
    await set(t, slots);
    await t.g('Play.Hot.setPage(0)');
    await press(t, '1');
    t.eq(await t.g('Play.Hot.page()'), 1, 'the page after Next page');
    await press(t, '2');
    t.eq(await t.tool(), 'walls', 'slot 2 of page 2 picks Walls');
    await press(t, '1');
    t.eq(await t.g('Play.Hot.page()'), 0, 'the page after Previous page');
    await t.g(`document.querySelector('[aria-label="Hotbar page down"]').click()`);
    t.eq(await t.g('Play.Hot.page()'), 1, 'the page after the arrow');
    await t.g('Play.Hot.setPage(0)');
  });

  area.deep('things from the library on slots: a token is picked up, a sound plays, a handout shows, a map goes on the TV', async (t) => {
    const tok = t.pic('tokens', /Goblin/i); const sfx = (t.lib('sfx')[0] || t.library.listLibrary().find((x) => /SFX/.test(x.path))).path; const ho = t.pic('handouts');
    const other = t.store.allMapIds().find((id) => id !== t.state.liveMapId);
    await set(t, [{ kind: 'token', ref: { path: tok }, label: 'Goblin', icon: 'user' }, { kind: 'sound', ref: { path: sfx }, label: 'Sound', icon: 'volume' }, { kind: 'handout', ref: { path: ho }, label: 'Letter', icon: 'script' },
      { kind: 'map', ref: other, label: 'Other map', icon: 'map-2' }]);
    const kinds = saved(t).slice(0, 4).map((x) => x && x.kind);
    t.eq(kinds, ['token', 'sound', 'handout', 'map'], 'the saved slots');
    await press(t, '1');
    t.eq(await t.tool(), 'token', 'the tool after the token slot');
    t.eq(await t.g('Play.ui.tok.brush && Play.ui.tok.brush.path'), tok, 'the token in hand');
    await t.until(() => t.W().sound, 8000, 'the sound window');
    const n0 = (await t.sound()).board.length;
    await press(t, '2');
    await t.until(async () => (await t.sound()).board.length === n0 + 1, 4000, 'the sound to play');
    await press(t, '3');
    await t.until(() => t.state.handouts.length === 1, 3000, 'the handout on the table');
    await press(t, '3');
    await t.until(() => t.state.handouts.length === 0, 3000, 'the same key to put it away');
    const live = t.state.liveMapId;
    await press(t, '4');
    await t.until(() => t.state.liveMapId === other || t.state.editMapId === other, 5000, 'the map slot to bring up the other map');
    t.handle('edit.open', { id: live }); await t.send(live);
  });

  area.deep('a slot dragged onto another swaps the two; right-click → Take off the hotbar empties it, Undo puts it back', async (t) => {
    await set(t, [{ kind: 'tool', ref: 'walls', label: 'Walls', icon: 'wall' }, { kind: 'tool', ref: 'fog', label: 'Fog', icon: 'cloud-fog' }]);
    const r = await t.g(`[...document.querySelectorAll('.hb-slot')].slice(0, 2).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })`);
    await t.g(`(() => { const s = document.querySelectorAll('.hb-slot'); const dt = new DataTransfer(); const ev = (type, el, x, y) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
      ev('dragstart', s[0], ${r[0].x}, ${r[0].y}); ev('dragenter', s[1], ${r[1].x}, ${r[1].y}); ev('dragover', s[1], ${r[1].x}, ${r[1].y}); ev('drop', s[1], ${r[1].x}, ${r[1].y}); ev('dragend', s[0], ${r[1].x}, ${r[1].y}); })()`);
    await t.until(() => saved(t)[0] && saved(t)[0].ref === 'fog' && saved(t)[1] && saved(t)[1].ref === 'walls', 3000, 'the two slots to swap');
    const menu = await slotMenu(t, 0);
    for (const want of ['Use', 'Change …', 'Rename …', 'Take off the hotbar']) t.has(menu, want, 'the menu of a filled slot');
    await t.menuPick('Take off the hotbar');
    await t.until(() => !saved(t)[0], 3000, 'slot 1 to be empty');
    await t.until(() => t.rect('.toast .toast-undo'), 3000, 'the message with Undo');
    await t.clickSel('.toast .toast-undo');
    await t.until(() => saved(t)[0] && saved(t)[0].ref === 'fog', 3000, 'Undo to put it back');
  });

  area.deep('the hotbar takes four shapes and keeps its ten slots in each', async (t) => {
    await set(t, []);
    const shape0 = await t.g('Play.Hot.shape()');
    for (const sh of ['5x2', '2x5', '1x10', '10x1']) {
      await t.g(`Play.Hot.setShape(${JSON.stringify(sh)})`);
      await t.sleep(200);
      t.eq(await t.g('Play.Hot.shape()'), sh, 'the shape');
      t.eq(await t.count('.hb-slot'), 10, `slots in ${sh}`);
      const box = await t.g(`(() => { const rs = [...document.querySelectorAll('.hb-slot')].map((e) => e.getBoundingClientRect()); const cols = new Set(rs.map((r) => Math.round(r.x))).size; const rows = new Set(rs.map((r) => Math.round(r.y))).size; return cols + 'x' + rows; })()`);
      t.eq(box, sh, 'how the slots lie');
    }
    await t.g(`Play.Hot.setShape(${JSON.stringify(shape0)})`);
  });

  // Glinn, 1 Dec 2026: the hotbar can be fixed in the bottom strip, left or right of the maps, so it does not lie on the map
  area.deep('the hotbar can be fixed in the bottom strip, left or right of the maps, by its menu or by dragging it there; dragged out it floats again; a thin strip has small slots; its keys still work', async (t) => {
    const where = () => t.g(`(() => { const hb = document.getElementById('hotbar'); const ro = document.getElementById('roster'); const kids = [...ro.children].map((e) => (e === hb ? 'hotbar' : e.className.split(' ')[0])); const r = hb.getBoundingClientRect(); const rr = ro.getBoundingClientRect(); const st = ro.querySelector('.roster-strip').getBoundingClientRect();
      return { dock: Play.Hot.dock(), inStrip: hb.parentElement === ro, kids, inside: r.top >= rr.top - 1 && r.bottom <= rr.bottom + 1 && r.left >= rr.left - 1 && r.right <= rr.right + 1, stripW: Math.round(st.width), left: Math.round(r.left), stripLeft: Math.round(st.left), stripRight: Math.round(st.right), right: Math.round(r.right), shape: hb.dataset.shape, slot: Math.round(hb.querySelector('.hb-slot').getBoundingClientRect().width), names: [...hb.querySelectorAll('.hb-name')].filter((e) => e.offsetWidth > 0).length, fold: !!hb.querySelector('.hb-fold') && hb.querySelector('.hb-fold').offsetWidth > 0 }; })()`);
    await t.g(`localStorage.removeItem('hotbarPos'); Play.Hot.setShape('10x1'); Play.Hot.setDock(null); Play.Hot.setPage(0); 1`);
    await set(t, [null, { kind: 'panel', ref: 'dice', label: 'Dice', icon: 'dice' }]);
    await t.sleep(300);
    const w0 = await where();
    t.ok(w0.dock === null && !w0.inStrip, 'at first it floats over the map', w0);
    // by its menu
    await t.rightClickSel('#hotbar .hb-grip');
    const menu = await t.until(() => t.menu(), 3000, 'the hotbar\'s menu');
    t.ok(menu.some((x) => /^Floating/.test(x)) && menu.some((x) => /Fixed at the bottom left/.test(x)) && menu.some((x) => /Fixed at the bottom right/.test(x)), 'Floating, Fixed at the bottom left, Fixed at the bottom right', menu);
    await t.menuPick('Fixed at the bottom right');
    const r = await t.until(async () => { const x = await where(); return x.inStrip && x; }, 3000, 'the hotbar in the strip');
    t.eq([r.dock, r.kids], ['right', ['chapter-btn', 'roster-strip', 'hotbar', 'icon-btn']], 'right of the maps, before the strip\'s own fold');
    t.ok(r.inside && r.left >= r.stripRight - 1 && r.stripW < w0.stripW - 300 && r.stripW >= 140, 'it is part of the strip; the maps keep the room that is left', r);
    t.ok(!r.fold && r.slot === 56 && r.names >= 1, 'its slots as big as before, with their names; no fold of its own', r);
    t.eq(await t.g(`localStorage.getItem('hotbarDock')`), 'right', 'remembered');
    // the strip is drawn anew (the thumbnails hidden): it stays, with small slots
    await t.g(`document.querySelector('#roster .roster-toggle').click()`); await t.sleep(400);
    const thin = await where();
    t.ok(thin.inStrip && thin.inside && thin.slot === 34 && thin.names === 0, 'thumbnails hidden: it stays in the thin strip, small slots without names', thin);
    await t.g(`document.querySelector('#roster .roster-toggle').click()`); await t.sleep(400);
    t.ok((await where()).slot === 56, 'thumbnails back: the slots as before');
    // its keys and slots work as ever
    t.gm().webContents.focus();
    await t.key('2');
    await t.until(async () => (await t.panels()).some((p) => p.id === 'dice'), 3000, 'key 2 to open Dice from the fixed hotbar');
    await t.g(`Play.Floats.hide('dice')`);
    // left, by the menu; a shape other than a row is not offered while it is fixed
    await t.rightClickSel('#hotbar .hb-grip');
    const menu2 = await t.until(() => t.menu(), 3000, 'the menu again');
    t.ok(!menu2.some((x) => /5 × 2/.test(x)), 'fixed: no shapes in the menu (it is a row)', menu2);
    await t.menuPick('Fixed at the bottom left');
    const l = await t.until(async () => { const x = await where(); return x.dock === 'left' && x; }, 3000, 'the hotbar at the left');
    t.eq(l.kids, ['chapter-btn', 'hotbar', 'roster-strip', 'icon-btn'], 'left of the maps, after the chapter');
    t.ok(l.inside && l.right <= l.stripLeft + 1, 'the maps begin where it ends', l);
    // dragged up and out of the strip it floats again; dropped on the strip's right half it is fixed at the right
    const g = await t.rect('#hotbar .hb-grip');
    await t.drag({ x: g.cx, y: g.cy }, { x: g.cx + 60, y: g.cy - 260 });
    const out = await t.until(async () => { const x = await where(); return !x.inStrip && x; }, 3000, 'the hotbar out of the strip');
    t.eq([out.dock, await t.g(`localStorage.getItem('hotbarDock')`)], [null, null], 'it floats again, and that is remembered');
    const g2 = await t.rect('#hotbar .hb-grip'); const ro = await t.rect('#roster');
    await t.drag({ x: g2.cx, y: g2.cy }, { x: ro.x + ro.w * 0.8, y: ro.y + ro.h / 2 });
    const back = await t.until(async () => { const x = await where(); return x.inStrip && x; }, 3000, 'dropped on the strip it is fixed');
    t.eq(back.dock, 'right', 'on the strip\'s right half: fixed at the right');
    t.eq(await t.g(`[document.getElementById('roster').classList.contains('hb-drop-left'), document.getElementById('roster').classList.contains('hb-drop-right')]`), [false, false], 'the mark of where it would land is gone');
    // (bug hunt PA4, 30 Nov 2026) pulled out with a quick hand, three big steps: the bar comes along, is let go and keeps its place
    const g3 = await t.rect('#hotbar .hb-grip'); const to3 = { x: Math.round(g3.cx - 400), y: Math.round(g3.cy - 420) };
    await t.drag({ x: g3.cx, y: g3.cy }, to3, 3);
    await t.until(async () => { const x = await where(); return !x.inStrip && x; }, 3000, 'the hotbar pulled out quickly');
    const quick = await t.g(`(() => { const hb = document.getElementById('hotbar'); const g = hb.querySelector('.hb-grip').getBoundingClientRect(); return { moving: hb.classList.contains('moving'), dx: Math.round(g.left + g.width / 2 - ${to3.x}), dy: Math.round(g.top + g.height / 2 - ${to3.y}), kept: !!localStorage.getItem('hotbarPos') }; })()`);
    t.ok(!quick.moving && Math.abs(quick.dx) < 30 && Math.abs(quick.dy) < 45 && quick.kept, 'a quick hand: the bar is under the pointer, let go, and its place is kept', quick);
    await t.g(`Play.Hot.setDock('right'); 1`);
    await t.until(async () => { const x = await where(); return x.inStrip && x; }, 3000, 'fixed again');
    // a double-click on the grip: floating, at its usual place
    await t.g(`document.querySelector('#hotbar .hb-grip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    const home = await t.until(async () => { const x = await where(); return !x.inStrip && x; }, 3000, 'a double-click to free it');
    t.eq(home.dock, null, 'floating again');
    await set(t, []);
  });

  // bug hunt PA7 and PA8 (30 Nov 2026)
  area.quick('a slot of a trigger that is gone shows as missing; a touchpad swipe over the bar turns one page, a wheel notch one too', async (t) => {
    await t.g(`localStorage.removeItem('hotbarPos'); Play.Hot.setDock(null); Play.Hot.setPage(0); 1`);
    await set(t, [{ kind: 'trigger', ref: { mapId: t.state.editMapId, id: 'no-such-trigger' }, label: 'Gone trigger', icon: 'bolt' }]);
    await t.until(() => t.g(`document.querySelector('#hotbar .hb-slot').classList.contains('missing')`), 3000, 'the slot marked as missing');
    // the wheel
    const wheel = (dy, n) => t.g(`(() => { const bar = document.querySelector('#hotbar .hb-bar'); for (let i = 0; i < ${n}; i++) bar.dispatchEvent(new WheelEvent('wheel', { deltaY: ${dy}, bubbles: true, cancelable: true })); return Play.Hot.page(); })()`);
    t.eq(await wheel(8, 40), 1, 'forty small steps of a swipe: one page on');
    await t.sleep(400);
    t.eq(await wheel(100, 1), 2, 'one notch of a wheel: one page on');
    await t.sleep(400);
    t.eq(await wheel(-100, 1), 1, 'one notch back: one page back');
    await t.g(`Play.Hot.setPage(0); 1`);
    await set(t, []);
  });

  // bug hunt PA5 (30 Nov 2026): VK6 for the slots themselves
  area.quick('a hurried click on a slot that became a tiny drag still uses the slot; a real drag back onto itself does not', async (t) => {
    await t.g(`localStorage.removeItem('hotbarPos'); Play.Hot.setDock(null); Play.Hot.setPage(0); Play.Floats.hide('dice'); 1`);
    await set(t, [{ kind: 'panel', ref: 'dice', label: 'Dice', icon: 'dice' }]);
    await t.sleep(300);
    // the events a drag of the slot makes: it starts, is dropped (on itself or nowhere) and ends dx, dy away
    const drag = (dx, dy, onItself) => t.g(`(() => { const el = document.querySelector('#hotbar .hb-slot'); const r = el.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
      const dt = new DataTransfer();
      el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
      if (${onItself}) el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x + ${dx}, clientY: y + ${dy} }));
      el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x + ${dx}, clientY: y + ${dy} })); return 1; })()`);
    const open = async () => (await t.panels()).some((p) => p.id === 'dice');
    await drag(5, 3, true);
    await t.until(open, 3000, 'a tiny drag onto itself to open Dice');
    await t.g(`Play.Floats.hide('dice')`); await t.sleep(200);
    await drag(6, -4, false);
    await t.until(open, 3000, 'a tiny drag let go beside the slot to open Dice');
    t.ok(!!saved(t)[0], 'and the slot is still on the bar', saved(t)[0]);
    await t.g(`Play.Floats.hide('dice')`); await t.sleep(200);
    await drag(70, 0, true);
    await t.sleep(500);
    t.eq(await open(), false, 'a real drag, 70 px, dropped back on its own slot: nothing is used');
    await set(t, []);
  });

  area.deep('a slot saved under an old name shows today\'s name', async (t) => {
    await set(t, [{ kind: 'panel', ref: 'moments', label: 'Moments', icon: 'flare' }, { kind: 'panel', ref: 'chars', label: 'Characters', icon: 'id-badge-2' }]);
    const names = await t.g(`[...document.querySelectorAll('.hb-slot')].slice(0, 2).map((e) => e.textContent.replace(/^[0-9]/, '').trim())`);
    t.ok(/Screen effects/.test(names[0]) && /Character cards/.test(names[1]), 'the names on the slots', names);
  });
};
