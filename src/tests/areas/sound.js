// Sound: everything the table hears is played by the sound window
'use strict';

module.exports = (area) => {
  area.title('Sound');
  area.before(async (K) => { await K.openDemo(); await K.send(); await K.until(() => K.W().sound, 8000, 'the sound window'); });

  const amb = (d) => (d.tracks || []).find((x) => x.key.startsWith('amb:'));

  // Glinn, 30 Nov 2026: the self-test plays at 20 % (scripts/run-tests.js --volume, TS_TEST_VOLUME): one more step before the
  // speakers in the sound window; the volumes the app sets, and these checks read, stay what they are
  area.quick('the self-test is quiet: what leaves the sound window is turned down to a fifth, the app keeps its own volumes', async (t) => {
    const d = await t.until(async () => { const x = await t.sound(); return x && x.gains && x; }, 6000, 'the sound window');
    t.eq(d.testVolume, Number(process.env.TS_TEST_VOLUME), 'the sound window knows how loud the test may be');
    t.ok(d.testVolume > 0 && d.testVolume <= 0.5, 'and that is quiet', d.testVolume);
    t.eq(await t.g('window.ts.testVolume'), d.testVolume, 'the GM screen knows it too (its previews)');
    t.ok(d.gains.fx > 0.2, 'the effects volume of the app itself is not turned down', d.gains);
  });

  area.quick('the chapter\'s ambience plays once the map is on the TV', async (t) => {
    const d = await t.until(async () => { const x = await t.sound(); const a = amb(x); return x.state === 'running' && a && a.playing && a.t > 0 && x; }, 10000, 'the ambience to play');
    t.eq(d.errors, [], 'errors of the sound window');
  });

  area.quick('Mute fades all table sound out and brings it back', async (t) => {
    const g0 = (await t.sound()).gains.master;
    t.ok(g0 > 0.5, 'sound is on before', g0);
    t.handle('sound.quiet', {});
    await t.until(async () => (await t.sound()).gains.master < 0.05, 6000, 'the sound to fade out');
    t.eq(!!t.state.quiet, true, 'Mute in the app');
    t.handle('sound.quiet', {});
    await t.until(async () => (await t.sound()).gains.master > 0.5, 6000, 'the sound to come back');
  });

  area.quick('a sound from the Soundboard is played on the table', async (t) => {
    const sfx = t.lib('sfx')[0] || t.library.listLibrary().find((x) => /SFX/.test(x.path));
    t.ok(sfx, 'the library has a sound effect');
    const n0 = (await t.sound()).board.length;
    const r = t.handle('sound.play', { path: sfx.path });
    t.ok(r.ok, 'the sound is accepted', r);
    await t.until(async () => (await t.sound()).board.length === n0 + 1, 4000, 'the sound to be played');
  });

  area.quick('a spell with a sound is heard when it is cast', async (t) => {
    t.gm().webContents.focus();
    await t.key('A');
    await t.clickText('#pop .spell-row', 'Fireball');
    const k = t.L().grid.size;
    const n0 = (await t.sound()).spells.length;
    const at = await t.scr(14 * k, 10 * k);
    await t.click(at.x, at.y);
    const d = await t.until(async () => { const x = await t.sound(); return x.spells.length > n0 && x; }, 5000, 'the spell\'s sound');
    t.has(d.spells, 'fire', 'the sounds played for spells');
  });

  area.deep('fight music fades in over the ambience while a fight runs, and out when it ends', async (t) => {
    const music = t.library.listLibrary().find((x) => /Music/.test(x.path) && x.kind === 'audio') || t.library.listLibrary().find((x) => x.kind === 'audio');
    t.ok(music, 'the library has music');
    const ch = t.store.chapterOf(t.L().id);
    const r = t.handle('chapter.fight', { id: ch.id, path: music.path });
    t.ok(r && r.ok !== false, 'fight music is set for the chapter', r);
    t.handle('init.start', { mapId: t.L().id, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }] });
    const d = await t.until(async () => { const x = await t.sound(); const f = (x.tracks || []).find((y) => y.key.startsWith('fight:')); return f && f.playing && x.gains.music < 0.3 && x; }, 8000, 'the fight music to take over');
    t.ok(d.gains.fight > 0.5, 'the fight music is up', d.gains);
    t.handle('init.end', {});
    await t.until(async () => (await t.sound()).gains.music > 0.95, 8000, 'the ambience to come back');
    // (YL34) the chapter also has a Spotify fight mood, but Spotify is not linked: the file still plays
    const sp = t.settings.spotify; const moodsWas = sp && sp.moods;
    if (sp) {
      sp.moods = [...(moodsWas || []), { id: 'yl34-mood', name: 'Fight test', items: [] }]; ch.fightMood = 'yl34-mood';
      t.handle('init.start', { mapId: t.L().id, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }] });
      const f2 = await t.until(async () => { const x = await t.sound(); const f = (x.tracks || []).find((y) => y.key.startsWith('fight:')); return f && f.playing ? f : null; }, 8000, 'the fight file with an unlinked Spotify mood');
      t.ok(!!f2, 'a fight mood without Spotify linked: the chapter\'s file plays');
      t.handle('init.end', {});
      delete ch.fightMood; sp.moods = moodsWas;
      await t.until(async () => (await t.sound()).gains.music > 0.95, 8000, 'the ambience to come back again');
    }
    t.handle('chapter.fight', { id: ch.id, path: null });
  });

  area.deep('while a Soundboard sound plays the ambience dips, and comes back afterwards', async (t) => {
    await t.until(async () => { const a = amb(await t.sound()); return a && a.playing; }, 10000, 'the ambience');
    const sfx = t.lib('sfx')[0] || t.library.listLibrary().find((x) => /SFX/.test(x.path));
    // (the spell cast two checks earlier may still be fading back: wait for it, it failed one run in three here)
    await t.until(async () => (await t.sound()).gains.duck > 0.95, 8000, 'the ambience at full before');
    t.handle('sound.play', { path: sfx.path });
    await t.until(async () => { const d = await t.sound(); return d.ducking || d.gains.duck < 0.9; }, 4000, 'the ambience to dip');
    await t.until(async () => { const d = await t.sound(); return !d.ducking && d.gains.duck > 0.95; }, 20000, 'the ambience to come back');
  }, { ms: 60000 });

  area.deep('a sound placed on the map plays with it, follows its volume and mute, and stops when removed', async (t) => {
    const m = t.L();
    const file = t.library.listLibrary().find((x) => x.kind === 'audio' && /Ambience/.test(x.path) && !(m.layers || []).some((l) => l.path === x.path)) || t.library.listLibrary().find((x) => x.kind === 'audio');
    const keys0 = ((await t.sound()).tracks || []).map((x) => x.key);
    const r = await t.cmd('layer.add', { mapId: m.id, path: file.path, role: 'audio' });
    const id = r.selected;
    const mine = async () => ((await t.sound()).tracks || []).find((x) => !keys0.includes(x.key));
    const tr = await t.until(async () => { const x = await mine(); return x && x.playing && x; }, 8000, 'the map sound to play');
    await t.cmd('layer.update', { mapId: m.id, id, volume: 0.2 });
    await t.until(async () => { const x = await mine(); return x && Math.abs((x.volume ?? x.gain ?? x.vol ?? -1) - 0.2) < 0.06; }, 5000, 'the volume to follow').catch(async (e) => { throw new Error(`${e.message} (the track says ${JSON.stringify(await mine())})`); });
    await t.cmd('layer.remove', { mapId: m.id, id });
    await t.until(async () => { const x = await mine(); return !x || !x.playing; }, 8000, 'the map sound to stop');
    t.ok(tr.key, 'the track has a name', tr);
  });

  // F5 (open point): a sound put into Audio/SFX shows in the Soundboard by itself, and goes again (no Refresh)
  area.quick('the Soundboard follows the Sounds folder: a new file shows by itself, a removed one goes', async (t) => {
    const fs = require('fs'); const path = require('path');
    const src = t.lib('sfx')[0] || t.library.listLibrary().find((x) => /SFX/.test(x.path));
    const dst = path.join(t.library.root, 'Audio', 'SFX', `Watched sound test${path.extname(src.path)}`);
    await t.g(`Play.TB.openPanel('sound')`);
    await t.until(async () => (await t.panels()).some((x) => x.id === 'sound'), 4000, 'the Soundboard');
    t.ok(!(await t.g(`document.querySelector('.fp[data-id="sound"]').textContent`)).includes('Refresh'), 'no Refresh button');
    const has = () => t.g(`document.querySelector('.fp[data-id="sound"]').textContent.includes('Watched sound test')`);
    try {
      fs.copyFileSync(src.path, dst);
      await t.until(has, 6000, 'the new sound in the Soundboard by itself');
      fs.rmSync(dst, { force: true });
      await t.until(async () => !(await has()), 6000, 'the removed sound to go by itself');
    } finally { fs.rmSync(dst, { force: true }); await t.g(`Play.Floats.hide('sound')`); }
  });

  // F6 (open point), 22 Dec 2026 (Glinn: the crowd's and the effects' noises below the preview too, with a small volume
  // slider): a row for each sound of the table that goes on; its speaker mutes it and brings it back
  area.quick('the rows under the preview: each sound on the table with its mute and its volume, the crowd too', async (t) => {
    const m = t.L();
    const rows = () => t.g(`Object.fromEntries([...document.querySelectorAll('#table-ctl .hud-sound:not(.leave)')].map((r) => [r.dataset.hud, { name: r.querySelector('[data-from]').textContent, from: r.querySelector('[data-from]').dataset.from, tip: r.querySelector('[data-from]').dataset.tip, muted: r.classList.contains('muted'), vol: r.querySelector('.hud-vol') && Number(r.querySelector('.hud-vol').value), green: r.classList.contains('c-green') }]))`);
    const has = (k, ok = () => true, what = k) => t.until(async () => { const r = (await rows())[k]; return r && ok(r) && r; }, 6000, what);
    const press = (k) => t.g(`document.querySelector('#table-ctl .hud-row[data-hud="${k}"] .icon-btn').click()`);
    // the slider, moved as by hand: a few steps, then let go
    const slide = (k, v) => t.g(`(async () => { const i = document.querySelector('#table-ctl .hud-row[data-hud="${k}"] .hud-vol'); window.__sl = i; for (const x of [0.9, 0.5, ${v}]) { i.value = x; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 60)); } i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const ch = t.store.chapterOf(m.id); const before = ch && ch.ambience ? ch.ambience.volume : null;
    if (ch && ch.ambience) {
      const r = await has('snd:chapter', undefined, 'the chapter\'s ambience in a row');
      t.ok(r.name === ch.ambience.name && r.from === 'chapter' && /chapter's ambience/.test(r.tip) && r.green && !r.muted && Math.abs(r.vol - (ch.ambience.volume ?? 0.5)) < 0.011, 'its name, its volume, green', r);
      await press('snd:chapter'); // (YL20: silenced for this session, the chapter keeps it)
      await t.until(() => !!(t.state.chMuted || {})[ch.id], 3000, 'its speaker silences it');
      await has('snd:chapter', (x) => x.muted, 'the row stays, muted');
      t.ok(!!t.store.chapterOf(m.id).ambience, 'the ambience stays in the chapter');
      await press('snd:chapter');
      await has('snd:chapter', (x) => !x.muted, 'and brings it back');
      await slide('snd:chapter', 0.3);
      await t.until(() => Math.abs(t.store.chapterOf(m.id).ambience.volume - 0.3) < 0.001, 3000, 'its slider sets its volume');
    }
    const file = t.library.listLibrary().find((x) => x.kind === 'audio' && /Ambience/.test(x.path) && !(m.layers || []).some((l) => l.path === x.path)) || t.library.listLibrary().find((x) => x.kind === 'audio');
    const id = (await t.cmd('layer.add', { mapId: m.id, path: file.path, role: 'audio' })).selected; const k = `snd:m:${id}`;
    await t.cmd('fx.add', { mapId: m.id, preset: 'crowd', x: 5, y: 5, kind: 'region' });
    try {
      await has(k, (x) => x.from === 'map' && !x.muted, 'the map\'s sound in a row');
      if (ch && ch.ambience) t.ok(!(await rows())['snd:chapter'], 'the map\'s own sound takes the ambience\'s place');
      await slide(k, 0.25);
      await t.until(() => (t.L().layers.find((l) => l.id === id) || {}).volume === 0.25, 3000, 'its slider sets its volume');
      await t.sleep(700);
      t.eq([(await rows())[k].vol, await t.g(`window.__sl === document.querySelector('#table-ctl .hud-row[data-hud="${k}"] .hud-vol')`)], [0.25, true], 'the slider stays the same one, where it was let go');
      await t.cmd('layer.update', { mapId: m.id, id, volume: 0.8 });
      await has(k, (x) => x.vol === 0.8, 'a volume set elsewhere shows in the row');
      await press(k);
      await t.until(() => (t.L().layers.find((l) => l.id === id) || {}).muted === true, 4000, 'its speaker mutes it');
      await has(k, (x) => x.muted, 'its row stays, muted');
      if (ch && ch.ambience && !ch.ambience.missing) await has('snd:chapter', undefined, '(YL19) the map\'s sound muted: the chapter\'s ambience comes back');
      // the crowd's murmur
      const c = await has('snd:crowd', undefined, 'the crowd in a row');
      t.eq([c.name, c.vol, c.muted], ['Crowd', 1, false], 'the crowd, at its full volume');
      await slide('snd:crowd', 0.4);
      await t.until(() => ((t.L().murmur || {}).crowd || {}).vol === 0.4, 3000, 'the crowd\'s slider');
      await press('snd:crowd');
      await t.until(() => ((t.L().murmur || {}).crowd || {}).muted === true, 3000, 'the crowd\'s speaker');
      await has('snd:crowd', (x) => x.muted, 'muted');
      // the big Mute: every row says so
      await t.cmd('sound.quiet', { on: true });
      await t.until(async () => Object.values(await rows()).every((x) => x.muted), 3000, 'all muted');
      await t.cmd('sound.quiet', { on: false });
    } finally {
      await t.cmd('sound.quiet', { on: false });
      await t.cmd('layer.remove', { mapId: m.id, id });
      for (const f of t.L().fx.filter((x) => x.preset === 'crowd')) await t.cmd('fx.remove', { mapId: m.id, id: f.id });
      if (ch && ch.ambience) await t.cmd('chapter.ambience', { id: ch.id, volume: before });
    }
    await t.until(async () => !(await rows())['snd:crowd'], 4000, 'no crowd: no row');
  });

  // YL5: the sound window says a chosen speaker is not connected: a red row under the preview says so, with Test, as long as it lasts
  area.quick('a lost speaker shows as a red row under the preview while it lasts', async (t) => {
    const tell = (music) => t.W().sound.webContents.executeJavaScript(`window.ts.soundEvent({ kind: 'device', lost: { music: ${music}, fx: false } })`);
    const row = () => t.g(`(() => { const r = document.querySelector('#table-ctl .hud-lost'); return r && !r.classList.contains('leave') ? { red: r.classList.contains('c-red'), test: [...r.querySelectorAll('button')].some((b) => b.textContent === 'Test') } : null; })()`);
    try {
      await tell(true);
      const r = await t.until(row, 4000, 'the red row');
      t.ok(r.red && r.test, 'red, with Test', r);
    } finally { await tell(false); }
    await t.until(async () => !(await row()), 4000, 'the row goes when the speaker is back');
  });

  // YL4: while another map is open, the Ambience panel has a card for the map on the table: its sound mutes from there
  area.quick('Ambience reaches the table\'s sound while another map is open', async (t) => {
    const m = t.L();
    const file = t.library.listLibrary().find((x) => x.kind === 'audio' && /Ambience/.test(x.path) && !(m.layers || []).some((l) => l.path === x.path)) || t.library.listLibrary().find((x) => x.kind === 'audio');
    const id = (await t.cmd('layer.add', { mapId: m.id, path: file.path, role: 'audio' })).selected;
    const other = t.store.allMapIds().find((x) => x !== m.id);
    try {
      t.handle('edit.open', { id: other });
      await t.until(() => t.g(`Play.state().map && Play.state().map.id === ${JSON.stringify(other)}`), 5000, 'the other map open');
      await t.g(`Play.openPop('sound')`);
      const card = `document.querySelector('#pop .snd-card[data-v="table"]')`;
      await t.until(() => t.g(`!!(${card} && !${card}.hidden && ${card}.querySelector('.icon-btn[aria-label^="Mute"]'))`), 4000, 'the card for the table\'s map with its sound');
      await t.g(`${card}.querySelector('.icon-btn[aria-label^="Mute"]').click()`);
      await t.until(() => (t.L().layers.find((l) => l.id === id) || {}).muted === true, 4000, 'its mute reaches the table\'s map');
    } finally {
      await t.g(`Play.closePop()`);
      await t.cmd('layer.remove', { mapId: m.id, id });
      t.handle('edit.open', { id: m.id });
      await t.until(() => t.g(`Play.state().map && Play.state().map.id === ${JSON.stringify(m.id)}`), 5000, 'back on the map on the table');
    }
  });

  area.deep('the ambience\'s volume slider is heard: quieter in the sound window', async (t) => {
    const ch = t.store.chapterOf(t.L().id);
    const v0 = ch.ambience.volume;
    const read = async () => { const a = amb(await t.sound()); return a && (a.volume ?? a.gain ?? a.vol); };
    await t.cmd('chapter.ambience', { id: ch.id, volume: 0.1 });
    await t.until(async () => Math.abs((await read()) - 0.1) < 0.06, 6000, 'the ambience to get quieter').catch(async (e) => { throw new Error(`${e.message} (the track says ${JSON.stringify(amb(await t.sound()))})`); });
    await t.cmd('chapter.ambience', { id: ch.id, volume: v0 });
  });
  // I8 (Glinn): Soundboard pads. Files named alike with a number are one pad that plays one of them at random, never
  // the same twice in a row; Loop plays on until the pad is clicked again; each pad has its own volume
  area.quick('Soundboard pads: numbered files are one pad, one at random; Loop plays on until clicked again; its own volume', async (t) => {
    const fs = require('fs'); const path = require('path');
    const src = t.lib('sfx')[0] || t.library.listLibrary().find((x) => /SFX/.test(x.path));
    const dir = path.join(t.library.root, 'Audio', 'SFX');
    const made = [1, 2, 3].map((i) => path.join(dir, `Pad test hit ${i}${path.extname(src.path)}`));
    const pad = `Play.TB.boardPads().find((p) => p.name === 'Pad test hit')`;
    let key = null;
    try {
      for (const f of made) fs.copyFileSync(src.path, f);
      await t.g(`Play.TB.openPanel('sound')`);
      await t.until(() => t.g(`[...document.querySelectorAll('.fp[data-id="sound"] .pad b')].some((b) => b.textContent === 'Pad test hit')`), 6000, 'one pad for the three files');
      key = await t.g(`${pad}.key`);
      t.eq(await t.g(`${pad}.files.length`), 3, 'with its three files');
      // (YR17) a file starred in the Library leaves the pad unstarred (its Ctrl Shift numbers stay); the pad's own star stars no file
      await t.until(() => t.settings.padStarsKept, 3000, 'the pads keep their own stars');
      await t.g(`(async () => { await ts.library('fav', { path: ${JSON.stringify(made[1])}, on: true }); await Play.TB.loadLib(true); })()`);
      t.ok(!(await t.g(`${pad}.fav`)), 'a file starred in the Library does not star its pad');
      await t.g(`ts.library('fav', { path: ${JSON.stringify(made[1])}, on: false })`);
      await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(key)}, pad: { star: true } } })`);
      await t.until(() => ((t.settings.soundPads || {})[key] || {}).star, 3000, 'the pad star is kept');
      await t.g(`Play.TB.loadLib(true)`);
      t.ok(await t.g(`${pad}.fav && ${pad}.files.every((f) => !f.fav)`), 'the pad is starred, its files are not');
      // (YL33) a pad starred later gets the next number, even when it comes first in the library
      const other = await t.g(`(Play.TB.boardPads().find((p) => p.key !== ${JSON.stringify(key)}) || {}).key || null`);
      if (other) {
        const was = (t.settings.soundPads || {})[other] || null;
        await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(key)}, pad: { star: true, at: 1000 } } })`);
        await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(other)}, pad: { star: true, at: 2000 } } })`);
        await t.until(() => ((t.settings.soundPads || {})[other] || {}).at === 2000, 3000, 'the second star is kept');
        await t.g(`Play.TB.loadLib(true)`);
        const order = await t.until(() => t.g(`(() => { const k = Play.TB.starredPads().map((p) => p.key); return k.includes(${JSON.stringify(other)}) ? k : null; })()`), 3000, 'both starred');
        t.ok(order.indexOf(key) < order.indexOf(other), 'the pad starred first keeps the lower Ctrl Shift number', order);
        await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(other)}, pad: ${JSON.stringify(was)} } })`);
      }
      await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(key)}, pad: null } })`);
      await t.until(() => !((t.settings.soundPads || {})[key] || {}).star, 3000, 'unstarred');
      // (YL6) its ⋯ opens the same sheet as a right-click, and does not play it
      const nb = t.state.board.length;
      await t.g(`[...document.querySelectorAll('.fp[data-id="sound"] .pad')].find((x) => x.dataset.key === ${JSON.stringify(key)}).querySelector('.pad-more').click()`);
      await t.until(() => t.g(`!!document.querySelector('.pad-sheet')`), 3000, 'the ⋯ opens the pad\'s sheet');
      t.eq(t.state.board.length, nb, 'and plays nothing');
      await t.g(`Play.TB.closeSoundSheet()`);
      const played = [];
      for (let i = 0; i < 3; i++) { await t.g(`Play.TB.playPad(${pad}, null, ${i > 0})`); await t.until(() => t.state.board.filter((b) => b.key === key).length === i + 1, 3000, 'it plays'); played.push(t.state.board.filter((b) => b.key === key).pop().path); } // (YL16: again on top, as Shift + click)
      t.ok(played[0] !== played[1] && played[1] !== played[2], 'never the same file twice in a row', played.map((x) => path.basename(x)));
      // (YL16) a plain click on a pad still playing once stops it
      await t.g(`Play.TB.playPad(${pad})`);
      await t.until(() => !t.state.board.some((b) => b.key === key), 3000, 'a click on a playing pad stops it');
      await t.cmd('sound.stop');
      await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(key)}, pad: { loop: true, vol: 0.5 } } })`);
      await t.until(() => ((t.settings.soundPads || {})[key] || {}).loop, 3000, 'Loop kept');
      await t.until(() => t.g(`!!((Play.state().settings.soundPads || {})[${JSON.stringify(key)}] || {}).loop`), 3000, 'the GM screen knows it loops');
      await t.g(`Play.TB.playPad(${pad})`);
      await t.until(async () => (await t.sound()).boardNow.some((b) => b.key === key && b.loop), 4000, 'it loops on the table');
      const vol = (await t.sound()).boardNow.find((b) => b.key === key && b.loop).vol; // (not one still fading out from Stop all)
      t.ok(Math.abs(vol - (t.settings.boardVolume ?? 0.8) * 0.5) < 0.03, 'at its own volume (half of the Soundboard\'s)', vol);
      await t.until(() => t.g(`[...document.querySelectorAll('.fp[data-id="sound"] .pad')].some((x) => x.dataset.key === ${JSON.stringify(key)} && x.classList.contains('on'))`), 3000, 'its pad shows it plays');
      // (YL9) its volume moved while it loops is heard at once; 25 once-clicks later the loop is still known
      await t.cmd('sound.vol', { key, vol: 1 });
      await t.until(async () => { const b = (await t.sound()).boardNow.find((x) => x.key === key && x.loop); return b && Math.abs(b.vol - (t.settings.boardVolume ?? 0.8)) < 0.03; }, 3000, 'the playing loop follows its volume');
      for (let i = 0; i < 25; i++) await t.cmd('sound.play', { path: made[0], key: 'yl9-once', vol: 0 });
      t.ok(t.state.board.some((b) => b.key === key && b.loop), 'after 25 once-clicks the loop is still lit and stoppable');
      await t.cmd('sound.stopone', { key: 'yl9-once' });
      // (YL2) the loop is named under the preview and the Soundboard tile is live; (YL1) its hotbar slot is lit and stops it, and starts it looping again
      await t.until(() => t.g(`!!document.querySelector('#table-ctl .hud-loops')`), 3000, 'a row under the preview names the loop');
      t.ok(await t.g(`Play.TB.running('sound')`), 'the Soundboard tile shows it runs');
      const hot = `{ kind: 'sound', ref: { pad: ${JSON.stringify(key)}, path: ${JSON.stringify(made[0])}, kind: 'audio', cat: 'sounds' }, label: 'Pad test hit' }`;
      t.ok(await t.g(`Play.hotLive(${hot})`), 'its hotbar slot is lit');
      await t.g(`Play.hotRun(${hot})`);
      await t.until(async () => !(await t.sound()).boardNow.some((b) => b.key === key && b.loop), 4000, 'the hotbar slot stops the loop');
      await t.until(() => t.g(`!document.querySelector('#table-ctl .hud-loops')`), 3000, 'the loops row goes');
      await t.g(`Play.hotRun(${hot})`);
      await t.until(async () => (await t.sound()).boardNow.some((b) => b.key === key && b.loop), 4000, 'the hotbar slot loops it as the pad does');
      // (Glinn: set back to Once while it loops, a click still stops it)
      await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(key)}, pad: { vol: 0.5 } } })`);
      await t.until(() => !((t.settings.soundPads || {})[key] || {}).loop, 3000, 'back to Once');
      await t.sleep(200);
      await t.g(`Play.TB.playPad(${pad})`);
      await t.until(async () => !(await t.sound()).boardNow.some((b) => b.key === key), 4000, 'a click stops the loop, also once it is set back to Once');
      t.ok(!t.state.board.some((b) => b.key === key), 'and its pad knows');
    } finally {
      for (const f of made) fs.rmSync(f, { force: true });
      if (key) await t.g(`ts.settings({ soundPad: { key: ${JSON.stringify(key)}, pad: null } })`);
      await t.cmd('sound.stop');
      await t.g(`Play.Floats.hide('sound')`);
    }
  });
  // (Glinn) Dread's sound loops while Dread is on and stops with it
  area.quick('the sound of Dread loops while it is on and stops with it', async (t) => {
    await t.cmd('moment.stop', {});
    await t.cmd('moment.play', { id: 'dread' });
    await t.until(async () => (await t.sound()).boardNow.some((b) => /^mo:/.test(b.key || '') && b.loop), 4000, 'its sound, looping');
    await t.cmd('moment.stop', {});
    await t.until(async () => !(await t.sound()).boardNow.some((b) => /^mo:/.test(b.key || '')), 4000, 'it stops with Dread');
    // (bug hunt MA3, 30 Nov 2026) it also stops when six later effects push Dread out, and when the GM goes Home
    const loops = async () => (await t.sound()).boardNow.some((b) => /^mo:/.test(b.key || '') && b.loop);
    await t.cmd('moment.play', { id: 'dread' });
    await t.until(loops, 4000, 'Dread\'s sound again');
    for (const id of ['gas', 'frost', 'madness', 'timestop', 'lightsout', 'nat20']) t.handle('moment.play', { id, sound: false, toggle: false }); // (at once: six may play. YG13: a short burst goes before a lasting one, so it takes the five other lasting effects and one more to push Dread out)
    t.ok(!t.state.moments.some((m) => m.id === 'dread' && !m.stop), 'six later effects: Dread is no longer among the effects'); // (YG13: it fades out, stopped, as it always does)
    await t.until(async () => !(await loops()), 4000, 'its sound stops with it');
    await t.sleep(1200);
    await t.cmd('moment.stop', {});
    await t.cmd('moment.play', { id: 'dread' });
    await t.until(loops, 4000, 'Dread\'s sound once more');
    t.store.flush();
    t.handle('campaign.home');
    await t.until(async () => !(await loops()), 4000, 'Home: its sound stops');
    await t.openDemo();
  });


  // a stand-in for Spotify's servers, and the app linked to it: on() is the song that plays, null when it is silent
  async function fakeSpotify(t) {
    const http = require('http'); const { REDIRECT } = require('../../spotify');
    const env0 = {}; let on = null; let last = null; const starts = [];
    const dev = { id: 'd1', name: 'Test speaker', type: 'Computer', is_active: true, volume_percent: 50, supports_volume: true };
    const srv = http.createServer((req, res) => {
      let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
        const p = req.url.split('?')[0]; const say = (o) => { res.writeHead(o ? 200 : 204, { 'Content-Type': 'application/json' }); res.end(o ? JSON.stringify(o) : undefined); };
        if (p === '/api/token') return say({ access_token: 'a', refresh_token: 'r', expires_in: 3600 });
        if (p === '/v1/me') return say({ id: 'tester', display_name: 'Tester' });
        if (p === '/v1/me/player/devices') return say({ devices: [dev] });
        if (p === '/v1/me/player/play') { const j = body ? JSON.parse(body) : {}; on = last = (j.uris && j.uris[0]) || last; starts.push(on); return say(null); }
        if (p === '/v1/me/player/pause') { on = null; return say(null); }
        if (p === '/v1/me/player' && req.method === 'GET') return say({ is_playing: !!on, item: last ? { name: last, uri: last } : null, device: dev });
        return say(null);
      });
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    for (const k of ['TS_SPOTIFY_ACCOUNTS', 'TS_SPOTIFY_API']) { env0[k] = process.env[k]; process.env[k] = `http://127.0.0.1:${srv.address().port}`; }
    const sp = t.settings.spotify; const moodsWas = sp.moods;
    const end = async () => {
      await t.g(`ts.spotify('unlink')`); t.settings.spotify.moods = moodsWas;
      for (const k of Object.keys(env0)) if (env0[k] === undefined) delete process.env[k]; else process.env[k] = env0[k];
      if (srv.closeAllConnections) srv.closeAllConnections();
      await new Promise((r) => srv.close(r));
    };
    try {
      const r = await t.g(`ts.spotify('link', { clientId: '${'0'.repeat(32)}' })`);
      t.ok(r && r.url, 'linking begins', r);
      await fetch(`${REDIRECT}?code=x&state=${new URL(r.url).searchParams.get('state')}`).then((x) => x.text());
      await t.until(() => t.g(`!!(Play.state().spotify || {}).linked`), 5000, 'linked to the stand-in');
      sp.moods = [...(moodsWas || []), ...['calm', 'fighta', 'fightb'].map((id) => ({ id, name: id, items: [{ uri: `spotify:track:${id}`, kind: 'track', name: id }] }))];
    } catch (e) { await end(); throw e; }
    return { on: () => (on ? on.split(':').pop() : null), starts, end };
  }
  const fighters = [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }];

  // (Glinn 25 Dec 2026) the table goes to a map of another chapter in a fight: that chapter's Spotify mood takes over
  area.quick('Spotify in a fight: another chapter\'s map brings its fight mood, the mood from before comes back at the end', async (t) => {
    await t.openDemo(); await t.send();
    const S = await fakeSpotify(t); const a = t.L(); const chA = t.store.chapterOf(a.id); const wasA = chA.fightMood;
    const chB = t.handle('chapter.add', { name: 'Fight mood test' }).id; const b = t.handle('map.add', { chapterId: chB, name: 'Fight mood map' }).id;
    const is = (id, what) => t.until(() => S.on() === id, 6000, what);
    try {
      t.handle('edit.open', { id: a.id });
      await t.cmd('chapter.fight', { id: chA.id, mood: 'fighta' }); await t.cmd('chapter.fight', { id: chB, mood: 'fightb' });
      await t.g(`ts.spotify('play', { mood: 'calm' })`);
      await is('calm', 'a calm mood');
      await t.until(() => t.g(`((Play.state().spotify || {}).now || {}).playing === true`), 5000, 'the app knows it plays');
      t.handle('init.start', { mapId: a.id, list: fighters });
      await is('fighta', 'the fight\'s mood');
      t.handle('table.send', { id: b });
      await is('fightb', 'the other chapter\'s mood');
      const n = S.starts.length;
      await t.cmd('chapter.fight', { id: chA.id, mood: 'fightb' });
      t.handle('table.send', { id: a.id });
      await t.sleep(900);
      t.eq([S.on(), S.starts.length], ['fightb', n], 'back on a map with the same mood: it plays on, no new start');
      t.handle('init.end', {});
      await is('calm', 'the fight is over: the calm mood again');
    } finally {
      t.handle('init.end', {});
      await t.cmd('chapter.fight', { id: chA.id, mood: wasA || null });
      await t.send(a.id); t.handle('edit.open', { id: a.id });
      t.handle('map.remove', { id: b }); t.handle('chapter.remove', { id: chB });
      await S.end();
    }
  }, { ms: 60000 });

  // (Glinn 25 Dec 2026) music that starts by itself while the table is muted waits for Unmute
  area.quick('Spotify and Mute: a fight\'s mood waits for Unmute, and is forgotten when the fight is over; one clicked by hand plays at once', async (t) => {
    await t.openDemo(); await t.send();
    const S = await fakeSpotify(t); const m = t.L(); const ch = t.store.chapterOf(m.id); const was = ch.fightMood; let trig = null;
    const is = (id, what) => t.until(() => S.on() === id, 6000, what);
    try {
      await t.cmd('chapter.fight', { id: ch.id, mood: 'fighta' });
      await t.g(`ts.spotify('play', { mood: 'calm' })`);
      await is('calm', 'a calm mood');
      await t.cmd('sound.quiet', { on: true });
      await is(null, 'Mute: silent');
      t.handle('init.start', { mapId: m.id, list: fighters });
      await t.sleep(900);
      t.eq(S.on(), null, 'the fight begins: still silent');
      t.handle('init.end', {}); await t.settle();
      await t.cmd('sound.quiet', { on: false });
      await is('calm', 'over before Unmute: the calm mood plays on');
      await t.cmd('sound.quiet', { on: true });
      await is(null, 'Mute again');
      t.handle('init.start', { mapId: m.id, list: fighters }); await t.settle();
      await t.cmd('sound.quiet', { on: false });
      await is('fighta', 'Unmute: the fight\'s mood');
      await t.cmd('sound.quiet', { on: true });
      await is(null, 'muted in the fight');
      await t.g(`ts.spotify('play', { mood: 'calm' })`);
      await is('calm', 'clicked by hand: at once');
      // (review 25 Dec 2026) a trigger taken back before Unmute: its mood goes, what waited before it waits again
      t.handle('init.end', {}); await t.settle();
      trig = t.handle('trigger.add', { mapId: m.id, name: 'Mood (test)' }).selected; t.handle('trigger.update', { mapId: m.id, id: trig, steps: [{ kind: 'spotify', mood: 'fightb' }] }); await t.settle();
      const click = async () => { const r = await t.cmd('trigger.run', { mapId: m.id, id: trig }); await t.settle(); return r; };
      await t.cmd('sound.quiet', { on: false }); await t.cmd('sound.quiet', { on: true }); await is(null, 'muted');
      const back = async (r) => { t.ok(r.undo, 'it can be taken back', r); await t.cmd(r.undo.type, r.undo.payload); await t.settle(); };
      const r1 = await click(); t.handle('init.start', { mapId: m.id, list: fighters }); await t.settle();
      await back(r1); t.handle('init.end', {}); await t.settle();
      await t.cmd('sound.quiet', { on: false }); await is('calm', 'a fight came on top of it: the calm mood, not the trigger\'s');
      await t.cmd('sound.quiet', { on: true }); await is(null, 'muted');
      t.handle('init.start', { mapId: m.id, list: fighters }); await t.settle();
      await back(await click());
      await t.cmd('sound.quiet', { on: false }); await is('fighta', 'the fight\'s mood waits again');
      // two runs taken back, the first one first: neither comes back
      await t.cmd('sound.quiet', { on: true }); await is(null, 'muted'); t.handle('init.end', {}); await t.settle();
      const [x1, x2] = [await click(), await click()]; await back(x1); await back(x2);
      await t.cmd('sound.quiet', { on: false }); await is('calm', 'both taken back: the calm mood');
    } finally {
      if (trig) t.handle('trigger.remove', { mapId: m.id, id: trig });
      t.handle('init.end', {}); await t.settle();
      await t.cmd('sound.quiet', { on: false });
      await t.cmd('chapter.fight', { id: ch.id, mood: was || null });
      await S.end();
    }
  }, { ms: 60000 });
};
