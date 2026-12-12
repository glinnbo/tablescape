// Phones: the DM's remote and the players' phones, asked over the network the way a real phone does
'use strict';
const path = require('path');
const fs = require('fs');

module.exports = (area) => {
  area.title('Phones');
  let ph = null; let A = null; let B = null; let D = null; let sa = null; let sb = null;
  let mapId = null; let tMira = null; let s = 1; let cx = 0; let cy = 0; let HO = null; let HO2 = null;
  area.before(async (K) => {
    await K.openDemo();
    mapId = await K.newMap('Phones (test)', { tv: true });
    const M = K.store.map(mapId);
    // (in the middle of a square, wherever this map's grid starts)
    s = M.grid.size || 1; cx = (M.grid.ox || 0) + 10.5 * s; cy = (M.grid.oy || 0) + 10.5 * s;
    K.handle('fog.enabled', { mapId, enabled: false });
    K.handle('party.set', { names: ['Mira', 'Thorin'] });
    K.handle('char.set', { name: 'Mira', patch: { token: K.pic('tokens', /Hero/i), dark: 60, color: '#6cc3ff' } });
    K.handle('char.set', { name: 'Thorin', patch: { token: K.pic('tokens', /Goblin/i), dark: 0, color: '#ffb35c' } });
    tMira = K.handle('layer.add', { mapId, path: K.pic('tokens', /Hero/i), role: 'token', x: cx, y: cy, size: 1 }).selected;
    K.handle('layer.add', { mapId, path: K.pic('tokens', /Goblin/i), role: 'token', x: cx + 3 * s, y: cy, size: 1 });
    K.handle('wall.add', { mapId, segs: [[cx - 2 * s, cy - 1.5 * s, cx + 2 * s, cy - 1.5 * s]] });
    ph = await K.phonesOn();
    await K.g(`window.ts.players('set', { on: true, pace: 'free', pings: true, eyes: true, trace: true })`);
    A = await ph.pair(K.settings.remote.playerKey, 'st-a', 'Phone A');
    B = await ph.pair(K.settings.remote.playerKey, 'st-b', 'Phone B');
    D = await ph.pair(K.settings.remote.key, 'st-dm', 'DM phone');
    sa = ph.stream(A.token); sb = ph.stream(B.token);
    await K.until(() => sa.last && sb.last, 5000, 'the phones to get their first state');
    HO = K.pic('handouts'); HO2 = path.join(path.dirname(HO), `Hers alone${path.extname(HO)}`); // (a second handout, for the Party bag as a list)
  });

  const mira = (t) => t.store.map(mapId).layers.find((l) => l.id === tMira);
  const at = (t) => [Math.round((mira(t).x - cx) / s), Math.round((mira(t).y - cy) / s)];

  area.quick('the phone app is served from the PC', async (t) => {
    const page = await ph.get('/');
    t.eq(page.status, 200, 'the page');
    t.ok(/html/.test(page.type) && /<script/.test(page.text || ''), 'it is a web page with the app in it', page.type);
    for (const f of ['/app.js', '/app.css', '/icons.js']) { const r = await ph.get(f); t.eq(r.status, 200, f); t.ok(r.bytes > 500, `${f} has content`, r.bytes); }
  });

  area.quick('a phone pairs with the players\' code as a player, with the DM\'s code as the remote; a wrong code is refused', async (t) => {
    t.eq([A.role, B.role, D.role], ['player', 'player', 'dm'], 'what the three phones are');
    t.ok(A.token && A.token !== B.token, 'each phone has its own pass');
    const bad = await ph.pair('000000', 'st-x', 'Stranger');
    t.ok(!bad.token && bad.status >= 400, 'a wrong code gets no pass', bad);
  });

  area.quick('a player\'s phone cannot do what the DM\'s phone does', async (t) => {
    const r = await ph.run(A.token, 'lights', { do: 'toggle' });
    t.ok(r.status === 403 || r.ok === false, 'the player is turned away', r);
    // L4 (open point): what the DM's phone is told and a player's is not (the check before looked at a key no state has)
    const sd = ph.stream(D.token);
    try {
      await t.until(() => sd.last, 4000, 'the DM phone\'s state');
      const dmOnly = Object.keys(sd.last).filter((k) => !['role', 'campaign', 'party', 'fight', 'handouts', 'ctl', 'msg', 'rules'].includes(k));
      t.ok(dmOnly.length >= 3, 'the DM phone has its own things', dmOnly);
      t.eq(dmOnly.filter((k) => k in sa.last), [], 'of them on a player\'s phone');
      t.eq(sa.last.role, 'player', 'the player phone\'s role');
    } finally { sd.close(); }
  });

  area.quick('a player picks a character and moves its token one square; a wall stops it', async (t) => {
    const pk = await ph.run(A.token, 'pick', { name: 'Mira' });
    t.ok(pk.ok, 'Mira can be picked', pk);
    const again = await ph.run(B.token, 'pick', { name: 'Mira' });
    t.ok(!again.ok, 'a second phone cannot take the same character', again);
    const p0 = at(t);
    // (a phone may not step faster than a few times a second)
    const step = async (dir) => { await t.sleep(250); const before = at(t); const r = await ph.run(A.token, 'move', { dir }); if (r.ok) await t.until(() => JSON.stringify(at(t)) !== JSON.stringify(before), 3000, `the step ${dir}`); else await t.sleep(250); return r; };
    const e = await step('e');
    t.ok(e.ok, 'the step east is allowed', e);
    t.eq(at(t), [p0[0] + 1, p0[1]], 'where the token stands after a step east');
    const n1 = await step('n');
    t.ok(n1.ok, 'the first step north is allowed', n1);
    t.eq(at(t), [p0[0] + 1, p0[1] - 1], 'where the token stands after a step north');
    const n2 = await step('n');
    t.ok(!n2.ok, 'the wall stops the second step north', n2);
    // (Glinn, 11 Dec 2026) and the token bumps into it on the TV: toward the wall (north), and back
    const bump = await t.until(async () => t.t(`(() => { const e = document.querySelector('.sv-token[data-id="${tMira}"]'); const a = e && e.getAnimations().find((q) => q.id === 'sv-bump'); return a ? a.effect.getKeyframes()[1].translate : null; })()`), 2000, 'the bump on the TV');
    const [bx, by] = String(bump).split(' ').map(parseFloat);
    t.ok(Math.abs(bx) < 0.5 && by < -2, 'the token bumps north, toward the wall', bump);
    t.eq(at(t), [p0[0] + 1, p0[1] - 1], 'where the token stands in front of the wall');
    // (bug hunt PH1, 30 Nov 2026) a hand-made step in a way that is none took the token off the map for good
    for (const dir of ['constructor', 'toString', '__proto__']) {
      await t.sleep(400);
      const odd = await ph.run(A.token, 'move', { dir });
      t.ok(!odd.ok, `a step "${dir}" is refused`, odd);
    }
    await t.sleep(300);
    t.ok(Number.isFinite(mira(t).x) && Number.isFinite(mira(t).y), 'the token still has its place', [mira(t).x, mira(t).y]);
    t.eq(at(t), [p0[0] + 1, p0[1] - 1], 'and stands where it stood');
    const mx = mira(t).x;
    t.handle('layer.update', { mapId, id: tMira, x: NaN, y: undefined, noHistory: true });
    t.eq(mira(t).x, mx, 'a place that is no number is not taken, whoever sends it');
  });

  // (Glinn, 11 Dec 2026) the phone's Fight and Turn buttons for the player's own token
  area.quick('a player\'s phone flips its own token to the fight picture and back, and turns it a quarter; nothing for a card without one', async (t) => {
    const me = () => (sa.last && sa.last.ctl && sa.last.ctl.me) || {};
    if (me().name !== 'Mira') { const pk = await ph.run(A.token, 'pick', { name: 'Mira' }); t.ok(pk.ok, 'Mira picked', pk); }
    await t.until(() => me().name === 'Mira' && me().token, 4000, 'the phone to be Mira with her token');
    t.eq(me().look, null, 'no Fight button while the card has no fight picture');
    const no = await ph.run(A.token, 'look');
    t.ok(!no.ok, 'and the phone cannot switch one on', no);
    const tvPic = () => t.t(`(() => { const e = document.querySelector('.sv-token[data-id="${tMira}"] img'); return e ? decodeURIComponent(e.src.split('/').pop()) : null; })()`);
    t.handle('char.set', { name: 'Mira', patch: { fight: t.pic('portraits', /captain/i) } });
    try {
      const L = await t.until(() => me().look, 4000, 'the Fight button on the phone');
      t.eq(L.on, false, 'off at first');
      t.ok(/^\/api\/face\/[\w-]+$/.test(L.pic || ''), 'its picture is a face address', L.pic);
      t.ok(!/captain|portraits|\.(png|jpe?g|webp)/i.test(JSON.stringify(sa.last)), 'no file name of the picture reaches the phone', L);
      const got = await ph.get(`${L.pic}?t=${encodeURIComponent(A.token)}`);
      t.ok(got.status === 200 && /^image\//.test(got.type), 'the phone may fetch the picture', [got.status, got.type]);
      const on = await ph.run(A.token, 'look');
      t.ok(on.ok && on.on === true, 'a tap: the fight picture', on);
      await t.until(() => me().look && me().look.on === true, 4000, 'the button lit');
      await t.until(async () => /captain/i.test((await tvPic()) || ''), 4000, 'the fight picture on the TV');
      t.eq((t.store.map(mapId).layers.find((l) => l.id === tMira) || {}).look, 'fight', 'the token keeps the look');
      const off = await ph.run(A.token, 'look');
      t.ok(off.ok && off.on === false, 'a second tap: the normal picture', off);
      await t.until(async () => /Hero/i.test((await tvPic()) || ''), 4000, 'the normal picture on the TV');
      // a quarter turn per tap, four of them all the way round
      const rot = () => Number((t.store.map(mapId).layers.find((l) => l.id === tMira) || {}).rotation) || 0;
      const r0 = rot(); const seen = [];
      for (let i = 0; i < 4; i++) { const r = await ph.run(A.token, 'turn'); t.ok(r.ok, `turn ${i + 1}`, r); seen.push(rot()); }
      t.eq(seen.map((r) => (((r - r0) % 360) + 360) % 360), [90, 180, 270, 0], 'a quarter turn each time, round to where it began');
      t.ok(seen.every((r) => r >= -180 && r <= 180), 'within the GM\'s Turn slider', seen);
      // Thorin's card has no fight picture: no button on his phone
      const pb = await ph.run(B.token, 'pick', { name: 'Thorin' });
      t.ok(pb.ok, 'Thorin picked', pb);
      await t.until(() => sb.last && sb.last.ctl && sb.last.ctl.me && sb.last.ctl.me.name === 'Thorin', 4000, 'the phone to be Thorin');
      t.eq(sb.last.ctl.me.look, null, 'no Fight button for Thorin');
      await ph.run(B.token, 'unpick');
    } finally {
      t.handle('layer.update', { mapId, id: tMira, look: null, rotation: 0, noHistory: true });
      t.handle('char.set', { name: 'Mira', patch: { fight: null } });
    }
  });

  // (Glinn, 29 Nov 2026: what the phones show is the Party bag; "marked for everyone" is "the party has it")
  // bug hunt MA6 (30 Nov 2026): the pictures were noted for the first device of a round only (a player's phone here)
  area.quick('the DM\'s phone can fetch the portraits its own state names, though the players\' phones connected first; a second later too', async (t) => {
    const sd = ph.stream(D.token);
    try {
      t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }] });
      const urls = await t.until(() => { const u = [...new Set(JSON.stringify(sd.last || {}).match(/\/api\/face\/[A-Za-z0-9_-]{8,40}/g) || [])]; return u.length && u; }, 6000, 'portraits in the DM phone\'s state');
      for (const wait of [0, 1700]) {
        await t.sleep(wait);
        const got = [];
        for (const u of urls) got.push((await ph.get(`${u}?t=${encodeURIComponent(D.token)}`)).status);
        t.ok(got.every((s) => s === 200), `the DM's phone gets every one of them (${wait} ms later)`, got);
      }
      const none = await ph.get(urls[0]);
      t.eq(none.status, 404, 'without a pass: nothing');
    } finally { t.handle('init.end', {}); sd.close(); }
  });

  // bug hunt, the phones question (30 Nov 2026; Glinn: a word on the GM screen)
  area.quick('a phone that takes over a character another phone held: the GM is told', async (t) => {
    // Phone A holds Mira. It is given to a phone that is not connected, as if that phone had gone to sleep with her
    const devs = t.settings.remote.devices;
    const a = devs.find((d) => d.char === 'Mira');
    t.ok(!!a, 'a phone holds Mira');
    const mine = devs.find((d) => d.token === A.token); const mine0 = mine ? mine.char : undefined; // (as the phones were, for afterwards)
    const ghost = { id: 'st-ghost', name: 'Sleeping phone', role: 'player', token: 'st-ghost-token', char: 'Mira' };
    delete a.char; devs.push(ghost);
    await t.g(`document.querySelectorAll('.toast').forEach((x) => x.remove()); 1`);
    try {
      const r = await ph.run(A.token, 'pick', { name: 'Mira' });
      t.ok(r.ok, 'the character is free for the phone that is here', r);
      const word = await t.until(() => t.g(`(() => { const x = [...document.querySelectorAll('.toast')].find((e) => /is Mira now/.test(e.textContent)); return x ? x.textContent : null; })()`), 4000, 'the word on the GM screen');
      t.ok(/Sleeping phone held Mira before/.test(word), 'it says who held her before', word);
    } finally {
      const i = devs.indexOf(ghost); if (i >= 0) devs.splice(i, 1);
      if (mine && mine !== a) { if (mine0 === undefined) delete mine.char; else mine.char = mine0; }
      if (a) a.char = 'Mira';
    }
  });

  // bug hunt MA7 (30 Nov 2026)
  area.quick('a renamed player keeps her phone and the tokens that were made hers', async (t) => {
    const fam = t.store.map(mapId).layers.find((l) => l.role === 'token' && l.id !== tMira);
    const dev = () => (t.settings.remote.devices || []).find((d) => d.id === A.id || d.name === 'Phone A') || {};
    t.handle('layer.update', { mapId, id: fam.id, player: 'Mira', noHistory: true });
    t.eq([fam.player, dev().char], ['Mira', 'Mira'], 'a token made Mira\'s, and the phone that holds Mira');
    try {
      const r = t.handle('char.rename', { from: 'Mira', to: 'Mirabel' });
      t.ok(r.ok, 'renamed', r);
      t.eq([t.store.map(mapId).layers.find((l) => l.id === fam.id).player, dev().char], ['Mirabel', 'Mirabel'], 'her token and her phone follow the new name');
    } finally {
      t.handle('char.rename', { from: 'Mirabel', to: 'Mira' });
      t.handle('layer.update', { mapId, id: fam.id, player: null, noHistory: true });
    }
    t.eq([dev().char, (t.store.cur.meta.party || []).includes('Mira')], ['Mira', true], 'and back again');
    await t.sleep(300);
  });

  area.quick('a handout in the Party bag reaches every player\'s phone at once, with its picture, without lying on the table', async (t) => {
    t.handle('handout.hide', {});
    t.handle('handout.bag', { path: HO });
    await t.until(() => (sa.last.handouts || []).length === 1 && (sb.last.handouts || []).length === 1, 4000, 'the handout on both phones');
    t.eq(t.state.handouts.length, 0, 'handouts on the table');
    const h = sa.last.handouts[0];
    t.ok(!!h.url, 'it has a picture', h);
    // Beta 3.8: the file's name is the DM's own label, often a spoiler: nothing of it reaches the phone
    const stem = path.parse(HO).name;
    t.eq([Object.keys(h), h.mine], [['url', 'mine'], false], 'only the picture\'s address is sent, and that it is the party\'s');
    t.ok(!JSON.stringify(sa.last).includes(stem) && !h.url.includes(encodeURIComponent(stem)) && !h.url.includes(stem), `"${stem}" is nowhere in what the phone gets`, h);
    const pic = await ph.get(`${h.url}${h.url.includes('?') ? '&' : '?'}t=${encodeURIComponent(A.token)}`);
    t.eq(pic.status, 200, 'the picture loads on the phone');
    t.ok(/image|video/.test(pic.type) && pic.bytes > 1000, 'it is a picture', [pic.type, pic.bytes]);
    const none = await ph.get(h.url);
    t.ok(none.status >= 400, 'without a pass the picture is not given out', none.status);
    t.handle('handout.unbag', { path: HO });
    await t.until(() => !(sa.last.handouts || []).length && !(sb.last.handouts || []).length, 4000, 'taken out of the bag it leaves the phones');
  });

  area.quick('a thing in the Party bag that one character has reaches only that player\'s phone', async (t) => {
    await ph.run(A.token, 'pick', { name: 'Mira' });
    await ph.run(B.token, 'pick', { name: 'Thorin' });
    t.handle('handout.bag', { path: HO, to: 'Mira' });
    await t.until(() => (sa.last.handouts || []).length === 1, 4000, 'the handout on Mira\'s phone');
    t.eq(sa.last.handouts[0].mine, true, 'her phone knows it is hers alone');
    await t.sleep(300);
    t.eq((sb.last.handouts || []).length, 0, 'handouts on Thorin\'s phone');
    t.handle('handout.share', { path: HO, to: null });
    await t.until(() => !(sa.last.handouts || []).length, 4000, 'the handout to leave Mira\'s phone');
  });

  // Beta 3.7: a table with miniatures: no tokens on the map, moving by phone off
  area.quick('with moving by phone off and no token on the map, a phone still says who it is and gets the handout only for that player', async (t) => {
    await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {});
    await t.g(`window.ts.players('set', { on: false })`);
    const bare = await t.newMap('Miniatures (test)', { tv: true });
    await t.until(() => sa.last && sa.last.ctl && sa.last.ctl.on === false && !sa.last.ctl.me, 4000, 'the phone to know that moving is off');
    t.ok((sa.last.ctl.chars || []).some((c) => c.name === 'Thorin'), 'it still offers the party to pick from', sa.last.ctl.chars);
    const r = await ph.run(B.token, 'pick', { name: 'Thorin' });
    t.ok(r.ok, 'picking a character is allowed', r);
    await t.until(() => sb.last.ctl && sb.last.ctl.me && sb.last.ctl.me.name === 'Thorin', 4000, 'the phone to be Thorin');
    t.ok(!sb.last.ctl.me.token, 'Thorin has no token on this map', sb.last.ctl.me);
    const no = await ph.run(B.token, 'move', { dir: 'e' });
    t.ok(!no.ok, 'moving stays off', no);
    t.handle('handout.share', { path: HO, to: ['Thorin'] });
    await t.until(() => (sb.last.handouts || []).length === 1, 4000, 'the handout on Thorin\'s phone');
    await t.sleep(300);
    t.eq((sa.last.handouts || []).length, 0, 'handouts on the other phone');
    t.eq(t.state.handouts.length, 0, 'handouts on the table');
    t.handle('handout.share', { path: HO, to: null });
    await ph.run(B.token, 'unpick', {});
    await t.g(`window.ts.players('set', { on: true })`);
    t.handle('edit.open', { id: mapId }); t.handle('table.send', { id: mapId });
    t.handle('map.remove', { id: bare });
    await t.until(() => sa.last && sa.last.ctl && sa.last.ctl.on === true, 4000, 'moving by phone on again');
  });

  area.deep('the real phone app shows a Handouts button; a tap shows the handout big', async (t) => {
    const { BrowserWindow } = require('electron');
    const C = await ph.pair(t.settings.remote.playerKey, 'st-c', 'Phone C');
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test' } });
    const errs = [];
    w.webContents.on('console-message', (e, lvl, msg) => { const level = typeof e.level === 'string' ? e.level : lvl; if (level === 'error' || level === 3) errs.push(e.message || msg); });
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${C.token}`);
      const js = (code) => w.webContents.executeJavaScript(code);
      await t.until(() => js(`!!document.querySelector('.pl-ho')`), 8000, 'the player view on the phone');
      t.eq(await js(`document.querySelector('.pl-ho').hidden`), true, 'no Party bag button while the bag is empty');
      t.handle('handout.bag', { path: HO });
      await t.until(() => js(`!document.querySelector('.pl-ho').hidden`), 5000, 'the Party bag button on the phone');
      t.eq(await js(`document.querySelector('.pl-ho').getAttribute('aria-label')`), 'Party bag', 'it is called Party bag');
      await js(`document.querySelector('.pl-ho').click()`);
      await t.until(() => js(`!!document.querySelector('.ho-view img, .ho-view video')`), 4000, 'the handout big on the phone');
      await t.until(() => js(`(() => { const i = document.querySelector('.ho-view img'); return !i || (i.complete && i.naturalWidth > 0); })()`), 5000, 'its picture to load');
      // Beta 3.7: handled like a photo in a gallery
      const box = () => js(`(() => { const r = document.querySelector('.ho-view img').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, z: document.querySelector('.ho-view').debug().z, W: innerWidth, H: innerHeight }; })()`);
      const fit = await box();
      t.ok(fit.z === 1 && fit.w <= fit.W + 1 && fit.h <= fit.H + 1, 'at first the whole of it fits the screen', fit);
      const touch = (type, id, x, y) => js(`document.querySelector('.ho-stage').dispatchEvent(new PointerEvent(${JSON.stringify(type)}, { pointerId: ${id}, clientX: ${x}, clientY: ${y}, bubbles: true, pointerType: 'touch', isPrimary: ${id === 1} }))`);
      const cx = fit.W / 2; const cy = fit.H / 2;
      // two fingers moving apart: bigger, around the spot between them
      await touch('pointerdown', 1, cx - 40, cy); await touch('pointerdown', 2, cx + 40, cy);
      for (let i = 1; i <= 5; i++) { await touch('pointermove', 1, cx - 40 - i * 16, cy); await touch('pointermove', 2, cx + 40 + i * 16, cy); }
      await touch('pointerup', 1, cx - 120, cy); await touch('pointerup', 2, cx + 120, cy);
      const big = await box();
      t.near(big.z, 3, 0.2, 'three times as far apart: three times as big');
      t.near(big.x + big.w / 2, cx, 3, 'the spot between the fingers stayed there');
      // one finger drags it; it never leaves the screen
      await touch('pointerdown', 1, cx, cy);
      for (let i = 1; i <= 6; i++) await touch('pointermove', 1, cx + i * 300, cy);
      await touch('pointerup', 1, cx + 1800, cy);
      await t.sleep(400);
      const moved = await box();
      t.ok(moved.x > big.x + 20, 'a finger moves it', [big.x, moved.x]);
      t.ok(moved.x <= 1, 'but its edge stops at the edge of the screen', moved);
      // a double tap: back to the whole of it
      for (let i = 0; i < 2; i++) { await touch('pointerdown', 1, cx, cy); await touch('pointerup', 1, cx, cy); await t.sleep(60); }
      await t.until(async () => (await box()).z === 1, 2000, 'a double tap to show the whole of it again');
      // Beta 3.8: no name on the handout
      const words = await js(`(() => { const v = document.querySelector('.ho-view'); return { text: v.querySelector('.ho-cap').textContent.trim(), alt: v.querySelector('img').alt, label: v.getAttribute('aria-label') }; })()`);
      t.eq(words, { text: '', alt: 'Handout', label: 'Handout' }, 'the handout shows without its file name');
      // the Party bag (Glinn, 29 Nov 2026): a second thing, this player's own: the bag opens as a list, hers is marked
      fs.copyFileSync(HO, HO2); await t.sleep(300);
      t.handle('party.set', { names: ['Mira', 'Thorin'] });
      await ph.run(C.token, 'pick', { name: 'Mira' });
      t.handle('handout.bag', { path: HO2, to: 'Mira' });
      await t.until(() => js(`document.querySelector('.pl-ho b').textContent === '2'`), 5000, 'two things in the bag on her phone');
      await js(`document.querySelectorAll('.ho-view').forEach((v) => (v._close ? v._close() : v.remove()))`);
      await js(`document.querySelector('.pl-ho').click()`);
      const sheet = await t.until(() => js(`(() => { const s = document.querySelector('.ho-list .ho-sheet'); return s && { title: s.querySelector('h2').textContent, tiles: s.querySelectorAll('.ho-tile').length, mine: [...s.querySelectorAll('.ho-mine')].map((e) => e.textContent), text: s.textContent }; })()`), 4000, 'the bag as a list');
      t.eq([sheet.title, sheet.tiles, sheet.mine], ['Party bag', 2, ['Yours']], 'Party bag: both things, hers marked Yours');
      t.ok(!sheet.text.includes(path.parse(HO).name) && !sheet.text.includes('Hers alone'), 'no file name on the phone', sheet.text);
      t.handle('handout.unbag', { path: HO2 });
      await t.until(() => js(`document.querySelectorAll('.ho-list .ho-tile').length === 1`), 4000, 'taken out of the bag it leaves the list on the phone');
      t.eq(errs, [], 'errors in the phone app');
    } finally {
      t.handle('handout.unbag', { path: HO });
      t.handle('handout.unbag', { path: HO2 });
      try { fs.unlinkSync(HO2); } catch { /* */ }
      await ph.run(C.token, 'calib', { on: false }).catch(() => {}); await ph.run(C.token, 'unpick', {}).catch(() => {}); // (the page looked for its seat once it was Mira: the TV's edge dark again, and Mira free for the checks that follow)
      w.destroy();
    }
  });

  // L2/L3 (open points): a handout's picture can be fetched only by the phones it is shown to, and only while it is
  // shown; a forgotten phone is shut out; a picture outside the library is never given out (L1)
  area.quick('a handout\'s picture: only for its phones, gone once taken back; a forgotten phone is shut out; nothing outside the library', async (t) => {
    const os = require('os');
    const fetchAs = (url, tok) => ph.get(`${url}${url.includes('?') ? '&' : '?'}t=${encodeURIComponent(tok)}`);
    await ph.run(A.token, 'pick', { name: 'Mira' });
    await ph.run(B.token, 'pick', { name: 'Thorin' });
    t.handle('handout.share', { path: HO, to: ['Mira'] });
    const url = (await t.until(() => (sa.last.handouts || [])[0], 4000, 'the handout on Mira\'s phone')).url;
    t.eq((await fetchAs(url, A.token)).status, 200, 'Mira\'s phone gets the picture');
    t.ok((await fetchAs(url, B.token)).status >= 400, 'Thorin\'s phone, not shown it, doesn\'t', url);
    const pic = await fetchAs(url, A.token);
    t.ok(/no-cache|no-store/.test(pic.cache) && !/max-age=86400/.test(pic.cache), 'the phone asks again each time (no 24-hour copy)', pic.cache);
    t.handle('handout.share', { path: HO, to: null });
    await t.until(() => !(sa.last.handouts || []).length, 4000, 'taken back');
    await t.until(async () => (await fetchAs(url, A.token)).status >= 400, 4000, 'the picture can\'t be fetched once taken back');
    // a portrait outside the library (as a crafted adventure file could name): its address leads nowhere
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-l1-'));
    const out = path.join(tmp, 'outside.png');
    fs.copyFileSync(t.pic('tokens', /Hero/i), out);
    const face0 = ((sb.last.party || []).find((p) => p.name === 'Thorin') || {}).face || null;
    try {
      t.handle('char.set', { name: 'Thorin', patch: { portrait: out } }); // (a portrait comes first: the phones' face)
      const face = (await t.until(() => (sb.last.party || []).find((p) => p.name === 'Thorin' && p.face && p.face !== face0), 8000, 'Thorin\'s new face named on the phone')).face;
      t.ok((await fetchAs(face, B.token)).status >= 400, 'a picture outside the library is not given out', face);
    } finally { t.handle('char.set', { name: 'Thorin', patch: { portrait: null } }); fs.rmSync(tmp, { recursive: true, force: true }); }
    // a forgotten phone is shut out
    const E = await ph.pair(t.settings.remote.playerKey, 'st-e', 'Phone E');
    t.ok(E.token, 'a fifth phone pairs');
    const dev = (t.settings.remote.devices || []).find((d) => d.name === 'Phone E');
    await t.g(`window.ts.remote('forget', { id: ${JSON.stringify(dev && dev.id)} })`);
    const r = await ph.run(E.token, 'pick', { name: 'Mira' });
    t.ok(r.status >= 400 && r.status < 500, 'its pass no longer works', r);
  });

  // P2/P3/P5 (open points): the GM remote's tile glows only for a GM device; a card without a speed walks 30 ft (an old
  // campaign speed no longer counts); a forgotten device comes back with Undo
  area.quick('the GM remote tile glows only for GM devices; a card without a speed walks 30 ft; Forget can be undone', async (t) => {
    t.ok(sa.last && sb.last, 'two player phones connected');
    await t.g(`Play.openPop('toolbox')`);
    const tile = await t.until(() => t.g(`(() => { const b = document.querySelector('#pop [data-id="remote"]'); return b ? { live: b.classList.contains('live') } : null; })()`), 3000, 'the Gamemaster remote tile');
    t.eq(tile.live, false, 'the tile glows with only players\' phones connected');
    const sd = ph.stream(D.token);
    try {
      await t.until(() => t.g(`!!document.querySelector('#pop [data-id="remote"].live')`), 4000, 'it glows once the GM phone connects');
    } finally { sd.close(); await t.g('Play.closePop()'); }
    // P3
    const old = t.settings.players.speed;
    t.settings.players.speed = 25; // (a campaign speed kept from before F4)
    t.handle('char.set', { name: 'Thorin', patch: { speed: null } });
    try {
      const mv = await t.until(() => t.g(`(() => { const p = Play.state().players; return p && p.moves && p.moves.Thorin; })()`), 3000, 'Thorin in the players\' list');
      t.eq(mv.speed, 30, 'a card without a speed walks 30 ft');
    } finally { if (old === undefined) delete t.settings.players.speed; else t.settings.players.speed = old; }
    // P5: Forget, then Undo
    const F = await ph.pair(t.settings.remote.key, 'st-f', 'Undo phone');
    const dev = (t.settings.remote.devices || []).find((d) => d.name === 'Undo phone');
    const r = await t.g(`window.ts.remote('forget', { id: ${JSON.stringify(dev.id)} })`);
    t.ok(r && r.ok && r.back, 'forgotten, with a way back', r);
    t.ok((await ph.run(F.token, 'ping', {})).status >= 400, 'its pass stops working');
    t.ok((await t.g(`window.ts.remote('unforget', { id: ${JSON.stringify(r.back)} })`)).ok, 'Undo');
    t.ok((await ph.run(F.token, 'ping', {})).ok, 'its pass works again');
    await t.g(`window.ts.remote('forget', { id: ${JSON.stringify(dev.id)} })`);
  });

  // L5 (open point): the players' turn order on their phones: hidden fighters left out, unshown ones as ?? without a face
  area.quick('the players\' turn order: hidden enemies left out, unshown ones as ?? without a face, nothing while it is hidden', async (t) => {
    t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Goblin', init: 14 }, { name: 'Assassin', init: 10, hidden: true }] });
    try {
      t.handle('init.update', { show: true });
      const f = await t.until(() => sa.last.fight && sa.last.fight.cards.length && sa.last.fight, 4000, 'the turn order on the phone');
      const names = f.cards.map((c) => c.name);
      t.ok(!names.includes('Assassin') && !JSON.stringify(sa.last).includes('Assassin'), 'the hidden one is nowhere on the phone', names);
      t.ok(names.includes('Mira'), 'the player by name', names);
      const gob = f.cards.find((c) => !c.pc);
      t.ok(gob && gob.name === '??' && !gob.known && !gob.face, 'an enemy not shown yet: ?? without a face', gob);
      t.ok(!JSON.stringify(sa.last).includes('Goblin'), 'its name is nowhere on the phone');
      t.handle('init.update', { show: false });
      await t.until(() => !sa.last.fight, 4000, 'no turn order on the phone while it is hidden from the table');
    } finally { t.handle('init.end', {}); }
  });

  // O1/O4/O5 (open points): the real phone page as a player holds it sideways: pick a character, the seat set-up survives
  // moving being switched off and on, every button on the screen, still connected after the map changes
  area.deep('the real phone page sideways: pick, a seat set-up that can\'t get stuck, every button on screen, still on after a map change', async (t) => {
    const { BrowserWindow } = require('electron');
    await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {});
    const P = await ph.pair(t.settings.remote.playerKey, 'st-p', 'Phone P');
    const w = new BrowserWindow({ show: false, width: 667, height: 320, webPreferences: { partition: 'phone-test-o' } }); // (a small phone held sideways, its browser bars taken off)
    const errs = [];
    w.webContents.on('console-message', (e, lvl, msg) => { const level = typeof e.level === 'string' ? e.level : lvl; if (level === 'error' || level === 3) errs.push(e.message || msg); });
    const js = (code) => w.webContents.executeJavaScript(code);
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${P.token}`);
      await t.until(() => js(`[...document.querySelectorAll('.pick-card')].some((b) => b.textContent.includes('Mira'))`), 8000, 'Who are you? with Mira');
      await js(`[...document.querySelectorAll('.pick-card')].find((b) => b.textContent.includes('Mira')).click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib')`), 5000, 'the seat set-up');
      // O1: moving switched off meanwhile: the phone follows (it stayed on the set-up for good)
      await t.g(`window.ts.players('set', { on: false })`);
      await t.until(() => js(`!!document.querySelector('.ctl.wait')`), 5000, 'the phone to say moving is off');
      await t.g(`window.ts.players('set', { on: true })`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib, .ctl.drive')`), 5000, 'back to the set-up once moving is on');
      if (await js(`!!document.querySelector('.ctl.calib')`)) await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().click()`); // (Skip)
      await t.until(() => js(`!!document.querySelector('.ctl.drive')`), 5000, 'the controller');
      // O4: sideways, every button on the screen
      await t.until(() => js(`document.querySelectorAll('.dr-c:not([hidden]), .dr-tab').length >= 4`), 4000, 'its buttons');
      const off = await js(`[...document.querySelectorAll('.dr-c:not([hidden]), .dr-tab')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), bottom: Math.round(r.bottom), right: Math.round(r.right) }; }).filter((x) => x.bottom > innerHeight + 1 || x.right > innerWidth + 1)`);
      t.eq(off, [], 'buttons off the screen of a small phone held sideways (667 × 320)');
      // O5: the map changes; the page still gets its state
      const other = await t.newMap('Phones other (test)', { tv: true });
      try {
        await t.until(() => js(`document.body.dataset.conn === 'on' && !!document.querySelector('.ctl')`), 5000, 'still connected after the map changed');
      } finally { t.handle('edit.open', { id: mapId }); t.handle('table.send', { id: mapId }); t.handle('map.remove', { id: other }); }
      t.eq(errs, [], 'errors in the phone app');
    } finally { w.destroy(); await ph.run(P.token, 'unpick', {}); }
  });

  // O2/O5 (open points): the DM's phone page: a quick double tap on the turn arrow gives one next turn, not two
  area.deep('the GM remote page: a double tap on the turn arrow is one next turn', async (t) => {
    const { BrowserWindow } = require('electron');
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-d' } });
    const js = (code) => w.webContents.executeJavaScript(code);
    t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Goblin', init: 14 }, { name: 'Ogre', init: 9 }] });
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${D.token}`);
      await t.until(() => js(`!!document.querySelector('.st-arrow')`), 8000, 'the turn strip on the GM remote');
      const order = t.state.init.entries.map((e) => e.id);
      const at0 = order.indexOf(t.state.init.turn);
      await js(`(() => { const b = document.querySelector('.st-arrow'); b.click(); b.click(); })()`);
      await t.sleep(800);
      t.eq(order.indexOf(t.state.init.turn), (at0 + 1) % order.length, 'one turn on, not two');
    } finally { t.handle('init.end', {}); w.destroy(); }
  });

  area.deep('the DM\'s phone gets the remote\'s list and can black the TV out', async (t) => {
    const sd = ph.stream(D.token);
    await t.until(() => sd.last, 4000, 'the remote\'s state');
    t.eq(sd.last.role, 'dm', 'the role');
    t.ok(!('ctl' in sd.last), 'the remote has no player controls');
    const q0 = !!t.state.quiet;
    const q = await ph.run(D.token, 'sound', { do: 'quiet' });
    t.ok(q.ok && !!t.state.quiet === !q0, 'Mute from the phone', [q, t.state.quiet]);
    await ph.run(D.token, 'sound', { do: 'quiet' });
    t.eq(!!t.state.quiet, q0, 'and back');
    const b0 = !!t.state.blackout;
    const r = await ph.run(D.token, 'run', { item: { kind: 'do', ref: 'blackout', label: 'Blackout', icon: 'screen-share-off' } });
    await t.sleep(300);
    t.ok(r.ok !== false && !!t.state.blackout === !b0, 'Blackout from the phone', [r, t.state.blackout]);
    await ph.run(D.token, 'run', { item: { kind: 'do', ref: 'blackout', label: 'Blackout', icon: 'screen-share-off' } });
    await t.sleep(300);
    t.eq(!!t.state.blackout, b0, 'and back');
    sd.close();
  });

  // ---------- UI audit, group UI 5: Phones (Open Points VE) ----------
  const devOf = (t, x) => (t.settings.remote.devices || []).find((d) => d.token === x.token);
  const fresh = (t) => t.g(`window.ts.players('set', {})`); // (the GM's state anew)
  const only = async (t, who, name) => { await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {}); const r = await ph.run(who.token, 'pick', { name }); t.ok(r.ok, `${name} picked`, r); };

  area.quick('VE6, VE8: a phone is called by its character until the GM names it; one that left gives its character to the next pick at once; the seat glow is counted per phone', async (t) => {
    await only(t, A, 'Mira');
    const dA = devOf(t, A);
    const rows = async () => { await fresh(t); return t.g(`Play.state().players.phones.map((d) => [d.name, d.char, d.connected])`); };
    // (30 Nov 2026: it waits for the list. Read in the same instant as the pick, the list was sometimes the one from before:
    // this failed once in a full run, and the line about Mira further down failed whenever the area was run quick)
    await t.until(async () => (await rows()).some((x) => x[0] === 'Mira\'s Phone A'), 4000, 'Mira\'s Phone A in the GM\'s list');
    const no = await ph.run(B.token, 'pick', { name: 'Mira' });
    t.ok(!no.ok && /another phone/.test(no.error || ''), 'while Phone A is connected Phone B is turned away', no);
    try {
      await t.g(`window.ts.remote('rename', { id: ${JSON.stringify(dA.id)}, name: 'Anna' })`);
      t.ok((await rows()).some((x) => x[0] === 'Anna' && x[1] === 'Mira'), 'renamed by the GM: that name stays', await rows());
      t.ok(/on Anna/.test((await ph.run(B.token, 'pick', { name: 'Mira' })).error || ''), 'and it is the name a player is told');
      // the seat: two phones look for theirs, one finds it: the edge still glows for the other
      t.ok((await ph.run(B.token, 'pick', { name: 'Thorin' })).ok, 'Phone B is Thorin');
      await ph.run(A.token, 'calib', { on: true }); await ph.run(B.token, 'calib', { on: true });
      t.eq(t.state.calib, true, 'the TV\'s edge glows');
      await ph.run(A.token, 'calib', { on: false });
      t.eq(t.state.calib, true, 'still glowing for the second phone');
      await ph.run(B.token, 'calib', { on: false });
      t.eq(t.state.calib, false, 'out when the last one is done');
      await ph.run(B.token, 'unpick', {});
      // Phone A leaves (a dead battery): its character goes to the next phone that picks it, at once
      sa.close();
      await t.until(async () => (await rows()).some((x) => x[0] === 'Anna' && !x[2]), 5000, 'Phone A away');
      await t.until(() => sb.last.ctl.chars.find((c) => c.name === 'Mira').taken == null, 4000, 'Mira no longer shown as taken on the other phone');
      const yes = await ph.run(B.token, 'pick', { name: 'Mira' });
      t.ok(yes.ok, 'Phone B takes Mira without waiting a minute', yes);
      t.eq(dA.char, undefined, 'Phone A has no character any more');
    } finally {
      delete dA.named; dA.name = 'Phone A';
      sa = ph.stream(A.token);
      await t.until(() => sa.last, 5000, 'Phone A back');
      await ph.run(B.token, 'unpick', {});
    }
  });

  area.quick('VE7: an aim that arrives after its step or let-go is dropped; one that came too soon is shown a moment later', async (t) => {
    await only(t, A, 'Mira');
    const aims = () => t.g(`[...document.querySelectorAll('#viewport .sv-aim-cell')].map((e) => [Math.round(parseFloat(e.style.left)), Math.round(parseFloat(e.style.top))])`);
    const n0 = Date.now();
    await t.sleep(400);
    await ph.run(A.token, 'aim', { dir: 's', n: n0 + 1 });
    const south = await t.until(async () => { const a = await aims(); return a.length === 1 && a[0]; }, 3000, 'the aim on the map');
    await ph.run(A.token, 'aim', { dir: null, n: n0 + 10 });
    await t.until(async () => (await aims()).length === 0, 3000, 'the aim gone when the stick is let go');
    await ph.run(A.token, 'aim', { dir: 'e', n: n0 + 5 }); // (sent before the let-go, here after it)
    await t.sleep(300);
    t.eq((await aims()).length, 0, 'aims on the map from before the let-go');
    // two within a moment: the second one is the one that stays
    await t.sleep(100);
    await Promise.all([ph.run(A.token, 'aim', { dir: 's', n: n0 + 20 }), ph.run(A.token, 'aim', { dir: 'w', n: n0 + 21 })]);
    await t.sleep(350);
    const west = (await aims())[0];
    t.ok(west && west[0] < south[0] && west[1] < south[1], 'the last of two quick aims is the one shown (west, not south)', [west, south]);
    // a step, then an aim from before it
    const p0 = at(t);
    await t.sleep(250);
    const st = await ph.run(A.token, 'move', { dir: 's', n: n0 + 30 });
    t.ok(st.ok, 'a step south', st);
    await t.until(() => at(t)[1] === p0[1] + 1, 3000, 'the token a square south');
    await ph.run(A.token, 'aim', { dir: 'w', n: n0 + 25 });
    await t.sleep(300);
    t.eq((await aims()).length, 0, 'aims on the map from before the step');
    await ph.run(A.token, 'aim', { dir: 'n', n: n0 + 40 });
    await t.until(async () => (await aims()).length === 1, 3000, 'a new aim right after the step');
    await t.sleep(250);
    await ph.run(A.token, 'move', { dir: 'n', n: n0 + 50 });
    await t.until(() => at(t)[1] === p0[1], 3000, 'the token back');
  });

  area.quick('VE11: an old code is answered without a panel that does not exist', async (t) => {
    const bad = await ph.pair('000001', 'st-y', 'Stranger');
    t.ok(/join code/.test(bad.error || '') && /Gamemaster remote/.test(bad.error || '') && !/→ Remote\b/.test(bad.error || ''), 'what an old code is told', bad.error);
  });

  // (Glinn, 12 Dec 2026) a fight: the stick steers a ghost, Undo takes a step back, Move walks the path; no limits, a count
  // of the turn's feet (5-10-5, or every square the same); players pass through players but never stop on one; others block
  area.quick('a fight: the stick steers a ghost and Move walks its path; the count is 5-10-5 and limits nothing; a player passes a player but cannot stop there; a monster blocks', async (t) => {
    await only(t, A, 'Mira');
    const p0 = at(t); const home = { x: mira(t).x, y: mira(t).y };
    const sq = (dx, dy) => ({ x: home.x + dx * s, y: home.y + dy * s });
    // Thorin (a player) one square south, a monster three squares south
    const thorin = t.handle('layer.add', { mapId, path: t.pic('tokens', /Goblin/i), role: 'token', ...sq(0, 1), size: 1 }).selected;
    const ogre = t.handle('layer.add', { mapId, path: t.pic('tokens', /Ogre/i), role: 'token', ...sq(0, 3), size: 1 }).selected;
    const me = () => (sa.last && sa.last.ctl && sa.last.ctl.me) || {};
    const F = () => me().fight || {};
    const step = async (dir) => { await t.sleep(220); return ph.run(A.token, 'move', { dir }); };
    const tv = (code) => t.t(`(() => { ${code} })()`);
    t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
    try {
      await t.until(() => F().mine, 4000, 'Mira\'s turn on her phone');
      t.eq([F().total, F().speed, F().ghost], [0, 30, false], 'the count at the start of her turn: 0 of 30 ft, no ghost');
      t.ok((await step('s')).ok, 'a step south onto Thorin: he is a player, she passes', null);
      t.eq(at(t), p0, 'the token stays where it stands: the ghost walks');
      await t.until(() => F().ghost && F().stop, 3000, 'the ghost on Thorin\'s square');
      t.ok(/Thorin stands there/.test(F().stop), 'the phone says whose square it is', F().stop);
      const no = await ph.run(A.token, 'go', {});
      t.ok(!no.ok && /Thorin stands there/.test(no.error || ''), 'Move is refused on his square', no);
      t.ok((await step('s')).ok, 'on south, past Thorin');
      const wall = await step('s');
      t.ok(!wall.ok && /in the way/.test(wall.error || ''), 'the monster stops the ghost', wall);
      t.ok((await step('se')).ok && (await step('se')).ok, 'two diagonals, south-east');
      await t.until(() => F().total === 25, 3000, 'the count: 5 + 5 + 5 + 10 (the second diagonal) = 25 ft');
      // the TV: the ghost, the dotted line, the count against the speed
      const seen = await t.until(() => tv(`const g = document.querySelector('.sv-ghost'); const tag = document.querySelector('.sv-trail-total'); return g && tag ? { line: !!document.querySelector('.sv-ghost-path polyline'), tag: tag.textContent } : null;`), 3000, 'the ghost on the TV');
      t.eq(seen, { line: true, tag: '25 / 30 ft' }, 'the ghost, its line and the count on the TV');
      t.ok((await step('nw')).ok, 'back north-west onto the path\'s square before');
      await t.until(() => F().total === 15, 3000, 'that step comes off: 15 ft');
      t.ok((await ph.run(A.token, 'undo', {})).ok, 'Undo');
      await t.until(() => F().total === 10, 3000, 'one more step off: 10 ft');
      t.eq(at(t), p0, 'and the token has not moved yet');
      // past the speed: a count, never a limit
      for (const dir of ['e', 'e', 'e', 'e', 'e']) t.ok((await step(dir)).ok, `a step ${dir}`);
      await t.until(() => F().total === 35, 3000, '35 ft planned');
      t.ok(await t.until(() => tv(`const tag = document.querySelector('.sv-trail-total'); return tag && tag.classList.contains('past') ? tag.textContent : null;`), 3000, 'amber past the speed'), 'the TV\'s count turns amber past 30 ft');
      const go = await ph.run(A.token, 'go', {});
      t.ok(go.ok && go.steps === 7, 'Move walks the 7 squares', go);
      await t.until(() => JSON.stringify(at(t)) === JSON.stringify([p0[0] + 5, p0[1] + 2]) && !F().walking, 5000, 'the token at the ghost\'s square');
      t.eq([F().used, F().total, F().ghost], [35, 35, false], 'walked 35 ft this turn, no ghost any more');
      const dots = await tv(`return document.querySelectorAll('.sv-trail-dot').length;`);
      t.ok(dots >= 6, 'the squares walked leave their dots on the TV', dots);
      // every square the same: Settings → Tokens on the table → Diagonals
      await t.g(`window.ts.settings({ "tokens": { "diag": "one" } })`);
      t.ok((await step('sw')).ok && (await step('sw')).ok, 'two diagonals more');
      await t.until(() => F().total === 45, 3000, 'every square 5 ft: 35 + 5 + 5');
      t.ok((await ph.run(A.token, 'undo', {})).ok && (await ph.run(A.token, 'undo', {})).ok, 'both taken back');
      await t.g(`window.ts.settings({ "tokens": { "diag": null } })`);
      // the next turn: the count starts again, a ghost not walked is dropped
      t.ok((await step('w')).ok, 'a new ghost');
      await t.until(() => F().ghost, 3000, 'the ghost');
      t.handle('init.next', {});
      await t.until(() => F().mine === false, 3000, 'the Ogre\'s turn');
      t.handle('init.next', {});
      await t.until(() => F().mine && F().total === 0 && !F().ghost, 3000, 'Mira again: 0 ft, the ghost dropped');
      t.eq(at(t), [p0[0] + 5, p0[1] + 2], 'the token stayed where it was walked to');
    } finally {
      t.handle('init.end', {});
      await t.g(`window.ts.settings({ "tokens": { "diag": null, "pass": false } })`);
      for (const id of [thorin, ogre]) t.handle('layer.remove', { mapId, id });
      t.handle('layer.update', { mapId, id: tMira, x: home.x, y: home.y, final: true, noHistory: true });
    }
  });

  area.quick('"Tokens pass through each other": a player passes a monster too, outside a fight as well, but a ghost never stops on one', async (t) => {
    await only(t, A, 'Mira');
    const p0 = at(t); const home = { x: mira(t).x, y: mira(t).y };
    const ogre = t.handle('layer.add', { mapId, path: t.pic('tokens', /Ogre/i), role: 'token', x: home.x, y: home.y + s, size: 1 }).selected;
    const step = async (dir) => { await t.sleep(250); return ph.run(A.token, 'move', { dir }); };
    try {
      const no = await step('s');
      t.ok(!no.ok && /in the way/.test(no.error || ''), 'off: the monster blocks', no);
      await t.g(`window.ts.settings({ "tokens": { "pass": true } })`);
      t.ok((await step('s')).ok, 'on: a step onto the monster outside a fight');
      await t.until(() => at(t)[1] === p0[1] + 1, 3000, 'the token on its square');
      t.ok((await step('n')).ok, 'and back');
      await t.until(() => at(t)[1] === p0[1], 3000, 'the token back');
      t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
      await t.until(() => sa.last.ctl.me.fight && sa.last.ctl.me.fight.mine, 4000, 'Mira\'s turn');
      t.ok((await step('s')).ok, 'in a fight: the ghost onto the monster');
      const go = await ph.run(A.token, 'go', {});
      t.ok(!go.ok && /Someone stands there/.test(go.error || ''), 'Move is refused there, without the monster\'s name', go);
    } finally {
      t.handle('init.end', {});
      await t.g(`window.ts.settings({ "tokens": { "pass": false } })`);
      t.handle('layer.remove', { mapId, id: ogre });
      t.handle('layer.update', { mapId, id: tMira, x: home.x, y: home.y, final: true, noHistory: true });
    }
  });

  // ---------- (Glinn, 12 Dec 2026) the phone in a fight, round 2: the cursor, Aim, End turn, own conditions (notes/phone-fight-2.md)
  const meA = () => (sa.last && sa.last.ctl && sa.last.ctl.me) || {};
  const FA = () => meA().fight || {};
  // the ghost's squares on the GM's map, from where Mira stands (the GM's state, as the TV draws them)
  const ghostSq = async (t, home) => {
    const tr = await t.g(`JSON.stringify((Play.state().trails || []).find((x) => x.id === ${JSON.stringify(tMira)}) || null)`);
    const v = tr && JSON.parse(tr); const g = v && v.ghost;
    return g ? g.pts.map((p) => [Math.round((p.x - home.x) / s), Math.round((p.y - home.y) / s)]) : [];
  };
  // 5-10-5 from the squares: a diagonal costs 5, every second one 10
  const ft55 = (from, pts) => { let n = 0; let d = 0; let [x, y] = from; for (const [i, j] of pts) { if (i !== x && j !== y) { d += 1; n += d % 2 ? 5 : 10; } else n += 5; x = i; y = j; } return n; };
  const homeSq = (t) => { t.handle('layer.update', { mapId, id: tMira, x: cx, y: cy, final: true, noHistory: true }); return { x: cx, y: cy }; }; // (Mira on the fixture's square: Thorin 3 east, the wall between rows -1 and -2)
  const slideTo = async (t, dx, dy) => { const r = await ph.run(A.token, 'slide', { dx, dy, end: true }); t.ok(r.ok, `the cursor slides ${dx}, ${dy}`, r); return r; };

  area.quick('Cursor: the ghost finds its way round a wall and round a monster; 5-10-5 along it; a pin bends it, Undo takes the pin; Move walks it; no way: Move refused; a hidden token is not there', async (t) => {
    await only(t, A, 'Mira');
    const home = homeSq(t); const p0 = at(t);
    const ogre = t.handle('layer.add', { mapId, path: t.pic('tokens', /Ogre/i), role: 'token', x: home.x + 2 * s, y: home.y + 2 * s, size: 1 }).selected;
    t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
    try {
      await t.until(() => FA().mine, 4000, 'Mira\'s turn');
      const outside = await ph.run(A.token, 'slide', { dx: 1, dy: 0 });
      t.ok(!outside.ok, 'no slide before Cursor is on', outside);
      t.ok((await ph.run(A.token, 'cursor', { mode: 'cursor' })).ok, 'Cursor on');
      await t.until(() => meA().cursor && meA().cursor.mode === 'cursor', 3000, 'the phone told the cursor is on');
      // the wall: from 2 squares west to 2 east, between the row above her and the one above that
      await slideTo(t, 0, -3);
      const w = await t.until(async () => { const q = await ghostSq(t, home); return q.length && q[q.length - 1][1] === -3 && q; }, 3000, 'a way to the square beyond the wall');
      let prev = [0, 0]; const cross = [];
      for (const q of w) { if ((prev[1] > -1.5) !== (q[1] > -1.5)) cross.push((prev[0] + q[0]) / 2); prev = q; }
      t.ok(cross.length && cross.every((x) => Math.abs(x) >= 2.5), 'it goes round the wall\'s end, never through it', { w, cross });
      t.eq(w[w.length - 1], [0, -3], 'it ends at the cursor');
      await t.until(() => FA().total === ft55([0, 0], w), 3000, 'the count');
      t.eq(FA().total, ft55([0, 0], w), 'the count along it: 5-10-5');
      const tv = await t.until(() => t.t(`(() => { const c = document.querySelector('.sv-cur'); return c ? { ring: true, no: c.classList.contains('no'), path: !!document.querySelector('.sv-ghost-path polyline') } : null; })()`), 3000, 'the cursor on the TV');
      t.eq(tv, { ring: true, no: false, path: true }, 'the TV: the ring and the dotted way');
      // the monster on the way east: round it
      await slideTo(t, 4, 5); // (to 4, 2)
      const e = await t.until(async () => { const q = await ghostSq(t, home); return q.length && q[q.length - 1][0] === 4 && q[q.length - 1][1] === 2 && q; }, 3000, 'a way to 4, 2');
      t.ok(!e.some((q) => q[0] === 2 && q[1] === 2), 'not over the monster\'s square', e);
      t.eq(FA().total === ft55([0, 0], e) || (await t.until(() => FA().total === ft55([0, 0], e), 2000, 'the count')), true, 'the count along it');
      // onto the monster: no way; Move refused; red on the TV
      await slideTo(t, -2, 0); // (to 2, 2)
      await t.until(() => meA().cursor && meA().cursor.ok === false, 3000, 'no way onto the monster');
      t.eq(await ghostSq(t, home), [], 'no ghost');
      const no = await ph.run(A.token, 'go', {});
      t.ok(!no.ok, 'Move is refused', no);
      t.ok(await t.until(() => t.t(`!!document.querySelector('.sv-cur.no')`), 3000, 'the red ring'), 'the TV\'s ring turns red');
      t.ok(!JSON.stringify(sa.last).includes('Ogre'), 'the monster\'s name is nowhere on the phone');
      // the monster hidden by the GM: not there for the way (a way round it would give it away)
      t.handle('layer.update', { mapId, id: ogre, hidden: true });
      await slideTo(t, 0, 0);
      const hid = await t.until(async () => { const q = await ghostSq(t, home); return meA().cursor && meA().cursor.ok && q.length && q; }, 3000, 'a way onto the hidden one\'s square');
      t.eq(hid[hid.length - 1], [2, 2], 'a hidden token is not there for the way');
      t.handle('layer.update', { mapId, id: ogre, hidden: false });
      // a pin: the way through it; Undo takes the pin back
      await slideTo(t, -2, -2); // (to 0, 0) …
      await slideTo(t, 0, 2); // (… 0, 2: a pin there)
      t.ok((await ph.run(A.token, 'pin', {})).ok, 'a pin');
      await slideTo(t, 4, -2); // (to 4, 0)
      const pinned = await t.until(async () => { const q = await ghostSq(t, home); return q.length && q[q.length - 1][0] === 4 && q[q.length - 1][1] === 0 && q; }, 3000, 'the way to 4, 0');
      t.ok(pinned.some((q) => q[0] === 0 && q[1] === 2), 'it goes through the pin', pinned);
      await t.until(() => meA().cursor && meA().cursor.pins === 1, 3000, 'one pin on the phone');
      t.ok(await t.until(() => t.t(`document.querySelectorAll('.sv-pin').length === 1`), 3000, 'the pin on the TV'), 'the pin shows on the TV');
      t.ok((await ph.run(A.token, 'undo', {})).ok, 'Undo');
      const free = await t.until(async () => { const q = await ghostSq(t, home); return q.length && !q.some((x) => x[0] === 0 && x[1] === 2) && q; }, 3000, 'the way without the pin');
      t.eq(free.map((q) => q[1]), free.map(() => 0), 'straight east again (past Thorin, a player)');
      await t.until(() => meA().cursor && meA().cursor.pins === 0, 3000, 'no pin on the phone');
      // Move walks the way
      const go = await ph.run(A.token, 'go', {});
      t.ok(go.ok && go.steps === free.length, `Move walks the ${free.length} squares`, go);
      await t.until(() => JSON.stringify(at(t)) === JSON.stringify([p0[0] + 4, p0[1]]) && !FA().walking, 5000, 'the token at the cursor\'s square');
      // Cursor off: the cursor goes, the token stays
      t.ok((await ph.run(A.token, 'cursor', { mode: null })).ok, 'Cursor off');
      await t.until(async () => !meA().cursor && !(await t.t(`!!document.querySelector('.sv-cur')`)), 3000, 'no cursor on the phone or the TV');
    } finally {
      await ph.run(A.token, 'cursor', { mode: null }).catch(() => {});
      t.handle('init.end', {});
      t.handle('layer.remove', { mapId, id: ogre });
      t.handle('layer.update', { mapId, id: tMira, x: home.x, y: home.y, final: true, noHistory: true });
    }
  });

  area.quick('Cursor under fog: a covered square is no way, and no way crosses one', async (t) => {
    await only(t, A, 'Mira');
    const home = homeSq(t);
    t.handle('fog.enabled', { mapId, enabled: true });
    t.handle('fog.base', { mapId, base: 'cover' });
    t.handle('fog.op', { mapId, mode: 'reveal', shape: 'rect', x: home.x - 4.5 * s, y: home.y - 4.5 * s, w: 9 * s, h: 9 * s });
    t.handle('fog.op', { mapId, mode: 'cover', shape: 'rect', x: home.x + 1.5 * s, y: home.y - 1.5 * s, w: s, h: 3 * s }); // (column 2, rows -1 to 1)
    t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
    try {
      await t.until(() => FA().mine, 4000, 'Mira\'s turn');
      t.ok((await ph.run(A.token, 'cursor', { mode: 'cursor' })).ok, 'Cursor on');
      await slideTo(t, 4, 0);
      const q = await t.until(async () => { const x = await ghostSq(t, home); return x.length && x[x.length - 1][0] === 4 && x; }, 3000, 'a way to 4, 0');
      t.ok(!q.some(([i, j]) => i === 2 && j >= -1 && j <= 1), 'round the covered squares, never over them', q);
      t.ok(q.every(([i, j]) => Math.abs(i) <= 4 && Math.abs(j) <= 4), 'only through what is revealed', q);
      await slideTo(t, -2, 0); // (onto a covered square)
      await t.until(() => meA().cursor && meA().cursor.ok === false, 3000, 'no way onto a covered square');
      t.eq(await ghostSq(t, home), [], 'and no ghost');
      t.ok(!(await ph.run(A.token, 'go', {})).ok, 'Move refused');
      await slideTo(t, 4, 0); // (6, 0: outside the revealed rect)
      await t.until(() => meA().cursor && meA().cursor.ok === false, 3000, 'no way beyond what is revealed');
    } finally {
      await ph.run(A.token, 'cursor', { mode: null }).catch(() => {});
      t.handle('init.end', {});
      t.handle('fog.base', { mapId, base: 'clear' });
      t.handle('fog.enabled', { mapId, enabled: false });
    }
  });

  area.quick('Aim: a line to the cursor and its length by the ruler\'s rule, outside a fight too; Ping at the cursor', async (t) => {
    await only(t, A, 'Mira');
    const home = homeSq(t);
    try {
      t.ok((await ph.run(A.token, 'cursor', { mode: 'aim' })).ok, 'Aim on, outside a fight');
      await slideTo(t, 3, 4);
      await t.g(`window.ts.players('ruler', { rule: 'phb' })`);
      await slideTo(t, 0, 0);
      await t.until(() => meA().cursor && meA().cursor.text === '20 ft', 3000, '20 ft (every square 5 ft)');
      await t.g(`window.ts.players('ruler', { rule: 'dmg' })`);
      await slideTo(t, 0, 0);
      await t.until(() => meA().cursor && meA().cursor.text === '25 ft', 3000, '25 ft (5-10-5)');
      const tv = await t.until(() => t.t(`(() => { const tag = document.querySelector('.sv-cur-tag'); return tag && document.querySelector('.sv-cur-line') ? tag.textContent : null; })()`), 3000, 'the line and its length on the TV');
      t.eq(tv, '25 ft', 'the TV\'s line says how far');
      t.eq(await ghostSq(t, home), [], 'no ghost');
      const pin = await ph.run(A.token, 'pin', {});
      t.ok(!pin.ok, 'no pins while aiming', pin);
      t.ok((await ph.run(A.token, 'point', {})).ok, 'Ping at the cursor');
      t.ok((await ph.run(A.token, 'cursor', { mode: null })).ok, 'Aim off');
      await t.until(() => !meA().cursor, 3000, 'no cursor');
      const c = await ph.run(A.token, 'cursor', { mode: 'cursor' });
      t.ok(!c.ok, 'Cursor outside a fight is refused', c);
    } finally {
      await ph.run(A.token, 'cursor', { mode: null }).catch(() => {});
      await t.g(`window.ts.players('ruler', { rule: 'phb' })`);
    }
  });

  area.quick('End turn: the turn order moves on; refused when it is not her turn and when the GM switched it off; "You\'re next" and nothing of the hidden ones', async (t) => {
    await only(t, A, 'Mira');
    t.handle('init.start', { mapId, list: [{ name: 'Thorin', init: 20, pc: true }, { name: 'Assassin', init: 19, hidden: true }, { name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
    try {
      t.handle('init.update', { show: true });
      await t.until(() => sa.last.ctl.me.fight && sa.last.ctl.me.fight.who === 'Thorin', 4000, 'Thorin\'s turn');
      await t.until(() => FA().next === true, 3000, 'Mira is next (the hidden one left out)');
      t.ok(!JSON.stringify(sa.last).includes('Assassin'), 'the hidden one is nowhere on the phone');
      const not = await ph.run(A.token, 'end', {});
      t.ok(!not.ok, 'End turn refused on Thorin\'s turn', not);
      t.handle('init.next', {}); // (the hidden Assassin: Mira still next, and no name)
      await t.until(() => sa.last.ctl.me.fight && sa.last.ctl.me.fight.who !== 'Thorin', 3000, 'the hidden one\'s turn');
      t.ok(FA().next && !FA().mine && !JSON.stringify(sa.last).includes('Assassin'), 'still next, still no name', FA());
      t.handle('init.next', {});
      await t.until(() => FA().mine && FA().canEnd, 3000, 'Mira\'s turn, End turn offered');
      t.ok((await ph.run(A.token, 'move', { dir: 'e' })).ok, 'a ghost');
      t.ok((await ph.run(A.token, 'end', {})).ok, 'End turn');
      await t.until(() => FA().mine === false, 3000, 'the Ogre\'s turn');
      t.eq(await ghostSq(t, { x: mira(t).x, y: mira(t).y }), [], 'the ghost not walked is dropped');
      await t.g(`window.ts.players('set', { selfEnd: false })`);
      t.handle('init.next', {}); t.handle('init.next', {}); t.handle('init.next', {});
      await t.until(() => FA().mine && FA().canEnd === false, 3000, 'Mira again, End turn not offered');
      const off = await ph.run(A.token, 'end', {});
      t.ok(!off.ok && FA().mine, 'End turn refused while the GM\'s switch is off', off);
    } finally {
      await t.g(`window.ts.players('set', { selfEnd: true })`);
      t.handle('init.end', {});
    }
  });

  area.quick('Own conditions: on and off from the phone, on the token as the GM sets them, chips in the phone\'s state; refused when the GM switched it off', async (t) => {
    await only(t, A, 'Mira');
    try {
      await t.until(() => Array.isArray(meA().condList) && meA().condList.includes('Prone'), 3000, 'the ruleset\'s conditions on the phone');
      t.ok((await ph.run(A.token, 'cond', { name: 'Prone' })).ok, 'Prone on');
      t.eq(mira(t).cond, ['Prone'], 'on the token');
      await t.until(() => (meA().conds || []).includes('Prone'), 3000, 'the chip on the phone');
      t.ok((await ph.run(A.token, 'cond', { name: 'Poisoned' })).ok, 'Poisoned on');
      await t.until(() => (meA().conds || []).length === 2, 3000, 'two chips');
      t.ok((await ph.run(A.token, 'cond', { name: 'Prone' })).ok, 'Prone off');
      t.eq(mira(t).cond, ['Poisoned'], 'off the token');
      const bad = await ph.run(A.token, 'cond', { name: 'Flying high' });
      t.ok(!bad.ok, 'a condition the rules do not have is refused', bad);
      await t.g(`window.ts.players('set', { selfCond: false })`);
      await t.until(() => meA().condList === null, 3000, 'no conditions to set on the phone');
      t.ok((meA().conds || []).includes('Poisoned'), 'the chips still show');
      const off = await ph.run(A.token, 'cond', { name: 'Poisoned' });
      t.ok(!off.ok, 'refused while the GM\'s switch is off', off);
      t.eq(mira(t).cond, ['Poisoned'], 'the token as it was');
    } finally {
      await t.g(`window.ts.players('set', { selfCond: true })`);
      t.handle('layer.update', { mapId, id: tMira, cond: [], noHistory: true });
    }
  });

  area.deep('the real phone page in a fight: four corners round the stick, End turn tapped twice, the pad, the tabs and their panel, left-handed, 320 px and sideways', async (t) => {
    const { BrowserWindow } = require('electron');
    await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {});
    const Z = await ph.pair(t.settings.remote.playerKey, 'st-p', 'Phone P'); // (Phone P again: no more than 8 new devices from one address in 10 minutes)
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-z' } });
    const errs = [];
    w.webContents.on('console-message', (e, lvl, msg) => { const level = typeof e.level === 'string' ? e.level : lvl; if (level === 'error' || level === 3) errs.push(e.message || msg); });
    const js = (code) => w.webContents.executeJavaScript(code);
    const sz = ph.stream(Z.token);
    const FZ = () => (sz.last && sz.last.ctl && sz.last.ctl.me && sz.last.ctl.me.fight) || {};
    const curZ = () => (sz.last && sz.last.ctl && sz.last.ctl.me && sz.last.ctl.me.cursor) || null;
    const corners = () => js(`[...document.querySelectorAll('.dr-c')].filter((b) => !b.hidden).map((b) => { const r = b.getBoundingClientRect(); return { k: b.dataset.k, at: b.dataset.at, w: Math.round(r.width), x: Math.round(r.left), y: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; })`);
    const fits = async (what) => {
      const bad = await js(`(() => { const W = innerWidth; const H = innerHeight; const out = []; const els = [...document.querySelectorAll('.dr-c:not([hidden]), .dr-tab, .ctl-plan .abtn, .ctl-status, .ctl-who, .stick:not([hidden])')];
        for (const e of els) { const r = e.getBoundingClientRect(); if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push([e.className, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]); }
        const sq = document.querySelector('.dr-sq').getBoundingClientRect();
        for (const e of document.querySelectorAll('.dr-tab, .ctl-plan .abtn, .ctl-status, .ctl-who')) { const r = e.getBoundingClientRect(); if (r.width && r.right > sq.left + 1 && r.left < sq.right - 1 && r.bottom > sq.top + 1 && r.top < sq.bottom - 1) out.push(['over the square', e.className]); }
        return out; })()`);
      t.eq(bad, [], `nothing cut off or over the square: ${what}`);
    };
    const home = homeSq(t);
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${Z.token}`);
      await t.until(() => js(`[...document.querySelectorAll('.pick-card')].some((b) => b.textContent.includes('Mira'))`), 8000, 'Who are you? with Mira');
      await js(`[...document.querySelectorAll('.pick-card')].find((b) => b.textContent.includes('Mira')).click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib')`), 5000, 'the seat set-up');
      await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().click()`); // (Skip: the TV away from her)
      await t.until(() => js(`!!document.querySelector('.ctl.drive .dr-sq')`), 5000, 'the controller');
      // outside a fight: Aim and Ping, no End turn, no Cursor
      t.eq((await corners()).map((c) => c.k).sort(), ['aim', 'ping'], 'outside a fight: Aim and Ping');
      t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
      await t.until(async () => (await corners()).length === 4, 4000, 'four corners on her turn');
      const c4 = await corners(); const by = Object.fromEntries(c4.map((c) => [c.k, c]));
      t.eq([by.end.at, by.aim.at, by.cur.at, by.ping.at], ['tl', 'tr', 'bl', 'br'], 'End turn top left, Aim top right, Cursor bottom left, Ping bottom right');
      t.ok(c4.every((c) => c.w >= 52), 'every corner at least 52 px', c4);
      await fits('390 × 780');
      // End turn: the first tap asks, by itself it goes back; two taps end the turn
      await js(`document.querySelector('.dr-c[data-k="end"]').click(); 0`);
      t.eq(await js(`[document.querySelector('.dr-c[data-k="end"]').classList.contains('ask'), document.querySelector('.dr-c[data-k="end"]').textContent]`), [true, 'End turn?'], 'the first tap: End turn?');
      await t.until(() => js(`!document.querySelector('.dr-c[data-k="end"]').classList.contains('ask')`), 4500, 'back by itself after 3 s');
      t.ok(FZ().mine, 'still her turn', FZ());
      // the pad: Cursor lit, the stick a touchpad, a slide moves the cursor
      await js(`document.querySelector('.dr-c[data-k="cur"]').click(); 0`);
      await t.until(() => js(`!document.querySelector('.stick.pad').hidden && document.querySelector('.dr-c[data-k="cur"]').classList.contains('lit')`), 3000, 'the pad');
      const pad = (type, x, y) => js(`(() => { const el = document.querySelector('.stick.pad'); const b = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, { pointerId: 9, clientX: b.left + b.width / 2 + ${x}, clientY: b.top + b.height / 2 + ${y}, bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true })); return 0; })()`);
      await pad('pointerdown', 0, 0);
      for (let i = 1; i <= 8; i++) { await pad('pointermove', i * 10, 0); await t.sleep(30); }
      await pad('pointerup', 80, 0);
      const gq = await t.until(async () => { const q = await ghostSq(t, home); return q.length && q; }, 3000, 'a ghost from the pad');
      t.ok(gq[gq.length - 1][0] >= 2 && gq[gq.length - 1][1] === 0, 'a slide right: the cursor east (seat: the TV away)', gq);
      t.ok(await t.until(() => js(`/\\d+/.test(document.querySelector('.pad-pill').textContent)`), 2000, 'the count'), 'the count on the pad');
      await t.until(() => js(`document.querySelectorAll('.ctl-plan .abtn').length === 2`), 3000, 'Undo and Move');
      // a tap pins
      await pad('pointerdown', 0, 0); await pad('pointerup', 0, 0);
      await t.until(() => curZ() && curZ().pins === 1, 3000, 'a tap: a pin');
      await js(`document.querySelector('.dr-c[data-k="cur"]').click(); 0`);
      await t.until(() => js(`document.querySelector('.stick.pad').hidden && !document.querySelector('.stick:not(.pad)').hidden`), 3000, 'Cursor off: the stick again');
      // End turn, two taps
      await js(`document.querySelector('.dr-c[data-k="end"]').click(); 0`); await t.sleep(300);
      await js(`document.querySelector('.dr-c[data-k="end"]').click(); 0`);
      await t.until(() => FZ().mine === false, 3000, 'two taps: the turn order moves on');
      t.eq(await js(`document.querySelector('.dr-c[data-k="end"]').hidden`), true, 'no End turn off her turn');
      // the tabs: each one opens its panel; a tap outside closes it; Back closes it
      for (const [k, title] of [['char', 'Mira'], ['bag', 'Party bag'], ['more', 'Settings']]) {
        await js(`document.querySelector('.dr-tab[data-k="${k}"]').click(); 0`);
        const p = await t.until(() => js(`(() => { const p = document.querySelector('.dr-panel'); return p && document.body.classList.contains('dr-open') && { k: p.dataset.k, h: p.querySelector('h2').textContent, on: document.querySelector('.dr-tab.on').dataset.k }; })()`), 2000, `the ${k} panel`);
        t.eq(p, { k, h: title, on: k }, `the ${k} tab: its panel, the tab lit`);
        await js(`document.querySelector('.dr-veil').click(); 0`);
        await t.until(() => js(`!document.querySelector('.dr-panel')`), 2000, 'a tap outside closes it');
      }
      await js(`document.querySelector('.dr-tab[data-k="char"]').click(); 0`);
      await t.until(() => js(`!!document.querySelector('.dr-panel .ctog')`), 2000, 'the condition chips in the Character panel');
      await js(`[...document.querySelectorAll('.dr-panel .ctog')].find((b) => b.dataset.c === 'Prone').click(); 0`);
      await t.until(() => (mira(t).cond || []).includes('Prone'), 3000, 'Prone set from the panel');
      await t.until(() => js(`[...document.querySelectorAll('.ctl-names .chip')].some((c) => c.textContent === 'Prone')`), 3000, 'the chip under her name');
      await js(`history.back(); 0`);
      await t.until(() => js(`!document.querySelector('.dr-panel')`), 2000, 'Back closes the panel');
      t.ok(await js(`!!document.querySelector('.ctl.drive')`), 'the controller is still there');
      // left-handed: the corner columns swap, the tabs go right
      await js(`document.querySelector('.dr-tab[data-k="more"]').click(); 0`);
      await t.until(() => js(`!!document.querySelector('.dr-panel .prow.lefty')`), 2000, 'Left-handed');
      await js(`document.querySelector('.dr-panel .prow.lefty').click(); 0`);
      await js(`document.querySelector('.dr-veil').click(); 0`);
      await t.until(() => js(`!document.querySelector('.dr-panel')`), 2000, 'closed');
      t.handle('init.next', {});
      await t.until(async () => (await corners()).length === 4, 4000, 'her turn again');
      const L = Object.fromEntries((await corners()).map((c) => [c.k, c.at]));
      t.eq([L.end, L.aim, L.cur, L.ping], ['tr', 'tl', 'br', 'bl'], 'left-handed: the columns swapped');
      t.ok(await js(`document.querySelector('.dr-tab').getBoundingClientRect().right >= innerWidth - 1`), 'the tabs on the right edge');
      await fits('left-handed');
      // 320 wide, and sideways
      w.setContentSize(320, 568); await t.sleep(500); await js(`dispatchEvent(new Event('resize')); 0`); await t.sleep(300);
      await fits('320 × 568');
      t.ok((await corners()).every((c) => c.w >= 52), 'corners still at least 52 px at 320 wide');
      w.setContentSize(667, 320); await t.sleep(500); await js(`dispatchEvent(new Event('resize')); 0`); await t.sleep(300);
      await fits('sideways 667 × 320');
      t.eq(errs.filter((x) => !/navigator\.vibrate/.test(x)), [], 'errors in the phone app'); // (a click made by the test is no tap for the buzz)
    } finally {
      await js(`localStorage.removeItem('ts.remote.lefty'); 0`).catch(() => {});
      t.handle('init.end', {});
      t.handle('layer.update', { mapId, id: tMira, x: home.x, y: home.y, cond: [], final: true, noHistory: true });
      sz.close(); w.destroy(); await ph.run(Z.token, 'unpick', {});
    }
  });

  area.deep('VE1, VE3, VE5, VE8, VE12, VE13: the real phone page: a touch taken away is no step; Cancel keeps the seat; Back closes the menu; a lost line says so; no campaign: it waits as Mira', async (t) => {
    const { BrowserWindow } = require('electron');
    await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {});
    const Q = await ph.pair(t.settings.remote.playerKey, 'st-q', 'Phone Q');
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-q' } });
    const errs = [];
    w.webContents.on('console-message', (e, lvl, msg) => { const level = typeof e.level === 'string' ? e.level : lvl; if (level === 'error' || level === 3) errs.push(e.message || msg); });
    const js = (code) => w.webContents.executeJavaScript(code);
    // a thumb on the stick: fx, fy from its middle (1 = the rim)
    const stick = (type, fx, fy) => js(`(() => { const el = document.querySelector('.ctl .stick'); const b = el.getBoundingClientRect(); const R = b.width / 2; el.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, { pointerId: 7, clientX: b.left + R + ${fx} * R * 0.7, clientY: b.top + R + ${fy} * R * 0.7, bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true })); return 0; })()`);
    const aims = () => t.g(`document.querySelectorAll('#viewport .sv-aim').length`);
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${Q.token}`);
      await t.until(() => js(`[...document.querySelectorAll('.pick-card')].some((b) => b.textContent.includes('Mira'))`), 8000, 'Who are you? with Mira');
      // VE12: the cards stay the same cards while states come in
      await js(`window.__card = document.querySelector('.pick-card'); 0`);
      await t.g(`window.ts.players('set', { pings: false })`); await t.g(`window.ts.players('set', { pings: true })`);
      await t.sleep(1300);
      t.eq(await js(`window.__card === document.querySelector('.pick-card')`), true, 'Who are you? is not built anew with every state');
      await js(`[...document.querySelectorAll('.pick-card')].find((b) => b.textContent.includes('Mira')).click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib')`), 5000, 'the seat set-up');
      t.eq(await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().textContent`), 'Skip (it is away from me)', 'no seat yet: Skip');
      // the seat: the TV's top edge is to the right of this player
      await stick('pointerdown', 1, 0); await stick('pointerup', 1, 0);
      await t.until(() => js(`!!document.querySelector('.ctl.drive')`), 5000, 'the controller');
      t.eq(await js(`localStorage.getItem('ts.remote.seat')`), '90', 'the seat');
      // VE8: Seat again, then Cancel: the seat stays
      await js(`document.querySelector('.dr-tab[data-k="more"]').click()`); // (12 Dec 2026: Seat in the "…" tab)
      await t.until(() => js(`!!document.querySelector('.dr-panel .prow.seat')`), 3000, 'Seat in the panel');
      await js(`document.querySelector('.dr-panel .prow.seat').click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib')`), 4000, 'the seat set-up again');
      t.eq(await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().textContent`), 'Cancel', 'with a seat: Cancel');
      await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.drive')`), 4000, 'the controller again');
      t.eq(await js(`localStorage.getItem('ts.remote.seat')`), '90', 'the seat after Cancel');
      await t.until(() => !t.state.calib, 3000, 'the TV\'s edge dark again');
      // VE5: the touch is taken away (a call, a swipe from the edge): no step
      const p0 = at(t);
      await t.sleep(400);
      await stick('pointerdown', -1, 0); // (left on this phone: south on the table, from this seat)
      await t.until(async () => (await aims()) === 1, 3000, 'the aim on the map');
      await stick('pointercancel', -1, 0);
      await t.until(async () => (await aims()) === 0, 3000, 'the aim gone');
      await t.sleep(500);
      t.eq(at(t), p0, 'where the token stands after a touch that was taken away');
      t.eq(await js(`document.querySelector('.stick .knob').style.transform`), 'translate(0px, 0px)', 'the knob is back in the middle');
      // a finger lifted is a step; VE12: the picture and the buttons stay the same ones (12 Dec 2026: no rest any more)
      await js(`window.__face = document.querySelector('.ctl-face'); window.__seat = document.querySelector('.dr-c[data-k="aim"]'); 0`);
      await stick('pointerdown', -1, 0); await t.sleep(150); await stick('pointerup', -1, 0);
      await t.until(() => at(t)[1] === p0[1] + 1, 3000, 'a step south');
      await t.sleep(1200);
      t.eq(await js(`[window.__face === document.querySelector('.ctl-face'), window.__seat === document.querySelector('.dr-c[data-k="aim"]')]`), [true, true], 'the picture and the buttons are the same ones after a step and a second');
      await t.sleep(400);
      await stick('pointerdown', 1, 0); await t.sleep(150); await stick('pointerup', 1, 0);
      await t.until(() => at(t)[1] === p0[1], 3000, 'the step back');
      // VE13: Back closes the panel (12 Dec 2026: the tabs' panel took the menu's place) and the page stays; closed by a
      // tap outside, Back is not used up
      const sheet = () => js(`!!document.querySelector('.dr-panel')`);
      await js(`document.querySelector('.dr-tab[data-k="more"]').click()`);
      t.eq(await sheet(), true, 'the panel');
      await js(`history.back(); 0`);
      await t.until(async () => !(await sheet()), 3000, 'Back closes the panel');
      t.ok(await js(`location.hash.startsWith('#t=') && !!document.querySelector('.ctl.drive')`), 'and the controller is still there');
      await js(`document.querySelector('.dr-tab[data-k="more"]').click()`);
      await js(`document.querySelector('.dr-veil').click()`);
      await t.until(async () => !(await sheet()), 2000, 'closed by a tap outside');
      await js(`document.querySelector('.dr-tab[data-k="char"]').click()`);
      await js(`history.back(); 0`);
      await t.until(async () => !(await sheet()), 3000, 'Back closes the next one too');
      t.ok(await js(`!!document.querySelector('.ctl.drive')`), 'the controller is still there');
      // VE1: no campaign open on the PC: the phone waits and is still Mira afterwards
      t.handle('campaign.home');
      await t.until(() => js(`!!document.querySelector('.ctl.wait') && document.querySelector('.ctl.wait').textContent`), 6000, 'the phone waits');
      t.ok(/Mira/.test(await js(`document.querySelector('.ctl.wait').textContent`)) && /Waiting for the GM/.test(await js(`document.querySelector('.ctl.wait').textContent`)), 'it says who it is and that it waits', await js(`document.querySelector('.ctl.wait').textContent`));
      await t.openDemo(); t.handle('edit.open', { id: mapId }); t.handle('table.send', { id: mapId });
      await t.until(() => js(`!!document.querySelector('.ctl.drive') && document.querySelector('.ctl-names b').textContent === 'Mira'`), 8000, 'Mira again, without picking');
      // VE3: the line is lost: the page says so and takes no taps; back when Tablescape is heard again
      const port = ph.port;
      await t.g(`window.ts.remote('set', { on: false })`);
      await t.until(() => js(`document.body.dataset.conn === 'lost'`), 8000, 'the phone notices the lost line');
      const lost = await js(`({ chip: getComputedStyle(document.querySelector('.conn-chip')).display, text: document.querySelector('.conn-chip').textContent, stick: getComputedStyle(document.querySelector('.stick')).pointerEvents })`);
      t.eq([lost.chip !== 'none', lost.text, lost.stick], [true, 'Reconnecting …', 'none'], 'Reconnecting … shows, the stick takes no touch');
      await t.g(`window.ts.remote('set', { on: true })`);
      await t.until(() => t.g(`Play.state().remote && Play.state().remote.port`), 8000, 'the phones\' server again');
      t.eq(await t.g(`Play.state().remote.port`), port, 'on the same port');
      await t.until(() => js(`document.body.dataset.conn === 'on'`), 15000, 'connected again by itself');
      t.eq(await js(`getComputedStyle(document.querySelector('.conn-chip')).display`), 'none', 'the chip is gone');
      t.eq(errs.filter((x) => !/Failed to load resource|ERR_CONNECTION|ERR_EMPTY|net::/.test(x)), [], 'errors in the phone app');
    } finally {
      w.destroy();
      if (!(await t.g(`Play.state().remote && Play.state().remote.running`).catch(() => false))) await t.g(`window.ts.remote('set', { on: true })`);
      await t.sleep(500);
      sa.close(); sb.close(); sa = ph.stream(A.token); sb = ph.stream(B.token);
      await t.until(() => sa.last && sb.last, 6000, 'the two phones back');
      await ph.run(Q.token, 'unpick', {});
    }
  });

  // 7 Dec 2026 (Glinn: "player phone blue dark hologram style"): the phones learn the game by its id alone
  area.quick('the phones get the game\'s id and nothing more: cpred under Cyberpunk RED, still no handout\'s name or path', async (t) => {
    const rules0 = t.settings.rules;
    const sd = ph.stream(D.token);
    try {
      await t.until(() => sa.last && sd.last && sa.last.rules === (rules0 || 'dnd2014') && sd.last.rules === sa.last.rules, 4000, 'the game\'s id on both kinds of phone');
      await t.g(`window.ts.settings({ rules: 'cpred' })`);
      t.handle('handout.bag', { path: HO });
      await t.until(() => sa.last.rules === 'cpred' && sd.last.rules === 'cpred' && (sa.last.handouts || []).length === 1, 4000, 'cpred on the phones, with a handout in the bag');
      const all = JSON.stringify(sa.last); const stem = path.parse(HO).name;
      t.ok(!/Cyberpunk/i.test(all) && !/Cyberpunk/i.test(JSON.stringify(sd.last)), 'the game\'s name is not sent, only its id', all.slice(0, 200));
      t.ok(!all.includes(stem) && !all.includes(path.basename(HO)) && !all.includes(path.dirname(HO).replace(/\\/g, '\\\\')), `"${stem}" and its folder are nowhere in what the phone gets`, all.slice(0, 300));
    } finally {
      t.handle('handout.unbag', { path: HO }); sd.close();
      await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0 || 'dnd2014')} })`);
    }
    await t.until(() => sa.last.rules !== 'cpred', 4000, 'the game back');
  });

  area.deep('the real phone page: under Cyberpunk RED a dark blue hologram with cyan accents; under D&D the warm colours as before', async (t) => {
    const { BrowserWindow } = require('electron');
    const rules0 = t.settings.rules;
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-rules' } });
    const look = () => w.webContents.executeJavaScript(`(() => { const b = getComputedStyle(document.body); return { rules: document.body.dataset.rules || '', bg: b.backgroundColor, text: b.color, torch: b.getPropertyValue('--torch').trim(), rgb: b.getPropertyValue('--torch-rgb').trim(), line: b.getPropertyValue('--line-2').trim(), muted: b.getPropertyValue('--muted').trim() }; })()`);
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${D.token}`); // (the DM's deck: no character to pick, no seat to look for)
      const d = await t.until(async () => { const x = await look(); return x.rules && x.rules !== 'cpred' && x; }, 8000, 'the phone page under D&D');
      t.eq([d.bg, d.text, d.torch, d.rgb, d.line, d.muted], ['rgb(13, 14, 17)', 'rgb(236, 230, 216)', '#e3963e', '227, 150, 62', '#3b404a', '#9b968b'], 'D&D: the warm colours of before');
      await t.g(`window.ts.settings({ rules: 'cpred' })`);
      const c = await t.until(async () => { const x = await look(); return x.rules === 'cpred' && x; }, 5000, 'the page told the game');
      t.eq([c.bg, c.torch, c.rgb], ['rgb(4, 10, 23)', '#4fd6ff', '79, 214, 255'], 'Cyberpunk RED: a navy ground and the cyan accent');
      t.ok(c.text === 'rgb(228, 246, 255)' && c.muted === '#8fb6cf', 'its text cool and as clear as before', c);
      const fx = await w.webContents.executeJavaScript(`(() => { const a = getComputedStyle(document.body, '::after'); const s = getComputedStyle(document.body, '::before'); return { sweep: a.animationName, scan: s.backgroundImage.includes('repeating-linear-gradient') }; })()`);
      t.ok(fx.sweep === 'holo-sweep' && fx.scan, 'the scan lines and the slow shimmer', fx);
      await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0 || 'dnd2014')} })`);
      const back = await t.until(async () => { const x = await look(); return x.rules !== 'cpred' && x; }, 5000, 'another game');
      t.eq([back.bg, back.torch], ['rgb(13, 14, 17)', '#e3963e'], 'another game: the warm colours again');
    } finally { await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0 || 'dnd2014')} })`); w.destroy(); }
  });

  // (the last one: it goes back to Home)
  area.quick('VE1: back at Home a phone keeps its character, is told to wait, and moves nothing', async (t) => {
    await only(t, A, 'Mira');
    const dA = devOf(t, A);
    t.handle('campaign.home');
    try {
      await t.until(() => t.g(`document.body.dataset.screen === 'home'`), 5000, 'the home screen');
      const c = await t.until(() => sa.last.ctl && sa.last.ctl.closed && sa.last.ctl, 5000, 'the phone told that no campaign is open');
      t.eq([c.mine, c.me, c.chars], ['Mira', null, []], 'who it is, and nothing to pick');
      const r = await ph.run(A.token, 'move', { dir: 'e' });
      t.ok(!r.ok && r.why === 'closed', 'a step is turned away', r);
      t.eq(dA.char, 'Mira', 'the phone\'s character after all that');
    } finally {
      await t.openDemo(); t.handle('edit.open', { id: mapId }); t.handle('table.send', { id: mapId });
    }
    const me = await t.until(() => sa.last.ctl && sa.last.ctl.me, 8000, 'Mira again once the campaign is open');
    t.eq(me.name, 'Mira', 'without picking again');
  });
};
