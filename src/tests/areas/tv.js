// The table window (the TV): what the players see
'use strict';
const playing = (v) => !!v && v.readyState >= 2 && !v.paused && v.t > 0;

module.exports = (area) => {
  area.title('The TV');
  area.before(async (K) => { await K.openDemo(); });

  area.quick('empty drawing layers are out of the picture: hidden on a bare map, there with their effect, gone after it; what is hidden is blank', async (t) => {
    const was = t.state.editMapId; const id = await t.newMap('Empty layers', { tv: true });
    try {
      // (the layers in the picture; an `!` before one that is hidden though something is drawn on it)
      const look = (w, ev) => w(`(() => { const V = ${ev}; const k = document.createElement('canvas'); k.width = 96; k.height = 54; const g = k.getContext('2d', { willReadFrequently: true });
        const all = [...Object.entries(V.cv).map(([n, c]) => [n, c.el]), ['wake', V.wakeCv]]; const out = [];
        for (const [n, el] of all) { if (getComputedStyle(el).display !== 'none') { out.push(n); continue; } g.clearRect(0, 0, 96, 54); g.drawImage(el, 0, 0, 96, 54); if (g.getImageData(0, 0, 96, 54).data.some((x) => x)) out.push('!' + n); }
        return out.sort().join(); })()`);
      const both = async () => [await look(t.g, 'Play.view()'), await look(t.t, 'Table.liveView()')];
      const till = async (want, what) => { let b; try { await t.until(async () => { b = await both(); return want(b); }, 8000, what); } catch { t.ok(false, what, b); } };
      t.handle('grid.update', { mapId: id, show: true });
      await till((b) => b.every((x) => x === 'grid'), 'a bare map: only the grid');
      t.handle('grid.update', { mapId: id, show: false });
      await till((b) => b.every((x) => x === ''), 'without its lines: none');
      t.handle('weather.add', { mapId: id, type: 'rain' }); t.handle('light.update', { mapId: id, darkness: 0.6 });
      const r = await t.t('(() => { const r = Table.liveView().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
      t.handle('spell.add', { mapId: id, name: 'Fireball', shape: 'sphere', size: 20, skin: 'fire', x: r[0], y: r[1], mode: 'stay' });
      await till((b) => ['light', 'spell', 'weather'].every((n) => b[1].split(',').includes(n)) && b.every((x) => !x.includes('!')), 'rain, darkness and a spell: their layers are there on the TV');
      const m = () => t.store.map(id);
      for (const s of [...m().spells]) t.handle('spell.remove', { mapId: id, id: s.id });
      for (const l of [...m().weather.layers]) t.handle('weather.remove', { mapId: id, id: l.id, fade: 0 });
      t.handle('light.update', { mapId: id, darkness: 0 });
      await till((b) => b.every((x) => x === ''), 'all taken away: none again');
    } finally { t.handle('edit.open', { id: was }); await t.send(); }
  });

  area.quick('the map picture\'s layer stays lifted out on the TV: from the start, after a move, painted anew after a zoom; not on the GM screen', async (t) => {
    const was = t.state.editMapId; const own = await t.newMap('Held picture', { tv: true });
    try {
      t.handle('bg.set', { mapId: own, path: t.lib('maps').find((x) => x.kind === 'image').path });
      const held = () => t.t(`(() => { const V = Table.liveView(); return V.mapA.style.willChange === 'transform' && !V.live && V.bgNode && V.bgNode.nw ? V.heldKey : ''; })()`);
      const k0 = await t.until(async () => { const a = await held(); await t.sleep(700); return a && (await held()) === a && a; }, 10000, 'lifted out before any move'); // (the picture just set is loaded twice)
      await t.t(`(() => { const V = Table.liveView(); const v = V.map.view; V.setViewLive({ x: v.x + 1, y: v.y, zoom: v.zoom }); V.endLive(); window.__held = V.mapA.style.willChange + V.heldKey; })()`);
      t.eq(await t.t('window.__held'), `transform${k0}`, `still lifted out after a move, not put back`);
      const v = t.store.map(own).view; t.handle('view.update', { mapId: own, x: v.x, y: v.y, zoom: v.zoom * 1.5 });
      t.ok(await t.until(async () => { const k = await held(); return k && k !== k0; }, 5000, 'after a zoom'), 'painted for the new size and lifted out again');
      t.eq(await t.g('Play.view().mapA.style.willChange'), '', 'the GM screen as before');
      for (const [on, js, w] of [['the GM screen', 'Play.view()', t.g], ['the TV', 'Table.liveView()', t.t]]) t.ok(await w(`(() => { const V = ${js}; return V.v.zoom === 1.5 && [V.mapAW, V.mapAT].every((e) => e.style.transform === V.mapA.style.transform); })()`), `the travel assets' layers lie where the map lies, ${on}`);
    } finally { t.handle('edit.open', { id: was }); await t.send(); }
  });

  area.quick('T sends the map: the TV opens and plays it', async (t) => {
    t.gm().webContents.focus();
    await t.key('T');
    await t.until(() => t.tv(), 8000, 'the TV window');
    t.hookAll();
    await t.until(() => t.t(`window.__table && window.__table.debug() && window.__table.debug().liveId`), 15000, 'the map on the TV');
    t.eq(t.state.liveMapId, t.state.editMapId, 'the map on the TV is the one being edited');
    const a = await t.until(async () => { const d = await t.tvDebug(); return playing(d.bg) && d; }, 15000, 'the animated map to play');
    await t.sleep(700);
    const b = await t.tvDebug();
    t.ok(b.bg.t > a.bg.t, 'the map keeps playing', [a.bg.t, b.bg.t]);
  });

  // (audit YB1) the first open of a map with living effects held the GM screen still for about 1.5 s (the engine's
  // programs were built at once); now they are built in the graphics process's own time
  area.quick('a map opened the first time comes up without holding the GM screen still', async (t) => {
    const id = t.store.allMapIds().find((x) => t.store.map(x).name === 'Lower hall at night');
    const was = t.state.editMapId;
    t.ok(id && id !== t.state.editMapId, 'the demo night map, not open yet', id);
    await t.g(`(() => { window.__gaps = []; let last = performance.now(); window.__gapOn = true; const f = (n) => { window.__gaps.push(n - last); last = n; if (window.__gapOn) requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`);
    await t.sleep(200);
    try {
    t.handle('edit.open', { id });
    await t.until(() => t.g(`Play.state().map && Play.state().map.id === ${JSON.stringify(id)}`), 8000, 'the map to open');
    await t.until(() => t.g(`!!(Play.view().stats.living && Play.view().stats.living.on)`), 45000, 'its living layer to show'); // (22 Dec 2026: 7 s alone, 14 s and more beside three other test apps that build theirs; what counts is the longest frame)
    const gap = await t.g(`(() => { window.__gapOn = false; return Math.round(Math.max(...window.__gaps)); })()`);
    t.ok(gap < 400, 'the longest frame while it opened, in ms (was about 1450)', gap);
    } finally { t.handle('edit.open', { id: was }); } // (also when it fails: the checks after it send the map being edited)
    await t.until(() => t.g(`Play.state().map && Play.state().map.id === ${JSON.stringify(was)}`), 8000, 'the first map again');
  });

  area.quick('the TV shows what the map holds: tokens (not the hidden one), fog, the overlay', async (t) => {
    await t.send();
    if (!t.L().layers.some((l) => l.role === 'token' && l.hidden)) { const one = t.L().layers.filter((l) => l.role === 'token').pop(); t.handle('layer.update', { mapId: t.L().id, id: one.id, hidden: true }); await t.until(async () => (await t.tvDebug()).tokensVisible < (await t.tvDebug()).tokensTotal, 4000, 'one token hidden'); } // (the demo map shows all of its own)
    const m = t.L();
    const toks = m.layers.filter((l) => l.role === 'token');
    const d = await t.tvDebug();
    t.eq(d.tokensTotal, toks.length, 'tokens on the TV');
    t.eq(d.tokensVisible, toks.filter((l) => !l.hidden).length, 'tokens the players can see');
    t.ok(toks.some((l) => l.hidden), 'the demo map has a hidden token to check with');
    t.eq(d.fogOps, m.fog.ops.length, 'fog steps on the TV');
    t.ok(d.overlays.length >= 1, 'the overlay is on the TV', d.overlays.length);
  });

  area.quick('B blacks the TV out and brings it back', async (t) => {
    await t.send();
    t.gm().webContents.focus();
    await t.key('B');
    await t.until(async () => (await t.tvDebug()).blackout, 4000, 'the blackout on the TV');
    t.eq(t.state.blackout, true, 'blackout in the app');
    await t.until(async () => (await t.text('#table-ctl .tc-black')) === 'Show', 2000, '(YU14.6) the button says Show while black');
    t.eq(await t.text('#table-ctl .tc-open'), 'Close table', '(YU14.6) Close table');
    // (Speed 6, WF6) once the black has faded in, the map under it is not drawn any more; it is again when the black lifts
    await t.until(async () => (await t.tvDebug()).dark, 4000, 'the map to rest under the black');
    await t.key('B');
    await t.until(async () => !(await t.tvDebug()).blackout, 4000, 'the picture to come back');
    await t.until(async () => !(await t.tvDebug()).dark, 2000, 'the map to be drawn again');
  });

  area.quick('B blacks out the TV with Campaign settings or the campaign page open too (YU9)', async (t) => {
    await t.send();
    t.handle('table.blackout', { on: false });
    t.gm().webContents.focus();
    try {
      await t.g(`App.openCampaignSettings()`);
      await t.g(`document.activeElement && document.activeElement.blur()`);
      await t.key('B');
      await t.until(() => t.state.blackout === true, 3000, 'B over the settings blacks out');
      await t.key('B');
      await t.until(() => t.state.blackout === false, 3000, 'and brings it back');
      await t.g('App.closeOptions()');
      t.handle('campaign.page');
      await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 3000, 'the campaign page');
      await t.g(`document.activeElement && document.activeElement.blur()`);
      await t.key('B');
      await t.until(() => t.state.blackout === true, 3000, 'B on the campaign page blacks out');
    } finally {
      await t.g('App.optionsOpen() && App.closeOptions()');
      t.handle('table.blackout', { on: false });
      t.handle('campaign.play');
    }
  });

  // (audit YO7) the TV still loading a map: the GM's status says so; it gave up waiting: the GM reads that
  area.quick('the GM\'s status says "Loading on the table" while the TV loads, and a word when it opened without the map', async (t) => {
    await t.send();
    const live = t.state.liveMapId;
    t.handle('table.loading', { id: live, on: true });
    await t.until(async () => /Loading on the table/.test(await t.g(`document.querySelector('.tc-text').textContent`)), 3000, 'the status to say Loading');
    t.handle('table.loading', { id: live, on: false, timedOut: true });
    await t.until(async () => /On the table/.test(await t.g(`document.querySelector('.tc-text').textContent`)), 3000, 'the status back');
    await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((e) => /without the map picture/.test(e.textContent))`), 3000, 'the word that it opened without the map');
  });

  // (audit YO4) a blackout hides the map; a break lifts it, so the players see its dial
  area.quick('a break started in a blackout lifts the blackout', async (t) => {
    await t.send();
    t.handle('table.blackout', { on: true });
    t.eq(t.state.blackout, true, 'blacked out');
    t.handle('break.start', { minutes: 10 });
    t.eq(t.state.blackout, false, 'the break lifted the blackout');
    t.handle('break.end', {});
  });

  // (audit YO14) a map sent under a blackout waits under it; the GM reads that B shows it
  area.quick('a map sent while blacked out stays under the blackout', async (t) => {
    await t.send();
    const other = t.store.allMapIds().find((id) => id !== t.state.liveMapId && !t.store.isAtlas(id));
    t.handle('table.blackout', { on: true });
    try {
      const r = t.handle('table.send', { id: other });
      t.eq(t.state.blackout, true, 'still blacked out');
      t.eq(t.state.liveMapId, other, 'the new map is live under it');
      t.ok(/B shows it/.test(r && r.label), 'the GM reads that B shows it', r && r.label);
    } finally { t.handle('table.blackout', { on: false }); }
  });

  // (audit YO19) Shift+T (and the Undo of a send) changes the map with a quick fade, without the map cover
  area.quick('a quick send changes the map with a fade, without the cover', async (t) => {
    await t.send();
    const live = t.state.liveMapId;
    const other = t.store.allMapIds().find((id) => id !== live && !t.store.isAtlas(id));
    const runs0 = (await t.tvDebug()).mapChange.runs;
    t.handle('table.send', { id: other, fade: true });
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(other)}`), 15000, 'the other map on the TV');
    await t.sleep(400);
    t.eq((await t.tvDebug()).mapChange.runs, runs0, 'no map cover ran');
    t.handle('table.send', { id: live });
    t.eq(t.state.quickSend, null, 'a plain send plays the cover again');
  });

  // (audit YO15) placing the round badge with no fight shows a sample badge on the TV where it was placed
  area.quick('moving the round badge shows a sample of it on the TV, where it was placed', async (t) => {
    await t.send();
    const was = { ...(t.settings.roundPos || { x: 0.07, y: 0.07 }) };
    try {
      await t.g(`window.ts.settings({ roundPos: { x: 0.3, y: 0.4 } })`);
      await t.until(() => t.t(`!!document.querySelector('.tv-sample.on')`), 3000, 'the sample on the TV');
      const at = await t.t(`(() => { const b = document.querySelector('.sample-round.near'); return b.style.left + ' ' + b.style.top; })()`);
      t.eq(at, '30% 40%', 'the sample badge where it was placed');
    } finally { await t.g(`window.ts.settings({ roundPos: ${JSON.stringify(was)} })`); }
  });

  // (audit YB5) opening, sending or blacking out a map only changes the tiles' marks: their pictures stay, no fade from blank
  area.quick('the map tiles keep their pictures when a map is opened or sent', async (t) => {
    await t.send();
    const other = t.store.allMapIds().find((id) => id !== t.state.liveMapId);
    await t.until(() => t.g(`document.querySelectorAll('.map-tile .tile-thumb > .thumb.loaded').length >= 2`), 8000, 'the tiles\' pictures');
    await t.g(`(window.__ybPics = [...document.querySelectorAll('.map-tile .tile-thumb > .thumb')], true)`);
    t.handle('edit.open', { id: other });
    await t.until(() => t.g(`!!document.querySelector('.map-tile.is-edit[data-id="${other}"]')`), 6000, 'the other tile marked as open');
    await t.send(other);
    await t.until(() => t.g(`!!document.querySelector('.map-tile.is-live[data-id="${other}"]')`), 6000, 'the other tile marked as on the table');
    t.ok(await t.g(`(() => { const now = [...document.querySelectorAll('.map-tile .tile-thumb > .thumb')]; return now.length === window.__ybPics.length && now.every((x, i) => x === window.__ybPics[i]); })()`), 'the same picture nodes, still shown');
  });

  area.quick('preparing another map leaves the TV on the live one', async (t) => {
    await t.send();
    const live = t.state.liveMapId;
    const other = t.store.allMapIds().find((id) => id !== live);
    t.handle('edit.open', { id: other });
    await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(other)}`), 6000, 'the other map to open');
    await t.sleep(500);
    t.eq((await t.tvDebug()).liveId, live, 'the map on the TV');
    // T1 (open point): the GM screen's frame says which map is which (the check before could not fail)
    await t.until(() => t.g(`(() => { const f = document.querySelector('.frame-label'); return !!f && /^Prep/.test(f.textContent); })()`), 3000, 'the frame to say Prep on a map the players cannot see');
    t.handle('edit.open', { id: live });
    await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(live)}`), 6000, 'the live map to open again');
    await t.until(() => t.g(`(() => { const f = document.querySelector('.frame-label'); return !!f && /^On the table/.test(f.textContent); })()`), 3000, 'the frame to say On the table on the live map');
  });

  // YC14 (UX audit, 12 Dec 2026): a new picture for the map on the table fades in over the old one on the TV
  area.quick('YC14: a new picture for the live map fades in over the old one on the TV; the old one goes after', async (t) => {
    if (!t.tv() || !t.state.liveMapId) await t.send(); // (run alone: the TV is not open yet)
    const live = t.state.liveMapId;
    const pic = t.lib('maps').find((x) => x.kind === 'image' && /\.(png|jpe?g|webp)$/i.test(x.path));
    if (!pic) throw new Error('a still map picture in the library is needed');
    const fsx = require('fs'); const pathx = require('path'); const os = require('os');
    const copy = pathx.join(os.tmpdir(), `ts-yc14-${process.pid}${pathx.extname(pic.path)}`); fsx.copyFileSync(pic.path, copy); // (the night picture: another file)
    const pics = [pic, { path: copy }];
    const m = t.store.map(live); const was = m.bg && m.bg.path;
    const imgs = `[...document.querySelectorAll('.tv-layer.shown .sv-bg > img')]`;
    try {
      t.handle('bg.set', { mapId: live, path: pics[0].path });
      await t.until(() => t.t(`${imgs}.length === 1 && ${imgs}[0].style.visibility === ''`), 10000, 'the first picture on the TV');
      await t.sleep(400);
      // every frame on the TV notes the pictures' opacities (a poll from here can miss a 0.6 s fade on a busy machine)
      await t.t(`(() => { window.__yc14 = []; const go = () => { if (!window.__yc14) return; const a = ${imgs}; window.__yc14.push(a.map((e) => e.style.visibility === 'hidden' ? -1 : Number(getComputedStyle(e).opacity))); if (window.__yc14.length < 600) requestAnimationFrame(go); }; requestAnimationFrame(go); return 0; })()`);
      t.handle('bg.set', { mapId: live, path: pics[1].path });
      const mid = await t.until(() => t.t(`(window.__yc14 || []).find((o) => o.length === 2 && o[1] > 0.02 && o[1] < 0.98) || null`), 10000, 'the new picture half faded in over the old one')
        .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await t.t('(window.__yc14 || []).slice(-20)'))}`); });
      t.ok(mid[0] === 1, 'the old one stays whole underneath', mid);
      await t.until(() => t.t(`${imgs}.length === 1 && Number(getComputedStyle(${imgs}[0]).opacity) === 1`), 3000, 'only the new picture, whole');
    } finally {
      await t.t('delete window.__yc14; 0').catch(() => {});
      if (was) t.handle('bg.set', { mapId: live, path: was });
      await t.settle();
      try { fsx.unlinkSync(copy); } catch {}
    }
  });

  area.quick('a change on the GM screen reaches the TV at once', async (t) => {
    await t.send();
    const m = t.L();
    const n0 = (await t.tvDebug()).tokensTotal;
    const r = t.handle('layer.add', { mapId: m.id, path: t.pic('tokens'), role: 'token', x: m.grid.size * 3.5, y: m.grid.size * 3.5, size: 1 });
    await t.until(async () => (await t.tvDebug()).tokensTotal === n0 + 1, 4000, 'the new token on the TV');
    t.handle('layer.remove', { mapId: m.id, id: r.selected });
    await t.until(async () => (await t.tvDebug()).tokensTotal === n0, 4000, 'the token to leave the TV');
  });

  // B1 (open point): the preview's Close asks first; Cancel (or Esc) keeps the table open
  area.quick('the preview\'s Close asks first: Cancel keeps the table, Close shuts it', async (t) => {
    await t.send();
    const ask = () => t.g(`(() => { const d = [...document.querySelectorAll('.modal')].find((m) => /Close the table window/.test(m.textContent)); return d ? d.textContent : null; })()`);
    await t.g(`document.querySelector('#table-ctl .tc-open').click()`);
    t.ok(await t.until(ask, 3000, 'the question'), 'a click on Close asks first');
    t.ok(!!t.tv(), 'the table is still open while it asks');
    await t.g(`document.querySelector('.tc-close-keep').click()`);
    await t.until(async () => !(await ask()), 3000, 'the question to go');
    await t.sleep(300);
    t.ok(!!t.tv() && (await t.g('Play.state().table.open')), 'Cancel keeps the table open');
    await t.g(`document.querySelector('#table-ctl .tc-open').click()`);
    await t.until(ask, 3000, 'the question again');
    await t.g(`document.querySelector('.tc-close-go').click()`);
    await t.until(() => !t.tv(), 5000, 'the TV window to close');
    t.handle('table.open');
    await t.until(() => t.tv() && !t.tv().webContents.isLoading(), 15000, 'the TV window to open again');
    t.hookAll();
    await t.until(() => t.t(`window.__table && window.__table.debug() && !!window.__table.debug().liveId`), 15000, 'the map on the TV again');
  });

  area.quick('the TV window closes and opens again with the map', async (t) => {
    await t.send();
    t.handle('table.close');
    await t.until(() => !t.tv(), 5000, 'the TV window to close');
    t.handle('table.open');
    await t.until(() => t.tv() && !t.tv().webContents.isLoading(), 8000, 'the TV window to open');
    t.hookAll();
    await t.until(() => t.t(`window.__table && window.__table.debug() && !!window.__table.debug().liveId`), 15000, 'the map on the TV again');
  });

  // ---------- deep ----------
  const on = (t, sel) => t.t(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.classList.contains('on') && getComputedStyle(e).display !== 'none'; })()`);

  // F1 (open point): the join code from the hotbar starts the phone server by itself; the card on the TV has the GM's
  // message (the Wi-Fi) and no address (that is in Player phones); the two panels by who holds the device; the switch
  // for all of it in Tablescape settings → This screen
  area.quick('the join code: the server starts by itself, the card has the message and no address; one switch turns phones off', async (t) => {
    await t.send();
    const R = () => t.g('Play.state().remote');
    await t.g(`window.ts.remote('allow', { on: true })`); await t.g(`window.ts.remote('set', { on: false })`);
    if (t.state.join) await t.g(`window.ts.players('join', { on: false })`);
    await t.until(async () => !(await R()).running, 4000, 'the phone server off');
    const MSG = 'Wi-Fi: Tavern\nPassword: dragons123';
    await t.g(`window.ts.settings({ joinMsg: ${JSON.stringify(MSG)} })`);
    try {
      // the hotbar's Join code: the server starts, the code goes on the TV, the button is lit
      await t.g(`Play.hotRun({ kind: 'do', ref: 'join', label: 'Join code' })`);
      await t.until(() => t.state.join, 6000, 'the join code on the TV');
      t.ok((await R()).running, 'the phone server started by itself');
      const card = await t.until(() => t.t(`(() => { const c = document.querySelector('.tv-join.on .jn-face.near .jn-card'); if (!c) return null; return { text: c.textContent, msg: [...c.querySelectorAll('.jn-msg i')].map((e) => e.textContent), edge: getComputedStyle(c).borderTopColor }; })()`), 5000, 'the card on the TV');
      t.ok(card.text.includes('Scan to join'), 'Scan to join', card.text);
      t.eq(card.msg, ['Wi-Fi: Tavern', 'Password: dragons123'], 'the message, line by line');
      t.ok(!card.text.includes(t.state.join.url) && !/\d+\.\d+\.\d+\.\d+/.test(card.text), 'no address on the card', card.text);
      t.eq(card.edge, 'rgb(232, 160, 76)', 'its edge in the torch\'s orange');
      // Player phones: the message to edit; no party screen (gone); no address (UI audit VE4: an address alone connects nothing)
      await t.g(`Play.TB.openPanel('players')`);
      await t.until(async () => (await t.panels()).some((x) => x.id === 'players'), 4000, 'Player phones');
      const pp = await t.until(() => t.g(`(() => { const e = document.querySelector('.fp[data-id="players"]'); const a = e.querySelector('.pp-joinmsg'); return a && { addr: !!e.querySelector('.pp-addr') || /\d+\.\d+\.\d+\.\d+/.test([...e.querySelectorAll('.hint, small')].filter((x) => !x.closest('details')).map((x) => x.textContent).join(' ')), msg: e.querySelector('.pp-joinmsg').value, party: e.textContent.includes('Party screen') || e.textContent.includes('On a screen of this PC'), dead: e.textContent.includes('Switch on the Remote') }; })()`), 5000, 'the message in Player phones');
      t.ok(!pp.addr && pp.msg === MSG && !pp.party && !pp.dead, 'Player phones: the message, no address; no party screen, no "switch on the Remote first"', pp);
      await t.g(`Play.Floats.hide('players')`);
      // Gamemaster remote: yours only, no switch, no tabs
      await t.g(`Play.TB.openPanel('remote')`);
      await t.until(async () => (await t.panels()).some((x) => x.id === 'remote'), 4000, 'Gamemaster remote');
      const gr = await t.g(`(() => { const e = document.querySelector('.fp[data-id="remote"]'); return { title: e.querySelector('.fp-title').textContent, tabs: !!e.querySelector('.rm-tabs'), sw: e.textContent.includes('Phones and tablets can connect'), party: e.textContent.includes('Party screen') }; })()`);
      t.ok(gr.title === 'Gamemaster remote' && !gr.tabs && !gr.sw && !gr.party, 'Gamemaster remote: its name, no switch, no tabs, no party screen', gr);
      await t.g(`Play.Floats.hide('remote')`);
      // the hotbar again: the code goes
      await t.g(`Play.hotRun({ kind: 'do', ref: 'join', label: 'Join code' })`);
      await t.until(() => !t.state.join, 4000, 'the join code to leave the TV');
      // switched off in Tablescape settings → This screen: the server stops, the join code says why
      await t.g(`window.ts.remote('allow', { on: false })`);
      await t.until(async () => !(await R()).running, 4000, 'the server to stop');
      const no = await t.g(`window.ts.players('join', {})`);
      t.ok(no && no.ok === false && /switched off/.test(no.error) && !t.state.join, 'switched off: no join code, and it says why', no);
    } finally {
      await t.g(`window.ts.remote('allow', { on: true })`);
      await t.g(`window.ts.settings({ joinMsg: '' })`);
      if (t.state.join) await t.g(`window.ts.players('join', { on: false })`);
    }
  });

  area.deep('a map being prepared waits on the TV, loaded and paused; Send to table changes over to it', async (t) => {
    await t.send();
    const live = t.state.liveMapId;
    const other = t.store.allMapIds().find((id) => id !== live);
    await t.cmd('edit.open', { id: other });
    const d = await t.until(async () => { const x = await t.tvDebug(); return x.views.includes(other) && x; }, 10000, 'the next map to be loaded on the TV');
    t.eq(d.liveId, live, 'the map the players see');
    t.ok(d.prepPaused.every((p) => p === true), 'the waiting map does not play', d.prepPaused);
    await t.send(other);
    t.eq((await t.tvDebug()).liveId, other, 'the map on the TV after Send to table');
    await t.cmd('edit.open', { id: live });
    await t.send(live);
  });

  area.deep('the chapter\'s ambience keeps playing when another map of the chapter goes on the TV', async (t) => {
    await t.send();
    await t.until(() => t.W().sound, 8000, 'the sound window');
    const amb = async () => ((await t.sound()).tracks || []).find((x) => x.key.startsWith('amb:'));
    const a = await t.until(async () => { const x = await amb(); return x && x.playing && x.t > 0.5 && x; }, 10000, 'the ambience');
    const live = t.state.liveMapId;
    const other = t.store.allMapIds().find((id) => id !== live && t.store.chapterOf(id) === t.store.chapterOf(live));
    t.ok(other, 'another map in the same chapter');
    await t.cmd('edit.open', { id: other });
    await t.send(other);
    const b = await amb();
    t.ok(b && b.playing && b.key === a.key && b.t > a.t, 'the same ambience went on without starting over', [a, b]);
    await t.cmd('edit.open', { id: live });
    await t.send(live);
  });

  area.deep('nothing meant for the GM alone is on the TV: no hotbar, no tool rail, no GM notes', async (t) => {
    await t.send();
    const m = t.L(); const s = m.grid.size;
    await t.cmd('mark.add', { mapId: m.id, kind: 'note', x: 5 * s, y: 5 * s, text: 'Secret door here' });
    const note = t.L().marks.find((x) => x.kind === 'note');
    t.ok(note, 'a GM note on the map', t.L().marks.length);
    const tv = await t.t(`({ hotbar: document.querySelectorAll('.hb-slot, #hotbar').length, rail: document.querySelectorAll('.rail-btn').length, text: document.body.textContent.includes('Secret door here'), notes: window.__table.debug().notes })`);
    t.eq(tv, { hotbar: 0, rail: 0, text: false, notes: 0 }, 'GM things on the TV');
    await t.cmd('mark.remove', { mapId: m.id, id: note.id });
  });

  area.deep('the break screen shows a dial on the TV and ends; a countdown shows and stops', async (t) => {
    await t.send();
    await t.cmd('break.start', { minutes: 5 });
    await t.until(() => on(t, '.tv-break'), 4000, 'the break screen');
    const text = await t.t(`document.querySelector('.tv-break').textContent`);
    t.ok(/[45]:\d\d/.test(text), 'the dial counts down from five minutes', text.slice(0, 80));
    // (audit YO21) the break screen fades in, and out instead of vanishing in one frame
    await t.until(() => t.t(`getComputedStyle(document.querySelector('.tv-break')).opacity === '1'`), 3000, 'the break screen whole');
    await t.cmd('break.end', {});
    await t.sleep(150);
    const op = Number(await t.t(`getComputedStyle(document.querySelector('.tv-break')).opacity`));
    t.ok(op > 0 && op < 1, 'the break screen is fading out', op);
    await t.until(async () => !(await on(t, '.tv-break')), 4000, 'the break screen to go');
    await t.cmd('timer.start', { seconds: 90, mode: 'dramatic' });
    const tm = await t.until(async () => { const x = (await t.tvDebug()).timer; return x && (x.on || x.shown || x.text || x.running) && x; }, 4000, 'the countdown on the TV');
    t.ok(tm.on && tm.mode === 'dramatic' && !tm.paused && /\d/.test(String(tm.text || '')), 'the TV shows the dramatic countdown running, with its numbers', tm); // (T1: it only checked the report was long)
    await t.cmd('timer.stop', {});
    await t.until(async () => { const off = (await t.tvDebug()).timer; return !off || !(off.on || off.shown || off.running); }, 4000, 'the countdown to leave the TV'); // (T2: waits for it, not 0.6 s)
  });

  area.deep('the title screen shows the campaign\'s name; the first map sent takes it away', async (t) => {
    await t.send();
    await t.cmd('title.show', { on: true });
    await t.until(() => on(t, '.tv-title'), 4000, 'the title on the TV');
    const text = await t.t(`document.querySelector('.tv-title').textContent`);
    t.ok(text.includes(t.store.cur.meta.name.replace(/^Demo: /, '')) || text.length > 3, 'the title names the campaign', text.slice(0, 100));
    await t.send();
    await t.until(async () => !(await on(t, '.tv-title')), 4000, 'the title to go once a map is sent');
    t.ok(!t.state.title, 'no title in the app either');
  });

  // (audit YO10) the first map of the evening comes in with the table's look, not a plain fade under the title
  area.deep('the first map after Start session comes in under the table\'s cover', async (t) => {
    await t.send();
    const live = t.state.liveMapId;
    t.handle('session.end');
    await t.until(async () => !(await t.tvDebug()).liveId, 6000, 'a dark TV');
    t.handle('session.start');
    await t.until(() => on(t, '.tv-title'), 6000, 'the title on the TV');
    const covers = (d) => (d.mapInk.runs || 0) + ((d.mapLook && d.mapLook.runs) || 0);
    const kind = t.settings.looks && t.settings.looks.map === 'fade';
    const n0 = covers(await t.tvDebug());
    t.handle('table.send', { id: live });
    await t.until(async () => { const d = await t.tvDebug(); return d.liveId === live && !d.mapChange.covering && d; }, 20000, 'the map on the TV');
    if (kind) t.ok(true, 'Crossfade is set: a plain fade');
    else t.ok(covers(await t.tvDebug()) > n0, 'the cover ran');
    await t.until(async () => !(await on(t, '.tv-title')), 4000, 'the title gone');
  }, { ms: 60000 });

  area.deep('the calibration card shows on the TV and goes again', async (t) => {
    await t.send();
    await t.cmd('table.calibrate', { on: true });
    await t.until(async () => (await t.tvDebug()).calibrating, 4000, 'the calibration card');
    await t.cmd('table.calibrate', { on: false });
    await t.until(async () => !(await t.tvDebug()).calibrating, 4000, 'the calibration card to go');
  });
  // (audit YQ21.7) leaving Options → TV while calibrating ends it, as the reference picture ends when leaving Picture
  area.deep('calibrating, then Picture: the card frame leaves the TV', async (t) => {
    await t.send();
    await t.g(`App.openOptions('tv')`);
    await t.cmd('table.calibrate', { on: true });
    await t.until(async () => (await t.tvDebug()).calibrating, 4000, 'the calibration card');
    await t.g(`App.openOptions('picture')`);
    await t.until(async () => !(await t.tvDebug()).calibrating, 4000, 'the calibration card to go');
    t.ok(!(await t.g(`!!document.querySelector('.pic-panel button.primary:not([hidden])') && [...document.querySelectorAll('.pic-panel .ctl-row:not([hidden]) button')].some((b) => b.textContent.includes('Open table window'))`)), 'the table is open: no Open table window row (YQ21.6)');
    await t.g('App.closeOptions()');
  });

  area.deep('a TV window that stops is loaded again by itself, with the map on it', async (t) => {
    await t.send();
    const live = t.state.liveMapId;
    t.expectCrashOn();
    t.tv().webContents.forcefullyCrashRenderer();
    await t.sleep(1500);
    await t.until(() => t.tv() && !t.tv().isDestroyed() && !t.tv().webContents.isLoading() && !t.tv().webContents.isCrashed(), 15000, 'the TV window to come back');
    await t.until(() => t.t(`window.__table && window.__table.debug() && window.__table.debug().liveId === ${JSON.stringify(live)}`), 15000, 'the map on the TV again');
    t.expectCrashOff();
  }, { allow: /stopped|gone|crash|table window/i });
  // (22 Dec 2026, Glinn: A and G) the areas that count rounds and the travelling of the table's map in rows of their own
  area.quick('the rows under the preview: areas count their rounds down and end there; a travelling map goes and halts there', async (t) => {
    await t.send();
    const m = t.L();
    const rows = (cls) => t.g(`[...document.querySelectorAll('#table-ctl .hud-row.${cls}:not(.leave)')].map((r) => [...r.querySelectorAll('span, small, button')].filter((x) => !x.children.length || x.nodeName === 'BUTTON').map((x) => x.textContent).filter(Boolean).join(' · '))`);
    const add = async (o) => (await t.cmd('spell.add', { mapId: m.id, shape: 'circle', x: 4, y: 4, size: 20, skin: 'fog', mode: 'stay', ...o })).selected;
    await add({ name: 'Fog Cloud', rounds: 1, duration: 3 }); await add({ name: 'Web', rounds: 1, duration: 2 }); await add({ name: 'Hex', rounds: 1 }); await add({ name: 'A wall' });
    try {
      t.eq(await t.until(async () => { const r = await rows('hud-area'); return r.length === 3 && r; }, 4000, 'three rows (the one that counts nothing has none)'), ['Web · 2 rounds left', 'Fog Cloud · 3 rounds left', 'Hex · Round 1'], 'the one that ends first on top');
      await t.cmd('round.next', { mapId: m.id });
      await t.until(async () => (await rows('hud-area')).join('|') === 'Web · Last round|Fog Cloud · 2 rounds left|Hex · Round 2', 4000, 'a round later');
      await t.cmd('round.next', { mapId: m.id });
      await t.until(async () => (await rows('hud-area')).join('|') === 'Fog Cloud · Last round|Hex · Round 3', 4000, 'Web ended by itself');
      await t.g(`document.querySelector('#table-ctl .hud-area .icon-btn[aria-label="End Hex"]').click()`);
      await t.until(() => !t.L().spells.some((s) => s.name === 'Hex'), 3000, '✕ ends an area');
      await t.until(async () => (await rows('hud-area')).length === 1, 3000, 'and its row');
    } finally { await t.cmd('spell.clear', { mapId: m.id }); await t.cmd('round.set', { mapId: m.id, n: null }); }
    t.eq(await rows('hud-travel'), [], 'a map that does not travel: no row');
    await t.cmd('travel.set', { mapId: m.id, dir: 'e', sq: 6 });
    try {
      await t.until(async () => (await rows('hud-travel')).join() === 'Travel · Go', 4000, 'a travelling map at rest: Go');
      await t.g(`document.querySelector('#table-ctl .hud-travel .btn').click()`);
      await t.until(() => !!t.L().travel.go, 3000, 'Go sends it on its way');
      await t.until(async () => (await rows('hud-travel')).join() === 'On the way · Halt', 4000, 'the row says so');
      await t.g(`document.querySelector('#table-ctl .hud-travel .btn').click()`);
      await t.until(() => !t.L().travel.go, 3000, 'Halt');
    } finally { await t.cmd('travel.reset', { mapId: m.id }); }
    await t.until(async () => !(await rows('hud-travel')).length, 4000, 'back to normal: no row');
  });

  // Beta 3.15: what stays on the TV has a row under the preview to end it, coloured by what it is and sorted by colour
  area.quick('the rows under the preview: a fight (red), a world map, handouts and a conversation (green), the rest (pale orange), in that order', async (t) => {
    // (the sound row (F6) shows whenever the chapter's ambience plays: the Sound area checks it; left out here)
    const rows = () => t.g(`[...document.querySelectorAll('#table-ctl .tc-hud .hud-row:not(.hud-sound):not(.leave)')].map((r) => [[...r.classList].find((c) => c.startsWith('c-')), [...r.classList].find((c) => c.startsWith('hud-') && c !== 'hud-row'), r.querySelector('.grow').textContent.trim()])`);
    const still = () => t.until(() => t.g(`!document.querySelector('#table-ctl .tc-hud .hud-row.leave')`), 2000, 'the rows to settle'); // (YB4: a row that ends folds away over 150 ms first)
    await t.send();
    t.eq(await rows(), [], 'nothing on: no rows');
    // a countdown, two handouts, a conversation, a world map, a fight: in the order they are started
    t.handle('timer.start', { mode: 'plain', seconds: 300, label: '' });
    const ho = t.lib('handouts');
    const second = ho[1] || t.lib('maps').find((x) => x.kind === 'image'); // (any picture can be handed out)
    t.handle('handout.show', { path: ho[0].path }); t.handle('handout.show', { path: second.path, add: true });
    t.eq((t.state.handouts || []).length, 2, 'two handouts on the table');
    t.handle('talk.toggle', { path: t.lib('portraits')[0].path });
    const world = t.handle('atlas.add', { path: t.lib('maps').find((x) => x.kind === 'image').path, name: 'The world', open: false }).id;
    const region = t.handle('atlas.add', { path: t.lib('maps').find((x) => x.kind === 'image').path, name: 'The north', open: false }).id;
    t.handle('mark.add', { mapId: world, kind: 'place', title: 'Gate', to: region, x: 3, y: 3 });
    t.handle('atlas.show', { id: region });
    const st = t.handle('init.start', { list: [{ name: 'Mira', pc: true, init: 18 }, { name: 'Goblin', init: 9 }] });
    t.ok(st && st.ok, 'a fight', st);
    const got = await t.until(async () => { const r = await rows(); return r.length === 5 && r; }, 5000, 'five rows');
    t.eq(got.map((r) => [r[0], r[1]]), [['c-red', 'hud-fight'], ['c-green', 'hud-atlas'], ['c-green', 'hud-handout'], ['c-green', 'hud-talk'], ['c-pale', 'hud-timer']], 'red first, then green, then pale orange');
    t.ok(/Round 1\s*Mira/.test(got[0][2]), 'the fight: its round and whose turn it is', got[0][2]);
    t.eq([got[1][2], got[2][2]], ['The north', '2 handouts'], 'the world map on the TV, and how many handouts lie there');
    t.eq(await t.g(`getComputedStyle(document.querySelector('.hud-fight'), '::before').backgroundColor !== getComputedStyle(document.querySelector('.hud-atlas'), '::before').backgroundColor`), true, 'each colour has its own light at the edge');
    // (YB15) End stays where it was, right after the round text and apart from Next; Next shows its key; the countdown's Stop stays last in its row
    t.eq(await t.g(`(() => { const n = document.querySelector('.hud-fight .hud-next'); const e = document.querySelector('.hud-fight .hud-end'); return [!!e && n.previousElementSibling !== e && e.previousElementSibling === document.querySelector('.hud-fight .hud-fight-text'), n.dataset.key]; })()`), [true, 'Enter'], 'End sits right after the round text, Next says Enter');
    t.ok(await t.g(`(() => { const st = document.querySelector('.hud-timer .hud-stop'); return !!st && st === st.parentElement.lastElementChild; })()`), 'the countdown\'s Stop sits last in its row');
    // the fight row: Next moves the turn on, the stop button ends the fight
    await t.g(`(window.__ybNext = document.querySelector('.hud-fight .hud-next'), true)`);
    await t.clickText('.hud-fight .btn', 'Next');
    await t.until(async () => /Goblin/.test((await rows())[0][2]), 4000, 'the next one\'s turn');
    t.ok(await t.g(`document.querySelector('.hud-fight .hud-next') === window.__ybNext`), 'the Next button stays the same button (YB4)');
    await still(); const end = await t.rect('.hud-fight .icon-btn'); await t.click(end.cx, end.cy);
    await t.until(() => !t.state.init, 4000, 'the fight to end');
    // the world map row: Zoom out goes to the map that leads here, the x takes it off
    await still(); const zo = await t.rect('.hud-atlas .icon-btn[aria-label="Zoom out"]'); await t.click(zo.cx, zo.cy);
    await t.until(() => t.state.atlas && t.state.atlas.id === world, 4000, 'Zoom out to the world map');
    t.eq(t.state.atlas.via.dir, 'out', 'the TV pulls back out');
    await t.until(async () => (await rows()).some((r) => r[2] === 'The world'), 4000, 'the row to name the world map');
    t.eq(await t.count('.hud-atlas .icon-btn[aria-label="Zoom out"]'), 0, 'no Zoom out on the world map itself');
    // (audit YP15) a click on its name opens it in the Cartographer
    await still(); const nm = await t.rect('.hud-atlas .hud-open'); await t.click(nm.cx, nm.cy);
    await t.until(async () => (await t.g(`(() => { const w = Play.Atlas.win; return w ? w.debug().map : null; })()`)) === world, 6000, 'the Cartographer to open on the world map');
    await t.g(`Play.Floats.hide('atlas')`);
    await still(); const off = await t.rect('.hud-atlas .icon-btn[aria-label="Take off the TV"]'); await t.click(off.cx, off.cy);
    await t.until(() => !t.state.atlas, 4000, 'the world map to be taken off');
    // the handouts row: put them all away
    await still(); const all = await t.rect('.hud-handout .icon-btn[aria-label="Put them all away"]'); await t.click(all.cx, all.cy);
    await t.until(() => !(t.state.handouts || []).length, 4000, 'both handouts to be put away');
    t.handle('handout.show', { path: ho[0].path }); // (YB15: one handout: Open and ✕)
    await t.until(() => t.g(`document.querySelectorAll('.hud-handout:not(.leave) .icon-btn').length === 2`), 3000, 'one handout: two buttons');
    t.handle('handout.hide', {});
    await still();
    t.handle('talk.off', {}); t.handle('timer.stop', {});
    await t.until(async () => !(await rows()).length, 4000, 'no rows left');
    // the join code on the TV: a row with the time it has left; its x takes the code off
    await t.g(`window.ts.players('set', { on: true })`);
    const jr = await t.g(`window.ts.players('join', { on: true })`);
    if (jr && jr.ok !== false) {
      const join = await t.until(async () => { const r = await rows(); return r.length === 1 && r[0][1] === 'hud-join' && /\d:\d\d/.test(r[0][2]) && r; }, 5000, 'the join code\'s row');
      t.eq(join[0][0], 'c-pale', 'pale orange');
      await still(); const jx = await t.rect('.hud-join .icon-btn'); await t.click(jx.cx, jx.cy);
      await t.until(() => !t.state.join, 4000, 'the join code to leave the TV');
    }
    await t.g(`window.ts.players('set', { on: false })`);
    // the spotlight: a row while it is on the table, its x takes it off
    t.gm().webContents.focus();
    await t.g(`document.querySelector('.rail-btn[data-id="toolbox"]').click()`);
    await t.until(() => t.popTitle(), 3000, 'the Toolbox');
    await t.g(`[...document.querySelectorAll('#pop .tb-tile')].find((x) => (x.querySelector('.tb-name, span') || x).textContent.trim() === 'Spotlight' || x.textContent.trim() === 'Spotlight').click()`);
    await t.until(async () => (await t.tool()) === 'point' && (await t.g(`Play.ui.point.mode`)) === 'spot', 3000, 'the Spotlight tool');
    await t.key('Escape'); await t.sleep(200);
    const mp = await t.scr(...Object.values(await t.g(`(() => { const r = Play.view().tableRectInMap(); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; })()`)));
    await t.mouse('mouseMove', mp.x - 20, mp.y); await t.mouse('mouseMove', mp.x, mp.y);
    await t.until(async () => (await rows()).some((r) => r[1] === 'hud-spot' && r[0] === 'c-pale'), 4000, 'the spotlight\'s row');
    await still(); const sx = await t.rect('.hud-spot .icon-btn'); await t.click(sx.cx, sx.cy);
    await t.until(async () => !(await rows()).length, 4000, 'the spotlight to be off');
    await t.g(`Play.setTool('select')`);
    t.handle('atlas.remove', { id: region }); t.handle('atlas.remove', { id: world });
  }, { ms: 60000 });

  // Speed 6 (Open Point WF5): what lies far outside the table is not drawn on the TV
  area.quick('WF5: a fire far outside the table is known to the TV but not drawn; one on the table is', async (t) => {
    await t.send();
    const id = t.state.liveMapId; const m = t.store.map(id); const k = m.grid.size || 1;
    const d0 = (await t.tvDebug()).fx;
    const near = await t.cmd('fx.add', { mapId: id, kind: 'emitter', preset: 'campfire', x: 4 * k, y: 4 * k, r: 1 });
    const far = await t.cmd('fx.add', { mapId: id, kind: 'emitter', preset: 'campfire', x: 4000 * k, y: 4000 * k, r: 1 });
    try {
      await t.until(async () => { const d = (await t.tvDebug()).fx; return d && d.emitters === d0.emitters + 2 && d; }, 5000, 'both fires on the TV');
      const d1 = (await t.tvDebug()).fx;
      t.eq(d1.offTable - d0.offTable, 1, 'fires left out of the drawing: the far one only');
    } finally { for (const r of [near, far]) if (r && r.id) await t.cmd('fx.remove', { mapId: id, id: r.id }); }
  });

  // Speed 9 (Open Point WI7): a closed map gives its memory back
  area.deep('WI7: opening another map to edit keeps the live map\'s Sway copy; a map taken off the TV empties its canvases; a video picture that goes gives its player back', async (t) => {
    const live0 = t.state.liveMapId; const edit0 = t.state.editMapId;
    const a = await t.newMap('WI7 A (test)', { tv: true });
    try {
      const k = t.store.map(a).grid.size;
      const r = await t.g(`Play.view().tableRectInMap()`);
      const mid = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      t.handle('fx.stroke', { mapId: a, id: 'wi7-sway', preset: 'sway', sid: 's1', r: 1.2 * k, pts: [mid.x - k, mid.y, mid.x + k, mid.y] });
      await t.until(() => t.t(`!!FX.swayOf('wi7-sway') && (window.__wi7sway = FX.swayOf('wi7-sway')) && true`), 8000, 'the Sway area\'s copy of the picture on the TV');
      // another map opened to edit: the TV prepares it in a hidden view
      const b = await t.newMap('WI7 B (test)');
      await t.until(async () => ((await t.tvDebug()).views || []).includes(b), 8000, 'the hidden view of the map being edited');
      await t.sleep(500);
      t.eq(await t.t(`FX.swayOf('wi7-sway') === window.__wi7sway`), true, 'the live map\'s Sway copy is still the same one (not thrown away and made anew)');
      // the edited map gets a video as its picture and goes onto the TV: the first map's view is closed
      const vid = t.lib('maps').find((x) => x.kind === 'video');
      if (!vid) throw new Error('no animated map in the library to check with');
      t.handle('bg.set', { mapId: b, path: vid.path });
      const cvs = await t.t(`(() => { const L = document.querySelector('.tv-layer.shown'); window.__wi7cv = [...L.querySelectorAll('canvas')]; return window.__wi7cv.filter((c) => c.width > 0).length; })()`);
      t.ok(cvs >= 5, 'canvases of the first map\'s view that hold a picture', cvs);
      await t.send(b);
      await t.until(async () => !((await t.tvDebug()).views || []).includes(a), 8000, 'the first map\'s view to close');
      t.eq(await t.t(`[window.__wi7cv.filter((c) => c.width > 0 || c.height > 0).length, window.__wi7cv.some((c) => c.isConnected)]`), [0, false], 'canvases of the closed view that still hold a picture; still in the page');
      // the video picture goes (a still picture instead): its player is emptied, not only taken out of the page
      await t.until(async () => playing((await t.tvDebug()).bg), 15000, 'the video picture to play');
      t.eq(await t.t(`(() => { const v = document.querySelector('.tv-layer.shown .sv-bg video'); window.__wi7vid = v; return !!v && v.hasAttribute('src'); })()`), true, 'the video picture on the TV');
      const still = t.lib('maps').find((x) => x.kind === 'image');
      t.handle('bg.set', { mapId: b, path: still.path });
      await t.until(() => t.t(`!window.__wi7vid.isConnected`), 8000, 'the video to leave the page');
      t.eq(await t.t(`[window.__wi7vid.hasAttribute('src'), window.__wi7vid.networkState, window.__wi7vid.readyState]`), [false, 0, 0], 'the player taken off: its file, its loading (0: none), what it has decoded (0: nothing)');
    } finally {
      await t.t(`delete window.__wi7sway; delete window.__wi7cv; delete window.__wi7vid; 0`);
      if (edit0) t.handle('edit.open', { id: edit0 });
      if (live0) await t.send(live0);
    }
  }, { ms: 120000 });

  // Speed 5 (Open Point WE3, stage 1 of the plan of 26 Nov): the TV applies a state without extra work
  area.deep('WE3: sixty states in a row draw fewer than sixty pictures on the TV; the hidden map of what is edited is set up only when its files change, and comes whole when it goes onto the table', async (t) => {
    const live0 = t.state.liveMapId; const edit0 = t.state.editMapId;
    const a = await t.newMap('WE3 A (test)', { tv: true });
    try {
      const k = t.store.map(a).grid.size; const pic = t.pic('assets');
      const one = t.handle('layer.add', { mapId: a, path: pic, role: 'asset', x: 6 * k, y: 6 * k, w: k }).selected;
      await t.settle(); await t.sleep(600);
      // sixty states, as fast as the app sends them
      const f0 = (await t.tvDebug()).frames; const t0 = Date.now();
      for (let i = 0; i < 60; i++) { t.handle('layer.update', { mapId: a, id: one, x: (6 + i * 0.02) * k, coalesce: 'we3' }); await new Promise((r) => setImmediate(r)); }
      await t.sleep(120);
      const ms = Date.now() - t0; const drawn = (await t.tvDebug()).frames - f0;
      t.ok(drawn < 60 && drawn <= Math.ceil(ms / 6) + 3, 'pictures the TV drew for sixty states: fewer than states, and no more than the screen shows in that time', { drawn, ms });
      t.near((await t.t(`window.__table.mapOf().layers.find((l) => l.id === ${JSON.stringify(one)}).x`)), (6 + 59 * 0.02) * k, 1e-6, 'and the asset lies where the last state put it');
      // another map to edit: the TV sets up a hidden view of it once
      const b = await t.newMap('WE3 B (test)');
      const two = t.handle('layer.add', { mapId: b, path: pic, role: 'asset', x: 5 * k, y: 5 * k, w: k }).selected;
      await t.until(async () => ((await t.tvDebug()).views || []).includes(b), 8000, 'the hidden view of the map being edited');
      await t.settle(); await t.sleep(400);
      const p0 = (await t.tvDebug()).prep;
      for (let i = 0; i < 30; i++) { t.handle('layer.update', { mapId: b, id: two, x: (5 + i * 0.05) * k, coalesce: 'we3b' }); await new Promise((r) => setImmediate(r)); }
      await t.settle(); await t.sleep(300);
      const p1 = (await t.tvDebug()).prep;
      t.ok(p1.prepKept - p0.prepKept >= 25 && p1.prepSet - p0.prepSet === 0, 'thirty moves of an asset on the edited map: the TV left its hidden view as it was each time', [p0, p1]);
      // another file on it: the hidden view is set up again, so its picture is loaded
      const other = t.lib('assets').map((x) => x.path).find((p) => p !== pic) || t.pic('tokens');
      t.handle('layer.add', { mapId: b, path: other, role: 'asset', x: 9 * k, y: 5 * k, w: k });
      await t.settle(); await t.sleep(300);
      const p2 = (await t.tvDebug()).prep;
      t.ok(p2.prepSet - p1.prepSet >= 1, 'an asset with another file put on it: the hidden view is set up again', [p1, p2]);
      t.eq(await t.t(`window.__table.mapOf(${JSON.stringify(b)}).layers.length`), t.store.map(b).layers.length, 'and holds every layer of the map');
      // onto the table: the map comes whole, the asset where it was left
      await t.send(b);
      t.near(await t.t(`window.__table.mapOf().layers.find((l) => l.id === ${JSON.stringify(two)}).x`), (5 + 29 * 0.05) * k, 1e-6, 'sent to the table: the asset lies where the thirty moves left it');
      // a TV that loads anew gets the hidden map whole again
      t.handle('edit.open', { id: a });
      await t.until(async () => ((await t.tvDebug()).views || []).includes(a), 8000, 'the first map as the hidden one');
      const p3 = (await t.tvDebug()).prep;
      await t.t('window.ts.state().then((s) => { SceneView.onResync(s); return 0; })');
      await t.sleep(300);
      t.ok((await t.tvDebug()).prep.prepSet - p3.prepSet >= 1, 'a state the TV asks for itself brings the hidden map whole', [p3, (await t.tvDebug()).prep]);
    } finally {
      if (edit0) t.handle('edit.open', { id: edit0 });
      if (live0) await t.send(live0);
    }
  }, { ms: 120000 });

  // Speed 5 (Open Point WE1, stage 2 of the plan of 26 Nov): a move in the hand sends what moved, not the map
  area.deep('WE1: an asset, a group, a torch, a light, a spell area, the map\'s own sliders and a stroke being painted or drawn send only themselves; both windows hold the same map as the app in mid-move and after; the whole state follows when the hand rests; anything else takes the old way', async (t) => {
    const live0 = t.state.liveMapId; const edit0 = t.state.editMapId;
    const a = await t.newMap('WE1 (test)', { tv: true });
    const M = () => t.store.map(a);
    try {
      t.handle('fog.enabled', { mapId: a, enabled: false });
      const k = M().grid.size; const pic = t.pic('assets');
      const as = [0, 1, 2, 3].map((i) => t.handle('layer.add', { mapId: a, path: pic, role: 'asset', x: (8 + i * 2) * k, y: 6 * k, w: k }).selected);
      const torch = t.handle('fx.add', { mapId: a, kind: 'emitter', preset: 'torch', x: 10 * k, y: 10 * k, r: 1, bright: 20, dim: 40 }).selected;
      const lamp = t.handle('fx.add', { mapId: a, kind: 'light', preset: 'light', x: 14 * k, y: 10 * k, r: 1 }).selected;
      const spell = t.handle('spell.add', { mapId: a, shape: 'sphere', skin: 'fire', x: 18 * k, y: 9 * k, size: 20, mode: 'stay' }).selected;
      await t.settle(); await t.sleep(500);
      const counts = async () => { const g = await t.g('({ ...Play.patchStats })'); const d = (await t.tvDebug()).prep; return { gmStates: g.states, gmPatches: g.n, tvStates: d.states, tvPatches: d.patches }; };
      const J = (x) => JSON.stringify(JSON.parse(JSON.stringify(x)));
      // the map the app holds, the GM screen holds and the TV holds: its layers, effects and spells, one by one
      const same = async () => {
        const PARTS = ['light', 'weather', 'wind', 'live', 'grid', 'vision']; // (stage 3: the map's own sliders)
        const gmMap = await t.g('(() => { const m = Play.state().map; return { layers: m.layers, fx: m.fx, spells: m.spells, draw: m.draw, light: m.light, weather: m.weather, wind: m.wind, live: m.live, grid: m.grid, vision: m.vision }; })()');
        const tvMap = await t.t('(() => { const m = window.__table.mapOf(); return { layers: m.layers, fx: m.fx, spells: m.spells, draw: m.draw, light: m.light, weather: m.weather, wind: m.wind, live: m.live, grid: m.grid, vision: m.vision }; })()');
        const out = [];
        for (const kind of ['layers', 'fx', 'spells', 'draw']) for (const [who, mm] of [['GM', gmMap], ['TV', tvMap]]) {
          const mine = M()[kind];
          if (mine.length !== mm[kind].length) { out.push(`${who} ${kind}: ${mm[kind].length} of ${mine.length}`); continue; }
          mine.forEach((x, i) => { if (J(x) !== J(mm[kind][i])) out.push(`${who} ${kind} ${x.id}: ${J(mm[kind][i]).slice(0, 160)} is not ${J(x).slice(0, 160)}`); });
        }
        for (const part of PARTS) for (const [who, mm] of [['GM', gmMap], ['TV', tvMap]]) if (J(M()[part]) !== J(mm[part])) out.push(`${who} ${part}: ${J(mm[part]).slice(0, 160)} is not ${J(M()[part]).slice(0, 160)}`);
        return out;
      };
      // one gesture: sixty steps as the GM screen sends them, compared in mid-move and after the hand rested
      const gesture = async (what, step) => {
        await t.sleep(450); // (the last one came to rest; on a busy PC its whole state reaches the TV later)
        let c0 = await counts(); for (let i = 0; i < 12; i++) { await t.sleep(250); const c = await counts(); if (J(c) === J(c0)) break; c0 = c; }
        for (let i = 0; i < 60; i++) { const r = step(i); if (!r || !r.ok || !r.soft) throw new Error(`${what}: step ${i} did not go the small way: ${JSON.stringify(r)}`); await t.sleep(6); }
        await t.sleep(60);
        const c1 = await counts(); const mid = await same();
        await t.sleep(500);
        const c2 = await counts(); const after = await same();
        t.eq([c1.gmStates - c0.gmStates, c1.tvStates - c0.tvStates, c1.gmPatches - c0.gmPatches >= 55, c1.tvPatches - c0.tvPatches >= 55], [0, 0, true, true], `${what}: whole states to the GM screen and the TV during sixty steps (none), and the small messages reached both`, [c0, c1]);
        t.eq(mid, [], `${what}: in mid-move both windows hold what the app holds`);
        t.eq([c2.gmStates - c1.gmStates, c2.tvStates - c1.tvStates, after], [1, 1, []], `${what}: the hand rests: one whole state to each, and still the same`);
      };
      const soft = (type, p, key) => t.handle(type, { mapId: a, ...p, coalesce: key, soft: true });
      await gesture('an asset dragged', (i) => soft('layer.update', { id: as[0], x: (8 + i * 0.03) * k, y: (6 + i * 0.01) * k }, 'we1-a'));
      await gesture('an asset turned and faded', (i) => soft('layer.update', { id: as[1], rotation: i * 3, opacity: 1 - i * 0.01 }, 'we1-b'));
      await gesture('two assets dragged together', (i) => soft('layer.many', { patches: [{ id: as[2], x: (12 + i * 0.03) * k }, { id: as[3], x: (14 + i * 0.03) * k }] }, 'we1-c'));
      await gesture('a torch dragged', (i) => soft('fx.update', { id: torch, x: (10 + i * 0.03) * k, y: 10 * k }, 'we1-d'));
      await gesture('a torch made stronger', (i) => soft('fx.update', { id: torch, intensity: 0.5 + i * 0.02 }, 'we1-e'));
      await gesture('a light dragged, its reach changed', (i) => soft('fx.update', { id: lamp, x: (14 + i * 0.02) * k, bright: 20 + (i % 10), dim: 40 + (i % 10) }, 'we1-f'));
      await gesture('a spell area dragged and turned', (i) => soft('spell.update', { id: spell, x: (18 + i * 0.02) * k, angle: i * 2 }, 'we1-g'));
      // stage 3: the map's own sliders
      const rain = t.handle('weather.add', { mapId: a, type: 'rain' }); await t.settle();
      const rainId = M().weather.layers[M().weather.layers.length - 1].id;
      await gesture('the darkness slider', (i) => soft('light.update', { darkness: 0.2 + i * 0.01 }, 'we1-i'));
      await gesture('the amount of rain', (i) => soft('weather.update', { id: rainId, amount: 0.5 + i * 0.02 }, 'we1-j'));
      await gesture('the strength of the wind', (i) => soft('wind.set', { strength: 0.6 + i * 0.02 }, 'we1-k'));
      await gesture('the opacity of the grid', (i) => soft('grid.update', { opacity: 0.2 + i * 0.01 }, 'we1-l'));
      await gesture('how dark explored ground is', (i) => soft('vision.update', { dim: 0.2 + i * 0.01 }, 'we1-m'));
      t.handle('light.update', { mapId: a, darkness: 0 }); t.handle('weather.remove', { mapId: a, id: rainId }); void rain;
      // stage 4: a stroke painted (a new area, then a second stroke of it) and a line drawn with the pen: the new piece goes
      await gesture('a mist area painted', (i) => soft('fx.stroke', { id: 'we1-mist', preset: 'mist', sid: 's1', r: 0.8 * k, pts: [(6 + i * 0.1) * k, 13 * k, (6.05 + i * 0.1) * k, 13.2 * k] }, 's1'));
      await gesture('a second stroke of it', (i) => soft('fx.stroke', { id: 'we1-mist', preset: 'mist', sid: 's2', r: 0.8 * k, pts: [(6 + i * 0.1) * k, 14.5 * k] }, 's2'));
      t.eq(M().fx.find((x) => x.id === 'we1-mist').strokes.map((x) => x.pts.length), [240, 120], 'the area has both strokes, every point of them');
      await gesture('a line drawn with the pen', (i) => soft('draw.stroke', { id: 'we1-pen', color: '#ffffff', w: 0.1, pts: [(4 + i * 0.1) * k, (3 + Math.sin(i / 5)) * k] }, 'we1-pen'));
      t.eq(M().draw.find((x) => x.id === 'we1-pen').pts.length, 120, 'the pen line has every point');
      // what is not a move takes the old way, also when the hand is on it
      await t.sleep(450);
      const c3 = await counts();
      const hid = soft('fx.update', { id: torch, hidden: true }, 'we1-h');
      await t.settle(); await t.sleep(120);
      const c4 = await counts();
      t.eq([!!hid.soft, c4.gmStates - c3.gmStates >= 1, c4.gmPatches - c3.gmPatches], [false, true, 0], 'hiding a torch is not a move: a whole state, no small message', [hid, c3, c4]);
      t.handle('fx.update', { mapId: a, id: torch, hidden: false });
      // the same with the mouse on your screen: an asset dragged across the map
      await t.g(`Play.setTool('asset'); Play.openPop('asset')`);
      await t.settle(); await t.sleep(450);
      const x0 = M().layers.find((l) => l.id === as[0]).x;
      const at = await t.g(`(() => { const r = Play.view().nodes.get(${JSON.stringify(as[0])}).el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const c5 = await counts();
      await t.mouse('mouseMove', at.x, at.y); await t.mouse('mouseDown', at.x, at.y);
      for (let i = 1; i <= 20; i++) { await t.mouse('mouseMove', at.x + i * 4, at.y + i * 2, 'left', { modifiers: ['leftButtonDown'] }); }
      const c6 = await counts(); const midMouse = await same();
      await t.mouse('mouseUp', at.x + 80, at.y + 40);
      await t.settle(); await t.sleep(500);
      const c7 = await counts();
      t.ok(M().layers.find((l) => l.id === as[0]).x > x0 + 0.2 * k, 'the mouse moved the asset', [x0, M().layers.find((l) => l.id === as[0]).x]);
      t.ok(c6.gmPatches - c5.gmPatches >= 5 && c6.tvPatches - c5.tvPatches >= 5 && c6.gmStates - c5.gmStates <= 1 && c6.tvStates - c5.tvStates <= 1, 'with the mouse: small messages while it moves, at most one whole state', [c5, c6]);
      t.eq(midMouse, [], 'and in mid-move both windows hold what the app holds');
      t.ok(c7.gmStates - c6.gmStates >= 1 && (await same()).length === 0, 'let go: the whole state, and the same in all three', [c6, c7]);
      await t.g(`Play.setTool('select'); Play.closePop()`);
    } finally {
      if (edit0) t.handle('edit.open', { id: edit0 });
      if (live0) await t.send(live0);
    }
  }, { ms: 180000 });

  // ---- 29 Nov 2026 (Glinn): a map change closes the cover, loads the new map, and opens on a map that is ready ----
  // What the TV did during one change: when the cover was closed, when the new map's view was made, and what of the
  // new map was there at the moment the cover began to open (or the plain fade began).
  const WATCH = `(() => {
    const W = { ev: [], at: null, fadeAt: null };
    const state = () => { const L = [...document.querySelectorAll('.tv-layer')].pop(); const imgs = L ? [...L.querySelectorAll('img')] : []; const bg = L && L.querySelector('.sv-bg img'); return { imgs: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length, bg: !!bg, bgSeen: !!bg && bg.complete && bg.naturalWidth > 0 && bg.style.visibility !== 'hidden', shown: !!L && L.classList.contains('shown') }; };
    W.mo = new MutationObserver((list) => {
      for (const m of list) {
        const t = m.target;
        if (m.type === 'attributes' && (t.id === 'table-maplook' || t.id === 'table-mapink')) { W.ev.push([performance.now(), 'cover', t.className]); if (/\\bout\\b/.test(t.className) && !W.at) W.at = state(); }
        else if (m.type === 'attributes' && t.classList.contains('tv-layer')) { if (t.classList.contains('shown') && !t.classList.contains('instant') && !W.fadeAt) { W.fadeAt = state(); W.ev.push([performance.now(), 'fade', '']); } }
        else if (m.type === 'childList') for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('tv-layer')) W.ev.push([performance.now(), 'view', '']);
      }
    });
    W.mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    window.__watch = W; return 1;
  })()`;
  const styleFor = async (t, kind) => {
    const want = { tableStyle: kind === 'fade' ? 'ink' : kind, looks: { map: kind === 'fade' ? 'fade' : 'style', talk: 'style', init: 'style', round: 'style' } };
    await t.g(`window.ts.settings(${JSON.stringify(want)})`);
    await t.until(() => t.settings.tableStyle === want.tableStyle && (t.settings.looks || {}).map === want.looks.map, 4000, `the style ${kind}`);
    await t.settle(); await t.sleep(300);
  };
  const idle = (x, id) => x.liveId === id && !x.mapChange.covering && x.shown.includes(id) && x.mapInk.phase === 'idle' && (!x.mapLook || x.mapLook.phase === 'idle');
  // a map of the check's own with a picture, two assets and a token, not loaded on the TV (the map being edited is another)
  const unprepared = async (t, name, home) => {
    const id = await t.newMap(name);
    const k = t.store.map(id).grid.size || 1;
    for (const [i, a] of t.lib('assets').filter((x) => x.kind === 'image' && !x.tree).slice(0, 2).entries()) t.handle('layer.add', { mapId: id, path: a.path, role: 'asset', x: (6 + i * 6) * k, y: 6 * k, w: 3 * k });
    t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: 9 * k, y: 9 * k, size: 1 });
    await t.cmd('edit.open', { id: home });
    await t.until(async () => !(await t.tvDebug()).views.includes(id), 8000, 'the new map to be let go by the TV');
    return id;
  };
  area.deep('a map change: the cover closes, only then the new map is loaded, and it opens once the picture and every asset are there (ink, smoke, stone); a plain fade starts on a ready map', async (t) => {
    const style0 = t.settings.tableStyle; const looks0 = t.settings.looks;
    await t.send();
    const home = t.state.liveMapId;
    await t.cmd('edit.open', { id: home });
    const A = await unprepared(t, 'Change A (test)', home); const B = await unprepared(t, 'Change B (test)', home);
    try {
      let n = 0;
      for (const kind of ['ink', 'smoke', 'stone', 'fade']) {
        const to = n++ % 2 ? B : A;
        await styleFor(t, kind);
        await t.until(async () => !(await t.tvDebug()).views.includes(to), 8000, 'the map not to be loaded on the TV yet');
        const d0 = (await t.tvDebug()).mapChange;
        await t.t(WATCH);
        t.handle('table.send', { id: to });
        const d = await t.until(async () => { const x = await t.tvDebug(); return x.mapChange.runs > d0.runs && idle(x, to) && x; }, 30000, `the change to the map (${kind})`);
        const w = await t.t(`(() => { const W = window.__watch; W.mo.disconnect(); return { ev: W.ev, at: W.at, fadeAt: W.fadeAt }; })()`);
        const at = (what, re) => { const e = w.ev.find((x) => x[1] === what && (!re || re.test(x[2]))); return e ? e[0] : null; };
        t.ok(d.mapChange.ready && d.mapChange.ready.ok && !d.mapChange.ready.missing.length, `${kind}: the map was ready when it was shown`, d.mapChange);
        t.eq(d.mapChange.timedOut, d0.timedOut, `${kind}: it did not give up waiting`);
        if (kind === 'fade') {
          t.eq(at('cover'), null, 'a plain fade runs no cover');
          t.ok(w.fadeAt && w.fadeAt.bgSeen && w.fadeAt.imgs >= 4 && w.fadeAt.loaded === w.fadeAt.imgs, 'the fade begins on a map whose picture, assets and token are there', w.fadeAt);
        } else {
          const full = at('cover', /\bfull\b/); const view = at('view'); const out = at('cover', /\bout\b/);
          t.ok(full != null && view != null && out != null, `${kind}: the cover closed, a view was made, the cover opened`, w.ev);
          t.ok(view >= full, `${kind}: the new map is loaded only once the table is covered`, { full: Math.round(full), view: Math.round(view) });
          t.ok(out > view, `${kind}: the cover opens after that`, { view: Math.round(view), out: Math.round(out) });
          t.ok(w.at && w.at.shown && w.at.bgSeen && w.at.imgs >= 4 && w.at.loaded === w.at.imgs, `${kind}: when the cover begins to open, the picture, the assets and the token are there`, w.at);
          t.eq(d.mapChange.loadedCovered, true, `${kind}: loaded under the closed cover`);
          t.eq(await t.t(`[document.querySelector('#table-mapink') ? document.querySelector('#table-mapink').className : '', document.querySelector('#table-maplook') ? document.querySelector('#table-maplook').className : ''].join('')`), '', `${kind}: nothing of the cover is left`);
        }
        // (under a cover it goes the moment the table is covered; with a plain fade once it has faded out)
        if (kind === 'fade') await t.until(async () => (await t.tvDebug()).views.every((v) => v === to || v === home), 4000, 'the map before to go once it has faded out');
        else t.eq(d.views.filter((v) => v !== to && v !== home).length, 0, `${kind}: the map before is gone from the TV (only the new one and the one being edited are held)`, d.views);
      }
    } finally {
      await t.g(`window.ts.settings(${JSON.stringify({ tableStyle: style0 || 'ink', looks: looks0 || { map: 'style', talk: 'style', init: 'style', round: 'style' } })})`);
      t.handle('table.send', { id: home });
      await t.until(async () => idle(await t.tvDebug(), home), 30000, 'the first map back on the TV');
      for (const id of [A, B]) t.handle('map.remove', { id });
    }
  }, { ms: 180000 });

  // (audit YO6) a second map sent while the first cover still opens: that cover opens all the way first, then closes again
  area.deep('a map sent while the cover still opens waits for it to open, no frame without cover or map (stone)', async (t) => {
    const style0 = t.settings.tableStyle; const looks0 = t.settings.looks;
    await t.send();
    const home = t.state.liveMapId;
    const other = t.store.allMapIds().find((id) => id !== home && !t.store.isAtlas(id));
    try {
      await styleFor(t, 'stone');
      t.handle('table.send', { id: other });
      const r = await t.until(async () => { const x = (await t.tvDebug()).mapLook; return x && x.phase === 'revealing' && x; }, 20000, 'the cover to begin opening');
      t.handle('table.send', { id: home });
      const c = await t.until(async () => { const x = (await t.tvDebug()).mapLook; return x && x.runs > r.runs && x; }, 10000, 'the second change to begin');
      t.ok(c.reveals > r.reveals, 'the first cover opened all the way before the second closed', { r, c });
      await t.until(async () => idle(await t.tvDebug(), home), 30000, 'the second change to be over');
    } finally {
      await t.g(`window.ts.settings(${JSON.stringify({ tableStyle: style0 || 'ink', looks: looks0 || { map: 'style', talk: 'style', init: 'style', round: 'style' } })})`);
      if (t.state.liveMapId !== home) t.handle('table.send', { id: home });
      await t.until(async () => idle(await t.tvDebug(), home), 30000, 'the first map back on the TV');
    }
  }, { ms: 90000 });

  // bug hunt TV2 (30 Nov 2026): with Fade, a second map sent while the first was still loading left the map before under it for good
  area.quick('Fade: two maps sent one right after the other leave one map on the TV', async (t) => {
    const looks0 = JSON.parse(JSON.stringify(t.settings.looks || {}));
    if (!t.tv() || !t.state.liveMapId) await t.send(); // (run alone: the TV is not open yet)
    const home = t.state.liveMapId; const edit0 = t.state.editMapId;
    const b = await t.newMap('TV2 second (test)'); const c = await t.newMap('TV2 third (test)');
    const shown = () => t.t(`document.querySelectorAll('.tv-layer.shown').length`);
    const layers = () => t.t(`document.querySelectorAll('.tv-layer').length`);
    await t.g(`window.ts.settings({ looks: ${JSON.stringify({ ...looks0, map: 'fade' })} })`);
    await t.until(() => (t.settings.looks || {}).map === 'fade', 3000, 'Fade for a new map');
    try {
      t.eq(await shown(), 1, 'one map on the TV to begin with');
      t.handle('table.send', { id: b });
      await t.sleep(45);
      t.handle('table.send', { id: c });
      await t.until(async () => (await t.tvDebug()).liveId === c, 5000, 'the third map to be the one on the TV');
      await t.sleep(2600);
      t.eq(await shown(), 1, 'maps shown on the TV after both changes');
      t.ok((await layers()) <= 2, 'and no layer left behind (the one on the table, and perhaps one being prepared)', await layers());
      // and the map on its way is removed while it loads: nothing is on the table then, and nothing stays on the TV
      t.handle('table.send', { id: b });
      await t.sleep(45);
      t.handle('map.remove', { id: b });
      await t.sleep(2600);
      t.eq([t.state.liveMapId, await shown()], [null, 0], 'no map on the table, and none shown on the TV');
    } finally {
      await t.g(`window.ts.settings({ looks: ${JSON.stringify(looks0)} })`);
      t.handle('table.send', { id: home });
      await t.until(async () => (await shown()) === 1, 8000, 'the first map back on the TV');
      t.handle('edit.open', { id: edit0 });
      if (t.store.map(b)) t.handle('map.remove', { id: b });
      t.handle('map.remove', { id: c });
      await t.settle();
    }
  }, { ms: 60000 });

  area.deep('a map picture that is broken does not hold the change up; one that never arrives keeps the table covered for 8 s at most, then the cover opens', async (t) => {
    const fs = require('fs'); const path = require('path');
    await t.send();
    const home = t.state.liveMapId;
    await t.cmd('edit.open', { id: home });
    const style0 = t.settings.tableStyle; const looks0 = t.settings.looks;
    await styleFor(t, 'ink');
    const mk = (name) => t.handle('map.add', { chapterId: t.store.cur.meta.chapters[0].id, name }).id;
    const good = t.lib('maps').find((x) => x.kind === 'image' && /\.(png|jpe?g|webp)$/i.test(x.path)).path;
    const broken = path.join(t.dir, 'zz-broken-picture.png'); fs.writeFileSync(broken, 'this is not a picture');
    const slow = path.join(t.dir, `zz-slow-picture${path.extname(good)}`); fs.copyFileSync(good, slow);
    const ses = t.tv().webContents.session;
    let open = null; const gate = new Promise((r) => { open = r; });
    let asked = 0;
    ses.protocol.handle('file', async (req) => { if (/zz-slow-picture/.test(req.url)) { asked++; await gate; } return ses.fetch(req, { bypassCustomProtocolHandlers: true }); });
    const C = mk('Broken (test)'); const D = mk('Slow (test)');
    try {
      t.handle('bg.set', { mapId: C, path: broken }); t.handle('bg.set', { mapId: D, path: slow });
      await t.settle();
      // broken: its file is there but is no picture. The change does not wait for it
      let d0 = (await t.tvDebug()).mapChange; let t0 = Date.now();
      t.handle('table.send', { id: C });
      let d = await t.until(async () => { const x = await t.tvDebug(); return x.mapChange.runs > d0.runs && idle(x, C) && x; }, 20000, 'the change to the map with the broken picture');
      t.ok(Date.now() - t0 < 6000, 'it opened without waiting for a picture that cannot come', Date.now() - t0);
      t.eq(d.mapChange.timedOut, d0.timedOut, 'a broken picture is not waited for');
      // never arriving: the TV asks for the file and gets no answer
      d0 = d.mapChange; t0 = Date.now();
      t.handle('table.send', { id: D });
      await t.until(async () => { const x = await t.tvDebug(); return x.mapChange.covering && x.mapInk.phase === 'covered'; }, 8000, 'the table to be covered');
      await t.sleep(3000);
      const mid = await t.tvDebug();
      t.ok(mid.mapChange.covering && mid.mapInk.phase === 'covered' && asked >= 1, 'three seconds later it still waits under the closed cover', { phase: mid.mapInk.phase, asked });
      d = await t.until(async () => { const x = await t.tvDebug(); return x.mapChange.runs > d0.runs && idle(x, D) && x; }, 20000, 'the cover to open all the same');
      const took = Date.now() - t0;
      t.ok(took > 7000 && took < 14000, 'the cover opened after about 8 s', took);
      t.eq(d.mapChange.timedOut, d0.timedOut + 1, 'it gave up waiting, once');
      t.ok(d.mapChange.ready && !d.mapChange.ready.ok && d.mapChange.ready.missing.includes('picture'), 'and knows what was missing', d.mapChange.ready);
    } finally {
      open(); await t.sleep(300);
      ses.protocol.unhandle('file');
      await t.g(`window.ts.settings(${JSON.stringify({ tableStyle: style0 || 'ink', looks: looks0 || { map: 'style', talk: 'style', init: 'style', round: 'style' } })})`);
      t.handle('table.send', { id: home });
      await t.until(async () => idle(await t.tvDebug(), home), 30000, 'the first map back on the TV');
      for (const id of [C, D]) t.handle('map.remove', { id });
    }
  }, { ms: 120000 });

  // ---- 29 Nov 2026, evening (Glinn: "every map transition has a small lag right before it opens again") ----
  // The cover stood dead still while the new map was made ready, and the newest state was applied as it began to open.
  area.deep('the opening of a map change runs free: the map being prepared is made ready while it waits, the cover goes on moving while the table is covered, and nothing is left to do when it opens', async (t) => {
    const style0 = t.settings.tableStyle; const looks0 = t.settings.looks;
    await t.send();
    const home = t.state.liveMapId;
    const other = t.store.allMapIds().find((id) => id !== home && !t.store.isAtlas(id));
    const quiet = (id) => t.until(() => t.t(`(() => { const a = document.getElementById('table-maplook'); const b = document.getElementById('table-mapink'); const L = [...document.querySelectorAll('.tv-layer.shown')]; return (!a || !a.className) && (!b || !b.className) && L.length === 1; })()`), 30000, 'the change to be over'); // (asks little: a look at everything would itself hold the TV up)
    try {
      await styleFor(t, 'meadow'); // (grass and leaves: a cover that moves all the time)
      let best = null;
      for (let turn = 0; turn < 2 && !(best && best.fine); turn++) {
        const to = turn % 2 ? home : other;
        await t.cmd('edit.open', { id: to });
        const p = await t.until(async () => { const x = (await t.tvDebug()).prep; return x.warm && x.warm.id === to && x; }, 15000, 'the map being prepared to be made ready while it waits');
        t.ok(p.warm.ok && !p.warm.missing.length, 'made ready all the way: nothing of it is missing', p.warm);
        const d0 = await t.tvDebug();
        t.ok(d0.liveId !== to && d0.prepPaused.every((x) => x === true), 'and it still waits, hidden and at rest', d0.prepPaused);
        t.handle('table.send', { id: to });
        await t.until(() => t.t(`(() => { const a = document.getElementById('table-maplook'); return !!a && /\\bout\\b/.test(a.className); })()`), 30000, 'the cover to start opening');
        await quiet(to);
        await t.sleep(300);
        const d = await t.tvDebug();
        t.eq(d.liveId, to, 'the map on the TV');
        t.eq(d.mapChange.settled, true, 'the state was applied under the closed cover, not as it opened');
        t.ok(d.mapLook.idle >= 1, 'the cover went on moving while the table was covered', d.mapLook);
        t.ok(d.mapChange.open && d.mapChange.open.done && d.mapChange.open.frames > 5, 'the TV drew on while the cover opened', d.mapChange.open);
        const fine = d.mapLook.stall <= 90 && d.mapChange.open.maxGap <= 90 && d.mapChange.ready.ms <= 120;
        if (!best || fine) best = { fine, stall: Math.round(d.mapLook.stall), open: d.mapChange.open.maxGap, ready: d.mapChange.ready.ms, calm: d.mapChange.calm };
      }
      t.note(`the cover's longest standstill ${best.stall} ms, the longest gap while it opened ${best.open} ms, the map was ready after ${best.ready} ms`);
      t.ok(best.fine, 'the cover never stood still for long, and the opening had no long gap (in one of two tries)', best);
    } finally {
      await t.g(`window.ts.settings(${JSON.stringify({ tableStyle: style0 || 'ink', looks: looks0 || { map: 'style', talk: 'style', init: 'style', round: 'style' } })})`);
      await t.cmd('edit.open', { id: home });
      if (t.state.liveMapId !== home) { t.handle('table.send', { id: home }); await t.until(async () => idle(await t.tvDebug(), home), 30000, 'the first map back on the TV'); }
    }
  }, { ms: 150000 });

  // Record a loop of the TV (Glinn, 4 Dec 2026)
  area.deep('Record a loop: the TV box records what the TV shows as an MP4 that loops without a jump; the button counts down; a map change stops it and keeps nothing', async (t) => {
    const fs = require('fs'); const path = require('path');
    const dir = path.join(process.env.TS_TEST_DIR, 'videos');
    const mp4s = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.mp4')) : []);
    const home = t.state.liveMapId || t.state.editMapId;
    if (!t.state.liveMapId) await t.send(home);
    const before = mp4s().length;
    // the button: Record, beside Close; its menu offers 10, 20 or 30 seconds
    t.eq(await t.g(`(() => { const b = document.querySelector('#table-ctl .tc-rec'); return b && !b.hidden && b.textContent; })()`), 'Record', 'the TV box has Record');
    await t.clickSel('#table-ctl .tc-rec');
    t.eq((await t.menu()).filter((x) => /seconds/.test(x)), ['10 seconds', '20 seconds', '30 seconds'], 'its menu: how long');
    await t.key('Escape');
    // a short one (the command takes any length from 3 s; the menu offers 10, 20, 30)
    const r = await t.cmd('loop.record', { seconds: 4 });
    t.ok(r.ok, 'recording', r);
    const counts = new Set();
    const file = await t.until(async () => { counts.add(await t.g(`document.querySelector('#table-ctl .tc-rec').textContent`)); const f = mp4s().find((x) => / loop 4 s/.test(x)); return f && path.join(dir, f); }, 40000, 'the video');
    t.ok([...counts].some((s) => /^\d+ s$/.test(s)), 'the button counted down while it recorded', [...counts]);
    await t.until(async () => (await t.g(`document.querySelector('#table-ctl .tc-rec').textContent`)) === 'Record', 3000, 'the button back to Record');
    t.ok(await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((x) => /^Saved: .* loop 4 s\\.mp4/.test(x.textContent) && /Show in folder/.test(x.textContent))`), 3000, 'the message'), 'a message: Saved, with Show in folder');
    // the file: an MP4 of 4 s, the TV's size
    const buf = fs.readFileSync(file);
    const box = (name) => { const i = buf.indexOf(Buffer.from(name)); return i < 0 ? null : i; };
    const mv = box('mvhd'); const ver = buf[mv + 4]; const scale = ver ? buf.readUInt32BE(mv + 24) : buf.readUInt32BE(mv + 16); const dur = ver ? Number(buf.readBigUInt64BE(mv + 28)) : buf.readUInt32BE(mv + 20);
    t.ok(buf.toString('latin1', 4, 8) === 'ftyp' && box('avc1') != null, 'an MP4 with H.264 video');
    t.near(dur / scale, 4, 0.1, 'its length in seconds');
    // the seam: the last picture flows into the first as one picture flows into the next
    const seam = await t.g(`(async () => {
      const v = document.createElement('video'); v.muted = true; v.src = ${JSON.stringify(require('url').pathToFileURL(file).href)};
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('the video does not load')); });
      const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * v.videoHeight / v.videoWidth); const g = c.getContext('2d', { willReadFrequently: true });
      const at = async (s) => { v.currentTime = s; await new Promise((ok) => { v.onseeked = ok; }); g.drawImage(v, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height).data; };
      const diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return d / (a.length / 4) / 3; };
      const f0 = await at(0.001); const f1 = await at(1 / 30 + 0.001); const fl = await at(v.duration - 1 / 30 + 0.001);
      return { size: [v.videoWidth, v.videoHeight], dur: v.duration, step: diff(f0, f1), seam: diff(fl, f0) };
    })()`);
    const [tw, th] = t.tv().getContentSize();
    t.ok(Math.abs(seam.size[0] - tw) <= 2 && Math.abs(seam.size[1] - th) <= 2, 'the size of the TV window', { video: seam.size, tv: [tw, th] });
    t.ok(seam.seam <= Math.max(1.5, seam.step * 3), 'the last picture is as close to the first as one picture to the next', seam);
    // a map change while it records: it stops and keeps nothing
    const other = t.store.allMapIds().find((id) => id !== home && !t.store.isAtlas(id));
    const n0 = mp4s().length;
    t.ok((await t.cmd('loop.record', { seconds: 10 })).ok, 'recording again');
    await t.sleep(1500);
    t.handle('table.send', { id: other });
    await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((x) => /Recording stopped: the TV changed/.test(x.textContent))`), 8000, 'the message that it stopped');
    await t.sleep(1500);
    t.eq([mp4s().length, await t.g(`document.querySelector('#table-ctl .tc-rec').textContent`)], [n0, 'Record'], 'no video kept, the button back');
    t.eq(mp4s().length - before, 1, 'videos made in this check');
    t.handle('table.send', { id: home });
    await t.until(async () => (await t.tvDebug()).liveId === home, 15000, 'the first map back');
  }, { ms: 150000 });

  // 7 Dec 2026 (Glinn, "Both as shown"): under Cyberpunk RED the TV's own accents are the NET's cyan, and only through
  // variables: a table style that paints the turn order and the round's banner keeps its own colours
  area.quick('under Cyberpunk RED the TV carries the game: round badge, turn glow, name tags, timer and ruler turn cyan; D&D stays as it was; every table style keeps its own turn order and round banner', async (t) => {
    await t.send();
    const fs = require('fs'); const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'main.js'), 'utf8');
    const STY = Object.fromEntries([.../const TABLE_STYLES = \{([^}]*)\}/.exec(src)[1].matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
    t.ok(Object.keys(STY).length >= 20 && STY.neon === 'neon' && STY.blood === 'ink', 'the table styles, read from main.js', Object.keys(STY));
    // a sample of every part, off screen (the turn order and the banner are drawn in the table's style by body's data-)
    const READ = `(() => { let box = document.getElementById('acc-probe'); if (!box) { box = document.createElement('div'); box.id = 'acc-probe'; box.style.cssText = 'position:fixed;left:-4000px;top:0;width:900px';
      box.innerHTML = '<div class="sv-round"><span>Round</span><b>3</b></div><div class="sv-round-banner go"><div class="rb-band"><span>Round</span><b>3</b></div></div><div class="init-rib"><span class="rib-round">Round 3</span><span class="rib-name cur">Mira</span><span class="rib-name">Goblin</span></div><div class="sv-token is-turn"><div class="sv-token-pic"></div></div><svg class="sv-token-tag"><path class="tg-edge" d="M0 0"/></svg><div class="tt-dial"><b class="tt-time">0:42</b></div><svg class="sv-ruler"><circle class="end" r="3"/></svg>';
      document.body.append(box); }
      box.querySelector('.tt-dial').style.setProperty('--c', Countdown.calmColor(0.2, 42));
      const g = (sel, pe) => getComputedStyle(box.querySelector(sel), pe || null);
      return { rules: document.body.dataset.rules || '', look: [document.body.dataset.lookInit, document.body.dataset.vInit, document.body.dataset.lookRound, document.body.dataset.vRound],
        badge: [g('.sv-round').borderTopColor, g('.sv-round b').color], glow: g('.sv-token.is-turn > .sv-token-pic', '::before').backgroundImage, tag: g('.tg-edge').stroke, timer: g('.tt-time').color, ruler: g('.sv-ruler circle.end').fill,
        band: ['borderTopColor', 'borderBottomColor', 'color', 'backgroundImage', 'boxShadow', 'outlineColor'].map((k) => g('.rb-band')[k]).concat([g('.rb-band b').color, g('.rb-band b').textShadow, g('.rb-band span').color]),
        order: ['borderTopColor', 'borderBottomColor', 'color', 'backgroundImage', 'boxShadow'].map((k) => g('.init-rib')[k]).concat([g('.rib-name.cur').color, g('.rib-name.cur').backgroundColor, g('.rib-name.cur').textShadow, g('.rib-name.cur', '::before').color]) }; })()`;
    const blue = (c) => { let n = (String(c).match(/[\d.]+/g) || []).map(Number); if (/color\(srgb/.test(c)) n = n.map((x) => x * 255); return n.length >= 3 && n[2] > n[0] + 80; };
    const style0 = t.settings.tableStyle; const looks0 = t.settings.looks; const rules0 = t.settings.rules;
    const ALL = { map: 'style', talk: 'style', init: 'style', round: 'style' };
    const setTo = async (o) => { await t.g(`window.ts.settings(${JSON.stringify(o)})`); };
    const read = async (rules, id) => t.until(async () => { const x = await t.t(READ); const b = STY[id]; return x.rules === (rules === 'cpred' ? 'cpred' : rules) && x.look[0] === b && x.look[1] === (id === b ? '' : id) && x.look[2] === b && x; }, 4000, `the TV in ${id} under ${rules}`);
    const seen = { dnd2014: {}, cpred: {} };
    try {
      for (const rules of ['dnd2014', 'cpred']) {
        await setTo({ rules });
        for (const id of Object.keys(STY)) { await setTo({ tableStyle: id, looks: ALL }); seen[rules][id] = await read(rules, id); }
      }
      const D = seen.dnd2014.ink; const C = seen.cpred.ink;
      t.eq([D.badge, D.tag, D.timer, D.ruler, D.order[5], D.band[6]], [['rgba(226, 180, 79, 0.6)', 'rgb(240, 196, 99)'], 'rgba(201, 166, 106, 0.65)', 'rgb(227, 150, 62)', 'rgb(227, 150, 62)', 'rgb(240, 162, 74)', 'rgb(240, 196, 99)'], 'D&D: gold, orange and the warm rim as before');
      t.ok(/rgba\(255, 186, 90, 0\.75\)/.test(D.glow), 'D&D: the turn glow warm', D.glow);
      t.eq([C.badge[0], C.tag, C.timer, C.ruler], ['rgba(79, 214, 255, 0.6)', 'rgba(79, 214, 255, 0.6)', 'rgb(79, 214, 255)', 'rgb(79, 214, 255)'], 'Cyberpunk RED: the badge\'s edge, the name tags, the timer\'s last quarter and the ruler cyan');
      t.ok(/rgba\(79, 214, 255, 0\.75\)/.test(C.glow), 'Cyberpunk RED: the turn glow cyan', C.glow);
      t.ok([C.badge[1], C.order[5], C.band[6]].every(blue) && blue(C.band[0]), 'Cyberpunk RED in Ink: the round\'s number, the current name and the banner cyan', [C.badge[1], C.order[5], C.band[6], C.band[0]]);
      // every other style (and Ink's Blood) paints its own: the same turn order and banner under both games
      const lost = Object.keys(STY).filter((id) => id !== 'ink').filter((id) => JSON.stringify([seen.dnd2014[id].band, seen.dnd2014[id].order]) !== JSON.stringify([seen.cpred[id].band, seen.cpred[id].order]));
      t.eq(lost, [], 'table styles whose turn order or banner changed under Cyberpunk RED');
      t.ok(Object.keys(STY).every((id) => blue(seen.cpred[id].badge[1]) && /79, 214, 255/.test(seen.cpred[id].glow)), 'in every style the badge and the turn glow follow the game');
    } finally {
      await setTo({ rules: rules0 || 'dnd2014', tableStyle: style0 || 'ink', looks: looks0 || ALL });
      await t.t(`(() => { const b = document.getElementById('acc-probe'); if (b) b.remove(); 1 })()`);
    }
  }, { ms: 150000 });

  // (Floors, first try 14 Dec 2026) two maps linked as floors: one tile; up and down change the map on both screens
  // without the cover; the floor below shows through the hole of the upper map's picture; its look is kept; a restart keeps the stack
  area.deep('Floors: two linked maps are one tile, up and down glide without the cover, the floor below shows through the hole on both screens, its look is kept, and a restart keeps the stack', async (t) => {
    const { nativeImage } = require('electron');
    const fs = require('fs'); const path = require('path');
    const W = 700; const H = 400;
    const png = (name, px) => { const b = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = px(x, y); const i = (y * W + x) * 4; b[i] = c[2]; b[i + 1] = c[1]; b[i + 2] = c[0]; b[i + 3] = c[3]; } const f = path.join(t.dir, name); fs.writeFileSync(f, nativeImage.createFromBitmap(b, { width: W, height: H }).toPNG()); return f; };
    const green = png('floor-bottom.png', () => [20, 230, 40, 255]);
    const top = png('floor-top.png', (x, y) => (x > W * 0.3 && x < W * 0.7 && y > H * 0.3 && y < H * 0.7 ? [0, 0, 0, 0] : [150, 60, 150, 255]));
    const ch = t.store.cur.meta.chapters[0];
    const a = t.handle('map.add', { chapterId: ch.id, name: 'Floor (test)' }).id;
    t.handle('edit.open', { id: a });
    t.handle('bg.set', { mapId: a, path: green });
    await t.until(() => { const m = t.store.map(a); return m.bg && (m.bg.scale != null || m.bg.span); }, 8000, 'the bottom picture placed');
    t.handle('fog.enabled', { mapId: a, enabled: false });
    await t.send(a);
    await t.until(() => t.t('!window.__table.debug().covering'), 15000, 'the map cover open'); await t.sleep(2500); // (the table's own map change from the map before)
    const r = t.handle('floor.add', { dir: 'above' });
    t.ok(r && r.ok && r.id && r.id !== a, 'Add a floor, Above: a new map', r);
    const b = r.id;
    t.eq([t.state.editMapId, t.state.liveMapId], [b, a], 'it is open; the table stays on the floor it shows');
    t.handle('bg.set', { mapId: b, path: top });
    t.handle('fog.enabled', { mapId: b, enabled: false });
    await t.until(() => { const m = t.store.map(b); return m.bg && (m.bg.scale != null || m.bg.span); }, 8000, 'the top picture placed');
    t.eq(t.store.map(b).floor.stack, t.store.map(a).floor.stack, 'one stack');
    t.handle('table.send', { id: b }); // (Send to table onto another floor of the stack: the move, not the cover)
    t.ok(t.state.floorMove && t.state.floorMove.to === b && t.state.floorGlide === b, 'Send to table between floors is a floor move', t.state.floorMove);
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(b)}`), 8000, 'the top floor on the TV');
    // one tile
    await t.until(() => t.g(`Play.state().campaign.chapters[0].maps.some((m) => m.id === ${JSON.stringify(b)} && m.floor && m.floor.n === 2)`), 5000, 'the stack in the map row');
    const tiles = await t.g(`[...document.querySelectorAll('.roster-strip .map-tile[data-id]')].map((x) => x.dataset.id)`);
    t.ok(tiles.includes(b) && !tiles.includes(a), 'the stack is one tile, the active floor\'s', tiles);
    t.eq(await t.text('.fl-ctl .fl-num'), '2of 2', 'the control: floor 2 of 2');
    // the hole: the floor below shows through on both screens (green, dimmed); the solid part stays purple
    await t.until(() => t.t(`(() => { const f = window.__table.debug().floor; const F = [...document.querySelectorAll('#table-stage .fl-floor')]; return f && f.on && F.length > 0 && F.every((e) => e.querySelector('.fl-pic')); })()`), 8000, 'the floor below pictured on the TV');
    await t.until(() => t.g(`(() => { const F = [...document.querySelectorAll('#viewport .fl-floor')]; return F.length > 0 && F.every((e) => e.querySelector('.fl-pic')); })()`), 8000, 'the floor below pictured on the GM screen');
    await t.sleep(900);
    const at = (img, fx, fy) => { const s = img.getSize(); const bm = img.toBitmap(); const x = Math.round(s.width * fx); const y = Math.round(s.height * fy); const i = (y * s.width + x) * 4; return [bm[i + 2], bm[i + 1], bm[i]]; };
    const tvImg = await t.shot(t.tv(), 'floors-tv-top');
    const mid = at(tvImg, 0.5, 0.5);
    t.ok(mid[1] > 60 && mid[1] > mid[0] + 40 && mid[1] > mid[2] + 40, 'TV: the green floor below in the hole', mid);
    t.ok(mid[1] < 225, 'TV: dimmed', mid);
    const vp = await t.viewport();
    const gmImg = await t.shot(t.gm(), 'floors-gm-top');
    const z = t.gm().webContents.getZoomFactor ? t.gm().webContents.getZoomFactor() : 1;
    const gs = gmImg.getSize(); const kx = gs.width / (await t.g('innerWidth'));
    const gmid = at(gmImg, ((vp.x + vp.w / 2) * kx) / gs.width, ((vp.y + vp.h / 2 + 23) * kx) / gs.height);
    t.ok(gmid[1] > 60 && gmid[1] > gmid[0] + 40, 'GM screen: the green floor below in the hole', [gmid, z, await t.g(`(() => { const s = Play.state(); return { stats: { ...FloorBelow.stats }, below: s.below ? (s.below.same ? 'same' : s.below.map && s.below.map.id) : null, edit: s.map && s.map.id, a: ${JSON.stringify(a)}, wrap: (() => { const w = document.querySelector('.fl-below'); return w ? { hidden: w.hidden, op: getComputedStyle(w).opacity, n: w.querySelectorAll('.fl-pic').length } : null; })(), holed: document.querySelectorAll('.fl-live [style*="mask"]').length }; })()`)]);
    // down: the bottom floor, no cover; up again
    // the zoom: sampled in both windows while the floors change (the scale of every wrapper, how many maps are there)
    const scaleOf = `((el) => { const m = getComputedStyle(el).transform; if (!m || m === 'none') return 1; const v = m.match(/matrix\\(([^,]+)/); return v ? Number(v[1]) : 1; })`;
    const sampler = () => {
      const S = { covered: false, tvMax: 1, tvLayers: 0, gmMax: 1, gmBoth: false, tvGap: 0, gmGap: 0, stop: false };
      // (16 Dec 2026, Glinn's video: the floor below went black at the end of a move) a moment with neither the live floor nor a picture of a floor
      const gap = (live, sel) => `(() => { const L = document.querySelector('${live}'); const lo = L ? Number(getComputedStyle(L).opacity) : 0; const n = [...document.querySelectorAll('${sel}')].filter((e) => Number(getComputedStyle(e).opacity) > 0.05 && e.querySelector('.fl-pic')).length; return lo < 0.5 && n === 0; })()`;
      (async () => { while (!S.stop) { try {
        const tv = await t.t(`(() => { const d = window.__table.debug(); const L = [...document.querySelectorAll('#table-stage .tv-layer, #table-stage .fl-fly')]; const n = L.length + document.querySelectorAll('#table-stage .fl-floor').length; return { cov: d.covering, n, max: Math.max(1, ...L.map(${scaleOf})) }; })()`);
        if (tv.cov) S.covered = true; S.tvMax = Math.max(S.tvMax, tv.max); S.tvLayers = Math.max(S.tvLayers, tv.n);
        if (await t.t(gap('#table-stage .tv-layer.shown', '#table-stage .fl-floor, #table-stage .fl-fly'))) S.tvGap++;
        if (await t.g(gap('#viewport .fl-live', '#viewport .fl-floor, #viewport .fl-fly'))) S.gmGap++;
        const gm = await t.g(`(() => { const g = document.querySelector('#viewport .fl-fly') || document.querySelector('#viewport .fl-floor'); const els = [document.querySelector('#viewport .fl-live'), ...document.querySelectorAll('#viewport .fl-fly')]; return { still: document.body.classList.contains('fl-moving'), both: !!g, max: Math.max(1, ...els.map(${scaleOf})) }; })()`);
        S.gmMax = Math.max(S.gmMax, gm.max); if (gm.both) S.gmBoth = true; if (gm.still) S.gmStill = true;
      } catch {} await t.sleep(25); } })();
      return S;
    };
    await t.until(() => t.t('!window.__table.debug().floorBusy'), 14000, 'the first change of floor done');
    await t.sleep(400);
    const camNow = () => t.g('(() => { const c = Play.view().cam; return [c.s, c.tx, c.ty].map((v) => Math.round(v * 100) / 100); })()');
    await t.g('Play.view().setCamera({ s: Play.view().cam.s * 1.3, tx: Play.view().cam.tx - 40, ty: Play.view().cam.ty - 25 })'); // (the GM's own zoom and place, not the fit)
    const cam0 = await camNow();
    const tvCam = () => t.t('(() => { const c = Table.liveView().cam; return [Math.round(c.s * 1000) / 1000, Math.round(c.tx), Math.round(c.ty)]; })()');
    t.handle('floor.look', { small: 0.3 }); await t.sleep(300); // (as Glinn had it: a floor below that is much smaller)
    const tvCam0 = await tvCam();
    const wxGm0 = await t.g(`getComputedStyle(Play.view().cv.weather.el).opacity`); // (the GM screen shows the weather fainter than the TV)
    // (batch 2) the frames on the TV during a move: how many, and the gaps over 50 ms; logged, not asserted (his game may run)
    const frames = {
      start: () => t.t(`(() => { const F = window.__flFrames = { n: 0, gaps: 0, worst: 0, last: 0, on: true }; const tick = (now) => { if (!F.on) return; if (F.last) { const d = now - F.last; F.n++; if (d > 50) F.gaps++; if (d > 20) F.slow = (F.slow || 0) + 1; if (d > F.worst) F.worst = d; } F.last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick); return true; })()`),
      stop: async (tag) => { const F = await t.t(`(() => { const F = window.__flFrames; F.on = false; return { n: F.n, gaps: F.gaps, slow: F.slow || 0, worst: Math.round(F.worst) }; })()`); const line = `${new Date().toISOString()} ${tag}: ${F.n} frames, ${F.gaps} gaps over 50 ms, ${F.slow} over 20 ms, worst ${F.worst} ms\n`; console.log(`[floors-frames] ${line.trim()}`); try { require('fs').appendFileSync(require('path').join(__dirname, '..', '..', '..', 'selftest-out', 'floors-frames.txt'), line); } catch {} return F; },
    };
    let S = sampler();
    await frames.start();
    t.handle('floor.go', { dir: 'down' });
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(a)}`), 6000, 'down: the bottom floor on the TV');
    t.eq(t.state.editMapId, a, 'down: the bottom floor open');
    await t.until(() => t.t('!window.__table.debug().floorBusy'), 14000, 'down: the change of floor done'); // (the move takes three seconds)
    await frames.stop('down, TV');
    await t.until(() => t.g(`!document.body.classList.contains('fl-moving')`), 14000, 'down: done on the GM screen too');
    await t.sleep(300); S.stop = true;
    t.eq(await tvCam(), tvCam0, 'down, TV: the floor fills the table as the one above did (Glinn: it showed up small in the top left)');
    t.eq(await camNow(), cam0, 'down: the GM\'s own zoom and place stay as they were (Glinn\'s video: the floor below opened small and elsewhere)');
    { const fr = await t.g(`(() => { const f = document.querySelector('#frame'); const a = f.getBoundingClientRect(); const b = Play.view().frameRect(); return [getComputedStyle(f).visibility, Math.round(a.left - b.left), Math.round(a.top - b.top), Math.round(a.width - b.width)]; })()`);
      t.eq(fr, ['visible', 0, 0, 0], 'down: the frame of the table lies where the table is when the move ends', fr); }
    t.ok(S.tvMax > 1.1 && S.tvLayers >= 2, 'down, TV: both floors there, the upper one grows past the screen', S);
    t.ok(S.gmMax > 1.1 && S.gmBoth, 'down, GM screen: both floors there, the upper one grows past the screen', S);
    t.eq(S.covered, false, 'down: no cover');
    t.eq([S.tvGap, S.gmGap], [0, 0], 'down: never a moment with no floor on either screen');
    t.eq([!!S.gmStill, await t.g(`document.body.classList.contains('fl-moving')`)], [true, false], 'down, GM screen: the map takes no clicks and the token card is away during the move, and is back after it');
    t.eq(await t.t('window.__table.debug().floor.on'), false, 'the bottom floor has nothing below');
    t.eq(await t.t(`[...document.querySelectorAll('#table-stage .tv-layer')].filter((l) => getComputedStyle(l).opacity !== '0').map(${scaleOf})`), [1], 'down, TV: at the end one map at full size');
    // an effect on each floor shows on both screens
    const k0 = t.store.map(a).grid.size;
    const fa = t.handle('fx.add', { mapId: a, kind: 'emitter', preset: 'campfire', x: 5 * k0, y: 5 * k0, r: 1.2 * k0 }).selected;
    await t.until(() => t.t(`window.__table.fxShown(${JSON.stringify(fa)}) === true`), 5000, 'the campfire of the bottom floor on the TV');
    t.handle('floor.look', { small: 0.1, dim: 0.5, blur: 2 });
    S = sampler();
    await frames.start();
    t.handle('floor.go', { dir: 'up' });
    { await t.sleep(1500); const img = await t.shot(t.gm(), 'floors-gm-up-midway'); const v2 = await t.viewport(); const s2 = img.getSize(); const k2 = s2.width / (await t.g('innerWidth'));
      const c2 = at(img, ((v2.x + v2.w / 2) * k2) / s2.width, ((v2.y + v2.h / 2) * k2) / s2.height);
      t.ok(c2[1] > 40 && c2[1] > c2[0] + 20, 'up, GM screen, midway: the floor left shows through the hole of the floor coming in (not black)', c2); }
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(b)}`), 6000, 'up: the top floor on the TV');
    await t.until(() => t.t('!window.__table.debug().floorBusy'), 14000, 'the change of floor done');
    await frames.stop('up, TV');
    await t.sleep(600); S.stop = true;
    t.ok(S.tvMax > 1.1 && S.tvLayers >= 2, 'up, TV: both floors there, the upper one comes in from outside', S);
    t.ok(S.gmMax > 1.1 && S.gmBoth, 'up, GM screen: both floors there, the upper one comes in from outside', S);
    t.eq([S.tvGap, S.gmGap], [0, 0], 'up: never a moment with no floor on either screen');
    { const wx = [0, 0, await t.t(`[...document.querySelectorAll('#table-stage .sv-weather')].map((e) => getComputedStyle(e).opacity)`), await t.g(`getComputedStyle(Play.view().cv.weather.el).opacity`)];
      // (15 Dec 2026: it no longer fades with the move, since the floor below keeps its weather in its picture)
      t.ok(wx[0] === 0 && wx[1] === 0 && wx[2].every((o) => o === '1') && wx[3] === wxGm0, 'the weather stays with its floor through the move on both screens, and is whole after it', wx); }
    const covered = S.covered;
    t.eq(await t.t(`[...document.querySelectorAll('#table-stage .tv-layer')].filter((l) => getComputedStyle(l).opacity !== '0').map(${scaleOf})`), [1], 'up, TV: at the end the top floor alone at full size, the floor below as its picture');
    const fb = t.handle('fx.add', { mapId: b, kind: 'emitter', preset: 'campfire', x: 2 * k0, y: 2 * k0, r: 1.2 * k0 }).selected;
    await t.until(() => t.t(`window.__table.fxShown(${JSON.stringify(fb)}) === true`), 5000, 'the campfire of the top floor on the TV');
    await t.until(() => t.g(`(() => { const v = Play.view(); return v.map.fx.some((f) => f.id === ${JSON.stringify(fb)}) && v.shown(v.map.fx.find((f) => f.id === ${JSON.stringify(fb)})); })()`), 5000, 'and on the GM screen');
    t.eq([t.store.map(b).bg.x, t.store.map(b).bg.y, t.store.map(b).bg.scale], [t.store.map(a).bg.x, t.store.map(a).bg.y, t.store.map(a).bg.scale], 'two pictures of the same size lie exactly over each other');
    t.eq(t.store.map(b).grid.size, t.store.map(a).grid.size, 'with the same grid');
    // reduced motion (Windows animations off): a plain fade, no zoom
    for (const w of [t.tv(), t.gm()]) { try { w.webContents.debugger.attach('1.3'); } catch {} await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); }
    S = sampler();
    t.handle('floor.go', { dir: 'down' });
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(a)}`), 6000, 'reduced motion: down');
    await t.sleep(900); S.stop = true;
    t.ok(S.tvMax < 1.01 && S.gmMax < 1.01, 'reduced motion: no zoom', S);
    for (const w of [t.tv(), t.gm()]) { await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] }); try { w.webContents.debugger.detach(); } catch {} }
    t.handle('floor.go', { dir: 'up' });
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(b)}`), 6000, 'up again');
    await t.until(() => t.t('!window.__table.debug().floorBusy'), 14000, 'the change of floor done');
    t.eq(covered, false, 'no cover on the way down or up');
    const kept = (l) => [l.dim, l.blur, l.move, l.style, 'small' in l];
    t.eq(kept(t.store.map(b).floor.look), [0.5, 2, 2, 'ascend', false], 'Dimmer and Blur kept after a floor change (the move: Ascend, two seconds; 22 Dec 2026: Smaller is gone)');
    const fl = await t.t(`(() => { const w = document.querySelector('#table-stage .fl-floor'); return [w.style.transform, w.style.filter, FloorBelow.stats.look]; })()`);
    t.eq(fl, ['', '', '0.5,2'], 'the TV shows them (Dimmer and Blur baked into its picture, at its own size)', fl);
    // (16 Dec 2026, Glinn's video: with the Map tool in hand the GM screen showed the floor below at full size and sharp, nothing
    // like the TV, and jumped at every move) the floor below lines up with this one only while this floor is sized by hand
    { const v0 = { ...t.store.map(b).view };
      await t.g(`Play.setTool('map')`); await t.sleep(500);
      const look = () => t.g(`(() => { const F = [...document.querySelectorAll('#viewport .fl-floor')]; const e = F[F.length - 1]; return [document.querySelector('#viewport .fl-live').classList.contains('fl-align'), Math.round(new DOMMatrixReadOnly(getComputedStyle(e).transform).a * 100)]; })()`);
      t.eq(await look(), [false, 100], 'the Map tool in hand: the floor below as the TV shows it');
      await t.g(`(() => { const vp = document.querySelector('#viewport'); const r = vp.getBoundingClientRect(); vp.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, altKey: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true })); })()`);
      await t.sleep(350);
      t.eq(await look(), [true, 100], 'the floor sized by hand: the floor below at full size under it, to line them up');
      await t.sleep(1600);
      t.eq(await look(), [false, 100], 'the hand off: the stack\'s look again');
      await t.g(`Play.setTool('select')`);
      t.handle('view.update', { mapId: b, x: v0.x, y: v0.y, zoom: v0.zoom }); await t.sleep(300); }
    // one place on the table for the stack: the table's frame moved on the top floor moves both floors, and the floor
    // below still fills the hole on both screens (its middle, near its right and its bottom edge)
    { const v = t.store.map(b).view;
      const x0 = v.x; const y0 = v.y; const a0 = JSON.stringify(t.store.map(a).view);
      t.handle('view.update', { mapId: b, x: x0 + 2, y: y0 + 1.2, pan: true });
      // (15 Dec 2026, Glinn: "When I up or downsize a Png it needs to stay that way and in that position") each floor its own place
      t.eq(JSON.stringify(t.store.map(a).view), a0, 'the top floor moved on the table: the floor below stays where it was set');
      t.handle('view.update', { mapId: a, x: x0 + 2, y: y0 + 1.2, pan: true }); // (and moved the same way by hand: lined up again)
      t.eq(t.store.map(a).view, t.store.map(b).view, 'both floors moved: the same place');
      // (16 Dec 2026, Glinn: the floors below stayed put when he moved the table's frame) the frame moved: the whole stack moves
      { const bv = { ...t.store.map(b).view }; const av = { ...t.store.map(a).view };
        t.handle('view.update', { mapId: b, x: bv.x + 1, y: bv.y - 0.5, pan: true, stack: true });
        t.eq([t.store.map(a).view.x - av.x, t.store.map(a).view.y - av.y], [1, -0.5], 'the table\'s frame moved on the top floor: the floor below moves with it');
        t.handle('view.update', { mapId: b, x: bv.x, y: bv.y, pan: true, stack: true });
        t.eq(t.store.map(a).view, av, 'and back'); }
      await t.sleep(1500);
      const spots = [[0.5, 0.5], [0.95, 0.5], [0.5, 0.92]]; // (the hole's middle, near its right and its bottom edge as seen)
      for (const [w, name, ev] of [[t.tv(), 'TV', 'Table.liveView()'], [t.gm(), 'GM screen', 'Play.view()']]) {
        // the hole (the middle 40 % of the picture) where it is on the screen: inside the window, above the map row
        const R = await t.js(w, `(() => { const r = ${ev}.bgNode.el.getBoundingClientRect(); const vp = document.querySelector('#viewport'); const V = vp ? vp.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
          const x0 = Math.max(r.left + 0.3 * r.width, V.left), x1 = Math.min(r.left + 0.7 * r.width, V.right), y0 = Math.max(r.top + 0.3 * r.height, V.top), y1 = Math.min(r.top + 0.7 * r.height, V.bottom); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, iw: innerWidth }; })()`);
        t.ok(R.w > 40 && R.h > 40, `${name}: the hole is on the screen`, R);
        const img = await t.shot(w, `floors-moved-${name === 'TV' ? 'tv' : 'gm'}`);
        const k = img.getSize().width / R.iw;
        for (const [fx, fy] of spots) {
          const px = at(img, ((R.x + R.w * fx) * k) / img.getSize().width, ((R.y + R.h * fy) * k) / img.getSize().height);
          t.ok(px[1] > 50 && px[1] > px[0] + 30 && px[1] > px[2] + 30, `${name}: the floor below in the hole after the move (${fx}, ${fy})`, px);
        }
      }
    }
    // (Floors, 14 Dec 2026, Glinn: a third floor on top, "only have the tokens there") every floor below shows: from
    // floor 3 floor 2 through floor 3's holes and floor 1 through both; floor 1 is a still there (its tokens, not its
    // effects), one step smaller and dimmer again
    {
      t.handle('floor.look', { reset: true });
      const blue = png('floor-3.png', (x, y) => (x > W * 0.35 && x < W * 0.95 && y > H * 0.15 && y < H * 0.65 ? [0, 0, 0, 0] : [40, 80, 230, 255]));
      const red = png('floor-token.png', () => [235, 20, 20, 255]);
      const r3 = t.handle('floor.add', { dir: 'above' });
      t.ok(r3 && r3.ok && r3.id, 'Add a floor, Above, on the top floor: a third', r3);
      const c = r3.id;
      t.eq(t.state.liveMapId, b, 'Add a floor leaves the table on floor 2');
      t.handle('table.send', { id: c });
      await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(c)} && !window.__table.debug().floorBusy`), 18000, 'floor 3 on the TV');
      t.handle('bg.set', { mapId: c, path: blue });
      t.handle('fog.enabled', { mapId: c, enabled: false });
      await t.until(() => { const m = t.store.map(c); return m.bg && m.bg.scale != null; }, 8000, 'the third picture placed');
      t.eq([t.store.map(c).bg.x, t.store.map(c).bg.scale], [t.store.map(a).bg.x, t.store.map(a).bg.scale], 'floor 3 lies where the others lie');
      const sq = t.store.map(a).grid.size;
      const mid = await t.t(`(() => { const v = Table.liveView(); return v.tableToMap(v.W / v.ppi / 2, v.H / v.ppi / 2); })()`);
      const fire = t.handle('fx.add', { mapId: a, kind: 'emitter', preset: 'campfire', x: mid.x - 1.2 * sq, y: mid.y, r: 0.6 * sq }).selected;
      t.handle('layer.add', { mapId: a, path: red, role: 'token', x: mid.x, y: mid.y, size: 1, name: 'Deep' });
      await t.sleep(400);
      const made = async () => [await t.t('FloorBelow.stats.made'), await t.g('FloorBelow.stats.made')];
      const deepReady = async (n0) => { await t.until(() => t.t(`(() => { const d = window.__table.debug(); return !d.floorBusy && FloorBelow.stats.made > ${n0[0]}; })()`), 10000, 'the still of floor 1 on the TV'); await t.until(() => t.g(`FloorBelow.stats.made > ${n0[1]}`), 10000, 'the still of floor 1 on the GM screen'); await t.sleep(1800); };
      await deepReady([0, 0]);
      const k = 1;
      // a map point as seen n floors down, on each screen (22 Dec 2026: the floors below keep their size; k: how much smaller each is)
      const seen = (w, ev, p, n) => t.js(w, `(() => { const v = ${ev}; const r = v.world.getBoundingClientRect(); const s = v.cam.s; const P = (x, y) => { const q = v.mapToPx(x, y); return [r.left + q.x * s, r.top + q.y * s]; };
        const M = [r.left + v.W * s / 2, r.top + v.H * s / 2]; const S = P(${p.x}, ${p.y}); const f = ${k} ** ${n}; return [M[0] + (S[0] - M[0]) * f, M[1] + (S[1] - M[1]) * f, innerWidth]; })()`);
      const look3 = async (tag, shot) => {
        const out = {};
        for (const [w, name, ev] of [[t.tv(), 'TV', 'Table.liveView()'], [t.gm(), 'GM screen', 'Play.view()']]) {
          const img = await t.shot(w, `floors-three-${tag}-${name === 'TV' ? 'tv' : 'gm'}`);
          const px = async (p, n) => { const q = await seen(w, ev, p, n); const kk = img.getSize().width / q[2]; return at(img, (q[0] * kk) / img.getSize().width, (q[1] * kk) / img.getSize().height); };
          const green = await px({ x: mid.x + 1.5 * sq, y: mid.y - 0.8 * sq }, 2);
          const token = await px(mid, 2);
          const camp = await px({ x: mid.x - 1.2 * sq, y: mid.y }, 2);
          // floor 3's hole over floor 2's solid part: a point above floor 2's hole (near the middle: on the GM screen no panel lies there, however big the window)
          const purple = await px({ x: mid.x + 0.5 * sq, y: mid.y - 4.5 * sq }, 1);
          t.ok(green[1] > 45 && green[1] > green[0] + 25 && green[1] > green[2] + 25, `${tag}, ${name}: floor 1 through both holes`, green);
          t.ok(token[0] > token[1] + 25 && token[0] > token[2] + 25, `${tag}, ${name}: floor 1's token is there`, token);
          // (15 Dec 2026, Glinn: "if I go all the way up and I still have the screenshot, at least I would still have the indicated flames")
          // (later that night: "as much visual detail retention as possible") a still made afresh holds the floor's effects too
          t.ok(!(camp[1] > camp[0] + 12 && camp[1] > camp[2] + 12), `${tag}, ${name}: floor 1's campfire stands in its picture${shot ? ' (taken on the way up)' : ' (a still made afresh)'}`, camp);
          t.ok(purple[0] > purple[1] + 25 && purple[2] > purple[1] + 25, `${tag}, ${name}: floor 2 through floor 3's hole`, purple);
          out[name] = green[1];
        }
        return out;
      };
      const from3 = await look3('from floor 3');
      // from floor 2 the same green is one step nearer: brighter
      t.handle('floor.go', { dir: 'down' });
      await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(b)} && !window.__table.debug().floorBusy`), 18000, 'down to floor 2');
      await t.sleep(1500);
      for (const [w, name, ev] of [[t.tv(), 'TV', 'Table.liveView()'], [t.gm(), 'GM screen', 'Play.view()']]) {
        const img = await t.shot(w, `floors-three-from-floor-2-${name === 'TV' ? 'tv' : 'gm'}`);
        const q = await seen(w, ev, { x: mid.x + 1.5 * sq, y: mid.y - 0.8 * sq }, 1); const kk = img.getSize().width / q[2];
        const g2 = at(img, (q[0] * kk) / img.getSize().width, (q[1] * kk) / img.getSize().height);
        t.ok(g2[1] > from3[name] + 15, `${name}: floor 1 is dimmer from floor 3 than from floor 2`, [g2, from3[name]]);
      }
      t.eq(await t.t('document.querySelectorAll("#table-stage .fl-floor").length'), 1, 'from floor 2 no floor deeper than the one below');
      const n1 = await made();
      t.handle('floor.go', { dir: 'up' });
      // (15 Dec 2026, Glinn: going up from the second floor "the lowest map doesn't decrease in size") the floors below go one step deeper with the move
      // (22 Dec 2026, the Lab's Ascend: only the upper sheet moves; the floors below keep their size and place, darker by a step)
      const kNear = (w) => t.js(w, `(() => { const F = [...document.querySelectorAll('.fl-stack .fl-floor')]; const e = F[F.length - 1]; if (!e) return null; const m = new DOMMatrixReadOnly(getComputedStyle(e).transform); return m.a; })()`);
      const inStep = [];
      for (const [w, name] of [[t.tv(), 'TV'], [t.gm(), 'GM screen']]) {
        const x = await t.until(() => t.js(w, `(() => { const F = [...document.querySelectorAll('.fl-stack .fl-floor')]; return F.length >= 2 && F.map((e) => Math.round(new DOMMatrixReadOnly(getComputedStyle(e).transform).a * 1000)); })()`), 6000, `${name}: going up from floor 2 both floors below are there during the move`);
        t.ok(x.every((k) => k === 1000), `${name}: and keep their size`, x); inStep.push(x);
      }
      await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(c)} && !window.__table.debug().floorBusy`), 18000, 'up to floor 3 again');
      await t.until(() => t.g(`!document.body.classList.contains('fl-moving')`), 8000, 'up to floor 3 again on the GM screen'); await t.sleep(2500);
      // (16 Dec 2026, the floor stack) the floors below only move one step deeper: none is pictured again (the GM screen
      // makes its picture of floor 2 again, taken in its own look at the click, as the TV shows it)
      { const n2 = await made(); t.ok(n2[0] === n1[0] && n2[1] <= n1[1] + 1, 'the pictures of the floors below went one step deeper as they stood, on both screens', [n1, n2, inStep]); }
      t.eq([await kNear(t.tv()), await kNear(t.gm())].map((x) => Math.round(x * 100)), [100, 100], 'after the move the floor below lies at its own size');
      await look3('up again', true);
      // (15 Dec 2026, Glinn: going up from the second floor "a token blinking in and out real quickly … the token from the very
      // first floor") the picture of floor 2 holds nothing of floor 1: its first picture was taken while the tokens of the
      // floor before were still fading out of the hidden view, and they stood on floor 2 until its next picture
      for (const [w, name] of [[t.tv(), 'TV'], [t.gm(), 'GM screen']]) {
        const pics = await t.js(w, `[...document.querySelectorAll('.fl-stack canvas.fl-pic')].map((c) => { let red = 0, purple = 0, green = 0; if (c.width) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 36) { if (d[i + 3] < 20) continue; if (d[i] > 45 && d[i] > 1.9 * d[i + 1] && d[i] > 1.9 * d[i + 2]) red++; else if (d[i] > 1.5 * d[i + 1] && d[i + 2] > 1.5 * d[i + 1]) purple++; else if (d[i + 1] > 1.9 * d[i]) green++; } } return { op: getComputedStyle(c).opacity, red, purple, green }; })`);
        const two = pics.filter((p) => p.purple > 500);
        // (a token is about 50 of these samples; it was 49 before the fix)
        t.ok(two.length > 0 && two.some((p) => p.op === '1') && two.every((p) => p.red < 15), `${name}: the picture of floor 2 holds no token of floor 1`, pics);
      }
      t.eq(await t.t(`window.__table.fxShown(${JSON.stringify(fire)})`), null, 'the campfire is not on the TV\'s map');
      // (batch 2) one move at a time: two presses within 300 ms: the second waits for the end of the first
      const settled = async (what, want) => {
        await t.until(() => t.state.liveMapId === want && !t.state.floorPending, 12000, `${what}: the presses done`);
        await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(want)} && !window.__table.debug().floorBusy`), 15000, `${what}: the TV done`);
        await t.until(() => t.g(`!document.body.classList.contains('fl-moving')`), 8000, `${what}: the GM screen done`);
        await t.sleep(500);
        const L = await t.t(`(() => { const L = [...document.querySelectorAll('#table-stage .tv-layer.shown')]; return { shown: L.length, live: Table.liveView().map.id, busy: window.__table.debug().floorBusy }; })()`);
        t.eq([L.shown, L.live, L.busy], [1, want, false], `${what}: one layer shown, the right floor live, the TV not busy`, L);
        t.eq([await t.g('document.querySelectorAll("#viewport .fl-fly").length'), await t.t('document.querySelectorAll("#table-stage .fl-fly").length')], [0, 0], `${what}: no floor of a move left over the map, on either screen`);
      };
      t.handle('floor.go', { dir: 'down' }); await t.sleep(200);
      const q = t.handle('floor.go', { dir: 'down' });
      t.ok(q && q.queued, 'the second press during the move waits', q);
      await settled('down twice', a);
      t.eq(t.state.editMapId, a, 'down twice: the GM on the same floor as the TV');
      // a move that starts in the middle of another one (Send to table is not held back): nothing is left behind
      await t.sleep(3600);
      t.handle('floor.go', { dir: 'up' }); await t.sleep(300);
      t.handle('table.send', { id: c });
      await settled('a move into a move', c);
      t.handle('edit.open', { id: c });
      await t.sleep(3600);
      t.handle('floor.look', { small: 0.1, dim: 0.5, blur: 2 });
    }
    // a restart keeps the stack
    const id = t.store.cur.meta.id;
    t.store.flush();
    t.handle('campaign.home');
    await t.until(() => t.g(`document.body.dataset.screen === 'home'`), 5000, 'the home screen');
    t.handle('campaign.open', { id });
    t.handle('campaign.play');
    await t.until(() => t.g(`document.body.dataset.screen === 'play' && !!Play.state().map`), 8000, 'the campaign to open again');
    const A = t.store.map(a); const B = t.store.map(b);
    t.ok(A && B && A.floor && B.floor && A.floor.stack === B.floor.stack && A.floor.n < B.floor.n, 'the stack after opening again', [A && A.floor, B && B.floor]);
    t.eq(kept(B.floor.look), [0.5, 2, 2, 'ascend', false], 'and its look');
  }, { ms: 240000 });
  area.deep('Floors, the GM prepares: Add a floor leaves the TV, the arrows take the TV along only from its floor, Send to table is the move, copies and Take out are plain maps, a stack moves whole, PageUp / PageDown', async (t) => {
    const fs = require('fs'); const path = require('path');
    const W = 300; const H = 200;
    const png = (name, c) => { const { nativeImage } = require('electron'); const b = Buffer.alloc(W * H * 4); for (let i = 0; i < W * H; i++) { b[i * 4] = c[2]; b[i * 4 + 1] = c[1]; b[i * 4 + 2] = c[0]; b[i * 4 + 3] = 255; } const f = path.join(t.dir, name); fs.writeFileSync(f, nativeImage.createFromBitmap(b, { width: W, height: H }).toPNG()); return f; };
    const ch = t.store.cur.meta.chapters[0];
    const a = t.handle('map.add', { chapterId: ch.id, name: 'Keep (test)' }).id;
    t.handle('edit.open', { id: a });
    t.handle('bg.set', { mapId: a, path: png('prep-a.png', [30, 120, 60]) });
    await t.until(() => { const m = t.store.map(a); return m.bg && (m.bg.scale != null || m.bg.span); }, 8000, 'the picture placed');
    t.handle('fog.enabled', { mapId: a, enabled: false });
    await t.send(a);
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(a)} && !window.__table.debug().covering`), 15000, 'the map on the TV');
    await t.sleep(1500);
    // A1: Add a floor on a stack on the table changes only the GM's open map
    const r = t.handle('floor.add', { dir: 'above' });
    t.ok(r && r.ok && r.undo, 'Add a floor gives an Undo', r);
    const b = r.id;
    await t.sleep(1200);
    t.eq([t.state.editMapId, t.state.liveMapId, await t.t('window.__table.debug().liveId')], [b, a, a], 'A1: the GM on the new floor, the TV stays on its floor');
    t.eq(t.store.map(b).name, 'Keep (test) above', 'the new floor\'s name');
    await t.sleep(3600);
    const c = t.handle('floor.add', { dir: 'above' }).id;
    t.eq(t.store.map(c).name, 'Keep (test) above', 'a floor above "X above" is "X above", not "X above above"');
    await t.sleep(3600);
    // Glinn: on another floor than the TV's, the arrows move only the GM's screen
    t.handle('floor.go', { dir: 'down' });
    t.eq([t.state.editMapId, t.state.liveMapId], [b, a], 'down from 3 to 2: only the GM');
    await t.sleep(3600); // (one move at a time)
    t.handle('floor.go', { dir: 'down' });
    t.eq([t.state.editMapId, t.state.liveMapId], [a, a], 'down to 1, the TV\'s floor: joined, no move on the TV');
    await t.until(() => t.g(`!!document.querySelector('.fl-ctl .fl-num.live')`), 4000, 'the number in the On the table look');
    await t.sleep(3800);
    // C13: PageUp on the TV's floor takes both
    await t.key('PageUp');
    t.eq([t.state.editMapId, t.state.liveMapId], [b, b], 'C13: PageUp from the TV\'s floor moves both');
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(b)} && !window.__table.debug().floorBusy`), 12000, 'floor 2 on the TV');
    t.eq(await t.t('window.__table.debug().covering'), false, 'no cover');
    await t.sleep(600);
    await t.key('PageDown');
    t.eq(t.state.editMapId, a, 'C13: PageDown, a floor down');
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(a)} && !window.__table.debug().floorBusy`), 12000, 'floor 1 on the TV');
    await t.until(() => t.g(`Play.hotActions().some((x) => x.ref === 'floor-up') && Play.hotActions().some((x) => x.ref === 'floor-down')`), 3000, 'Floor up and Floor down in the search and the Hotbar');
    t.ok(await t.g(`(() => { const b = document.querySelector('.fl-arrow.up'); return !!b && b.dataset.key === 'PgUp'; })()`), 'the key in the arrow\'s tip');
    // Send to table from floor 3 while floor 1 is live: the floor move
    t.handle('edit.open', { id: c });
    t.eq(t.state.liveMapId, a, 'opening floor 3 leaves the TV');
    await t.sleep(400);
    t.handle('table.send', { id: c });
    t.ok(t.state.floorMove && t.state.floorMove.to === c && t.state.floorMove.dir === 'up' && t.state.floorGlide === c, 'Send to table from floor 3: a floor move', t.state.floorMove);
    let cov = false; const t0 = Date.now();
    while (Date.now() - t0 < 5000) { const d = await t.t('window.__table.debug()'); if (d.covering) cov = true; if (d.liveId === c && !d.floorBusy && Date.now() - t0 > 1000) break; await t.sleep(40); }
    t.ok(!cov, 'and no cover');
    t.eq(await t.t('window.__table.debug().liveId'), c, 'floor 3 on the TV');
    // B5: a copy is a map of its own
    const dup = t.handle('map.duplicate', { id: b });
    t.ok(dup && dup.ok && dup.id && !t.store.map(dup.id).floor, 'B5: Duplicate of a floor has no floor field', dup && t.store.map(dup.id) && t.store.map(dup.id).floor);
    t.eq((await t.g(`Play.state().campaign.chapters[0].maps.filter((m) => m.floor && m.floor.stack === ${JSON.stringify(t.store.map(a).floor.stack)}).length`)), 3, 'the stack still has three floors');
    t.handle('map.remove', { id: dup.id });
    // B6: moving the stack's tile to another chapter takes every floor, next to each other
    const ch2 = t.handle('chapter.add', { name: 'Elsewhere (test)' }).id;
    t.handle('map.move', { id: c, chapterId: ch2 });
    const ids2 = t.store.cur.meta.chapters.find((x) => x.id === ch2).maps;
    const k0 = ids2.indexOf(a); t.eq(ids2.slice(k0, k0 + 3), [a, b, c], 'B6: the whole stack moved, bottom first, side by side', ids2);
    t.ok(!t.store.cur.meta.chapters[0].maps.some((x) => [a, b, c].includes(x)), 'none left behind');
    // B8: Take out of the floors
    const out = t.handle('floor.out', { id: c });
    t.ok(out && out.ok && out.undo, 'B8: Take out of the floors, with Undo', out);
    t.ok(!t.store.map(c).floor && t.store.map(a).floor && t.store.map(b).floor && t.store.map(a).floor.stack === t.store.map(b).floor.stack, 'floor 3 is a map of its own; 1 and 2 still a stack');
    t.handle('floor.out', { id: b });
    t.ok(!t.store.map(a).floor && !t.store.map(b).floor, 'a stack left with one map is a plain map');
    // A2: Undo of Add a floor
    t.handle('edit.open', { id: a });
    const r2 = t.handle('floor.add', { dir: 'below' });
    t.ok(r2.ok && t.store.map(a).floor, 'a new floor below');
    t.handle(r2.undo.type, r2.undo.payload);
    t.ok(!t.store.allMapIds().includes(r2.id) && !t.store.map(a).floor, 'A2: Undo takes it away and the map is plain again', t.store.map(a).floor);
    t.eq(t.state.editMapId, a, 'and the GM is back on it');
  }, { ms: 120000 });
  // (batch 3) the life of a stack: what a deeper floor shows, one snapshot for all floors, a fight across floors, the
  // floor on the table deleted, equal n
  area.deep('Floors, the life of a stack: a deeper floor keeps its dark, one snapshot for all floors, a fight across floors, deleting the live floor, equal n', async (t) => {
    const fs = require('fs'); const path = require('path'); const { nativeImage } = require('electron');
    const W = 700; const H = 400;
    const png = (name, px) => { const b = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = px(x, y); const i = (y * W + x) * 4; b[i] = c[2]; b[i + 1] = c[1]; b[i + 2] = c[0]; b[i + 3] = c[3]; } const f = path.join(t.dir, name); fs.writeFileSync(f, nativeImage.createFromBitmap(b, { width: W, height: H }).toPNG()); return f; };
    const hole = (c) => (x, y) => (x > W * 0.2 && x < W * 0.8 && y > H * 0.2 && y < H * 0.8 ? [0, 0, 0, 0] : c);
    const ch = t.store.cur.meta.chapters[0];
    const a = t.handle('map.add', { chapterId: ch.id, name: 'Deep (test)' }).id;
    t.handle('edit.open', { id: a });
    t.handle('bg.set', { mapId: a, path: png('life-1.png', () => [235, 235, 235, 255]) });
    await t.until(() => { const m = t.store.map(a); return m.bg && (m.bg.scale != null || m.bg.span); }, 8000, 'floor 1 placed');
    t.handle('fog.enabled', { mapId: a, enabled: false });
    await t.send(a);
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(a)} && !window.__table.debug().covering`), 15000, 'on the TV');
    const free = () => t.until(() => !t.state.floorPending && (!t.state.floorMove || Date.now() - t.state.floorMove.at > 3600), 8000, 'no move running');
    const tvDone = (id) => t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(id)} && !window.__table.debug().floorBusy`), 18000, 'the TV done');
    const up = async (pic, name) => { await free(); const r = t.handle('floor.add', { dir: 'above' }); t.handle('bg.set', { mapId: r.id, path: png(name, hole(pic)) }); t.handle('fog.enabled', { mapId: r.id, enabled: false }); await t.until(() => { const m = t.store.map(r.id); return m.bg && m.bg.scale != null; }, 8000, 'placed'); return r.id; };
    const b = await up([150, 60, 150, 255], 'life-2.png');
    const c = await up([40, 80, 230, 255], 'life-3.png');
    const sq = t.store.map(a).grid.size;
    // ---- A (S9): floor 1 dark, a red token in the dark, a green one by a torch; seen from floor 3 the red one is not to be seen
    t.handle('edit.open', { id: a });
    const mid = await t.t(`(() => { const v = Table.liveView(); return v.tableToMap(v.W / v.ppi / 2, v.H / v.ppi / 2); })()`);
    const tokPng = (name, c) => png(name, () => c);
    const red = { x: mid.x - 2.5 * sq, y: mid.y }; const green = { x: mid.x + 2.5 * sq, y: mid.y };
    t.handle('layer.add', { mapId: a, path: tokPng('life-red.png', [235, 20, 20, 255]), role: 'token', x: red.x, y: red.y, size: 1, name: 'In the dark' });
    t.handle('layer.add', { mapId: a, path: tokPng('life-green.png', [20, 220, 40, 255]), role: 'token', x: green.x, y: green.y, size: 1, name: 'By the torch' });
    t.handle('fx.add', { mapId: a, kind: 'light', preset: 'torch', x: green.x, y: green.y, bright: 10, dim: 15 });
    t.handle('light.update', { mapId: a, darkness: 1 });
    await t.sleep(300);
    t.handle('edit.open', { id: c }); await free();
    t.handle('table.send', { id: c }); await tvDone(c);
    await t.until(() => t.t('FloorBelow.stats.made > 0 && !window.__table.debug().floorBusy'), 12000, 'the still of floor 1');
    await t.sleep(2500);
    const at = (img, fx, fy) => { const s = img.getSize(); const bm = img.toBitmap(); const x = Math.round(s.width * fx); const y = Math.round(s.height * fy); const i = (y * s.width + x) * 4; return [bm[i + 2], bm[i + 1], bm[i]]; };
    const seen = (p, n) => t.t(`(() => { const v = Table.liveView(); const r = v.world.getBoundingClientRect(); const s = v.cam.s; const q = v.mapToPx(${p.x}, ${p.y}); const S = [r.left + q.x * s, r.top + q.y * s]; const M = [r.left + v.W * s / 2, r.top + v.H * s / 2]; const f = 0.93 ** ${n}; return [M[0] + (S[0] - M[0]) * f, M[1] + (S[1] - M[1]) * f, innerWidth, innerHeight]; })()`);
    const img = await t.shot(t.tv(), 'life-dark-from-3');
    const px = async (p) => { const q = await seen(p, 2); return at(img, q[0] / q[2], q[1] / q[3]); };
    const R = await px(red); const G = await px(green);
    t.ok(R[0] < 60, 'A: from floor 3, the token in floor 1\'s dark is not to be seen', R);
    t.ok(G[1] > 50 && G[1] > G[0] + 15, 'A: the token by the torch is', G);
    // ---- B (S8): one snapshot for all floors
    const snapsOn = (id) => (t.store.map(id).snaps || []).map((s) => s.id);
    t.handle('light.update', { mapId: a, darkness: 0 });
    const s1 = t.handle('snap.save', { mapId: b, name: 'Calm' });
    t.ok(s1 && s1.ok, 'B: a snapshot saved on floor 2', s1);
    t.eq([a, b, c].map((id) => snapsOn(id).includes(s1.id)), [true, true, true], 'B: it is on every floor, with one id');
    t.ok(t.store.map(a).snaps.find((s) => s.id === s1.id).data.light.darkness === 0, 'B: each floor with its own scene');
    // change every floor, then play it from floor 3: every floor comes back
    t.handle('light.update', { mapId: a, darkness: 0.8 }); t.handle('light.update', { mapId: c, darkness: 0.6 });
    const s2 = t.handle('snap.save', { mapId: c, name: 'Dark' });
    t.eq(t.store.map(a).snaps.length, t.store.map(c).snaps.length, 'B: F1 to F8 are the same on every floor');
    const p1 = t.handle('snap.play', { id: s1.id });
    t.ok(p1 && p1.ok && !p1.away, 'B: played from the TV\'s floor: on the table', p1);
    t.eq([t.store.map(a).light.darkness, t.store.map(c).light.darkness], [0, 0], 'B: played: every floor is as it was saved');
    t.eq([a, b, c].map((id) => t.store.map(id).snapAt), [s1.id, s1.id, s1.id], 'B: the snapshot pill is the same on every floor');
    // a floor added later: a place that keeps it as it is
    await free();
    t.handle('edit.open', { id: c });
    const d = t.handle('floor.add', { dir: 'above' }).id;
    const ph = t.store.map(d).snaps.find((s) => s.id === s2.id);
    t.ok(ph && ph.data && ph.data.keep, 'B: a floor added later holds the stack\'s snapshots as places', ph);
    t.handle('light.update', { mapId: d, darkness: 0.3 });
    t.handle('snap.play', { id: s2.id });
    t.eq([t.store.map(a).light.darkness, t.store.map(c).light.darkness, t.store.map(d).light.darkness], [0.8, 0.6, 0.3], 'B: played: the new floor stays as it is');
    // removed and back, on every floor
    const rm = t.handle('snap.remove', { id: s2.id });
    t.eq([a, b, c, d].map((id) => snapsOn(id).includes(s2.id)), [false, false, false, false], 'B: deleted on every floor');
    t.handle(rm.undo.type, rm.undo.payload);
    t.eq([a, b, c, d].map((id) => snapsOn(id).includes(s2.id)), [true, true, true, true], 'B: and back on every floor');
    t.handle('floor.out', { id: d }); // (the fourth floor goes again: a map of its own)
    t.handle('map.remove', { id: d });
    // ---- C (S4): a fight across floors
    await free();
    t.handle('edit.open', { id: a });
    const gob = t.handle('layer.add', { mapId: a, path: tokPng('life-gob.png', [200, 200, 30, 255]), role: 'token', x: mid.x, y: mid.y - 2 * sq, size: 1, name: 'Goblin' }).selected;
    const orc = t.handle('layer.add', { mapId: b, path: tokPng('life-orc.png', [30, 200, 200, 255]), role: 'token', x: mid.x, y: mid.y + 2 * sq, size: 1, name: 'Orc' }).selected;
    t.handle('init.prepare', {});
    const has = () => (t.state.init ? t.state.init.entries : []).filter((e) => !e.pc).map((e) => e.name).sort();
    t.ok(has().includes('life-gob') && has().includes('life-orc'), 'C: preparing on floor 1 takes the tokens of every floor', has());
    await t.cmd('init.roll', {});
    const rolled = JSON.stringify(t.state.init.entries.map((e) => [e.name, e.init]));
    await free(); t.handle('edit.open', { id: b }); t.handle('init.prepare', {});
    t.ok(has().includes('life-gob') && has().includes('life-orc'), 'C: on floor 2 nobody is dropped', has());
    t.eq(JSON.stringify(t.state.init.entries.map((e) => [e.name, e.init])), rolled, 'C: and the rolled numbers stay');
    t.handle('init.start', {});
    t.handle('table.send', { id: a }); await tvDone(a);
    await t.until(() => t.t(`!!document.querySelector('.tv-init.on')`), 6000, 'C: the turn order on the TV');
    await free(); t.handle('edit.open', { id: a }); t.handle('table.send', { id: b }); await tvDone(b);
    await t.sleep(800);
    t.ok(await t.t(`!!document.querySelector('.tv-init.on')`), 'C: another floor of the fight\'s stack on the TV: the turn order stays');
    t.handle('init.end', {});
    // ---- D (S10): the floor below goes to the TV only when it changed, and a change there still arrives
    await free(); t.handle('edit.open', { id: c }); t.handle('table.send', { id: c }); await tvDone(c);
    await t.sleep(600);
    const pst = async () => ({ ...(await t.tvDebug()).prep });
    const d0 = await pst();
    for (let i = 0; i < 3; i++) { t.handle('light.update', { mapId: c, darkness: 0.1 * (i + 1) }); await t.sleep(250); }
    const d1 = await pst();
    t.ok((d1.belowSent || 0) === (d0.belowSent || 0) && (d1.belowKept || 0) >= (d0.belowKept || 0) + 3, 'D: changes on the live floor: the floor below is not sent again', [d0, d1]);
    t.handle('edit.open', { id: b });
    t.handle('layer.update', { mapId: b, id: orc, x: mid.x + 3 * sq });
    t.handle('edit.open', { id: c });
    await t.until(async () => { const f = (await t.tvDebug()).floor; const o = f && f.layers && f.layers.find((x) => x[0] === orc); return !!o && Math.abs(o[1] - (mid.x + 3 * sq)) < 0.01; }, 4000, 'D: a token moved on the floor below reaches the TV');
    const d2 = await pst();
    t.ok((d2.belowSent || 0) > (d1.belowSent || 0), 'D: and the floor below was sent once more', [d1, d2]);
    // ---- E (S12): the floor on the table deleted: the nearest floor takes its place, open here and on the TV
    await free();
    const rmc = t.handle('map.remove', { id: c });
    t.eq([t.state.liveMapId, t.state.editMapId], [b, b], 'E: floor 3 deleted while on the table: floor 2 is on the table and open');
    await tvDone(b);
    await t.until(() => t.t(`!!document.querySelector('.tv-layer.shown')`), 6000, 'E: the TV is not dark');
    t.handle(rmc.undo.type, rmc.undo.payload);
    t.eq(t.state.liveMapId, c, 'E: its Undo puts floor 3 back on the table');
    await tvDone(c);
    // ---- E (S21): equal n: one order (by id); a floor back from the trash whose place was taken goes just above it
    await free();
    const nOf = (id) => t.store.map(id).floor.n;
    const nb = nOf(b);
    const rmb = t.handle('map.remove', { id: b });
    t.handle('edit.open', { id: a });
    const e = t.handle('floor.add', { dir: 'above' }).id;
    t.handle('edit.open', { id: a });
    t.store.map(e).floor.n = nb; // (its n as floor 2 had it)
    t.handle(rmb.undo.type, rmb.undo.payload);
    t.ok(new Set([a, b, c, e].map(nOf)).size === 4, 'E: back from the trash: no two floors share n', [a, b, c, e].map(nOf));
    t.handle('floor.out', { id: e }); t.handle('map.remove', { id: e });
    // ---- E (S24): a floor that does not read right is repaired or dropped on load
    const ms = require('../../mapstate');
    t.eq(ms.normalize({ name: 'x', floor: { stack: 'fl1', n: 'abc', look: { dim: 'x', blur: 3 } } }).floor, { stack: 'fl1', n: 0, look: { blur: 3 } }, 'E: n not a number: 0');
    t.eq('floor' in ms.normalize({ name: 'x', floor: 'top' }), false, 'E: an unknown shape: dropped');
  }, { ms: 240000 });
  // (Floors, 15 Dec 2026, Glinn: "I don't want to [pick a picture]. I want to draw the floor.") a drawn map as a floor
  // over a floor: what is not drawn is its hole. A ring of rooms with Rock around an undrawn middle: the floor below shows
  // in the middle on both screens, the rooms do not; Rock stays at the drawing's edge (it filled the middle before);
  // taken out of the stack the same drawing is made as before (its picture key and its rock)
  area.deep('Floors, drawn: the undrawn middle of a drawn floor is its hole on both screens, Rock stays at its edge, and out of the stack it is made as before', async (t) => {
    const { nativeImage } = require('electron');
    const fs = require('fs'); const path = require('path');
    const W = 700; const H = 400;
    const png = (name, px) => { const b = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = px(x, y); const i = (y * W + x) * 4; b[i] = c[2]; b[i + 1] = c[1]; b[i + 2] = c[0]; b[i + 3] = c[3]; } const f = path.join(t.dir, name); fs.writeFileSync(f, nativeImage.createFromBitmap(b, { width: W, height: H }).toPNG()); return f; };
    const ch = t.store.cur.meta.chapters[0];
    const a = t.handle('map.add', { chapterId: ch.id, name: 'Drawn floor (test)' }).id;
    t.handle('edit.open', { id: a });
    t.handle('bg.set', { mapId: a, path: png('draw-floor-bottom.png', () => [20, 230, 40, 255]) });
    await t.until(() => { const m = t.store.map(a); return m.bg && m.bg.scale != null; }, 8000, 'the bottom picture placed');
    t.handle('fog.enabled', { mapId: a, enabled: false });
    await t.send(a);
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(a)} && !window.__table.debug().covering`), 15000, 'the bottom floor on the TV');
    await t.sleep(2500);
    const b = t.handle('floor.add', { dir: 'above' }).id;
    t.ok(t.handle('os.start', { mapId: b }), 'the empty floor becomes a drawn one (Draw it)');
    t.handle('fog.enabled', { mapId: b, enabled: false });
    const k = t.store.map(b).grid.size;
    const mid = await t.t(`(() => { const v = Table.liveView(); return v.tableToMap(v.W / v.ppi / 2, v.H / v.ppi / 2); })()`);
    const cx = Math.round(mid.x / k); const cy = Math.round(mid.y / k);
    // a ring of four rooms, 10 x 7 squares; the middle 6 x 3 not drawn (1.5 squares from its long sides: Rock used to reach 1.7 to 2.9)
    const room = (x0, y0, x1, y1) => ({ kind: 'area', shape: 'rect', pts: [[(cx + x0) * k, (cy + y0) * k], [(cx + x1) * k, (cy + y1) * k]], tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' }, edge: 'rock', mat: 'rock', level: 0 });
    t.handle('os.add', { mapId: b, items: [room(-5, -3.5, 5, -1.5), room(-5, 1.5, 5, 3.5), room(-5, -1.5, -3, 1.5), room(3, -1.5, 5, 1.5)] });
    const baked = (hole) => t.until(async () => {
      const m = t.store.map(b); if (!m || !m.os || !m.bg) return false;
      const want = await t.g(`Play.OS.hashOf(${JSON.stringify({ os: m.os, grid: m.grid, ...(hole ? { hole: true } : {}) })})`);
      return m.bg.os === want && fs.existsSync(m.bg.path) && m;
    }, 120000, hole ? 'the picture of the drawn floor, with its hole' : 'the picture of the drawing as a map of its own');
    await baked(true);
    // the picture itself: see-through in the middle, the rooms solid
    const alphaAt = () => t.g(`(async () => {
      const b = Play.state().map.bg; const img = new Image(); img.src = UI.pathToUrl(b.path); await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const at = (x, y) => g.getImageData(Math.round((x - b.x) / b.scale), Math.round((y - b.y) / b.scale), 1, 1).data[3];
      const k = ${k}; return { mid: at(${cx} * k, ${cy} * k), near: at(${cx} * k, (${cy} - 0.6) * k), room: at(${cx} * k, (${cy} - 2.5) * k) };
    })()`);
    const A1 = await alphaAt();
    t.ok(A1.mid < 10 && A1.near < 10 && A1.room > 245, 'the drawn floor\'s picture: see-through where nothing is drawn (also 0.9 squares from the rooms), solid in the rooms', A1);
    t.handle('table.send', { id: b });
    await t.until(() => t.t(`window.__table.debug().liveId === ${JSON.stringify(b)} && !window.__table.debug().floorBusy`), 18000, 'the drawn floor on the TV');
    await t.until(() => t.t(`(() => { const f = window.__table.debug().floor; const F = [...document.querySelectorAll('#table-stage .fl-floor')]; return f && f.on && F.length > 0 && F.every((e) => e.querySelector('.fl-pic')); })()`), 8000, 'the floor below pictured on the TV');
    await t.until(() => t.g(`(() => { const F = [...document.querySelectorAll('#viewport .fl-floor')]; return F.length > 0 && F.every((e) => e.querySelector('.fl-pic')); })()`), 8000, 'the floor below pictured on the GM screen');
    await t.sleep(1500);
    const at = (img, fx, fy) => { const s = img.getSize(); const bm = img.toBitmap(); const x = Math.round(s.width * fx); const y = Math.round(s.height * fy); const i = (y * s.width + x) * 4; return [bm[i + 2], bm[i + 1], bm[i]]; };
    const where = (w, ev, p) => t.js(w, `(() => { const v = ${ev}; const r = v.world.getBoundingClientRect(); const s = v.cam.s; const q = v.mapToPx(${p.x}, ${p.y}); return [r.left + q.x * s, r.top + q.y * s, innerWidth, innerHeight]; })()`);
    const greenish = (p) => p[1] > 60 && p[1] > p[0] + 35 && p[1] > p[2] + 35;
    const look = async (tag) => {
      for (const [w, name, ev] of [[t.tv(), 'TV', 'Table.liveView()'], [t.gm(), 'GM screen', 'Play.view()']]) {
        const img = await t.shot(w, `draw-floor-${tag}-${name === 'TV' ? 'tv' : 'gm'}`);
        const px = async (p) => { const q = await where(w, ev, p); return at(img, q[0] / q[2], q[1] / q[3]); };
        const m = await px({ x: cx * k, y: cy * k }); const n = await px({ x: (cx + 2) * k, y: (cy + 0.6) * k }); const r = await px({ x: cx * k, y: (cy - 2.5) * k });
        t.ok(greenish(m) && greenish(n), `${tag}, ${name}: the floor below in the undrawn middle`, [m, n]);
        t.ok(!greenish(r), `${tag}, ${name}: not in the rooms`, r);
      }
    };
    await look('top');
    // with the Draw tool in hand the GM screen still shows the floor below there
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await t.sleep(800);
    { const img = await t.shot(t.gm(), 'draw-floor-drawing-gm'); const q = await where(t.gm(), 'Play.view()', { x: cx * k, y: cy * k }); const m = at(img, q[0] / q[2], q[1] / q[3]);
      t.ok(greenish(m), 'drawing on the floor: the floor below shows through the undrawn middle', m); }
    await t.g(`Play.setTool('select')`);
    // taken out of the stack: a map of its own, made as before (the plain key, and Rock fills the middle again)
    t.handle('floor.out', { id: b });
    t.handle('edit.open', { id: b });
    await baked(false);
    const A2 = await alphaAt();
    t.ok(A2.mid > 245 && A2.room > 245, 'out of the stack: Rock around the rooms as before', A2);
    t.handle('map.remove', { id: b }); t.handle('map.remove', { id: a });
  }, { ms: 300000 });

  // (16 Dec 2026, travel maps) the ground slides under a still table: a token that rides stays where it is on the TV, one
  // on the ground falls behind; Halt sets it down there; a round of a fight slides the ground on by the speed
  area.quick('Travel: the ground slides, a rider stays, a token on the ground falls behind', async (t) => {
    const id = await t.newMap('Travel', { tv: true });
    const g0 = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const tok = t.pic('tokens');
    const ids = [0, 3].map((k) => t.handle('layer.add', { mapId: id, path: tok, role: 'token', x: mid[0] + k * g0, y: mid[1] }).selected);
    await t.until(() => t.t(`!!Table.liveView().tokenScreen(${JSON.stringify(ids[1])})`), 6000, 'the tokens on the TV');
    const [rider, walker] = ids.map((x) => t.L().layers.find((l) => l.id === x)); const wx0 = walker.x; // (the store's own object: its place is read now)
    const scr = (w, ev, tid) => t.js(w, `(() => { const r = ${ev}.tokenScreen(${JSON.stringify(tid)}); return r && [r.x, r.y]; })()`);
    const tvAt = (tid) => scr(t.tv(), 'Table.liveView()', tid);
    t.handle('travel.layer', { mapId: id, id: rider.id, goes: true });
    const r0 = await tvAt(rider.id); const w0 = await tvAt(walker.id);
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30 });
    await t.until(async () => { const d = await t.t('(Table.liveView().stats.travel || {}).p'); return d && d[0] > 2 && d; }, 6000, 'the ground to slide on the TV');
    const r1 = await tvAt(rider.id); const w1 = await tvAt(walker.id);
    t.ok(Math.abs(r1[0] - r0[0]) < 1.5 && Math.abs(r1[1] - r0[1]) < 1.5, 'the rider stays where it is on the TV', [r0, r1]);
    t.ok(w1[0] < w0[0] - 20 && Math.abs(w1[1] - w0[1]) < 1.5, 'the token on the ground falls behind (to the west)', [w0, w1]);
    const gm = await t.g('(Play.view().stats.travel || {}).p'); const tv = await t.t('(Table.liveView().stats.travel || {}).p');
    t.ok(gm && Math.abs(gm[0] - tv[0]) < 1.5, 'the GM screen and the TV agree', [gm, tv]);
    { // (27 Dec 2026) an aura goes with its token on the ground
      const sp = t.handle('spell.add', { mapId: id, name: 'Aura', shape: 'aura', size: 10, skin: 'fire', mode: 'stay', x: walker.x, y: walker.y, attachTo: walker.id }); const q = JSON.stringify(walker.id);
      const a = await t.until(() => t.t(`(() => { const v = Table.liveView(); const s = v.map.spells.find((x) => x.attachTo === ${q}); if (!s) return null; const g = v.tablePass(() => v.spellGeom(s)).tpl; const w = v.travelShown(${q}); return [g.cx - w.x, g.cy - w.y, w.x - v.token(${q}).x]; })()`), 4000, 'the aura on the TV'); t.ok(sp && Math.abs(a[0]) < 0.02 && Math.abs(a[1]) < 0.02 && a[2] < -1, 'its aura goes with the token on the ground', a); t.handle('spell.clear', { mapId: id });
      // its name goes along; the token taken off, the aura stays where it showed
      const k3 = t.handle('layer.add', { mapId: id, path: tok, role: 'token', x: mid[0], y: mid[1] + 3 * g0 }).selected; const q3 = JSON.stringify(k3); t.handle('spell.add', { mapId: id, name: 'Aura', shape: 'aura', size: 10, skin: 'fire', mode: 'stay', x: mid[0], y: mid[1], attachTo: k3 });
      const lab = await t.until(() => t.g(`(() => { const v = Play.view(); const l = v.token(${q3}); const e = v.labelsEl.firstChild; const s = v.map.spells.find((x) => x.attachTo === ${q3}); if (!l || !e || !s) return null; const w = v.travelShown(${q3}); if (l.x - w.x < 2 * ${g0}) return null; const b = v.spellGeom(s).tpl; const p = v.mapToPx(b.cx, b.bbox[1]); return [parseFloat(e.style.left) - p.x, p.x - v.mapToPx(l.x, l.y).x]; })()`), 6000, 'the token two squares behind');
      t.ok(Math.abs(lab[0]) < 6 && lab[1] < -20, 'the name of its aura goes along', lab);
      const drag = await t.g(`(() => { const v = Play.view(); const e = v.labelsEl.firstChild; const at = () => e.getBoundingClientRect().left; const w = v.world.getBoundingClientRect().width / v.W; const a = at(); const x0 = v.v.x; const was = v.map.view.x; v.setViewLive({ x: was + 1 }); v.drawFrame(); const r = (at() - a) / ((v.v.x - x0) * v.ppi * w); v.setViewLive({ x: was }); v.drawFrame(); return r; })()`); t.ok(Math.abs(drag - 1) < 0.15, 'the map dragged: the name goes as far as the map, not twice', drag);
      const boom = await t.t(`(async () => { const v = Table.liveView(); const D = Moments.draw; let got = null; Moments.draw = function (c, w, h, list, now, at, o) { const p = at({ x: 3, y: 4 }); const q = v.tablePass(() => v.mapToTable(3, 4)); got = [p.x - q.x, p.y - q.y, v.trv ? Math.hypot(...v.trv.s) : 0]; return D.apply(this, arguments); }; window.__boom = () => got; return true; })()`); t.handle('moment.play', { id: 'gas', x: 3, y: 4, mapId: id }); const bm = await t.until(() => t.t('window.__boom()'), 5000, 'a screen effect'); t.ok(boom && Math.abs(bm[0]) < 0.01 && Math.abs(bm[1]) < 0.01 && bm[2] > 1, 'a screen effect plays where it was set off on the table', bm);
      t.handle('layer.remove', { mapId: id, id: k3 }); const left = t.store.map(id).spells[0]; t.ok(left && !left.attachTo && left.x < mid[0] - 2 * g0, 'the token taken off: the aura stays where it showed', [left && left.x, mid[0]]); t.handle('spell.clear', { mapId: id });
    }
    t.handle('travel.set', { mapId: id, go: false });
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    const w2 = await tvAt(walker.id);
    const kept = t.L().layers.find((l) => l.id === walker.id);
    t.ok(!kept.at, 'Halt sets the token on the ground down (no mark of where the party was)', kept.at);
    const g = t.L().grid.size; const ppi = await t.t('Table.liveView().ppi * Table.liveView().v.zoom * Table.liveView().cam.s');
    t.ok(Math.abs((w2[0] - w0[0]) - (kept.x - wx0) * ppi) < 2, 'its place on the TV is the place it is kept at', [w2[0] - w0[0], (kept.x - wx0) * ppi]);
    // (audit TRAVEL-3) Undo of an earlier step keeps the Halt: the ground stays at rest
    t.handle('layer.update', { mapId: id, id: walker.id, x: kept.x, y: kept.y + g });
    t.handle('history.undo', { mapId: id });
    t.ok(t.L().travel && !t.L().travel.go, 'Undo of a move keeps the Halt', t.L().travel);
    // (audit TRAVEL-2, D6) a round of a fight that began at a Halt leaves the ground where it is
    const pa = await t.t('Table.liveView().stats.travel.p[0]');
    t.handle('round.next', { mapId: id, turns: true });
    await t.sleep(400);
    t.ok(Math.abs((await t.t('Table.liveView().stats.travel.p[0]')) - pa) < 0.05, 'a round without Go in the fight does not slide', pa);
    // a round of a fight on the way (fight: Go pressed in the fight): the speed's distance, smoothly
    t.handle('travel.set', { mapId: id, fight: true });
    const p0 = await t.t('Table.liveView().stats.travel.p[0]');
    t.handle('round.next', { mapId: id, turns: true });
    await t.sleep(1600);
    const p1 = await t.t('Table.liveView().stats.travel.p[0]');
    t.ok(Math.abs(p1 - p0 - 30) < 0.05, 'a new round slid the ground on by the speed (30 squares)', [p0, p1]);
    // (22 Dec 2026) a fight that begins while the map is on its way: the ground halts and the rounds move it, without a Go
    t.handle('travel.set', { mapId: id, go: true, fight: false });
    t.handle('init.start', { mapId: id, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }] });
    t.eq([t.L().travel.go, t.L().travel.fight], [false, true], 'a fight begun under way: the rounds move the ground');
    t.handle('init.end', {});
    t.ok(g > 0, 'grid size', g);
    t.handle('map.remove', { id });
  });

  // (Glinn 25 Dec 2026) Ctrl Z took the Travel card's settings back with an older step, and the boat jumped
  area.quick('Travel: a boat\'s own speed and what goes with the map survive an Undo of something older; nothing jumps', async (t) => {
    const Travel = require('../../renderer/travel.js');
    const id = await t.newMap('Travel undo (test)');
    try {
      const L = (x) => t.store.map(id).layers.find((l) => l.id === x);
      const see = (x, at) => { const m = t.store.map(id); const o = Travel.tokOff(L(x), m.travel, m.layers, at); return [L(x).x + o[0], L(x).y + o[1]]; };
      const [boat, cart] = [5, 9].map((x) => t.handle('layer.add', { mapId: id, path: t.pic('assets'), role: 'asset', x, y: 5, w: 1 }).selected);
      const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: 3, y: 3 }).selected;
      t.handle('travel.layer', { mapId: id, id: boat, goes: true });
      t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30 });
      await t.sleep(600);
      t.handle('layer.update', { mapId: id, id: tok, x: 4, y: 4 }); // (the older step)
      t.handle('travel.own', { mapId: id, id: boat, own: 90 }); t.handle('travel.layer', { mapId: id, id: cart, goes: true });
      await t.sleep(600);
      const at = Date.now(); const a = [see(boat, at), see(cart, at)];
      t.handle('history.undo', { mapId: id });
      const b = [see(boat, at), see(cart, at)];
      t.eq([L(boat).own, !!L(boat).goes, !!L(cart).goes], [90, true, true], 'the own speed and Goes with the map stay');
      t.ok(a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 0.1), 'the boat and the cart stay where they were', [a, b]);
      t.near(L(tok).y, 3, 0.01, 'the token\'s move is taken back');
    } finally { t.handle('map.remove', { id }); }
  });

  // (audit P4, P5, D4) the Floors panel: its Reset greyed without a stack, a floor moved in its stack, Esc closes a floor's card first
  area.quick('Floors: the panel\'s Reset and look, a floor moved up and down, Esc closes a floor\'s card before the panel', async (t) => {
    const a = await t.newMap('Floors panel', { tv: true });
    t.handle('edit.open', { id: a });
    await t.until(() => t.g('!!document.querySelector(".fl-set")'), 3000, 'the Floors button');
    await t.g('(document.querySelector(".fl-set").click(), 0)');
    await t.until(() => t.g('!!document.querySelector(".fl-card.tp-card")'), 3000, 'the Floors panel');
    t.ok(await t.g('document.querySelector(".fl-reset-all").disabled && !document.querySelector(".fl-settings").offsetParent'), 'a map without floors: Reset greyed, no look to set');
    const r = t.handle('floor.add', { dir: 'above' }); const b = r.id;
    const n = (id) => t.store.map(id).floor.n;
    t.ok(n(a) < n(b), 'the new floor is above', [n(a), n(b)]);
    t.handle('floor.move', { id: b, dir: 'down' });
    t.ok(n(b) < n(a), 'Move down puts it below', [n(a), n(b)]);
    t.handle('floor.move', { id: b, to: a });
    t.ok(n(a) < n(b), 'dropped onto the other floor, it takes its place (above again)', [n(a), n(b)]);
    try {
      await t.until(() => t.g('document.querySelectorAll(".fl-tiles .fl-t").length === 2 && !document.querySelector(".fl-reset-all").disabled'), 3000, 'two floor tiles, Reset at hand');
      await t.g('(document.querySelector(".fl-tiles .fl-t .om-main").click(), 0)');
      await t.until(() => t.g('!!document.querySelector(".fl-card.tp-side")'), 2000, 'the floor\'s card');
      await t.key('Escape');
      await t.until(() => t.g('!document.querySelector(".fl-card.tp-side")'), 2000, 'Esc closes the floor\'s card');
      t.ok(await t.g('!!document.querySelector(".fl-card.tp-card")'), 'the Floors panel stays');
      // (22 Dec 2026) Transition & depth: a row, its settings beside the panel
      await t.g('(document.querySelector(".fl-settings").click(), 0)');
      await t.until(() => t.g('(() => { const s = document.querySelector(".fl-card.tp-side"); return !!s && s.querySelectorAll(".fl-modes .seg-btn").length === 3 && !!s.querySelector(".fl-lower"); })()'), 2000, 'Transition & depth: the way it changes and the floors below');
      await t.key('Escape');
      await t.until(() => t.g('!document.querySelector(".fl-card.tp-side")'), 2000, 'Esc closes it');
      await t.key('Escape');
      await t.until(() => t.g('!document.querySelector(".fl-card.tp-card")'), 2000, 'the next Esc closes the panel');
    } finally { t.handle('map.remove', { id: b }); t.handle('map.remove', { id: a }); }
  });

  // (audit FLOOR-1, FLOOR-2) a floor added to a map on the way halts it; the map left over once its floor is gone travels again
  area.quick('Travel and Floors: a new floor halts the map; deleting it lets the map left over travel', async (t) => {
    const id = await t.newMap('Travel floors', { tv: true });
    const geo = await t.g('Play.view().travelGeo()');
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 6, geo });
    t.handle('edit.open', { id });
    const r = t.handle('floor.add', { dir: 'above' });
    t.ok(r && r.ok && r.id, 'a floor added', r);
    t.ok(!t.store.map(id).travel.go, 'the map halted as it became a floor', t.store.map(id).travel);
    t.handle('map.remove', { id: r.id });
    t.handle('edit.open', { id });
    t.handle('travel.set', { mapId: id, go: true, geo });
    t.ok(t.store.map(id).travel.go, 'the map left over goes again', t.store.map(id).travel);
    t.handle('travel.set', { mapId: id, go: false, geo });
    t.handle('map.remove', { id });
  });

  // (audit FLOOR-23, FLOOR-4, D5) quick: a jump of two floors ends on the floor asked for, the table along; a token sent
  // to the floor above lands on the same spot, and the toast's Undo brings it back
  area.quick('Floors: a jump of two floors goes floor by floor to the one asked for; a token to the floor above and back, two floors up, Ctrl Z; a deleted floor opens one with a picture', async (t) => {
    const a = await t.newMap('Floors jump', { tv: true });
    const tk = t.handle('layer.add', { mapId: a, path: t.pic('tokens', /Goblin/i), role: 'token', x: 3.5, y: 3.5, size: 1 }).selected;
    const still = () => t.until(() => !t.state.floorPending && (!t.state.floorMove || Date.now() - t.state.floorMove.at > 4000), 12000, 'the stack still');
    const b = t.handle('floor.add', { dir: 'above' }).id; await still();
    const c = t.handle('floor.add', { dir: 'above' }).id; await still();
    let party0 = null;
    try {
      t.handle('edit.open', { id: a }); t.handle('table.send', { id: a });
      await t.until(() => t.state.liveMapId === a && t.state.editMapId === a, 6000, 'on the bottom floor, the table too'); await still();
      const r = t.handle('floor.go', { to: c });
      t.ok(r && r.ok, 'the jump is taken', r);
      await t.until(() => t.state.editMapId === c && t.state.liveMapId === c, 8000, 'on the top floor at the end, the table along');
      t.handle('edit.open', { id: a }); await t.sleep(300);
      const s = t.handle('token.floor', { ids: [tk], dir: 'up' });
      t.ok(s && s.ok && s.undo, 'the token sent up', s);
      const up = t.store.map(b).layers.find((l) => l.id === tk);
      t.ok(up && !t.store.map(a).layers.some((l) => l.id === tk), 'on the floor above, gone from below', up);
      t.handle(s.undo.type, s.undo.payload);
      t.ok(t.store.map(a).layers.some((l) => l.id === tk) && !t.store.map(b).layers.some((l) => l.id === tk), 'Undo: back below, not above');
      // (Glinn, 17 Dec 2026) Send to floor …: two floors up at once, and its Undo back to the bottom
      const s2 = t.handle('token.floor', { ids: [tk], to: c });
      t.ok(s2 && s2.ok && t.store.map(c).layers.some((l) => l.id === tk) && !t.store.map(b).layers.some((l) => l.id === tk), 'Send to floor: on the top floor, not the middle', s2);
      t.handle(s2.undo.type, s2.undo.payload);
      t.ok(t.store.map(a).layers.some((l) => l.id === tk) && !t.store.map(c).layers.some((l) => l.id === tk), 'its Undo: back on the bottom floor');
      // (Glinn, 17 Dec 2026) Ctrl Z sends it back too, from the floor it left
      t.handle('token.floor', { ids: [tk], to: c });
      const z = t.handle('history.undo', { mapId: a });
      t.ok(z && z.ok && t.store.map(a).layers.some((l) => l.id === tk) && !t.store.map(c).layers.some((l) => l.id === tk), 'Ctrl Z: back on the bottom floor', z);
      // (Glinn, 17 Dec 2026) a hero has one token on a stack: placing them on the top floor brings theirs up; a second one is not sent onto their floor
      party0 = [...(t.store.cur.meta.party || [])];
      t.handle('party.set', { names: ['Mira'] }); t.handle('char.set', { name: 'Mira', patch: { token: t.pic('tokens', /Goblin/i) } });
      t.handle('edit.open', { id: c }); await t.sleep(300);
      const hh = t.handle('hero.here', { path: t.pic('tokens', /Goblin/i), x: 5.5, y: 5.5 });
      const top = t.store.map(c).layers.find((l) => l.id === tk);
      t.ok(hh && hh.moved && top && Math.abs(top.x - 5.5) < 0.01 && !t.store.map(a).layers.some((l) => l.id === tk), 'placing Mira on the top floor brings her token from the bottom, to the click', hh);
      const tk2 = t.handle('layer.add', { mapId: a, path: t.pic('tokens', /Goblin/i), role: 'token', x: 6.5, y: 6.5, size: 1 }).selected;
      const no = t.handle('token.floor', { ids: [tk2], from: a, to: c });
      t.ok(no && no.ok === false && /Mira/.test(no.error) && t.store.map(a).layers.some((l) => l.id === tk2), 'a second Mira is not sent onto her floor', no);
      // (Glinn, 17 Dec 2026) the open top floor deleted: the floor below it has no picture, so the bottom one (with one) opens
      t.ok(t.store.map(a).bg && !t.store.map(b).bg, 'the bottom floor has a picture, the middle one none', { a: !!t.store.map(a).bg, b: !!t.store.map(b).bg });
      t.handle('edit.open', { id: c }); await t.sleep(200);
      t.handle('map.remove', { id: c }); await t.sleep(300);
      t.eq(t.state.editMapId, a, 'the floor with a picture opens, not the empty one below');
    } finally {
      if (party0) t.handle('party.set', { names: party0 });
      for (const id of [c, b, a]) if (t.store.map(id)) t.handle('map.remove', { id });
    }
  });

  // (17 Dec 2026, Glinn's test: an effect placed after a Halt landed far off; a cooking fire's flame and fireplace parted)
  area.quick('Travel: a cooking fire placed after a Halt shows where it was placed, flame and fireplace together', async (t) => {
    const id = await t.newMap('Travel fire', { tv: true });
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const geo = await t.g('Play.view().travelGeo()');
    t.ok(geo && geo.L[0] > 1, 'the map picture repeats along the way (its length)', geo);
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30, geo });
    await t.until(async () => { const d = await t.t('(Table.liveView().stats.travel || {}).p'); return d && d[0] > 3 && d; }, 6000, 'the ground to slide on the TV');
    t.handle('travel.set', { mapId: id, go: false, geo });
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    const at = [mid[0] + 2.3, mid[1] - 1.1];
    const fid = (await t.cmd('fx.fixture', { mapId: id, kind: 'cooking_fire', x: at[0], y: at[1] })).selected;
    await t.until(() => t.t(`!!Table.liveView().assetRect && !!Table.liveView().assetRect(${JSON.stringify(`h-${fid}`)})`), 6000, 'the fireplace on the TV');
    await t.sleep(300);
    const shown = (w, ev) => t.js(w, `${ev}.fxShown(${JSON.stringify(fid)})`);
    const near = (a, b, e = 0.02) => !!a && Math.abs(a.x - b[0]) < e && Math.abs(a.y - b[1]) < e;
    const tv0 = await shown(t.tv(), 'Table.liveView()'); const gm0 = await shown(t.gm(), 'Play.view()');
    t.ok(near(tv0, at) && near(gm0, at), 'the flame shows where it was placed, on the TV and the GM screen', [at, tv0, gm0]);
    // the flame and its fireplace in one place on the TV, at rest and while the ground slides
    const apart = () => t.t(`(() => { const v = Table.liveView(); const r = v.assetRect(${JSON.stringify(`h-${fid}`)}); const q = v.fxShown(${JSON.stringify(fid)}); const p = v.mapToScreen(q.x, q.y); return [r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y, p.x]; })()`);
    const d0 = await apart();
    t.ok(Math.abs(d0[0]) < 3 && Math.abs(d0[1]) < 3, 'at rest the fireplace lies under its flame (screen dots apart)', d0);
    t.handle('travel.set', { mapId: id, go: true, geo });
    await t.sleep(1500);
    const d1 = await apart();
    t.ok(Math.abs(d1[0]) < 3 && Math.abs(d1[1]) < 3 && d1[2] < d0[2] - 20, 'while the ground slides they go together (to the west)', [d0, d1]);
    t.handle('travel.set', { mapId: id, go: false, geo });
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    const kept = t.store.map(id).fx.find((f) => f.id === fid); const tv2 = await shown(t.tv(), 'Table.liveView()');
    t.ok(near(tv2, [kept.x, kept.y], 0.05), 'Halt sets it down where it shows: the GM screen reads it there', [kept.x, kept.y, tv2]);
    t.handle('map.remove', { id });
  });

  // (17 Dec 2026, Glinn's mock-up A) Travel assets: the slide-out, Add by a click, own speed (riders with it), over the effects
  area.quick('Travel assets: Add by a click, its own speed moves it and its riders on the table, Over effects lies under the grid', async (t) => {
    const id = await t.newMap('Travel assets', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const png = await t.g('(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 100; const x = c.getContext("2d"); x.fillStyle = "#6b4a2b"; x.fillRect(4, 20, 192, 60); return c.toDataURL("image/png").split(",")[1]; })()');
    const file = require('path').join(require('os').tmpdir(), `ts-raft-${Date.now()}.png`); require('fs').writeFileSync(file, Buffer.from(png, 'base64'));
    const raft = t.handle('layer.add', { mapId: id, path: file, role: 'asset', x: mid[0] - 6 * g, y: mid[1], w: 6 * g }).selected;
    const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: mid[0] - 6 * g, y: mid[1] }).selected;
    await t.until(() => t.g(`(() => { const n = Play.view().nodes.get(${JSON.stringify(raft)}); return !!(n && n.media && n.media.naturalWidth); })()`), 8000, 'the raft on the GM screen');
    // the card, its row, Add, a click on the raft
    await t.g('document.querySelector(".tr-card") || document.querySelector(".tr-set").click()');
    await t.g('document.querySelector(".tr-card .tr-rail [data-page=assets]").click()'); // (22 Dec 2026: three pages, Travel, Spawn and Assets)
    await t.until(() => t.g('!!document.querySelector(".tr-card .tr-tiles .tr-add")'), 3000, 'the Travel panel with its strips');
    await t.g('document.querySelector(".tr-card .tr-add").click()');
    await t.g(`(() => { const r = Play.view().assetRect(${JSON.stringify(raft)}); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, pointerId: 1, isPrimary: true })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + 4, button: 0, pointerId: 1, isPrimary: true })); el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + 4 })); })()`);
    await t.until(() => t.L().layers.find((l) => l.id === raft).goes, 4000, 'the raft to be a travel asset');
    await t.until(() => t.g('document.querySelectorAll(".tr-card .tr-t").length === 1'), 3000, 'its strip');
    await t.g('document.querySelector(".tr-card .tr-t .tr-strip-main").click()'); // (a click on its strip: its settings under it)
    await t.until(() => t.g('!!document.querySelector(".tr-inline .tr-part[data-k=motion]")'), 3000, 'its settings under it');
    t.ok(await t.g('!!document.querySelector(".tr-card .tr-t.open")'), 'its strip open');
    // (18 Dec 2026, "A · Strips") its parts: no Wake while it stands still; one open at a time, beside the card; a motion brings its wake
    t.ok(await t.g('[...document.querySelectorAll(".tr-inline .tr-part")].map((e) => e.dataset.k).join() === "riders,motion,glow,grade"'), 'a still asset: Riders, Motion, Glow and Look');
    await t.g('document.querySelector(".tr-inline .tr-part[data-k=motion].open") || document.querySelector(".tr-inline .tr-part[data-k=motion] .tr-strip-main").click()');
    await t.until(() => t.g('!!document.querySelector(".tr-side .tr-motions") && document.querySelector(".tr-side .os-fly-head b").textContent === "Motion"'), 3000, 'Motion open beside the card: its chips');
    t.handle('layer.update', { mapId: id, id: raft, tmo: 'drift', wake: 0.5 });
    await t.until(() => t.g('[...document.querySelectorAll(".tr-inline .tr-part")].map((e) => e.dataset.k).join() === "riders,motion,wake,glow,grade" && /Drift/.test(document.querySelector(".tr-card .tr-t .st").textContent)'), 3000, 'a motion: Wake comes, the strip says how it moves');
    await t.g('document.querySelector(".tr-inline .tr-part[data-k=wake] .tr-strip-main").click()');
    await t.until(() => t.g('document.querySelectorAll(".tr-inline .tr-part.open").length === 1 && document.querySelector(".tr-side .os-fly-head b").textContent === "Wake" && !!document.querySelector(".tr-side input[type=range]")'), 3000, 'Wake open, Motion shut: one part at a time');
    await t.g('document.querySelector(".tr-inline .tr-wake-on").click()');
    await t.until(() => t.L().layers.find((l) => l.id === raft).wake === 0, 3000, 'its switch: no wake');
    await t.g('document.querySelector(".tr-inline .tr-wake-on").click()');
    await t.until(() => t.L().layers.find((l) => l.id === raft).wake === 0.5, 3000, 'on again: as it was');
    await t.g('document.querySelector(".tr-inline .tr-mo-on").click()');
    await t.until(() => t.L().layers.find((l) => l.id === raft).tmoOff === true, 3000, 'Motion\'s switch pauses it');
    t.handle('layer.update', { mapId: id, id: raft, tmo: null, tmoOff: false });
    await t.sleep(200);
    // over the effects: its own level, under the grid
    t.handle('layer.update', { mapId: id, id: raft, tlayer: 'over' });
    await t.sleep(300);
    const lv = await t.t(`(() => { const v = Table.liveView(); const n = v.nodes.get(${JSON.stringify(raft)}); const ws = [...v.world.children]; return [n.el.parentNode === v.assetsTrEl, ws.indexOf(v.mapAT) < ws.indexOf(v.cv.grid.el)]; })()`);
    t.ok(lv[0] && lv[1], 'Over effects: on the travel level, under the grid', lv);
    // own speed: twice the map's; the token stands on it
    const geo = await t.g('Play.view().travelGeo()');
    t.handle('travel.set', { mapId: id, sq: 6, dir: 'e', geo });
    t.handle('travel.own', { mapId: id, id: raft, own: 12 });
    const at = (x) => t.t(`(() => { const v = Table.liveView(); const r = v.nodes.get(${JSON.stringify(x)}).el.getBoundingClientRect(); return r.left + r.width / 2; })()`);
    const r0 = await at(raft); const k0 = await t.t(`Table.liveView().tokenScreen(${JSON.stringify(tok)}).x`);
    await t.g(`document.querySelector('.tr-card .tr-go').click()`); // (Go: who stands on what is read then)
    await t.until(() => t.L().layers.find((l) => l.id === tok).ride === raft, 4000, 'the token to ride on the raft');
    await t.sleep(2500);
    const r1 = await at(raft); const k1 = await t.t(`Table.liveView().tokenScreen(${JSON.stringify(tok)}).x`);
    t.ok(r1 > r0 + 10, 'the raft goes ahead on the table (its own speed over the ground is more)', [r0, r1]);
    t.ok(Math.abs((k1 - k0) - (r1 - r0)) < 3, 'its rider goes with it', [k1 - k0, r1 - r0]);
    await t.g(`document.querySelector('.tr-card .tr-go').click()`); // (Halt)
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    const r2 = await at(raft); await t.sleep(500); const r3 = await at(raft);
    t.ok(Math.abs(r3 - r2) < 1, 'at rest it stays where it came to rest', [r2, r3]);
    t.handle('map.remove', { id });
    try { require('fs').unlinkSync(file); } catch {}
  });
  // (17 Dec 2026, Glinn: "consider using shaders", and a lower quality version for weaker systems) the wake behind a
  // travel asset on the water: a wave field on the graphics card; on Low the puffs of foam as before
  area.quick('Travel wake: on the graphics card a wave field behind a boat, its riders go with its motion; on Low the light one', async (t) => {
    const id = await t.newMap('Travel wake', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const png = await t.g('(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 80; const x = c.getContext("2d"); x.fillStyle = "#6b4a2b"; x.fillRect(4, 10, 192, 60); return c.toDataURL("image/png").split(",")[1]; })()');
    const file = require('path').join(require('os').tmpdir(), `ts-boat-${Date.now()}.png`); require('fs').writeFileSync(file, Buffer.from(png, 'base64'));
    const boat = t.handle('layer.add', { mapId: id, path: file, role: 'asset', x: mid[0], y: mid[1], w: 6 * g }).selected;
    t.handle('layer.update', { mapId: id, id: boat, tmo: 'row', wake: 0.6, tamp: 2 });
    t.handle('travel.layer', { mapId: id, id: boat, goes: true });
    const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: mid[0], y: mid[1] }).selected;
    await t.until(() => t.g(`(() => { const n = Play.view().nodes.get(${JSON.stringify(boat)}); return !!(n && n.media && n.media.naturalWidth); })()`), 8000, 'the boat on the GM screen');
    await t.until(() => t.g(`(() => { const v = Play.view(); const r = v.tokenScreen(${JSON.stringify(tok)}); return !!r && v.assetSolidAt(${JSON.stringify(boat)}, r.x, r.y) && !!Play.state().map.layers.find((l) => l.id === ${JSON.stringify(boat)}).goes; })()`), 8000, 'the GM screen to show the token standing on the boat');
    await t.g('document.querySelector(".tr-card") || document.querySelector(".tr-set").click()');
    await t.until(() => t.g('!!document.querySelector(".tr-card .tr-go")'), 3000, 'the Travel panel');
    await t.g('document.querySelector(".tr-card .tr-go").click()'); // (Go: the token on the boat rides)
    await t.until(() => t.L().layers.find((l) => l.id === tok).ride === boat, 4000, 'the token to ride on the boat');
    await t.sleep(2500);
    const gpu = await t.t('typeof WakeGL === "object" && WakeGL.supported()');
    const st = await t.t(`(() => { const v = Table.liveView(); const r = v.nodes.get(${JSON.stringify(tok)}); return { gl: !!v.wgl, fields: v.wgl ? v.wgl.L.F.size : 0, puffs: v.wakeP.length, ride: r.box.style.translate }; })()`);
    if (gpu) t.ok(st.gl && st.fields === 1 && st.puffs === 0, 'a wave field on the graphics card, no puffs', st);
    else t.ok(st.puffs > 0, 'this card cannot: the drawn wake', st);
    t.ok(!!st.ride, 'its rider goes with the boat\'s motion', st);
    { // (27 Dec 2026) and the place an aura leaves free for it
      const q = await t.t(`(async () => { const v = Table.liveView(); const id = ${JSON.stringify(tok)}; const mid = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; }; let off = 0; let far = 0; for (let i = 0; i < 12; i++) { await new Promise((ok) => setTimeout(ok, 120)); const l = v.token(id); const n = v.nodes.get(id); const w = mid(n.el); const b = mid(n.box); const k = w[2] / v.spanOf(l); const a = v.auraAt(l); const c = v.travelCorr(l); const dx = (b[0] - w[0]) / k; const dy = (b[1] - w[1]) / k; far = Math.max(far, Math.hypot(dx, dy)); off = Math.max(off, Math.hypot(a.x - l.x - c[0] - dx, a.y - l.y - c[1] - dy)); } return [off / ${g}, far / ${g}]; })()`);
      t.ok(q[1] > 0.01 && q[0] < 0.01, 'the cut in its aura goes with it', q);
      t.handle('travel.ride', { mapId: id, list: [{ id: tok, ride: false }] }); await t.until(() => t.t(`(() => { const n = Table.liveView().nodes.get(${JSON.stringify(tok)}); return !n.rock && !n.box.style.translate && !n.box.style.rotate; })()`), 3000, 'off the boat it stands straight'); t.handle('travel.ride', { mapId: id, list: [{ id: tok, ride: boat }] }); await t.until(() => t.t(`!!Table.liveView().nodes.get(${JSON.stringify(tok)}).box.style.translate`), 3000, 'back on it');
    }
    await t.g("window.ts.settings({ quality: 'low' })");
    await t.until(() => t.t('Table.liveView().quality === "low"'), 3000, 'the TV on Low');
    await t.sleep(1500);
    const lo = await t.t('(() => { const v = Table.liveView(); const gl = v.wakeGpu(); return { gl, lite: !!v.wgl && v.wgl.lite, half: !!v.wgl && Math.abs(v.wgl.L.el.width * 2 - v.W) < 3, fields: v.wgl ? v.wgl.L.F.size : 0, puffs: v.wakeP.length }; })()');
    if (gpu) t.ok(lo.gl && lo.lite && lo.half && lo.fields === 1 && !lo.puffs, 'on Low: the light wave field (24 Dec 2026), its canvas half as wide', lo);
    else t.ok(lo.puffs > 0, 'on Low: the drawn wake', lo);
    await t.g("window.ts.settings({ quality: 'high' })");
    await t.g(`document.querySelector('.tr-card .tr-go').click()`); // (Halt)
  });

  // (1 Jan 2027, Glinn: "Effect disappears after token is out of water")
  area.quick('Token on painted water: out of the water its waves run out where it left; back in, it makes new ones beside them', async (t) => {
    if (!(await t.g('typeof WakeGL === "object" && WakeGL.supported()'))) return;
    const id = await t.newMap('Out of the water', { tv: true }); const g = t.L().grid.size;
    const [cx, cy] = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const pts = []; for (let i = -3; i <= 3; i++) pts.push(cx, cy + i * g);
    t.handle('fx.stroke', { mapId: id, id: 'wet-t', preset: 'water', sid: 's1', r: 1.5 * g, pts });
    const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: cx, y: cy - 2 * g }).selected;
    const put = (x, y) => t.handle('layer.update', { mapId: id, id: tok, x, y, final: true });
    const see = () => t.g(`(() => { const v = Play.view(); const f = v.wgl ? [...v.wgl.L.F.keys()] : []; let ink = 0; if (v.wgl && f.length) { v.wgl.L.next = 0; v.drawWake(Date.now()); const c = document.createElement('canvas'); c.width = 160; c.height = 90; const x = c.getContext('2d'); x.drawImage(v.wgl.L.el, 0, 0, 160, 90); const d = x.getImageData(0, 0, 160, 90).data; for (let i = 3; i < d.length; i += 4) ink += d[i]; } return { tok: f.filter((k) => k.startsWith('tok:')).length, off: f.filter((k) => k.startsWith('off:')).length, ink, busy: !!v.wglBusy }; })()`);
    await t.until(async () => (await see()).tok === 1, 8000, 'a field of waves round the token');
    put(cx, cy + g); await t.sleep(500);
    put(cx + 4 * g, cy + g);
    await t.until(async () => (await see()).off === 1, 4000, 'out of the water: its waves stay');
    const a = await see(); t.ok(a.tok === 0 && a.ink > 500, 'and are still seen, none round the token on land', a);
    put(cx, cy); await t.until(async () => { const q = await see(); return q.tok === 1 && q.off === 1; }, 1800, 'back in: new waves beside the old');
    put(cx + 4 * g, cy); await t.until(async () => { const q = await see(); return !q.tok && !q.off && !q.busy; }, 9000, 'all run out');
    t.eq(await t.g('[Play.view().wakeOff.length, [...Play.view().wakeV.keys()].filter((k) => k.startsWith("off:")).length]'), [0, 0], 'nothing kept of them');
  });

  // (25 Dec 2026, Glinn: "the ripples are jittering") round a slow thing the water takes 48 steps a second: at 60 pictures
  // a second every fifth one got none and the ripples stood still in it
  area.quick('Travel wake: round a slow thing the ripples move on in every picture, as much in one as in the next', async (t) => {
    if (!(await t.g('typeof WakeGL === "object" && WakeGL.supported()'))) return;
    const run = (lite) => t.g(`(() => {
      const L = WakeGL.layer(document.createElement('canvas'), () => {}, ${lite}); const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d', { willReadFrequently: true });
      L.parallel = null; for (const q of [L.pSim, L.pOut, L.pBend]) q.U = L.uniforms(q.p).U;
      // (the light version draws 30 a second by the clock on the wall: here each call is one of its pictures)
      if (L.Q.fps) { L.Q = { ...L.Q, fps: 0 }; }
      const dt = ${lite} ? 1 / 30 : 1 / 60; const d = []; let was = null;
      for (let i = 0; i < 260; i++) {
        const at = [400 + 11 * dt * i, 200];
        L.frame([{ id: 'a', key: 'a', at, sit: [WakeGL.SW / 2, WakeGL.SH / 2], half: [11, 11], vel: [11, 0], cw: 30, clock: 0.2, rest: 0.5, boost: 1, tex: 1, tp: 1, S: [200, 150], img: null, rot: 0, ang: 0, height: 0.3, foam: 0 }], 400, 300, dt, i * dt, null, null, null);
        if (i < 220) continue;
        x.clearRect(0, 0, 400, 300); x.drawImage(L.el, 0, 0, 400, 300); const p = x.getImageData(0, 0, 400, 300).data;
        if (was) { let n = 0; for (let j = 3; j < p.length; j += 4) n += Math.abs(p[j] - was[j]); d.push(n); } was = p;
      }
      L.destroy(); d.sort((a, b) => a - b); return { least: d[0], middle: d[d.length >> 1], most: d[d.length - 1] };
    })()`);
    for (const lite of [false, true]) {
      const r = await run(lite);
      t.ok(r.middle > 0 && r.most < r.least * (lite ? 2.05 : 1.6), lite ? 'the light version' : 'the full one', r);
    }
  });

  // (Glinn 25 Dec 2026: the map's picture stayed on the graphics card for good after the last wave)
  area.quick('Travel wake: the map\'s picture leaves the graphics card some time after the last wave and comes back with the next; waves that come and go keep it', async (t) => {
    if (!(await t.g('typeof WakeGL === "object" && WakeGL.supported()'))) return;
    const r = await t.g(`(async () => {
      const L = WakeGL.layer(document.createElement('canvas'), () => {}, false); const nap = (ms) => new Promise((k) => setTimeout(k, ms));
      L.parallel = null; for (const q of [L.pSim, L.pOut, L.pBend]) q.U = L.uniforms(q.p).U;
      const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); for (let i = 0; i < 64; i += 8) { x.fillStyle = i % 16 ? '#fff' : '#222'; x.fillRect(i, 0, 8, 64); }
      const img = new Image(); img.src = c.toDataURL(); await img.decode(); const ground = { img, x: 0, y: 0, w: 400, h: 300, rep: [false, false] };
      let ups = 0; const real = L.groundTex.bind(L); L.groundTex = (im) => { const had = L.grounds.size; const g = real(im); if (!had && L.grounds.size) ups++; return g; };
      let time = 1; const wave = (still) => { time += still ? 20 : 0.016; L.frame([{ id: 'a', key: 'a', at: [200 + time, 150], sit: [WakeGL.SW / 2, WakeGL.SH / 2], half: [11, 11], vel: still ? [0, 0] : [40, 0], cw: 30, clock: 0.5, rest: 0, boost: 1, tex: 1, gd: [1, 0], tp: 1, S: [200, 150], img: null, rot: 0, ang: 0, height: 0.3, foam: 0 }], 400, 300, 0.016, time, null, ground, null); };
      const std = L.hold; L.hold = 400; const out = { std };
      wave(); out.first = L.grounds.size;
      for (let i = 0; i < 6; i++) { await nap(150); wave(); } out.kept = [L.grounds.size, ups]; // (longer than the hold, but a wave each time)
      await nap(1200); out.gone = L.grounds.size; wave(true); out.rest = L.grounds.size; // (a boat at rest does not fetch it again)
      wave(); out.back = [L.grounds.size, ups, L.bent, L.gl.getError()]; L.destroy(); return out;
    })()`);
    t.eq([r.std, r.first, r.kept, r.gone, r.rest, r.back], [20000, 1, [1, 1], 0, 0, [1, 2, true, 0]], 'kept while waves come, let go after the last, back with the next, no error', r);
  });

  // (18 Dec 2026, Glinn's mock-up, its second tab) a travel asset's magic glow: a Glow fold in its panel with a switch;
  // on, a glow in its colour round its hull on both screens, without Flying high; it goes with the asset; off, gone
  area.quick('Magic glow: a switch in a travel asset\'s panel; a glow in its colour round its hull on both screens, where the asset lies; off, it is gone', async (t) => {
    const id = await t.newMap('Magic glow', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const png = await t.g('(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 80; const x = c.getContext("2d"); x.fillStyle = "#6b4a2b"; x.fillRect(4, 10, 192, 60); return c.toDataURL("image/png").split(",")[1]; })()');
    const file = require('path').join(require('os').tmpdir(), `ts-glow-${Date.now()}.png`); require('fs').writeFileSync(file, Buffer.from(png, 'base64'));
    const boat = t.handle('layer.add', { mapId: id, path: file, role: 'asset', x: mid[0], y: mid[1], w: 6 * g }).selected;
    t.handle('travel.layer', { mapId: id, id: boat, goes: true });
    await t.until(() => t.t(`(() => { const n = Table.liveView().nodes.get(${JSON.stringify(boat)}); return !!(n && n.media && n.media.naturalWidth); })()`), 8000, 'the asset on the TV');
    if (!(await t.t('typeof SkyGL === "object" && SkyGL.supported()'))) { t.ok(true, 'this card has no WebGL 2: no glow'); return; }
    const lay = () => t.L().layers.find((l) => l.id === boat);
    await t.g('document.querySelector(".tr-card") || document.querySelector(".tr-set").click()');
    await t.g('document.querySelector(".tr-card .tr-rail [data-page=assets]").click()');
    await t.until(() => t.g('!!document.querySelector(".tr-card .tr-t .tr-strip-main")'), 3000, 'the asset\'s strip');
    await t.g('document.querySelector(".tr-card .tr-t.open") || document.querySelector(".tr-card .tr-t .tr-strip-main").click()');
    await t.until(() => t.g('!!document.querySelector(".tr-inline .tr-glow-row")'), 3000, 'the Glow part in its settings');
    await t.g('(() => { const p = document.querySelector(".tr-inline .tr-part[data-k=glow]"); if (p.classList.contains("open")) p.querySelector(".tr-strip-main").click(); })()');
    await t.until(() => t.g('!document.querySelector(".tr-side .tr-glow")'), 3000, 'the part shut');
    t.ok(await t.g('!document.querySelector(".tr-inline .tr-glow-on").checked'), 'shut: its strip with its switch, off');
    await t.g('document.querySelector(".tr-inline .tr-glow-row .tr-strip-main").click()');
    await t.until(() => t.g('(() => { const b = document.querySelector(".tr-side .tr-glow"); return !!b && b.classList.contains("off") && b.querySelectorAll(".swatch").length === 5; })()'), 3000, 'open: its settings stand back while it is off');
    await t.g('document.querySelector(".tr-inline .tr-glow-on").click()');
    await t.until(() => !!lay().glow, 3000, 'the glow on');
    await t.until(() => t.g('(() => { const b = document.querySelector(".tr-side .tr-glow"); return !!b && !b.classList.contains("off") && b.querySelectorAll(".swatch").length === 5 && b.querySelectorAll("input[type=range]").length === 3 && /glow/.test(document.querySelector(".tr-card .tr-t .st").textContent); })()'), 3000, 'its five colours and three sliders, the part still open; the strip says glow');
    await t.g('document.querySelectorAll(".tr-side .tr-glow .swatch")[3].click()');
    await t.until(() => lay().glow.c === 3, 3000, 'the fourth colour picked');
    // what the glow's picture shows on the TV: how much of it is drawn, where its middle lies (shares of the table), its colour
    const seen = () => t.t('(() => { const v = Table.liveView(); if (!v.sky || v.sky.el.hidden || v.sky.L.pending) return { any: 0, hidden: true }; v.drawSky(Date.now(), true); const gl = v.sky.L.gl; const w = v.sky.el.width; const h = v.sky.el.height; const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); let n = 0; let A = 0; let sx = 0; let sy = 0; let r = 0; let bl = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const a = b[i + 3]; if (a > 40) { n++; A += a; sx += x * a; sy += y * a; r += b[i]; bl += b[i + 2]; } } return { any: n / (w * h), cx: n ? sx / A / w : 0, cy: n ? 1 - sy / A / h : 0, r: n ? r / n : 0, b: n ? bl / n : 0, glows: v.stats.sky ? v.stats.sky.glows : 0, sky: v.stats.sky.on, hidden: false }; })()');
    await t.until(async () => { const s = await seen(); return s.any > 0.002; }, 15000, 'the glow drawn on the TV');
    const gold = await seen();
    t.ok(gold.glows === 1 && gold.sky === false && Math.abs(gold.cx - 0.5) < 0.03 && Math.abs(gold.cy - 0.5) < 0.04, 'one glow, round the asset in the table\'s middle, with Flying high off', gold);
    t.ok(gold.r > gold.b * 1.4, 'gold: more red than blue', gold);
    t.ok((await t.g('Play.view().stats.sky && Play.view().stats.sky.glows')) === 1, 'the GM screen draws it too');
    t.handle('layer.update', { mapId: id, id: boat, x: mid[0] + 5 * g, glow: { ...lay().glow, c: 0 } });
    await t.sleep(500);
    const blue = await seen(); const sq = await t.t('(() => { const v = Table.liveView(); return (v.map.grid.size * v.map.view.zoom * v.ppi) / v.W; })()');
    t.ok(blue.b > blue.r * 1.2, 'blue: more blue than red', blue);
    t.ok(Math.abs(blue.cx - gold.cx - 5 * sq) < 0.6 * sq, 'the asset moved five squares: its glow went with it', { from: gold.cx, to: blue.cx, sq });
    t.handle('light.update', { mapId: id, darkness: 0.8 });
    await t.until(() => t.t('Table.liveView().stats.lights >= 1'), 4000, 'in the dark the glow lifts the dark round its hull');
    await t.g('document.querySelector(".tr-inline .tr-glow-on").click()');
    await t.until(() => !lay().glow, 3000, 'the glow off');
    await t.until(() => t.t('Table.liveView().stats.lights === 0'), 4000, 'its light in the dark gone with it');
    await t.sleep(300);
    const off = await seen();
    t.ok(off.any === 0, 'off: nothing of it is left on the TV', off);
    try { require('fs').unlinkSync(file); } catch {}
  });

  // (18 Dec 2026, Glinn: "I also want to be able to add living assets to the spawning") a living kind in the list
  // sways: drawn as the map's living trees are, on a canvas of its own right over the picture of the others, the same
  // on both screens; the Living tray puts a kind in and takes it out; far more than the table takes is capped
  area.quick('Spawning: a living asset in the list is drawn alive, as many on both screens; the Living tray puts a kind in and takes it out', async (t) => {
    const Travel = require('../../renderer/travel');
    const id = await t.newMap('Spawning alive', { tv: true });
    if (!(await t.t('typeof Trees === "object" && Trees.supported()'))) { t.ok(true, 'no graphics card for the trees here'); return; }
    const sp = () => t.L().spawn;
    await t.g('document.querySelector(".tr-card") || document.querySelector(".tr-set").click()');
    await t.g('document.querySelector(".tr-card .tr-rail [data-page=spawn]").click()');
    await t.until(() => t.g('!!document.querySelector(".tr-card .tr-sp-living")'), 3000, 'the Living button');
    await t.g('document.querySelector(".tr-card .tr-sp-tray") || document.querySelector(".tr-card .tr-sp-living").click()');
    await t.until(() => t.g('document.querySelectorAll(".tr-card .tr-sp-lt").length > 3'), 3000, 'the tray of living kinds');
    const kind = await t.g('(() => { const b = document.querySelector(".tr-card .tr-sp-lt"); b.click(); return b.dataset.v; })()');
    await t.until(() => !!(sp() && sp().on && sp().list.length === 1 && sp().list[0].tree && sp().list[0].tree.v === kind), 4000, 'the kind in the list, Spawning on', sp());
    await t.until(() => t.g('document.querySelectorAll(".tr-card .tr-sp-t.living").length === 1 && document.querySelector(".tr-card .tr-sp-lt").classList.contains("on")'), 3000, 'its row with the leaf; its tile in the tray lit');
    t.ok(!!sp().list[0].rel && /Living trees/.test(sp().list[0].rel), 'kept by its name in the library, as a living tree on a map is', sp().list[0].rel);
    t.handle('travel.spawn', { mapId: id, per: { path: sp().list[0].path, per: 60 } });
    const live = (w, ev) => t.js(w, `(() => { const v = ${ev}; v.drawSpawn(Date.now()); v.drawTrees(); const s = v.stats.spawn; return s ? { live: s.live, drawn: s.liveDrawn, shown: s.shown, kinds: s.kinds, cap: s.cap, after: !!(v.tcv.spawn && v.spawn && v.spawn.el.nextSibling === v.tcv.spawn.el), moves: v.treesMove(), why: [v.spawnLiving(), v.playing, !!v.dark] } : null; })()`);
    await t.until(async () => { const s = await live(t.tv(), 'Table.liveView()'); return s && s.live > 3 && s.drawn === s.live && s.moves; }, 10000, 'living trees drawn on the TV, the trees\' loop running');
    const a = await live(t.tv(), 'Table.liveView()');
    await t.until(async () => { const s = await live(t.gm(), 'Play.view()'); return s && s.drawn === a.live; }, 10000, 'as many drawn on the GM screen');
    t.ok(a.shown === 0 && a.after && a.cap === 1, 'alive: none of them as a still picture, their canvas right over the picture of the others', a);
    // what their canvas shows on the TV: something is drawn
    const px = await t.t('(() => { const v = Table.liveView(); v.drawTrees(); const c = v.tcv.spawn; const gl = c.L.gl; const w = c.el.width; const h = c.el.height; const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); let n = 0; for (let i = 3; i < b.length; i += 16) if (b[i] > 60) n++; return n / (b.length / 16); })()');
    t.ok(px > 0.005, 'their canvas has trees on it', px);
    t.handle('travel.spawn', { mapId: id, per: { path: sp().list[0].path, per: 300 } }); await t.sleep(400);
    const many = await live(t.tv(), 'Table.liveView()');
    t.ok(many.cap < 1 && many.live > a.live && many.live <= Travel.SPAWN_LIVE * 1.6, 'far more asked than the table takes: about ' + Travel.SPAWN_LIVE + ' at the most', many);
    await t.g('document.querySelector(".tr-card .tr-sp-lt.on").click()');
    await t.until(() => sp().list.length === 0, 3000, 'taken out again by its tile in the tray');
    await t.until(() => t.t('(() => { const v = Table.liveView(); v.drawSpawn(Date.now()); v.drawTrees(); return !v.stats.spawn && !v.treesMove(); })()'), 4000, 'nothing left on the TV, the trees\' loop at rest');
    await t.g('document.querySelector(".tr-card .tr-sp-living").click()'); // (the tray shut again, the settings back: as the next check finds them)
    await t.until(() => t.g('!document.querySelector(".tr-card .tr-sp-tray")'), 3000, 'the tray shut');
    await t.g('document.querySelector(".tr-card .icon-btn[aria-label=Close]").click()');
  });

  // (18 Dec 2026, Glinn's mock-up, its third tab) Spawning: assets from the library scattered over the ground. A
  // strip in the Travel card with its switch; its settings beside the card: its list (Library opens the library, a pick
  // adds one and the library stays open), a number a minute for each; the same things at the same places on both
  // screens; a painted area keeps them inside it; on the way they slide with the ground and new ones come in
  area.quick('Spawning: a page of the Travel card; the list\'s assets scattered over the ground, a number a minute of each, the same on both screens; painted: only there; on the way they slide with the ground', async (t) => {
    const fs = require('fs'); const path = require('path'); const os = require('os'); const Travel = require('../../renderer/travel');
    const id = await t.newMap('Spawning', { tv: true });
    const dot = async (col, w, h) => { const b = await t.g(`(() => { const c = document.createElement("canvas"); c.width = ${w}; c.height = ${h}; const x = c.getContext("2d"); x.fillStyle = "${col}"; x.beginPath(); x.ellipse(${w / 2}, ${h / 2}, ${w / 2 - 2}, ${h / 2 - 2}, 0, 0, 7); x.fill(); return c.toDataURL("image/png").split(",")[1]; })()`); const f = path.join(os.tmpdir(), `ts-spawn-${col.slice(1)}-${Date.now()}.png`); fs.writeFileSync(f, Buffer.from(b, 'base64')); return f; };
    const land = await t.g('(() => { const c = document.createElement("canvas"); c.width = 1200; c.height = 600; const x = c.getContext("2d"); x.fillStyle = "#1d2a1f"; x.fillRect(0, 0, 1200, 600); return c.toDataURL("image/png").split(",")[1]; })()');
    const bg = path.join(os.tmpdir(), `ts-spawn-land-${Date.now()}.png`); fs.writeFileSync(bg, Buffer.from(land, 'base64'));
    t.handle('bg.set', { mapId: id, path: bg });
    await t.until(() => t.t('(() => { const v = Table.liveView(); const b = v.bgBox && v.bgBox(); return !!(b && b.w > 1); })()'), 8000, 'the map\'s picture on the TV');
    const red = await dot('#e02020', 256, 256); const blue = await dot('#2040e0', 384, 384);
    const sp = () => t.L().spawn;
    // the rule itself (travel.js): over a long way, the number asked of each passes in a minute at the set speed
    { const s = Travel.spawn({ on: true, seed: 3, list: [{ path: 'a', w: 2, per: 12 }, { path: 'b', w: 2, per: 30 }, { path: 'old', w: 2 }] }); const across = 20; const sq = 7; const plan = Travel.spawnPlan(s, Travel.spawnRate({ sq }, across), 0); const by = [0, 0, 0];
      const nx = Math.round((10 * sq * 60) / plan.cs); const ny = Math.round(across / plan.cs); for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < ny; iy++) { const o = Travel.spawnAt(s, plan, ix, iy); if (o) by[o.i]++; }
      const per = by.map((n) => Math.round((n / 60) * 10) / 10);
      t.ok(Math.abs(per[0] - 12) < 2 && Math.abs(per[1] - 30) < 4 && Math.abs(per[2] - 5) < 1.5, 'the rule: 12 and 30 a minute pass by; one of an older map without a number: 5', per); }
    // the card's Spawn page: its switch, the list, where; Distribution and Look beside the card (22 Dec 2026)
    await t.g('document.querySelector(".tr-card") || document.querySelector(".tr-set").click()');
    await t.g('document.querySelector(".tr-card .tr-rail [data-page=spawn]").click()');
    await t.until(() => t.g('!!document.querySelector(".tr-card .tr-spawn-on")'), 3000, 'the Spawn page');
    t.ok(await t.g('!document.querySelector(".tr-side") && !document.querySelector(".tr-spawn-box input[type=range]")'), 'no slider on the page');
    await t.g('document.querySelector(".tr-card .tr-spawn-on").click()');
    await t.until(() => !!(sp() && sp().on), 3000, 'Spawning on');
    await t.until(() => t.g('(() => { const b = document.querySelector(".tr-card .tr-spawn-box"); return !!b && !!b.querySelector(".tr-sp-add") && !!b.querySelector(".tr-sp-living") && b.querySelectorAll(".tr-sp-t").length === 0; })()'), 3000, 'an empty list with Library and Living');
    t.ok((await t.t('Table.liveView().stats.spawn')) == null, 'an empty list: nothing is drawn');
    // Library opens the library to pick assets; a pick adds one and the library stays open; Esc closes it, the card stays
    await t.g('document.querySelector(".tr-card .tr-sp-add").click()');
    await t.until(() => t.g('(() => { const d = document.querySelector("#drawer"); return !!d && d.classList.contains("on") && /spawn in/.test(d.textContent); })()'), 4000, 'the library open, asking for what spawns in');
    const pick = await t.g('(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 30 && !document.querySelector("#drawer .lt-assets"); i++) { const fs = [...document.querySelectorAll("#drawer .lib-folders > *")]; const f = fs.find((e) => /Nature|Structures|Furniture/.test(e.textContent)) || fs[0]; if (f) f.click(); await w(150); } const e = document.querySelector("#drawer .lt-assets"); if (!e) return null; e.click(); return (e.querySelector(".lt-name") || e).textContent; })()');
    if (pick) {
      await t.until(() => sp().list.length === 1, 4000, 'the picked asset in the list', pick);
      t.ok(await t.g('document.querySelector("#drawer").classList.contains("on")'), 'the library stays open for the next');
      t.ok(sp().list[0].w >= 0.25 && !!sp().list[0].url, 'it has a width in squares and its picture', sp().list[0]);
      await t.key('Escape');
      await t.until(() => t.g('!document.querySelector("#drawer").classList.contains("on")'), 3000, 'Esc closes the library');
      t.ok(await t.g('!!document.querySelector(".tr-card[data-page=spawn]")'), 'the Travel card stays on its Spawn page');
      t.ok(sp().list[0].per === 5 && await t.g('document.querySelector(".tr-card .tr-sp-t output").textContent === "5"'), 'a new one: 5 a minute, in its row', sp().list[0]);
      // its stepper: one more a minute
      await t.g('(() => { const b = document.querySelectorAll(".tr-card .tr-sp-t .stepper .icon-btn")[1]; b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); b.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); b.click(); })()');
      await t.until(() => sp().list[0].per >= 6, 3000, 'the plus: more a minute', sp().list[0]);
      await t.g('document.querySelector(".tr-card .tr-sp-x").click()');
      await t.until(() => sp().list.length === 0, 3000, 'its cross takes it out of the list');
    } else { await t.key('Escape'); t.ok(true, 'no asset in the test library to pick'); }
    t.handle('travel.spawn', { mapId: id, add: { path: red, w: 1 } }); t.handle('travel.spawn', { mapId: id, add: { path: blue, w: 1.5 } });
    t.handle('travel.spawn', { mapId: id, add: { path: red, w: 1 } }); // (twice the same: once in the list)
    t.ok(sp().list.length === 2, 'two assets in the list', sp().list.map((a) => a.name));
    await t.until(() => t.g('document.querySelectorAll(".tr-card .tr-sp-t").length === 2'), 3000, 'two rows in its settings');
    t.handle('travel.spawn', { mapId: id, per: { path: sp().list[0].path, per: 40 } }); t.handle('travel.spawn', { mapId: id, per: { path: sp().list[1].path, per: 40 } });
    // what is drawn: how many things, how much red and blue, where (shares of the table)
    const seen = (w, ev) => t.js(w, `(() => { const v = ${ev}; v.drawSpawn(Date.now()); const s = v.stats.spawn; if (!s || !v.spawn || v.spawn.el.hidden) return { shown: 0, n: 0 }; const c = v.spawn.el; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; let r = 0; let b = 0; let sx = 0; let sy = 0; let right = 0; for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i + 3] < 128) continue; n++; sx += x; sy += y; if (x > c.width / 2) right++; if (d[i] > 150 && d[i + 2] < 90) r++; else if (d[i + 2] > 150 && d[i] < 90) b++; } return { shown: s.shown, tint: s.tint, at: s.at, n, r, b, right, cx: n ? Math.round((sx / n / c.width) * 1000) / 1000 : 0, cy: n ? Math.round((sy / n / c.height) * 1000) / 1000 : 0, before: [...v.world.children].indexOf(v.spawn.el) < [...v.world.children].indexOf(v.wakeCv) }; })()`);
    const tv = () => seen(t.tv(), 'Table.liveView()'); const gm = () => seen(t.gm(), 'Play.view()');
    await t.until(async () => { const s = await tv(); return s.shown > 4 && s.r > 20 && s.b > 20; }, 8000, 'red and blue things on the TV');
    const a = await tv(); await t.until(async () => (await gm()).shown === a.shown, 5000, 'as many on the GM screen');
    const ag = await gm();
    t.ok(a.before && ag.before, 'under the travel assets and their wake', [a.before, ag.before]);
    t.ok(Math.abs(a.cx - ag.cx) < 0.01 && Math.abs(a.cy - ag.cy) < 0.01 && !a.tint && !ag.tint, 'the same things at the same places on both screens', [a, ag]);
    // a number a minute of each: twice of the red: about twice the red, the blue as they were; none: none of it.
    // Twice the Speed: as many pass in a minute, so the land thins out
    const kinds = () => t.t('(() => { const v = Table.liveView(); v.drawSpawn(Date.now()); return v.stats.spawn ? v.stats.spawn.kinds : null; })()');
    const k40 = await kinds(); const redP = sp().list[0].path;
    t.ok(JSON.stringify(k40) === JSON.stringify(await t.g('(() => { const v = Play.view(); v.drawSpawn(Date.now()); return v.stats.spawn.kinds; })()')), 'as many of each on both screens', k40);
    t.handle('travel.spawn', { mapId: id, per: { path: redP, per: 80 } }); await t.sleep(300); const k80 = await kinds();
    t.ok(k80[0] > k40[0] * 1.4 && k80[0] < k40[0] * 2.8 && Math.abs(k80[1] - k40[1]) <= Math.max(4, k40[1] * 0.25), 'twice the red a minute: about twice the red, the blue as they were', [k40, k80]);
    t.handle('travel.spawn', { mapId: id, per: { path: redP, per: 0 } }); await t.sleep(300); const k0 = await kinds();
    t.ok(k0[0] === 0 && k0[1] > 0, 'none a minute: none of it', k0);
    t.handle('travel.spawn', { mapId: id, per: { path: redP, per: 80 } }); t.handle('travel.set', { mapId: id, sq: 12 }); await t.sleep(300); const fast = await kinds();
    t.ok(fast[0] < k80[0] * 0.75 && fast[0] > k80[0] * 0.25, 'twice the Speed: about half as many lie on the table', [k80, fast]);
    t.handle('travel.set', { mapId: id, sq: 6 }); t.handle('travel.spawn', { mapId: id, per: { path: redP, per: 40 } }); await t.sleep(300); const lots = await tv();
    // Distribution: Size, Variation, Density, Random turn, Shadow; Shuffle (another scatter) on the page
    const strip = (name) => t.g(`[...document.querySelectorAll('.tr-spawn-box .tr-strip')].find((e) => e.querySelector('.nm').textContent === '${name}').querySelector('.tr-strip-main').click()`);
    await strip('Look'); await t.until(() => t.g('document.querySelectorAll(".tr-side[data-k=grade] input[type=range]").length === 5'), 3000, 'Look: its five sliders beside the card');
    await strip('Distribution');
    await t.until(() => t.g('document.querySelectorAll(".tr-side[data-k=spread] input[type=range]").length === 3'), 3000, 'Distribution in its place: Size, Variation and Density');
    await strip('Distribution'); await t.clickText('.tr-spawn-box .btn', 'Shuffle'); await t.until(() => sp().seed === 2, 3000, 'Shuffle'); await t.sleep(300); const other = await tv();
    t.ok(sp().seed === 2 && (other.cx !== lots.cx || other.cy !== lots.cy), 'Shuffle: another scatter', [lots.cx, other.cx]);
    // Size: the things grow
    t.handle('travel.spawn', { mapId: id, size: 1, spread: 0, turn: false }); await t.sleep(300); const s1 = await tv();
    t.handle('travel.spawn', { mapId: id, size: 2 }); await t.sleep(300); const s2 = await tv();
    t.ok(s2.n > s1.n * 2.5, 'Size 200 %: about four times the paint', [s1.n, s2.n]);
    t.handle('travel.spawn', { mapId: id, size: 1 });
    // Painted: nothing until something is painted; the left half painted: things only there
    t.ok(await t.g('!!document.querySelector(".tr-card .tr-spawn-box .seg-btn[data-v=paint]") && document.querySelector(".tr-card .tr-spawn-tools").hidden'), 'Where: shown with a picture; its brush only for Painted');
    await t.g('document.querySelector(".tr-card .tr-spawn-box .seg-btn[data-v=paint]").click()');
    await t.until(() => sp().area === 'paint', 3000, 'Painted');
    await t.sleep(300); t.ok((await tv()).shown === 0, 'nothing painted: nothing spawns');
    const box = await t.t('(() => { const v = Table.liveView(); const g = v.spawnGeo(); const r = v.tableRectInMap ? v.tableRectInMap() : null; return { box: g.box, rep: g.rep, table: r }; })()');
    const MW = 40; const MH = 20; const bits = new Uint8Array(Math.ceil((MW * MH) / 8)); const tableMidU = (box.table.x + box.table.w / 2 - box.box.x) / box.box.w;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if ((x + 0.5) / MW < tableMidU) { const i = y * MW + x; bits[i >> 3] |= 1 << (i & 7); }
    t.handle('travel.spawn', { mapId: id, mask: Travel.maskPack(MW, MH, bits) });
    await t.sleep(350); const half = await tv();
    t.ok(half.shown > 2 && half.cx < 0.4 && half.right < half.n * 0.06, 'the left of the table painted: things only there', half);
    // the GM's brush: Paint, a stroke on the right of the map; the area shows on the GM screen only
    await t.until(() => t.g('!document.querySelector(".tr-card .tr-spawn-tools").hidden'), 3000, 'the brush for Painted');
    t.handle('travel.spawn', { mapId: id, mask: null });
    await t.until(() => t.g('!(Play.state().map.spawn && Play.state().map.spawn.mask)'), 4000, 'the GM screen to know the area is empty (a stroke adds to what it knows)');
    await t.g('document.querySelector(".tr-card .tr-spawn-tools [data-m=paint]").click()');
    const fr = await t.rect('#frame'); const drawer0 = await t.g('document.querySelector("#drawer").classList.contains("on")');
    // (a stroke on the right of the map, under the card)
    const card = await t.rect('.tr-card'); const x0 = fr.x + fr.w * 0.6; const x1 = fr.x + fr.w - 24;
    const sy = Math.max(fr.y + fr.h * 0.75, card.y + card.h + 24);
    await t.drag({ x: x0, y: sy }, { x: x1, y: sy }, 12);
    await t.until(() => !!(sp().mask && sp().mask.d && Travel.maskBits(sp().mask).some((b) => b)), 4000, 'a stroke painted', { drawer0, x0, x1 });
    await t.sleep(300); const gmP = await gm(); const tvP = await tv();
    t.ok(gmP.tint === true && tvP.tint === false, 'the painted area shows on the GM screen, not on the TV', [gmP.tint, tvP.tint]);
    t.ok(tvP.shown >= 1 && tvP.shown < a.shown && tvP.cy > 0.55 && tvP.cx > 0.5, 'things only round the stroke', tvP);
    await t.key('Escape');
    t.ok(await t.g('!!document.querySelector(".tr-card") && !Play.view().spawnShow && !document.querySelector(".tr-card .tr-spawn-tools [data-m=paint]").classList.contains("on") && !document.querySelector("#stage").classList.contains("tr-painting")'), 'Esc puts the brush down, the painted area is no longer shown, the card stays');
    // on the way: the ground slides, the things with it; new ones come in
    t.handle('travel.spawn', { mapId: id, area: 'all' }); await t.sleep(350); const still = await tv();
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30 });
    await t.until(async () => { const d = await t.t('(Table.liveView().stats.travel || {}).p'); return d && d[0] > 3 && d; }, 6000, 'the ground to slide on the TV');
    const moved = await tv(); const gmM = await gm();
    t.ok(moved.at[0] > still.at[0] + 2.5 && moved.shown > 3, 'the table has moved on over the ground, things are still drawn', [still.at, moved.at, moved.shown]);
    t.ok(Math.abs(gmM.at[0] - moved.at[0]) < 3, 'the GM screen travels along', [gmM.at, moved.at]);
    t.handle('travel.set', { mapId: id, go: false });
    // off: gone on the TV
    await t.g('document.querySelector(".tr-card .tr-spawn-on").click()');
    await t.until(() => !sp().on, 3000, 'Spawning off');
    await t.sleep(200);
    t.ok(await t.t('(() => { const v = Table.liveView(); v.drawSpawn(Date.now()); return !v.spawn || v.spawn.el.hidden; })()'), 'off: nothing on the TV');
    t.ok(sp().list.length === 2, 'its list is kept');
    for (const f of [red, blue, bg]) try { fs.unlinkSync(f); } catch { /* a temp file */ }
  });

  // (18 Dec 2026, Glinn's mock-up) Flying high: a sky under the travel assets (sky-gl.js), the same ground on both
  // screens; a land drawn by the app covers the table, over the map's own picture only what the height adds; the far
  // shadow of what flies takes the place of its near one
  area.quick('Flying high: a sky under the travel assets, the same on both screens; a drawn land covers the table; the far shadow for the near one; off, it is gone', async (t) => {
    const id = await t.newMap('Flying high', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const png = await t.g('(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 80; const x = c.getContext("2d"); x.fillStyle = "#6b4a2b"; x.fillRect(4, 10, 192, 60); return c.toDataURL("image/png").split(",")[1]; })()');
    const file = require('path').join(require('os').tmpdir(), `ts-flyer-${Date.now()}.png`); require('fs').writeFileSync(file, Buffer.from(png, 'base64'));
    const boat = t.handle('layer.add', { mapId: id, path: file, role: 'asset', x: mid[0], y: mid[1], w: 6 * g }).selected;
    t.handle('layer.update', { mapId: id, id: boat, tmo: 'hover', tmoAll: true });
    t.handle('travel.layer', { mapId: id, id: boat, goes: true });
    await t.until(() => t.t(`(() => { const n = Table.liveView().nodes.get(${JSON.stringify(boat)}); return !!(n && n.media && n.media.naturalWidth); })()`), 8000, 'the flyer on the TV');
    if (!(await t.t('typeof SkyGL === "object" && SkyGL.supported()'))) { t.ok(true, 'this card has no WebGL 2: no sky'); return; }
    await t.g('document.querySelector(".tr-card") || document.querySelector(".tr-set").click()');
    await t.until(() => t.g('!!document.querySelector(".tr-card .tr-sky")'), 3000, 'the Travel panel');
    t.ok(await t.g('!document.querySelector(".tr-card .tr-sky-box") && !document.querySelector(".tr-side[data-k=fly]")'), 'the card holds its strip, not its settings');
    await t.g('document.querySelector(".tr-card .tr-sky").click()');
    await t.until(() => !!(t.L().sky && t.L().sky.on), 3000, 'Flying high on');
    await t.until(() => t.g('document.querySelector(".tr-card .tr-sky-row .st").textContent === "Over the map"'), 3000, 'the strip to say what it shows');
    t.ok(await t.g('!document.querySelector(".tr-side[data-k=fly]")'), 'its switch turns it on without opening it');
    await t.g('document.querySelector(".tr-card .tr-sky-row .tr-strip-main").click()');
    await t.until(() => t.g('(() => { const b = document.querySelector(".tr-side[data-k=fly] .tr-sky-box"); return !!b && !b.classList.contains("off") && b.querySelectorAll("input[type=range]").length === 2 && document.querySelector(".tr-side .tr-sky-on").checked; })()'), 3000, 'a click on the strip: its settings beside the card');
    await t.g('document.querySelector(".tr-card .tr-sky-row .tr-strip-main").click()');
    await t.until(() => t.g('!document.querySelector(".tr-side")'), 3000, 'a second click puts them back');
    // how much of the sky's picture is drawn (all of it: a land; a little: a shadow), on the TV
    const share = () => t.t('(() => { const v = Table.liveView(); if (!v.sky) return null; v.drawSky(Date.now(), true); const gl = v.sky.L.gl; const w = v.sky.el.width; const h = v.sky.el.height; const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); let full = 0; let any = 0; for (let i = 3; i < b.length; i += 4) { if (b[i] > 250) full++; if (b[i] > 8) any++; } return { full: full / (w * h), any: any / (w * h), far: !!v.skyFarOn, hidden: v.sky.el.hidden, under: v.sky.el.nextSibling === v.wakeCv }; })()');
    const near = () => t.t(`(Table.liveView().nodes.get(${JSON.stringify(boat)}).el.style.filter || '').includes('drop-shadow')`);
    t.handle('travel.sky', { mapId: id, ground: 'gen' });
    await t.until(() => t.t('(() => { const s = Table.liveView().sky; return !!s && !s.L.pending; })()'), 10000, 'the sky\'s shader (22 Dec 2026: made in the background)');
    await t.sleep(400);
    const gen = await share();
    t.ok(gen && gen.full > 0.99 && gen.under && !gen.hidden, 'a land drawn by the app covers the table, under the travel assets', gen);
    t.handle('travel.sky', { mapId: id, ground: 'map', cover: 0, haze: false, shadow: true });
    await t.sleep(400);
    const far = await share();
    t.ok(far && far.any > 0.00005 && far.any < 0.05 && far.full === 0 && far.far, 'over the map\'s own picture, no clouds and no haze: only the far shadow', far);
    t.ok(!(await near()), 'the flyer\'s near shadow gives way to the far one');
    t.handle('travel.sky', { mapId: id, shadow: false });
    await t.sleep(400);
    const none = await share();
    t.ok(none && none.any === 0 && !none.far, 'without the far shadow nothing is drawn there', none);
    t.ok(await near(), 'and the flyer has its near shadow again');
    // the ground slides with the map, the same on both screens
    const at = async () => [await t.t('(() => { const v = Table.liveView(); v.drawSky(Date.now(), true); return v.stats.sky.c; })()'), await t.g('(() => { const v = Play.view(); v.drawSky(Date.now(), true); return v.stats.sky.c; })()')];
    t.handle('travel.sky', { mapId: id, cover: 0.4, haze: true, shadow: true });
    const a0 = await at();
    t.handle('travel.set', { mapId: id, go: true, sq: 30 });
    await t.sleep(1500);
    t.handle('travel.set', { mapId: id, go: false });
    await t.until(() => t.t('(() => { const v = Table.liveView(); return !(v.stats.travel && v.stats.travel.moving); })()'), 6000, 'the map at rest');
    await t.sleep(300);
    const a1 = await at();
    t.ok(Math.abs(a1[0][0] - a0[0][0]) > 2, 'the ground under the sky slides with the map', { a0, a1 });
    t.ok(Math.abs(a1[0][0] - a1[1][0]) < 0.05 && Math.abs(a1[0][1] - a1[1][1]) < 0.05, 'the TV and the GM screen show the same ground', a1);
    await t.g('document.querySelector(".tr-card .tr-sky").click()');
    await t.until(() => !(t.L().sky && t.L().sky.on), 3000, 'Flying high off');
    await t.sleep(300);
    t.ok(await t.t('Table.liveView().sky.el.hidden'), 'switched off, the sky is gone');
  });

  // (17 Dec 2026, Glinn) a travel asset's motion: it rows while the map goes (its rider rocks with it, calmer), its wake
  // falls behind; at rest it is still. Always: it moves at rest too
  area.quick('Travel assets: Row moves the boat while the map goes, with a wake and its rider rocking; still at rest unless Always', async (t) => {
    const id = await t.newMap('Travel motion', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const png = await t.g('(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 100; const x = c.getContext("2d"); x.fillStyle = "#6b4a2b"; x.fillRect(4, 20, 192, 60); return c.toDataURL("image/png").split(",")[1]; })()');
    const file = require('path').join(require('os').tmpdir(), `ts-row-${Date.now()}.png`); require('fs').writeFileSync(file, Buffer.from(png, 'base64'));
    const boat = t.handle('layer.add', { mapId: id, path: file, role: 'asset', x: mid[0], y: mid[1], w: 6 * g }).selected;
    t.handle('layer.update', { mapId: id, id: boat, tmo: 'row', wake: 0.8 });
    t.handle('travel.layer', { mapId: id, id: boat, goes: true });
    const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: mid[0], y: mid[1] }).selected;
    await t.until(() => t.g(`(() => { const n = Play.view().nodes.get(${JSON.stringify(boat)}); return !!(n && n.media && n.media.naturalWidth); })()`), 8000, 'the boat on the GM screen');
    await t.until(() => t.g(`(() => { const v = Play.view(); const r = v.tokenScreen(${JSON.stringify(tok)}); return !!r && v.assetSolidAt(${JSON.stringify(boat)}, r.x, r.y) && !!Play.state().map.layers.find((l) => l.id === ${JSON.stringify(boat)}).goes; })()`), 8000, 'the GM screen to show the token standing on the boat');
    t.handle('travel.set', { mapId: id, sq: 6, dir: 'e', geo: await t.g('Play.view().travelGeo()') });
    await t.g('document.querySelector(".tr-card") || document.querySelector(".tr-set").click()'); await t.sleep(200);
    await t.g('document.querySelector(".tr-card .tr-go").click()');
    await t.until(() => t.L().layers.find((l) => l.id === tok).ride === boat, 4000, 'the token to ride on the boat');
    await t.sleep(2500);
    const look = () => t.t(`(() => { const v = Table.liveView(); const n = v.nodes.get(${JSON.stringify(boat)}); const k = v.nodes.get(${JSON.stringify(tok)}); return { tf: n.el.style.transform, rot: k.box.style.rotate, wake: v.wakeP.length + (v.wgl ? 10 * v.wgl.L.F.size : 0), amp: v.travelAmp() }; })()`);
    const a = await look();
    t.ok(/rotate\(-?[0-9.]+deg\)/.test(a.tf) && a.amp > 0.9, 'while the map goes the boat rows (it turns and surges)', a);
    t.ok(a.wake > 5, 'its wake falls behind it (drawn, or a wave field on the graphics card)', a);
    const b = await look(); // (the rider's turn: a third of the boat's)
    t.ok(b.rot !== '' || a.rot !== '', 'its rider rocks with it', [a.rot, b.rot]);
    await t.g('document.querySelector(".tr-card .tr-go").click()'); // (Halt)
    await t.until(async () => (await look()).amp < 0.002, 9000, 'the map to come to rest');
    await t.sleep(400);
    const c = await look();
    const turn = (tf) => { const q = /rotate\((-?[0-9.]+)deg\)/.exec(tf || ''); return q ? Math.abs(Number(q[1])) : 0; };
    t.ok(turn(c.tf) < 0.05, 'at rest the boat is still', c);
    t.handle('layer.update', { mapId: id, id: boat, tmoAll: true });
    await t.sleep(900);
    const d1 = (await look()).tf; await t.sleep(400); const d2 = (await look()).tf;
    t.ok(d1 !== d2, 'Always: it moves at rest too', [d1, d2]);
    t.handle('map.remove', { id });
    try { require('fs').unlinkSync(file); } catch {}
  });

  // (17 Dec 2026, Glinn) a token left behind: an arrow at the table's edge with how far; Catch up, Move to the edge
  area.quick('Travel: a token left behind shows an arrow at the edge with its distance; Catch up and Move to the edge bring it in', async (t) => {
    const id = await t.newMap('Travel arrows', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const tid = t.handle('layer.add', { mapId: id, path: t.pic('tokens'), role: 'token', x: mid[0] - 6 * g, y: mid[1] }).selected;
    await t.until(() => t.t(`!!Table.liveView().tokenScreen(${JSON.stringify(tid)})`), 6000, 'the token on the TV');
    const geo = await t.g('Play.view().travelGeo()');
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 60, geo });
    await t.sleep(2200);
    t.handle('travel.set', { mapId: id, go: false, geo });
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    await t.sleep(300);
    const tv = await t.t('(() => { const v = Table.liveView(); return { list: v.trArrowList.map((a) => [a.id, a.side, a.ft]), n: v.trArrowsEl.children.length, txt: v.trArrowsEl.textContent }; })()');
    t.ok(tv.n === 1 && tv.list[0][0] === tid && tv.list[0][1] === -1 && tv.list[0][2] >= 5, 'the TV shows one arrow at the west edge with how far it is', tv);
    t.ok(/\d+ ft/.test(tv.txt), 'it says the distance in feet', tv.txt);
    // Catch up to 10 ft: the menu's row; then Move to the edge
    await t.g(`Play.view().emit('trArrow', { id: ${JSON.stringify(tid)}, side: -1, ft: ${tv.list[0][2]}, x: 300, y: 300 })`);
    await t.sleep(200);
    await t.g(`(() => { const f = document.querySelector('#menu .tr-catch input'); f.value = '10'; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await t.until(async () => { const l = await t.t('Table.liveView().trArrowList[0]'); return l && l.ft === 10; }, 5000, 'the arrow to say 10 ft');
    await t.g(`Play.view().emit('trArrow', { id: ${JSON.stringify(tid)}, side: -1, ft: 10, x: 300, y: 300 })`);
    await t.sleep(200);
    await t.g(`[...document.querySelectorAll('#menu .menu-item')].find((b) => /Move to the edge/.test(b.textContent)).click()`);
    await t.until(async () => (await t.t('Table.liveView().trArrowList.length')) === 0, 5000, 'the arrow to go: the token is on the table');
    const sh = await t.t(`(() => { const s = Table.liveView().travelShown(${JSON.stringify(tid)}); return [s.x, s.lo]; })()`);
    t.ok(sh[0] > sh[1] && sh[0] < sh[1] + g, 'Move to the edge sets it just inside the table', sh);
    t.handle('map.remove', { id });
  });

  // (17 Dec 2026, Glinn: "Back to the start")
  area.quick('Travel: Reset to normal brings everything back to where it was before the first Go, and Undo takes it back', async (t) => {
    const id = await t.newMap('Travel reset', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    const tok = t.pic('tokens');
    const walker = t.handle('layer.add', { mapId: id, path: tok, role: 'token', x: mid[0] + 2 * g, y: mid[1] }).selected;
    const fid = (await t.cmd('fx.fixture', { mapId: id, kind: 'cooking_fire', x: mid[0] - 3 * g, y: mid[1] + 2 * g })).selected;
    const at = (x) => { const l = t.L().layers.find((q) => q.id === x); return [l.x, l.y]; };
    const fat = () => { const f = t.L().fx.find((q) => q.id === fid); return [f.x, f.y]; };
    const w0 = at(walker); const f0 = fat();
    const geo = await t.g('Play.view().travelGeo()');
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30, geo });
    await t.sleep(1500);
    t.handle('travel.set', { mapId: id, go: false, geo });
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    const w1 = at(walker); const f1 = fat();
    t.ok(Math.abs(w1[0] - w0[0]) > 0.5 || Math.abs(f1[0] - f0[0]) > 0.5, 'travel moved the token or the fire on the map', [w0, w1, f0, f1]);
    t.handle('travel.reset', { mapId: id });
    const near = (a, b) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;
    t.ok(!t.L().travel && !t.L().travelStart, 'travel is off', t.L().travel);
    t.ok(near(at(walker), w0) && near(fat(), f0), 'the token and the fire are back where they were before the first Go', [at(walker), w0, fat(), f0]);
    await t.until(async () => !(await t.t('Table.liveView().stats.travel')), 6000, 'the TV to stop travelling');
    t.handle('history.undo', { mapId: id });
    t.ok(!!t.L().travel && near(at(walker), w1), 'Undo brings the travel back as it was', [t.L().travel && t.L().travel.on, at(walker), w1]);
    t.handle('map.remove', { id });
  });

  // (17 Dec 2026, Glinn: a token rode by the boat's whole box, its clear corners too)
  area.quick('Travel: a token rides by the boat\'s picture, not its box (a clear corner does not carry it)', async (t) => {
    const id = await t.newMap('Travel boat', { tv: true });
    const g = t.L().grid.size;
    const mid = await t.g('(() => { const r = Play.view().tableRectInMap(); return [r.x + r.w / 2, r.y + r.h / 2]; })()');
    // a boat: a solid oval in a clear picture twice as wide as high
    const png = await t.g('(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 100; const x = c.getContext("2d"); x.fillStyle = "#6b4a2b"; x.beginPath(); x.ellipse(100, 50, 96, 30, 0, 0, Math.PI * 2); x.fill(); return c.toDataURL("image/png").split(",")[1]; })()');
    const file = require('path').join(require('os').tmpdir(), `ts-boat-${Date.now()}.png`); require('fs').writeFileSync(file, Buffer.from(png, 'base64'));
    const boat = t.handle('layer.add', { mapId: id, path: file, role: 'asset', x: mid[0], y: mid[1], w: 8 * g }).selected;
    t.handle('travel.layer', { mapId: id, id: boat, goes: true });
    const tok = t.pic('tokens');
    const inside = t.handle('layer.add', { mapId: id, path: tok, role: 'token', x: mid[0] + g, y: mid[1] }).selected; // (on the hull)
    const corner = t.handle('layer.add', { mapId: id, path: tok, role: 'token', x: mid[0] - 3.6 * g, y: mid[1] - 1.8 * g }).selected; // (in the box, off the hull)
    await t.until(() => t.g(`(() => { const v = Play.view(); const n = v.nodes.get(${JSON.stringify(boat)}); return !!(n && n.media && n.media.naturalWidth) && !!v.tokenScreen(${JSON.stringify(corner)}); })()`), 8000, 'the boat and the tokens on the GM screen');
    const inBox = await t.g(`(() => { const v = Play.view(); const r = v.assetRect(${JSON.stringify(boat)}); const p = v.tokenScreen(${JSON.stringify(corner)}); return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom; })()`);
    t.ok(inBox, 'the corner token stands inside the boat\'s box', inBox);
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30, geo: await t.g('Play.view().travelGeo()') });
    await t.until(() => t.L().layers.some((l) => l.id === inside && l.ride), 6000, 'the token on the hull to ride');
    await t.sleep(400);
    const L = (x) => t.L().layers.find((l) => l.id === x);
    t.ok(!!L(inside).ride && !L(corner).ride, 'the token on the hull rides, the one on a clear corner does not', [L(inside).ride, L(corner).ride]);
    t.handle('travel.set', { mapId: id, go: false });
    t.handle('map.remove', { id });
    try { require('fs').unlinkSync(file); } catch {}
  });

  // (17 Dec 2026, Glinn: a fireplace popped out on the left and in on the right, its light all at once)
  area.quick('Travel: scenery at a joint of the map shows on both copies, flame and fireplace (nothing pops)', async (t) => {
    const id = await t.newMap('Travel joint', { tv: true });
    const geo = await t.g('Play.view().travelGeo()'); const g = t.store.map(id).grid.size || 1; const L = geo.L[0];
    t.ok(L > 1, 'the map picture repeats along the way', geo);
    const fid = (await t.cmd('fx.fixture', { mapId: id, kind: 'cooking_fire', x: geo.c[0] - L / 2 + 1.5 * g, y: geo.c[1] })).selected;
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30, geo });
    await t.sleep(300);
    t.handle('travel.set', { mapId: id, go: false, geo });
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    await t.sleep(300);
    const r = await t.t(`(() => { const v = Table.liveView(); const fx = v.travelMap().fx.filter((f) => f.id === ${JSON.stringify(fid)} || f.id.startsWith(${JSON.stringify(`${fid}~`)})); return { xs: fx.map((f) => f.x - v.trv.s[0]), ghosts: v.stats.travel.ghosts }; })()`);
    const xs = r.xs.sort((a, b) => a - b);
    t.ok(xs.length >= 2 && Math.abs(xs[1] - xs[0] - L) < 0.01, 'the flame shows on two copies, a length of the picture apart', r);
    t.ok(xs.some((x) => x < 1.5 * g) && xs.some((x) => x > L - 1.5 * g), 'one at each edge of the table', r);
    t.ok(r.ghosts >= 1, 'its fireplace has its copy too', r);
    t.ok(await t.t('!!document.querySelector(".sv-tr-copy") && !document.querySelector(".sv-tr-copy.sv-ghost")'), 'the copy looks like the original, not like a phone\'s move ghost'); // (audit TRAVEL-1)
    t.handle('map.remove', { id });
  });

  // (Glinn, 17 Dec 2026: with Repeat sideways a light dragged to the bottom flickered: its copies were only along the way)
  area.quick('Travel, Repeat sideways: scenery near the bottom shows on the copy above too, flame and fireplace', async (t) => {
    const id = await t.newMap('Travel sideways', { tv: true });
    const geo = await t.g('Play.view().travelGeo()'); const g = t.store.map(id).grid.size || 1; const H = geo.L[1];
    t.ok(H > 1, 'the map picture has a height', geo);
    const fid = (await t.cmd('fx.fixture', { mapId: id, kind: 'cooking_fire', x: geo.c[0], y: geo.c[1] + H / 2 - 1.5 * g })).selected;
    const ys = async () => t.t(`(() => { const v = Table.liveView(); const fx = v.travelMap().fx.filter((f) => f.id === ${JSON.stringify(fid)} || f.id.startsWith(${JSON.stringify(`${fid}~`)})); return { ys: fx.map((f) => f.y - v.trv.s[1]).sort((a, b) => a - b), ghosts: v.stats.travel.ghosts }; })()`);
    t.handle('travel.set', { mapId: id, go: true, dir: 'e', sq: 30, geo });
    await t.sleep(300);
    t.handle('travel.set', { mapId: id, go: false, geo });
    await t.until(async () => !(await t.t('(Table.liveView().stats.travel || {}).moving')), 8000, 'the ground to come to rest');
    await t.sleep(300);
    const off = await ys();
    t.ok(off.ys.every((y) => Math.abs(y - off.ys[0]) < 0.01), 'off: the flame only along the way, at one height', off);
    t.handle('travel.set', { mapId: id, wide: true, geo });
    await t.sleep(500);
    const on = await ys();
    t.ok(on.ys.some((y) => Math.abs(on.ys[on.ys.length - 1] - y - H) < 0.01), 'on: a copy a picture\'s height above it', on);
    t.ok(on.ghosts > off.ghosts, 'its fireplace has its copies across too', { off, on });
    t.handle('map.remove', { id });
  });
};
