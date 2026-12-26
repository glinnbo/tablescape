// The map tools from the Toolbox: pointer, ruler, chalk, pen, text, eraser, markers and counters
'use strict';

module.exports = (area) => {
  area.title('Map tools');
  let own = null;
  area.before(async (K) => { await K.openDemo(); own = await K.newMap('Map tools (test)', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });

  const M = (t) => t.store.map(own);
  // A10 (open point): a map's thumbnail menu has Replace the picture: that map opens, the Library asks for a new picture
  area.quick('a map\'s thumbnail menu: Replace the picture opens that map and the Library to pick a new one', async (t) => {
    const other = await t.g(`([...document.querySelectorAll('.map-tile')].map((x) => x.dataset.id).find((id) => id !== Play.state().editMapId)) || null`);
    t.ok(other, 'another map\'s thumbnail');
    await t.rightClickSel(`.map-tile[data-id="${other}"]`);
    const items = await t.until(() => t.menu(), 3000, 'the thumbnail\'s menu');
    t.ok(items.some((x) => /Replace the picture/.test(x)), 'Replace the picture is in the menu', items);
    await t.menuPick('Replace the picture');
    await t.until(() => t.state.editMapId === other, 4000, 'that map open');
    await t.until(() => t.g('Play.Drawer.isOpen'), 4000, 'the Library to pick a picture');
    await t.g('Play.Drawer.close()');
    t.handle('edit.open', { id: own }); await t.settle();
  });
  // YC30 (UX audit, 12 Dec 2026)
  area.quick('YC30: a shaky click on a map tile (it moved 5 px and became a drag) still opens the map', async (t) => {
    if (t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.settle(); }
    const other = await t.g(`([...document.querySelectorAll('.map-tile')].map((x) => x.dataset.id).find((id) => id !== Play.state().editMapId)) || null`);
    t.ok(other, 'another map\'s thumbnail');
    await t.g(`(() => { const el = document.querySelector('.map-tile[data-id="${other}"]'); const r = el.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
      el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, clientX: x, clientY: y, dataTransfer: new DataTransfer() }));
      el.dispatchEvent(new DragEvent('dragend', { bubbles: true, clientX: x + 5, clientY: y })); })()`);
    await t.until(() => t.state.editMapId === other, 3000, 'that map open');
    t.handle('edit.open', { id: own }); await t.settle();
  });
  // YC33 (UX audit, 12 Dec 2026)
  area.quick('YC33: the chapter menu: New chapter under the list, Missing files last; it ends 8 px above its button; a New map takes its picture\'s name', async (t) => {
    if (t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.settle(); }
    await t.clickSel('.chapter-btn');
    await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the chapter menu');
    const lines = await t.g(`[...document.querySelectorAll('#menu.on .menu-item')].map((x) => x.textContent.trim())`);
    const n = t.store.cur.meta.chapters.length;
    t.eq(lines[n], 'New chapter', 'New chapter right under the chapters', lines);
    t.eq(lines[lines.length - 1], 'Missing files …', 'Missing files last', lines);
    const gap = await t.g(`document.querySelector('.chapter-btn').getBoundingClientRect().top - document.querySelector('#menu.on').getBoundingClientRect().bottom`);
    t.ok(Math.abs(gap - 8) < 1.5 || (await t.g(`document.querySelector('#menu.on').getBoundingClientRect().top`)) <= 5, '8 px above the button', gap);
    await t.key('Escape');
    const ms = require('../../mapstate');
    const m = ms.normalize({ name: 'New map' });
    ms.apply(m, 'bg.set', { path: 'C:/x/Ruined Chapel.png' }, (p) => ({ path: p, name: 'Ruined Chapel' }));
    t.eq(m.name, 'Ruined Chapel', 'a New map takes its first picture\'s name');
    const m2 = ms.normalize({ name: 'The crypt' });
    ms.apply(m2, 'bg.set', { path: 'C:/x/Ruined Chapel.png' }, (p) => ({ path: p, name: 'Ruined Chapel' }));
    t.eq(m2.name, 'The crypt', 'a named map keeps its name');
  });
  const clean = async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    t.handle('draw.clear', { mapId: own }); t.handle('mark.clear', { mapId: own });
    await t.settle();
    return M(t);
  };
  // YC3, YC4, YC7 (UX audit, 12 Dec 2026)
  area.quick('YC3, YC4, YC7: a double-click on a tile keeps the table; deleting the live map asks; a missing picture says so', async (t) => {
    await clean(t);
    const other = await t.g(`([...document.querySelectorAll('.map-tile')].map((x) => x.dataset.id).find((id) => id !== Play.state().editMapId)) || null`);
    t.ok(other, 'another map\'s thumbnail');
    await t.g(`document.querySelector('.map-tile[data-id="${other}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); await t.sleep(400); await t.settle();
    t.eq(t.state.liveMapId, own, 'YC3: the table keeps its map after a double-click on another tile');
    t.handle('edit.open', { id: own }); await t.settle();
    await t.rightClickSel(`.map-tile[data-id="${own}"]`);
    await t.until(() => t.menu(), 3000, 'the map\'s menu');
    await t.menuPick('Delete map');
    await t.until(() => t.g(`!!document.querySelector('.modal-back')`), 2000, 'YC4: a question');
    t.ok(/on the table/.test(await t.g(`document.querySelector('.modal-back').textContent`)), 'it says the map is on the table');
    await t.g(`[...document.querySelectorAll('.modal-back button')].find((b) => b.textContent.trim() === 'Cancel').click()`); await t.sleep(300);
    t.ok(t.store.allMapIds().includes(own), 'Cancel: the map stays');
    t.eq(t.state.liveMapId, own, 'and on the table');
    await t.g(`(() => { const v = Play.view(); v.broken.add('bg'); v.emit('broken'); })()`); await t.sleep(300);
    { const hurt = await t.g(`document.querySelector('#empty.on .empty-card') ? document.querySelector('#empty .empty-card').textContent : ''`); // (4.0: the file is there, but cannot be shown)
      t.ok(/cannot be shown/.test(hurt) && !/Find missing files/.test(hurt) && /Pick another picture/.test(hurt), 'a damaged picture says so, and does not offer to look for it', hurt); }
    await t.g(`(() => { Play.state().map.bg.missing = true; Play.view().emit('broken'); })()`); await t.sleep(300);
    const card = await t.g(`document.querySelector('#empty.on .empty-card') ? document.querySelector('#empty .empty-card').textContent : ''`);
    t.ok(/is missing/.test(card) && /Find missing files/.test(card) && /Pick another picture/.test(card), 'YC7: the card of a missing picture with both buttons', card);
    await t.g(`(() => { const v = Play.view(); delete Play.state().map.bg.missing; v.broken.delete('bg'); v.emit('broken'); })()`); await t.sleep(300);
    t.ok(!(await t.g(`document.querySelector('#empty').classList.contains('on')`)), 'found again: the card goes');
  });
  // (review 14 Dec 2026, point 9) every map delete asks: title and two buttons only; Cancel keeps it, Ctrl Z brings it back
  area.quick('review 14 Dec, point 9: deleting any map asks first; Cancel keeps it; Delete, then Ctrl Z brings it back', async (t) => {
    await clean(t);
    const ch = t.store.chapterOf(own);
    const id = t.handle('map.add', { chapterId: ch.id, name: 'Spare cellar (test)' }).id;
    try {
      await t.until(() => t.g(`!!document.querySelector('.map-tile[data-id="${id}"]')`), 3000, 'the spare map\'s thumbnail');
      const ask = async () => {
        await t.rightClickSel(`.map-tile[data-id="${id}"]`);
        await t.until(() => t.menu(), 3000, 'the map\'s menu');
        await t.menuPick('Delete map');
        await t.until(() => t.g(`!!document.querySelector('.modal-back')`), 2000, 'the question');
      };
      await ask();
      const q = await t.g(`(() => { const m = document.querySelector('.modal-back .modal'); return { h: m.querySelector('h2').textContent.trim(), p: m.querySelectorAll('.dlg-body p').length, btns: [...m.querySelectorAll('.modal-actions .btn')].map((b) => b.textContent.trim()) }; })()`);
      t.eq(q, { h: 'Delete Spare cellar (test)?', p: 0, btns: ['Cancel', 'Delete'] }, 'a map neither on the table nor with snapshots: it asks, with its title and the two buttons only');
      await t.g(`[...document.querySelectorAll('.modal-back button')].find((b) => b.textContent.trim() === 'Cancel').click()`); await t.sleep(300); await t.settle();
      t.ok(t.store.allMapIds().includes(id), 'Cancel: the map stays');
      await ask();
      await t.g(`[...document.querySelectorAll('.modal-back .modal-actions button')].find((b) => b.textContent.trim() === 'Delete').click()`); await t.sleep(300); await t.settle();
      t.ok(!t.store.allMapIds().includes(id), 'Delete: the map is gone');
      await t.g(`document.activeElement && document.activeElement.blur && document.activeElement.blur(); 0`);
      await t.key('z', ['control']); await t.settle();
      await t.until(() => t.store.allMapIds().includes(id), 3000, 'Ctrl Z: the map back');
    } finally {
      if (t.store.allMapIds().includes(id)) t.handle('map.remove', { id });
      if (t.state.editMapId !== own) t.handle('edit.open', { id: own });
      await t.settle();
    }
  });
  area.quick('YC8: a new picture for the map lies where the old one lay, as wide', async (t) => {
    await clean(t);
    await t.until(() => { const b = M(t).bg; return b && b.nw && (b.scale != null || b.span); }, 6000, 'the picture placed');
    const b = M(t).bg; const w = b.scale != null ? b.nw * b.scale : b.span;
    const other = b.path; // (the demo's other pictures bring walls files, which place them by their walls)
    t.handle('bg.set', { mapId: own, path: other, keepBox: true }); await t.settle();
    const n = M(t).bg;
    t.near(n.span, w, 0.001, 'as wide as the old one');
    t.near(n.x || 0, b.x || 0, 0.001, 'where it lay, across'); t.near(n.y || 0, b.y || 0, 0.001, 'and down');
    t.handle('history.undo', { mapId: own }); await t.settle();
    t.near(M(t).bg.scale, b.scale, 1e-9, 'Undo: the old placement back');
  });
  // (audit 25 Dec 2026) the 4000 dot video of an 8000 dot picture came at half the size, off its grid, walls and fog
  area.quick('a variant with half the dots lies where the picture lay, as wide', async (t) => {
    await clean(t); const fs = require('fs'); const path = require('path');
    await t.until(() => { const b = M(t).bg; return b && b.nw && b.scale != null; }, 6000, 'the picture placed');
    const b = { ...M(t).bg }; const file = path.join(path.dirname(b.path), 'zz half (test).png');
    fs.writeFileSync(file, await (async () => { // (half its dots)
      const d = await t.g(`(async () => { const c = document.createElement('canvas'); c.width = ${Math.round(b.nw / 2)}; c.height = ${Math.round(b.nh / 2)}; const x = c.getContext('2d'); x.fillStyle = '#777'; x.fillRect(0, 0, c.width, c.height); return c.toDataURL('image/png'); })()`);
      return Buffer.from(d.split(',')[1], 'base64');
    })());
    try {
      t.handle('bg.set', { mapId: own, path: file, keep: true });
      await t.until(() => { const n = M(t).bg; return n.path === file && n.nw === Math.round(b.nw / 2) && n.scale != null; }, 6000, 'the variant placed');
      const n = M(t).bg; t.near(n.nw * n.scale, b.nw * b.scale, 0.01, 'as wide as before'); t.near(n.x || 0, b.x || 0, 0.001, 'where it lay');
      // (two picked at once, and the first one's size comes late)
      t.handle('bg.set', { mapId: own, path: b.path, keep: true }); t.handle('bg.set', { mapId: own, path: file, keep: true });
      t.handle('bg.pin', { mapId: own, path: b.path, nw: b.nw, nh: b.nh });
      await t.until(() => { const q = M(t).bg; return q.path === file && q.nw === Math.round(b.nw / 2) && q.scale != null; }, 6000, 'the later one has its own size');
      t.near(M(t).bg.nw * M(t).bg.scale, b.nw * b.scale, 0.01, 'and the same width');
      t.handle('bg.set', { mapId: own, path: b.path, keep: true });
      await t.until(() => { const q = M(t).bg; return q.nw === b.nw && q.scale != null; }, 6000, 'and back'); t.near(M(t).bg.scale, b.scale, 1e-6, 'as at first');
    } finally { fs.rmSync(file, { force: true }); }
  });
  // (Glinn 25 Dec 2026) the grid was an undo step of its own: one Ctrl Z took back only that, and the message's Token, Asset and Overlay were refused
  area.quick('a picture for the map and the grid found in it are one undo step; something done between stays its own', async (t) => {
    await clean(t); const fs = require('fs'); const path = require('path');
    await t.until(() => { const b = M(t).bg; return b && b.nw && b.scale != null; }, 6000, 'the picture placed');
    const old = M(t).bg.path; const g0 = { ...M(t).grid }; const file = path.join(path.dirname(old), 'zz found 12x9 (test).png');
    fs.writeFileSync(file, Buffer.from((await t.g(`(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#777'; x.fillRect(0, 0, 1200, 900); return c.toDataURL('image/png'); })()`)).split(',')[1], 'base64'));
    const found = () => { const m = M(t); return m.bg.path === file && m.bg.scale != null && (m.grid.size !== g0.size || m.grid.ox !== g0.ox || m.grid.oy !== g0.oy); };
    const same = () => ['size', 'ox', 'oy'].every((k) => Math.abs((M(t).grid[k] || 0) - (g0[k] || 0)) < 1e-6);
    try {
      t.handle('grid.update', { mapId: own, size: g0.size * 1.37 }); Object.assign(g0, M(t).grid); // (sure to differ from the one found)
      const r = t.handle('bg.set', { mapId: own, path: file });
      await t.until(found, 6000, 'the grid from its name'); await t.settle();
      t.handle('history.undo', { mapId: own, step: r.step }); await t.settle();
      t.eq(M(t).bg.path, old, 'one Undo: the old picture'); t.ok(same(), 'and its grid', [g0, M(t).grid]);
      // a token placed before the grid was found
      t.handle('bg.set', { mapId: own, path: file });
      const tok = t.handle('layer.add', { mapId: own, path: t.pic('tokens'), role: 'token', x: 3, y: 3 }).selected;
      await t.until(found, 6000, 'the grid again'); await t.settle();
      t.handle('history.undo', { mapId: own }); await t.settle();
      t.ok(same() && M(t).bg.path === file && M(t).layers.some((l) => l.id === tok), 'Undo takes back the grid only: the token and the picture stay');
      t.handle('history.undo', { mapId: own });
      t.ok(!M(t).layers.some((l) => l.id === tok) && M(t).bg.path === file, 'then the token');
      t.handle('history.undo', { mapId: own });
      t.eq(M(t).bg.path, old, 'then the picture');
    } finally {
      if (M(t).bg.path !== old) t.handle('bg.set', { mapId: own, path: old });
      t.handle('grid.update', { mapId: own, size: g0.size / 1.37 }); await t.settle();
      fs.rmSync(file, { force: true });
    }
  });
  // (Glinn 25 Dec 2026)
  area.quick('an open menu closes when another map opens; a map tile\'s own menu stays', async (t) => {
    await clean(t);
    const other = t.store.allMapIds().find((id) => id !== own && t.store.map(id) && !t.store.map(id).broken);
    const go = async (id) => { t.handle('edit.open', { id }); await t.until(() => t.g(`Play.state().map && Play.state().map.id === ${JSON.stringify(id)}`), 8000, 'the other map'); await t.sleep(150); };
    try {
      await t.g(`UI.openMenu(innerWidth / 2, innerHeight / 2, [{ label: 'About this map (test)', action: () => {} }])`);
      t.ok(await t.menu(), 'a menu on the map');
      await go(other);
      t.eq(await t.menu(), null, 'it went with its map');
      await t.rightClickSel(`.map-tile[data-id="${own}"]`);
      await t.until(() => t.menu(), 3000, 'the tile\'s menu');
      await go(own);
      t.ok((await t.menu() || []).some((x) => /Replace the picture/.test(x)), 'the tile\'s menu is still there');
    } finally { await t.g('UI.closeMenu()'); if (t.state.editMapId !== own) await go(own); }
  });
  // a tool picked from the Toolbox, as at the table
  const tile = async (t, label) => {
    await t.g(`document.querySelector('.rail-btn[data-id="toolbox"]').click()`);
    await t.until(() => t.popTitle(), 3000, 'the Toolbox');
    const ok = await t.g(`(() => { const b = [...document.querySelectorAll('#pop .tb-tile')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
    t.ok(ok, `the Toolbox has ${label}`);
    await t.sleep(250);
  };
  // (the tool's panel lies over the left of the map: everything is done to the right of it)
  const cell = (t, cx, cy) => { const g = M(t).grid; return t.scr((g.ox || 0) + cx * g.size, (g.oy || 0) + cy * g.size); };

  area.quick('the Ruler measures a drag in feet and shows it on the TV', async (t) => {
    await clean(t);
    await tile(t, 'Ruler');
    // from the middle of one square to the middle of the sixth one over
    const a = await cell(t, 14.5, 8.5); const b = await cell(t, 20.5, 8.5);
    await t.mouse('mouseMove', a.x, a.y); await t.mouse('mouseDown', a.x, a.y);
    for (let i = 1; i <= 8; i++) await t.mouse('mouseMove', a.x + ((b.x - a.x) * i) / 8, a.y, 'left', { modifiers: ['leftButtonDown'] });
    // (read while the button is still held, once the TV has caught up with the last move)
    let shown = null;
    await t.until(async () => { shown = (await t.tvDebug()).measure; return shown && /\b30\s*ft\b/.test(shown); }, 4000, 'the TV to show 30 ft for 6 squares').catch((e) => { throw new Error(`${e.message} (it shows ${JSON.stringify(shown)})`); });
    await t.mouse('mouseUp', b.x, b.y);
    // (YI37.3) the GM's label says whether the players see it; (YI37.2) let go, it fades out before it goes
    t.ok(await t.g(`!!document.querySelector('.sv-measure-label .sv-measure-eye')`), 'an eye on the GM\'s ruler label');
    await t.until(() => t.g(`!!document.querySelector('.sv-measure-label.fading')`), 4500, 'the ruler to fade');
    await t.until(() => t.g(`(() => { const e = document.querySelector('.sv-measure-label'); return !e || e.style.display === 'none'; })()`), 2000, 'the ruler gone after its fade');
  });

  area.quick('a Pen line stays on the map and shows on the TV', async (t) => {
    await clean(t);
    await tile(t, 'Pen');
    await t.drag(await cell(t, 14, 9), await cell(t, 21, 10), 12);
    const pen = await t.until(() => M(t).draw.find((d) => d.kind === 'pen'), 3000, 'the line');
    t.ok(pen.pts.length / 2 >= 4, 'the line follows the mouse', pen.pts.length / 2);
    await t.until(async () => (await t.tvDebug()).pens >= 1, 3000, 'the line on the TV');
  });

  area.deep('the Spotlight darkens the TV except around the mouse; Esc ends it', async (t) => {
    await clean(t);
    await tile(t, 'Spotlight');
    const p = await cell(t, 18, 8);
    await t.mouse('mouseMove', p.x, p.y); await t.sleep(80); await t.mouse('mouseMove', p.x + 12, p.y + 4);
    await t.until(async () => (await t.tvDebug()).spot === true, 3000, 'the spotlight on the TV');
    // (YU15.3) an Esc that closes a panel leaves the Spotlight on; the next Esc ends it
    const panel = !!(await t.popTitle());
    if (panel) { await t.key('Escape'); await t.sleep(300); t.eq((await t.tvDebug()).spot, true, '(YU15.3) Esc closed the panel: the spotlight stays'); }
    await t.key('Escape');
    await t.until(async () => (await t.tvDebug()).spot === false, 3000, 'the spotlight to end');
  });

  area.deep('Chalk shows on the TV and is not kept with the map', async (t) => {
    await clean(t);
    await tile(t, 'Chalk');
    const n0 = M(t).draw.length;
    await t.drag(await cell(t, 14, 6), await cell(t, 21, 7), 12);
    await t.until(async () => (await t.tvDebug()).chalk >= 1, 3000, 'the chalk on the TV');
    t.eq(M(t).draw.length, n0, 'drawings kept with the map');
  });

  area.deep('Marks → Label: a click, a few words and Enter put a label on the map and the TV', async (t) => { // (Third Builder (third-marks-tool): Text moved from Draw into Marks)
    await clean(t);
    await tile(t, 'Marks');
    await t.g(`Play.ui.mark.me = false; Play.ui.mark.text = ''; document.querySelector('#pop .mk-kinds .tile[data-v="label"]').click()`);
    await t.sleep(200);
    const p = await cell(t, 17, 5);
    await t.click(p.x, p.y);
    await t.sleep(250);
    t.gm().webContents.focus();
    await t.type('The old well');
    await t.key('Enter');
    const tx = await t.until(() => M(t).draw.find((d) => d.kind === 'text'), 3000, 'the label');
    t.eq(tx.text, 'The old well', 'what it says');
    await t.until(async () => (await t.tvDebug()).texts.includes('The old well'), 3000, 'the label on the TV');
  });

  area.deep('Erase removes a pen line it is dragged across; Ctrl + Z brings the line back', async (t) => {
    await clean(t);
    await tile(t, 'Pen');
    await t.drag(await cell(t, 14, 9), await cell(t, 21, 9), 12);
    await t.until(() => M(t).draw.filter((d) => d.kind === 'pen').length === 1, 3000, 'the line');
    await tile(t, 'Erase');
    await t.drag(await cell(t, 17.5, 7.5), await cell(t, 17.6, 10.5), 10);
    await t.until(() => M(t).draw.filter((d) => d.kind === 'pen').length === 0, 3000, 'the line to be erased');
    t.gm().webContents.focus();
    await t.key('Z', ['control']);
    await t.until(() => M(t).draw.filter((d) => d.kind === 'pen').length === 1, 3000, 'the line to come back');
  });

  area.deep('a pin placed with a click shows on the TV; Clear removes it and Undo brings it back', async (t) => {
    await clean(t);
    await tile(t, 'Marks'); // (Third Builder (third-marks-tool): was Marker)
    await t.g(`Play.ui.mark.me = false; Play.ui.mark.text = ''; document.querySelector('#pop .mk-kinds .tile[data-v="pin"]').click()`);
    await t.sleep(200);
    const p = await cell(t, 19, 5);
    await t.click(p.x, p.y);
    const mk = await t.until(() => M(t).marks.find((m) => m.kind !== 'note' && m.kind !== 'counter'), 3000, 'the marker');
    await t.until(async () => (await t.tvDebug()).marks.includes(mk.kind), 3000, 'the marker on the TV');
    await t.cmd('mark.clear', { mapId: own });
    t.eq(M(t).marks.length, 0, 'markers after Clear');
    await t.cmd('history.undo');
    t.eq(M(t).marks.length, 1, 'markers after Undo');
  });

  area.deep('a Counter set to count down goes down by one each round and shows its number on the TV', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    await t.cmd('mark.add', { mapId: own, kind: 'counter', x: 18 * k, y: 6 * k, label: 'Ritual', value: 3, auto: 'down' });
    await t.until(async () => (await t.tvDebug()).counters.includes('Ritual=3'), 3000, 'the counter on the TV');
    await t.cmd('round.next', { mapId: own });
    t.eq(M(t).marks[0].value, 2, 'the counter after a round');
    await t.until(async () => (await t.tvDebug()).counters.includes('Ritual=2'), 3000, 'the new number on the TV');
    await t.cmd('mark.add', { mapId: own, kind: 'counter', x: 20 * k, y: 6 * k, label: 'Still', value: 5 });
    await t.cmd('round.next', { mapId: own });
    t.eq(M(t).marks.find((x) => x.label === 'Still').value, 5, 'a counter that does not follow the rounds stays');
  });

  // N1 (open point): Undo in a toast after switching map undoes the map it was done on, not the one open now
  area.quick('Undo in a toast after a switch of map undoes the map it was done on', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const id = (await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 6.5 * k, y: 6.5 * k, size: 1 })).selected;
    await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token');
    await t.g(`Play.undoable('layer.remove', { id: ${JSON.stringify(id)} })`);
    await t.until(() => !M(t).layers.some((l) => l.id === id), 3000, 'the token removed');
    const other = t.store.allMapIds().find((x) => x !== own);
    const n0 = t.store.map(other).layers.length; const w0 = t.store.map(other).walls.length;
    t.handle('wall.add', { mapId: other, segs: [[1, 1, 2, 1]] }); // (something to undo on the other map)
    t.handle('edit.open', { id: other });
    await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(other)}`), 4000, 'the other map open');
    await t.until(() => t.rect('.toast .toast-undo'), 3000, 'the toast with Undo still there');
    await t.clickSel('.toast .toast-undo');
    await t.until(() => M(t).layers.some((l) => l.id === id), 3000, 'Undo brings the token back on its own map');
    t.eq([t.store.map(other).layers.length, t.store.map(other).walls.length], [n0, w0 + 1], 'the open map untouched');
    t.handle('edit.open', { id: own });
  });

  // N2 (open point): with no map, the map's panels don't open (they broke); the Toolbox still does
  area.quick('with no map open, the map\'s panels stay shut without an error', async (t) => {
    await clean(t);
    const before = t.state.editMapId;
    t.state.editMapId = null; t.broadcast();
    try {
      await t.until(() => t.g('!Play.state().map'), 3000, 'no map open');
      for (const id of ['walls', 'fog', 'party', 'fx']) {
        await t.g(`Play.openPop(${JSON.stringify(id)})`);
        t.ok(!(await t.g(`!!document.querySelector('#pop .pop-error, #pop .pop-fail')`)) && !(await t.g(`document.querySelector('#pop') && document.querySelector('#pop').textContent.includes('ran into a problem')`)), `${id}: no "ran into a problem"`);
      }
    } finally { t.handle('edit.open', { id: before || own }); await t.until(() => t.g('!!Play.state().map'), 3000, 'the map back'); }
  });

  // N5, N7, N8, N9 (open points): token Bigger snaps to the 5e sizes; X after J puts marks on the table again; Esc with
  // nothing else to close goes back to Select; a painted area's wheel says Stronger / Weaker
  area.quick('token made Large sits on the grid; X after J; Esc back to Select; Stronger and Weaker for a painted area', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    const id = (await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 8.5 * k, y: 8.5 * k, size: 1 })).selected;
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token');
      t.gm().webContents.focus(); await t.key('V');
      const token = await t.rect(`.sv-token[data-id="${id}"]`);
      await t.click(token.cx, token.cy, 'right');
      await t.until(() => t.count('#tok-grid .tg-t'), 3000, 'the token actions');
      await t.sleep(300);
      await t.clickText('#tok-grid .tg-t', 'Size');
      await t.until(() => t.findText('#token-sheet .tsf-tile[data-v="2"]', 'Large'), 3000, 'the sizes');
      await t.clickText('#token-sheet .tsf-tile[data-v="2"]', 'Large');
      const l = await t.until(() => { const x = M(t).layers.find((q) => q.id === id); return x && x.size !== 1 && x; }, 3000, 'bigger');
      t.eq(l.size, 2, 'Medium → Large (was 1.5)');
      const g = M(t).grid; const off = (v, o) => { const q = (v - (o || 0)) / g.size; return Math.abs(q - Math.round(q)); };
      t.ok(off(l.x, g.ox) < 0.01 && off(l.y, g.oy) < 0.01, 'a Large token sits on grid lines (its middle on a corner)', [off(l.x, g.ox), off(l.y, g.oy)]);
    } finally { await t.cmd('layer.remove', { mapId: own, id }); }
    // N7
    await t.key('J'); await t.sleep(200);
    t.ok(await t.g('!!Play.ui.mark.me'), 'J: a note only you see');
    await t.key('X'); await t.sleep(200);
    t.ok(await t.g('!Play.ui.mark.me'), 'X afterwards: marks go on the table again');
    // N8
    await t.key('W'); await t.until(() => t.g(`Play.ui.tool === 'walls'`), 3000, 'Walls');
    await t.key('Escape'); await t.sleep(150);
    if (await t.g(`Play.ui.tool !== 'select'`)) { await t.key('Escape'); await t.sleep(150); }
    t.eq(await t.g('Play.ui.tool'), 'select', 'Esc, with nothing else to close: back to Select');
    // N9
    const rid = (await t.cmd('fx.add', { mapId: own, kind: 'region', preset: 'mist', intensity: 1, density: 1, speed: 1, strokes: [{ sid: 'a', r: 2 * k, pts: [12 * k, 12 * k, 16 * k, 12 * k] }] })).selected;
    try {
      await t.g(`Play.openFxRadial(${JSON.stringify(rid)}, 400, 300)`);
      const labels = await t.until(async () => { const x = await t.g(`[...document.querySelectorAll('#radial .radial-item > span')].map((s) => s.textContent)`); return x.length && x; }, 3000, 'the area\'s wheel');
      t.has(labels, 'Stronger', 'the area\'s wheel'); t.has(labels, 'Weaker', 'the area\'s wheel');
    } finally { await t.g(`document.querySelector('#radial .radial-center') && document.querySelector('#radial .radial-center').click()`); if (rid) t.handle('fx.remove', { mapId: own, id: rid }); }
  });

  area.deep('a note is for the GM alone: on the GM screen, never on the TV', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    await t.cmd('mark.add', { mapId: own, kind: 'note', x: 18 * k, y: 9 * k, text: 'Trap under the rug' });
    await t.sleep(300);
    const d = await t.tvDebug();
    t.eq(d.notes, 0, 'notes on the TV');
    t.ok(!(await t.t(`document.body.textContent.includes('Trap under the rug')`)), 'its words are nowhere on the TV');
    t.ok(await t.g(`document.querySelectorAll('.sv-mark.kind-note, .sv-note').length >= 1`), 'the GM sees the note');
  });
  // YC13 (UX audit, 12 Dec 2026): a new chapter's empty map can be drawn itself
  area.quick('YC13: new chapter, Draw it on the empty map: Draw opens on that map, no second map', async (t) => {
    const ch = t.handle('chapter.add', { name: 'Draw it (test)' });
    try {
      const chap = () => t.store.cur.meta.chapters.find((c) => c.id === ch.id);
      t.eq(chap().maps.length, 1, 'the new chapter has its one empty map');
      const id = chap().maps[0].id || chap().maps[0];
      await t.until(() => t.g(`!!document.querySelector('#empty.on .em-draw')`), 4000, 'Draw it on the empty map\'s card');
      await t.g(`document.querySelector('#empty .em-draw').click()`);
      await t.until(async () => (await t.tool()) === 'oldschool', 4000, 'the Draw tool');
      t.ok(!!t.store.map(id).os, 'that map is a drawn map now');
      t.eq(t.state.editMapId, id, 'and it is the one open');
      t.eq(chap().maps.length, 1, 'no second map in the chapter');
      t.ok(!(await t.g(`document.querySelector('#empty').classList.contains('on')`)), 'the empty card is gone');
    } finally {
      await t.g(`Play.closePop(); Play.setTool('select')`);
      t.handle('chapter.remove', { id: ch.id });
      t.handle('edit.open', { id: own }); await t.settle();
    }
  });

  // (22 Dec 2026, Glinn: "it starts happening when I zoom in and then out again, by a lot") a big picture was unpacked whole
  // at every step of a zoom: now it is shown from smaller sizes, close up in tiles (pic-levels.js)
  area.quick('a big map picture is shown on the GM screen from a size that fits the zoom, close up in tiles, and zooming unpacks nothing big', async (t) => {
    const fs = require('fs'); const path = require('path'); const { nativeImage } = require('electron');
    const W = 3600; const H = 2000; const b = Buffer.alloc(W * H * 4, 255); for (let i = 0; i < W * H; i++) { b[i * 4] = (i % W) >> 4; b[i * 4 + 1] = Math.floor(i / W) >> 3; }
    const file = path.join(t.dir, 'Big picture.png'); fs.writeFileSync(file, nativeImage.createFromBitmap(b, { width: W, height: H }).toPNG());
    const was = t.state.editMapId; const id = await t.newMap('Big picture', { blank: true });
    try {
      t.handle('bg.set', { mapId: id, path: file });
      const look = () => t.g(`(() => { const v = [...SceneView.alive].find((x) => x.gm && x.map && x.map.id === '${id}'); const el = v && v.bgNode && v.bgNode.el; if (!el) return null; const s = PicLevels.sets.get(v.bgNode.url); const at = s && s.small.find((x) => el.style.content.includes(x.url)); return { nw: el.naturalWidth, tiles: s && s.tiles && s.tiles.length, k: at ? at.k : 1, deep: document.querySelectorAll('.sv-deep > i').length, box: Math.round(el.getBoundingClientRect().width) }; })()`);
      const zoom = (dots) => t.g(`(() => { const v = [...SceneView.alive].find((x) => x.gm && x.map && x.map.id === '${id}'); const r = v.root.getBoundingClientRect(); const now = v.bgNode.el.getBoundingClientRect().width * devicePixelRatio / ${W}; v.zoomAt(r.left + r.width / 2, r.top + r.height / 2, ${dots} / now); })()`);
      const l = await t.until(async () => { const x = await look(); return x && x.tiles && x; }, 12000, 'the smaller sizes and the tiles');
      t.eq([l.nw, l.tiles], [W, 8], 'the picture keeps its own size; its tiles');
      const seen = [];
      for (const r of [0.1, 0.2, 0.4, 0.9, 0.2]) { await zoom(r); const x = await look(); seen.push([r, x.k, x.deep]); }
      t.eq(seen, [[0.1, 8, 0], [0.2, 4, 0], [0.4, 2, 0], [0.9, 2, 8], [0.2, 4, 0]], 'the size that fits, close up the tiles over the half one, gone again further out');
    } finally { t.handle('edit.open', { id: was }); t.handle('map.remove', { id }); await t.settle(); }
    t.eq(await t.g(`document.querySelectorAll('.sv-deep').length`), 0, 'nothing of it is left on another map');
  });
};
