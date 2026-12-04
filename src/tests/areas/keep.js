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

  area.deep('a deleted campaign waits under Recently deleted and can be brought back', async (t) => {
    t.handle('campaign.home');
    const made = t.handle('campaign.create', { name: 'To be deleted' });
    const id = t.store.cur.meta.id;
    t.handle('campaign.home');
    await t.sleep(300);
    const n0 = t.store.list().length;
    const del = t.handle('campaign.delete', { id });
    t.ok(del && del.ok !== false, 'the campaign can be deleted', del);
    t.eq(t.store.list().length, n0 - 1, 'campaigns after deleting');
    const gone = t.handle('campaign.deleted', {});
    const list = (gone && (gone.list || gone.items || gone)) || [];
    t.ok(Array.isArray(list) && list.some((x) => x.name === 'To be deleted'), 'it waits under Recently deleted', gone);
    const item = list.find((x) => x.name === 'To be deleted');
    const back = t.handle('campaign.undelete', { id: item.id, key: item.key, dir: item.dir });
    t.ok(back && back.ok !== false, 'it can be brought back', back);
    t.eq(t.store.list().length, n0, 'campaigns after bringing it back', made);
    await t.openDemo();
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
      t.eq(out.maps, 7, 'its maps');
      const dir = fs.readdirSync(camps).map((d) => path.join(camps, d)).find((d) => fs.existsSync(path.join(d, 'campaign.json')));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'campaign.json'), 'utf8'));
      t.ok(/^Demo:/.test(meta.name), 'the home screen knows it as the demo', meta.name);
      t.ok(!meta.lastSession, 'not played yet');
      t.ok(meta.characters && meta.characters['The Little Maid'], 'the Little Maid is in the party', Object.keys(meta.characters || {}));
      const maps = fs.readdirSync(path.join(dir, 'maps')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, 'maps', f), 'utf8')));
      t.eq(maps.map((m) => m.name).sort(), ['Calm Cottage', 'Calm Cottage Nighttime', 'Drawn map', 'Fort Haspin', 'Stresstest', 'The River Crossing', 'Worldmap'], 'the maps (the demo of 25 Nov 2026)');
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
};
