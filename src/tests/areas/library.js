// The library drawer: maps, tokens, overlays and sounds
'use strict';

module.exports = (area) => {
  area.title('Library');
  area.before(async (K) => { await K.openDemo(); });

  const open = async (t) => {
    await t.g(`Play.ui.lib.cat = 'all'; Play.ui.lib.shelf = null; Play.ui.lib.full = false`);
    t.gm().webContents.focus();
    await t.key('L');
    await t.until(() => t.g(`!!document.querySelector('#drawer.on')`), 3000, 'the library drawer');
    await t.until(async () => (await t.count('#drawer .lt')) >= 3, 5000, 'the library\'s files');
  };

  area.quick('L opens the library with a card for each file and their pictures', async (t) => {
    await open(t);
    const tiles = await t.count('#drawer .lt');
    t.ok(tiles >= 5, 'cards in the library', tiles);
    await t.until(async () => (await t.count('#drawer .lt .thumb.loaded')) >= 3, 15000, 'the pictures to load');
  });

  area.quick('YS26: the Library slides back behind the rail when it closes; a folder row\'s tip has no key cap', async (t) => {
    await open(t);
    t.eq(await t.count('#drawer .lib-tree-row[data-key], #drawer .lf-card[data-key]'), 0, 'YS26.2: no folder path as a key');
    await t.g(`window.__leave = false; window.__mo = new MutationObserver((l) => { if (l.some((m) => [...m.addedNodes].some((n) => n.classList && n.classList.contains('pop-leave')))) window.__leave = true; }); window.__mo.observe(document.getElementById('drawer').parentElement, { childList: true }); 0`);
    await t.key('Escape');
    t.ok(!(await t.g(`!!document.querySelector('#drawer.on')`)), 'Esc closes it');
    t.ok(await t.g(`window.__mo.disconnect(), window.__leave || matchMedia('(prefers-reduced-motion: reduce)').matches`), 'YS26.1: a box of its look slides away');
    await t.sleep(500);
    t.eq(await t.count('.pop-leave'), 0, 'and is gone after it');
  });

  area.quick('a token dragged from the library onto the map is placed there', async (t) => {
    await open(t);
    const n0 = t.E().layers.filter((l) => l.role === 'token').length;
    const vp = await t.viewport();
    const at = { x: Math.round(vp.x + vp.w * 0.7), y: Math.round(vp.y + vp.h * 0.3) };
    const r = await t.g(`(() => {
      const tile = [...document.querySelectorAll('#drawer .lt')].find((x) => x.textContent.includes('Ogre'));
      if (!tile) return 'no Ogre card';
      const dt = new DataTransfer();
      tile.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const vp = document.getElementById('viewport');
      const o = { bubbles: true, cancelable: true, clientX: ${at.x}, clientY: ${at.y}, dataTransfer: dt };
      vp.dispatchEvent(new DragEvent('dragover', o));
      vp.dispatchEvent(new DragEvent('drop', o));
      return 'dropped';
    })()`);
    t.eq(r, 'dropped', 'the drag');
    await t.until(() => t.E().layers.filter((l) => l.role === 'token').length === n0 + 1, 4000, 'the new token');
    const tok = t.E().layers.filter((l) => l.role === 'token').pop();
    t.ok(/Ogre/.test(tok.name), 'it is the Ogre', tok.name);
  });

  area.deep('YR40: a token clicked three times in the Library lands on three squares side by side, and says so with Undo', async (t) => {
    await open(t);
    const goblins = () => t.E().layers.filter((l) => l.role === 'token' && /Goblin/.test(l.path || ''));
    const n0 = goblins().length;
    for (let i = 1; i <= 3; i++) {
      await t.g(`(() => { const it = Play.Drawer.items.find((x) => x.cat === 'tokens' && /Goblin/.test(x.name)); return Play.Drawer.use(it, 'token'); })()`);
      await t.until(() => goblins().length === n0 + i, 4000, `goblin ${i}`);
    }
    const added = goblins().slice(n0);
    const spots = new Set(added.map((l) => `${Math.round(l.x)},${Math.round(l.y)}`));
    t.eq(spots.size, 3, 'three squares', added.map((l) => [l.x, l.y]));
    const words = await t.g(`[...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent)`);
    t.ok(words.some((w) => / placed/.test(w) && /Undo/.test(w)), 'a short word with Undo', words);
    for (const l of added) await t.cmd('layer.remove', { id: l.id });
    await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove()); Play.Drawer.close()`).catch(() => {});
  });

  area.deep('the search narrows the library to what matches and comes back when emptied', async (t) => {
    await open(t);
    const all = await t.count('#drawer .lt');
    await t.g(`(() => { const q = document.querySelector('#drawer input[type="search"], #drawer .lib-search input, #drawer input'); q.focus(); q.value = 'goblin'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const hit = await t.until(async () => { const n = await t.count('#drawer .lt'); return n >= 1 && n < all && n; }, 4000, 'fewer cards for "goblin"');
    const names = await t.g(`[...document.querySelectorAll('#drawer .lt')].map((x) => x.textContent.trim())`);
    t.ok(names.every((n) => /goblin/i.test(n)), 'every card matches', names);
    await t.g(`(() => { const q = document.querySelector('#drawer input[type="search"], #drawer .lib-search input, #drawer input'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await t.until(async () => (await t.count('#drawer .lt')) > hit, 4000, 'all cards to come back');
  });

  area.deep('every kind of file is listed under its category', async (t) => {
    const cats = {};
    for (const x of t.library.listLibrary()) cats[x.cat] = (cats[x.cat] || 0) + 1;
    for (const want of ['maps', 'tokens', 'handouts', 'portraits', 'overlays']) t.ok(cats[want] >= 1, `the demo library has ${want}`, cats);
    t.ok(Object.keys(cats).every((c) => c && c !== 'undefined'), 'no file without a category', cats);
  });

  area.deep('a Ready token deleted from the library: a quiet word when the app is looked at again, greyed in Tokens, Take them off clears it', async (t) => {
    const fs = require('fs'); const path = require('path');
    const src = t.pic('tokens', /Goblin/i);
    const tmp = path.join(path.dirname(src), `Vanishing${path.extname(src)}`);
    fs.copyFileSync(src, tmp);
    await t.sleep(300);
    const ch = t.store.cur.meta.chapters[0];
    await t.cmd('ready.set', { chapterId: ch.id, kind: 'tokens', items: [{ path: tmp }] });
    // (bug hunt GM1, 30 Nov 2026) the other Ready lists, to see that the Undo below leaves them alone
    const ready0 = { handouts: ((ch.ready || {}).handouts || []).map((x) => ({ path: x.path })), other: ((ch.ready || {}).other || []).map((x) => ({ path: x.path })) };
    await t.cmd('ready.set', { chapterId: ch.id, kind: 'handouts', items: [{ path: t.pic('handouts') }] });
    await t.cmd('ready.set', { chapterId: ch.id, kind: 'other', items: [{ path: t.pic('overlays') }] });
    fs.unlinkSync(tmp);
    // (the app looks for missing files when its window is looked at again)
    await t.g(`document.querySelectorAll('.toast').forEach((x) => x.remove()); window.dispatchEvent(new Event('focus')); 1`);
    const toast = await t.until(() => t.g(`(() => { const x = [...document.querySelectorAll('.toast')].find((e) => /Take them off/.test(e.textContent)); return x ? { text: x.textContent, error: x.classList.contains('error') } : null; })()`), 8000, 'the word about the missing file');
    t.eq(toast.error, false, 'it is not shown as an error');
    t.gm().webContents.focus();
    await t.key('N');
    await t.until(() => t.g(`document.querySelectorAll('#pop .ready-row .tok-pick.missing').length === 1`), 5000, 'the token greyed on the Ready row');
    await t.key('Escape');
    await t.g(`[...document.querySelectorAll('.toast button')].find((b) => /Take them off/.test(b.textContent)).click()`);
    await t.until(() => !((t.store.cur.meta.chapters[0].ready || {}).tokens || []).length, 4000, 'the Ready list to be cleared of it');
    // Undo on its message: the token is back on its list, and the other lists are as they were (they were emptied)
    const R = () => t.store.cur.meta.chapters[0].ready || {};
    try {
      await t.until(() => t.g(`!![...document.querySelectorAll('.toast .toast-undo')].find((b) => /Undo/.test(b.textContent))`), 4000, 'Undo on the message');
      await t.g(`[...document.querySelectorAll('.toast .toast-undo')].find((b) => /Undo/.test(b.textContent)).click()`);
      await t.until(() => (R().tokens || []).length === 1, 4000, 'the token back on its Ready list');
      await t.sleep(400);
      t.eq([(R().handouts || []).length, (R().other || []).length], [1, 1], 'Undo: Ready handouts and Ready other are still there');
    } finally {
      await t.cmd('ready.set', { chapterId: ch.id, kind: 'tokens', items: [] });
      await t.cmd('ready.set', { chapterId: ch.id, kind: 'handouts', items: ready0.handouts });
      await t.cmd('ready.set', { chapterId: ch.id, kind: 'other', items: ready0.other });
      await t.g(`document.querySelectorAll('.toast').forEach((x) => x.remove()); 1`);
    }
  });
  // I8 (Glinn's own sound effects): a library gets the new starter sounds; an old starter sound still as it came moves to
  // Audio/Old sounds (not deleted); every screen effect's built-in sound is there
  area.quick('the Soundboard starter sounds: the new ones come, an untouched old one moves to Audio/Old sounds', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-lib-'));
    const root0 = t.library.root; // (the library goes back to its own folder afterwards: the checks after this one found it empty)
    try {
      fs.mkdirSync(path.join(root, 'Audio', 'SFX'), { recursive: true });
      fs.writeFileSync(path.join(root, 'Audio', 'SFX', 'Thunder.ogg'), Buffer.alloc(32511)); // as the old one came
      fs.writeFileSync(path.join(root, 'Audio', 'SFX', 'Door creak.ogg'), Buffer.alloc(100)); // one the GM changed: it stays
      fs.copyFileSync(path.join(__dirname, '..', '..', 'renderer', 'sfx', 'moment-timestop.wav'), path.join(root, 'Audio', 'SFX', 'Horror hit 1.wav')); // its first name
      t.library.ensureLibrary(root, null);
      for (const f of ['Thunder.wav', 'Door creak.wav', 'Monster roar 1.wav', 'Monster roar 2.wav', 'Footsteps.wav', 'Heartbeat.wav', 'Horror strike.wav', 'Horror drums.wav', 'Horror boom.wav', 'Dragon roar.wav', 'Explosion.wav', 'Choir hit.wav', 'Bell.wav']) t.ok(fs.existsSync(path.join(root, 'Audio', 'SFX', f)), `${f} is there`);
      t.ok(!fs.existsSync(path.join(root, 'Audio', 'SFX', 'Thunder.ogg')) && fs.existsSync(path.join(root, 'Audio', 'Old sounds', 'Thunder.ogg')), 'the old Thunder moved to Audio/Old sounds');
      t.ok(fs.existsSync(path.join(root, 'Audio', 'SFX', 'Door creak.ogg')), 'a changed one stays where it was');
      t.ok(!fs.existsSync(path.join(root, 'Audio', 'SFX', 'Horror hit 1.wav')), 'Horror hit 1 is now Horror strike (a pad of its own)');
    } finally { if (root0) t.library.ensureLibrary(root0, null); fs.rmSync(root, { recursive: true, force: true }); }
    const ids = require('../../renderer/moments.js').LIST.map((d) => d.id).filter((id) => id !== 'lightning');
    const sfx = path.join(__dirname, '..', '..', 'renderer', 'sfx');
    const missing = ids.filter((id) => !fs.existsSync(path.join(sfx, `moment-${id}.wav`)) && !fs.existsSync(path.join(sfx, `moment-${id}.ogg`)));
    t.eq(missing, [], 'every screen effect has its built-in sound (Birds and Bat swarm too)');
    t.ok(fs.existsSync(path.join(sfx, 'thunder-roll.wav')), 'the thunder after a lightning strike');
    const skins = await t.g(`Object.keys(FXDATA.SKINS).map((k) => [k, FXDATA.spellSound(k)])`);
    t.eq(skins.filter(([, f]) => !fs.existsSync(path.join(__dirname, '..', '..', 'renderer', f))).map(([k]) => k), [], 'every spell look has its sound');
  });

  // UI audit VJ3 (Open Points): the Library renames, moves and deletes; the open campaign follows
  area.quick('VJ3: a file renamed or moved in the Library is followed by the open campaign; Delete asks when it is used and goes to the bin, never for good', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library');
    const lib = (a, arg) => t.g(`window.ts.library(${JSON.stringify(a)}, ${JSON.stringify(arg)})`);
    const src = t.pic('tokens', /Goblin/i); const ext = path.extname(src);
    const dir = path.join(library.root, 'Tokens', 'VJ3 test'); const dir2 = path.join(library.root, 'Tokens', 'VJ3 moved');
    fs.mkdirSync(dir, { recursive: true });
    const f0 = path.join(dir, `Vj3 raider${ext}`); const spare = path.join(dir, `Vj3 spare${ext}`); const taken = path.join(dir, `Vj3 taken${ext}`);
    for (const f of [f0, spare, taken]) fs.copyFileSync(src, f);
    const mapId = t.state.editMapId;
    const id = t.handle('layer.add', { mapId, path: f0, role: 'token', x: 3, y: 3, size: 1 }).selected;
    const layer = () => t.store.map(mapId).layers.find((l) => l.id === id);
    const ch = t.store.cur.meta.chapters[0]; const ready0 = ((ch.ready || {}).tokens || []).map((r) => ({ path: library.resolveRef(r) }));
    await t.cmd('ready.set', { chapterId: ch.id, kind: 'tokens', items: [...ready0, { path: f0 }] });
    await lib('fav', { path: f0, on: true });
    const bin = path.join(path.resolve(process.env.TS_TEST_DIR), 'bin');
    try {
      t.eq(layer().rel, 'Tokens/VJ3 test/Vj3 raider' + ext, 'the token on the map names the file by its place in the library');
      // rename
      t.ok(!(await lib('rename', { path: f0, name: 'a/b' })).ok, 'a name with a slash is turned away');
      const clash = await lib('rename', { path: f0, name: 'Vj3 taken' });
      t.ok(!clash.ok && /already there/.test(clash.error || '') && fs.existsSync(f0), 'a name that is taken is turned away, the file stays', clash);
      const r = await lib('rename', { path: f0, name: 'Vj3 chief' });
      t.ok(r.ok && r.uses >= 2, 'renamed; the campaign follows in at least two places (the map, the Ready list)', r);
      t.eq([fs.existsSync(f0), fs.existsSync(r.path)], [false, true], 'the file under its new name');
      t.eq([layer().rel, layer().missing, path.basename(layer().path)], ['Tokens/VJ3 test/Vj3 chief' + ext, false, 'Vj3 chief' + ext], 'the token on the map follows and is not missing');
      t.ok(((t.store.cur.meta.chapters[0].ready || {}).tokens || []).some((x) => x.rel === 'Tokens/VJ3 test/Vj3 chief' + ext), 'the Ready list follows');
      t.eq(library.listLibrary().find((x) => x.path === r.path).fav, true, 'it keeps its star');
      // move, into a new folder
      const m = await lib('move', { path: r.path, folder: 'Tokens', newFolder: 'VJ3 moved' });
      t.ok(m.ok && m.folder === 'Tokens/VJ3 moved' && fs.existsSync(m.path) && !fs.existsSync(r.path), 'moved into a new folder', m);
      t.eq([layer().rel, layer().missing], ['Tokens/VJ3 moved/Vj3 chief' + ext, false], 'the token on the map follows the move');
      t.ok(!(await lib('move', { path: m.path, folder: '../outside' })).ok, 'a place outside the library is turned away');
      // delete: a file the campaign uses asks first and says where
      const ask = await lib('trash', { path: m.path });
      t.ok(!ask.ok && ask.ask && ask.uses.length >= 1 && fs.existsSync(m.path), 'used by the campaign: it asks, with where, and the file stays', ask);
      const gone = await lib('trash', { path: m.path, sure: true });
      t.ok(gone.ok && !fs.existsSync(m.path), 'said yes: it leaves the library', gone);
      // (YR10: it waits in the library's .cache/bin for its Undo; the next start sends it on to the bin)
      const held = path.join(library.root, '.cache', 'bin', String(gone.held || ''));
      t.ok(!!gone.held && fs.existsSync(path.join(held, 'Vj3 chief' + ext)), 'and waits in the library\'s bin for its Undo, not deleted for good', gone);
      const back = await lib('untrash', { id: gone.held });
      t.ok(back.ok && fs.existsSync(m.path), 'Undo: the file is back where it was', back);
      t.ok((await lib('trash', { path: m.path, sure: true })).ok && !fs.existsSync(m.path), 'and away again');
      // a file nobody uses goes without a question; what is not the library's own is never touched
      const quick = await lib('trash', { path: spare });
      t.ok(quick.ok && !quick.ask && !fs.existsSync(spare), 'an unused file goes to the bin without a question', quick);
      const app = await lib('trash', { path: path.join(__dirname, '..', '..', '..', 'package.json'), sure: true });
      t.ok(!app.ok && fs.existsSync(path.join(__dirname, '..', '..', '..', 'package.json')), 'a file outside the library is never touched', app);
    } finally {
      t.handle('layer.remove', { mapId, id });
      await t.cmd('ready.set', { chapterId: ch.id, kind: 'tokens', items: ready0 });
      for (const d of [dir, dir2, bin]) fs.rmSync(d, { recursive: true, force: true }); // (the check's own copies in the self-test's library)
    }
  });

  area.quick('VJ3: a file\'s right-click menu in the Library has Rename, Move to and Delete; what comes with the app has none of them', async (t) => {
    await open(t);
    await t.g(`(() => { const b = [...document.querySelectorAll('#drawer .lib-nav-btn')].find((x) => /Tokens/.test(x.textContent)); if (b) b.click(); })()`);
    await t.until(() => t.rect('#drawer .lt'), 4000, 'the tokens');
    await t.sleep(300);
    const tile = await t.rect('#drawer .lt');
    await t.click(tile.cx, tile.cy, 'right');
    const menu = await t.until(() => t.menu(), 3000, 'the file\'s menu');
    t.eq(['Rename …', 'Move to …', 'Delete …'].filter((x) => !menu.includes(x)), [], 'missing from the menu');
    await t.menuPick('Move to …');
    const to = await t.until(async () => { const m = await t.menu(); return m && m.includes('New folder …') && m; }, 3000, 'where to move it');
    t.ok(to.includes('Tokens'), 'the category\'s own folder is offered', to);
    await t.key('Escape');
    await t.g(`Play.Drawer.close()`);
  });

  area.quick('VJ3: Rename from the menu: the name box, the new name on the card, Undo brings the old one back; Delete an unused file from the menu', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library');
    const src = t.pic('tokens', /Goblin/i); const ext = path.extname(src);
    const dir = path.join(library.root, 'Tokens', 'VJ3 menu');
    fs.mkdirSync(dir, { recursive: true });
    const f0 = path.join(dir, `Vjthree raider${ext}`);
    fs.copyFileSync(src, f0);
    const bin = path.join(path.resolve(process.env.TS_TEST_DIR), 'bin');
    const find = async (q) => { await t.g(`(() => { const i = document.querySelector('#drawer .lib-search'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await t.sleep(400); };
    const cards = () => t.g(`[...document.querySelectorAll('#drawer .lt')].map((x) => (x.getAttribute('aria-label') || x.textContent || '').trim())`);
    const toasts = () => t.g(`[...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent)`);
    try {
      await t.g(`Play.Drawer.close()`).catch(() => {});
      await open(t);
      await find('Vjthree');
      await t.until(async () => (await cards()).length === 1, 5000, 'the one file');
      let tile = await t.rect('#drawer .lt');
      await t.click(tile.cx, tile.cy, 'right');
      await t.until(() => t.menu(), 3000, 'its menu');
      await t.menuPick('Rename …');
      await t.until(() => t.rect('.modal-back .modal input'), 3000, 'the name box');
      t.eq(await t.g(`document.querySelector('.modal-back .modal input').value`), 'Vjthree raider', 'the box starts with the file\'s name, without its ending');
      await t.g(`(() => { const i = document.querySelector('.modal-back .modal input'); i.value = 'Vjthree chief'; i.closest('form').requestSubmit(); })()`);
      await t.until(() => fs.existsSync(path.join(dir, `Vjthree chief${ext}`)) && !fs.existsSync(f0), 4000, 'the file under its new name');
      await t.until(async () => (await cards()).some((x) => x.includes('Vjthree chief')), 4000, 'the card with the new name');
      await t.until(async () => (await toasts()).some((x) => x.includes('Renamed to Vjthree chief')), 3000, 'a word about it');
      await t.g(`[...document.querySelectorAll('#toasts .toast')].find((x) => x.textContent.includes('Renamed to')).querySelector('.toast-undo').click()`);
      await t.until(() => fs.existsSync(f0), 4000, 'Undo gives the old name back');
      await t.until(async () => (await cards()).some((x) => x.includes('Vjthree raider')), 4000, 'the card with the old name');
      // Delete: nobody uses it: away at once, with a word; YR10: its Undo brings it back with its star
      await t.g(`document.querySelector('#drawer .lt .lib-star').click()`);
      await t.until(() => t.g(`!!document.querySelector('#drawer .lt .lib-star.on')`), 3000, 'the star on it');
      const del = async () => {
        tile = await t.rect('#drawer .lt');
        await t.click(tile.cx, tile.cy, 'right');
        await t.until(() => t.menu(), 3000, 'its menu again');
        await t.menuPick('Delete …');
        await t.until(() => !fs.existsSync(f0), 4000, 'the file gone from the library');
        await t.until(async () => (await toasts()).some((x) => x.includes('Vjthree raider deleted')), 3000, 'a word about it');
        t.eq((await cards()).length, 0, 'cards left for it');
      };
      await del();
      await t.g(`[...document.querySelectorAll('#toasts .toast')].find((x) => x.textContent.includes('deleted')).querySelector('.toast-undo').click()`);
      await t.until(() => fs.existsSync(f0), 4000, 'Undo: the file is back in its folder');
      await t.until(async () => (await cards()).length === 1, 4000, 'its card again');
      t.ok(await t.g(`!!document.querySelector('#drawer .lt .lib-star.on')`), 'with its star');
      await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove())`);
      await del();
    } finally {
      await find('').catch(() => {});
      await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove()); Play.Drawer.close()`).catch(() => {});
      for (const d of [dir, bin]) fs.rmSync(d, { recursive: true, force: true }); // (the check's own copies)
    }
  });

  // ---------- UX audit of 12 Dec 2026, area YR: browsing the Library shows nothing on the table by accident ----------
  area.quick('YR1, YR2, YR3, YR4, YR5, YR7, YR9: L, L closes; a map card looks first; arrows walk the cards; a pick starts clean and dims the rest; a token is picked up', async (t) => {
    const M = () => t.store.map(t.state.editMapId);
    const toks = () => M().layers.filter((l) => l.role === 'token');
    const toasts = () => t.g(`[...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent)`);
    const cat = (re) => t.g(`(() => { const b = [...document.querySelectorAll('#drawer .lib-nav-btn')].find((x) => ${re}.test(x.textContent)); if (b) b.click(); return !!b; })()`);
    try {
      await t.calm(); await t.g(`Play.setTool('select')`);
      // a token picked on the map, for the arrows
      const k = toks().find((l) => !l.hidden);
      await t.g(`(() => { Play.ui.selected = ${JSON.stringify(k.id)}; })()`);
      // YR7
      await open(t);
      await t.key('L'); await t.sleep(300);
      t.ok(!(await t.g('Play.Drawer.isOpen')), 'L, L: the Library is closed');
      // YR9 (YR1): a click on a map card makes no map; its big look offers what to do
      const maps0 = t.store.allMapIds().length;
      await open(t);
      await cat('/^\\s*Maps/');
      await t.until(() => t.rect('#drawer .lt.lt-maps .lt-thumb'), 4000, 'a map card');
      await t.clickSel('#drawer .lt.lt-maps .lt-thumb');
      await t.until(() => t.rect('#drawer .lib-look'), 3000, 'the big look');
      t.eq(t.store.allMapIds().length, maps0, 'maps after the click');
      const acts = await t.g(`[...document.querySelectorAll('#drawer .lib-look-acts button')].map((b) => b.textContent.trim())`);
      t.ok(acts.includes('New map from this') && acts.includes('Background of this map'), 'its buttons', acts);
      await t.key('Escape'); await t.sleep(250);
      t.eq([await t.g(`!!document.querySelector('#drawer .lib-look')`), await t.g('Play.Drawer.isOpen')], [false, true], 'Esc: the look closes, the Library stays');
      // YR4: arrows walk the cards; the token behind stays; Space looks
      const at0 = JSON.stringify([k.x, k.y]);
      await t.g(`document.querySelector('#drawer .lt').focus()`);
      await t.key('Right'); await t.sleep(150); await t.key('Down'); await t.sleep(250);
      const kk = M().layers.find((l) => l.id === k.id);
      t.eq(JSON.stringify([kk.x, kk.y]), at0, 'the token did not move');
      t.ok(await t.g(`!!(document.activeElement && document.activeElement.closest('#drawer .lt')) && document.activeElement !== document.querySelector('#drawer .lt')`), 'the keyboard went on to another card');
      await t.key('Space'); await t.sleep(250);
      t.ok(await t.g(`!!document.querySelector('#drawer .lib-look')`), 'Space: the big look');
      await t.key('Escape'); await t.sleep(200);
      // YR3: an old search; YR2: a pick dims the rest and a click there does nothing big
      await t.g(`(() => { const i = document.querySelector('#drawer .lib-search'); i.value = 'goblin'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await t.g(`Play.Drawer.close(); Play.Drawer.open({ cat: 'all', purpose: 'fight' })`);
      await t.until(() => t.rect('#drawer .lt.lt-maps .lt-thumb'), 4000, 'all cards for the pick');
      t.eq(await t.g(`[Play.ui.lib.query, document.querySelector('#drawer .lib-search').value]`), ['', ''], 'the pick starts with a clean search');
      t.ok(await t.g(`document.querySelector('#drawer .lt.lt-maps').classList.contains('lt-off') && !document.querySelector('#drawer .lt.lt-sounds.lt-off')`), 'a map is dimmed, a sound is not');
      await t.clickSel('#drawer .lt.lt-maps .lt-thumb'); await t.sleep(300);
      t.eq(t.store.allMapIds().length, maps0, 'no new map from the dimmed card');
      await t.until(async () => (await toasts()).some((x) => x.includes('Pick a sound')), 2000, 'a short word');
      await t.g(`Play.Drawer.close()`);
      // YR5: a click on a token picks it up, from Select
      await open(t);
      await cat('/^\\s*Tokens/');
      await t.until(() => t.rect('#drawer .lt.lt-tokens .lt-thumb'), 4000, 'a token card');
      const path = await t.g(`document.querySelector('#drawer .lt.lt-tokens').dataset.path`);
      await t.clickSel('#drawer .lt.lt-tokens .lt-thumb');
      await t.until(() => t.g(`Play.ui.tool === 'token' && Play.ui.tok.brush && Play.ui.tok.brush.path === ${JSON.stringify(path)}`), 3000, 'the token in hand');
      t.eq([await t.g('Play.Drawer.isOpen'), toks().length], [false, toks().length], 'the Library closed, nothing placed yet');
    } finally {
      await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove()); Play.Drawer.close(); Play.setTool('select')`).catch(() => {});
    }
  });

  // ---------- Speed 4 (Open Points WD1, WD2, WD3): the library is walked once and the list is kept ----------
  area.quick('WD1: the library is walked once for many askers; a star, a new file from outside and its going show at once', async (t) => {
    const L = require('../../library'); const fsx = require('fs'); const pathx = require('path');
    L.listDirty();
    const w0 = L.listStats.walks;
    const a = L.listLibrary(); const b = L.listLibrary(); const c = L.listLibrary().filter((x) => x.cat === 'sounds');
    t.eq([L.listStats.walks - w0, JSON.stringify(a) === JSON.stringify(b), c.length > 0], [1, true, true], 'walks for three lists, and the lists the same');
    a[0].name = 'changed by the asker';
    t.ok(L.listLibrary()[0].name !== 'changed by the asker', 'a list handed out belongs to the asker: changing it changes no other');
    // a star: the library's own action, known at once
    const one = a.find((x) => !x.builtin && x.cat === 'tokens') || a.find((x) => !x.builtin);
    const was = one.fav;
    L.setFavourite(one.path, !was);
    t.eq(L.listLibrary().find((x) => x.path === one.path).fav, !was, 'a star set: the next list has it');
    L.setFavourite(one.path, was);
    // a file put there from outside (as from the Explorer): the watcher tells
    const file = pathx.join(pathx.dirname(one.path), 'zz from outside.png');
    fsx.copyFileSync(one.path, file);
    try {
      await t.until(() => L.listLibrary().some((x) => x.path === file), 5000, 'the new file in the list');
      await t.sleep(400); await L.listNow(true); // (Windows tells of one file more than once)
      const w1 = L.listStats.walks;
      L.listLibrary(); L.listLibrary();
      t.eq(L.listStats.walks - w1, 0, 'and then the list is kept again');
    } finally { fsx.rmSync(file, { force: true }); }
    await t.until(() => !L.listLibrary().some((x) => x.path === file), 5000, 'the file gone from the list');
    // (bug hunt SV6, 30 Nov 2026) a save of the campaign is no change of the library: the list stays kept
    await t.sleep(400); // (Windows tells of the folder a moment after the file: that is still the file going, not the save)
    await L.listNow(true);
    const w2 = L.listStats.walks;
    t.store.touch(t.state.editMapId); t.store.flush();
    fsx.writeFileSync(pathx.join(t.store.cur.dir, 'zz-touch.tmp'), 'x'); fsx.rmSync(pathx.join(t.store.cur.dir, 'zz-touch.tmp'), { force: true });
    await t.sleep(700);
    L.listLibrary(); L.listLibrary();
    t.eq(L.listStats.walks - w2, 0, 'walks of the library after a campaign save');
  });

  // (Glinn, 25 Dec 2026)
  area.quick('after half a minute the kept list is handed out at once and the library is walked again in the background, once; the panels hear of it only when something differs; a star set meanwhile stays', async (t) => {
    const L = require('../../library'); const fsx = require('fs'); const pathx = require('path');
    const real = Date.now; const later = (fn) => { Date.now = () => real() + 31000; try { return fn(); } finally { Date.now = real; } };
    const tell = L.listHear.onList; let told = 0; L.listHear.onList = () => { told++; if (tell) tell(); };
    await t.sleep(400); await L.listNow(true);
    const one = L.listLibrary().find((x) => !x.builtin && x.cat === 'tokens'); const file = pathx.join(pathx.dirname(one.path), 'zz walked again.png');
    try {
      told = 0; const w = L.listStats.walks;
      const [a, b] = later(() => [L.listLibrary(), L.listLibrary()]);
      t.eq([a.length > 0, a.length === b.length, L.listStats.walks - w], [true, true, 1], 'both have a list; walks begun');
      const done = later(() => L.listSettle(true)); L.setFavourite(one.path, !one.fav); await done;
      t.eq([told, L.listLibrary().find((x) => x.path === one.path).fav, L.listStats.walks - w], [0, !one.fav, 1], 'nobody told; the star set while it walked; still one walk');
      L.setFavourite(one.path, one.fav);
      fsx.copyFileSync(one.path, file); await t.sleep(400);
      const list = await t.g(`window.ts.library('list')`);
      t.eq([list.some((x) => x.path === file), told >= 1], [true, true], 'a file put there from outside: a panel that asks has it, and the others are told');
    } finally { L.setFavourite(one.path, one.fav); L.listHear.onList = tell; fsx.rmSync(file, { force: true }); L.listDirty(); }
  });

  area.quick('a map file (VTT) without a usable picture is read once, not at every look through the library; mended it shows', async (t) => {
    const L = require('../../library'); const fsx = require('fs'); const pathx = require('path');
    const pic = t.lib('maps').find((x) => x.kind === 'image' && /\.(png|jpe?g|webp)$/i.test(x.path));
    const file = pathx.join(pathx.dirname(pic.path), 'zz no picture.dd2vtt'); const real = fsx.readFileSync; let reads = 0;
    const text = (image) => JSON.stringify({ resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 4, y: 4 }, pixels_per_grid: 70 }, line_of_sight: [], image });
    try {
      fsx.writeFileSync(file, text(''));
      fsx.readFileSync = function (...a) { if (pathx.resolve(String(a[0])) === pathx.resolve(file)) reads++; return real.apply(this, a); };
      L.listDirty(); const a = L.listLibrary(); L.listDirty(); L.listLibrary();
      t.eq([a.some((x) => x.path === file), reads], [false, 1], 'listed; readings in two looks');
      fsx.writeFileSync(file, text(real(pic.path).toString('base64')));
      L.listDirty(); t.ok(L.listLibrary().some((x) => x.path === file), 'with a picture it is listed');
    } finally { fsx.readFileSync = real; fsx.rmSync(file, { force: true }); L.listDirty(); }
  });

  area.quick('"is this file there?" is kept half a minute for a file of the library, 5 s for any other; Delete and its Undo show at once', async (t) => {
    const L = require('../../library'); const fsx = require('fs'); const pathx = require('path');
    await L.listNow(); await t.sleep(400);
    const src = t.pic('tokens'); const file = pathx.join(pathx.dirname(src), 'zz there.png'); const outside = pathx.join(pathx.dirname(L.root), 'zz there outside.png');
    fsx.copyFileSync(src, file); fsx.copyFileSync(src, outside); await t.sleep(400);
    const real = Date.now; const asked = (s) => { Date.now = () => real() + s * 1000; try { const n = L.thereStats.asked; L.there(file); const a = L.thereStats.asked; L.there(outside); return [a - n, L.thereStats.asked - a]; } finally { Date.now = real; } };
    try {
      L.thereForget();
      t.eq([asked(0), asked(10), asked(45)], [[1, 1], [0, 1], [1, 1]], 'questions to the disk (in the library, outside) now, after 10 s, after 45 s');
      L.thereForget(); L.there(file);
      const gone = await t.g(`window.ts.library('trash', { path: ${JSON.stringify(file)}, sure: true })`);
      t.eq([gone.ok, L.there(file)], [true, false], 'deleted in the app: known at once');
      const back = await t.g(`window.ts.library('untrash', { id: ${JSON.stringify(gone.held)} })`);
      t.eq([back.ok, L.there(file)], [true, true], 'and back at once');
    } finally { Date.now = real; for (const p of [file, outside]) fsx.rmSync(p, { force: true }); L.listDirty(); }
  });

  area.quick('YR33: only true variants in one folder share a map card', async (t) => {
    const n = (list) => t.g(`LibraryDrawer.stackMaps(${JSON.stringify(list)}.map((x) => ({ name: x[1], rel: x[0] + '/' + x[1] + '.png', cat: 'maps', kind: 'image' }))).length`);
    t.eq(await n([['Maps/A', 'Ice Cave'], ['Maps/B', 'Fire Cave']]), 2, 'Ice Cave and Fire Cave in two folders: two cards');
    t.eq(await n([['Maps/A', 'Ice Cave'], ['Maps/A', 'Fire Cave']]), 2, 'and in one folder too');
    t.eq(await n([['Maps/A', 'Cave Day'], ['Maps/A', 'Cave Night']]), 1, 'Cave Day and Cave Night: one card');
    t.eq(await n([['Maps/A', 'Old Mill Day'], ['Maps/B', 'Old Mill Night']]), 2, 'not across folders');
  });

  area.quick('YR32: a file nine folders down in a pack is listed', async (t) => {
    const L = require('../../library'); const fsx = require('fs'); const pathx = require('path');
    const top = pathx.join(L.root, 'Packs', 'zz deep pack');
    const dir = pathx.join(top, 'a', 'b', 'c', 'd', 'e', 'f', 'g');
    const one = L.listLibrary().find((x) => !x.builtin && x.kind === 'image');
    fsx.mkdirSync(dir, { recursive: true });
    const file = pathx.join(dir, 'zz deep token.png');
    try {
      fsx.copyFileSync(one.path, file);
      L.listDirty();
      t.ok(L.listLibrary().some((x) => x.path === file), 'the deep file in the list');
    } finally { fsx.rmSync(top, { recursive: true, force: true }); L.listDirty(); } // (the check's own folder)
  });

  // Speed 3 (Open Point WC3, with Glinn's yes): small pictures of the cache that belong to no file any more are removed
  area.quick('WC3: a small picture without its file goes once it is a week old; a fresh one, one of a file that is there, one of a file named to keep and anything else in the folder stay', async (t) => {
    const L = require('../../library'); const fsx = require('fs'); const pathx = require('path');
    const dir = pathx.join(L.root, '.cache', 'thumbs'); fsx.mkdirSync(dir, { recursive: true });
    const list = L.listLibrary().filter((x) => !x.builtin && x.kind === 'image');
    const mine = list[0]; const kept = list[1];
    const mk = (name, daysOld) => { const p = pathx.join(dir, name); fsx.writeFileSync(p, 'x'); const at = new Date(Date.now() - daysOld * 864e5); fsx.utimesSync(p, at, at); return p; };
    const oldOrphan = mk('0123456789abcdef0123.webp', 30);
    const newOrphan = mk('abcdef0123456789abcd.webp', 1);
    const other = mk('notes of mine.txt', 30);
    // a small picture of a file of the library, and one of a file outside it that is named to keep (as a campaign's are)
    L.putThumb(mine.path, 'data:image/webp;base64,AAAA'); const ofMine = require('url').fileURLToPath(L.thumbUrl(mine.path));
    const outside = pathx.join(pathx.dirname(L.root), 'zz outside.png'); fsx.copyFileSync(kept.path, outside);
    try {
      L.putThumb(outside, 'data:image/webp;base64,AAAA'); const ofOutside = require('url').fileURLToPath(L.thumbUrl(outside));
      for (const p of [ofMine, ofOutside]) { const at = new Date(Date.now() - 30 * 864e5); fsx.utimesSync(p, at, at); }
      const r = await L.sweepThumbs([outside]);
      t.eq([fsx.existsSync(oldOrphan), fsx.existsSync(newOrphan), fsx.existsSync(other), fsx.existsSync(ofMine), fsx.existsSync(ofOutside)], [false, true, true, true, true], 'still there: the old one without a file (no), the fresh one, another file, the one of a library file, the one of a kept file', r);
      t.ok(r.removed >= 1, 'removed', r);
      const r2 = await L.sweepThumbs([]);
      t.eq(fsx.existsSync(ofOutside), false, 'not named to keep any more: the old small picture of the file outside goes too', r2);
    } finally { for (const p of [newOrphan, other, outside]) fsx.rmSync(p, { force: true }); }
  });

  // Speed 4 (Open Point WD5): the state is built without asking the disk each time
  area.quick('WD5: a state asks the disk about its Ready, Hotbar, screen and handout files once, not each time; a file that goes shows as missing, one that comes back as there', async (t) => {
    const L = require('../../library'); const fsx = require('fs'); const pathx = require('path');
    const c = t.store.cur; const ch = c.meta.chapters[0];
    const ready0 = ((ch.ready || {}).tokens || []).map((r) => ({ path: L.resolveRef(r) })); const hot0 = (c.meta.hotbar || []).slice();
    const toks = t.lib('tokens').filter((x) => !x.builtin).slice(0, 3);
    const mine = pathx.join(pathx.dirname(toks[0].path), 'zz wd5.png'); fsx.copyFileSync(toks[0].path, mine);
    // a file outside the library: no watcher sees it go
    const outside = pathx.join(pathx.dirname(L.root), 'zz wd5 outside.png'); fsx.copyFileSync(toks[0].path, outside);
    const real = fsx.existsSync; let n = -1;
    const pull = async () => { n = 0; const st = await t.g('window.ts.state()'); const got = n; n = -1; return { st, got }; };
    const of = (st, p) => st.campaign.chapters[0].ready.tokens.find((x) => x.path === p);
    try {
      t.handle('ready.set', { chapterId: ch.id, kind: 'tokens', items: [...toks.map((x) => ({ path: x.path })), { path: mine }, { path: outside }] });
      t.handle('hotbar.set', { slots: toks.map((x) => ({ kind: 'token', ref: { path: x.path }, label: 'T' })) });
      t.handle('screens.set', { which: 'brk', patch: { pic: { path: toks[1].path } } });
      t.handle('handout.share', { path: toks[2].path, to: 'all' });
      await t.settle();
      fsx.existsSync = function (...a) { if (n >= 0) n++; return real.apply(this, a); };
      L.thereForget();
      const a = await pull(); const b = await pull(); const d = await pull();
      t.ok(a.got >= 5, 'the first state after forgetting asks the disk', a.got);
      t.eq([b.got, d.got], [0, 0], 'the next two ask it nothing');
      t.eq([of(b.st, mine).missing, of(b.st, outside).missing, b.st.campaign.hotbar.filter((x) => x && x.missing).length, !!b.st.campaign.screens.brk.pic.missing], [false, false, 0, false], 'and say the same: all there');
      // a file of the library goes, as from the Explorer: the watcher on the library's folder tells
      fsx.rmSync(mine, { force: true });
      await t.until(async () => of((await pull()).st, mine).missing === true, 5000, 'the file gone from the library to show as missing');
      fsx.copyFileSync(toks[0].path, mine);
      await t.until(async () => of((await pull()).st, mine).missing === false, 5000, 'the file back in the library to show as there');
      // a file outside the library goes: known when a window gets the focus (thereForget), at the latest after 5 s
      fsx.rmSync(outside, { force: true });
      L.thereForget();
      t.eq(of((await pull()).st, outside).missing, true, 'a file outside the library that went: missing after the kept answers were forgotten');
    } finally {
      fsx.existsSync = real;
      for (const p of [mine, outside]) fsx.rmSync(p, { force: true });
      t.handle('ready.set', { chapterId: ch.id, kind: 'tokens', items: ready0 });
      t.handle('hotbar.set', { slots: hot0 });
      t.handle('screens.set', { which: 'brk', patch: { pic: null } });
      t.handle('handout.share', { path: toks[2].path, to: null });
      L.thereForget();
      await t.settle();
    }
  });

  // Speed 4 (Open Point WD6, the half about the walls): a Universal VTT file is unpacked once
  area.quick('WD6: a Universal VTT file is read once: the library unpacks its picture and keeps its walls; as a map\'s picture it is not read again; a changed file is', async (t) => {
    const L = require('../../library'); const W = require('../../walls-import'); const fsx = require('fs'); const pathx = require('path');
    const pic = t.lib('maps').find((x) => x.kind === 'image' && /\.(png|jpe?g|webp)$/i.test(x.path));
    const vtt = (extra) => JSON.stringify({
      format: 0.3, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 12, y: 8 }, pixels_per_grid: 70 },
      line_of_sight: [[{ x: 1, y: 1 }, { x: 6, y: 1 }, { x: 6, y: 5 }], [{ x: 8, y: 2 }, { x: 8, y: 6 }], ...extra],
      objects_line_of_sight: [[{ x: 2, y: 6 }, { x: 4, y: 6 }]],
      portals: [{ position: { x: 6, y: 3 }, bounds: [{ x: 6, y: 2.5 }, { x: 6, y: 3.5 }], closed: true }, { position: { x: 8, y: 4 }, bounds: [{ x: 8, y: 3.5 }, { x: 8, y: 4.5 }], closed: false }],
      lights: [{ position: { x: 3, y: 3 }, range: 4, intensity: 0.8, color: 'ffaa5500' }],
      environment: { baked_lighting: false }, image: fsx.readFileSync(pic.path).toString('base64'),
    });
    const file = pathx.join(pathx.dirname(pic.path), 'zz wd6.dd2vtt');
    const edit0 = t.state.editMapId; let own = null;
    const real = fsx.readFileSync; let reads = 0;
    fsx.readFileSync = function (...a) { if (pathx.resolve(String(a[0])) === pathx.resolve(file)) reads++; return real.apply(this, a); };
    try {
      fsx.writeFileSync(file, vtt([]));
      // the library sees it: one reading, for the picture and the walls
      L.listDirty();
      const it = L.listLibrary().find((x) => x.path === file);
      t.ok(it && /[\\/]\.cache[\\/]vtt[\\/]/.test(require('url').fileURLToPath(it.url)) && it.walls === true, 'in the library, shown through its unpacked picture, known to bring walls', it && it.url);
      t.eq(reads, 1, 'readings of the file when the library first sees it');
      const fresh = W.readVtt(file); reads = 0;
      const k0 = { ...L.vttStats };
      const kept = L.vttWalls(file);
      t.eq([reads, L.vttStats.kept - k0.kept, L.vttStats.read - k0.read], [0, 1, 0], 'asked for its walls: readings of the file, answers from what was kept, answers from the file');
      t.eq(JSON.parse(JSON.stringify(kept)), JSON.parse(JSON.stringify(fresh)), 'and what was kept is what the file says');
      t.ok(kept.walls.length >= 4 && kept.walls.some((w) => w[4]) && kept.lights.length === 1, 'walls, a door and a light', [kept.walls.length, kept.lights.length]);
      // as a map's picture: its walls come, and the file is not read
      own = await t.newMap('WD6 (test)', { blank: true });
      reads = 0;
      t.handle('bg.set', { mapId: own, path: file });
      await t.until(() => (t.store.map(own).walls || []).length > 0, 8000, 'the walls on the map');
      const m = t.store.map(own);
      t.eq([reads, m.walls.filter((w) => w.door).length >= 1, /[\\/]\.cache[\\/]vtt[\\/]/.test(require('url').fileURLToPath(m.bg.url))], [0, true, true], 'readings of the file; a door among the walls; the map shows the unpacked picture');
      // the file changed (another wall): read anew, once, and kept again
      await t.sleep(1100);
      fsx.writeFileSync(file, vtt([[{ x: 10, y: 1 }, { x: 10, y: 7 }]]));
      reads = 0;
      const k1 = { ...L.vttStats };
      const again = L.vttWalls(file); const twice = L.vttWalls(file);
      t.eq([reads, L.vttStats.read - k1.read, L.vttStats.kept - k1.kept, again.walls.length - kept.walls.length, twice.walls.length === again.walls.length], [1, 1, 1, 1, true], 'a changed file: readings; from the file; from what was kept; one wall more; the same both times');
    } finally {
      fsx.readFileSync = real;
      fsx.rmSync(file, { force: true });
      if (edit0) t.handle('edit.open', { id: edit0 });
      L.listDirty();
      await t.settle();
    }
  });

  // XA6 (Glinn, 26 Nov 2026): the sign "Adding to the library" shows the maid running, and smaller
  area.quick('XA6: the big sign while something takes a moment shows the running maid at 96 px without the hop; the small one in a list is as it was', async (t) => {
    const out = await t.g(`(async () => {
      let seen = null;
      await UI.withLoader('Adding to the library …', async () => { await new Promise((r) => setTimeout(r, 120)); const el = document.querySelector('.loader-back .loader-maid'); const cs = el && getComputedStyle(el); seen = el ? [el.getAttribute('src'), cs.height, cs.animationName, document.querySelector('.loader-back .loader span').textContent] : null; }, 10);
      const small = UI.loader('Loading …').querySelector('img').getAttribute('src');
      const left = !document.querySelector('.loader-back:not(.done)'); await new Promise((r) => setTimeout(r, 700)); // (YS25.4: it stays 0.4 s, taking no clicks, and fades)
      return { seen, small, gone: left && !document.querySelector('.loader-back') };
    })()`);
    t.eq(out.seen, ['maid-run.webp', '96px', 'none', 'Adding to the library'], 'the big sign: her running picture, its height, no hop, its words');
    t.eq([out.small, out.gone], ['maid.webp', true], 'the small loader keeps the standing maid; the sign is gone when the work is done');
  });

  area.deep('YR11: a token on the Hotbar: Delete names "Hotbar slot"; once gone, Missing files lists it there', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library'); const missing = require('../../missing');
    const src = t.pic('tokens', /Goblin/i);
    const f = path.join(path.dirname(src), `Yr11 hotbar${path.extname(src)}`);
    fs.copyFileSync(src, f);
    const meta = t.store.cur.meta; const hb0 = meta.hotbar;
    meta.hotbar = [null, null, { kind: 'token', label: 'Yr11', icon: null, ref: library.toRef(f) }];
    const lib = (a, arg) => t.g(`window.ts.library(${JSON.stringify(a)}, ${JSON.stringify(arg)})`);
    try {
      const ask = await lib('trash', { path: f });
      t.ok(!ask.ok && ask.ask && ask.uses.includes('Hotbar slot 3'), 'it asks and names the Hotbar slot', ask);
      const gone = await lib('trash', { path: f, sure: true });
      t.ok(gone.ok, 'said yes: gone', gone);
      const m = missing.list(t.store).find((x) => x.uses.includes('Hotbar slot 3'));
      t.ok(!!m, 'Missing files lists it under the Hotbar slot', missing.list(t.store).map((x) => x.uses));
    } finally {
      meta.hotbar = hb0;
      fs.rmSync(f, { force: true });
      library.listDirty();
    }
  });

  area.deep('YR39: a missing file pointed at a file outside the library: the file is copied in, beside where the lost one was', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os'); const library = require('../../library'); const missing = require('../../missing');
    const src = t.pic('tokens', /Goblin/i); const ext = path.extname(src);
    const lost = path.join(path.dirname(src), `Yr39 lost${ext}`);
    const out = path.join(os.tmpdir(), `Yr39 outside ${Date.now()}${ext}`);
    fs.copyFileSync(src, lost); fs.copyFileSync(src, out);
    const meta = t.store.cur.meta; const hb0 = meta.hotbar;
    const ref = library.toRef(lost); const dir = ref.rel.split('/').slice(0, -1).join('/');
    meta.hotbar = [{ kind: 'token', label: 'Yr39', icon: null, ref }];
    let made = null;
    try {
      fs.rmSync(lost, { force: true }); library.listDirty();
      const m = missing.list(t.store).find((x) => x.uses.includes('Hotbar slot 1'));
      t.ok(!!m, 'it is missing', missing.list(t.store).map((x) => x.uses));
      const r = missing.relink(t.store, m.key, out);
      t.ok(r.ok, 'relinked', r);
      made = meta.hotbar[0].ref.path;
      t.ok(!!meta.hotbar[0].ref.rel && meta.hotbar[0].ref.rel.startsWith(`${dir}/`) && fs.existsSync(made), 'the campaign points at a copy inside the library, in the lost one\'s folder', meta.hotbar[0].ref);
    } finally {
      meta.hotbar = hb0;
      fs.rmSync(out, { force: true }); fs.rmSync(lost, { force: true });
      if (made && made !== out) fs.rmSync(made, { force: true });
      library.listDirty();
    }
  });

  area.deep('YR12: a search puts the file whose name starts with the word first, in the Best row', async (t) => {
    await open(t);
    await t.g(`(() => { const q = document.querySelector('#drawer .lib-search'); q.focus(); q.value = 'goblin'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await t.until(() => t.g(`!!document.querySelector('#drawer .lib-best')`), 4000, 'the Best row');
    const first = await t.g(`(() => { const el = document.querySelector('#drawer .lib-content .lt'); return el ? el.textContent.trim() : null; })()`);
    t.ok(/^goblin/i.test(first || ''), 'the first card starts with Goblin', first);
    await t.g(`(() => { const q = document.querySelector('#drawer .lib-search'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await t.g(`Play.Drawer.close()`);
  });

  area.deep('YR13, YR15: a folder added from the PC goes whole into Packs, the Packs shelf shows it with kind headings', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os'); const library = require('../../library');
    const src = t.pic('tokens', /Goblin/i);
    const dir = path.join(os.tmpdir(), `ts-yr13-${Date.now()}`, 'Yr13 Forest Pack');
    fs.mkdirSync(path.join(dir, 'Tokens'), { recursive: true });
    for (const n of ['Wolf', 'Bear']) fs.copyFileSync(src, path.join(dir, 'Tokens', `${n}${path.extname(src)}`));
    const lib = (a, arg) => t.g(`window.ts.library(${JSON.stringify(a)}, ${JSON.stringify(arg)})`);
    let made = null;
    try {
      const r = await lib('import', { files: [dir], cat: 'maps' });
      made = r && r.packs && r.packs[0] && path.join(library.root, 'Packs', r.packs[0].name);
      t.ok(r.ok && r.packs.length === 1 && r.packs[0].counts.tokens === 2, 'one pack, two tokens', r);
      t.ok(made && fs.existsSync(path.join(made, 'Tokens', `Wolf${path.extname(src)}`)), 'kept as it came, in Packs', made);
      await open(t);
      await t.g(`(() => { const b = [...document.querySelectorAll('#drawer .lib-nav-btn')].find((x) => /Packs/.test(x.textContent)); if (b) b.click(); })()`);
      const heads = await t.until(async () => { const x = await t.g(`[...document.querySelectorAll('#drawer .lib-pack-head')].map((e) => e.textContent)`); return x && x.length && x; }, 4000, 'the pack headings');
      t.ok(heads.some((x) => /Yr13 Forest Pack/.test(x)), 'the pack has its heading', heads);
      const kinds = await t.g(`[...document.querySelectorAll('#drawer .lib-pack-kind')].map((e) => e.textContent)`);
      t.ok(kinds.some((x) => /Tokens/.test(x)), 'its tokens under a kind heading', kinds);
      await t.g(`Play.Drawer.close()`);
    } finally {
      if (made) fs.rmSync(made, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); // (Windows can hold a folder for a moment after its files are gone)
      fs.rmSync(path.dirname(dir), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      library.listDirty();
    }
  });

  area.deep('YR47, YR49: the Library head has a "?" and its Help names Ctrl-click and the tick; the overview starts with Recent and Starred, each row one line; Shift L toggles full screen', async (t) => {
    await open(t);
    t.ok(await t.g(`!!document.querySelector('#drawer .drawer-head .help-q')`), 'a ? in the Library head');
    const tips = await t.g(`(Play.helpSections().find((x) => x.title === 'Library') || { tips: [] }).tips.join(' ')`);
    t.ok(/Ctrl-click/.test(tips) && /tick/.test(tips), 'its Help names Ctrl-click and the tick', tips);
    await t.sleep(300);
    const rows = await t.g(`[...document.querySelectorAll('#drawer .lib-content > .lib-group')].map((e) => e.firstChild && e.childNodes[1] ? e.childNodes[1].textContent : e.textContent)`);
    const order = ['Recent', 'Starred', 'This campaign', 'Fits this map'].filter((x) => rows.includes(x));
    t.eq(rows.filter((x) => order.includes(x)), order, 'the shelves in their order', rows);
    t.ok(rows.findIndex((x) => order.includes(x)) <= 0, 'the shelves before the kinds', rows);
    const wrap = await t.g(`[...document.querySelectorAll('#drawer .lib-tiles.compact .lib-grid:not(.g-sounds)')].every((g) => { const k = [...g.children]; return k.every((c) => c.offsetTop === k[0].offsetTop); })`);
    t.ok(wrap, 'each overview row is one line of tiles');
    await t.g(`Play.Drawer.setFull(true)`);
    await t.until(() => t.g(`!!document.querySelector('#drawer.on.full')`), 2000, 'full screen');
    await t.g(`Play.Drawer.setFull(false)`);
    await t.until(() => t.g(`!!document.querySelector('#drawer.on:not(.full)')`), 2000, 'back to the side');
    await t.g(`Play.Drawer.close()`);
  });
  area.deep('YR16: a map card over the map list says "New map here"; a token over it lights nothing', async (t) => {
    await open(t);
    const drag = (cat) => t.g(`(() => {
      const nav = [...document.querySelectorAll('#drawer .lib-nav-btn')].find((x) => x.textContent.includes(${JSON.stringify(cat)}));
      if (nav) nav.click();
      return new Promise((res) => setTimeout(() => {
        const tile = document.querySelector('#drawer .lt'); const target = document.querySelector('.map-tile');
        if (!tile || !target) return res('no card or no map tile');
        const dt = new DataTransfer();
        tile.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const r = target.getBoundingClientRect();
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4, dataTransfer: dt }));
        const out = { marks: target.classList.contains('drop-before') || target.classList.contains('drop-after'), say: (document.querySelector('.drag-pic-say') || {}).textContent || '' };
        target.dispatchEvent(new DragEvent('dragleave', { bubbles: true, dataTransfer: dt }));
        tile.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
        UI.DragPic.end();
        res(out);
      }, 400));
    })()`);
    const map = await drag('Maps');
    t.eq(map, { marks: true, say: 'New map here' }, 'a map card: the insert mark and its word');
    const tok = await drag('Tokens');
    t.eq(tok, { marks: false, say: '' }, 'a token: no mark, no word');
    await t.g(`Play.Drawer.close()`);
  });
  area.deep('YR18: a token starred in the Library shows in the open Tokens panel\'s Starred within a second', async (t) => {
    const tk = t.lib('tokens').find((x) => !x.fav);
    t.ok(tk, 'a token without a star');
    await t.g(`(() => { Play.ui.tok.group = 'starred'; Play.closePop(); Play.setTool('token'); Play.openPop('token'); })()`);
    await t.until(() => t.popTitle(), 3000, 'the Tokens panel');
    await t.sleep(400);
    await t.g(`(() => { const b = document.querySelector('#pop .tok-groups .tile[data-v="starred"]'); if (b) b.click(); })()`);
    t.eq(await t.g(`Play.ui.tok.group`), 'starred', 'on Starred');
    const has = () => t.g(`[...document.querySelectorAll('#pop .tok-row .tok-pick')].some((b) => (b.getAttribute('aria-label') || b.dataset.tip || b.textContent || '').includes(${JSON.stringify(tk.name)}))`);
    try {
      await t.g(`window.ts.library('fav', { path: ${JSON.stringify(tk.path)}, on: true })`);
      await t.until(has, 1200, 'the star shows in Starred at once (not after the panel\'s few seconds)');
    } finally {
      await t.g(`window.ts.library('fav', { path: ${JSON.stringify(tk.path)}, on: false })`);
      await t.g(`Play.closePop()`);
    }
  });
  area.deep('a large picture dropped on a map that has one offers New map first: the token goes, the picture is a map of its own in the same chapter', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library');
    const src = t.pic('maps'); const ext = path.extname(src); const f = path.join(library.root, 'Tokens', `Second map${ext}`);
    fs.copyFileSync(src, f);
    const mapId = t.state.editMapId; const n0 = t.store.map(mapId).layers.length; const had = t.store.allMapIds(); let id = null;
    try {
      await t.g(`Play._dropAs(${JSON.stringify(f)}, 'image', 'token', 'Second map${ext}', true, true)`);
      const said = `[...document.querySelectorAll('.toast')].find((x) => x.textContent.includes('Second map${ext} placed as'))`;
      await t.until(() => t.g(`!!${said}`), 3000, 'the word names the guess');
      t.eq(await t.g(`[...${said}.querySelectorAll('.toast-undo')].map((b) => b.textContent)`), ['New map', 'Asset', 'Overlay', 'Map picture'], 'New map stands first');
      t.ok(await t.g(`(() => { const r = ${said}.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`), 'the word fits the window');
      await t.g(`${said}.querySelector('.toast-undo').click()`);
      id = await t.until(() => t.store.allMapIds().find((x) => !had.includes(x)) || null, 5000, 'a new map');
      t.eq(t.store.map(mapId).layers.length, n0, 'the token is gone');
      t.eq(t.store.chapterOf(id).id, t.store.chapterOf(mapId).id, 'in the same chapter');
      t.ok(!fs.existsSync(f) && /Second map/.test(String((t.store.map(id).bg || {}).path)), 'its copy moved to Maps', (t.store.map(id).bg || {}).path);
    } finally {
      const p = id && t.store.map(id) && (t.store.map(id).bg || {}).path; if (id) await t.cmd('map.remove', { id });
      for (const x of [f, p]) if (x && /Second map/.test(x)) { try { fs.rmSync(x, { force: true }); } catch { /* still shown */ } }
      if (t.state.editMapId !== mapId) await t.cmd('edit.open', { id: mapId });
    }
  });

  area.deep('YR20: a picture dropped on the map says what it became; a chip turns the token into an asset and moves the copy to Assets', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library');
    const src = t.pic('tokens', /Goblin/i); const ext = path.extname(src);
    const f = path.join(library.root, 'Tokens', `Yr20 monster${ext}`);
    fs.copyFileSync(src, f);
    const mapId = t.state.editMapId;
    const n0 = t.store.map(mapId).layers.length;
    let moved = null;
    try {
      await t.g(`Play._dropAs(${JSON.stringify(f)}, 'image', 'token', 'Yr20 monster${ext}', true)`);
      await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes('Yr20 monster${ext} placed as a token'))`), 3000, 'the word names the guess');
      const chips = await t.g(`[...document.querySelectorAll('.toast')].find((x) => x.textContent.includes('Yr20 monster')).querySelectorAll('.toast-undo').length`);
      t.eq(chips, 3, 'three chips: Asset, Overlay, Map picture');
      await t.g(`[...[...document.querySelectorAll('.toast')].find((x) => x.textContent.includes('Yr20 monster')).querySelectorAll('.toast-undo')].find((b) => b.textContent === 'Asset').click()`);
      await t.until(() => t.store.map(mapId).layers.some((l) => l.role === 'asset' && /Yr20 monster/.test(l.path || '')), 4000, 'it is an asset now');
      const ls = t.store.map(mapId).layers.filter((l) => /Yr20 monster/.test(l.path || ''));
      t.eq(ls.map((l) => l.role), ['asset'], 'and the token is gone');
      moved = ls[0].path;
      t.ok(/[\\/]Assets[\\/]/.test(moved) && fs.existsSync(moved) && !fs.existsSync(f), 'its copy moved into Assets', moved);
      t.eq(t.store.map(mapId).layers.length, n0 + 1, 'one thing more on the map');
    } finally {
      for (const l of t.store.map(mapId).layers.filter((x) => /Yr20 monster/.test(x.path || ''))) await t.cmd('layer.remove', { mapId, id: l.id });
      for (const p of [f, moved]) if (p) fs.rmSync(p, { force: true });
    }
  });

  // (Glinn 25 Dec 2026) the stars, rings and tile sizes lay in .cache, which the README calls safe to delete
  area.quick('stars and rings lie in the library folder, not in .cache: an old library.json is copied over once and stays; deleting .cache loses none; the README says so', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os'); const library = require('../../library');
    const keep = library.root; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-meta-')); const root = path.join(tmp, 'library');
    const src = t.pic('tokens', /Goblin/i); const rel = `Tokens/Star${path.extname(src)}`;
    try {
      fs.mkdirSync(path.join(root, 'Tokens'), { recursive: true }); fs.mkdirSync(path.join(root, '.cache'));
      fs.copyFileSync(src, path.join(root, ...rel.split('/')));
      const old = path.join(root, '.cache', 'library.json');
      fs.writeFileSync(old, JSON.stringify({ favs: [rel], recent: [], tiles: {}, rings: { [rel]: { cx: 0.5, cy: 0.5, r: 0.4 } } }));
      fs.writeFileSync(path.join(root, 'README.txt'), 'my own line\r\n  Tiles             floors\r\n  .cache            thumbnails and baked animations, safe to delete\r\n');
      library.ensureLibrary(root);
      const star = () => { const it = library.listLibrary().find((x) => x.rel === rel); return it && [it.fav, !!it.ring]; };
      t.eq(star(), [true, true], 'the old star and ring are known');
      t.eq([fs.existsSync(old), fs.existsSync(path.join(root, '.library.json'))], [true, true], 'copied; the old file stays');
      fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
      library.ensureLibrary(root);
      t.eq(star(), [true, true], '.cache deleted: both are still there');
      t.eq(library.listLibrary().filter((x) => /library\.json/.test(x.path)).length, 0, 'the file itself is not listed');
      const readme = fs.readFileSync(path.join(root, 'README.txt'), 'utf8');
      t.ok(readme.includes('.library.json') && !readme.includes('safe to delete') && readme.startsWith('my own line'), 'the README is right, and the rest of it as it was', readme);
    } finally {
      library.ensureLibrary(keep); library.listLibrary(); // (its watcher goes to the library's own folder: the made-up one is free to go)
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
    t.eq(library.root, keep, 'the test library is back');
  });

  area.deep('Move to … with many folders lists them all, with a field: typing narrows, Enter takes the first, Esc closes', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library');
    const src = t.pic('tokens', /Goblin/i); const ext = path.extname(src);
    const dirs = Array.from({ length: 90 }, (_, i) => path.join(library.root, 'Tokens', `Mv test ${String(i + 1).padStart(2, '0')}`));
    const f0 = path.join(library.root, 'Tokens', `Mvone raider${ext}`);
    const shown = () => t.g(`[...document.querySelectorAll('#menu.on .menu-item.next, #menu.on .menu-item:not([hidden])')].map((x) => x.querySelector('.grow').textContent).filter((x) => /Mv test/.test(x))`);
    const openMove = async () => {
      const tile = await t.rect('#drawer .lt');
      await t.click(tile.cx, tile.cy, 'right');
      await t.until(() => t.menu(), 3000, 'the file\'s menu');
      await t.menuPick('Move to …');
      await t.until(() => t.g(`!!document.querySelector('#menu.on .menu-find') && document.activeElement === document.querySelector('#menu.on .menu-find')`), 3000, 'the field, ready to type in');
    };
    try {
      for (const d of dirs) { fs.mkdirSync(d, { recursive: true }); fs.copyFileSync(src, path.join(d, `Mv other${ext}`)); }
      fs.copyFileSync(src, f0); library.listDirty();
      await t.g(`Play.Drawer.close()`).catch(() => {});
      await open(t);
      await t.g(`(() => { const i = document.querySelector('#drawer .lib-search'); i.value = 'Mvone'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await t.until(async () => (await t.count('#drawer .lt')) === 1, 5000, 'the one file');
      await openMove();
      t.eq((await shown()).length, 90, 'every folder is there');
      await t.type('test 87');
      t.eq(await shown(), ['Mv test 87'], 'typing leaves the one that fits');
      await t.key('Escape');
      t.ok(!(await t.menu()) && fs.existsSync(f0) && (await t.g(`!!document.querySelector('#drawer.on')`)), 'Esc closes the menu alone, the file stays');
      await t.sleep(200);
      await openMove();
      await t.type('87');
      await t.key('Enter');
      await t.until(() => fs.existsSync(path.join(dirs[86], path.basename(f0))) && !fs.existsSync(f0), 4000, 'Enter: moved into that folder');
    } finally {
      await t.g(`Play.ui.lib.query = ''; document.querySelectorAll('#toasts .toast').forEach((x) => x.remove()); Play.Drawer.close()`).catch(() => {});
      for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
      fs.rmSync(f0, { force: true }); library.listDirty();
    }
  });

  area.quick('a zipped pack: what Windows refuses is named, one with a password says so and leaves nothing behind; Rename does not double the ending', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os'); const library = require('../../library'); const { zip } = require('../../zip');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-pack-')); const data = fs.readFileSync(t.pic('tokens', /Goblin/i)); const ext = path.extname(t.pic('tokens', /Goblin/i));
    const lib = (a, arg) => t.g(`window.ts.library(${JSON.stringify(a)}, ${JSON.stringify(arg)})`);
    const packs = path.join(library.root, 'Packs'); const base = `Zippack ${Date.now()}`; const made = path.join(packs, base); const locked = path.join(packs, `${base} locked`);
    try {
      const buf = zip([{ name: `Tokens/Wolf${ext}`, data }, { name: `Tokens/../Bear${ext}`, data }, { name: `Tokens/${'x'.repeat(253)}${ext}`, data }]);
      fs.writeFileSync(path.join(tmp, `${base}.zip`), buf);
      const r = await lib('import', { files: [path.join(tmp, `${base}.zip`)] });
      t.ok(r.ok && r.packs.length === 1 && fs.existsSync(path.join(made, `Wolf${ext}`)), 'the pack is in', r);
      t.ok(/^2 files of Zippack \d+ left out, Windows refuses their names: Bear/.test(r.lost || ''), 'and two files are named as left out', r.lost);
      const at = buf.indexOf(Buffer.from([0x50, 0x4b, 1, 2])); buf.writeUInt16LE(buf.readUInt16LE(at + 8) | 1, at + 8); // (as a zip with a password marks its files)
      fs.writeFileSync(path.join(tmp, `${base} locked.zip`), buf);
      const no = await lib('import', { files: [path.join(tmp, `${base} locked.zip`)] });
      t.eq([no.ok, no.error, fs.existsSync(locked)], [false, 'This zip has a password: unpack it first and add the folder.', false], 'a password is called a password; no empty pack stays');
      const one = await lib('rename', { path: path.join(made, `Wolf${ext}`), name: `Grey wolf${ext.toUpperCase()}` });
      t.eq(path.basename(one.path || ''), `Grey wolf${ext}`, 'the ending typed along is not doubled');
      const two = await lib('rename', { path: one.path, name: `Grey wolf${ext}`, exact: true });
      t.eq(path.basename(two.path || ''), `Grey wolf${ext}${ext}`, 'an Undo gives back the very name');
    } finally {
      for (const d of [tmp, made, locked]) fs.rmSync(d, { recursive: true, force: true });
      library.listDirty();
    }
  }, { allow: /password/ });

  area.quick('Missing files and "used in" know a place\'s handout, a trigger\'s files, the sounds of cues and snapshots, spreads, jack-in points and a drawing\'s own tiles; one fix puts all right', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library'); const missing = require('../../missing');
    const src = t.pic('handouts'); const ext = path.extname(src);
    const gone = path.join(library.root, 'Handouts', `Msn gone${ext}`); const now = path.join(library.root, 'Handouts', `Msn now${ext}`); const key = `Handouts/Msn gone${ext}`;
    fs.copyFileSync(src, now); library.listDirty();
    const m = { id: 'mx', name: 'Hall', layers: [], fx: [], marks: [{ kind: 'place', title: 'Mill', ho: library.toRef(gone) }, { kind: 'jack', title: 'Port', floors: [{ k: 'file', hand: gone }] }],
      triggers: [{ name: 'Trap', steps: [{ kind: 'handout', path: gone }, { kind: 'talk', cast: [{ path: gone }] }, { kind: 'sound', path: gone }] }],
      snaps: [{ name: 'Late', data: {}, trans: { sound: gone } }], os: { items: [{ id: 'o1', tile: { rel: key }, mat: `own:${key}` }], doors: [] } };
    const meta = { chapters: [], cues: [{ name: 'Storm', data: { play: gone } }], handoutSpreads: [{ name: 'Inn', items: [{ key }] }], screens: { title: { pic: library.toRef(gone) } } };
    const store = { cur: { meta, maps: new Map([['mx', m]]) }, allMapIds: () => ['mx'], touch() {} };
    try {
      const hit = missing.list(store).find((x) => x.key === key);
      t.eq((hit ? hit.uses : []).slice().sort(), ['Cue Storm: sound', 'Hall: Mill (handout)', 'Hall: Port (handout)', 'Hall: a floor of the drawing', 'Hall: a wall\'s tile', 'Hall: snapshot Late (sound)', 'Hall: trigger Trap (handout)', 'Hall: trigger Trap (portrait)', 'Hall: trigger Trap (sound)', 'Spread Inn', 'Title screen'].sort(), 'every place is listed');
      const it0 = m.os.items[0];
      t.ok(missing.relink(store, key, now).ok && !missing.list(store).some((x) => x.key === key), 'pointed at another file: none is left');
      t.eq([m.triggers[0].steps[0].path, meta.cues[0].data.play, meta.handoutSpreads[0].items[0].key, m.os.items[0].tile.rel], [now, now, `Handouts/Msn now${ext}`, `Handouts/Msn now${ext}`], 'each names the new one');
      t.ok(m.os.items[0] !== it0 && it0.tile.rel === key, 'a drawn thing is a new one (an undo step shares the old)');
    } finally { fs.rmSync(now, { force: true }); library.listDirty(); }
  });
};
