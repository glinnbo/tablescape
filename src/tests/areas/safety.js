// Keeping the user's work safe: backups, earlier versions, damaged files, and a problem report without secrets
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

module.exports = (area) => {
  area.title('Backups, damaged files and the problem report');
  area.before(async (K) => { await K.openDemo(); });

  const reopen = async (t, id) => {
    t.store.flush();
    t.handle('campaign.home');
    await t.until(() => t.g(`document.body.dataset.screen === 'home'`), 5000, 'the home screen');
    t.handle('campaign.open', { id }); t.handle('campaign.play');
    await t.until(() => t.g(`document.body.dataset.screen === 'play' && !!Play.state() && !!Play.state().map`), 8000, 'the campaign to open again');
    await t.sleep(300);
  };
  const backups = (t, id) => t.g(`window.ts.app('backups.list', { id: ${JSON.stringify(id)} })`);

  area.quick('a backup is made when a changed campaign is opened again', async (t) => {
    const id = t.store.cur.meta.id;
    const n0 = (await backups(t, id)).length;
    t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name: 'New cellar' });
    await reopen(t, id);
    const list = await backups(t, id);
    t.ok(list.length === n0 + 1, 'one more backup', [n0, list.length]);
    t.ok(fs.existsSync(path.join(t.store.cur.dir, '.backups')), 'the backups lie in the campaign\'s folder');
    await reopen(t, id);
    t.eq((await backups(t, id)).length, n0 + 1, 'opening again without a change makes no new backup');
  });

  area.deep('Earlier versions brings an older state back', async (t) => {
    const id = t.store.cur.meta.id;
    const maps0 = t.store.allMapIds().length;
    t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name: 'Added later' });
    await reopen(t, id);
    // (the newest backup is the state before this opening: with the added map; the one before it is without)
    t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name: 'Added last' });
    await reopen(t, id);
    const list = await backups(t, id);
    t.ok(list.length >= 2, 'backups to choose from', list.length);
    const older = list.find((b) => b.maps === maps0 + 1) || list[list.length - 1];
    const r = await t.g(`window.ts.app('backups.restore', { id: ${JSON.stringify(id)}, backup: ${JSON.stringify(older.id || older.name || older.dir)} })`);
    t.ok(r && r.ok !== false, 'the restore', r);
    await t.sleep(500);
    t.handle('campaign.open', { id }); t.handle('campaign.play');
    await t.until(() => t.g(`document.body.dataset.screen === 'play' && !!Play.state().map`), 8000, 'the campaign to open');
    t.eq(t.store.allMapIds().length, older.maps, 'maps after restoring');
    t.ok((await backups(t, id)).length >= list.length, 'the state before restoring was kept as a backup too');
  });

  // bug hunt SV1 (30 Nov 2026): a campaign's folder that is still being synced
  area.deep('a map whose file is not there yet stays in its chapter and is not written; once the file has come it is whole again. A map file that came ahead of the campaign file is not cleared away, a deleted map\'s old file is', async (t) => {
    const id = t.store.cur.meta.id;
    const mid = t.store.allMapIds()[1];
    const name = t.store.map(mid).name;
    t.store.flush();
    const dir = t.store.cur.dir;
    const named = () => JSON.parse(fs.readFileSync(path.join(dir, 'campaign.json'), 'utf8')).chapters.some((c) => c.maps.includes(mid));
    const file = path.join(dir, 'maps', `${mid}.json`);
    const away = path.join(dir, `${mid}.away`);
    const late = path.join(dir, 'maps', 'm-came-ahead.json'); const old = path.join(dir, 'maps', 'm-long-deleted.json');
    fs.copyFileSync(file, late); fs.copyFileSync(file, old);
    const metaAt = fs.statSync(path.join(dir, 'campaign.json')).mtimeMs;
    fs.utimesSync(late, new Date(), new Date(metaAt + 3600000));
    fs.utimesSync(old, new Date(), new Date(metaAt - 3600000));
    fs.renameSync(file, away);
    try {
      await reopen(t, id);
      t.ok(t.store.cur.meta.chapters.some((c) => c.maps.includes(mid)), 'the map is still in its chapter');
      t.ok(t.store.map(mid).broken === true && t.store.map(mid).absent === true, 'known as not there', t.store.map(mid).name);
      t.eq([fs.existsSync(late), fs.existsSync(old)], [true, false], 'the file that came ahead stays, the deleted map\'s old file is gone');
      t.handle('edit.open', { id: mid });
      await t.until(() => t.rect('.empty-card.broken'), 5000, 'the word about it');
      t.ok(/not there/.test(await t.text('.empty-card.broken h2')), 'it says the file is not there', await t.text('.empty-card.broken h2'));
      t.store.touch(mid); t.store.flush();
      t.eq([fs.existsSync(file), named()], [false, true], 'after a save: nothing written in its place, and the campaign file still names it');
      fs.renameSync(away, file); // (the sync has caught up)
      await reopen(t, id);
      t.ok(!t.store.map(mid).broken && !t.store.map(mid).absent && t.store.map(mid).name === name, 'the map is whole again, with its name', t.store.map(mid).name);
    } finally {
      if (fs.existsSync(away)) fs.renameSync(away, file);
      fs.rmSync(late, { force: true }); fs.rmSync(old, { force: true });
    }
  });

  area.deep('a damaged map file is shown as damaged and never written over; Start it over makes it usable again', async (t) => {
    const id = t.store.cur.meta.id;
    const mid = t.store.allMapIds()[1];
    t.store.flush();
    const file = path.join(t.store.cur.dir, 'maps', `${mid}.json`);
    const junk = '{ "name": "half writ';
    fs.writeFileSync(file, junk);
    t.handle('campaign.home'); await t.sleep(300);
    t.handle('campaign.open', { id }); t.handle('campaign.play'); await t.sleep(500);
    t.handle('edit.open', { id: mid });
    await t.until(() => t.rect('.empty-card.broken'), 5000, 'the word that this map is damaged');
    t.ok(!!t.store.map(mid).broken, 'the app knows it is damaged');
    t.store.touch(mid); t.store.flush();
    t.eq(fs.readFileSync(file, 'utf8'), junk, 'the damaged file on disk after a save');
    await t.clickText('.empty-card.broken .btn', 'Start it over');
    await t.until(() => t.findText('.modal .btn.danger', 'Start over'), 3000, 'the question before starting over');
    await t.clickText('.modal .btn.danger', 'Start over');
    await t.until(() => !t.store.map(mid).broken, 4000, 'the map to be usable again');
    t.store.flush();
    t.ok(/"id"/.test(fs.readFileSync(file, 'utf8')), 'the file is a proper map again');
  }, { allow: /damaged|broken|JSON|parse|Unexpected/i });

  area.deep('a damaged campaign shows on the start screen with its earlier versions; restoring one brings it back', async (t) => {
    const bdir = path.join(t.library.root, 'Campaigns', 'Half written');
    fs.mkdirSync(path.join(bdir, '.backups', '2026-01-01 120000'), { recursive: true });
    fs.writeFileSync(path.join(bdir, 'campaign.json'), '{ "id": "c_half", "name": "Hal');
    fs.writeFileSync(path.join(bdir, '.backups', '2026-01-01 120000', 'campaign.json'), JSON.stringify({ app: 'tablescape', version: 2, id: 'c_half', name: 'Half written', chapters: [{ id: 'ch1', name: 'One', maps: [] }] }));
    fs.writeFileSync(path.join(bdir, '.backups', '2026-01-01 120000', 'backup.json'), JSON.stringify({ made: Date.now() - 5000, hash: 'h', name: 'Half written', chapters: 1, maps: 0, files: 1 }));
    t.handle('campaign.home');
    await t.until(() => t.rect('.hm-slot.broken'), 6000, 'the damaged campaign among the campaigns on the home screen');
    const listed = (t.handle('campaign.list').campaigns || []).filter((c) => c.broken);
    t.ok(listed.length === 1 && listed[0].backups >= 1, 'it is listed as damaged, with an earlier version', listed);
    await t.clickSel('.hm-slot.broken'); // (Beta 3.17: picked, it offers its backups where PLAY is)
    await t.until(async () => (await t.text('.hm-item[data-id="backups"]')) === 'Backups', 3000, 'Backups instead of Play');
    t.eq(await t.count('.hm-item[data-id="delete"]'), 1, 'it can be deleted too (audit YA18)');
    await t.clickSel('.hm-item[data-id="backups"]');
    await t.until(async () => (await t.count('.modal .dlg-row')) >= 1, 4000, 'its earlier versions');
    await t.clickText('.modal .dlg-btns .btn, .modal .dlg-row .btn', 'Restore');
    await t.until(() => t.findText('.modal .btn', 'Bring it back'), 3000, 'a question before the restore (audit YA17)');
    await t.clickText('.modal .btn', 'Bring it back');
    await t.until(() => (t.handle('campaign.list').campaigns || []).some((c) => c.name === 'Half written' && !c.broken), 6000, 'the campaign to be whole again');
    await t.openDemo();
  }, { allow: /damaged|broken|JSON|parse|Unexpected/i });

  // (24 Dec 2026, Glinn: the report is posted in a public channel) no names, folders or addresses either; Copy log the same
  area.deep('the problem report holds no key, pass, code, name, folder or address, in any of its files; Copy log neither', async (t) => {
    await t.openDemo();
    const os = require('os'); const { clipboard } = require('electron');
    const meta = t.store.cur.meta; const applog = require('../../applog');
    const was = { name: meta.name, chapter: meta.chapters[0].name, party: meta.party, export: t.settings.lastExportDir, pads: t.settings.soundPads, fx: t.settings.portraitFx, out: t.settings.soundOutLabel, addr: t.settings.remote && t.settings.remote.addr, roles: (t.settings.roomLights || {}).roles };
    const added = t.handle('map.add', { chapterId: meta.chapters[0].id, name: 'Zorbans Lair' });
    meta.name = 'Curse of Quillmoor'; meta.chapters[0].name = 'Act Wexford'; meta.party = ['Brunhildis'];
    const ph = await t.phonesOn();
    const A = await ph.pair(t.settings.remote.playerKey, 'st-a', 'Yvettes iPhone');
    const D = await ph.pair(t.settings.remote.key, 'st-dm', 'DM phone');
    t.settings.roomLights = t.settings.roomLights || {};
    const old = { goveeKey: t.settings.roomLights.goveeKey, tradfri: t.settings.roomLights.tradfri, hue: t.settings.roomLights.hue };
    t.settings.roomLights.goveeKey = 'GOVEE-SECRET-123'; t.settings.roomLights.tradfri = { host: '192.168.1.50', identity: 'tradfri-identity-abc', psk: 'tradfri-psk-xyz' };
    t.settings.roomLights.hue = { host: '192.168.1.51', key: 'hue-key-qrs', certKey: 'AB:CD:hue-cert' };
    const join0 = t.settings.joinMsg; t.settings.joinMsg = 'Wi-Fi: Tavern\nPassword: dragons123'; // (bug hunt MA5: what a GM writes on the join card)
    Object.assign(t.settings, { lastExportDir: 'E:\\Hobbyraum\\Exports', soundPads: { 'Fiends/Grumbold roar': { loop: true } }, portraitFx: { 'C:\\Bilder\\Mirabella.png': { bloodOn: true } }, soundOutLabel: 'Kopfhoerer Ulrich' });
    t.settings.remote.addr = '192.168.1.77';
    t.settings.roomLights.roles = { 'gv:AA:BB:CC:DD:EE:FF:00:11': { room: 'Wintergarten' } };
    applog.log.info('import "E:\\Hobbyraum\\Tomb of Vexna.tablescape": Tomb of Vexna, 12 files (3 already there, 0 renamed)');
    applog.log.warn("trigger Ozrics Rache, step sound: ENOENT: no such file or directory, open 'E:\\Hobbyraum\\Ozric's laugh.mp3'");
    applog.log.info('Zorbans Lair: played with Brunhildis at 192.168.1.33');
    applog.log.error(new Error('self-test: where it happened stays'));
    const write = clipboard.writeText; let copied = '';
    try {
      clipboard.writeText = (x) => { copied = x; }; // (never the real clipboard)
      await t.g(`window.ts.app('log.copy')`);
      clipboard.writeText = write;
      const rep = await t.g(`window.ts.app('report.make', { note: 'self-test: secrets' })`);
      t.ok(rep && rep.file && fs.existsSync(rep.file), 'the report is written', rep);
      const zip = fs.readFileSync(rep.file);
      // (the report's own zip: local headers, stored or deflated)
      const files = {};
      let i = 0;
      while (i + 30 < zip.length && zip.readUInt32LE(i) === 0x04034b50) {
        const method = zip.readUInt16LE(i + 8); const csize = zip.readUInt32LE(i + 18); const nlen = zip.readUInt16LE(i + 26); const xlen = zip.readUInt16LE(i + 28);
        const name = zip.slice(i + 30, i + 30 + nlen).toString('utf8'); const body = zip.slice(i + 30 + nlen + xlen, i + 30 + nlen + xlen + csize);
        try { files[name] = (method === 8 ? zlib.inflateRawSync(body) : body).toString('utf8'); } catch { files[name] = ''; }
        i += 30 + nlen + xlen + csize;
      }
      t.ok(Object.keys(files).length >= 3 && (files['settings.json'] || '').length > 100, 'the report has its files, the settings among them', Object.keys(files));
      const secrets = { 'the DM\'s code': t.settings.remote.key, 'the players\' code': t.settings.remote.playerKey, 'a player phone\'s pass': A.token, 'the DM phone\'s pass': D.token, 'the Govee key': 'GOVEE-SECRET-123', 'the IKEA identity': 'tradfri-identity-abc', 'the IKEA key': 'tradfri-psk-xyz', 'the Hue key': 'hue-key-qrs', 'the Hue bridge': 'hue-cert' };
      secrets['the join card\'s message'] = 'dragons123';
      Object.assign(secrets, { 'the folder of the user': os.homedir(), 'the folder of the user in JSON': os.homedir().replace(/\\/g, '\\\\'), 'the campaign': 'Quillmoor', 'a chapter': 'Wexford', 'a map': 'Zorban', 'a player': 'Brunhildis', 'a phone\'s name': 'Yvette', 'another campaign': 'Vexna',
        'a trigger': 'Ozric', 'a folder': 'Hobbyraum', 'a sound pad': 'Grumbold', 'a portrait': 'Mirabella', 'the headset': 'Ulrich', 'a room': 'Wintergarten', 'a lamp': 'AA:BB:CC', 'an address': '192.168.1.' });
      t.ok(copied.length > 200, 'Copy log has the log');
      files['Copy log'] = copied;
      const leaks = [];
      for (const [name, text] of Object.entries(files)) for (const [what, v] of Object.entries(secrets)) if (v && text.toLowerCase().includes(String(v).toLowerCase())) leaks.push(`${what} in ${name}`);
      t.eq(leaks, [], 'private things found in the report');
      // and it is still of use: the same stand-in everywhere, the app's own files, the words of the settings
      const mapIs = (JSON.parse(files['campaign-structure.json']).chapters[0].maps.find((m) => m.id === added.selected || m.id === added.id) || JSON.parse(files['campaign-structure.json']).chapters[0].maps.slice(-1)[0]).name;
      t.ok(/^Map \d+$/.test(mapIs) && files['tablescape.log'].includes(`${mapIs}: played with Player `), 'the map has one stand-in in all files', mapIs);
      t.ok(/where it happened stays[\s\S]*\(app\)[\\/]src[\\/]tests[\\/]areas[\\/]safety\.js:\d+/.test(files['tablescape.log']), 'where an error happened stays');
      t.eq([JSON.parse(files['settings.json']).quality, JSON.parse(files['settings.json']).icons], [t.settings.quality, t.settings.icons], 'the settings themselves stay');
    } finally {
      clipboard.writeText = write;
      meta.name = was.name; meta.chapters[0].name = was.chapter; meta.party = was.party;
      Object.assign(t.settings, { lastExportDir: was.export, soundPads: was.pads, portraitFx: was.fx, soundOutLabel: was.out }); t.settings.remote.addr = was.addr; t.settings.roomLights.roles = was.roles;
      t.settings.roomLights.goveeKey = old.goveeKey || ''; t.settings.roomLights.tradfri = old.tradfri || null; t.settings.roomLights.hue = old.hue || null;
      if (join0 === undefined) delete t.settings.joinMsg; else t.settings.joinMsg = join0;
      t.settings.remote.devices = [];
    }
  }, { allow: /where it happened stays/ });

  // J1 (open point): a campaign whose changes don't save is not closed: Home and opening another campaign are refused
  // with the reason, the changes stay in memory; once the save works again, Home goes
  area.quick('changes that can\'t be saved keep the campaign open: Home is refused with the reason, nothing is lost', async (t) => {
    const id = t.store.cur.meta.id;
    const flush = t.store.flush;
    const name = `Unsaved map ${Date.now()}`;
    t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name });
    try {
      t.store.flush = function () { this.lastError = Object.assign(new Error('busy'), { code: 'EBUSY' }); return false; };
      const r = t.handle('campaign.home');
      t.ok(r && r.ok === false && /couldn't be saved/.test(r.error) && /folder is busy/.test(r.error), 'Home is refused, with the reason', r);
      t.ok(t.store.cur && t.store.cur.meta.id === id, 'the campaign stays open');
      t.ok(t.store.allMapIds().some((m) => (t.store.map(m) || {}).name === name), 'with the change still in it');
    } finally { t.store.flush = flush; }
    t.ok(t.store.flush(), 'saving works again');
    await reopen(t, id);
    t.ok(t.store.allMapIds().some((m) => (t.store.map(m) || {}).name === name), 'and the change was kept');
  });

  // YT7: Ctrl Z brings back the last deleted map after its toast is gone; the chapter menu lists it with Restore
  area.quick('YT7: a deleted map comes back with Ctrl Z after its toast, and is listed in the chapter menu', async (t) => {
    const name = `Deleted map ${Date.now()}`;
    const a = t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name, open: false });
    t.ok(t.handle('map.remove', { id: a.id }).ok, 'the map is deleted');
    await t.settle();
    t.ok(await t.g(`(Play.state().campaign.deleted || []).some((d) => d.name === ${JSON.stringify(name)})`), 'the chapter menu has it under Deleted maps');
    const r = t.handle('history.undo', {});
    t.ok(r.ok && new RegExp(name).test(r.what || ''), 'Ctrl Z brings it back and names it', r);
    t.ok(t.store.allMapIds().includes(a.id), 'it is in its chapter again');
    t.handle('map.remove', { id: a.id });
  });

  area.quick('YT8.2: deleting the open campaign ends its session; Undo opens it again with the same map on the TV', async (t) => {
    const id = t.store.cur.meta.id; const live = t.store.allMapIds()[0];
    t.handle('session.start', {}); t.handle('table.send', { id: live }); await t.settle();
    t.ok(!!t.state.session && t.state.liveMapId === live, 'a session runs with a map on the TV', [!!t.state.session, t.state.liveMapId]);
    const r = t.handle('campaign.delete', { id });
    t.ok(r.ok && !t.store.cur && !t.state.session && !t.state.liveMapId, 'deleted: the session ended, the TV is dark', [r.ok, !!t.store.cur, !!t.state.session, t.state.liveMapId]);
    const b = t.handle(r.undo.type, r.undo.payload);
    t.ok(b.ok && t.store.cur && t.store.cur.meta.id === id, 'Undo: the campaign is open again', b);
    t.eq([!!t.state.session, t.state.liveMapId], [true, live], 'Undo: the session runs on and the TV shows the same map');
    t.handle('campaign.play'); await t.settle();
  });

  area.quick('YT10, YT11.5: the same message once; an error has a close button; Undo says it; Delete with nothing picked answers', async (t) => {
    await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove())`);
    await t.g(`UI.toast('Same words'); UI.toast('Same words'); UI.toast('Same words')`);
    t.eq(await t.g(`[...document.querySelectorAll('#toasts .toast')].filter((x) => x.textContent === 'Same words').length`), 1, 'three times the same message: one toast');
    await t.g(`UI.toast('Broken', { kind: 'error' })`);
    t.ok(await t.g(`!!document.querySelector('#toasts .toast.error .toast-x')`), 'an error toast has a close button');
    await t.g(`document.querySelector('#toasts .toast.error .toast-x').click()`); await t.sleep(600);
    t.ok(await t.g(`!document.querySelector('#toasts .toast.error')`), 'and it closes');
    await t.g(`UI.toast('Thing gone', { undo: async () => ({ ok: true }) }); [...document.querySelectorAll('#toasts .toast')].pop().querySelector('.toast-undo').click()`); await t.sleep(200);
    t.ok(await t.g(`[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent === 'Undone')`), 'Undo in a toast says Undone');
    await t.g(`document.querySelectorAll('#toasts .toast').forEach((x) => x.remove()); Play.setTool('select'); document.activeElement && document.activeElement.blur && document.activeElement.blur()`);
    await t.key('Delete'); await t.sleep(300);
    t.ok(await t.g(`[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent === 'Nothing picked')`), 'Delete with nothing picked: "Nothing picked"', await t.g(`[...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent)`));
  });

  // bug hunt MA1 (30 Nov 2026): "Try again" only called the quit off, and left Tablescape running without a window
  area.quick('quitting with changes that can\'t be saved: Try again tries again and asks again while it fails; Quit anyway gives up; the quit is never called off', async (t) => {
    const id = t.store.cur.meta.id;
    const flush = t.store.flush;
    const name = `Unsaved at quit ${Date.now()}`;
    t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name });
    const busy = function () { this.lastError = Object.assign(new Error('busy'), { code: 'EBUSY' }); return false; };
    let asked = 0; let saved = null; let open = null;
    try {
      // Quit anyway: asked once, the campaign stays as it is in memory
      t.store.flush = busy;
      saved = t.env.saveForQuit(() => { asked += 1; return 1; });
      t.eq([asked, saved, !!t.store.cur], [1, false, true], 'Quit anyway: asked once, not saved');
      // Try again, twice: the folder is free before the second try
      asked = 0;
      saved = t.env.saveForQuit(() => { asked += 1; if (asked === 2) t.store.flush = flush; return 0; });
      open = !!t.store.cur;
    } finally {
      t.store.flush = flush;
      if (!t.store.cur) { t.handle('campaign.open', { id }); t.handle('campaign.play'); } // (the quit closed it: open it again for the checks that follow)
    }
    t.eq([asked, saved, open], [2, true, false], 'Try again: asked twice, then saved and closed');
    await t.until(() => t.g(`document.body.dataset.screen === 'play' && !!Play.state() && !!Play.state().map`), 8000, 'the campaign to open again');
    t.ok(t.store.allMapIds().some((m) => (t.store.map(m) || {}).name === name), 'read from the disk again: the change is there');
  });

  // (Glinn 25 Dec 2026: after the third time the GM window stayed blank without a word)
  area.quick('A GM window that keeps stopping: loaded again three times, then a question: Load it again or Quit; one question at a time', async (t) => {
    let loads = 0; let asked = 0; let quits = 0; let answer = null;
    const win = { isDestroyed: () => false, webContents: { reload: () => { loads += 1; }, once: () => {} } }; // (a pretend window: the real one stays as it is)
    const o = { ask: () => { asked += 1; return new Promise((ok) => { answer = (n) => ok({ response: n }); }); }, quit: () => { quits += 1; } };
    const stop = async () => { t.env.windowStopped(win, 'gm', 'crashed', o); await t.sleep(500); };
    for (let i = 0; i < 3; i++) await stop();
    t.eq([loads, asked], [3, 0], 'three times loaded again by itself');
    await stop(); await stop();
    t.eq([loads, asked], [3, 1], 'then it asks, once');
    answer(0); await t.sleep(500);
    t.eq([loads, quits, win.restarts], [4, 0, 0], 'Load it again: loaded, and counted afresh');
    for (let i = 0; i < 4; i++) await stop();
    t.eq([loads, asked], [7, 2], 'three more by itself, then it asks again');
    answer(1); await t.sleep(500);
    t.eq([loads, quits], [7, 1], 'Quit: the app quits, nothing is loaded');
  }, { allow: /window (stopped|loaded again)|keeps stopping/i });

  // bug hunt PH2 (30 Nov 2026): any failed refresh unlinked Spotify for good
  area.quick('Spotify stays linked when it cannot be reached; only its own word that the link was taken back ends it', async (t) => {
    const Spotify = require('../../spotify'); const http = require('http'); const os = require('os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-sp-'));
    const file = path.join(dir, 'spotify.json');
    fs.writeFileSync(file, JSON.stringify({ plain: Buffer.from(JSON.stringify({ clientId: 'test-client', refresh: 'test-refresh', access: 'old', expires: Date.now() - 1000 })).toString('base64') }));
    const env0 = process.env.TS_SPOTIFY_ACCOUNTS;
    let revoked = false; let asked = 0;
    const srv = http.createServer((req, res) => { asked += 1; res.writeHead(revoked ? 400 : 503, { 'Content-Type': 'application/json' }); res.end(revoked ? JSON.stringify({ error: 'invalid_grant', error_description: 'Refresh token revoked' }) : '{}'); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    try {
      const S = Spotify.create({ file, openExternal: () => {}, safeStorage: null, onChange: () => {}, log: () => {} });
      t.eq(S.linked(), true, 'linked to begin with');
      const dead = http.createServer(); await new Promise((r) => dead.listen(0, '127.0.0.1', r)); const closed = dead.address().port; await new Promise((r) => dead.close(r));
      process.env.TS_SPOTIFY_ACCOUNTS = `http://127.0.0.1:${closed}`; // (nothing listens there: no network)
      await Promise.resolve(S.refresh()).catch(() => {});
      t.eq(S.linked(), true, 'no network: still linked');
      process.env.TS_SPOTIFY_ACCOUNTS = `http://127.0.0.1:${port}`;
      await Promise.all([Promise.resolve(S.refresh()).catch(() => {}), Promise.resolve(S.refresh()).catch(() => {})]);
      t.eq([S.linked(), asked], [true, 1], 'Spotify has a bad moment (503): still linked, and two askers made one request');
      revoked = true;
      await Promise.resolve(S.refresh()).catch(() => {});
      t.eq(S.linked(), false, 'Spotify says the link was taken back: unlinked');
      t.eq([S.info().lost, S.info().clientId], [true, 'test-client'], '(YL25) it says the link was lost and keeps the Client ID for Link again');
    } finally {
      if (env0 === undefined) delete process.env.TS_SPOTIFY_ACCOUNTS; else process.env.TS_SPOTIFY_ACCOUNTS = env0;
      await new Promise((r) => srv.close(r));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // J2 (open point): one unreadable campaign in Recently deleted doesn't break the list
  area.quick('a damaged campaign in Recently deleted is listed as damaged; the campaign list still works', async (t) => {
    const key = `Broken test-${Date.now()}`;
    const dir = path.join(t.store.trashDir, key);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'campaign.json'), '{ "name": "half writ');
    try {
      const del = t.handle('campaign.deleted');
      t.ok(del.ok && del.list.some((x) => x.key === key && x.broken), 'listed as damaged', del.list);
      const all = t.handle('campaign.list');
      t.ok(all && all.ok && all.campaigns.length > 0, 'the campaign list still works');
    } finally { t.handle('campaign.purge', { key }); fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // J3 (open point): backups are kept by age too: the last 10, one a day for two weeks, one a week for twelve weeks
  area.quick('backups: the last 10, and one a day for two weeks and one a week for three months', async (t) => {
    const B = require('../../backups');
    const D = 864e5; const now = Date.now();
    const all = [];
    for (let d = 0; d < 120; d++) for (let k = 0; k < 3; k++) all.push({ id: `${d}-${k}`, made: now - d * D - k * 3600e3 });
    all.sort((a, b) => b.made - a.made);
    const keep = B.keptOf(all, now);
    const days = (id) => Math.floor((now - all.find((b) => b.id === id).made) / D);
    t.ok(all.slice(0, 10).every((b) => keep.has(b.id)), 'the last 10');
    for (let d = 0; d < 14; d++) t.ok([...keep].some((id) => days(id) === d), `one from ${d} days ago`);
    t.ok([...keep].some((id) => days(id) >= 70), 'one from ten weeks ago', [...keep].map(days));
    t.ok(![...keep].some((id) => days(id) >= 84), 'none older than twelve weeks');
    t.ok(keep.size <= 40, 'not all of them', keep.size);
    t.eq(B.restore(t.store.cur.dir, '../../x'), { ok: false, error: 'That backup is gone.' }, 'a restore takes only a backup\'s own name');
  });

  // J5 (open point): the turn order is kept with the campaign: a running fight comes back after the campaign reopens
  area.quick('a running fight is kept with the campaign and comes back when it opens again', async (t) => {
    const id = t.store.cur.meta.id;
    const mapId = t.state.editMapId;
    t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }, { name: 'Ogre', init: 7 }] });
    t.handle('init.next', {});
    const turn = t.state.init.turn;
    try {
      t.ok(t.store.cur.meta.init && t.store.cur.meta.init.running, 'kept in the campaign');
      await reopen(t, id);
      const I = t.state.init;
      t.ok(I && I.running && I.entries.length === 3 && I.turn === turn, 'the fight, its three and whose turn it is', I);
    } finally { t.handle('init.end', {}); }
    t.ok(!t.store.cur.meta.init, 'an ended fight is gone from the campaign');
  });

  // J6 (open point): Recently deleted lies in Campaigns/.trash (not in .cache, which is "safe to delete"); what was
  // left in .cache/trash moves over
  area.quick('Recently deleted lies in Campaigns/.trash; what was left in .cache/trash moves there', async (t) => {
    t.ok(/[\\/]Campaigns[\\/]\.trash$/.test(t.store.trashDir), 'in the campaigns folder', t.store.trashDir);
    const key = `Old trash test-${Date.now()}`;
    const old = path.join(t.library.root, '.cache', 'trash', key);
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(old, 'campaign.json'), JSON.stringify({ id: 'cOldTrash', name: 'Old trash test', chapters: [] }));
    try {
      t.store.trashFrom = null;
      const del = t.handle('campaign.deleted');
      t.ok(del.list.some((x) => x.key === key), 'listed', del.list);
      t.ok(fs.existsSync(path.join(t.store.trashDir, key)) && !fs.existsSync(old), 'moved over');
    } finally { t.handle('campaign.purge', { key }); fs.rmSync(old, { recursive: true, force: true }); }
  });

  // J8 (open point): Add from PC copies a different file with the same name and size; the very same file is not copied twice
  area.quick('Add from PC: a different file with the same name and size is copied, the same file is not', async (t) => {
    const os = require('os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-j8-'));
    const folder = `Packs/J8 test ${Date.now()}`;
    try {
      const a = path.join(tmp, 'a'); const b = path.join(tmp, 'b');
      fs.mkdirSync(a); fs.mkdirSync(b);
      const png = (n) => { const buf = Buffer.alloc(64, n); buf.write('\x89PNG', 0, 'latin1'); return buf; };
      fs.writeFileSync(path.join(a, 'Same name.png'), png(1));
      fs.writeFileSync(path.join(b, 'Same name.png'), png(2));
      const one = t.library.importFiles([path.join(a, 'Same name.png')], { folder });
      const again = t.library.importFiles([path.join(a, 'Same name.png')], { folder });
      const other = t.library.importFiles([path.join(b, 'Same name.png')], { folder });
      t.eq(path.basename(again[0].path), path.basename(one[0].path), 'the very same file: not copied again');
      t.ok(other[0].path !== one[0].path && /\(2\)/.test(path.basename(other[0].path)), 'a different file, same name and size: copied under a new name', other[0].path);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(path.join(t.library.root, ...folder.split('/')), { recursive: true, force: true }); }
  });

  // Q1 (open point): undo steps are kept within a size: 64 MB a map, 256 MB for all; the maps touched longest ago give first
  area.quick('undo steps stay within a size: per map, and for all maps together', async (t) => {
    const MS = require('../../mapstate');
    const pool = { bytes: 0, list: new Set() };
    const big = 'x'.repeat(4e6); // (about 8 MB a copy: a big baked fog picture)
    const mk = () => ({ layers: [], fog: { mask: big }, light: {}, fx: [], spells: [], weather: {}, draw: [], marks: [], walls: [], areas: [] });
    const hs = []; const maps = [];
    for (let i = 0; i < 6; i++) { hs.push(new MS.History(pool)); maps.push(mk()); }
    for (let i = 0; i < 20; i++) hs[0].before(maps[0], null, 'x');
    t.ok(hs[0].bytes <= MS.HIST_MAP_MAX && hs[0].undo.length >= 5, 'one map: within 64 MB, still several steps', [hs[0].undo.length, hs[0].bytes]);
    for (let k = 1; k < 6; k++) for (let i = 0; i < 12; i++) hs[k].before(maps[k], null, 'x');
    t.ok(pool.bytes <= MS.HIST_POOL_MAX, 'all maps: within 256 MB', pool.bytes);
    t.ok(hs[5].undo.length >= hs[0].undo.length, 'the map touched last kept the most', hs.map((h) => h.undo.length));
    const n = hs[5].undo.length;
    hs[5].step(maps[5], 'undo');
    t.eq([hs[5].undo.length, hs[5].redo.length], [n - 1, 1], 'Undo still works');
    t.ok(Math.abs(pool.bytes - [...pool.list].reduce((a, h) => a + h.bytes, 0)) < 1, 'the sizes add up');
  });

  // T3 (open point): what the release copies to the public repo: never this workshop's private files, never a builder's
  // patch or a self-test probe; and the release notes find this version's What's new lines
  area.quick('the public copy leaves the private files out; the release notes find this version', async (t) => {
    const S = require('../../../scripts/sync-public.js');
    const files = S.released().map((f) => f[0]);
    t.ok(files.length > 100, 'the files of this version', files.length);
    const priv = files.filter((f) => f.split('/').pop() === 'CLAUDE.md' || f.split('/').includes('.claude') || f.startsWith('notes/') || (f.startsWith('.github/') && !f.startsWith('.github/ISSUE_TEMPLATE/') && f !== '.github/workflows/release.yml') || f.startsWith('public/'));
    t.eq(priv, [], 'private files in the public copy');
    // (26 Nov 2026: Issues are on) the public repo's own issue form and security note go along; of workflows only the
    // public build (Beta 3.73, from public/.github/workflows), never the workshop's own
    t.eq(files.filter((f) => f.startsWith('.github/')).sort(), ['.github/ISSUE_TEMPLATE/bug.yml', '.github/ISSUE_TEMPLATE/config.yml', '.github/workflows/release.yml'], 'of .github the issue form and the public build');
    t.ok(files.includes('SECURITY.md'), 'the security note');
    const pub = S.released().find((f) => f[0] === '.github/workflows/release.yml');
    t.ok(pub && /attest-build-provenance/.test(pub[2].toString('utf8')) && !/RELEASES_TOKEN/.test(pub[2].toString('utf8')), 'the public build attests its files and names no workshop secret');
    t.ok(files.includes('README.md') && files.includes('src/main.js'), 'the front page and the app are in it');
    for (const p of ['CLAUDE.md', 'src/x/CLAUDE.md', '.claude/settings.local.json', 'notes/a.md']) t.ok(S.LEAVE_OUT(p), `${p}: left out`);
    for (const p of ['second-x.patch', 'src/tests/areas/zz.js']) t.ok(S.NEVER(p), `${p}: stops the copy`);
    // (the notes script, run as the release runs it: Electron's own Node, as plain Node)
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', '..', '..', 'scripts', 'release-notes.js')], { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    const label = require('../../../package.json').releaseLabel;
    t.ok(r.status === 0 && r.stdout.includes(`## ${label}`) && /\n- \S/.test(r.stdout), `the release notes of ${label}`, (r.stdout || r.stderr || '').slice(0, 160));
  });

  // U3 (open point): a duplicated map gets its own snapshot pictures (it shared the original's, gone with it)
  area.quick('a duplicated map has its own snapshot pictures', async (t) => {
    const mid = t.store.allMapIds()[0];
    const m = t.store.map(mid);
    const dir = path.join(t.store.cur.dir, 'snaps');
    fs.mkdirSync(dir, { recursive: true });
    const name = `qU3test-${Date.now().toString(36)}.jpg`;
    fs.writeFileSync(path.join(dir, name), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const snaps0 = m.snaps;
    m.snaps = [...(m.snaps || []), { id: 'qU3test', name: 'U3 test', thumb: name, data: {} }];
    let copyId = null;
    try {
      const r = t.store.structure('map.duplicate', { id: mid });
      copyId = r.id;
      const s = (t.store.map(copyId).snaps || []).find((x) => x.name === 'U3 test');
      t.ok(s && s.thumb && s.thumb !== name && fs.existsSync(path.join(dir, s.thumb)), 'its own picture file', s);
    } finally {
      m.snaps = snaps0;
      if (copyId) t.handle('map.remove', { id: copyId });
      fs.rmSync(path.join(dir, name), { force: true });
    }
  });

  area.quick('4.0: one map file that cannot be written does not stop the others from being saved', async (t) => {
    const ch = t.store.cur.meta.chapters[0].id; const a = t.handle('map.add', { chapterId: ch, name: 'Locked cellar' }).id; const b = t.handle('map.add', { chapterId: ch, name: 'Free attic' }).id;
    t.store.flush();
    const file = (id) => path.join(t.store.cur.dir, 'maps', `${id}.json`);
    fs.chmodSync(file(a), 0o444); // (as a sync tool or a rights problem: the file cannot be replaced)
    try {
      t.handle('map.rename', { id: a, name: 'Locked cellar 2' }); t.handle('map.rename', { id: b, name: 'Free attic 2' });
      t.handle('note.set', { mapId: a, text: 'one' }); t.store.map(b).testMark = 7; t.store.touch(a); t.store.touch(b);
      t.eq(t.store.flush(), false, 'it is said that one could not be saved');
      t.eq(JSON.parse(fs.readFileSync(file(b), 'utf8')).name, 'Free attic 2', 'the other map is on the disk');
    } finally { fs.chmodSync(file(a), 0o666); }
    t.store.flush();
    t.eq(JSON.parse(fs.readFileSync(file(a), 'utf8')).name, 'Locked cellar 2', 'and once the file can be written again, this one too');
    delete t.store.map(b).testMark;
  }, { allow: /save failed|EPERM/ }); // (the refusal is the check's own)

  area.deep('4.0: the graphics card drops out: both screens come back by themselves, and what the fog hides is never seen on the TV', async (t) => {
    const { BrowserWindow } = require('electron');
    const id = await t.newMap('Graphics (test)', { tv: true }); const s = t.store.map(id).grid.size;
    t.handle('fog.enabled', { mapId: id, enabled: true }); t.handle('fog.base', { mapId: id, base: 'cover' });
    await t.settle(); await t.sleep(1200);
    // the brightest spot of the whole TV: covered all over, it is black
    const top = async () => { const b = (await t.tv().webContents.capturePage()).resize({ width: 96, height: 54 }).toBitmap(); let m = 0; for (let i = 0; i < b.length; i += 4) m = Math.max(m, (b[i] + b[i + 1] + b[i + 2]) / 3); return Math.round(m); };
    const before = await top(); t.ok(before < 40, 'the covered map is dark on the TV', before);
    const w = new BrowserWindow({ show: false }); w.loadURL('chrome://gpucrash').catch(() => {});
    const seen = []; const t0 = Date.now(); let back = 0;
    try {
      while (Date.now() - t0 < 25000 && !(back && Date.now() - back > 1500 && seen.length > 5)) {
        const m = await Promise.race([top(), t.sleep(1200).then(() => null)]).catch(() => null); if (m != null) seen.push(m);
        const on = await Promise.race([t.t('!!(window.__table && window.__table.debug().liveId)'), t.sleep(500).then(() => false)]).catch(() => false);
        if (Date.now() - t0 > 2500 && on && !back) back = Date.now();
        await t.sleep(120);
      }
    } finally { if (!w.isDestroyed()) w.destroy(); }
    t.ok(back, 'the TV shows its map again within 25 s');
    t.ok(seen.length > 3 && Math.max(...seen) <= before + 8, 'the covered map never came through', seen);
    await t.until(() => t.g('window.__tsReady === true && document.body.dataset.screen === "play"').catch(() => false), 15000, 'the GM screen back on the maps');
    t.eq(t.store.map(id).fog.enabled, true, 'the fog is still on');
  }, { ms: 90000, allow: /gone|crash|GPU|reload|graphics|context|not responding|aborted|destroyed/i });

  area.quick('4.0: the place of the library is kept in a file of its own; no login goes in there', async (t) => {
    t.handle('settings', {}); await t.g('window.ts.settings({ fpsWatch: false })'); await t.sleep(200);
    const f = path.join(require('electron').app.getPath('userData'), 'library.json');
    t.ok(fs.existsSync(f), 'library.json is there');
    t.eq(Object.keys(JSON.parse(fs.readFileSync(f, 'utf8'))), ['root'], 'it holds the folder and nothing else');
  });

  // (Glinn 25 Dec 2026) the closed time counted as travelled: the whole ground was days away the next evening
  area.quick('a travelling map halts where it is when the campaign closes; after a crash it lies where it was last saved', async (t) => {
    const Travel = require('../../renderer/travel.js');
    const id = t.store.cur.meta.id; const mid = await t.newMap('On the way (test)');
    try {
      const M = () => t.store.map(mid);
      const boat = t.handle('layer.add', { mapId: mid, path: t.pic('assets'), role: 'asset', x: 5, y: 5, w: 1 }).selected;
      t.handle('travel.layer', { mapId: mid, id: boat, goes: true }); t.handle('travel.own', { mapId: mid, id: boat, own: 60 });
      t.handle('travel.set', { mapId: mid, go: true, dir: 'e', sq: 30 });
      await t.sleep(1200);
      const see = (at) => { const l = M().layers.find((x) => x.id === boat); const o = Travel.tokOff(l, M().travel, M().layers, at); return [Travel.pos(M().travel, at)[0], l.x + o[0], l.y + o[1]]; };
      const file = path.join(t.store.cur.dir, 'maps', `${mid}.json`);
      const a = see(Date.now());
      await reopen(t, id);
      t.eq(M().travel.go, false, 'opened again: it stands');
      const b = see(Date.now()); const later = see(Date.now() + 8 * 3600000);
      t.ok(b[0] >= a[0] && b[0] - a[0] < 3, 'where it was when it closed', [a, b]);
      t.eq(later, b, 'and hours later still there');
      // a crash: the file still says it goes, with a start long ago
      t.handle('campaign.home');
      await t.until(() => t.g(`document.body.dataset.screen === 'home'`), 5000, 'the home screen');
      const j = JSON.parse(fs.readFileSync(file, 'utf8')); const cf = path.join(path.dirname(path.dirname(file)), 'campaign.json');
      const saved = Number(JSON.parse(fs.readFileSync(cf, 'utf8')).updated);
      j.travel.go = true; j.travel.t0 = saved - 10000; fs.writeFileSync(file, JSON.stringify(j));
      const went = Travel.pos(j.travel, saved)[0];
      t.handle('campaign.open', { id }); t.handle('campaign.play');
      await t.until(() => t.g(`document.body.dataset.screen === 'play' && !!Play.state() && !!Play.state().map`), 8000, 'the campaign to open again');
      t.eq(M().travel.go, false, 'after a crash it stands too');
      t.near(see(Date.now())[0], went, 0.05, 'where it was when it was last saved');
    } finally { if (t.store.cur && t.store.map(mid)) t.handle('map.remove', { id: mid }); }
  });
  // (Glinn 25 Dec 2026) a backup that could not be made was only in the log
  area.quick('a backup that cannot be made is said once with its reason, not at every opening; a backup that works again clears it', async (t) => {
    const id = t.store.cur.meta.id;
    const said = []; const gm = t.gm(); const real = gm.webContents.send.bind(gm.webContents);
    gm.webContents.send = (ch, ...a) => { if (ch === 'event' && a[0] && a[0].kind === 'toast' && /backup/i.test(a[0].text)) said.push(a[0].text); return real(ch, ...a); };
    const copy = fs.copyFileSync; const code = { now: 'ENOSPC' };
    const change = (name) => t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name });
    fs.copyFileSync = (a, b, ...r) => { if (code.now && /[\\/]\.backups[\\/]/.test(String(b))) throw Object.assign(new Error('refused by the check'), { code: code.now }); return copy(a, b, ...r); };
    try {
      change('No room 1'); await reopen(t, id);
      t.eq(said, [`No backup of ${t.store.cur.meta.name} could be made: the disk is full`], 'said, with the reason');
      await reopen(t, id);
      t.eq(said.length, 1, 'opened again: not said again');
      code.now = 'EBUSY'; await reopen(t, id);
      t.ok(said.length === 2 && /a file is locked/.test(said[1]), 'another reason is said', said);
      code.now = null; await reopen(t, id);
      code.now = 'ENOSPC'; change('No room 2'); await reopen(t, id);
      t.ok(said.length === 3 && /the disk is full/.test(said[2]), 'after a backup that worked it is said anew', said);
    } finally {
      fs.copyFileSync = copy; gm.webContents.send = real;
      await reopen(t, id);
    }
  }, { allow: /backup failed|refused by the check/ }); // (the refusal is the check's own)
};
