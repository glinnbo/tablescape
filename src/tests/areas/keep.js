// What is kept: saving, opening again, backups, deleting and bringing back
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = (area) => {
  area.title('Saving and campaigns');
  area.before(async (K) => { await K.openDemo(); });

  const r2 = (v) => Math.round(v * 100) / 100;
  const sig = (t) => t.store.allMapIds().map((id) => { const m = t.store.map(id); return [id, m.name, m.fog.ops.length, m.layers.length, m.fx.length, m.spells.length, m.walls.length, m.grid.type, r2(m.grid.size), r2(m.view.zoom), m.marks.length, m.draw.length]; });

  area.quick('changes are saved: after closing and opening the campaign everything is as it was', async (t) => {
    const m = t.E(); const s = m.grid.size;
    t.handle('layer.add', { mapId: m.id, path: t.pic('tokens'), role: 'token', x: 5.5 * s, y: 5.5 * s, size: 1 });
    t.handle('fog.op', { mapId: m.id, mode: 'reveal', shape: 'circle', x: 6 * s, y: 6 * s, r: 2 * s });
    t.handle('wall.add', { mapId: m.id, segs: [[2 * s, 2 * s, 4 * s, 2 * s]] });
    t.handle('hotbar.set', { slots: [{ kind: 'tool', ref: 'fog', label: 'Fog', icon: 'cloud-fog' }] });
    const before = sig(t);
    const id = t.store.cur.meta.id;
    t.store.flush();
    t.handle('campaign.home');
    await t.until(() => t.g(`document.body.dataset.screen === 'home'`), 5000, 'the home screen');
    t.handle('campaign.open', { id });
    t.handle('campaign.play');
    await t.until(() => t.g(`document.body.dataset.screen === 'play' && !!Play.state().map`), 8000, 'the campaign to open again');
    t.eq(sig(t), before, 'the maps after opening again');
    t.eq((t.store.cur.meta.hotbar || []).map((x) => x && x.ref), ['fog'], 'the hotbar after opening again');
  });

  area.quick('the campaign\'s files are where the app says: one file per map', async (t) => {
    t.store.flush();
    const dir = path.join(t.store.cur.dir, 'maps');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
    for (const id of t.store.allMapIds()) t.has(files, `${id}.json`, 'the map files');
    for (const f of files) JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  });

  // (Glinn, 25 Dec 2026) in a campaign of its own, beside the open one
  area.quick('pictures of drawn maps and snapshots that nothing uses go after 30 days; those a map, an undo step or a backup names stay, and with a damaged map none goes; map files have no line breaks; an export takes only the named pictures', async (t) => {
    const C = require('../../clear-out'); const { CampaignStore } = require('../../campaigns'); const backups = require('../../backups'); const root = t.library.root; const DAY = 864e5;
    const s = new CampaignStore(); const id = s.create('Clearing (test)'); s.open(id); const dir = s.cur.dir; const now = Date.now();
    const mk = (sub, name) => { const f = path.join(dir, sub, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); const at = new Date(now - 60 * DAY); fs.utimesSync(f, at, at); return f; };
    const add = (name) => s.map(s.structure('map.add', { chapterId: s.cur.meta.chapters[0].id, name, oldschool: true }).id);
    const run = (days) => C.campaign(s, { root, againMs: 0, waitMs: 20, now: now + days * DAY });
    try {
      const m = add('Drawn'); const old = add('Only in a backup');
      const used = mk('drawn', `${m.id}-a1.webp`); const undo = mk('drawn', 'mgone1-b1.webp'); const kept = mk('drawn', `${old.id}-c1.webp`); const dead = [mk('drawn', 'mgone1-d1.webp'), mk('drawn', 'mgone1-d1-live.png'), mk('drawn', 'mgone1-se1.jpg'), mk('snaps', 'qgone1-f1.jpg')];
      const pic = mk('snaps', 'q1-g1.jpg'); m.snaps = [{ id: 'q1', name: 'One', t: now, thumb: 'q1-g1.jpg', data: { bg: null, layers: [], fx: [] } }];
      m.bg = { ...t.library.media(used), kind: 'image' }; s.touch(m.id); s.flush();
      t.ok(!/\n/.test(fs.readFileSync(path.join(dir, 'maps', `${m.id}.json`), 'utf8')), 'a map file is one line');
      t.eq(require('../../transfer').plan(dir, { kind: 'full' }).extra.map((x) => x.rel).filter((x) => x.startsWith('snaps')), ['snaps/q1-g1.jpg'], 'the snapshot pictures in an export');
      // (review 25 Dec 2026) no other campaign may name a picture of this one: it would be cleared away under it
      s.cur.meta.coverPick = { ...t.library.toRef(used), kind: 'image', name: 'Drawn' }; s.touch(); s.flush();
      t.eq(require('../../transfer').plan(dir, { kind: 'full' }).lib.map((x) => x.rel).filter((x) => /^Campaigns\//i.test(x)), [], 'an export holds nothing of the campaign\'s own folder as a library file');
      const P = require('../../transfer').plan(dir, { kind: 'full' }); const rel = JSON.parse(P.json[0].data).coverPick.rel;
      t.ok(rel && !/^(library\/)?Campaigns\//i.test(rel), 'a drawn map as the cover: an export takes a copy along', rel);
      const im = t.library.importFiles([used], { folder: 'Effects/Screens' })[0]; t.eq([im.copied, /^Effects\//.test(im.rel)], [true, true], 'picked for a screen: a copy too'); fs.rmSync(im.path, { force: true });
      backups.snapshot(dir); s.structure('map.remove', { id: old.id }); s.flush(); s.open(id);
      s.history(m.id).undo.push({ bg: { path: undo } });
      const there = (l) => l.map((f) => fs.existsSync(f));
      await run(0); await run(29); t.eq(there(dead), [true, true, true, true], 'the unused ones after 29 days');
      fs.writeFileSync(path.join(dir, 'maps', 'mbad1.json'), '{ "half');
      const r0 = await run(31); t.ok(r0.why && there(dead).every(Boolean), 'a damaged map file: nothing goes', r0);
      fs.rmSync(path.join(dir, 'maps', 'mbad1.json'));
      const r = await run(31);
      t.eq([there(dead), there([used, undo, kept, pic]), r.drawn, r.snaps], [[false, false, false, false], [true, true, true, true], 3, 1], 'after 31 days: the unused ones; the map\'s own, an undo step\'s, a backup\'s, a snapshot\'s; how many went', r);
    } finally { s.close({ force: true }); C.forget(root, id); fs.rmSync(dir, { recursive: true, force: true }); } // (the check's own folder)
  });

  area.quick('a map can be added, renamed, duplicated and removed; Undo brings a removed map back', async (t) => {
    const n0 = t.store.allMapIds().length;
    const ch = t.store.cur.meta.chapters[0];
    const a = t.handle('map.add', { chapterId: ch.id, name: 'Cellar' });
    t.eq(t.store.allMapIds().length, n0 + 1, 'maps after adding one');
    t.handle('map.rename', { id: a.id, name: 'Wine cellar' });
    t.eq(t.store.map(a.id).name, 'Wine cellar', 'the name after renaming');
    const d = t.handle('map.duplicate', { id: a.id });
    t.eq(t.store.allMapIds().length, n0 + 2, 'maps after duplicating');
    const gone = t.handle('map.remove', { id: d.id });
    t.eq(t.store.allMapIds().length, n0 + 1, 'maps after removing the copy');
    t.ok(gone.undo, 'removing a map offers Undo', gone);
    t.handle(gone.undo.type, gone.undo.payload);
    t.eq(t.store.allMapIds().length, n0 + 2, 'maps after bringing it back');
    t.handle('map.remove', { id: d.id }); t.handle('map.remove', { id: a.id });
  });

  area.quick('YC4: Undo of deleting the map on the table sends it back to the table', async (t) => {
    const ch = t.store.cur.meta.chapters[0];
    const before = t.state.liveMapId;
    const a = t.handle('map.add', { chapterId: ch.id, name: 'Live cellar' });
    try {
      t.handle('table.send', { id: a.id });
      t.eq(t.state.liveMapId, a.id, 'on the table');
      const gone = t.handle('map.remove', { id: a.id });
      t.eq(t.state.liveMapId, null, 'deleted: the table is empty');
      t.eq(gone.undo && gone.undo.payload.wasLive, a.id, 'its Undo remembers it was on the table', gone);
      t.handle(gone.undo.type, gone.undo.payload);
      t.eq(t.state.liveMapId, a.id, 'Undo: on the table again');
    } finally {
      if (before) t.handle('table.send', { id: before });
      t.handle('map.remove', { id: a.id });
    }
  });

  // bug hunt SV8 and MA10 (30 Nov 2026)
  area.quick('a campaign whose name starts with dots is listed; a new campaign does not take the open one\'s conversation along', async (t) => {
    const home = t.store.cur.meta.id;
    const made = [];
    try {
      const id = t.store.create('...and then there were none (test)');
      made.push(id);
      t.ok(!!t.store.findDir(id), 'its folder is found', id);
      t.ok(t.store.list().some((c) => c.id === id && /^and then there were none/.test(path.basename(c.folder))), 'and listed, its folder named without the dots', t.store.list().map((c) => path.basename(c.folder)));
      // MA10
      t.handle('talk.toggle', { path: t.lib('portraits')[0].path });
      t.ok(!!t.state.talk, 'a conversation in the open campaign');
      const r = await t.cmd('campaign.create', { name: 'Fresh start (test)' });
      t.ok(r && r.ok !== false && t.store.cur && t.store.cur.meta.id !== home, 'the new campaign is open', r);
      made.push(t.store.cur.meta.id);
      t.ok(!t.state.talk && !(t.state.handouts || []).length && !t.state.timer, 'nothing of the other campaign came along', { talk: t.state.talk, handouts: t.state.handouts, timer: t.state.timer });
      t.eq(t.store.allMapIds().length, 1, 'it has its first map, and only that');
    } finally {
      await t.openDemo();
      for (const id of made) { const dir = id !== t.store.cur.meta.id && t.store.findDir(id); if (dir) fs.rmSync(dir, { recursive: true, force: true }); }
      await t.g('Home.refresh()').catch(() => {});
    }
  });

  // bug hunt SV4 and SV5 (30 Nov 2026)
  area.quick('shared as an adventure the campaign leaves its turn order at home; a campaign folder copied by hand is a campaign of its own', async (t) => {
    const Transfer = require('../../transfer');
    const live = t.store.map(t.state.liveMapId) || t.store.map(t.state.editMapId);
    t.handle('init.start', { mapId: live.id, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }] });
    try {
      t.store.flush();
      const meta = JSON.parse(fs.readFileSync(path.join(t.store.cur.dir, 'campaign.json'), 'utf8'));
      t.ok(meta.init && meta.init.entries && meta.init.entries.length === 2, 'the fight is kept in the campaign file', Object.keys(meta));
      const read = (P) => JSON.parse(P.json.find((j) => j.name === 'campaign/campaign.json').data);
      t.eq('init' in read(Transfer.plan(t.store.cur.dir, { kind: 'adventure' })), false, 'as an adventure: the turn order goes along');
      t.ok(read(Transfer.plan(t.store.cur.dir, { kind: 'adventure' })).chapters.length >= 1, 'the adventure has its chapters');
      t.eq('init' in read(Transfer.plan(t.store.cur.dir, { kind: 'full' })), true, 'the whole campaign keeps it');
    } finally { t.handle('init.end', {}); }
    // a folder copied in the Explorer
    const id = t.store.create('Twin (test)');
    const dir = t.store.findDir(id); const copy = `${dir} - Copy`;
    fs.cpSync(dir, copy, { recursive: true });
    try {
      const twins = t.store.list().filter((c) => c.name === 'Twin (test)');
      t.eq(twins.length, 2, 'both folders are listed');
      t.ok(twins[0].id !== twins[1].id, 'each with an id of its own', twins.map((c) => c.id));
      t.eq(twins.map((c) => t.store.findDir(c.id)).sort(), [dir, copy].sort(), 'and each id finds its own folder');
      t.eq(t.store.findDir(id), dir, 'the first folder keeps its id');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(copy, { recursive: true, force: true }); await t.g('Home.refresh()').catch(() => {}); }
  });

  area.quick('Move chapter up and down keep the chapter menu open: a chapter moves on with each click (audit YA8)', async (t) => {
    await t.openDemo();
    const order = () => t.store.cur.meta.chapters.map((c) => c.id);
    const before = order();
    const mine = await t.g(`(() => { const b = document.querySelector('.chapter-btn .chapter-name'); return b && b.textContent.trim(); })()`);
    const ch = t.store.cur.meta.chapters.find((c) => c.name === mine) || t.store.cur.meta.chapters.find((c) => c.maps.includes(t.state.editMapId)) || t.store.cur.meta.chapters[0];
    const r1 = t.handle('chapter.add', { name: 'Zz one (test)', after: ch.id });
    const r2 = t.handle('chapter.add', { name: 'Zz two (test)', after: r1.id });
    try {
      await t.settle();
      await t.clickSel('.chapter-btn');
      await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the chapter menu');
      await t.clickText('#menu.on .menu-item', ch.name); // (that chapter is the one the menu works on)
      await t.sleep(300);
      await t.clickSel('.chapter-btn');
      await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the chapter menu');
      const i0 = order().indexOf(ch.id);
      await t.clickText('#menu.on .menu-item', 'Move chapter down');
      await t.until(() => order().indexOf(ch.id) === i0 + 1, 2000, 'one place down');
      await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the menu is open again');
      t.ok(await t.g(`document.activeElement && document.activeElement.textContent.trim() === 'Move chapter down'`), 'the line keeps the focus');
      await t.clickText('#menu.on .menu-item', 'Move chapter down');
      await t.until(() => order().indexOf(ch.id) === i0 + 2, 2000, 'and another place, without opening the menu again');
      await t.key('Escape');
    } finally {
      t.handle('chapter.remove', { id: r1.id }); t.handle('chapter.remove', { id: r2.id });
      while (order().indexOf(ch.id) > before.indexOf(ch.id)) t.handle('chapter.move', { id: ch.id, dir: -1 });
      await t.settle();
    }
  });

  area.quick('a map dropped on the chapter button moves to the chapter picked there, as its last map; its menu keeps one Move to line per chapter (audit YA9)', async (t) => {
    await t.openDemo();
    await t.until(() => t.rect('.roster-strip .map-tile[data-id]'), 3000, 'the maps of the chapter');
    const mid = await t.g(`document.querySelector('.roster-strip .map-tile[data-id]').dataset.id`);
    const ch = t.store.cur.meta.chapters.find((c) => c.maps.includes(mid));
    const r1 = t.handle('chapter.add', { name: 'Zz drop (test)', after: ch.id });
    t.handle('chapter.add', { name: 'Zz other (test)', after: r1.id });
    const at = ch.maps.indexOf(mid);
    try {
      await t.settle();
      await t.g(`(() => { const dt = new DataTransfer(); dt.setData('application/x-ts-map', ${JSON.stringify(mid)}); const b = document.querySelector('.chapter-btn');
        b.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); b.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`);
      await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the chapters to pick from');
      await t.clickText('#menu.on .menu-item', 'Zz drop (test)');
      await t.until(() => { const c = t.store.cur.meta.chapters.find((x) => x.id === r1.id); return c && c.maps[c.maps.length - 1] === mid; }, 2000, 'the map last in that chapter');
      t.handle('map.move', { id: mid, chapterId: ch.id, index: at });
      await t.settle();
      if (!(await t.rect(`.map-tile[data-id="${mid}"]`))) {
        await t.clickSel('.chapter-btn');
        await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the chapter menu');
        await t.clickText('#menu.on .menu-item', ch.name);
      }
      await t.until(() => t.rect(`.map-tile[data-id="${mid}"]`), 3000, 'the tile back');
      await t.rightClickSel(`.map-tile[data-id="${mid}"]`);
      await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the map menu');
      const lines = await t.g(`[...document.querySelectorAll('#menu.on .menu-item')].map((b) => b.textContent.trim())`);
      t.ok(['Move to Zz drop (test)', 'Move to Zz other (test)'].every((x) => lines.includes(x)), 'one Move to line per chapter, as before the night', lines);
      await t.key('Escape');
    } finally {
      if (!ch.maps.includes(mid)) t.handle('map.move', { id: mid, chapterId: ch.id, index: at });
      for (const c of t.store.cur.meta.chapters.filter((x) => /^Zz (drop|other) \(test\)$/.test(x.name))) t.handle('chapter.remove', { id: c.id });
      await t.settle();
    }
  });

  area.quick('a chapter can be added, renamed and removed', async (t) => {
    const n0 = t.store.cur.meta.chapters.length;
    const r = t.handle('chapter.add', { name: 'Act two' });
    t.eq(t.store.cur.meta.chapters.length, n0 + 1, 'chapters after adding one');
    const ch = t.store.cur.meta.chapters[n0];
    t.handle('chapter.rename', { id: ch.id, name: 'Act 2' });
    t.eq(t.store.cur.meta.chapters[n0].name, 'Act 2', 'the name after renaming');
    t.handle('chapter.remove', { id: ch.id });
    t.eq(t.store.cur.meta.chapters.length, n0, 'chapters after removing it', r);
  });

  area.quick("a new chapter's empty map takes the first picture added; Send to table waits for a picture; an empty chapter shows its card (audit YA39)", async (t) => {
    await t.openDemo();
    const r = t.handle('chapter.add', { name: 'Zz fill (test)' });
    const c = () => t.store.cur.meta.chapters.find((x) => x.id === r.id);
    const send = () => t.g(`(() => { const b = [...document.querySelectorAll('#topbar .bar-prep .btn')].find((x) => x.textContent.trim() === 'Send to table'); return b ? (b.disabled ? 'off' : 'on') : null; })()`);
    try {
      await t.settle();
      t.eq(c().maps.length, 1, 'one empty map');
      await t.until(async () => (await send()) === 'off', 3000, 'Send to table waits for a picture');
      t.handle('map.add', { chapterId: r.id, path: t.pic('maps', /\.(png|jpe?g|webp)$/i) });
      t.eq(c().maps.length, 1, 'still one map: the empty one took the picture');
      t.ok(!!t.store.map(c().maps[0]).bg, 'with the picture');
      await t.until(async () => (await send()) === 'on', 3000, 'Send to table is back');
      // an emptied chapter looked at from another chapter's map: its own card
      const other = t.store.cur.meta.chapters.find((x) => x.id !== r.id && x.maps.length);
      t.handle('map.remove', { id: c().maps[0] });
      t.handle('edit.open', { id: other.maps[0] });
      await t.settle();
      await t.clickSel('.chapter-btn');
      await t.until(() => t.g(`!!document.querySelector('#menu.on')`), 2000, 'the chapter menu');
      await t.clickText('#menu.on .menu-item', 'Zz fill (test)');
      await t.until(async () => /no maps yet/.test((await t.text('#empty.on h2')) || ''), 3000, 'the "no maps yet" card');
    } finally { t.handle('chapter.remove', { id: r.id }); await t.settle(); }
  });

  area.deep('a deleted campaign waits under Recently deleted and can be brought back', async (t) => {
    t.handle('campaign.home');
    const made = t.handle('campaign.create', { name: 'To be deleted' });
    const id = t.store.cur.meta.id;
    const nm = t.store.cur.meta.name; // (audit YA38: "To be deleted (2)" if one is there already)
    t.handle('campaign.home');
    await t.sleep(300);
    const n0 = t.store.list().length;
    const del = t.handle('campaign.delete', { id });
    t.ok(del && del.ok !== false, 'the campaign can be deleted', del);
    t.eq(t.store.list().length, n0 - 1, 'campaigns after deleting');
    const gone = t.handle('campaign.deleted', {});
    const list = (gone && (gone.list || gone.items || gone)) || [];
    t.ok(Array.isArray(list) && list.some((x) => x.name === nm), 'it waits under Recently deleted', gone);
    const item = list.find((x) => x.name === nm);
    const back = t.handle('campaign.undelete', { id: item.id, key: item.key, dir: item.dir });
    t.ok(back && back.ok !== false, 'it can be brought back', back);
    t.eq(t.store.list().length, n0, 'campaigns after bringing it back', made);
    await t.openDemo();
  });

  area.quick('a delete that fails (a file in use) keeps the campaign open and says why in plain words (audit YA7)', async (t) => {
    const fs = require('fs');
    t.handle('campaign.create', { name: 'Busy (test)' });
    const id = t.store.cur.meta.id;
    const ren = fs.renameSync;
    try {
      fs.renameSync = (from, to) => { if (!/\.trash/.test(String(to))) return ren(from, to); const e = new Error('EBUSY: resource busy or locked, rename C:\\somewhere'); e.code = 'EBUSY'; throw e; };
      const r = t.handle('campaign.delete', { id });
      fs.renameSync = ren;
      t.ok(r && r.ok === false && r.error === 'A file of this campaign is in use. Try again in a moment.', 'the plain sentence', r);
      t.ok(t.store.cur && t.store.cur.meta.id === id, 'the campaign is still open');
    } finally {
      fs.renameSync = ren;
      t.handle('campaign.delete', { id });
      for (const d of t.store.deleted().filter((x) => x.name === 'Busy (test)')) t.handle('campaign.purge', { key: d.key });
      await t.openDemo();
    }
  });

  // Beta 3.1: the demo a new user gets (demo/Demo.tablescape), imported into a library of its own so the test library stays as it is
  area.quick('the demo package imports: the maid\'s cottage with its maps, the test atlas, characters and pictures', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os');
    const library = require('../../library'); const Transfer = require('../../transfer');
    const pkg = path.join(__dirname, '..', '..', '..', 'demo', 'Demo.tablescape');
    t.ok(fs.existsSync(pkg), 'the demo package is there', pkg);
    const keep = library.root;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-demo-'));
    try {
      library.ensureLibrary(path.join(tmp, 'library'));
      const camps = path.join(tmp, 'library', 'Campaigns');
      const out = await Transfer.importFrom(pkg, camps);
      t.ok(out && out.ok, 'imported', out);
      t.eq(out.maps, 8, 'its maps');
      const dir = fs.readdirSync(camps).map((d) => path.join(camps, d)).find((d) => fs.existsSync(path.join(d, 'campaign.json')));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'campaign.json'), 'utf8'));
      t.ok(/^Demo:/.test(meta.name), 'the home screen knows it as the demo', meta.name);
      t.ok(!meta.lastSession, 'not played yet');
      t.ok(meta.characters && meta.characters['The Little Maid'], 'the Little Maid is in the party', Object.keys(meta.characters || {}));
      const maps = fs.readdirSync(path.join(dir, 'maps')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, 'maps', f), 'utf8')));
      t.eq(maps.map((m) => m.name).sort(), ['Calm Cottage', 'Calm Cottage Nighttime', 'Drawn map', 'Flying', 'Fort Haspin', 'Stresstest', 'The River Crossing', 'Worldmap'], 'the maps (the demo of 25 Nov 2026, the flying map of 4.0)');
      const fly = maps.find((m) => m.name === 'Flying');
      t.ok(fly.travel && fly.travel.on && fly.travel.go && fly.sky && fly.sky.on, 'the flying map flies', fly.travel);
      for (const m of maps) if (!m.os) t.ok(m.bg && m.bg.path && fs.existsSync(m.bg.path), `${m.name}: its picture is in the library`, m.bg);
      for (const m of maps) if (m.os) t.ok(m.os && (m.os.pieces || m.os.cells || Object.keys(m.os).length), `${m.name}: a drawn map, drawn anew from its drawing (its picture does not travel)`, Object.keys(m.os || {}));
      for (const m of maps) for (const l of m.layers || []) if (l.rel) t.ok(l.path && fs.existsSync(l.path), `${m.name}: ${l.name} is in the library`, l);
      // Beta 3.17: the test atlas (world, region, city), each picture placed as it fills the default table, so its places stay on it
      const byId = Object.fromEntries(maps.map((m) => [m.id, m]));
      t.eq(((meta.atlas && meta.atlas.maps) || []).map((a) => byId[a.id] && byId[a.id].name).sort(), ['Fort Haspin', 'The River Crossing', 'Worldmap'], 'the atlas maps');
      t.eq(byId[meta.atlas.world] && byId[meta.atlas.world].name, 'Worldmap', 'the world map');
      for (const m of maps) if (!m.os) t.ok(m.bg.scale > 0 && m.bg.nw > 0 && m.bg.nw <= 3840 && m.bg.nh <= 3840, `${m.name}: placed, at most 4K`, m.bg);
      t.eq(byId[meta.lastMapId] && byId[meta.lastMapId].name, 'Calm Cottage', 'a new user starts on the first map');
      t.ok(!/Handout shown/.test((meta.notes && meta.notes.text) || ''), 'no session log from the maker', meta.notes);
      const chPortrait = meta.characters['The Little Maid'].portrait;
      t.ok(chPortrait && chPortrait.path && fs.existsSync(chPortrait.path), 'the maid\'s portrait is in the library', chPortrait);
    } finally {
      library.ensureLibrary(keep);
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
    t.eq(library.root, keep, 'the test library is back');
  });

  // 4.0: the second demo (demo/Demo Cyberpunk.tablescape, scripts/make_demo_extras.py)
  area.quick('the Cyberpunk demo imports: the milk alley and the towers with their effects, nothing of the maker\'s PC', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os');
    const library = require('../../library'); const Transfer = require('../../transfer');
    const root = path.join(__dirname, '..', '..', '..'); const pkg = path.join(root, 'demo', 'Demo Cyberpunk.tablescape');
    for (const f of ['Demo.tablescape', 'Demo Cyberpunk.tablescape']) {
      t.ok(require('../../../package.json').build.extraResources[0].filter.includes(f), `the installer brings ${f}`);
      const Z = await Transfer.openZip(path.join(root, 'demo', f));
      try { for (const e of Z.entries.filter((x) => /\.json$/.test(x.name))) t.ok(!/"path"|[\\/]Users[\\/]/.test((await Transfer.readEntry(Z, e)).toString('utf8')), `${f}, ${e.name}: no place on a PC`); } finally { await Z.close(); }
    }
    const keep = library.root;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-demo-'));
    try {
      library.ensureLibrary(path.join(tmp, 'library'));
      const camps = path.join(tmp, 'library', 'Campaigns');
      const out = await Transfer.importFrom(pkg, camps);
      t.ok(out && out.ok && out.maps === 2, 'imported', out);
      const dir = fs.readdirSync(camps).map((d) => path.join(camps, d)).find((d) => fs.existsSync(path.join(d, 'campaign.json')));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'campaign.json'), 'utf8'));
      t.eq(meta.name, 'Demo: the milk alley', 'its name');
      t.eq(meta.table.rules, 'cpred', 'it plays by Cyberpunk RED');
      const maps = meta.chapters[0].maps.map((id) => JSON.parse(fs.readFileSync(path.join(dir, 'maps', `${id}.json`), 'utf8')));
      t.eq(maps.map((m) => m.name), ['Milk Alley', 'The Towers'], 'the alley first');
      for (const [i, list] of [['wet', 'neon', 'phone', 'wire', 'steam', 'crowd', 'glow'], ['drop', 'glow']].entries()) for (const p of list) t.ok(maps[i].fx.some((x) => x.preset === p), `${maps[i].name}: ${p}`);
      t.ok(maps[0].marks.some((m) => m.kind === 'jack') && maps[0].marks.filter((m) => m.kind === 'sec').length === 3, 'a jack-in point, two cameras and a sensor', maps[0].marks);
      for (const m of maps) {
        t.ok(fs.existsSync(m.bg.path) && m.bg.nw <= 3840, `${m.name}: its picture`, m.bg);
        for (const l of m.layers) t.ok(l.path && fs.existsSync(l.path), `${m.name}: ${l.name}`, l);
      }
      for (const [n, c] of Object.entries(meta.characters)) for (const k of ['portrait', 'sprite', 'token']) t.ok(fs.existsSync(c[k].path), `${n}: ${k}`, c[k]);
    } finally {
      library.ensureLibrary(keep);
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
    t.eq(library.root, keep, 'the test library is back');
  });

  // (22 Dec 2026, Astra's review) an import gives every map a new id: every reference to it follows, also after a long
  // text or a Windows path (the search went out of step there, and the atlas maps were lost)
  area.quick('an imported campaign keeps its map links after long texts and Windows paths', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os');
    const library = require('../../library'); const Transfer = require('../../transfer'); const { zip } = require('../../zip');
    const text = `${'long '.repeat(40)}C:\\maps\\m1 stays`; // (no quotes in it: a pair of them put the old search back in step)
    const map = (id, name, to) => ({ id, name, grid: { size: 70 }, layers: [], fx: [], walls: [], note: text, link: to });
    const camp = { id: 'clinks', name: 'Links', chapters: [{ id: 'c1', name: 'One', maps: [{ id: 'm1', name: 'Coast' }, { id: 'm2', name: 'World' }] }], notes: { text }, atlas: { world: 'm2', maps: [{ id: 'm1' }, { id: 'm2' }] } };
    const keep = library.root;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-links-'));
    try {
      const pkg = path.join(tmp, 'Links.tablescape');
      fs.writeFileSync(pkg, zip([
        { name: 'tablescape.json', data: JSON.stringify({ format: 1, app: 'tablescape', version: 'x', kind: 'full', name: 'Links', chapter: null, maps: 2, files: 0, bytes: 0, created: 1 }) },
        { name: 'campaign/campaign.json', data: JSON.stringify(camp) },
        { name: 'campaign/maps/m1.json', data: JSON.stringify(map('m1', 'Coast', 'm2')) },
        { name: 'campaign/maps/m2.json', data: JSON.stringify(map('m2', 'World', 'm1')) },
      ]));
      library.ensureLibrary(path.join(tmp, 'in', 'library'));
      const camps = path.join(tmp, 'in', 'library', 'Campaigns');
      const out = await Transfer.importFrom(pkg, camps);
      t.ok(out && out.ok, 'imported', out);
      const dir = fs.readdirSync(camps).map((d) => path.join(camps, d)).find((d) => fs.existsSync(path.join(d, 'campaign.json')));
      const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const maps = fs.readdirSync(path.join(dir, 'maps')).map((f) => read(path.join('maps', f)));
      const id = Object.fromEntries(maps.map((m) => [m.name, m.id])); const meta = read('campaign.json');
      t.ok(id.Coast && id.World && id.Coast !== 'm1' && id.World !== 'm2', 'both maps have new ids', id);
      t.eq([meta.atlas.world, meta.atlas.maps.map((m) => m.id)], [id.World, [id.Coast, id.World]], 'the atlas points at the new maps');
      t.eq(maps.map((m) => m.link).sort(), [id.Coast, id.World].sort(), 'the maps point at each other');
      t.eq([meta.notes.text === text, maps.every((m) => m.note === text)], [true, true], 'the texts themselves are as they were');
    } finally {
      library.ensureLibrary(keep);
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
  });

  // Beta 3.5 (security): a campaign file from someone else can't write outside the library and its own folder
  area.quick('a crafted campaign file cannot write outside its folders', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os');
    const library = require('../../library'); const Transfer = require('../../transfer'); const { zip } = require('../../zip');
    const root = path.join(os.tmpdir(), 'ts-root');
    for (const bad of ['..', 'a/../b', 'Tokens/..\\..\\x.bat', '..\\x', 'C:/x', 'C:\\x', 'a/./b', 'a/b.', 'a/ok /b', 'a\\b', '\\\\server\\share', '']) t.eq(Transfer.below(root, bad), null, `refused: ${JSON.stringify(bad)}`);
    t.eq(Transfer.below(root, 'Tokens/Goblin 1.png'), path.join(root, 'Tokens', 'Goblin 1.png'), 'a plain name is fine');
    // a whole package with such names (made with our own zip, then the names swapped byte for byte)
    const map = { id: 'm1', name: 'Trap', grid: { size: 70 }, layers: [{ id: 'l1', role: 'token', rel: 'Tokens/..\\..\\evil.png', path: 'C:\\Windows\\win.ini', x: 70, y: 70 }], fx: [], walls: [] };
    const camp = { id: 'ctrap', name: 'Trap', chapters: [{ id: 'c1', name: 'One', maps: [{ id: 'm1', name: 'Trap' }] }] };
    let buf = zip([
      { name: 'tablescape.json', data: JSON.stringify({ format: 1, app: 'tablescape', version: 'x', kind: 'full', name: 'Trap', chapter: null, maps: 1, files: 1, bytes: 4, created: 1 }) },
      { name: 'campaign/campaign.json', data: JSON.stringify(camp) },
      { name: 'campaign/maps/m1.json', data: JSON.stringify(map) },
      { name: 'campaign/aa/bb/note.txt', data: 'note' },
      { name: 'library/Tokens/aa/bb/evil.png', data: 'evil' },
    ]);
    const swap = (from, to) => { const a = Buffer.from(from); const b = Buffer.from(to); let n = 0; for (let i = buf.indexOf(a); i >= 0; i = buf.indexOf(a, i + 1)) { b.copy(buf, i); n++; } return n; };
    t.eq(swap('campaign/aa/bb/note.txt', 'campaign/..\\..\\note.txt'), 2, 'the note\'s name swapped');
    t.eq(swap('library/Tokens/aa/bb/evil.png', 'library/Tokens/..\\..\\evil.png'), 2, 'the picture\'s name swapped');
    const keep = library.root;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-trap-'));
    try {
      const pkg = path.join(tmp, 'Trap.tablescape');
      fs.writeFileSync(pkg, buf);
      library.ensureLibrary(path.join(tmp, 'in', 'library'));
      const camps = path.join(tmp, 'in', 'library', 'Campaigns');
      const out = await Transfer.importFrom(pkg, camps);
      t.ok(out && out.ok, 'the rest of it still imports', out);
      const all = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else all.push(path.relative(tmp, f)); } }; walk(tmp);
      t.eq(all.filter((f) => /evil|note\.txt/.test(f)), [], 'nothing with those names was written anywhere', all);
      const dir = fs.readdirSync(camps).map((d) => path.join(camps, d)).find((d) => fs.existsSync(path.join(d, 'campaign.json')));
      const m = JSON.parse(fs.readFileSync(path.join(dir, 'maps', fs.readdirSync(path.join(dir, 'maps'))[0]), 'utf8'));
      t.ok(!m.layers[0].rel && !m.layers[0].path, 'its token points nowhere (not at a file of this PC)', m.layers[0]);
    } finally {
      library.ensureLibrary(keep);
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
    t.eq(library.root, keep, 'the test library is back');
  });

  // Glinn, 26 Nov 2026: "Packing Legatus Solis" stood at 99 % on a small file. Is it a missing file?
  area.quick('export: a missing file is left out and the export goes through; the dialog sees the last file, "Writing the file" and the end; the log says how long it took and what is missing', async (t) => {
    const path = require('path');
    const library = require('../../library');
    const id = t.store.cur.meta.id;
    // a token whose file is gone by the time of the export
    const src = t.pic('tokens'); const gone = path.join(library.root, 'Tokens', 'Export test (gone).png');
    fs.copyFileSync(src, gone);
    const m = t.E();
    const lay = t.handle('layer.add', { mapId: m.id, path: gone, role: 'token', x: 3 * m.grid.size, y: 3 * m.grid.size, size: 1 }).selected;
    await t.settle();
    fs.rmSync(gone, { force: true });
    const out = path.join(require('os').tmpdir(), `ts-export-${Date.now()}.tablescape`);
    const gm = t.gm(); const real = gm.webContents.send.bind(gm.webContents); const seen = [];
    gm.webContents.send = (ch, ...a) => { if (ch === 'event' && a[0] && a[0].kind === 'transfer') seen.push({ ...a[0] }); return real(ch, ...a); };
    const logFile = (await t.g('window.ts.app("about")')).log; const log0 = fs.readFileSync(logFile, 'utf8').length;
    try {
      const r = await t.g(`window.ts.transfer('export', { id: ${JSON.stringify(id)}, kind: 'full', file: ${JSON.stringify(out)} })`);
      t.ok(r && r.ok && fs.existsSync(out), 'exported, with a file gone', r);
      t.ok((r.missing || []).includes('Export test (gone).png'), 'and that file is named as missing', r.missing);
      const info = await require('../../transfer').inspect(out);
      t.ok(info.ok && info.files > 0, 'the file can be read back', info);
      await t.sleep(200);
      const last = seen[seen.length - 1] || {};
      t.ok(seen.some((e) => e.phase === 'finish'), 'the dialog is told when the files are in and the file is written', seen.slice(-3));
      t.eq([last.phase, last.done === last.total], ['done', true], 'and the last thing it sees is the end');
      // (the second bar) what is on the drive: it grows, and at the end it is the whole file
      const disk = seen.map((e) => e.onDisk).filter((v) => v != null);
      t.ok(disk.length && disk.every((v, i) => i === 0 || v >= disk[i - 1]), 'the bar On the drive only grows', disk.slice(-4));
      t.eq(last.onDisk, fs.statSync(out).size, 'and at the end the whole file is on the drive');
      t.eq(await t.g(`(() => { const d = document.querySelector('.tr-disk'); return d ? [d.hidden, /On the drive/.test(d.textContent)] : null; })()`), [false, true], 'the dialog shows it under the ring');
      await t.shot(t.gm(), 'export-on-the-drive');
      // (audit YA13) Hide: the ring shrinks to a small pill with the maid; a click on it brings the ring back
      await t.clickSel('.tr-back .tr-hide');
      await t.until(() => t.g(`!!document.querySelector('.tr-chip') && document.querySelector('.tr-back').hidden`), 2000, 'the pill instead of the ring');
      t.ok(/Exporting \d+%/.test(await t.text('.tr-chip')) && (await t.count('.tr-chip .anim-maid')) === 1, 'the maid and how far', await t.text('.tr-chip'));
      await t.clickSel('.tr-chip');
      await t.until(() => t.g(`!document.querySelector('.tr-chip') && !document.querySelector('.tr-back').hidden`), 2000, 'the ring back');
      await t.g(`(() => { const b = document.querySelector('.tr-back'); if (b) b.remove(); return 0; })()`);
      const lib = seen.filter((e) => e.name && !e.phase);
      t.ok(lib.length > 0 && lib[lib.length - 1].done >= lib[0].done, 'the files on their way', lib.length);
      const line = fs.readFileSync(logFile, 'utf8').slice(log0).split(/\r?\n/).find((x) => /export full /.test(x)) || '';
      t.ok(/files, 1 missing; \d+\.\d s/.test(line), 'the log: how many files, how many missing, how long', line);
      t.ok(!/[A-Za-z]:\\Users|ts-export-/.test(line), 'and no folder of the PC', line);
    } finally {
      gm.webContents.send = real;
      t.handle('layer.remove', { mapId: m.id, id: lay });
      fs.rmSync(out, { force: true });
    }
  });

  // (Glinn 25 Dec 2026) what an evening left in a shared adventure; maps that stay out are named
  area.quick('shared as an adventure: no character name on a familiar, no netrun, no road walked, hit points and conditions stay; a full copy keeps all; a damaged and an absent map are named', async (t) => {
    const os = require('os'); const Transfer = require('../../transfer');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-share-'));
    const put = (f, o) => { const p = path.join(dir, ...f.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === 'string' ? o : JSON.stringify(o, null, 1)); };
    try {
      put('campaign.json', { id: 'cshare', name: 'Share', chapters: [{ id: 'c1', name: 'One', maps: ['m1', 'm2', 'm3'] }], atlas: { maps: [{ id: 'w1' }] } });
      put('maps/m1.json', { id: 'm1', name: 'Hall', layers: [{ id: 'l1', role: 'token', name: 'Owl', player: 'Mira', hp: { cur: 3, max: 9 }, conds: ['prone'] }], fx: [], marks: [{ id: 'k1', kind: 'jack', title: 'Port', runner: 'l1', runners: [{ id: 'l1', floor: 2 }], floor: 2, view: true, floors: [{ k: 'file', seen: true, done: true, dv: 8 }, { k: 'ice', ice: 'hellhound', dead: true, rez: 0 }] }] });
      put('maps/w1.json', { id: 'w1', name: 'World', layers: [], fx: [], marks: [{ id: 'k2', kind: 'route', title: 'Road', pts: [0, 0, 5, 5], walked: 0.4 }] });
      put('maps/m2.json', '{\n "id": "m2",\n "name": "Crypt",\n "layers": [');
      put('.backups/2026-12-01 100000/backup.json', { made: 1 }); put('.backups/2026-12-01 100000/maps/m3.json', { id: 'm3', name: 'Harbour' });
      const get = (P, id) => JSON.parse(P.json.find((j) => j.name === `campaign/maps/${id}.json`).data);
      const P = Transfer.plan(dir, { kind: 'adventure' }); const m = get(P, 'm1');
      t.eq([JSON.stringify(P.json).includes('Mira'), m.layers[0].hp, m.layers[0].conds], [false, { cur: 3, max: 9 }, ['prone']], 'no name of a character; hit points and conditions as they were');
      t.eq([m.marks[0].runner, m.marks[0].runners, m.marks[0].floors], [null, [], [{ k: 'file', dv: 8 }, { k: 'ice', ice: 'hellhound' }]], 'the netrun is as before the run');
      t.eq(get(P, 'w1').marks[0].walked, 0, 'the road is not walked yet');
      t.eq(P.lost, ['Crypt (damaged)', 'Harbour (not there)'], 'the two maps that stay out');
      const F = Transfer.plan(dir, { kind: 'full' });
      t.eq([get(F, 'm1').layers[0].player, get(F, 'm1').marks[0].runner, get(F, 'w1').marks[0].walked], ['Mira', 'l1', 0.4], 'a full copy keeps all of it');
      t.eq(JSON.parse(fs.readFileSync(path.join(dir, 'maps', 'm1.json'), 'utf8')).layers[0].player, 'Mira', 'the campaign itself is untouched');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
};
